import { createActivity, type Activity } from "../../entities/activity.js";
import type { ActivityConflict } from "../../entities/activity-conflict.js";
import type { ActivityParticipation } from "../../entities/activity-participation.js";
import { resolveActivityDayId } from "../../entities/activity-schedule.js";
import { projectPostRoots } from "../../entities/post-chain-projection.js";
import { countDescendantsByPost } from "../../entities/post-descendants.js";
import { applyPostExpense, describePostExpense, parsePostExpenseInput, type PostExpense, type PostExpenseView, type PostExpensePlan } from "../../entities/post-expense.js";
import { parsePhotoRemovals, planPhotoRemoval, type PostPhoto, type PostPhotoRef } from "../../entities/post-photo.js";
import { isSameRequest } from "../../entities/post-save-request.js";
import { createPost, hasPostContent, MAX_POST_CHAIN_DEPTH, relinkPost, requirePostContent, resolvePostChain, type CreatePostContext, type Post, type PostLinks } from "../../entities/post.js";
import { PostNotFoundError } from "../../errors/post-not-found-error.js";
import { PostRequestConflictError } from "../../errors/post-request-conflict-error.js";
import { TripNotFoundError } from "../../errors/trip-not-found-error.js";
import { UnauthorizedError } from "../../errors/unauthorized-error.js";
import { UnknownError } from "../../errors/unknown-error.js";
import { ValidationError, type ValidationIssue } from "../../errors/validation-error.js";
import type { ObjectStoragePort } from "../../ports/object-storage-port.js";
import type { TripPostPort, TripPostReadScope, TripPostScope } from "../../ports/trip-post-port.js";
import type { TaggedError } from "../../types/error.js";
import { err, ok, type AsyncResult, type Result } from "../../types/result.js";
import type { UseCase } from "../../types/usecase.js";
import { createObjectId, type ObjectId } from "../../value-objects/object-id.js";
import { applyAuthorPlan, evaluatePlanChange } from "./agenda-plan-change.js";
import { parsePhotoReferences } from "../../entities/post-photo.js";
import { planPostPhotos, registerPostPhotos, signPhotosWhenPossible, verifyOptionalPhotoUploads, type PostPhotoView } from "./manage-post-photos.js";
import { emitToMembers, type MemberNotification } from "./notification-emission.js";

export interface TripPostPayload { tripId: ObjectId; authenticatedUserId: ObjectId }
export interface PostDetailPayload extends TripPostPayload { postId: ObjectId }
export type PostEditableFields = Pick<Post, "description" | "mapsUrl" | keyof PostLinks>;
/** `id` is optional and client-generated: the retry of a PATCH that carried it is recognized as the same save (T87). */
export type NewPostActivity = Pick<Activity, "title" | "scheduledAt"> &
  Partial<Pick<Activity, "id" | "description" | "mapsUrl" | "durationMinutes">>;
/** Plan-change confirmation the author gave for the new activity (checked against the current agenda). */
interface PlanConfirmation {
  /** Conflicts the author saw when confirming. */ confirmedConflicts?: unknown;
  /** Schedule of the new activity the author saw when confirming. */ confirmedActivity?: unknown;
}
/**
 * `dayId` only feeds the new activity and is optional: when absent the slice is derived from `scheduledAt`.
 * The post itself never stores or validates a day.
 */
export type CreateTripPostPayload = TripPostPayload & Partial<PostEditableFields> & PlanConfirmation & PhotoReferences & ExpenseReference & {
  dayId?: ObjectId;
  newActivity?: NewPostActivity;
  /**
   * Client-generated id of the post (T87), used as its `_id`: sending the same id again is a retry that answers the saved result
   * without writing. Without it the server generates the id and a retry creates another post.
   */
  postId?: ObjectId;
};
/** Photos of the save: `{ key }` references of uploads authorized by `createTripPhotoUploads`; validated by the use case. */
interface PhotoReferences { photos?: unknown }
/** Expense of the save (`{ totalAmount?, currency?, breakdown? }`, merge-patch over the stored expense); validated by the use case. */
interface ExpenseReference { expense?: unknown }
/**
 * `removePhotos`: `[{ id }]` of photos of this post to remove (author only; the S3 key is never exposed). `expense: null` removes the stored
 * expense (any current member); an `expense` object edits it.
 */
export type UpdateTripPostPayload = PostDetailPayload & Partial<PostEditableFields> & PhotoReferences & ExpenseReference & { removePhotos?: unknown };
/**
 * The post; when the save carried `photos` or `removePhotos` it also lists every photo of the post after the save (`id`, `order`), and with an
 * `expense` object the saved expense (the key is absent after `expense: null`).
 */
export type UpdateTripPostResult = Post & { photos?: PostPhotoRef[]; expense?: PostExpenseView };
export type LinkTripPostToNewActivityPayload = PostDetailPayload & Partial<PostEditableFields> & PlanConfirmation & PhotoReferences & ExpenseReference & {
  dayId?: ObjectId;
  newActivity: NewPostActivity;
};
/** The author's agenda has conflicts that were not confirmed (or the confirmation is stale): nothing was written. */
export interface PostConfirmationRequired {
  outcome: "confirmation_required";
  conflicts: ActivityConflict[];
  activity: { scheduledAt: Date; durationMinutes: number | null };
}
export type CreateTripPostResult =
  | { outcome: "created"; post: Post; activity?: Activity; participation?: ActivityParticipation; photos?: PostPhotoRef[]; expense?: PostExpenseView }
  | PostConfirmationRequired;
export type LinkTripPostToNewActivityResult =
  | { outcome: "linked"; post: Post; activity: Activity; participation: ActivityParticipation; photos?: PostPhotoRef[]; expense?: PostExpenseView }
  | PostConfirmationRequired;
export type PostSummary = Pick<Post, "id" | "authorId" | "createdAt" | "description">;
/**
 * The immediate parent as the detail shows it (T155): its summary plus its first photo with a short-lived signed URL, for the
 * minicard of the memory it comes from. `thumbnail` is null without photos, without object storage and when the storage cannot sign
 * it: the detail never fails for the minicard.
 */
export type ParentPostSummary = PostSummary & { thumbnail: { id: ObjectId; order: number; url: string; expiresAt: Date } | null };
export interface TripPostChainResult {
  post: Post;
  parent: ParentPostSummary | null;
  children: PostSummary[];
  /** Activity of the highest ancestor; null when the root has none or stored data is inconsistent. */
  rootActivityId: ObjectId | null;
  /** Title of that activity, to name it in the detail; the key is absent without an activity or when it no longer exists. */
  rootActivityTitle?: string;
  /** Saved expense of the post (with derived completeness and former members); the key is absent when the post has none. */
  expense?: PostExpenseView;
}
/**
 * One memory as the diary lists it (T155): the post plus what its card shows. The counters are exact at the time of the read
 * (`descendantCount` covers the whole chain under the post, not only its direct children) and `cover` is the first photo of the post
 * with a short-lived signed URL. Without object storage `cover` is null and the counts are still exact: the listing never fails for it.
 */
