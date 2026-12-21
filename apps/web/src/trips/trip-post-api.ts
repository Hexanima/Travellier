import { networkCode, type ApiClientError, type HttpClient } from "../api/index.js";
import type { TripResult } from "./trip-management-api.js";
import { parseConfirmation, type ParticipationConfirmation } from "./participation-conflict.js";
import { validActivity, type ActivityResponse } from "./trip-activity-api.js";
import { valid as validParticipation, type ParticipationResponse } from "./trip-participation-api.js";

export type PostResponse = { id: string; tripId: string; authorId: string; description: string | null; mapsUrl: string | null;
  activityId: string | null; parentPostId: string | null; transportId: string | null; createdAt: string };
/**
 * One memory as the diary lists it (T155): the post plus what its card shows. `cover` is the first photo of the memory with a
 * short-lived signed URL (null when it has none or the server cannot sign it) and the counters cover likes, comments, the whole chain
 * under the post and its photos.
 */
export type PostCard = PostResponse & {
  likeCount: number; commentCount: number; descendantCount: number; photoCount: number;
  rootActivity: { id: string; title: string } | null;
  cover: { id: string; order: number; url: string; expiresAt: string } | null;
};
/** Only content fields: the publication date and the day are decided by the server and can never be sent. */
export type NewActivityInput = { id?: string; title: string; scheduledAt: string; durationMinutes?: number | null; description?: string | null; mapsUrl?: string | null };
export type ExpensePaymentRow = { userId: string; unit: "amount" | "percent"; value: number };
export type ExpenseShareRow = { userId: string; unit: "amount" | "percent" | "remainder" | "excluded"; value: number | null };
/**
 * Merge-patch: an absent key keeps what is stored. `breakdown: null` clears it; `payments`/`shares` replace the whole list
 * (`[]` clears it) and only travel as a list of rows.
 */
export type ExpenseInput = { totalAmount?: number; currency?: "ARS" | "EUR" | "USD"; breakdown?: string | null;
  payments?: ExpensePaymentRow[]; shares?: ExpenseShareRow[] };
/** `newActivity` creates the activity together with the post; the server derives its day, so `dayId` is never sent. */
export type PostInput = { id?: string; description?: string | null; mapsUrl?: string | null; parentPostId?: string | null; activityId?: string | null; transportId?: string | null;
  newActivity?: NewActivityInput; photos?: { key: string }[];
  /** `null` removes the saved expense; only the author may send `removePhotos` (ids of published photos). */
  expense?: ExpenseInput | null; removePhotos?: { id: string }[] };
/** What the server stored for the expense (the currency is null only in legacy data); payments and shares are read from the post detail. */
export type SavedExpenseResponse = { postId: string; totalAmount: number; currency: "ARS" | "EUR" | "USD" | null; breakdown: string | null };
/**
 * Expense of the post detail: what the group agreed (a legacy payer reads as one payment of 100 percent), what is missing for a
 * balance (`completeness`, derived by the server) and the users of the rows that are no longer members of the Trip.
 */
export type SavedExpenseView = SavedExpenseResponse & { payments: ExpensePaymentRow[]; shares: ExpenseShareRow[];
  completeness: { status: "complete" | "incomplete"; reasons: string[] }; formerMemberIds: string[] };
/** `activity` and `participation` are present only when a new activity was sent; `expense` only when an expense was sent. */
export type SavedPost = PostResponse & { activity?: ActivityResponse; participation?: ParticipationResponse | null; expense?: SavedExpenseResponse };
/** Summary of a chained post: the server sends only these fields for the immediate parent and the direct children. */
export type PostSummary = { id: string; authorId: string; createdAt: string; description: string | null };
/**
 * The immediate parent of the detail (T155): its summary plus its first photo with a signed URL, for the minicard of the memory it
 * comes from. `thumbnail` is null without photos, without storage, when the server cannot sign it and when it arrives malformed.
 */
