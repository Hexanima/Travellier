import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";

import {
  type AsyncResult,
  type AuthenticatedUserProfile,
  type AvatarUpload,
  type AuthenticatedSession,
  type ObjectId,
  type RegisterUserPayload,
  type UserProfile,
  type LoginUserPayload,
  type RefreshSessionPayload,
  type RevokeSessionPayload,
  type JoinTripByCodePayload,
  type JoinTripByCodeResult,
  type JoinPublicTripPayload,
  type ListPublicTripsPayload,
  type ResolveTripInvitationPayload,
  type CreateTripPayload,
  type GetTripPayload,
  type ListUserTripsPayload,
  type UpdateTripConfigurationPayload,
  type TripListItem,
  type TripView,
  type TripDetail,
  type TripItinerary,
  type GetTripItineraryPayload,
  type GetTripBalancePayload,
  type TripBalance,
  type PublicTripPreview,
  type TripMemberSummary,
  type ListTripMembersPayload,
  type ExpelTripParticipantPayload,
  type LeaveTripPayload,
  type ChangeTripMemberRolePayload,
  type TransferTripOwnershipPayload,
  type CreateJourneyDestinationPayload,
  type UpdateJourneyDestinationPayload,
  type DeleteJourneyDestinationPayload,
  type DeleteTripPayload,
  type CreateJourneyTransportPayload,
  type UpdateJourneyTransportPayload,
  type Lodging,
  type ListTripLodgingsPayload,
  type CreateTripLodgingPayload,
  type UpdateTripLodgingPayload,
  type DeleteTripLodgingPayload,
  type JourneyTransportFields,
  type TripDestination,
  type Transport,
  type Activity,
  type ActivityAttendance,
  type ActivityParticipation,
  type SetTripActivityParticipationPayload,
  type SetTripActivityParticipationResult,
  type CreateTripActivityPayload,
  type CreateTripActivityResult,
  type UpdateTripActivityPayload,
  type UpdateTripActivityResult,
  type TripActivityPayload,
  type ActivityDetailPayload,
  type ActivityEditableFields,
  type Post,
  type CreateTripPostPayload,
  type CreateTripPostResult,
  type LinkTripPostToNewActivityPayload,
  type LinkTripPostToNewActivityResult,
  type PostConfirmationRequired,
  type UpdateTripPostPayload,
  type UpdateTripPostResult,
  type TripPostPayload,
  type TripPostCard,
  type PostDetailPayload,
  type TripPostChainResult,
  type PhotoPayload,
  type PhotoUploadPayload,
  type PhotoUploadView,
  type PostPhotoPayload,
  type PostPhotoView,
  type ListTripPhotosPayload,
  type TripPhotoPage,
  type ListUserNotificationsPayload,
  type UserNotificationPage,
  type PostEditableFields,
  type CommentView,
  type TripCommentPayload,
  type CreateTripPostCommentPayload,
  type UpdateTripPostCommentPayload,
  type TripPostLikePayload,
  type TripCommentLikePayload,
  type LikeState,
  type TripPostLikesView,
  type PushDeviceView,
  type Result,
  type ValidationIssue,
  createObjectId,
  ValidationError,
  err,
  ok,
} from "app-domain";
import { emailVerificationBridgePage, emailVerificationErrorPage } from "./auth/email-verification-page.js";
import type { AuthRateLimitRoute, AuthRateLimiter } from "./security/auth-rate-limit.js";
import { redactPath, sanitizeErrorForLog } from "./security/redact.js";
import { redactingLogger } from "./security/redacting-logger.js";
import {
  bodyLimitFor,
  contentTypeProblem,
  payloadTooLargeResponse,
  readSecurityConfig,
  tooManyRequestsResponse,
  unsupportedMediaTypeResponse,
  type SecurityConfig,
} from "./security/request-limits.js";
import { tripInvitationBridgePage, tripInvitationErrorPage } from "./trips/trip-invitation-page.js";

export interface HealthResponse {
  app: "travellier";
  status: "ready";
}

export interface ApiResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export interface ApiRequest {
  method?: string;
  url?: string;
  body?: unknown;
  authenticatedUserId?: ObjectId;
  /** Client IP as seen by the transport (API Gateway `sourceIp` or the socket); never read from X-Forwarded-For. */
  clientIp?: string;
  /** Raw `Content-Type` header, when the request carried one. */
  contentType?: string;
}

export interface AuthenticationApi {
  verifyEmailToken: (payload: { token: string }) => AsyncResult<void>;
  register: (
    payload: RegisterUserPayload,
  ) => AsyncResult<UserProfile>;
  login: (payload: LoginUserPayload) => AsyncResult<AuthenticatedSession>;
  refresh: (
    payload: RefreshSessionPayload,
  ) => AsyncResult<AuthenticatedSession>;
  logout: (payload: RevokeSessionPayload) => AsyncResult<void>;
  getProfile: (payload: { authenticatedUserId: ObjectId }) => AsyncResult<AuthenticatedUserProfile>;
  updateProfile: (payload: {
    authenticatedUserId: ObjectId;
    name?: string;
    avatar?: string | null;
  }) => AsyncResult<AuthenticatedUserProfile>;
  createAvatarUpload: (payload: { authenticatedUserId: ObjectId; contentType: string }) => AsyncResult<AvatarUpload>;
  getAvatarUrl: (payload: { authenticatedUserId: ObjectId }) => AsyncResult<{ url: string | null }>;
}

export interface ApiDependencies {
  auth?: AuthenticationApi;
  trips?: TripApi;
  pushDevices?: PushDeviceApi;
  /** Auth throttle (T102). Without it no rate limiting applies. */
  rateLimiter?: AuthRateLimiter;
}

/** Push device registration (T89). `input` is the untrusted body; the user always comes from the authenticated request. */
export interface PushDeviceApi {
  register: (payload: { authenticatedUserId: ObjectId; input: unknown }) => AsyncResult<PushDeviceView>;
  revoke: (payload: { authenticatedUserId: ObjectId; deviceId: string }) => AsyncResult<void>;
  revokeByToken: (payload: { authenticatedUserId: ObjectId; input: unknown }) => AsyncResult<void>;
}

export interface TripInvitationApi {
  joinByCode: (payload: JoinTripByCodePayload) => AsyncResult<JoinTripByCodeResult>;
  resolveInvitation?: (payload: ResolveTripInvitationPayload) => AsyncResult<void>;
}

export interface TripApi extends TripInvitationApi {
  createPost?: (payload: CreateTripPostPayload) => AsyncResult<CreateTripPostResult>;
  /** The diary with the card of each memory (counters, root activity and cover); the route keeps answering `{ posts: [...] }`. */
  listPosts?: (payload: TripPostPayload) => AsyncResult<TripPostCard[]>;
  getPost?: (payload: PostDetailPayload) => AsyncResult<Post>;
  getPostChain?: (payload: PostDetailPayload) => AsyncResult<TripPostChainResult>;
  updatePost?: (payload: UpdateTripPostPayload) => AsyncResult<UpdateTripPostResult>;
  /** Author or admin removes a memory with its photos, expense, comments and likes (T126). */
  deletePost?: (payload: PostDetailPayload) => AsyncResult<void>;
  linkPostToNewActivity?: (payload: LinkTripPostToNewActivityPayload) => AsyncResult<LinkTripPostToNewActivityResult>;
  createPhotoUploads?: (payload: PhotoUploadPayload) => AsyncResult<{ uploads: PhotoUploadView[] }>;
  getPostPhotos?: (payload: PostPhotoPayload) => AsyncResult<PostPhotoView[]>;
  getPhoto?: (payload: PhotoPayload) => AsyncResult<PostPhotoView>;
  listPhotos?: (payload: ListTripPhotosPayload) => AsyncResult<TripPhotoPage>;
  /** Personal notices of the authenticated user (T91); read-only. */
  listNotifications?: (payload: ListUserNotificationsPayload) => AsyncResult<UserNotificationPage>;
  listComments?: (payload: TripCommentPayload) => AsyncResult<CommentView[]>;
  createComment?: (payload: CreateTripPostCommentPayload) => AsyncResult<CommentView>;
  updateComment?: (payload: UpdateTripPostCommentPayload) => AsyncResult<CommentView>;
  /** Author or admin removes a comment with its likes (T126). */
  deleteComment?: (payload: Omit<UpdateTripPostCommentPayload, "text">) => AsyncResult<void>;
  likePost?: (payload: TripPostLikePayload) => AsyncResult<LikeState>;
  unlikePost?: (payload: TripPostLikePayload) => AsyncResult<LikeState>;
  likeComment?: (payload: TripCommentLikePayload) => AsyncResult<LikeState>;
  unlikeComment?: (payload: TripCommentLikePayload) => AsyncResult<LikeState>;
  getPostLikes?: (payload: TripPostLikePayload) => AsyncResult<TripPostLikesView>;
  getActivityParticipation?: (payload: ActivityDetailPayload) => AsyncResult<ActivityParticipation | null>;
  listActivityAttendance?: (payload: Omit<ActivityDetailPayload, "activityId">) => AsyncResult<ActivityAttendance[]>;
  setActivityParticipation?: (payload: SetTripActivityParticipationPayload) => AsyncResult<SetTripActivityParticipationResult>;
  createActivity?: (payload: CreateTripActivityPayload) => AsyncResult<CreateTripActivityResult>;
  listActivities?: (payload: TripActivityPayload) => AsyncResult<Activity[]>;
  getActivity?: (payload: ActivityDetailPayload) => AsyncResult<Activity>;
  updateActivity?: (payload: UpdateTripActivityPayload) => AsyncResult<UpdateTripActivityResult>;
  deleteActivity?: (payload: ActivityDetailPayload) => AsyncResult<void>;
  create?: (payload: CreateTripPayload) => AsyncResult<TripView>;
  get?: (payload: GetTripPayload) => AsyncResult<TripDetail>;
  delete?: (payload: DeleteTripPayload) => AsyncResult<void>;
  getItinerary?: (payload: GetTripItineraryPayload) => AsyncResult<TripItinerary>;
  getBalance?: (payload: GetTripBalancePayload) => AsyncResult<TripBalance>;
  list?: (payload: ListUserTripsPayload) => AsyncResult<TripListItem[]>;
  listPublic?: (payload: ListPublicTripsPayload) => AsyncResult<PublicTripPreview[]>;
  joinPublic?: (payload: JoinPublicTripPayload) => AsyncResult<JoinTripByCodeResult>;
  updateConfiguration?: (payload: UpdateTripConfigurationPayload) => AsyncResult<TripView>;
  listMembers?: (payload: ListTripMembersPayload) => AsyncResult<TripMemberSummary[]>;
  expelMember?: (payload: ExpelTripParticipantPayload) => AsyncResult<void>;
  leaveTrip?: (payload: LeaveTripPayload) => AsyncResult<void>;
  changeMemberRole?: (payload: ChangeTripMemberRolePayload) => AsyncResult<void>;
  transferOwnership?: (payload: TransferTripOwnershipPayload) => AsyncResult<void>;
  createDestination?: (payload: CreateJourneyDestinationPayload) => AsyncResult<TripDestination>;
  listDestinations?: (payload: { authenticatedUserId: ObjectId; tripId: ObjectId }) => AsyncResult<TripDestination[]>;
  updateDestination?: (payload: UpdateJourneyDestinationPayload) => AsyncResult<TripDestination>;
  deleteDestination?: (payload: DeleteJourneyDestinationPayload) => AsyncResult<void>;
  createTransport?: (payload: CreateJourneyTransportPayload) => AsyncResult<Transport>;
  listTransports?: (payload: { authenticatedUserId: ObjectId; tripId: ObjectId; destinationId: ObjectId }) => AsyncResult<Transport[]>;
  updateTransport?: (payload: UpdateJourneyTransportPayload) => AsyncResult<Transport>;
  listLodgings?: (payload: ListTripLodgingsPayload) => AsyncResult<Lodging[]>;
  createLodging?: (payload: CreateTripLodgingPayload) => AsyncResult<Lodging>;
  updateLodging?: (payload: UpdateTripLodgingPayload) => AsyncResult<Lodging>;
  deleteLodging?: (payload: DeleteTripLodgingPayload) => AsyncResult<void>;
}