export type TripPostCard = Post & {
  likeCount: number;
  commentCount: number;
  descendantCount: number;
  photoCount: number;
  /** Activity at the root of the chain (the itinerary rule), null when the chain has none or it no longer exists. */
  rootActivity: { id: ObjectId; title: string } | null;
  cover: { id: ObjectId; order: number; url: string; expiresAt: Date } | null;
};
/** An expense plan with the current members among the users it names (to derive `formerMemberIds` after the write). */
type PlannedExpense = PostExpensePlan & { memberIds: ObjectId[] };
interface Dependencies { posts: TripPostPort }
/** `storage` is only needed (and used) when a save carries `photos`. */
interface PhotoDependencies { storage?: ObjectStoragePort }
interface CreationDependencies extends Dependencies, PhotoDependencies { createId: () => ObjectId; now: () => Date }
interface UpdateDependencies extends Dependencies, PhotoDependencies { createId?: () => ObjectId; now?: () => Date }
/** `storage` and `now` are only needed to sign the cover of each card: without them the listing answers `cover: null`. */
interface ListDependencies extends Dependencies, PhotoDependencies { now?: () => Date }
/** `storage` and `now` are only needed to sign the thumbnail of the parent: without them the detail answers `thumbnail: null`. */
interface ChainDependencies extends Dependencies, PhotoDependencies { now?: () => Date }

/** Builds and validates the spontaneous activity (day derived when omitted, duration and window checked); never writes. */
const buildNewActivity = async (scope: TripPostScope, trip: { id: ObjectId }, input: { tripId: ObjectId; authenticatedUserId: ObjectId;
  dayId?: ObjectId | null; newActivity: NewPostActivity }, id: ObjectId, createdAt: Date): AsyncResult<Activity> => {
  const days = await scope.listDays();
  if (!days.ok) return days;
  let dayId = input.dayId;
  if (dayId == null) {
    const resolved = resolveActivityDayId(days.value, input.tripId, input.newActivity.scheduledAt);
    if (!resolved.ok) return resolved;
    dayId = resolved.value;
  }
  return createActivity({ id, tripId: input.tripId, dayId, title: input.newActivity.title, scheduledAt: input.newActivity.scheduledAt,
    durationMinutes: input.newActivity.durationMinutes, description: input.newActivity.description, mapsUrl: input.newActivity.mapsUrl,
    createdBy: input.authenticatedUserId, createdAt }, { trip, days: days.value });
};
/** Reviews the author's agenda (same snapshot as the writes); the caller writes nothing until the plan is ready. */
const planAuthorAgenda = async (scope: TripPostScope, payload: TripPostPayload & PlanConfirmation, activity: Activity) => {
  const activities = await scope.listActivities();
  if (!activities.ok) return activities;
  const records = await scope.listUserParticipations(payload.authenticatedUserId);
  if (!records.ok) return records;
  const plan = evaluatePlanChange({ candidate: activity, userId: payload.authenticatedUserId, tripId: payload.tripId,
    activities: activities.value, participations: records.value, confirmedConflicts: payload.confirmedConflicts,
    confirmedActivity: payload.confirmedActivity });
  return plan.ok ? ok({ plan: plan.value, records: records.value }) : plan;
};

const authorize = async (scope: TripPostReadScope, payload: TripPostPayload) => {
  const member = await scope.findMemberRole(payload.authenticatedUserId);
  if (!member.ok) return member;
  if (member.value !== "admin" && member.value !== "participant") return err(new TripNotFoundError());
  const trip = await scope.findTrip();
  if (!trip.ok) return trip;
  return trip.value?.id === payload.tripId ? ok(trip.value) : err(new TripNotFoundError());
};
/**
 * Only when the save carries `photos`: a plain snapshot (no Trip lock) rejects non-members with 404 before any storage call.
 * The transaction still revalidates membership under the lock.
 */
const requireMemberBeforeStorage = async (posts: TripPostPort, payload: TripPostPayload & PhotoReferences): AsyncResult<undefined> => {
  if (payload.photos === undefined) return ok(undefined);
  const member = await posts.withReadSnapshot(payload.tripId, (scope) => authorize(scope, payload));
  return member.ok ? ok(undefined) : member;
};

const find = async (scope: TripPostReadScope, payload: PostDetailPayload): AsyncResult<Post> => {
  const post = await scope.find(payload.postId);
  if (!post.ok) return post;
  return post.value?.id === payload.postId && post.value.tripId === payload.tripId ? ok(post.value) : err(new PostNotFoundError());
};
/** Fields of the save that edit the content of the memory (T124); `null` counts as supplied, only `undefined` is absent. */
const CONTENT_KEYS = ["description", "mapsUrl", "activityId", "parentPostId", "transportId", "photos", "removePhotos", "newActivity"] as const;
const touchesContent = (payload: object): boolean => CONTENT_KEYS.some((key) => Object.hasOwn(payload, key) && (payload as Record<string, unknown>)[key] !== undefined);
/** Only the author edits the content (also in a PATCH mixed with `expense`); expense-only saves stay open to every current member. */
const requireAuthor = (post: Post, payload: TripPostPayload): Result<undefined, UnauthorizedError> =>
  !touchesContent(payload) || post.authorId === payload.authenticatedUserId ? ok(undefined) : err(new UnauthorizedError());
/**
 * Like `requireMemberBeforeStorage` for an existing post: a save with `photos` or `removePhotos` reads the post in the same snapshot and answers 404 or 403
 * before any storage call.
 */
const requireAuthorBeforeStorage = async (posts: TripPostPort, payload: PostDetailPayload & PhotoReferences & { removePhotos?: unknown }): AsyncResult<undefined> => {
  if (payload.photos === undefined && payload.removePhotos === undefined) return ok(undefined);
  return posts.withReadSnapshot(payload.tripId, async (scope) => {
    const trip = await authorize(scope, payload);
    if (!trip.ok) return trip;
    const post = await find(scope, payload);
    if (!post.ok) return post;
    return requireAuthor(post.value, payload);
  });
};
const resolve = async (scope: TripPostReadScope, post: Pick<Post, "tripId"> & Partial<PostLinks>,
  activity?: Activity): AsyncResult<CreatePostContext> => {
  const resolvedActivity = activity ? ok(activity) : post.activityId == null ? ok(undefined) : await scope.findActivity(post.activityId);
  if (!resolvedActivity.ok) return resolvedActivity;
  const parent = post.parentPostId == null ? ok(undefined) : await scope.find(post.parentPostId);
  if (!parent.ok) return parent;
  const transport = post.transportId == null ? ok(undefined) : await scope.findTransport(post.transportId);
  if (!transport.ok) return transport;
  return ok({ trip: { id: post.tripId },
    activity: resolvedActivity.value, parentPost: parent.value, transport: transport.value });
};