export type ParentPostSummary = PostSummary & { thumbnail: { id: string; order: number; url: string; expiresAt: string } | null };
/** `parent` is the immediate parent (null when absent or not visible); `children` are only the direct children, newest first. */
export type PostDetail = { post: PostResponse; parent: ParentPostSummary | null; children: PostSummary[]; rootActivityId: string | null;
  /** Name of that activity; absent when there is none, it was deleted or the server did not send it. */
  rootActivityTitle?: string; expense?: SavedExpenseView;
  /** The detail carried an expense that could not be read: the rest of the detail is still valid, but the stored lists are unknown. */
  expenseUnreadable?: true };
export type TripPostApi = {
  list: (tripId: string) => Promise<TripResult<PostCard[]>>;
  get: (tripId: string, postId: string) => Promise<TripResult<PostDetail>>;
  create: (tripId: string, input: PostInput, confirmation?: ParticipationConfirmation) => Promise<TripResult<SavedPost>>;
  update: (tripId: string, postId: string, input: PostInput, confirmation?: ParticipationConfirmation) => Promise<TripResult<SavedPost>>;
  /** Deletes the memory (204 without a body). */
  remove: (tripId: string, postId: string) => Promise<TripResult<void>>;
};

const path = (tripId: string) => `/trips/${encodeURIComponent(tripId)}/posts`;
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const id = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{24}$/.test(value);
const nullableText = (value: unknown) => value === null || typeof value === "string";
const optionalId = (value: unknown) => value === undefined || value === null || id(value);
const timestamp = (value: unknown) => typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
/** Tolerant: extra fields and a legacy `dayId` are ignored; absent links count as null. */
const parsePost = (value: unknown, tripId: string, postId?: string): PostResponse | undefined => {
  if (!record(value) || !id(value.id) || (postId !== undefined && value.id !== postId) || value.tripId !== tripId || !id(value.authorId) ||
    !timestamp(value.createdAt) || !nullableText(value.description) || !nullableText(value.mapsUrl) ||
    !optionalId(value.activityId) || !optionalId(value.parentPostId) || !optionalId(value.transportId)) return undefined;
  return { id: value.id, tripId, authorId: value.authorId, description: value.description as string | null, mapsUrl: value.mapsUrl as string | null,
    activityId: (value.activityId as string | null | undefined) ?? null, parentPostId: (value.parentPostId as string | null | undefined) ?? null,
    transportId: (value.transportId as string | null | undefined) ?? null, createdAt: value.createdAt as string };
};
const counter = (value: unknown) => value === undefined ? 0
  : typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
/** A present cover with a malformed id, order, non-https URL or expiry reads as `undefined`; `parseCard` degrades it to `cover: null`. */
const parseCover = (value: unknown): PostCard["cover"] | undefined => {
  if (value === undefined || value === null) return null;
  if (!record(value) || !id(value.id) || typeof value.order !== "number" || !Number.isInteger(value.order) || value.order < 0 ||
    typeof value.url !== "string" || !value.url.startsWith("https://") || !timestamp(value.expiresAt)) return undefined;
  return { id: value.id, order: value.order, url: value.url, expiresAt: value.expiresAt as string };
};
/** Strict: a present root activity needs a valid id and a title; the card never shows an invented name. */
const parseRootActivity = (value: unknown): PostCard["rootActivity"] | undefined => {
  if (value === undefined || value === null) return null;
  if (!record(value) || !id(value.id) || typeof value.title !== "string") return undefined;
  return { id: value.id, title: value.title };
};
/**
 * The card of a listed memory: tolerant with the post itself (as `parsePost`) and with the card fields being absent (0 and null,
 * so a server without them still lists), strict with any value that is present.
 */
