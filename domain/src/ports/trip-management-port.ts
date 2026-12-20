import type { TripDestination } from "../entities/trip-destination.js";
import type { TripMember, TripRole } from "../entities/trip-member.js";
import type { Trip, TripExpenseMode } from "../entities/trip.js";
import type { TaggedError } from "../types/error.js";
import type { AsyncResult } from "../types/result.js";
import type { ObjectId } from "../value-objects/object-id.js";

export interface TripView extends Trip {
  primaryDestination: TripDestination;
}

/** Elemento de Mis viajes: fechas UTC derivadas de los transportes (no persistidas). */
export type TripListItem = Omit<TripView, "primaryDestination"> & {
  /** Null si el viaje no tiene destino primario (datos incompletos). */
  primaryDestination: TripDestination | null;
  startAt: Date | null;
  endAt: Date | null;
};

export interface TripCreationRecord {
  trip: Trip;
  creatorMembership: TripMember;
  primaryDestination: TripDestination;
}

export interface TripConfigurationUpdate {
  expenseMode?: TripExpenseMode;
}

export interface TripManagementPort<TError extends TaggedError = TaggedError> {
  createWithAdminAndDestination: (record: TripCreationRecord) => AsyncResult<void, TError>;
  /** Undefined for a missing Trip and for somebody who is not a member: both look the same. */
  findByIdForViewer: (tripId: ObjectId, userId: ObjectId) => AsyncResult<TripView | undefined, TError>;
  listForMember: (userId: ObjectId) => AsyncResult<TripListItem[], TError>;
  findMemberRole: (tripId: ObjectId, userId: ObjectId) => AsyncResult<TripRole | undefined, TError>;
  updateConfigurationForMember: (
    tripId: ObjectId,
    userId: ObjectId,
    update: TripConfigurationUpdate,
  ) => AsyncResult<TripView | undefined, TError>;
}