const summarize = (post: Post): PostSummary =>
  ({ id: post.id, authorId: post.authorId, createdAt: post.createdAt, description: post.description });
/** Loads the ancestors of `startId` (inclusive) inside the scope; stops on a revisited post or flags `truncated` at the technical limit. */
const loadAncestors = async (scope: TripPostReadScope, tripId: ObjectId, startId: ObjectId):
  AsyncResult<{ posts: Post[]; truncated: boolean }> => {
  const visited = new Set<ObjectId>(), loaded: Post[] = [];
  let next: ObjectId | null = startId;
  while (next !== null && !visited.has(next)) {
    if (loaded.length >= MAX_POST_CHAIN_DEPTH) return ok({ posts: loaded, truncated: true });
    visited.add(next);
    const found = await scope.find(next);
    if (!found.ok) return found;
    if (found.value === undefined || found.value.tripId !== tripId) break;
    loaded.push(found.value);
    next = found.value.parentPostId;
  }
  return ok({ posts: loaded, truncated: false });
};

/**
 * Inside the post transaction, after `authorize` and before any write: validates the `expense` of the save against the stored one
 * (1:1 by `postId`) and decides insert or update. No `expense` means nothing to do. Writes nothing.
 */
const planPostExpense = async (scope: TripPostScope, input: { tripId: ObjectId; postId: ObjectId; expense: unknown;
  createId: () => ObjectId; createdAt: Date }): AsyncResult<PlannedExpense | undefined> => {
  if (input.expense === undefined) return ok(undefined);
  const parsed = parsePostExpenseInput(input.expense);
  if (!parsed.ok) return parsed;
  const existing = await scope.findExpense(input.postId);
  if (!existing.ok) return existing;
  // Membership of every user the expense will name (sent now or already stored), read in the same snapshot and under the Trip lock
  // as `authorize`: an expulsion and this save are serialized.
  const referenced = new Set<ObjectId>();
  for (const row of [...(parsed.value.payments ?? []), ...(parsed.value.shares ?? []), ...(existing.value?.payments ?? []), ...(existing.value?.shares ?? [])]) {
    const userId = typeof row?.userId === "string" ? createObjectId(row.userId) : undefined;
    if (userId?.ok) referenced.add(userId.value);
  }
  const members = referenced.size === 0 ? ok([] as ObjectId[]) : await scope.listMemberUserIds([...referenced]);
  if (!members.ok) return members;
  const plan = applyPostExpense({ existing: existing.value, input: parsed.value, tripId: input.tripId, postId: input.postId,
    id: existing.value?.id ?? input.createId(), createdAt: input.createdAt, memberIds: members.value });
  return plan.ok ? ok({ ...plan.value, memberIds: members.value }) : plan;
};
/** Writes the planned expense; call it after the post itself is stored in the same transaction. Answers the expense with its derived completeness. */
const registerPostExpense = async (scope: TripPostScope, plan: PlannedExpense): AsyncResult<PostExpenseView> => {
  const written = plan.mode === "insert" ? await scope.insertExpense(plan.expense) : await scope.updateExpenseFields(plan.expense, plan.changed);
  return written.ok ? ok(describePostExpense(plan.expense, plan.memberIds)) : written;
};

/**
 * A memory keeps at least text, a location or a photo. Photos already published count; they are only read when the post has neither
 * text nor location, so a save with content never pays for the extra read. Writes nothing.
 */
const requireSavedContent = async (scope: TripPostScope, post: Pick<Post, "id" | "description" | "mapsUrl">, newPhotos: number): AsyncResult<undefined> => {
  if (hasPostContent({ description: post.description, mapsUrl: post.mapsUrl, photoCount: newPhotos })) return ok(undefined);
  const published = await scope.listPhotos(post.id);
  if (!published.ok) return published;
  return requirePostContent({ description: post.description, mapsUrl: post.mapsUrl, photoCount: newPhotos + published.value.length });
};

const requestConflict = () => err(new PostRequestConflictError());
/** The requester's own post of this Trip exists with other content than the retry: safe to say it was already saved. */
const alreadySaved = (postId: ObjectId) => err(new PostRequestConflictError({ reason: "already_saved", postId }));
const rowsKey = (rows: readonly { userId: unknown; unit: unknown; value: unknown }[]) => JSON.stringify(rows.map((row) => [row.userId, row.unit, row.value ?? null]));
/**
 * Whether the `expense` of a retry equals the stored one (no member check: they may have left since). A POST is normalized as a creation;
 * a PATCH is applied as the partial edit it is over the stored expense, and matches when no field would change.
 */
const expenseMatchesStored = (raw: unknown, stored: PostExpense | undefined, mode: "create" | "patch" = "create"): boolean => {
  if (raw === undefined || stored === undefined) return false;
  const parsed = parsePostExpenseInput(raw);
  if (!parsed.ok) return false;
  const plan = applyPostExpense({ existing: mode === "patch" ? stored : undefined, input: parsed.value, tripId: stored.tripId, postId: stored.postId, id: stored.id,
    createdAt: stored.createdAt, memberIds: [...stored.payments, ...stored.shares].map((row) => row.userId) });
  if (!plan.ok) return false;
  const { expense } = plan.value;
  return expense.totalAmount === stored.totalAmount && expense.currency === stored.currency && expense.breakdown === stored.breakdown
    && rowsKey(expense.payments) === rowsKey(stored.payments) && rowsKey(expense.shares) === rowsKey(stored.shares);
};
/** What the first successful save left stored for this post, read inside the transaction (a retry never writes). */
const readSavedPost = async (scope: TripPostReadScope, post: Post, userId: ObjectId) => {
  const photos = await scope.listPhotos(post.id);
  if (!photos.ok) return photos;
  const expense = await scope.findExpense(post.id);
  if (!expense.ok) return expense;
  let activity: Activity | undefined, participation: ActivityParticipation | undefined;
  if (post.activityId !== null) {
    const activities = await scope.listActivities();
    if (!activities.ok) return activities;
    activity = activities.value.find((candidate) => candidate.id === post.activityId);
    const records = await scope.listUserParticipations(userId);
    if (!records.ok) return records;
    participation = records.value.find((record) => record.activityId === post.activityId);
  }
  const named = expense.value === undefined ? [] : [...new Set([...expense.value.payments, ...expense.value.shares].map((row) => row.userId))];
  const members = named.length === 0 ? ok([] as ObjectId[]) : await scope.listMemberUserIds(named);
  if (!members.ok) return members;
  return ok({ photos: photos.value, expenseRecord: expense.value, activity, participation,
    expense: expense.value === undefined ? undefined : describePostExpense(expense.value, members.value) });
};
/**
 * A client post id that already exists. It is the retry of this author's own save when the body is the same one stored (answers the saved
 * result, reconstructed from what is persisted, without writing); a post of another Trip or author, or a different body, is the same
 * generic conflict. Nothing here writes.
 */
