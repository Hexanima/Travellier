import { ObjectId as MongoObjectId, type Db } from "mongodb";
import {
  createCurrency, createObjectId, err, ok, UnknownError,
  type ItineraryActivity, type ItineraryDay, type ItineraryExpense, type ItineraryPost, type ObjectId,
  type Transport, type TripDestination, type TripItineraryQueryPort, type TripItinerarySnapshot,
} from "app-domain";
import { readTripLodgings } from "./trip-lodging-repository.js";

type Stored<T extends { id: ObjectId }> = T extends { id: ObjectId } ? {
  [K in keyof Omit<T, "id">]: T[K] extends ObjectId ? MongoObjectId : T[K] extends ObjectId | null ? MongoObjectId | null : T[K];
} & { _id: MongoObjectId } : never;
const id = (value: MongoObjectId): ObjectId => {
  const result = createObjectId(value.toHexString());
  if (!result.ok) throw result.error;
  return result.value;
};
const optionalId = (value: MongoObjectId | null | undefined) => value == null ? null : id(value);
/** Posts created since T54 have no day; legacy ones keep theirs only as stored data: the domain computes dayId by context (T56). */
/** A missing, unknown or malformed stored currency/payer reads as null: it is never inferred. */
const legacyPayer = (value: unknown) => value instanceof MongoObjectId ? id(value) : null;
const storedCurrency = (value: unknown) => { const result = createCurrency(value); return result.ok ? result.value : null; };
const legacyDayId = (value: { dayId?: unknown }) => optionalId(value.dayId as MongoObjectId | null | undefined);

/** Independent of the mutation repository: a GET never acquires a Trip write lock. */
export const createMongoTripItineraryQueryRepository = (database: Db): TripItineraryQueryPort => ({
  read: async (tripId) => {
    const session = database.client.startSession();
    try {
      const snapshot = await session.withTransaction<TripItinerarySnapshot | undefined>(async () => {
        const query = { tripId: new MongoObjectId(tripId) }, options = { session };
        const trip = await database.collection<{ _id: MongoObjectId; expenseMode: "register" | "balance" }>("trips")
          .findOne({ _id: query.tripId }, { ...options, projection: { expenseMode: 1 } });
        if (trip === null) return undefined;
        // Driver sessions do not support concurrent operations in a transaction.
        const destinations = await database.collection<Stored<TripDestination>>("destinations").find(query, options).sort({ order: 1, _id: 1 }).toArray();
        const days = await database.collection<Stored<ItineraryDay>>("itineraryDays").find({ ...query, type: { $in: ["transit_out", "activity", "transit_return"] } }, options).sort({ order: 1, _id: 1 }).toArray();
        const transports = await database.collection<Stored<Transport>>("transports").find(query, options).sort({ departureAt: 1, _id: 1 }).toArray();
        const activities = await database.collection<Stored<ItineraryActivity>>("activities").find(query, options).sort({ scheduledAt: 1, _id: 1 }).toArray();
        const posts = await database.collection<Stored<ItineraryPost>>("posts").find(query, options).sort({ createdAt: 1, _id: 1 }).toArray();
        const expenses = posts.length === 0 ? [] : await database.collection<Stored<ItineraryExpense>>("postExpenses")
          .find({ ...query, postId: { $in: posts.map((post) => post._id) } }, options).toArray();

        const lodgings = await readTripLodgings(database, query.tripId, session);
        return {
          lodgings,
          trip: { id: id(trip._id), expenseMode: trip.expenseMode },
          destinations: destinations.map((value) => ({ id: id(value._id), tripId: id(value.tripId), name: value.name, order: value.order, createdAt: value.createdAt })),
          days: days.map((value) => ({ id: id(value._id), tripId: id(value.tripId), destinationId: id(value.destinationId), date: value.date,
            type: value.type, startsAt: value.startsAt, endsAt: value.endsAt, order: value.order })),
          transports: transports.map((value) => ({ id: id(value._id), tripId: id(value.tripId), destinationId: id(value.destinationId),
            direction: value.direction, type: value.type, departurePlace: value.departurePlace, departureAt: value.departureAt,
            arrivalPlace: value.arrivalPlace, arrivalAt: value.arrivalAt, costPerPerson: value.costPerPerson,
            costCurrency: storedCurrency((value as { costCurrency?: unknown }).costCurrency), details: value.details }) as Transport),
          activities: activities.map((value) => ({ id: id(value._id), tripId: id(value.tripId), dayId: id(value.dayId), title: value.title,
            description: value.description, scheduledAt: value.scheduledAt, durationMinutes: value.durationMinutes ?? null,
            mapsUrl: value.mapsUrl, createdBy: id(value.createdBy), createdAt: value.createdAt })),
          posts: posts.map((value) => ({ id: id(value._id), tripId: id(value.tripId), dayId: legacyDayId(value), authorId: id(value.authorId),
            description: value.description, mapsUrl: value.mapsUrl, activityId: optionalId(value.activityId), parentPostId: optionalId(value.parentPostId),
            transportId: optionalId(value.transportId), createdAt: value.createdAt })),
          expenses: expenses.map((value) => ({ id: id(value._id), tripId: id(value.tripId), postId: id(value.postId), totalAmount: value.totalAmount,
            currency: storedCurrency((value as { currency?: unknown }).currency), breakdown: value.breakdown ?? null, paidBy: legacyPayer(value.paidBy), createdAt: value.createdAt })),
        };
      }, { readConcern: { level: "snapshot" }, readPreference: "primary" });
      return ok(snapshot);
    } catch {
      return err(new UnknownError("Trip itinerary database operation failed."));
    } finally { await session.endSession(); }
  },
});