const parseCard = (value: unknown, tripId: string): PostCard | undefined => {
  const post = parsePost(value, tripId);
  if (post === undefined || !record(value)) return undefined;
  const likeCount = counter(value.likeCount), commentCount = counter(value.commentCount);
  const descendantCount = counter(value.descendantCount), photoCount = counter(value.photoCount);
  // Solo la portada se degrada: una `cover` presente y mal formada se lista como `cover: null`, igual que un recuerdo sin foto o cuyo
  // servidor no pudo firmarla, asi un unico recuerdo roto no deja el diario entero en pantalla de error. Contadores, ids y `rootActivity`
  // siguen estrictos: mostrar un numero o un nombre inventado seria peor que fallar.
  const cover = parseCover(value.cover) ?? null, rootActivity = parseRootActivity(value.rootActivity);
  if (likeCount === undefined || commentCount === undefined || descendantCount === undefined || photoCount === undefined ||
    rootActivity === undefined) return undefined;
  return { ...post, likeCount, commentCount, descendantCount, photoCount, rootActivity, cover };
};
/** Strict: a present summary with an invalid id, timestamp or text is a server failure (no content is invented). */
const parseSummary = (value: unknown): PostSummary | undefined => {
  if (!record(value) || !id(value.id) || !id(value.authorId) || !timestamp(value.createdAt) || !nullableText(value.description)) return undefined;
  return { id: value.id, authorId: value.authorId, createdAt: value.createdAt as string, description: value.description as string | null };
};
/** The parent of the detail: strict with the summary (as `parseSummary`) and tolerant with its photo, like the cover of a card. */
const parseParent = (value: unknown): ParentPostSummary | undefined => {
  const summary = parseSummary(value);
  if (summary === undefined) return undefined;
  return { ...summary, thumbnail: (record(value) ? parseCover(value.thumbnail) : null) ?? null };
};
const newestFirst = (a: PostSummary, b: PostSummary) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id);
type Raw = { ok: true; value: unknown } | { ok: false; error: ApiClientError };
const failure = (error: ApiClientError): TripResult<never> => {
  // The same id was already saved by this person: not a failure to retry with another id. The generic 409 (no reason) stays a server failure with its code.
  if (error.status === 409 && error.code === "PostRequestConflictError") {
    return error.reason === "already_saved" ? { ok: false, error: { kind: "already-saved", ...(id(error.postId) ? { postId: error.postId } : {}) } }
      : { ok: false, error: { kind: "server", code: "PostRequestConflictError" } };
  }
  if (error.status === 409 && error.code === "ParticipationConflictError") {
    const confirmation = parseConfirmation(error.details);
    return { ok: false, error: confirmation ? { kind: "participation-conflict", confirmation } : { kind: "server" } };
  }
  if (error.status === 409 && error.code === "PhotoConflictError") return { ok: false, error: { kind: "server", code: "PhotoConflictError" } };
  return { ok: false, error: { kind: error.kind, ...networkCode(error),
    ...(error.fields ? { fields: error.fields.map(({ field, code, message }) => ({ field, code, message })) } : {}) } };
};
const server: TripResult<never> = { ok: false, error: { kind: "server" } };
/** Strict, and only when the request carried an expense: it must belong to this post and have a finite amount and a known currency. */
const parseExpense = (value: unknown, tripId: string, postId: string): SavedExpenseResponse | undefined => {
  if (!record(value) || value.tripId !== tripId || value.postId !== postId || typeof value.totalAmount !== "number" || !Number.isFinite(value.totalAmount) ||
    !(value.currency === null || value.currency === undefined || value.currency === "ARS" || value.currency === "EUR" || value.currency === "USD") ||
    !nullableText(value.breakdown ?? null)) return undefined;
  return { postId, totalAmount: value.totalAmount, currency: (value.currency as SavedExpenseResponse["currency"] | undefined) ?? null, breakdown: (value.breakdown as string | null | undefined) ?? null };
};
const finiteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const parsePaymentRow = (value: unknown): ExpensePaymentRow | undefined => record(value) && id(value.userId) && (value.unit === "amount" || value.unit === "percent") &&
  finiteNumber(value.value) ? { userId: value.userId, unit: value.unit, value: value.value } : undefined;