export type RequestAuthenticator = (
  authorization: string | undefined,
) => Promise<{ authenticatedUserId: ObjectId } | undefined>;

export type ApiLogEntry = {
  event: "request" | "response" | "error";
  requestId: string;
  method: string;
  path: string;
  status?: number;
  durationMs?: number;
  errorCode?: string;
  errorName?: string;
  stack?: string[];
};

export type ApiLogger = (entry: ApiLogEntry) => void;

export const createHealthResponse = async (): Promise<HealthResponse> => ({
  app: "travellier",
  status: "ready",
});

const jsonResponse = (statusCode: number, payload: unknown): ApiResponse => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(payload),
});

export const invalidRequestResponse = (): ApiResponse =>
  jsonResponse(400, {
    error: {
      code: "InvalidRequest",
      message: "The request body must be valid JSON.",
    },
  });

/** Error code of a JSON error response, for logs; HTML pages have none. */
export const apiErrorCode = (response: ApiResponse): string | undefined => {
  if (response.statusCode < 400) return undefined;
  try {
    const payload = JSON.parse(response.body) as { error?: string | { code?: string } };
    return typeof payload.error === "string" ? payload.error : payload.error?.code;
  } catch {
    return undefined;
  }
};

const errorResponse = (error: { tag: string }): ApiResponse => {
  if (error instanceof ValidationError) {
    return jsonResponse(422, {
      error: {
        code: error.tag,
        message: error.message,
        fields: error.issues,
      },
    });
  }

  if (error.tag === "EmailAlreadyRegisteredError") {
    return jsonResponse(422, {
      error: {
        code: "RegistrationFailed",
        message: "Unable to register with the provided details.",
      },
    });
  }

  if (
    error.tag === "InvalidCredentialsError" ||
    error.tag === "InvalidSessionError" ||
    error.tag === "SessionExpiredError"
  ) {
    return jsonResponse(401, {
      error: {
        code: error.tag,
        message: "Authentication failed.",
      },
    });
  }

  if (error.tag === "UserNotFoundError") {
    return jsonResponse(404, {
      error: {
        code: error.tag,
        message: "Profile not found.",
      },
    });
  }

  if (error.tag === "InvalidInviteCodeError") {
    return jsonResponse(404, {
      error: { code: "InvalidInviteCodeError", message: "Invitation code not found." },
    });
  }

  if (error.tag === "TripNotFoundError") {
    return jsonResponse(404, {
      error: { code: "TripNotFoundError", message: "Trip not found." },
    });
  }

  if (error.tag === "TripMemberNotFoundError") {
    return jsonResponse(404, {
      error: { code: "TripMemberNotFoundError", message: "Trip member not found." },
    });
  }

  if (error.tag === "ActivityNotFoundError") {
    return jsonResponse(404, { error: { code: error.tag, message: "Activity not found." } });
  }
  if (error.tag === "CommentNotFoundError") {
    return jsonResponse(404, { error: { code: error.tag, message: "Comment not found." } });
  }
  if (error.tag === "PhotoNotFoundError") {
    return jsonResponse(404, { error: { code: error.tag, message: "Photo not found." } });
  }
  if (error.tag === "PhotoConflictError") {
    return jsonResponse(409, { error: { code: error.tag, message: "A photo of this upload is already registered in another post." } });
  }
  if (error.tag === "PostRequestConflictError") {
    // Generic on purpose: the same answer for another Trip, another author or a different body (it never says which).
    const saved = error as { reason?: string; postId?: string };
    if (saved.reason === "already_saved" && saved.postId !== undefined) {
      // Only for the requester's own post of this Trip: the memory was already saved (with later changes), do not republish with another id.
      return jsonResponse(409, { error: { code: error.tag, reason: saved.reason, postId: saved.postId,
        message: "This memory was already saved; refresh and open it instead of republishing." } });
    }
    return jsonResponse(409, { error: { code: error.tag, message: "This request id was already used for a different save." } });
  }
  if (error.tag === "ExpenseConflictError") {
    return jsonResponse(409, { error: { code: error.tag, message: "The post already has an expense." } });
  }
  if (error.tag === "PostNotFoundError") {
    return jsonResponse(404, { error: { code: error.tag, message: "Post not found." } });
  }
  if (error.tag === "LodgingNotFoundError") return jsonResponse(404, { error: { code: error.tag, message: "Lodging not found." } });

  if (error.tag === "DestinationNotFoundError" || error.tag === "TransportNotFoundError") {
    return jsonResponse(404, { error: { code: error.tag, message: "Journey resource not found." } });
  }
  if (error.tag === "JourneyConflictError") {
    return jsonResponse(409, { error: { code: error.tag, message: "Journey resource already exists." } });
  }
  if (error.tag === "TripOwnerProtectedError") {
    return jsonResponse(409, { error: { code: error.tag, message: "The Trip owner is protected." } });
  }
  if (error.tag === "LastDestinationError" || error.tag === "DeletionConflictError") {
    return jsonResponse(409, { error: { code: error.tag, message: error.tag === "LastDestinationError"
      ? "A Trip must have at least one destination." : "Resources with associated records cannot be deleted." } });
  }
  if (error.tag === "ItineraryConflictError") {
    return jsonResponse(409, { error: { code: error.tag, message: "Transport changes would invalidate activities or remove days with linked data." } });
  }

  if (error.tag === "UnauthorizedError") {
    return jsonResponse(403, {
      error: { code: "Forbidden", message: "This action is not allowed." },
    });
  }

  return jsonResponse(500, {
    error: {
      code: "InternalError",
      message: "Unable to process the request.",
    },
  });
};

