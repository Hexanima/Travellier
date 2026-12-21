import { applyLodging, parseLodgingInput, type Lodging, type LodgingInput } from "../../entities/lodging.js";
import { DestinationNotFoundError } from "../../errors/destination-not-found-error.js";
import { JourneyConflictError } from "../../errors/journey-conflict-error.js";
import { LodgingNotFoundError } from "../../errors/lodging-not-found-error.js";
import { TripNotFoundError } from "../../errors/trip-not-found-error.js";
import type { TripLodgingPort, TripLodgingScope } from "../../ports/trip-lodging-port.js";
import type { TaggedError } from "../../types/error.js";
import { err, ok, type AsyncResult } from "../../types/result.js";
import type { UseCase } from "../../types/usecase.js";
import { createObjectId, type ObjectId } from "../../value-objects/object-id.js";

export interface ListTripLodgingsPayload { authenticatedUserId: ObjectId; tripId: ObjectId }
export interface CreateTripLodgingPayload extends ListTripLodgingsPayload { destinationId: ObjectId; lodging: unknown }
export interface UpdateTripLodgingPayload extends ListTripLodgingsPayload { lodgingId: ObjectId; lodging: unknown }
export interface DeleteTripLodgingPayload extends ListTripLodgingsPayload { lodgingId: ObjectId }
interface LodgingDependencies { lodgings: TripLodgingPort }

/** Any current member manages the lodgings, like the transports. A stranger gets the same answer as for a missing Trip. */
const asMember = <T>(payload: ListTripLodgingsPayload, work: (scope: TripLodgingScope) => AsyncResult<T>) => async (scope: TripLodgingScope): AsyncResult<T> => {
  const member = await scope.isMember(payload.authenticatedUserId);
  if (!member.ok) return member;
  return member.value ? work(scope) : err(new TripNotFoundError());
};
const surroundings = async (scope: TripLodgingScope) => {
  const lodgings = await scope.listLodgings();
  if (!lodgings.ok) return lodgings;
  const context = await scope.readContext();
  return context.ok ? ok({ lodgings: lodgings.value, context: context.value }) : context;
};
const namedMembers = async (scope: TripLodgingScope, input: LodgingInput, existing?: Lodging): AsyncResult<ObjectId[]> => {
  const ids = [...input.payments ?? [], ...input.shares ?? [], ...existing?.payments ?? [], ...existing?.shares ?? []].flatMap((row) => {
    const parsed = typeof row?.userId === "string" ? createObjectId(row.userId) : undefined;
    return parsed?.ok ? [parsed.value] : [];
  });
  return ids.length === 0 ? ok([]) : scope.listMemberUserIds([...new Set(ids)]);
};

export const listTripLodgings: UseCase<LodgingDependencies, ListTripLodgingsPayload, Lodging[], TaggedError> = {
  execute: ({ lodgings }, payload) => lodgings.read(payload.tripId, asMember(payload, (scope) => scope.listLodgings())),
};

export const createTripLodging: UseCase<LodgingDependencies & { createId: () => ObjectId; now: () => Date }, CreateTripLodgingPayload, Lodging, TaggedError> = {
  execute: ({ lodgings, createId, now }, payload) => {
    const id = createId(), createdAt = now();
    return lodgings.write(payload.tripId, asMember(payload, async (scope) => {
      const input = parseLodgingInput(payload.lodging);
      if (!input.ok) return input;
      const destination = await scope.hasDestination(payload.destinationId);
      if (!destination.ok) return destination;
      if (!destination.value) return err(new DestinationNotFoundError());
      const memberIds = await namedMembers(scope, input.value);
      if (!memberIds.ok) return memberIds;
      const around = await surroundings(scope);
      if (!around.ok) return around;
      // One place per destination: changing places is another destination.
      if (around.value.lodgings.some((item) => item.destinationId === payload.destinationId)) return err(new JourneyConflictError());
      const lodging = applyLodging({ existing: undefined, input: input.value, memberIds: memberIds.value, context: around.value.context,
        identity: { id, tripId: payload.tripId, destinationId: payload.destinationId, createdAt } });
      if (!lodging.ok) return lodging;
      const saved = await scope.insertLodging(lodging.value);
      return saved.ok ? lodging : saved;
    }));
  },
};

export const updateTripLodging: UseCase<LodgingDependencies, UpdateTripLodgingPayload, Lodging, TaggedError> = {
  execute: ({ lodgings }, payload) => lodgings.write(payload.tripId, asMember(payload, async (scope) => {
    const input = parseLodgingInput(payload.lodging);
    if (!input.ok) return input;
    const around = await surroundings(scope);
    if (!around.ok) return around;
    const existing = around.value.lodgings.find((item) => item.id === payload.lodgingId);
    if (existing === undefined) return err(new LodgingNotFoundError());
    const memberIds = await namedMembers(scope, input.value, existing);
    if (!memberIds.ok) return memberIds;
    const lodging = applyLodging({ existing, input: input.value, memberIds: memberIds.value, context: around.value.context,
      identity: { id: existing.id, tripId: existing.tripId, destinationId: existing.destinationId, createdAt: existing.createdAt } });
    if (!lodging.ok) return lodging;
    const saved = await scope.replaceLodging(lodging.value);
    return saved.ok ? lodging : saved;
  })),
};

export const deleteTripLodging: UseCase<LodgingDependencies, DeleteTripLodgingPayload, void, TaggedError> = {
  execute: ({ lodgings }, payload) => lodgings.write(payload.tripId, asMember(payload, async (scope) => {
    const found = await scope.listLodgings();
    if (!found.ok) return found;
    return !found.value.some((item) => item.id === payload.lodgingId) ? err(new LodgingNotFoundError()) : scope.deleteLodging(payload.lodgingId);
  })),
};