const parseShareRow = (value: unknown): ExpenseShareRow | undefined => {
  if (!record(value) || !id(value.userId)) return undefined;
  if (value.unit === "remainder" || value.unit === "excluded") return value.value === null || value.value === undefined ? { userId: value.userId, unit: value.unit, value: null } : undefined;
  return (value.unit === "amount" || value.unit === "percent") && finiteNumber(value.value) ? { userId: value.userId, unit: value.unit, value: value.value } : undefined;
};
const rows = <T>(value: unknown, parse: (row: unknown) => T | undefined): T[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const parsed = value.map(parse);
  return parsed.every((row) => row !== undefined) ? parsed : undefined;
};
/** Strict: the detail expense must belong to this post and carry well-formed rows, completeness and former members. */
const parseExpenseView = (value: unknown, tripId: string, postId: string): SavedExpenseView | undefined => {
  const base = parseExpense(value, tripId, postId);
  if (!base || !record(value)) return undefined;
  const payments = rows(value.payments, parsePaymentRow), shares = rows(value.shares, parseShareRow);
  const completeness = value.completeness, former = value.formerMemberIds;
  if (!payments || !shares || !record(completeness) || (completeness.status !== "complete" && completeness.status !== "incomplete") ||
    !Array.isArray(completeness.reasons) || !completeness.reasons.every((reason) => typeof reason === "string") ||
    !Array.isArray(former) || !former.every(id)) return undefined;
  return { ...base, payments, shares, completeness: { status: completeness.status, reasons: completeness.reasons as string[] }, formerMemberIds: former as string[] };
};
const single = (result: Raw, tripId: string, postId?: string, withActivity = false, withExpense = false): TripResult<SavedPost> => {
  if (!result.ok) return failure(result.error);
  const parsed = record(result.value) ? parsePost(result.value.post, tripId, postId) : undefined;
  if (!parsed || !record(result.value)) return server;
  const expense = withExpense ? parseExpense(result.value.expense, tripId, parsed.id) : undefined;
  // An expense that was sent but not confirmed must not be announced as saved either.
  if (withExpense && !expense) return server;
  const withSaved = (saved: SavedPost): SavedPost => expense ? { ...saved, expense } : saved;
  if (!withActivity) return { ok: true, value: withSaved(parsed) };
  // A post saved without its activity must not be announced as a success: the activity is the point of the request.
  if (!validActivity(result.value.activity, tripId)) return server;
  const { activity, participation } = result.value;
  return { ok: true, value: withSaved({ ...parsed, activity, participation: validParticipation(participation, tripId, activity.id) ? participation : null }) };
};
/** Only content and link fields travel (null is meaningful: it clears a link): anything else on `input` (e.g. a forced createdAt) is dropped. */
const newActivityBody = (value: NewActivityInput, withId: boolean): NewActivityInput => ({ ...(withId && id(value.id) ? { id: value.id } : {}), title: value.title, scheduledAt: value.scheduledAt,
  ...(value.durationMinutes !== undefined ? { durationMinutes: value.durationMinutes } : {}),
  ...(value.description !== undefined ? { description: value.description } : {}),
  ...(value.mapsUrl !== undefined ? { mapsUrl: value.mapsUrl } : {}) });
/** Allow list of a row: only `userId`, `unit` and `value` (a row key such as the editor's `key`, or `paidBy`, never travels). */
const rowBody = (row: { userId: string; unit: string; value?: number | null }) => ({ userId: row.userId, unit: row.unit,
  ...(row.value !== undefined ? { value: row.value } : {}) });