const parsePayload = (body: unknown): Record<string, unknown> | undefined => {
  if (typeof body === "object" && body !== null && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }

  if (typeof body !== "string") {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(body);

    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

const isString = (value: unknown): value is string => typeof value === "string";

const registerPayload = (
  payload: Record<string, unknown>,
): RegisterUserPayload | undefined =>
  isString(payload.email) && isString(payload.password) &&
  (payload.name === undefined || isString(payload.name))
    ? {
        email: payload.email,
        password: payload.password,
        ...(isString(payload.name) ? { name: payload.name } : {}),
      }
    : undefined;

const loginPayload = (
  payload: Record<string, unknown>,
): LoginUserPayload | undefined =>
  isString(payload.email) && isString(payload.password)
    ? { email: payload.email, password: payload.password }
    : undefined;

const refreshTokenPayload = (
  payload: Record<string, unknown>,
): RefreshSessionPayload | undefined =>
  isString(payload.refreshToken) ? { refreshToken: payload.refreshToken } : undefined;

const createTripPayload = (payload: Record<string, unknown>): Omit<CreateTripPayload, "authenticatedUserId"> | undefined => {
  if (!isString(payload.name) || !isString(payload.primaryDestination) ||
    (Object.hasOwn(payload, "description") && !isString(payload.description) && payload.description !== null)) {
    return undefined;
  }
  return {
    name: payload.name,
    primaryDestination: payload.primaryDestination,
    ...(Object.hasOwn(payload, "description") ? { description: payload.description as string | null } : {}),
  };
};

const configurationPayload = (payload: Record<string, unknown>): Omit<UpdateTripConfigurationPayload, "authenticatedUserId" | "tripId"> | undefined => {
  const hasVisibility = Object.hasOwn(payload, "visibility");
  const hasExpense = Object.hasOwn(payload, "expenseMode");
  if ((!hasVisibility && !hasExpense) ||
    (hasVisibility && !isString(payload.visibility)) ||
    (hasExpense && !isString(payload.expenseMode))) return undefined;
  return {
    ...(hasVisibility ? { visibility: payload.visibility as UpdateTripConfigurationPayload["visibility"] } : {}),
    ...(hasExpense ? { expenseMode: payload.expenseMode as UpdateTripConfigurationPayload["expenseMode"] } : {}),
  };
};

const destinationUpdatePayload = (payload: Record<string, unknown>): Pick<UpdateJourneyDestinationPayload, "name" | "order"> | undefined => {
  const hasName = Object.hasOwn(payload, "name");
  const hasOrder = Object.hasOwn(payload, "order");
  if ((!hasName && !hasOrder) || (hasName && !isString(payload.name)) || (hasOrder && typeof payload.order !== "number")) return undefined;
  return { ...(hasName ? { name: payload.name as string } : {}), ...(hasOrder ? { order: payload.order as number } : {}) };
};

// HTTP dates are strings; MongoDB/domain steps use Date. Never infer dates for legacy clocks.
const transportDetails = (details: Record<string, unknown>): JourneyTransportFields["details"] => ({
  ...details,
  ...(Array.isArray(details.steps) ? { steps: details.steps.map((step: unknown) => {
    if (typeof step !== "object" || step === null || Array.isArray(step) || !("estimatedAt" in step)) return step;
    const value = step.estimatedAt;
    const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
      ? new Date(value) : new Date(Number.NaN);
    // Reject normalized dates such as February 30 rather than silently changing the instant.
    return { ...step, estimatedAt: Number.isFinite(date.getTime()) && date.toISOString() === value ? date : new Date(Number.NaN) };
  }) } : {}),
}) as JourneyTransportFields["details"];

const transportInstant = (value: string): Date => {
  const match = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.exec(value);
  if (!match) return new Date(Number.NaN);
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  // Validate the submitted calendar date before Date normalizes it or applies its offset.
  if (day < 1 || day > daysInMonth) return new Date(Number.NaN);
  return new Date(value);
};

/** Absent or null is allowed; a string (even outside ARS/EUR/USD) reaches the domain, which answers 422. */
const optionalCurrencyText = (value: unknown) => value === undefined || value === null || typeof value === "string";

const transportPayload = (payload: Record<string, unknown>): JourneyTransportFields | undefined => {
  if (!isString(payload.direction) || !isString(payload.type) || !isString(payload.departurePlace) ||
    !isString(payload.departureAt) || !isString(payload.arrivalPlace) || !isString(payload.arrivalAt) ||
    !(payload.costPerPerson === null || typeof payload.costPerPerson === "number") ||
    !optionalCurrencyText(payload.costCurrency) ||
    typeof payload.details !== "object" || payload.details === null || Array.isArray(payload.details)) return undefined;
  return {
    direction: payload.direction as JourneyTransportFields["direction"],
    type: payload.type as JourneyTransportFields["type"],
    departurePlace: payload.departurePlace,
    departureAt: transportInstant(payload.departureAt),
    arrivalPlace: payload.arrivalPlace,
    arrivalAt: transportInstant(payload.arrivalAt),
    costPerPerson: payload.costPerPerson,
    ...(payload.costCurrency === undefined ? {} : { costCurrency: payload.costCurrency as JourneyTransportFields["costCurrency"] }),
    details: transportDetails(payload.details as Record<string, unknown>),
  };
};

const transportUpdatePayload = (
  payload: Record<string, unknown>,
): Omit<UpdateJourneyTransportPayload, "authenticatedUserId" | "tripId" | "destinationId" | "transportId"> | undefined => {
  const fields = ["direction", "type", "departurePlace", "departureAt", "arrivalPlace", "arrivalAt", "costPerPerson", "costCurrency", "details"] as const;
  const has = (field: typeof fields[number]) => Object.hasOwn(payload, field);
  if (!fields.some(has) ||
    (["direction", "type", "departurePlace", "departureAt", "arrivalPlace", "arrivalAt"] as const)
      .some((field) => has(field) && !isString(payload[field])) ||
    (has("costPerPerson") && !(payload.costPerPerson === null || typeof payload.costPerPerson === "number")) ||
    (has("costCurrency") && !(payload.costCurrency === null || typeof payload.costCurrency === "string")) ||
    (has("details") && (typeof payload.details !== "object" || payload.details === null || Array.isArray(payload.details)))) return undefined;
  return {
    ...(has("direction") ? { direction: payload.direction as JourneyTransportFields["direction"] } : {}),
    ...(has("type") ? { type: payload.type as JourneyTransportFields["type"] } : {}),
    ...(has("departurePlace") ? { departurePlace: payload.departurePlace as string } : {}),
    ...(has("departureAt") ? { departureAt: transportInstant(payload.departureAt as string) } : {}),
    ...(has("arrivalPlace") ? { arrivalPlace: payload.arrivalPlace as string } : {}),
    ...(has("arrivalAt") ? { arrivalAt: transportInstant(payload.arrivalAt as string) } : {}),
    ...(has("costPerPerson") ? { costPerPerson: payload.costPerPerson as number | null } : {}),
    ...(has("costCurrency") ? { costCurrency: payload.costCurrency as JourneyTransportFields["costCurrency"] } : {}),
    ...(has("details") ? { details: transportDetails(payload.details as Record<string, unknown>) } : {}),
  };
};

const profileUpdatePayload = (
  payload: Record<string, unknown>,
): { name?: string; avatar?: string | null } | undefined => {
  const hasName = Object.hasOwn(payload, "name");
  const hasAvatar = Object.hasOwn(payload, "avatar");

  if (
    (!hasName && !hasAvatar) ||
    (hasName && !isString(payload.name)) ||
    (hasAvatar && !isString(payload.avatar) && payload.avatar !== null)
  ) {
    return undefined;
  }

  return {
    ...(hasName ? { name: payload.name as string } : {}),
    ...(hasAvatar ? { avatar: payload.avatar as string | null } : {}),
  };
};

/** 409 shared by the participation endpoint and activity creation: the user must confirm switching plans. */
const participationConflictResponse = ({ conflicts, activity }: Pick<PostConfirmationRequired, "conflicts" | "activity">) =>
  jsonResponse(409, { error: { code: "ParticipationConflictError",
    message: "The activity overlaps with other activities in your agenda. Confirm to switch plans.",
    conflicts: conflicts.map((c) => ({ activityId: c.activityId, reason: c.reason, scheduledAt: c.scheduledAt.toISOString(),
      durationMinutes: c.durationMinutes })),
    activity: { scheduledAt: activity.scheduledAt.toISOString(), durationMinutes: activity.durationMinutes } } });

const photoListParameters = ["limit", "cursor", "activityId", "transportId"] as const;

/**
 * Query of `GET /trips/:tripId/photos`. A malformed filter id is a 400 (like any path id); an unknown or repeated parameter
 * is a 422 that does not echo what was sent. `limit` and `cursor` travel raw: the use case validates them after the membership.
 */
const parsePhotoListQuery = (search: string):
  { invalidId: true } | { invalidId: false; error: ValidationError } | { invalidId: false; payload: Pick<ListTripPhotosPayload, "limit" | "cursor" | "activityId" | "transportId"> } => {
  const params = new URLSearchParams(search), payload: Pick<ListTripPhotosPayload, "limit" | "cursor" | "activityId" | "transportId"> = {};
  const issues: ValidationIssue[] = [];
  for (const key of new Set(params.keys())) {
    if (!(photoListParameters as readonly string[]).includes(key)) issues.push({ field: "query", code: "unknown_parameter", message: "The query has an unsupported parameter." });
    else if (params.getAll(key).length > 1) issues.push({ field: "query", code: "duplicate_parameter", message: "A query parameter was sent more than once." });
  }
  for (const key of ["activityId", "transportId"] as const) {
    const value = params.get(key);
    if (value === null) continue;
    const id = createObjectId(value);
    if (!id.ok) return { invalidId: true };
    payload[key] = id.value;
  }
  if (issues.length > 0) return { invalidId: false, error: new ValidationError(issues) };
  if (params.has("limit")) payload.limit = params.get("limit");
  if (params.has("cursor")) payload.cursor = params.get("cursor");
  return { invalidId: false, payload };
};

const notificationListParameters = ["limit", "cursor"] as const;

/**
 * Query of `GET /notifications`. An unknown or repeated parameter is a 422 that does not echo what was sent (in particular a `userId`:
 * the user is always the one of the session). `limit` and `cursor` travel raw: the use case validates them.
 */
const parseNotificationListQuery = (search: string): Result<Pick<ListUserNotificationsPayload, "limit" | "cursor">, ValidationError> => {
  const params = new URLSearchParams(search), payload: Pick<ListUserNotificationsPayload, "limit" | "cursor"> = {};
  const issues: ValidationIssue[] = [];
  for (const key of new Set(params.keys())) {
    if (!(notificationListParameters as readonly string[]).includes(key)) issues.push({ field: "query", code: "unknown_parameter", message: "The query has an unsupported parameter." });
    else if (params.getAll(key).length > 1) issues.push({ field: "query", code: "duplicate_parameter", message: "A query parameter was sent more than once." });
  }
  if (issues.length > 0) return err(new ValidationError(issues));
  if (params.has("limit")) payload.limit = params.get("limit");
  if (params.has("cursor")) payload.cursor = params.get("cursor");
  return ok(payload);
};

const activityPayload = (payload: Record<string, unknown>, creating: boolean): Result<Partial<ActivityEditableFields>, ValidationError> => {
  const invalid = (field: string, code = "invalid") => err(new ValidationError([
    { field, code, message: `Activity ${field} is ${code === "required" ? "required" : "invalid"}.` },
  ]));
  if (creating) {
    for (const field of ["title", "dayId", "scheduledAt"] as const) {
      if (!Object.hasOwn(payload, field) || payload[field] == null) return invalid(field, "required");
    }
  }
  const fields: Partial<ActivityEditableFields> = {};
  if (Object.hasOwn(payload, "title")) {
    if (!isString(payload.title)) return invalid("title");
    fields.title = payload.title;
  }
  if (Object.hasOwn(payload, "dayId")) {
    const dayId = createObjectId(isString(payload.dayId) ? payload.dayId : "");
    if (!dayId.ok) return invalid("dayId");
    fields.dayId = dayId.value;
  }
  if (Object.hasOwn(payload, "scheduledAt")) {
    const value = payload.scheduledAt;
    if (value == null) return invalid("scheduledAt", "required");
    const match = isString(value) ? /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value) : null;
    if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] ?? 0) > 59) return invalid("scheduledAt");
    const date = transportInstant(value as string);
    if (!Number.isFinite(date.getTime())) return invalid("scheduledAt");
    fields.scheduledAt = date;
  }
  for (const field of ["description", "mapsUrl"] as const) {
    if (Object.hasOwn(payload, field)) {
      if (!isString(payload[field]) && payload[field] !== null) return invalid(field);
      fields[field] = payload[field] as string | null;
    }
  }
  if (Object.hasOwn(payload, "durationMinutes")) {
    // Positivity and the destination window are domain rules; only the JSON type is checked here.
    if (typeof payload.durationMinutes !== "number" && payload.durationMinutes !== null) return invalid("durationMinutes");
    fields.durationMinutes = payload.durationMinutes;
  }
  return ok(fields);
};