const answerPostRetry = async (scope: TripPostReadScope, payload: CreateTripPostPayload, owner: { id: ObjectId; tripId: ObjectId; authorId: ObjectId },
  keys: string[] | undefined): AsyncResult<CreateTripPostResult> => {
  if (owner.tripId !== payload.tripId || owner.authorId !== payload.authenticatedUserId) return requestConflict();
  const post = await scope.find(owner.id);
  if (!post.ok) return post;
  if (post.value === undefined) return requestConflict();
  const saved = await readSavedPost(scope, post.value, payload.authenticatedUserId);
  if (!saved.ok) return saved;
  const { photos, expenseRecord, activity, participation, expense } = saved.value;
  const same = isSameRequest({ post: post.value, activity: activity ?? null, photoKeys: photos.map((photo) => photo.s3Key), hasExpense: expenseRecord !== undefined },
    { description: payload.description, mapsUrl: payload.mapsUrl, activityId: payload.activityId, parentPostId: payload.parentPostId,
      transportId: payload.transportId, newActivity: payload.newActivity, photoKeys: keys, expenseSent: payload.expense !== undefined,
      expenseMatches: expenseMatchesStored(payload.expense, expenseRecord) });
  if (!same) return alreadySaved(post.value.id);
  if (payload.newActivity !== undefined && (activity === undefined || participation === undefined)) return alreadySaved(post.value.id);
  return ok({ outcome: "created" as const, post: post.value,
    ...(payload.newActivity !== undefined && activity !== undefined && participation !== undefined ? { activity, participation } : {}),
    ...(keys !== undefined ? { photos: photos.map((photo) => ({ id: photo.id, order: photo.order })) } : {}),
    ...(expense ? { expense } : {}) });
};
/** The PATCH with `newActivity.id` whose activity is already linked to the post: same save when the content is the stored one. */
const answerLinkRetry = async (scope: TripPostReadScope, payload: LinkTripPostToNewActivityPayload, post: Post, keys: string[] | undefined):
  AsyncResult<LinkTripPostToNewActivityResult> => {
  const saved = await readSavedPost(scope, post, payload.authenticatedUserId);
  if (!saved.ok) return saved;
  const { photos, expenseRecord, activity, participation, expense } = saved.value, wanted = payload.newActivity;
  // An activity with that id created by someone else is not the requester's save: generic conflict, no reason.
  if (activity !== undefined && activity.createdBy !== payload.authenticatedUserId) return requestConflict();
  const fields = ["description", "mapsUrl", "parentPostId", "transportId"] as const;
  const postSame = fields.every((field) => !Object.hasOwn(payload, field) || payload[field] === undefined || payload[field] === post[field]);
  const photosSame = keys === undefined || keys.every((key) => photos.some((photo) => photo.s3Key === key));
  const expenseSame = payload.expense === undefined || expenseMatchesStored(payload.expense, expenseRecord, "patch");
  const activitySame = activity !== undefined && wanted.title === activity.title && wanted.scheduledAt.getTime() === activity.scheduledAt.getTime()
    && (wanted.durationMinutes ?? null) === activity.durationMinutes && (wanted.description ?? null) === activity.description
    && (wanted.mapsUrl ?? null) === activity.mapsUrl;
  if (!postSame || !photosSame || !expenseSame || !activitySame || participation === undefined) return alreadySaved(post.id);
  return ok({ outcome: "linked" as const, post, activity, participation,
    ...(keys !== undefined ? { photos: photos.map((photo) => ({ id: photo.id, order: photo.order })) } : {}),
    ...(payload.expense !== undefined && expense ? { expense } : {}) });
};

/** `post.created` (and `activity.created` when the save created a spontaneous activity): ids and instants only, never the actor. */
const savedNotifications = (input: { tripId: ObjectId; actorId: ObjectId; post?: Post; activity?: Activity }): MemberNotification[] => [
  ...(input.post === undefined ? [] : [{ type: "post.created" as const, tripId: input.tripId, operationRef: input.post.id, actorId: input.actorId,
    exclude: [input.actorId], createdAt: input.post.createdAt,
    payload: { postId: input.post.id, actorId: input.actorId, activityId: input.post.activityId } }]),
  ...(input.activity === undefined ? [] : [{ type: "activity.created" as const, tripId: input.tripId, operationRef: input.activity.id, actorId: input.actorId,
    exclude: [input.actorId], createdAt: input.activity.createdAt, payload: { activityId: input.activity.id, actorId: input.actorId,
      scheduledAt: input.activity.scheduledAt, durationMinutes: input.activity.durationMinutes } }]),
];

const conflictingActivityLink = () => err(new ValidationError([{ field: "activityId", code: "conflict",
  message: "Choose an existing activity or create a new one." }]));

/**
 * Retry of a save already stored, answered BEFORE the storage check: the photos of the first save may be older than the upload limit by now,
 * and a retry must answer what was stored, not `upload_too_old`. Read-only snapshot (membership/authorship first, same answers as the
 * transaction); `undefined` means no such retry and the save goes on as a new one (with the storage check).
 */
const answerCreateRetryBeforeStorage = async (posts: TripPostPort, payload: CreateTripPostPayload): AsyncResult<CreateTripPostResult | undefined> => {
  const postId = payload.postId;
  if (postId === undefined || payload.photos === undefined) return ok(undefined);
  const parsed = parsePhotoReferences({ tripId: payload.tripId, userId: payload.authenticatedUserId, photos: payload.photos });
  if (!parsed.ok) return ok(undefined);
  return posts.withReadSnapshot(payload.tripId, async (scope) => {
    const trip = await authorize(scope, payload);
    if (!trip.ok) return trip;
    const owner = await scope.findPostOwner(postId);
    if (!owner.ok) return owner;
    return owner.value === undefined ? ok(undefined) : answerPostRetry(scope, payload, owner.value, parsed.value);
  });
};
/** Same for the PATCH with `newActivity.id` whose activity the post already points to (author only, like the transaction). */
const answerLinkRetryBeforeStorage = async (posts: TripPostPort, payload: LinkTripPostToNewActivityPayload): AsyncResult<LinkTripPostToNewActivityResult | undefined> => {
  const wanted = payload.newActivity.id;
  if (wanted === undefined || payload.photos === undefined || payload.activityId != null) return ok(undefined);
  const parsed = parsePhotoReferences({ tripId: payload.tripId, userId: payload.authenticatedUserId, photos: payload.photos });
  if (!parsed.ok) return ok(undefined);
  return posts.withReadSnapshot(payload.tripId, async (scope) => {
    const trip = await authorize(scope, payload);
    if (!trip.ok) return trip;
    const post = await find(scope, payload);
    if (!post.ok) return post;
    const author = requireAuthor(post.value, payload);
    if (!author.ok) return author;
    return post.value.activityId === wanted ? answerLinkRetry(scope, payload, post.value, parsed.value) : ok(undefined);
  });
};

