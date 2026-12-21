import type { Lodging, LodgingContext } from "../entities/lodging.js";
import type { AsyncResult } from "../types/result.js";
import type { ObjectId } from "../value-objects/object-id.js";

/** Everything is limited to the Trip of the scope. */
export interface TripLodgingScope {
  isMember: (userId: ObjectId) => AsyncResult<boolean>;
  hasDestination: (destinationId: ObjectId) => AsyncResult<boolean>;
  /** The current members among the given users. */
  listMemberUserIds: (userIds: readonly ObjectId[]) => AsyncResult<ObjectId[]>;
  /** Already resolved: people and nights are the ones of this moment. */
  listLodgings: () => AsyncResult<Lodging[]>;
  readContext: () => AsyncResult<LodgingContext>;
  insertLodging: (lodging: Lodging) => AsyncResult<void>;
  replaceLodging: (lodging: Lodging) => AsyncResult<void>;
  deleteLodging: (lodgingId: ObjectId) => AsyncResult<void>;
}
export interface TripLodgingPort {
  read: <T>(tripId: ObjectId, work: (scope: TripLodgingScope) => AsyncResult<T>) => AsyncResult<T>;
  /** Serialized with the other writes of the Trip; rolls back when work returns an error. */
  write: <T>(tripId: ObjectId, work: (scope: TripLodgingScope) => AsyncResult<T>) => AsyncResult<T>;
}