/** Client-generated id (T87): exactly 24 lowercase hex characters; anything else (including null or uppercase) is invalid. */
const clientId = (value: unknown) => {
  const id = typeof value === "string" && /^[0-9a-f]{24}$/.test(value) ? createObjectId(value) : undefined;
  return id?.ok ? id.value : undefined;
};

type PostBody = Partial<PostEditableFields> & Pick<CreateTripPostPayload, "newActivity" | "dayId" | "photos" | "expense"> & { removePhotos?: unknown };
/** `removePhotos` only exists in a plain PATCH of a post: not on creation and not together with `newActivity`. */
const unsupportedRemovePhotos = () => errorResponse(new ValidationError([
  { field: "removePhotos", code: "unsupported", message: "removePhotos is only accepted when editing a post without newActivity." },
]));
const postPayload = (payload: Record<string, unknown>): Result<PostBody, ValidationError> => {
  const invalid = (field: string, code = "invalid") => err(new ValidationError([
    { field, code, message: `Post ${field} is ${code === "required" ? "required" : "invalid"}.` },
  ]));
  const fields: PostBody = {};
  // Photo references are validated by the domain (all failures are reported together with the storage checks).
  if (Object.hasOwn(payload, "photos")) fields.photos = payload.photos;
  // Only the list type is checked here; ids, duplicates and the limit are domain rules (and it only applies to a PATCH of a post).
  if (Object.hasOwn(payload, "removePhotos")) {
    if (!Array.isArray(payload.removePhotos)) return invalid("removePhotos");
    fields.removePhotos = payload.removePhotos;
  }
  // Only the JSON type is checked here; the amount, currency and unsupported keys are domain rules. `null` removes the stored expense
  // (a PATCH of a post); the domain rejects it on creation and when a spontaneous activity is linked.
  if (Object.hasOwn(payload, "expense")) {
    if (payload.expense !== null && (typeof payload.expense !== "object" || Array.isArray(payload.expense))) return invalid("expense");
    fields.expense = payload.expense;
  }
  // A client dayId never reaches the post (ignored like createdAt); only a new activity uses it, and it is optional:
  // when absent the domain derives the slice from scheduledAt.
  if (Object.hasOwn(payload, "newActivity") && payload.dayId != null) {
    const dayId = createObjectId(isString(payload.dayId) ? payload.dayId : "");
    if (!dayId.ok) return invalid("dayId");
    fields.dayId = dayId.value;
  }
  for (const field of ["activityId", "parentPostId", "transportId"] as const) {
    if (!Object.hasOwn(payload, field)) continue;
    if (payload[field] === null) { fields[field] = null; continue; }
    const id = createObjectId(isString(payload[field]) ? payload[field] : "");
    if (!id.ok) return invalid(field);
    fields[field] = id.value;
  }
  for (const field of ["description", "mapsUrl"] as const) {
    if (!Object.hasOwn(payload, field)) continue;
    if (!isString(payload[field]) && payload[field] !== null) return invalid(field);
    fields[field] = payload[field] as string | null;
  }
  if (Object.hasOwn(payload, "newActivity")) {
    const value = payload.newActivity;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return invalid("newActivity");
    // activityPayload requires a dayId for standalone activities; here it is optional, so only the other fields are used.
    const parsed = activityPayload({ ...value, dayId: fields.dayId ?? "0".repeat(24) }, true);
    if (!parsed.ok) return parsed;
    fields.newActivity = { title: parsed.value.title!, scheduledAt: parsed.value.scheduledAt!,
      description: parsed.value.description, mapsUrl: parsed.value.mapsUrl, durationMinutes: parsed.value.durationMinutes };
    // Optional client-generated id of the activity (T87): lowercase ObjectId hex; a PATCH retry that repeats it is the same save.
    if (Object.hasOwn(value, "id")) {
      const activityId = clientId((value as Record<string, unknown>).id);
      if (activityId === undefined) return invalid("newActivity.id");
      fields.newActivity.id = activityId;
    }
  }
  return ok(fields);
};

const unavailableResponse = (): ApiResponse =>
  jsonResponse(503, {
    error: {
      code: "ServiceUnavailable",
      message: "API service is not configured.",
    },
  });

