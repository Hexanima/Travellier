import { ObjectId as MongoObjectId, type ClientSession, type Db } from "mongodb";
import { createCurrency, createObjectId, err, LODGING_PRICE_BASES, LodgingNotFoundError, ok, resolveLodging, TaggedError, TripNotFoundError, UnknownError,
  type AsyncResult, type ExpensePayment, type ExpenseShare, type Lodging, type LodgingContext, type ObjectId, type TripLodgingPort, type TripLodgingScope } from "app-domain";
import { readRows, writeRows, type StoredRow } from "./post-expense-store.js";

type LodgingDocument = Omit<Lodging, "id" | "tripId" | "destinationId" | "payments" | "shares" | "people" | "nights"> & {
  _id: MongoObjectId; tripId: MongoObjectId; destinationId: MongoObjectId; payments: StoredRow[]; shares: StoredRow[] };
const domainId = (value: MongoObjectId): ObjectId => {
  const parsed = createObjectId(value.toHexString());
  if (!parsed.ok) throw parsed.error;
  return parsed.value;
};
const toLodging = (value: LodgingDocument): Lodging => {
  const currency = createCurrency(value.currency);
  return { id: domainId(value._id), tripId: domainId(value.tripId), destinationId: domainId(value.destinationId), name: value.name,
    price: value.price ?? null, currency: currency.ok ? currency.value : null,
    priceBasis: LODGING_PRICE_BASES.includes(value.priceBasis) ? value.priceBasis : "total", people: null, nights: null, timeZone: value.timeZone ?? "UTC",
    mapsUrl: value.mapsUrl ?? null,
    payments: readRows<ExpensePayment>(value.payments), shares: readRows<ExpenseShare>(value.shares), createdAt: value.createdAt };
};
/** `people` and `nights` are derived: they are never written. */
const toDocument = ({ id, tripId, destinationId, payments, shares, name, price, currency, priceBasis, mapsUrl, timeZone, createdAt }: Lodging): LodgingDocument => ({
  _id: new MongoObjectId(id), tripId: new MongoObjectId(tripId), destinationId: new MongoObjectId(destinationId), name, price, currency, priceBasis, mapsUrl, timeZone, createdAt, payments: writeRows(payments), shares: writeRows(shares) });

const readContext = async (database: Db, tripId: MongoObjectId, session: ClientSession): Promise<LodgingContext> => {
  const memberCount = await database.collection("tripMembers").countDocuments({ tripId }, { session });
  const transports = await database.collection<{ destinationId: MongoObjectId; direction: string; departureAt: Date; arrivalAt: Date }>("transports")
    .find({ tripId }, { session, projection: { destinationId: 1, direction: 1, departureAt: 1, arrivalAt: 1 } }).toArray();
  return { memberCount, transports: transports.map((item) => ({ destinationId: item.destinationId.toHexString(), direction: item.direction, departureAt: item.departureAt, arrivalAt: item.arrivalAt })) };
};

/** Lodgings of a Trip, with the people and nights of this moment; shared with the itinerary and balance reads. */
export const readTripLodgings = async (database: Db, tripId: MongoObjectId, session: ClientSession): Promise<Lodging[]> => {
  const stored = (await database.collection<LodgingDocument>("lodgings").find({ tripId }, { session }).sort({ createdAt: 1, _id: 1 }).toArray()).map(toLodging);
  if (stored.length === 0) return [];
  const context = await readContext(database, tripId, session);
  return stored.map((lodging) => resolveLodging(lodging, context));
};

const createScope = (database: Db, tripId: ObjectId, session: ClientSession): TripLodgingScope => {
  const mongoTripId = new MongoObjectId(tripId), options = { session };
  const lodgings = database.collection<LodgingDocument>("lodgings");
  const members = database.collection<{ tripId: MongoObjectId; userId: MongoObjectId }>("tripMembers");
  return {
    isMember: async (userId) => ok(await members.findOne({ tripId: mongoTripId, userId: new MongoObjectId(userId) }, { ...options, projection: { _id: 1 } }) !== null),
    hasDestination: async (destinationId) => ok(await database.collection("destinations")
      .findOne({ _id: new MongoObjectId(destinationId), tripId: mongoTripId }, { ...options, projection: { _id: 1 } }) !== null),
    listMemberUserIds: async (userIds) => ok((await members.find({ tripId: mongoTripId, userId: { $in: userIds.map((id) => new MongoObjectId(id)) } },
      { ...options, projection: { userId: 1 } }).toArray()).map((member) => domainId(member.userId))),
    listLodgings: async () => ok(await readTripLodgings(database, mongoTripId, session)),
    readContext: async () => ok(await readContext(database, mongoTripId, session)),
    insertLodging: async (lodging) => {
      if (lodging.tripId !== tripId) throw new TripNotFoundError();
      await lodgings.insertOne(toDocument(lodging), options);
      return ok(undefined);
    },
    replaceLodging: async (lodging) => {
      const { _id, ...document } = toDocument(lodging);
      const result = await lodgings.updateOne({ _id, tripId: mongoTripId }, { $set: document }, options);
      return result.matchedCount === 1 ? ok(undefined) : err(new LodgingNotFoundError());
    },
    deleteLodging: async (lodgingId) => {
      const result = await lodgings.deleteOne({ _id: new MongoObjectId(lodgingId), tripId: mongoTripId }, options);
      return result.deletedCount === 1 ? ok(undefined) : err(new LodgingNotFoundError());
    },
  };
};

export const createMongoTripLodgingRepository = (database: Db): TripLodgingPort => {
  const perform = async <T>(tripId: ObjectId, write: boolean, work: (scope: TripLodgingScope) => AsyncResult<T>): AsyncResult<T> => {
    const session = database.client.startSession();
    try {
      const result = await session.withTransaction(async () => {
        if (write) {
          // Same Trip lock as the journey, the members and the Trip deletion: a destination cannot disappear under a new lodging.
          const lock = await database.collection("trips").updateOne({ _id: new MongoObjectId(tripId) }, { $inc: { destinationOrderRevision: 1 } }, { session });
          if (lock.matchedCount !== 1) throw new TripNotFoundError();
        }
        const result = await work(createScope(database, tripId, session));
        // Throwing aborts the transaction on a domain failure.
        if (!result.ok) throw result.error;
        return result;
      }, { readConcern: { level: "snapshot" }, readPreference: "primary" });
      return result ?? err(new UnknownError("Trip lodging transaction returned no result."));
    } catch (error) {
      return err(error instanceof TaggedError ? error : new UnknownError("Trip lodging database operation failed."));
    } finally { await session.endSession(); }
  };
  return { read: (tripId, work) => perform(tripId, false, work), write: (tripId, work) => perform(tripId, true, work) };
};