export const createTripPost: UseCase<CreationDependencies, CreateTripPostPayload, CreateTripPostResult, TaggedError> = {
  execute: async ({ posts, createId, now, storage }, payload) => {
    // Storage I/O happens before the transaction: the Trip lock is never held while S3 answers.
    const member = await requireMemberBeforeStorage(posts, payload);
    if (!member.ok) return member;
    const retried = await answerCreateRetryBeforeStorage(posts, payload);
    if (!retried.ok) return retried;
    if (retried.value !== undefined) return ok(retried.value);
    const verified = await verifyOptionalPhotoUploads(storage, { tripId: payload.tripId, userId: payload.authenticatedUserId, photos: payload.photos }, now);
    if (!verified.ok) return verified;
    const keys = verified.value;
    return posts.withTransaction<CreateTripPostResult>(payload.tripId, async (scope) => {
    const trip = await authorize(scope, payload);
    if (!trip.ok) return trip;
    if (payload.postId !== undefined) {
      const owner = await scope.findPostOwner(payload.postId);
      if (!owner.ok) return owner;
      if (owner.value !== undefined) return answerPostRetry(scope, payload, owner.value, keys);
    }
    const postId = payload.postId ?? createId(), createdAt = now();
    let activity: Activity | undefined;
    if (payload.newActivity !== undefined) {
      if (payload.activityId != null) return conflictingActivityLink();
      const built = await buildNewActivity(scope, trip.value, { ...payload, newActivity: payload.newActivity }, createId(), createdAt);
      if (!built.ok) return built;
      activity = built.value;
    }
    const input = { id: postId, tripId: payload.tripId, authorId: payload.authenticatedUserId,
      createdAt, description: payload.description, mapsUrl: payload.mapsUrl,
      activityId: activity?.id ?? payload.activityId, parentPostId: payload.parentPostId, transportId: payload.transportId };
    const resolved = await resolve(scope, input, activity);
    if (!resolved.ok) return resolved;
    const post = createPost(input, resolved.value);
    if (!post.ok) return post;
    const content = requirePostContent({ description: post.value.description, mapsUrl: post.value.mapsUrl, photoCount: keys?.length ?? 0 });
    if (!content.ok) return content;
    const photoPlan = keys === undefined || activity ? undefined : await planPostPhotos(scope, { tripId: payload.tripId, postId,
      uploaderId: payload.authenticatedUserId, keys, createId, uploadedAt: createdAt });
    if (photoPlan && !photoPlan.ok) return photoPlan;
    const expensePlan = await planPostExpense(scope, { tripId: payload.tripId, postId, expense: payload.expense, createId, createdAt });
    if (!expensePlan.ok) return expensePlan;
    if (!activity) {
      const saved = await scope.insert(post.value);
      if (!saved.ok) return saved;
      const photos = photoPlan && await registerPostPhotos(scope, photoPlan.value);
      if (photos && !photos.ok) return photos;
      const expense = expensePlan.value && await registerPostExpense(scope, expensePlan.value);
      if (expense && !expense.ok) return expense;
      const emitted = await emitToMembers(scope, savedNotifications({ tripId: payload.tripId, actorId: payload.authenticatedUserId, post: post.value }));
      if (!emitted.ok) return emitted;
      return ok({ outcome: "created" as const, post: post.value, ...(photos ? { photos: photos.value } : {}),
        ...(expense ? { expense: expense.value } : {}) });
    }
    const reviewed = await planAuthorAgenda(scope, payload, activity);
    if (!reviewed.ok) return reviewed;
    const { plan, records } = reviewed.value;
    // Nothing is written before a required confirmation: no activity, post or participation.
    if (plan.status === "confirmation_required") return ok({ outcome: "confirmation_required" as const,
      conflicts: plan.conflicts, activity: plan.activity });
    const activityPhotoPlan = keys === undefined ? undefined : await planPostPhotos(scope, { tripId: payload.tripId, postId,
      uploaderId: payload.authenticatedUserId, keys, createId, uploadedAt: createdAt });
    if (activityPhotoPlan && !activityPhotoPlan.ok) return activityPhotoPlan;
    const insertedActivity = await scope.insertActivity(activity);
    if (!insertedActivity.ok) return insertedActivity;
    const inserted = await scope.insert(post.value);
    if (!inserted.ok) return inserted;
    const photos = activityPhotoPlan && await registerPostPhotos(scope, activityPhotoPlan.value);
    if (photos && !photos.ok) return photos;
    const expense = expensePlan.value && await registerPostExpense(scope, expensePlan.value);
    if (expense && !expense.ok) return expense;
    const participation = await applyAuthorPlan(scope, { activity, userId: payload.authenticatedUserId, tripId: payload.tripId,
      conflicts: plan.conflicts, records, createId, updatedAt: createdAt });
    if (!participation.ok) return participation;
    const emitted = await emitToMembers(scope, savedNotifications({ tripId: payload.tripId, actorId: payload.authenticatedUserId, post: post.value, activity }));
    if (!emitted.ok) return emitted;
    return ok({ outcome: "created" as const, post: post.value, activity, participation: participation.value,
      ...(photos ? { photos: photos.value } : {}), ...(expense ? { expense: expense.value } : {}) });
    });
  },
};