export const handleApiRequest = async (
  requestWithQuery: ApiRequest,
  dependencies: ApiDependencies = {},
): Promise<ApiResponse> => {
  // Routes without declared query parameters ignore the query string: they match on the path only.
  // Only /notifications and /trips/:id/photos read it, from `requestWithQuery.url`.
  const request: ApiRequest = { ...requestWithQuery, url: requestWithQuery.url?.split("?")[0] };
  if (request.method === "GET" && request.url === "/health") {
    return jsonResponse(200, await createHealthResponse());
  }

  if (request.body !== undefined && request.body !== "" && contentTypeProblem(request.contentType)) {
    return unsupportedMediaTypeResponse();
  }

  const payload = parsePayload(request.body);
  const auth = dependencies.auth;
  // Counts the attempt before any password hashing or user lookup; undefined means "go on".
  const limitAuth = async (route: AuthRateLimitRoute, email?: string): Promise<ApiResponse | undefined> => {
    if (dependencies.rateLimiter === undefined) return undefined;
    const decision = await dependencies.rateLimiter.check(route, { ip: request.clientIp, ...(email === undefined ? {} : { email }) });
    return decision.allowed ? undefined : tooManyRequestsResponse(decision.retryAfterSeconds);
  };

  if (request.method === "POST" && request.url === "/trips/join") {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    if (payload === undefined || !isString(payload.code)) return invalidRequestResponse();
    if (dependencies.trips === undefined) return unavailableResponse();
    const result = await dependencies.trips.joinByCode({
      authenticatedUserId: request.authenticatedUserId,
      code: payload.code,
    });
    return result.ok ? jsonResponse(200, result.value) : errorResponse(result.error);
  }

  if (request.method === "POST" && request.url === "/trips") {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const input = payload === undefined ? undefined : createTripPayload(payload);
    if (input === undefined) return invalidRequestResponse();
    if (dependencies.trips?.create === undefined) return unavailableResponse();
    const result = await dependencies.trips.create({ authenticatedUserId: request.authenticatedUserId, ...input });
    return result.ok ? jsonResponse(201, { trip: result.value }) : errorResponse(result.error);
  }

  if (request.method === "GET" && request.url === "/trips") {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    if (dependencies.trips?.list === undefined) return unavailableResponse();
    const result = await dependencies.trips.list({ authenticatedUserId: request.authenticatedUserId });
    return result.ok ? jsonResponse(200, { trips: result.value }) : errorResponse(result.error);
  }

  if (request.method === "GET" && request.url === "/trips/public") {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    if (dependencies.trips?.listPublic === undefined) return unavailableResponse();
    const result = await dependencies.trips.listPublic({ authenticatedUserId: request.authenticatedUserId });
    return result.ok ? jsonResponse(200, { trips: result.value }) : errorResponse(result.error);
  }

  const publicJoinMatch = request.url?.match(/^\/trips\/([^/?]+)\/join$/);
  if (request.method === "POST" && publicJoinMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId(publicJoinMatch[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    if (dependencies.trips?.joinPublic === undefined) return unavailableResponse();
    const result = await dependencies.trips.joinPublic({ authenticatedUserId: request.authenticatedUserId, tripId: tripId.value });
    return result.ok ? jsonResponse(200, result.value) : errorResponse(result.error);
  }

  const itineraryMatch = request.url?.match(/^\/trips\/([^/?]+)\/itinerary$/);
  if (request.method === "GET" && itineraryMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId(itineraryMatch[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    if (dependencies.trips?.getItinerary === undefined) return unavailableResponse();
    const result = await dependencies.trips.getItinerary({ authenticatedUserId: request.authenticatedUserId, tripId: tripId.value });
    return result.ok ? jsonResponse(200, { itinerary: result.value }) : errorResponse(result.error);
  }

  const balanceMatch = request.url?.match(/^\/trips\/([^/?]+)\/balance$/);
  if (request.method === "GET" && balanceMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId(balanceMatch[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    if (dependencies.trips?.getBalance === undefined) return unavailableResponse();
    const result = await dependencies.trips.getBalance({ authenticatedUserId: request.authenticatedUserId, tripId: tripId.value });
    return result.ok ? jsonResponse(200, { balance: result.value }) : errorResponse(result.error);
  }

  const participationMatch = request.url?.match(/^\/trips\/([^/?]+)\/activities\/([^/?]+)\/participation$/);
  if (participationMatch && (request.method === "GET" || request.method === "PUT")) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId(participationMatch[1] ?? "");
    const activityId = createObjectId(participationMatch[2] ?? "");
    if (!tripId.ok || !activityId.ok) return invalidRequestResponse();
    const context = { tripId: tripId.value, activityId: activityId.value, authenticatedUserId: request.authenticatedUserId };
    if (request.method === "GET") {
      if (!dependencies.trips?.getActivityParticipation) return unavailableResponse();
      const result = await dependencies.trips.getActivityParticipation(context);
      return result.ok ? jsonResponse(200, { participation: result.value }) : errorResponse(result.error);
    }
    if (!payload) return invalidRequestResponse();
    if (!dependencies.trips?.setActivityParticipation) return unavailableResponse();
    const result = await dependencies.trips.setActivityParticipation({ ...context, status: payload.status,
      confirmedConflicts: payload.confirmedConflicts, confirmedActivity: payload.confirmedActivity });
    if (!result.ok) return errorResponse(result.error);
    if (result.value.outcome === "saved") return jsonResponse(200, { participation: result.value.participation });
    return participationConflictResponse(result.value);
  }

  const attendanceMatch = request.url?.match(/^\/trips\/([^/?]+)\/attendance$/);
  if (request.method === "GET" && attendanceMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId(attendanceMatch[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    if (!dependencies.trips?.listActivityAttendance) return unavailableResponse();
    const result = await dependencies.trips.listActivityAttendance({ tripId: tripId.value, authenticatedUserId: request.authenticatedUserId });
    return result.ok ? jsonResponse(200, { attendance: result.value }) : errorResponse(result.error);
  }

  // Likes are idempotent PUT/DELETE; identity comes only from the token and no body is required or read.
  const postLikeMatch = request.url?.match(/^\/trips\/([^/?]+)\/posts\/([^/?]+)\/like$/);
  const commentLikeMatch = request.url?.match(/^\/trips\/([^/?]+)\/posts\/([^/?]+)\/comments\/([^/?]+)\/like$/);
  const postLikesMatch = request.url?.match(/^\/trips\/([^/?]+)\/posts\/([^/?]+)\/likes$/);
  const likeWrite = request.method === "PUT" || request.method === "DELETE";
  if ((likeWrite && (postLikeMatch || commentLikeMatch)) || (request.method === "GET" && postLikesMatch)) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const found = (postLikeMatch ?? commentLikeMatch ?? postLikesMatch)!;
    const tripId = createObjectId(found[1] ?? ""), postId = createObjectId(found[2] ?? "");
    const commentId = commentLikeMatch ? createObjectId(commentLikeMatch[3] ?? "") : undefined;
    if (!tripId.ok || !postId.ok || (commentId !== undefined && !commentId.ok)) return invalidRequestResponse();
    const context = { tripId: tripId.value, postId: postId.value, authenticatedUserId: request.authenticatedUserId }, trips = dependencies.trips;
    if (postLikesMatch) {
      if (!trips?.getPostLikes) return unavailableResponse();
      const result = await trips.getPostLikes(context);
      return result.ok ? jsonResponse(200, result.value) : errorResponse(result.error);
    }
    if (commentId?.ok) {
      const operation = request.method === "PUT" ? trips?.likeComment : trips?.unlikeComment;
      if (!operation) return unavailableResponse();
      const result = await operation({ ...context, commentId: commentId.value });
      return result.ok ? jsonResponse(200, { like: result.value }) : errorResponse(result.error);
    }
    const operation = request.method === "PUT" ? trips?.likePost : trips?.unlikePost;
    if (!operation) return unavailableResponse();
    const result = await operation(context);
    return result.ok ? jsonResponse(200, { like: result.value }) : errorResponse(result.error);
  }

  const commentMatch = request.url?.match(/^\/trips\/([^/?]+)\/posts\/([^/?]+)\/comments(?:\/([^/?]+))?$/);
  if (commentMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId(commentMatch[1] ?? ""), postId = createObjectId(commentMatch[2] ?? "");
    const commentId = commentMatch[3] === undefined ? undefined : createObjectId(commentMatch[3]);
    if (!tripId.ok || !postId.ok || (commentId !== undefined && !commentId.ok)) return invalidRequestResponse();
    const context = { tripId: tripId.value, postId: postId.value, authenticatedUserId: request.authenticatedUserId }, trips = dependencies.trips;
    if (commentId === undefined && request.method === "GET") {
      if (!trips?.listComments) return unavailableResponse();
      const result = await trips.listComments(context);
      return result.ok ? jsonResponse(200, { comments: result.value }) : errorResponse(result.error);
    }
    if (request.method === "POST" && commentId === undefined) {
      if (!payload) return invalidRequestResponse();
      if (!trips?.createComment) return unavailableResponse();
      const result = await trips.createComment({ ...context, text: payload.text });
      return result.ok ? jsonResponse(201, { comment: result.value }) : errorResponse(result.error);
    }
    if (request.method === "PATCH" && commentId?.ok) {
      if (!payload) return invalidRequestResponse();
      if (!trips?.updateComment) return unavailableResponse();
      const result = await trips.updateComment({ ...context, commentId: commentId.value, text: payload.text });
      return result.ok ? jsonResponse(200, { comment: result.value }) : errorResponse(result.error);
    }
    if (request.method === "DELETE" && commentId?.ok) {
      if (!trips?.deleteComment) return unavailableResponse();
      const result = await trips.deleteComment({ ...context, commentId: commentId.value });
      return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
    }
  }

  const notificationListMatch = request.method === "GET" ? requestWithQuery.url?.match(/^\/notifications(?:\?(.*))?$/) : null;
  if (notificationListMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const query = parseNotificationListQuery(notificationListMatch[1] ?? "");
    if (!query.ok) return errorResponse(query.error);
    const trips = dependencies.trips;
    if (!trips?.listNotifications) return unavailableResponse();
    const result = await trips.listNotifications({ authenticatedUserId: request.authenticatedUserId, ...query.value });
    return result.ok ? jsonResponse(200, { notifications: result.value.notifications.map(({ id, type, tripId, actorId, payload, createdAt }) =>
      ({ id, type, tripId, actorId, payload, createdAt })), nextCursor: result.value.nextCursor }) : errorResponse(result.error);
  }

  const photoListMatch = request.method === "GET" ? requestWithQuery.url?.match(/^\/trips\/([^/?]+)\/photos(?:\?(.*))?$/) : null;
  if (photoListMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId(photoListMatch[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    const query = parsePhotoListQuery(photoListMatch[2] ?? "");
    if (query.invalidId) return invalidRequestResponse();
    if ("error" in query) return errorResponse(query.error);
    const trips = dependencies.trips;
    if (!trips?.listPhotos) return unavailableResponse();
    const result = await trips.listPhotos({ tripId: tripId.value, authenticatedUserId: request.authenticatedUserId, ...query.payload });
    return result.ok ? jsonResponse(200, { photos: result.value.photos, nextCursor: result.value.nextCursor }) : errorResponse(result.error);
  }

  const photoUploadsMatch = request.url?.match(/^\/trips\/([^/?]+)\/photo-uploads$/);
  const postPhotosMatch = request.url?.match(/^\/trips\/([^/?]+)\/posts\/([^/?]+)\/photos$/);
  const photoMatch = request.url?.match(/^\/trips\/([^/?]+)\/photos\/([^/?]+)$/);
  if ((request.method === "POST" && photoUploadsMatch) || (request.method === "GET" && (postPhotosMatch || photoMatch))) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const found = (photoUploadsMatch ?? postPhotosMatch ?? photoMatch)!;
    const tripId = createObjectId(found[1] ?? ""), second = found[2] === undefined ? undefined : createObjectId(found[2]);
    if (!tripId.ok || (second !== undefined && !second.ok)) return invalidRequestResponse();
    const context = { tripId: tripId.value, authenticatedUserId: request.authenticatedUserId }, trips = dependencies.trips;
    if (photoUploadsMatch) {
      if (!payload) return invalidRequestResponse();
      if (!trips?.createPhotoUploads) return unavailableResponse();
      const result = await trips.createPhotoUploads({ ...context, files: payload.files });
      return result.ok ? jsonResponse(201, result.value) : errorResponse(result.error);
    }
    if (postPhotosMatch && second?.ok) {
      if (!trips?.getPostPhotos) return unavailableResponse();
      const result = await trips.getPostPhotos({ ...context, postId: second.value });
      return result.ok ? jsonResponse(200, { photos: result.value }) : errorResponse(result.error);
    }
    if (second?.ok) {
      if (!trips?.getPhoto) return unavailableResponse();
      const result = await trips.getPhoto({ ...context, photoId: second.value });
      return result.ok ? jsonResponse(200, { photo: result.value }) : errorResponse(result.error);
    }
  }

  const postListMatch = request.url?.match(/^\/trips\/([^/?]+)\/posts$/);
  const postDetailMatch = request.url?.match(/^\/trips\/([^/?]+)\/posts\/([^/?]+)$/);
  if (postListMatch || postDetailMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId((postListMatch ?? postDetailMatch)?.[1] ?? "");
    const postId = postDetailMatch ? createObjectId(postDetailMatch[2] ?? "") : undefined;
    if (!tripId.ok || (postId !== undefined && !postId.ok)) return invalidRequestResponse();
    const context = { tripId: tripId.value, authenticatedUserId: request.authenticatedUserId }, trips = dependencies.trips;
    if (postListMatch && request.method === "GET") {
      if (!trips?.listPosts) return unavailableResponse();
      const result = await trips.listPosts(context);
      return result.ok ? jsonResponse(200, { posts: result.value }) : errorResponse(result.error);
    }
    if (postListMatch && request.method === "POST") {
      if (!payload) return invalidRequestResponse();
      const parsed = postPayload(payload);
      if (!parsed.ok) return errorResponse(parsed.error);
      if (parsed.value.removePhotos !== undefined) return unsupportedRemovePhotos();
      let postIdFromClient: ObjectId | undefined;
      if (Object.hasOwn(payload, "id")) {
        postIdFromClient = clientId(payload.id);
        if (postIdFromClient === undefined) return errorResponse(new ValidationError([{ field: "id", code: "invalid", message: "Post id is invalid." }]));
      }
      if (!trips?.createPost) return unavailableResponse();
      const result = await trips.createPost({ ...context, ...parsed.value, ...(postIdFromClient === undefined ? {} : { postId: postIdFromClient }),
        confirmedConflicts: payload.confirmedConflicts, confirmedActivity: payload.confirmedActivity } as CreateTripPostPayload);
      if (!result.ok) return errorResponse(result.error);
      if (result.value.outcome === "confirmation_required") return participationConflictResponse(result.value);
      const { post, activity, participation, photos, expense } = result.value;
      return jsonResponse(201, { post, ...(activity ? { activity, participation } : {}), ...(photos ? { photos } : {}),
        ...(expense ? { expense } : {}) });
    }
    if (postId?.ok) {
      const detail = { ...context, postId: postId.value };
      if (request.method === "GET") {
        if (trips?.getPostChain) {
          const chain = await trips.getPostChain(detail);
          return chain.ok ? jsonResponse(200, chain.value) : errorResponse(chain.error);
        }
        if (!trips?.getPost) return unavailableResponse();
        const result = await trips.getPost(detail);
        return result.ok ? jsonResponse(200, { post: result.value }) : errorResponse(result.error);
      }
      if (request.method === "DELETE") {
        if (!trips?.deletePost) return unavailableResponse();
        const result = await trips.deletePost(detail);
        return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
      }
      if (request.method === "PATCH") {
        if (!payload) return invalidRequestResponse();
        const parsed = postPayload(payload);
        if (!parsed.ok) return errorResponse(parsed.error);
        if (Object.keys(parsed.value).length === 0) return invalidRequestResponse();
        if (parsed.value.newActivity !== undefined) {
          if (parsed.value.removePhotos !== undefined) return unsupportedRemovePhotos();
          if (!trips?.linkPostToNewActivity) return unavailableResponse();
          const linked = await trips.linkPostToNewActivity({ ...detail, ...parsed.value, newActivity: parsed.value.newActivity,
            confirmedConflicts: payload.confirmedConflicts, confirmedActivity: payload.confirmedActivity });
          if (!linked.ok) return errorResponse(linked.error);
          if (linked.value.outcome === "confirmation_required") return participationConflictResponse(linked.value);
          const { post, activity, participation, photos, expense } = linked.value;
          return jsonResponse(200, { post, activity, participation, ...(photos ? { photos } : {}), ...(expense ? { expense } : {}) });
        }
        if (!trips?.updatePost) return unavailableResponse();
        const result = await trips.updatePost({ ...detail, ...parsed.value });
        if (!result.ok) return errorResponse(result.error);
        // `photos` and `expense` only exist when the edit carried them; they are not part of the post.
        const { photos, expense, ...post } = result.value as Post & { photos?: unknown; expense?: unknown };
        return jsonResponse(200, { post, ...(photos ? { photos } : {}), ...(expense ? { expense } : {}) });
      }
    }
  }

  const activityListMatch = request.url?.match(/^\/trips\/([^/?]+)\/activities$/);
  const activityDetailMatch = request.url?.match(/^\/trips\/([^/?]+)\/activities\/([^/?]+)$/);
  if (activityListMatch || activityDetailMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId((activityListMatch ?? activityDetailMatch)?.[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    const activityId = activityDetailMatch ? createObjectId(activityDetailMatch[2] ?? "") : undefined;
    if (activityId !== undefined && !activityId.ok) return invalidRequestResponse();
    const context = { tripId: tripId.value, authenticatedUserId: request.authenticatedUserId };
    const trips = dependencies.trips;
    if (activityListMatch && request.method === "GET") {
      if (!trips?.listActivities) return unavailableResponse();
      const result = await trips.listActivities(context);
      return result.ok ? jsonResponse(200, { activities: result.value }) : errorResponse(result.error);
    }
    if (activityListMatch && request.method === "POST") {
      if (!payload) return invalidRequestResponse();
      const parsed = activityPayload(payload, true);
      if (!parsed.ok) return errorResponse(parsed.error);
      if (!trips?.createActivity) return unavailableResponse();
      const result = await trips.createActivity({ ...context, ...parsed.value,
        confirmedConflicts: payload.confirmedConflicts, confirmedActivity: payload.confirmedActivity } as CreateTripActivityPayload);
      if (!result.ok) return errorResponse(result.error);
      return result.value.outcome === "created"
        ? jsonResponse(201, { activity: result.value.activity, participation: result.value.participation })
        : participationConflictResponse(result.value);
    }
    if (activityId?.ok) {
      const detail = { ...context, activityId: activityId.value };
      if (request.method === "GET") {
        if (!trips?.getActivity) return unavailableResponse();
        const result = await trips.getActivity(detail);
        return result.ok ? jsonResponse(200, { activity: result.value }) : errorResponse(result.error);
      }
      if (request.method === "PATCH") {
        if (!payload) return invalidRequestResponse();
        const parsed = activityPayload(payload, false);
        if (!parsed.ok) return errorResponse(parsed.error);
        if (Object.keys(parsed.value).length === 0) return invalidRequestResponse();
        if (!trips?.updateActivity) return unavailableResponse();
        const result = await trips.updateActivity({ ...detail, ...parsed.value });
        // `affected` (other members' agendas) is internal; only the activity is returned.
        return result.ok ? jsonResponse(200, { activity: result.value.activity }) : errorResponse(result.error);
      }
      if (request.method === "DELETE") {
        if (!trips?.deleteActivity) return unavailableResponse();
        const result = await trips.deleteActivity(detail);
        return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
      }
    }
  }

  const destinationListMatch = request.url?.match(/^\/trips\/([^/?]+)\/destinations$/);
  const destinationDetailMatch = request.url?.match(/^\/trips\/([^/?]+)\/destinations\/([^/?]+)$/);
  const transportListMatch = request.url?.match(/^\/trips\/([^/?]+)\/destinations\/([^/?]+)\/transports$/);
  const transportDetailMatch = request.url?.match(/^\/trips\/([^/?]+)\/destinations\/([^/?]+)\/transports\/([^/?]+)$/);
  if (destinationListMatch || destinationDetailMatch || transportListMatch || transportDetailMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId((destinationListMatch ?? destinationDetailMatch ?? transportListMatch ?? transportDetailMatch)?.[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    const destinationId = destinationDetailMatch || transportListMatch || transportDetailMatch
      ? createObjectId((destinationDetailMatch ?? transportListMatch ?? transportDetailMatch)?.[2] ?? "") : undefined;
    if (destinationId !== undefined && !destinationId.ok) return invalidRequestResponse();
    const actor = request.authenticatedUserId;
    if (destinationListMatch && request.method === "GET") {
      if (dependencies.trips?.listDestinations === undefined) return unavailableResponse();
      const result = await dependencies.trips.listDestinations({ authenticatedUserId: actor, tripId: tripId.value });
      return result.ok ? jsonResponse(200, { destinations: result.value }) : errorResponse(result.error);
    }
    if (destinationListMatch && request.method === "POST") {
      if (payload === undefined || !isString(payload.name)) return invalidRequestResponse();
      if (dependencies.trips?.createDestination === undefined) return unavailableResponse();
      const result = await dependencies.trips.createDestination({ authenticatedUserId: actor, tripId: tripId.value, name: payload.name });
      return result.ok ? jsonResponse(201, { destination: result.value }) : errorResponse(result.error);
    }
    if (destinationDetailMatch && request.method === "PATCH" && destinationId?.ok) {
      const update = payload === undefined ? undefined : destinationUpdatePayload(payload);
      if (update === undefined) return invalidRequestResponse();
      if (dependencies.trips?.updateDestination === undefined) return unavailableResponse();
      const result = await dependencies.trips.updateDestination({ authenticatedUserId: actor, tripId: tripId.value, destinationId: destinationId.value, ...update });
      return result.ok ? jsonResponse(200, { destination: result.value }) : errorResponse(result.error);
    }
    if (destinationDetailMatch && request.method === "DELETE" && destinationId?.ok) {
      if (dependencies.trips?.deleteDestination === undefined) return unavailableResponse();
      const result = await dependencies.trips.deleteDestination({ authenticatedUserId: actor, tripId: tripId.value, destinationId: destinationId.value });
      return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
    }
    if (transportListMatch && destinationId?.ok) {
      if (request.method === "GET") {
        if (dependencies.trips?.listTransports === undefined) return unavailableResponse();
        const result = await dependencies.trips.listTransports({ authenticatedUserId: actor, tripId: tripId.value, destinationId: destinationId.value });
        return result.ok ? jsonResponse(200, { transports: result.value }) : errorResponse(result.error);
      }
      if (request.method === "POST") {
        const input = payload === undefined ? undefined : transportPayload(payload);
        if (input === undefined) return invalidRequestResponse();
        if (dependencies.trips?.createTransport === undefined) return unavailableResponse();
        const result = await dependencies.trips.createTransport({ authenticatedUserId: actor, tripId: tripId.value, destinationId: destinationId.value, ...input });
        return result.ok ? jsonResponse(201, { transport: result.value }) : errorResponse(result.error);
      }
    }
    if (transportDetailMatch && request.method === "PATCH" && destinationId?.ok) {
      const transportId = createObjectId(transportDetailMatch[3] ?? "");
      if (!transportId.ok) return invalidRequestResponse();
      const input = payload === undefined ? undefined : transportUpdatePayload(payload);
      if (input === undefined) return invalidRequestResponse();
      if (dependencies.trips?.updateTransport === undefined) return unavailableResponse();
      const result = await dependencies.trips.updateTransport({ authenticatedUserId: actor, tripId: tripId.value,
        destinationId: destinationId.value, transportId: transportId.value, ...input });
      return result.ok ? jsonResponse(200, { transport: result.value }) : errorResponse(result.error);
    }
  }

  const lodgingListMatch = request.url?.match(/^\/trips\/([^/?]+)\/lodgings$/);
  const lodgingDetailMatch = request.url?.match(/^\/trips\/([^/?]+)\/lodgings\/([^/?]+)$/);
  if (lodgingListMatch || lodgingDetailMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId((lodgingListMatch ?? lodgingDetailMatch)?.[1] ?? "");
    const lodgingId = lodgingDetailMatch ? createObjectId(lodgingDetailMatch[2] ?? "") : undefined;
    if (!tripId.ok || (lodgingId !== undefined && !lodgingId.ok)) return invalidRequestResponse();
    const context = { authenticatedUserId: request.authenticatedUserId, tripId: tripId.value };
    if (lodgingListMatch && request.method === "GET") {
      if (dependencies.trips?.listLodgings === undefined) return unavailableResponse();
      const result = await dependencies.trips.listLodgings(context);
      return result.ok ? jsonResponse(200, { lodgings: result.value }) : errorResponse(result.error);
    }
    if (lodgingListMatch && request.method === "POST") {
      if (payload === undefined) return invalidRequestResponse();
      const { destinationId: rawDestinationId, ...lodging } = payload;
      const destinationId = createObjectId(isString(rawDestinationId) ? rawDestinationId : "");
      if (!destinationId.ok) return invalidRequestResponse();
      if (dependencies.trips?.createLodging === undefined) return unavailableResponse();
      const result = await dependencies.trips.createLodging({ ...context, destinationId: destinationId.value, lodging });
      return result.ok ? jsonResponse(201, { lodging: result.value }) : errorResponse(result.error);
    }
    if (lodgingId?.ok && request.method === "PATCH") {
      if (payload === undefined) return invalidRequestResponse();
      if (dependencies.trips?.updateLodging === undefined) return unavailableResponse();
      const result = await dependencies.trips.updateLodging({ ...context, lodgingId: lodgingId.value, lodging: payload });
      return result.ok ? jsonResponse(200, { lodging: result.value }) : errorResponse(result.error);
    }
    if (lodgingId?.ok && request.method === "DELETE") {
      if (dependencies.trips?.deleteLodging === undefined) return unavailableResponse();
      const result = await dependencies.trips.deleteLodging({ ...context, lodgingId: lodgingId.value });
      return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
    }
  }

  const leaveMatch = request.url?.match(/^\/trips\/([^/?]+)\/leave$/);
  if (request.method === "POST" && leaveMatch) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId(leaveMatch[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    if (dependencies.trips?.leaveTrip === undefined) return unavailableResponse();
    // Explicit action without body: the actor is only the JWT user; the confirmation belongs to the client.
    const result = await dependencies.trips.leaveTrip({ tripId: tripId.value, actorUserId: request.authenticatedUserId });
    return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
  }

  const memberRoleMatch = request.url?.match(/^\/trips\/([^/?]+)\/members\/([^/?]+)\/role$/);
  const transferOwnershipMatch = request.url?.match(/^\/trips\/([^/?]+)\/transfer-ownership$/);
  if ((request.method === "PUT" && memberRoleMatch) || (request.method === "POST" && transferOwnershipMatch)) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId((memberRoleMatch ?? transferOwnershipMatch)?.[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    if (payload === undefined) return invalidRequestResponse();
    const invalid = (field: string, code: string, message: string) => errorResponse(new ValidationError([{ field, code, message }]));
    if (memberRoleMatch) {
      const targetUserId = createObjectId(memberRoleMatch[2] ?? "");
      if (!targetUserId.ok) return invalidRequestResponse();
      if (payload.role !== "admin" && payload.role !== "participant") return invalid("role", "invalid", "The role must be admin or participant.");
      if (dependencies.trips?.changeMemberRole === undefined) return unavailableResponse();
      const result = await dependencies.trips.changeMemberRole({
        tripId: tripId.value, actorUserId: request.authenticatedUserId, targetUserId: targetUserId.value, role: payload.role,
      });
      return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
    }
    if (!isString(payload.userId)) return invalid("userId", "required", "The new owner is required.");
    const targetUserId = createObjectId(payload.userId);
    if (!targetUserId.ok) return invalidRequestResponse();
    if (dependencies.trips?.transferOwnership === undefined) return unavailableResponse();
    const result = await dependencies.trips.transferOwnership({ tripId: tripId.value, actorUserId: request.authenticatedUserId, targetUserId: targetUserId.value });
    return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
  }

  const membersMatch = request.url?.match(/^\/trips\/([^/?]+)\/members$/);
  const expelMemberMatch = request.url?.match(/^\/trips\/([^/?]+)\/members\/([^/?]+)$/);
  if ((request.method === "GET" && membersMatch) || (request.method === "DELETE" && expelMemberMatch)) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId((membersMatch ?? expelMemberMatch)?.[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    if (request.method === "GET") {
      if (dependencies.trips?.listMembers === undefined) return unavailableResponse();
      const result = await dependencies.trips.listMembers({
        authenticatedUserId: request.authenticatedUserId,
        tripId: tripId.value,
      });
      return result.ok
        ? jsonResponse(200, {
          members: result.value,
          currentUserId: request.authenticatedUserId,
          // Titular actual: el integrante marcado isOwner; null si el viaje aún no tiene titular válido entre sus integrantes.
          ownerId: result.value.find((member) => member.isOwner)?.userId ?? null,
        })
        : errorResponse(result.error);
    }
    const targetUserId = createObjectId(expelMemberMatch?.[2] ?? "");
    if (!targetUserId.ok) return invalidRequestResponse();
    if (dependencies.trips?.expelMember === undefined) return unavailableResponse();
    const result = await dependencies.trips.expelMember({
      tripId: tripId.value,
      actorUserId: request.authenticatedUserId,
      targetUserId: targetUserId.value,
    });
    return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
  }

  const detailMatch = request.url?.match(/^\/trips\/([^/?]+)$/);
  const configMatch = request.url?.match(/^\/trips\/([^/?]+)\/config$/);
  if (((request.method === "GET" || request.method === "DELETE") && detailMatch !== null && detailMatch !== undefined) ||
    (request.method === "PATCH" && configMatch !== null && configMatch !== undefined)) {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const tripId = createObjectId((detailMatch ?? configMatch)?.[1] ?? "");
    if (!tripId.ok) return invalidRequestResponse();
    if (request.method === "GET") {
      if (dependencies.trips?.get === undefined) return unavailableResponse();
      const result = await dependencies.trips.get({ authenticatedUserId: request.authenticatedUserId, tripId: tripId.value });
      return result.ok ? jsonResponse(200, { trip: result.value }) : errorResponse(result.error);
    }
    if (request.method === "DELETE") {
      if (dependencies.trips?.delete === undefined) return unavailableResponse();
      const result = await dependencies.trips.delete({ authenticatedUserId: request.authenticatedUserId, tripId: tripId.value });
      return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
    }
    const input = payload === undefined ? undefined : configurationPayload(payload);
    if (input === undefined) return invalidRequestResponse();
    if (dependencies.trips?.updateConfiguration === undefined) return unavailableResponse();
    const result = await dependencies.trips.updateConfiguration({ authenticatedUserId: request.authenticatedUserId, tripId: tripId.value, ...input });
    return result.ok ? jsonResponse(200, { trip: result.value }) : errorResponse(result.error);
  }

  if (request.method === "GET" && request.url !== undefined) {
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (pathname === "/invite" || pathname.startsWith("/invite/")) {
      const encodedCode = pathname.slice("/invite/".length);
      let code: string;
      try {
        code = decodeURIComponent(encodedCode);
      } catch {
        return tripInvitationErrorPage(400);
      }
      if (!/^[A-Za-z0-9-]{1,64}$/.test(code)) return tripInvitationErrorPage(400);
      if (dependencies.trips?.resolveInvitation === undefined) return tripInvitationErrorPage(503);
      const result = await dependencies.trips.resolveInvitation({ code });
      return result.ok
        ? tripInvitationBridgePage(code)
        : tripInvitationErrorPage(result.error.tag === "InvalidInviteCodeError" ? 404 : 500);
    }
    if (pathname === "/auth/verify" || pathname.startsWith("/auth/verify/")) {
      const token = pathname.slice("/auth/verify/".length);
      if (token.length === 0 || token.length > 4_096 || !/^[A-Za-z0-9_.-]+$/.test(token)) {
        return emailVerificationErrorPage();
      }
      if (auth === undefined) {
        return emailVerificationErrorPage(503);
      }

      const result = await auth.verifyEmailToken({ token });
      return result.ok
        ? emailVerificationBridgePage(token)
        : emailVerificationErrorPage(result.error.tag === "InvalidEmailVerificationTokenError" ? 400 : 500);
    }
  }

  if (request.method === "GET" && request.url === "/profile") {
    if (auth === undefined) {
      return unavailableResponse();
    }

    if (request.authenticatedUserId === undefined) {
      return jsonResponse(401, { error: "Unauthorized" });
    }

    const result = await auth.getProfile({
      authenticatedUserId: request.authenticatedUserId,
    });

    return result.ok
      ? jsonResponse(200, { profile: result.value })
      : errorResponse(result.error);
  }

  if (request.method === "POST" && request.url === "/profile/avatar-upload") {
    if (auth === undefined) return unavailableResponse();
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    if (payload === undefined || !isString(payload.contentType)) return invalidRequestResponse();
    const result = await auth.createAvatarUpload({
      authenticatedUserId: request.authenticatedUserId,
      contentType: payload.contentType,
    });
    return result.ok ? jsonResponse(200, result.value) : errorResponse(result.error);
  }

  if (request.method === "GET" && request.url === "/profile/avatar-url") {
    if (auth === undefined) return unavailableResponse();
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    const result = await auth.getAvatarUrl({ authenticatedUserId: request.authenticatedUserId });
    return result.ok ? jsonResponse(200, result.value) : errorResponse(result.error);
  }

  if (request.method === "PATCH" && request.url === "/profile") {
    const input = payload === undefined ? undefined : profileUpdatePayload(payload);

    if (input === undefined) {
      return invalidRequestResponse();
    }

    if (auth === undefined) {
      return unavailableResponse();
    }

    if (request.authenticatedUserId === undefined) {
      return jsonResponse(401, { error: "Unauthorized" });
    }

    const result = await auth.updateProfile({
      authenticatedUserId: request.authenticatedUserId,
      ...input,
    });

    return result.ok
      ? jsonResponse(200, { profile: result.value })
      : errorResponse(result.error);
  }

  if (
    request.method === "POST" &&
    request.url === "/auth/register"
  ) {
    const input = payload === undefined ? undefined : registerPayload(payload);

    if (input === undefined) {
      return invalidRequestResponse();
    }

    if (auth === undefined) {
      return unavailableResponse();
    }

    const limited = await limitAuth("register");
    if (limited !== undefined) return limited;

    const result = await auth.register(input);

    return result.ok
      ? jsonResponse(201, { user: result.value })
      : errorResponse(result.error);
  }

  if (request.method === "POST" && request.url === "/auth/login") {
    const input = payload === undefined ? undefined : loginPayload(payload);

    if (input === undefined) {
      return invalidRequestResponse();
    }

    if (auth === undefined) {
      return unavailableResponse();
    }

    const limited = await limitAuth("login", input.email);
    if (limited !== undefined) return limited;

    const result = await auth.login(input);

    if (result.ok) {
      await dependencies.rateLimiter?.succeeded("login", { ip: request.clientIp, email: input.email });
      return jsonResponse(200, result.value);
    }
    return errorResponse(result.error);
  }

  if (request.method === "POST" && request.url === "/auth/refresh") {
    const input = payload === undefined ? undefined : refreshTokenPayload(payload);

    if (input === undefined) {
      return invalidRequestResponse();
    }

    if (auth === undefined) {
      return unavailableResponse();
    }

    const limited = await limitAuth("refresh");
    if (limited !== undefined) return limited;

    const result = await auth.refresh(input);

    return result.ok ? jsonResponse(200, result.value) : errorResponse(result.error);
  }

  if (request.method === "POST" && request.url === "/auth/logout") {
    const input = payload === undefined ? undefined : refreshTokenPayload(payload);

    if (input === undefined) {
      return invalidRequestResponse();
    }

    if (auth === undefined) {
      return unavailableResponse();
    }

    const limited = await limitAuth("logout");
    if (limited !== undefined) return limited;

    const result = await auth.logout(input);

    return result.ok
      ? { statusCode: 204, headers: {}, body: "" }
      : errorResponse(result.error);
  }

  if (request.url === "/push-devices" && request.method === "PUT") {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    if (payload === undefined) return invalidRequestResponse();
    if (dependencies.pushDevices === undefined) return unavailableResponse();
    const result = await dependencies.pushDevices.register({ authenticatedUserId: request.authenticatedUserId, input: payload });
    return result.ok ? jsonResponse(200, { device: result.value }) : errorResponse(result.error);
  }

  if (request.url === "/push-devices/revoke" && request.method === "POST") {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    if (payload === undefined) return invalidRequestResponse();
    if (dependencies.pushDevices === undefined) return unavailableResponse();
    const result = await dependencies.pushDevices.revokeByToken({ authenticatedUserId: request.authenticatedUserId, input: payload });
    return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
  }

  const pushDeviceMatch = request.url?.match(/^\/push-devices\/([^/?]+)$/);
  if (pushDeviceMatch !== null && pushDeviceMatch !== undefined && request.method === "DELETE") {
    if (request.authenticatedUserId === undefined) return jsonResponse(401, { error: "Unauthorized" });
    if (dependencies.pushDevices === undefined) return unavailableResponse();
    const result = await dependencies.pushDevices.revoke({ authenticatedUserId: request.authenticatedUserId, deviceId: pushDeviceMatch[1] });
    return result.ok ? { statusCode: 204, headers: {}, body: "" } : errorResponse(result.error);
  }

  return jsonResponse(404, { error: "NotFound" });
};

class PayloadTooLargeError extends Error {}

/** Maximum time an oversized request keeps being drained (discarded) so the client can read the 413 before the connection is released. */
const DRAIN_TIMEOUT_MS = 10_000;

/**
 * Reads at most `limit` bytes: a larger Content-Length or a larger stream raises `PayloadTooLargeError`. On overflow nothing more is kept; the
 * remainder is discarded (not destroyed) so the 413 reaches the client instead of a connection reset. The stream is destroyed only if the drain
 * does not finish within the timeout.
 */
const readRequestBody = (request: IncomingMessage, limit: number): Promise<string> => {
  const declared = Number(request.headers["content-length"]);
  if (Number.isFinite(declared) && declared > limit) {
    discardRemainder(request);
    return Promise.reject(new PayloadTooLargeError());
  }
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const onData = (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > limit) {
        cleanup();
        chunks.length = 0;
        discardRemainder(request);
        reject(new PayloadTooLargeError());
        return;
      }
      chunks.push(buffer);
    };
    const onEnd = () => { cleanup(); resolve(Buffer.concat(chunks).toString("utf8")); };
    const onError = (error: Error) => { cleanup(); reject(error); };
    const cleanup = () => {
      request.off("data", onData);
      request.off("end", onEnd);
      request.off("error", onError);
    };
    request.on("data", onData);
    request.once("end", onEnd);
    request.once("error", onError);
  });
};

const discardRemainder = (request: IncomingMessage): void => {
  if (request.readableEnded || request.destroyed) return;
  const timer = setTimeout(() => request.destroy(), DRAIN_TIMEOUT_MS);
  timer.unref();
  request.once("close", () => clearTimeout(timer));
  request.resume();
};

export const defaultCorsOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "capacitor://localhost",
  "http://localhost",
  "https://localhost",
] as const;

export const createRequestHandler = (
  dependencies: ApiDependencies = {},
  authenticate?: RequestAuthenticator,
  rawLogger?: ApiLogger,
  allowedOrigins: readonly string[] = defaultCorsOrigins,
  security: SecurityConfig = readSecurityConfig({}),
) => {
  const logger = redactingLogger(rawLogger);
  const applyCors = cors<IncomingMessage>({
    origin: [...allowedOrigins],
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: false,
    preflightContinue: true,
  });

  return async (request: IncomingMessage, response: ServerResponse) => {
    const startedAt = performance.now();
    const metadata = {
      requestId: randomUUID(),
      method: request.method ?? "UNKNOWN",
      path: redactPath(request.url),
    };
    let errorCode: string | undefined;

    logger?.({ event: "request", ...metadata });
    response.once("finish", () => {
      logger?.({
        event: "response",
        ...metadata,
        status: response.statusCode,
        durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
        ...(errorCode === undefined ? {} : { errorCode }),
      });
    });

    try {
      await new Promise<void>((resolve, reject) => {
        applyCors(request, response, (error: unknown) => error ? reject(error) : resolve());
      });
      if (request.method === "OPTIONS") {
        response.writeHead(204);
        response.end();
        return;
      }
      let apiResponse: ApiResponse;
      try {
        const body = await readRequestBody(request, bodyLimitFor(request.url ?? "/", security));
        const authenticated = await authenticate?.(request.headers.authorization);
        apiResponse = await handleApiRequest(
          {
            method: request.method,
            url: request.url,
            body,
            authenticatedUserId: authenticated?.authenticatedUserId,
            ...(request.socket.remoteAddress === undefined ? {} : { clientIp: request.socket.remoteAddress }),
            ...(request.headers["content-type"] === undefined ? {} : { contentType: request.headers["content-type"] }),
          },
          dependencies,
        );
      } catch (error: unknown) {
        if (!(error instanceof PayloadTooLargeError)) throw error;
        // The rest of the body is discarded in the background (see discardRemainder); closing the socket now would reset the connection
        // and the client would never see this response.
        apiResponse = payloadTooLargeResponse();
      }
      apiResponse = { ...apiResponse, headers: { ...apiResponse.headers, "x-request-id": metadata.requestId } };
      errorCode = apiErrorCode(apiResponse);
      response.writeHead(apiResponse.statusCode, apiResponse.headers);
      response.end(apiResponse.body);
    } catch (error: unknown) {
      errorCode = "InternalServerError";
      logger?.({
        event: "error",
        ...metadata,
        ...sanitizeErrorForLog(error),
      });
      const apiResponse = jsonResponse(500, {
        error: { code: errorCode, message: "Unable to complete the request." },
      });
      if (response.headersSent) {
        response.destroy();
      } else {
        response.writeHead(apiResponse.statusCode, { ...apiResponse.headers, "x-request-id": metadata.requestId });
        response.end(apiResponse.body);
      }
    }
  };
};

export const requestHandler = createRequestHandler();

export const createApp = (
  dependencies: ApiDependencies = {},
  authenticate?: RequestAuthenticator,
  logger?: ApiLogger,
  allowedOrigins: readonly string[] = defaultCorsOrigins,
  security?: SecurityConfig,
) => createServer(createRequestHandler(dependencies, authenticate, logger, allowedOrigins, security));

const isEntrypoint =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const port = Number(process.env.PORT ?? 3000);
  createApp().listen(port, () => {
    console.log(`API listening on http://localhost:${port}`);
  });
}
