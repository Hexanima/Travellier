import { ObjectId } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PostFixture } from "../../test/post-fixture.js";
import { handleApiRequest } from "../app.js";

describe("trip lodgings HTTP API", () => {
  const f = new PostFixture();
  beforeAll(() => f.start("lodging_http"), 120_000);
  afterAll(() => f.stop());
  beforeEach(async () => { await f.reset(); await f.db.collection("lodgings").deleteMany({}); });
  const body = (response: { body?: string }) => JSON.parse(response.body || "null");
  const url = (suffix = "") => `/trips/${f.trip}/lodgings${suffix}`;
  const stay = (extra: object = {}) => ({ destinationId: f.destination.toHexString(), name: "Casa", price: 10000, currency: "ARS", priceBasis: "per_person_night", people: 4, nights: 3, ...extra });
  const create = async (extra?: object) => { const response = await f.request("POST", url(), stay(extra)); expect(response.statusCode, response.body).toBe(201); return body(response).lodging; };
  const count = () => f.db.collection("lodgings").countDocuments();

  it("creates, lists, edits by key and deletes a lodging", async () => {
    const created = await create({ checkIn: "2026-09-25", checkOut: "2026-09-28", mapsUrl: "https://maps.app.goo.gl/x" });
    expect(created).toMatchObject({ name: "Casa", price: 10000, people: 4, nights: 3, checkIn: "2026-09-25", payments: [], shares: [] });
    expect(body(await f.request("GET", url())).lodgings).toEqual([created]);
    const edited = await f.request("PATCH", url(`/${created.id}`), { priceBasis: "total", price: 90000.5 });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(body(edited).lodging).toEqual({ ...created, priceBasis: "total", price: 90000.5, people: null, nights: null });
    expect((await f.request("DELETE", url(`/${created.id}`))).statusCode).toBe(204);
    expect(await count()).toBe(0);
    expect((await f.request("DELETE", url(`/${created.id}`))).statusCode).toBe(404);
  });
  it("reaches the itinerary without who paid, and the balance with it", async () => {
    await f.db.collection("trips").updateOne({ _id: f.trip }, { $set: { expenseMode: "balance" } });
    const other = new ObjectId();
    await f.db.collection("tripMembers").insertOne({ tripId: f.trip, userId: other, role: "participant", joinedAt: new Date() });
    const lodging = await create();
    const pending = body(await f.request("GET", `/trips/${f.trip}/balance`)).balance;
    expect(pending.excludedExpenses).toEqual([expect.objectContaining({ postId: null, totalCents: 12_000_000, lodging: { id: lodging.id, destinationId: f.destination.toHexString(), name: "Casa" } })]);
    const me = f.actor.toHexString(), them = other.toHexString();
    const paid = await f.request("PATCH", url(`/${lodging.id}`), { payments: [{ userId: me, unit: "percent", value: 100 }],
      shares: [{ userId: me, unit: "remainder", value: null }, { userId: them, unit: "remainder", value: null }] });
    expect(paid.statusCode, paid.body).toBe(200);
    expect(body(await f.request("GET", `/trips/${f.trip}/balance`)).balance.currencies[0].settlements).toEqual([{ fromUserId: them, toUserId: me, cents: 6_000_000 }]);
    const [shown] = body(await f.request("GET", `/trips/${f.trip}/itinerary`)).itinerary.lodgings;
    expect(shown).toMatchObject({ id: lodging.id, price: 10000, people: 4, nights: 3 });
    expect(shown).not.toHaveProperty("payments");
  });
  it("answers 401, 400, 404 and 422 without writing", async () => {
    expect((await handleApiRequest({ method: "GET", url: url() }, { trips: f.api })).statusCode).toBe(401);
    expect((await f.request("GET", "/trips/x/lodgings")).statusCode).toBe(400);
    expect((await f.request("POST", url(), { name: "Casa" })).statusCode).toBe(400);
    for (const [method, path, payload] of [["GET", url(), undefined], ["POST", url(), stay()]] as const) {
      const stranger = await f.request(method, path, payload, new ObjectId());
      expect(stranger.statusCode).toBe(404); expect(body(stranger).error.code).toBe("TripNotFoundError");
    }
    expect(body(await f.request("POST", url(), stay({ destinationId: new ObjectId().toHexString() }))).error.code).toBe("DestinationNotFoundError");
    const invalid = await f.request("POST", url(), stay({ people: null }));
    expect(invalid.statusCode).toBe(422); expect(body(invalid).error.fields).toEqual([expect.objectContaining({ field: "people", code: "required" })]);
    expect(await count()).toBe(0);
  });
  it("never touches a lodging of another Trip", async () => {
    const lodging = await create(), otherTrip = new ObjectId();
    await f.db.collection("trips").insertOne({ _id: otherTrip, inviteCode: otherTrip.toHexString(), expenseMode: "register", ownerId: f.actor });
    await f.db.collection("tripMembers").insertOne({ tripId: otherTrip, userId: f.actor, role: "admin", joinedAt: new Date() });
    expect((await f.request("PATCH", `/trips/${otherTrip}/lodgings/${lodging.id}`, { name: "Robada" })).statusCode).toBe(404);
    expect((await f.request("DELETE", `/trips/${otherTrip}/lodgings/${lodging.id}`)).statusCode).toBe(404);
    expect(await count()).toBe(1);
  });
  it("protects its destination and goes away with the Trip", async () => {
    await create();
    const empty = new ObjectId();
    await f.db.collection("destinations").insertOne({ _id: empty, tripId: f.trip, name: "Carlos Paz", order: 2, createdAt: new Date() });
    await f.request("POST", url(), stay({ destinationId: empty.toHexString() }));
    expect((await f.request("DELETE", `/trips/${f.trip}/destinations/${empty}`)).statusCode).toBe(409);
    await f.db.collection("tripMembers").updateOne({ tripId: f.trip, userId: f.actor }, { $set: { role: "admin" } });
    expect((await f.request("DELETE", `/trips/${f.trip}`)).statusCode).toBe(204);
    expect(await count()).toBe(0);
  });
});