/** Creates a spontaneous activity for an existing post (T55 exclusive link applies); the post keeps its publication time. */
export const linkTripPostToNewActivity: UseCase<CreationDependencies, LinkTripPostToNewActivityPayload, LinkTripPostToNewActivityResult, TaggedError> = {
  execute: async ({ posts, createId, now, storage }, payload) => {
    const member = await requireAuthorBeforeStorage(posts, payload);
    if (!member.ok) return member;
    const retried = await answerLinkRetryBeforeStorage(posts, payload);
    if (!retried.ok) return retried;
    if (retried.value !== undefined) return ok(retried.value);
    const verified = await verifyOptionalPhotoUploads(storage, { tripId: payload.tripId, userId: payload.authenticatedUserId, photos: payload.photos }, now);
    if (!verified.ok) return verified;
    const keys = verified.value;
    return posts.withTransaction<LinkTripPostToNewActivityResult>(payload.tripId, async (scope) => {
    const trip = await authorize(scope, payload);
    if (!trip.ok) return trip;
    const current = await find(scope, payload);
    if (!current.ok) return current;
    const author = requireAuthor(current.value, payload);
    if (!author.ok) return author;
    if (payload.activityId != null) return conflictingActivityLink();
    const wantedActivityId = payload.newActivity.id;
    if (wantedActivityId !== undefined) {
      if (current.value.activityId === wantedActivityId) return answerLinkRetry(scope, payload, current.value, keys);
      const taken = await scope.listActivities();
      if (!taken.ok) return taken;
      const occupant = taken.value.find((candidate) => candidate.id === wantedActivityId);
      // Own activity of this Trip that the post no longer points to (relinked by someone else): the save already happened.
      if (occupant !== undefined) return occupant.tripId === payload.tripId && occupant.createdBy === payload.authenticatedUserId
        ? alreadySaved(payload.postId) : requestConflict();
    }
    const createdAt = now();
    const built = await buildNewActivity(scope, trip.value, payload, wantedActivityId ?? createId(), createdAt);
    if (!built.ok) return built;
    const activity = built.value;
    const fields = ["description", "mapsUrl", "parentPostId", "transportId"] as const;
    const supplied = fields.filter((field) => Object.hasOwn(payload, field) && payload[field] !== undefined);
    const merged: Post = { ...current.value, ...Object.fromEntries(supplied.map((field) => [field, payload[field]])), activityId: activity.id };
    const resolved = await resolve(scope, merged, activity);
    if (!resolved.ok) return resolved;
    const post = relinkPost(merged, {}, resolved.value);
    if (!post.ok) return post;
    if (supplied.includes("description") || supplied.includes("mapsUrl")) {
      const content = await requireSavedContent(scope, post.value, keys?.length ?? 0);
      if (!content.ok) return content;
    }
    const expensePlan = await planPostExpense(scope, { tripId: payload.tripId, postId: payload.postId, expense: payload.expense, createId, createdAt });
    if (!expensePlan.ok) return expensePlan;
    const reviewed = await planAuthorAgenda(scope, payload, activity);
    if (!reviewed.ok) return reviewed;
    const { plan, records } = reviewed.value;
    if (plan.status === "confirmation_required") return ok({ outcome: "confirmation_required" as const,
      conflicts: plan.conflicts, activity: plan.activity });
    const photoPlan = keys === undefined ? undefined : await planPostPhotos(scope, { tripId: payload.tripId, postId: payload.postId,
      uploaderId: payload.authenticatedUserId, keys, createId, uploadedAt: createdAt });
    if (photoPlan && !photoPlan.ok) return photoPlan;
    const insertedActivity = await scope.insertActivity(activity);
    if (!insertedActivity.ok) return insertedActivity;
    const replaced = await scope.replace(post.value);
    if (!replaced.ok) return replaced;
    const photos = photoPlan && await registerPostPhotos(scope, photoPlan.value);
    if (photos && !photos.ok) return photos;
    const expense = expensePlan.value && await registerPostExpense(scope, expensePlan.value);
    if (expense && !expense.ok) return expense;
    const participation = await applyAuthorPlan(scope, { activity, userId: payload.authenticatedUserId, tripId: payload.tripId,
      conflicts: plan.conflicts, records, createId, updatedAt: createdAt });
    if (!participation.ok) return participation;
    // The post already existed (and was announced when it was published): only the new activity is an event.
    const emitted = await emitToMembers(scope, savedNotifications({ tripId: payload.tripId, actorId: payload.authenticatedUserId, activity }));
    if (!emitted.ok) return emitted;
    return ok({ outcome: "linked" as const, post: post.value, activity, participation: participation.value,
      ...(photos ? { photos: photos.value } : {}), ...(expense ? { expense: expense.value } : {}) });
    });
  },
};

/**
 * The diary of the Trip, newest publication first, with the card of each memory (T155). Everything the cards need is read in the same
 * snapshot: two aggregations for the likes and the comments of the whole listing, the chains counted in memory over the posts already
 * read, the root activity projected with the itinerary rule and the first photo of each post. The covers are signed after the snapshot
 * (signing talks to nobody), so the read holds no session while it happens.
 */