/** Allow list: `paidBy` never travels; `null` removes the expense, a list key only travels as a list and an empty object carries nothing. */
const expenseBody = (value: ExpenseInput | null | undefined): Pick<PostInput, "expense"> => {
  if (value === null) return { expense: null };
  if (typeof value !== "object") return {};
  const expense: ExpenseInput = { ...(value.totalAmount !== undefined ? { totalAmount: value.totalAmount } : {}),
    ...(value.currency !== undefined ? { currency: value.currency } : {}), ...(value.breakdown !== undefined ? { breakdown: value.breakdown } : {}),
    ...(Array.isArray(value.payments) ? { payments: value.payments.map(rowBody) as ExpensePaymentRow[] } : {}),
    ...(Array.isArray(value.shares) ? { shares: value.shares.map(rowBody) as ExpenseShareRow[] } : {}) };
  return Object.keys(expense).length > 0 ? { expense } : {};
};
/** Only an object expense is echoed back by the server: `expense: null` removes it and the response omits it. */
const carriesExpense = (input: PostInput) => typeof expenseBody(input.expense).expense === "object" && expenseBody(input.expense).expense !== null;
/** Only the ids of valid photos travel and an empty list carries nothing. */
const removePhotosBody = (value: PostInput["removePhotos"]): Pick<PostInput, "removePhotos"> => {
  const ids = (value ?? []).filter((item) => id(item?.id)).map(({ id: photoId }) => ({ id: photoId }));
  return ids.length > 0 ? { removePhotos: ids } : {};
};
/** The confirmation of a previous 409 travels at the root of the body, never inside `newActivity`. */
const body = (input: PostInput, confirmation: ParticipationConfirmation | undefined, kind: "create" | "update"): PostInput => ({
  // A post id only travels on create and an activity id only on update (a POST ignores it, a PATCH has no post to name); a malformed id is never sent.
  ...(kind === "create" && id(input.id) ? { id: input.id } : {}),
  ...(input.description !== undefined ? { description: input.description } : {}),
  ...(input.mapsUrl !== undefined ? { mapsUrl: input.mapsUrl } : {}),
  ...(input.parentPostId !== undefined ? { parentPostId: input.parentPostId } : {}),
  ...(input.activityId !== undefined ? { activityId: input.activityId } : {}),
  ...(input.transportId !== undefined ? { transportId: input.transportId } : {}),
  ...(input.newActivity !== undefined ? { newActivity: newActivityBody(input.newActivity, kind === "update") } : {}),
  ...(input.photos !== undefined ? { photos: input.photos.map(({ key }) => ({ key })) } : {}),
  ...expenseBody(input.expense),
  ...(kind === "update" ? removePhotosBody(input.removePhotos) : {}),
  ...(confirmation ? { confirmedConflicts: confirmation.confirmedConflicts, confirmedActivity: confirmation.confirmedActivity } : {}),
});
export const createTripPostApi = (client: Pick<HttpClient, "get" | "post" | "patch" | "delete">): TripPostApi => ({
  list: async (tripId) => {
    const result: Raw = await client.get<unknown>(path(tripId));
    if (!result.ok) return failure(result.error);
    if (!record(result.value) || !Array.isArray(result.value.posts)) return server;
    const posts = result.value.posts.map((item) => parseCard(item, tripId));
    return posts.every((post) => post !== undefined) ? { ok: true, value: posts } : server;
  },
  get: async (tripId, postId) => {
    const result: Raw = await client.get<unknown>(`${path(tripId)}/${encodeURIComponent(postId)}`);
    if (!result.ok) return failure(result.error);
    const post = record(result.value) ? parsePost(result.value.post, tripId, postId) : undefined;
    if (!post || !record(result.value)) return server;
    const rootActivityId = result.value.rootActivityId;
    const rawParent = result.value.parent;
    const parent = rawParent === undefined || rawParent === null ? null : parseParent(rawParent);
    const rawChildren = result.value.children ?? [];
    if (parent === undefined || !Array.isArray(rawChildren)) return server;
    const children = rawChildren.map(parseSummary);
    if (!children.every((child) => child !== undefined)) return server;
    const rawExpense = result.value.expense;
    const expense = rawExpense === undefined ? undefined : parseExpenseView(rawExpense, tripId, postId);
    return { ok: true, value: { post, parent, children: children.sort(newestFirst), rootActivityId: id(rootActivityId) ? rootActivityId : null,
      ...(id(rootActivityId) && typeof result.value.rootActivityTitle === "string" && result.value.rootActivityTitle.trim() !== "" ? { rootActivityTitle: result.value.rootActivityTitle } : {}),
      ...(expense ? { expense } : {}), ...(rawExpense !== undefined && !expense ? { expenseUnreadable: true as const } : {}) } };
  },
  create: async (tripId, input, confirmation) => single(await client.post<unknown>(path(tripId), body(input, confirmation, "create")), tripId, undefined, input.newActivity !== undefined, carriesExpense(input)),
  update: async (tripId, postId, input, confirmation) => single(await client.patch<unknown>(`${path(tripId)}/${encodeURIComponent(postId)}`, body(input, confirmation, "update")),
    tripId, postId, input.newActivity !== undefined, carriesExpense(input)),
  remove: async (tripId, postId) => {
    const result = await client.delete<void>(`${path(tripId)}/${encodeURIComponent(postId)}`);
    return result.ok ? { ok: true, value: undefined } : failure(result.error);
  },
});
