import { describe, expect, it } from "vitest";
import type { ObjectId } from "../value-objects/object-id.js";
import { calculateTripBalance } from "./expense-balance.js";
import { applyLodging, lodgingTotalCents, parseLodgingInput, resolveLodging, type LodgingContext, type Lodging, type LodgingInput } from "./lodging.js";

const id = (n: number) => n.toString(16).padStart(24, "0") as ObjectId;
const ana = id(20), beto = id(21), gone = id(22);
const identity = { id: id(1), tripId: id(2), destinationId: id(3), createdAt: new Date("2026-12-01T10:00:00.000Z") };
/** Llega el 30 a las 22 (hora de Buenos Aires, el 31 en UTC) y se va el 2: tres noches locales. */
const context: LodgingContext = { memberCount: 4, transports: [
  { destinationId: id(3), direction: "outbound", departureAt: "2026-12-30T20:00:00.000Z", arrivalAt: "2026-12-31T01:00:00.000Z" },
  { destinationId: id(3), direction: "return", departureAt: "2027-01-02T15:00:00.000Z", arrivalAt: "2027-01-02T18:00:00.000Z" }] };
const timeZone = "America/Argentina/Buenos_Aires";
const apply = (input: LodgingInput, existing?: Lodging, memberIds: ObjectId[] = [ana, beto], around = context) =>
  applyLodging({ existing, input: { timeZone, ...input }, identity, memberIds, context: around });
const saved = (input: LodgingInput, existing?: Lodging) => { const result = apply(input, existing); if (!result.ok) throw result.error; return result.value; };
const codes = (result: { ok: boolean; error?: { issues: readonly { field: string; code: string }[] } }) => result.error?.issues.map((issue) => `${issue.field}:${issue.code}`);
const house = { name: "Casa en Córdoba", price: 10000, currency: "ARS" as const };

describe("lodging price", () => {
  it("adds up the whole stay for each way of charging", () => {
    const total = (priceBasis: Lodging["priceBasis"]) => lodgingTotalCents({ price: 10000, priceBasis, people: 4, nights: 3 });
    expect([total("total"), total("per_person"), total("per_night"), total("per_person_night")]).toEqual([1_000_000, 4_000_000, 3_000_000, 12_000_000]);
    expect(lodgingTotalCents({ price: null, priceBasis: "total", people: null, nights: null })).toBeNull();
  });
  it("works out the people and the local nights of the whole stay by itself", () => {
    const stay = saved({ ...house, priceBasis: "per_person_night" });
    expect(stay).toMatchObject({ people: 4, nights: 3 }); expect(lodgingTotalCents(stay)).toBe(12_000_000);
    expect(saved({ ...house, priceBasis: "per_night" })).toMatchObject({ nights: 3, people: null });
    expect(resolveLodging(stay, { ...context, memberCount: 5 })).toMatchObject({ people: 5, nights: 3 });
    expect(codes(apply({ name: "Casa", price: 10 }))).toEqual(["currency:required"]);
  });
  it("keeps the price while a transport is missing, without a total nor payments", () => {
    const around = { ...context, transports: [] };
    const stay = apply({ ...house, priceBasis: "per_night" }, undefined, [ana], around);
    expect(stay).toMatchObject({ ok: true, value: { price: 10000, nights: null } });
    expect(codes(apply({ ...house, priceBasis: "per_night", payments: [{ userId: ana, unit: "percent", value: 100 }] }, undefined, [ana], around))).toEqual(["nights:required"]);
  });
  it("counts one night for a stay that starts and ends on the same local day", () => {
    const sameDay = { ...context, transports: [context.transports[0]!, { ...context.transports[1]!, departureAt: "2026-12-31T02:00:00.000Z" }] };
    expect(resolveLodging(saved({ ...house, priceBasis: "per_night" }), sameDay).nights).toBe(1);
  });
  it("accepts a place without a price, and never payments for it", () => {
    expect(saved({ name: "Casa de un amigo" })).toMatchObject({ price: null, currency: null, payments: [], shares: [] });
    expect(codes(apply({ name: "Casa de un amigo", payments: [{ userId: ana, unit: "percent", value: 100 }] }))).toEqual(["price:required"]);
  });
  it("rejects a total above the limit even when the unit price is valid", () => {
    expect(codes(apply({ ...house, price: 999_999_999_999.99, priceBasis: "per_night" }))).toEqual(["price:exceeds_max"]);
  });
});

describe("lodging input", () => {
  it("checks every field with its own code", () => {
    const parsed = parseLodgingInput({ name: "  ", price: 1.234, currency: "BRL", priceBasis: "weekly", people: 3, timeZone: "Marte/Norte", checkIn: "2026-02-03", mapsUrl: 4, extra: 1 });
    expect(codes(parsed)).toEqual(["people:unsupported", "checkIn:unsupported", "extra:unsupported", "name:required", "price:invalid", "currency:invalid", "priceBasis:invalid", "timeZone:invalid", "mapsUrl:invalid"]);
    expect(codes(parseLodgingInput({ name: "x".repeat(121) }))).toEqual(["name:too_long"]);
    for (const raw of [null, [], {}, "x"]) expect(parseLodgingInput(raw).ok).toBe(false);
  });
});

describe("lodging payments and shares", () => {
  const split: LodgingInput = { payments: [{ userId: ana, unit: "percent", value: 100 }], shares: [{ userId: ana, unit: "remainder", value: null }, { userId: beto, unit: "remainder", value: null }] };
  it("keeps them when other fields change, and revalidates fixed amounts against the new total", () => {
    const first = saved({ ...house, ...split });
    expect(saved({ name: "Otra casa" }, first)).toMatchObject({ name: "Otra casa", payments: split.payments, shares: split.shares });
    const fixed = saved({ payments: [{ userId: ana, unit: "amount", value: 10000 }] }, first);
    expect(codes(apply({ price: 5000 }, fixed))).toEqual(["expense.payments:exceeds_total"]);
  });
  it("a stranger does not enter, a former member already named stays", () => {
    expect(codes(apply({ ...house, payments: [{ userId: gone, unit: "percent", value: 100 }] }))).toEqual(["expense.payments[0].userId:not_member"]);
    const stored = { ...saved({ ...house }), payments: [{ userId: gone, unit: "percent" as const, value: 100 }] };
    expect(apply({ payments: [{ userId: gone, unit: "percent", value: 100 }] }, stored).ok).toBe(true);
  });
  it("enters the balance like an expense, and says what is missing when it is incomplete", () => {
    const complete = saved({ ...house, ...split }), pending = { ...saved({ ...house, name: "Hostel" }), id: id(9) }, free = { ...saved({ name: "Amigo" }), id: id(10) };
    const input = { tripId: id(2), memberIds: [ana, beto], expenses: [], lodgings: [complete, pending, free] };
    const balance = calculateTripBalance({ ...input, expenseMode: "balance" });
    expect(balance.currencies[0]).toMatchObject({ currency: "ARS", expenseCount: 1, settlements: [{ fromUserId: beto, toUserId: ana, cents: 500_000 }] });
    expect(balance.excludedExpenses).toEqual([expect.objectContaining({ expenseId: id(9), postId: null, totalCents: 1_000_000,
      lodging: { id: id(9), destinationId: id(3), name: "Hostel" }, reasons: ["missing_payments", "missing_shares"] })]);
    expect(calculateTripBalance({ ...input, expenseMode: "register" })).toMatchObject({ currencies: [], excludedExpenses: [] });
  });
});