export const listTripPosts: UseCase<ListDependencies, TripPostPayload, TripPostCard[], TaggedError> = {
  execute: async ({ posts, storage, now }, payload) => {
    const found = await posts.withReadSnapshot(payload.tripId, async (scope) => {
      const trip = await authorize(scope, payload);
      if (!trip.ok) return trip;
      const listed = await scope.list();
      if (!listed.ok) return listed;
      const tripPosts = listed.value.filter((p) => p.tripId === payload.tripId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
      const ids = tripPosts.map((post) => post.id);
      const likes = await scope.countPostLikesByPosts(ids);
      if (!likes.ok) return likes;
      const comments = await scope.countCommentsByPosts(ids);
      if (!comments.ok) return comments;
      const activities = await scope.listActivities();
      if (!activities.ok) return activities;
      const transportIds = await scope.listTransportIds();
      if (!transportIds.ok) return transportIds;
      const photos = ids.length === 0 ? ok([] as PostPhoto[]) : await scope.listPhotosByPosts(ids);
      if (!photos.ok) return photos;
      const titles = new Map(activities.value.filter((activity) => activity.tripId === payload.tripId)
        .map((activity) => [activity.id, activity.title] as const));
      const roots = projectPostRoots(tripPosts, new Set(titles.keys()), new Set(transportIds.value));
      const descendants = countDescendantsByPost(tripPosts);
      const photoCounts = new Map<ObjectId, number>(ids.map((id) => [id, 0]));
      const covers = new Map<ObjectId, PostPhoto>();
      for (const photo of photos.value) {
        if (photo.tripId !== payload.tripId || !photoCounts.has(photo.postId)) continue;
        photoCounts.set(photo.postId, photoCounts.get(photo.postId)! + 1);
        const cover = covers.get(photo.postId);
        if (cover === undefined || photo.order < cover.order) covers.set(photo.postId, photo);
      }
      const byPost = (rows: readonly { postId: ObjectId; count: number }[]) => new Map(rows.map((row) => [row.postId, row.count] as const));
      const likesByPost = byPost(likes.value), commentsByPost = byPost(comments.value);
      return ok(tripPosts.map((post) => {
        const activityId = roots.get(post.id)?.activityId ?? null;
        const title = activityId === null ? undefined : titles.get(activityId);
        return { post, cover: covers.get(post.id), counts: {
          likeCount: likesByPost.get(post.id) ?? 0, commentCount: commentsByPost.get(post.id) ?? 0,
          descendantCount: descendants.get(post.id) ?? 0, photoCount: photoCounts.get(post.id) ?? 0,
          rootActivity: activityId !== null && title !== undefined ? { id: activityId, title } : null } };
      }));
    });
    if (!found.ok) return found;
    const withCover = found.value.filter((entry): entry is typeof entry & { cover: PostPhoto } => entry.cover !== undefined);
    // Una firma que falla deja ese recuerdo con `cover: null` (lo mismo que sin storage) y el resto del listado se sirve igual: un S3 que no
    // firma no puede dejar el diario entero, ni sus contadores, en pantalla de error.
    const signed = storage === undefined ? [] as PostPhotoView[]
      : await signPhotosWhenPossible(storage, now ?? (() => new Date()), withCover.map((entry) => entry.cover));
    const views = new Map(signed.map((view) => [view.id, view] as const));
    return ok(found.value.map(({ post, cover, counts }) => {
      const view = cover === undefined ? undefined : views.get(cover.id);
      return { ...post, ...counts,
        cover: cover === undefined || view === undefined ? null : { id: cover.id, order: cover.order, url: view.url, expiresAt: view.expiresAt } };
    }));
  },
};

export const getTripPost: UseCase<Dependencies, PostDetailPayload, Post, TaggedError> = {
  execute: ({ posts }, payload) => posts.withReadSnapshot(payload.tripId, async (scope) => {
    const trip = await authorize(scope, payload);
    return trip.ok ? find(scope, payload) : trip;
  }),
};

export const getTripPostChain: UseCase<ChainDependencies, PostDetailPayload, TripPostChainResult, TaggedError> = {
  execute: async ({ posts, storage, now }, payload) => {
    const found = await posts.withReadSnapshot(payload.tripId, async (scope) => {
      const trip = await authorize(scope, payload);
      if (!trip.ok) return trip;
      const post = await find(scope, payload);
      if (!post.ok) return post;
      const children = await scope.listChildren(post.value.id);
      if (!children.ok) return children;
      const loaded = post.value.parentPostId === null ? ok({ posts: [] as Post[], truncated: false })
        : await loadAncestors(scope, payload.tripId, post.value.parentPostId);
      if (!loaded.ok) return loaded;
      const ancestors = { ok: true as const, value: loaded.value.posts };
      const byId = new Map(ancestors.value.map((ancestor) => [ancestor.id, ancestor]));
      const chain = resolvePostChain(post.value, (id) => byId.get(id));
      const rootActivityId = chain.ok ? chain.value.rootActivityId : null;
      const activities = rootActivityId === null ? ok([] as Activity[]) : await scope.listActivities();
      if (!activities.ok) return activities;
      const rootActivityTitle = activities.value.find((activity) => activity.id === rootActivityId)?.title;
      const expense = await scope.findExpense(post.value.id);
      if (!expense.ok) return expense;
      const named = expense.value === undefined ? [] : [...new Set([...expense.value.payments, ...expense.value.shares].map((row) => row.userId))];
      const members = named.length === 0 ? ok([] as ObjectId[]) : await scope.listMemberUserIds(named);
      if (!members.ok) return members;
      const parentPost = ancestors.value[0] !== undefined && ancestors.value[0].id === post.value.parentPostId ? ancestors.value[0] : undefined;
      // La foto del padre se lee en el mismo snapshot; se firma afuera, como el listado, para no alargar la lectura con una llamada al storage.
      const parentPhotos = parentPost === undefined ? ok([] as PostPhoto[]) : await scope.listPhotos(parentPost.id);
      if (!parentPhotos.ok) return parentPhotos;
      const parentPhoto = parentPhotos.value.filter((photo) => photo.tripId === payload.tripId && photo.postId === parentPost?.id)
        .reduce<PostPhoto | undefined>((first, photo) => first === undefined || photo.order < first.order ? photo : first, undefined);
      return ok({ post: post.value, parent: parentPost === undefined ? null : { ...summarize(parentPost), thumbnail: null },
        parentPhoto,
        children: children.value.filter((child) => child.tripId === payload.tripId && child.parentPostId === post.value.id)
          .map(summarize), rootActivityId, ...(rootActivityTitle === undefined ? {} : { rootActivityTitle }),
        ...(expense.value === undefined ? {} : { expense: describePostExpense(expense.value, members.value) }) });
    });
    if (!found.ok) return found;
    const { parentPhoto, ...result } = found.value;
    // Una firma que falla (o un storage ausente) deja la minitarjeta sin miniatura: el detalle nunca falla por ella.
    if (result.parent === null || parentPhoto === undefined || storage === undefined) return ok(result);
    const signed = await signPhotosWhenPossible(storage, now ?? (() => new Date()), [parentPhoto]);
    const view = signed[0];
    return ok(view === undefined ? result
      : { ...result, parent: { ...result.parent, thumbnail: { id: parentPhoto.id, order: parentPhoto.order, url: view.url, expiresAt: view.expiresAt } } });
  },
};

/**
 * Inside the transaction, before any write: the ids a save wants to remove. An id of another post of this Trip is rejected; one that exists
 * nowhere, or in another Trip, is ignored (a retry stays a no-op and no existence is revealed). A photo removed and added back by the same
 * save (its key in `photos`) is a conflict.
 */
const checkPhotoRemovals = async (scope: TripPostScope, input: { tripId: ObjectId; postId: ObjectId; existing: readonly PostPhoto[];
  ids: readonly ObjectId[]; keys: readonly string[] | undefined }): AsyncResult<undefined> => {
  const issues: ValidationIssue[] = [];
  for (const [index, photoId] of input.ids.entries()) {
    const own = input.existing.find((photo) => photo.id === photoId);
    if (own !== undefined) {
      if (input.keys?.includes(own.s3Key)) issues.push({ field: `removePhotos[${index}].id`, code: "conflict", message: "Photo is removed and added in the same save." });
      continue;
    }
    const found = await scope.findPhoto(photoId);
    if (!found.ok) return found;
    if (found.value !== undefined && found.value.tripId === input.tripId && found.value.postId !== input.postId) {
      issues.push({ field: `removePhotos[${index}].id`, code: "not_in_post", message: "Photo does not belong to this post." });
    }
  }
  return issues.length > 0 ? err(new ValidationError(issues)) : ok(undefined);
};

/**
 * Edits the post, appends photos, removes photos by id (author only; the keys are queued for storage cleanup and the rest renumbered
 * contiguously) and/or removes the expense with `expense: null` (any current member). Retrying a key already in the post, an id already
 * removed or an expense already removed is a no-op.
 */
export const updateTripPost: UseCase<UpdateDependencies, UpdateTripPostPayload, UpdateTripPostResult, TaggedError> = {
  execute: async ({ posts, storage, createId, now }, payload) => {
    const member = await requireAuthorBeforeStorage(posts, payload);
    if (!member.ok) return member;
    const removals = payload.removePhotos === undefined ? ok(undefined) : parsePhotoRemovals(payload.removePhotos);
    if (!removals.ok) return removals;
    const removalIds = removals.value;
    const verified = await verifyOptionalPhotoUploads(storage, { tripId: payload.tripId, userId: payload.authenticatedUserId, photos: payload.photos }, now ?? (() => new Date()));
    if (!verified.ok) return verified;
    const keys = verified.value;
    if ((keys !== undefined || removalIds !== undefined || payload.expense !== undefined) && (createId === undefined || now === undefined)) {
      return err(new UnknownError("Photo and expense registration is not configured."));
    }
    return posts.withTransaction<UpdateTripPostResult>(payload.tripId, async (scope) => {
    const trip = await authorize(scope, payload);
    if (!trip.ok) return trip;
    const current = await find(scope, payload);
    if (!current.ok) return current;
    const author = requireAuthor(current.value, payload);
    if (!author.ok) return author;
    const fields = ["description", "mapsUrl", "activityId", "parentPostId", "transportId"] as const;
    const supplied = fields.filter((field) => Object.hasOwn(payload, field) && payload[field] !== undefined);
    if (supplied.length === 0 && keys === undefined && removalIds === undefined && payload.expense === undefined) {
      return err(new ValidationError([{ field: "post", code: "required", message: "An editable field is required." }]));
    }
    const merged: Post = { ...current.value, ...Object.fromEntries(supplied.map((field) => [field, payload[field]])) };
    const resolved = await resolve(scope, merged);
    if (!resolved.ok) return resolved;
    const post = relinkPost(merged, {}, resolved.value);
    if (!post.ok) return post;
    const parentId = post.value.parentPostId;
    if (parentId !== null && parentId !== current.value.parentPostId && parentId !== post.value.id) {
      // Same scope as the write: the Trip lock serializes concurrent link edits.
      const ancestors = await loadAncestors(scope, payload.tripId, parentId);
      if (!ancestors.ok) return ancestors;
      if (ancestors.value.posts.some((ancestor) => ancestor.id === post.value.id)) {
        return err(new ValidationError([{ field: "parentPostId", code: "cycle", message: "Post cannot become a descendant of itself." }]));
      }
      if (ancestors.value.truncated) {
        return err(new ValidationError([{ field: "parentPostId", code: "too_deep", message: "Post chain exceeds the supported depth." }]));
      }
    }
    const contentEdited = supplied.includes("description") || supplied.includes("mapsUrl");
    if (removalIds === undefined && contentEdited) {
      const content = await requireSavedContent(scope, post.value, keys?.length ?? 0);
      if (!content.ok) return content;
    }
    let removal: ReturnType<typeof planPhotoRemoval> | undefined;
    if (removalIds !== undefined) {
      const published = await scope.listPhotos(payload.postId);
      if (!published.ok) return published;
      const checked = await checkPhotoRemovals(scope, { tripId: payload.tripId, postId: payload.postId, existing: published.value, ids: removalIds, keys });
      if (!checked.ok) return checked;
      removal = planPhotoRemoval({ existing: published.value, ids: removalIds });
    }
    const photoPlan = keys === undefined ? undefined : await planPostPhotos(scope, { tripId: payload.tripId, postId: payload.postId,
      uploaderId: payload.authenticatedUserId, keys, createId: createId!, uploadedAt: now!(), existing: removal?.remaining });
    if (photoPlan && !photoPlan.ok) return photoPlan;
    if (removal !== undefined && (contentEdited || removal.removed.length > 0)) {
      // The minimum content counts the photos the post will have after this save.
      const finalCount = photoPlan ? photoPlan.value.photos.length : removal.remaining.length;
      const content = requirePostContent({ description: post.value.description, mapsUrl: post.value.mapsUrl, photoCount: finalCount });
      if (!content.ok) return content;
    }
    const expensePlan = payload.expense === undefined || payload.expense === null ? ok(undefined)
      : await planPostExpense(scope, { tripId: payload.tripId, postId: payload.postId, expense: payload.expense, createId: createId!, createdAt: now!() });
    if (!expensePlan.ok) return expensePlan;
    let removeExpense = false;
    if (payload.expense === null) {
      const stored = await scope.findExpense(payload.postId);
      if (!stored.ok) return stored;
      removeExpense = stored.value !== undefined;
    }
    // A photos-only or expense-only edit leaves the stored post untouched.
    if (supplied.length > 0) {
      const saved = await scope.replace(post.value);
      if (!saved.ok) return saved;
    }
    if (removal !== undefined && removal.removed.length > 0) {
      const queued = await scope.enqueueStorageDeletion([...new Set(removal.removed.map((photo) => photo.s3Key).filter((key) => key !== ""))], now!());
      if (!queued.ok) return queued;
      const deleted = await scope.deletePhotosByIds(payload.postId, removal.removed.map((photo) => photo.id));
      if (!deleted.ok) return deleted;
      if (removal.orderUpdates.length > 0) {
        const renumbered = await scope.setPhotoOrders(payload.postId, removal.orderUpdates);
        if (!renumbered.ok) return renumbered;
      }
    }
    const photos = photoPlan && await registerPostPhotos(scope, photoPlan.value);
    if (photos && !photos.ok) return photos;
    const expense = expensePlan.value && await registerPostExpense(scope, expensePlan.value);
    if (expense && !expense.ok) return expense;
    if (removeExpense) {
      const cleared = await scope.deleteExpense(payload.postId);
      if (!cleared.ok) return cleared;
    }
    const listed: PostPhotoRef[] | undefined = photos ? photos.value : removal?.remaining.map(({ id, order }) => ({ id, order }));
    return ok(listed || expense ? { ...post.value, ...(listed ? { photos: listed } : {}), ...(expense ? { expense: expense.value } : {}) } : post.value);
    });
  },
};

/**
 * The author or an admin deletes a memory (T126). One transaction under the Trip lock: the photo keys are queued for storage cleanup, the
 * photos, expense, comments and likes go away, and the direct children (content, photos, expense and comments kept) move under the
 * deleted post's parent, or become independent when it was a root. Any failure rolls everything back.
 */
export const deleteTripPost: UseCase<{ posts: TripPostPort; now: () => Date }, PostDetailPayload, void, TaggedError> = {
  execute: ({ posts, now }, payload) => posts.withTransaction<void>(payload.tripId, async (scope) => {
    const trip = await authorize(scope, payload);
    if (!trip.ok) return trip;
    const post = await find(scope, payload);
    if (!post.ok) return post;
    if (post.value.authorId !== payload.authenticatedUserId) {
      const role = await scope.findMemberRole(payload.authenticatedUserId);
      if (!role.ok) return role;
      if (role.value !== "admin") return err(new UnauthorizedError());
    }
    const photos = await scope.listPhotos(payload.postId);
    if (!photos.ok) return photos;
    const keys = [...new Set(photos.value.map((photo) => photo.s3Key).filter((key) => key !== ""))];
    if (keys.length > 0) {
      const queued = await scope.enqueueStorageDeletion(keys, now());
      if (!queued.ok) return queued;
    }
    for (const write of [() => scope.deletePhotos(payload.postId), () => scope.deleteExpense(payload.postId),
      () => scope.deletePostEngagement(payload.postId), () => scope.relinkChildren(payload.postId, post.value.parentPostId),
      () => scope.deletePost(payload.postId)]) {
      const done = await write();
      if (!done.ok) return done;
    }
    return ok(undefined);
  }),
};
