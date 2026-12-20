import { ValidationError, type ValidationIssue } from "../errors/validation-error.js";
import { err, ok, type Result } from "../types/result.js";
import { checkWritableAmount, createCurrency, MAX_AMOUNT_CENTS, toCents, type Currency } from "../value-objects/money.js";
import type { ObjectId } from "../value-objects/object-id.js";
import type { ExpensePayment, ExpenseShare } from "./expense.js";
import { applyPostExpense, parsePostExpenseInput, type PostExpense } from "./post-expense.js";

/** How the place charges: the whole stay, each person, each night (or day), or each person each night. */
export const LODGING_PRICE_BASES = ["total", "per_person", "per_night", "per_person_night"] as const;
export type LodgingPriceBasis = (typeof LODGING_PRICE_BASES)[number];
export const lodgingChargesPeople = (basis: LodgingPriceBasis): boolean => basis === "per_person" || basis === "per_person_night";
export const lodgingChargesNights = (basis: LodgingPriceBasis): boolean => basis === "per_night" || basis === "per_person_night";

/**
 * The place to stay in a destination: one at most, and optional. Moving to another place is another destination, with its own way to get there.
 * `people` and `nights` are derived on every read (`resolveLodging`) and never stored: everybody in the Trip stays, for the whole time in the
 * destination. `timeZone` is the one the person loaded it in: it turns the transports into local days. `payments` and `shares` follow the rules
 * of the expenses and are never proposed by the server.
 */
export interface Lodging {
  id: ObjectId; tripId: ObjectId; destinationId: ObjectId;
  name: string;
  price: number | null; currency: Currency | null; priceBasis: LodgingPriceBasis; people: number | null; nights: number | null;
  mapsUrl: string | null; timeZone: string;
  payments: ExpensePayment[]; shares: ExpenseShare[];
  createdAt: Date;
}
export type LodgingPricing = Pick<Lodging, "price" | "priceBasis" | "people" | "nights">;
/** Merge-patch by key: an absent key is untouched. */
export type LodgingInput = Partial<Omit<Lodging, "id" | "tripId" | "destinationId" | "createdAt" | "people" | "nights">>;
export interface LodgingStay { destinationId: string; direction: string; departureAt: Date | string; arrivalAt: Date | string }
export interface LodgingContext { memberCount: number; transports: readonly LodgingStay[] }

export const MAX_LODGING_NAME_LENGTH = 120;
const MAX_MAPS_URL_LENGTH = 2048;
const FIELDS = ["name", "price", "currency", "priceBasis", "mapsUrl", "timeZone", "payments", "shares"] as const;

/** Exact cents of the whole stay; null without a price or when it cannot be represented. */
export const lodgingTotalCents = ({ price, priceBasis, people, nights }: LodgingPricing): number | null => {
  if (price === null) return null;
  const unit = toCents(price);
  if (!unit.ok) return null;
  const total = BigInt(unit.value) * BigInt(lodgingChargesPeople(priceBasis) ? people ?? 0 : 1) * BigInt(lodgingChargesNights(priceBasis) ? nights ?? 0 : 1);
  return total > 0n && total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : null;
};

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY);
const localDay = (instant: Date | string, timeZone: string) => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(instant));
  return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type)!.value).join("-");
};

/**
 * Fills in who stays and for how long: the current members, and the nights between the arrival to the destination and the departure from it.
 * The nights are null while one of those transports is missing.
 */
export const resolveLodging = <T extends LodgingPricing & { destinationId: string; timeZone?: string }>(lodging: T, { memberCount, transports }: LodgingContext): T => {
  const inside = transports.filter((item) => item.destinationId === lodging.destinationId), zone = lodging.timeZone ?? "UTC";
  const arrival = inside.find((item) => item.direction === "outbound")?.arrivalAt, departure = inside.find((item) => item.direction === "return")?.departureAt;
  return { ...lodging, people: lodgingChargesPeople(lodging.priceBasis) && memberCount > 0 ? memberCount : null,
    // Arriving and leaving on the same day still takes one.
    nights: lodgingChargesNights(lodging.priceBasis) && arrival !== undefined && departure !== undefined ? Math.max(1, daysBetween(localDay(arrival, zone), localDay(departure, zone))) : null };
};

/** The lodging seen as an expense, for the shared rules of payments, shares and balance; undefined when there is nothing to pay. */
export const lodgingAsExpense = (lodging: Lodging): PostExpense | undefined => {
  const cents = lodgingTotalCents(lodging);
  return cents === null ? undefined : { id: lodging.id, tripId: lodging.tripId, postId: lodging.id, totalAmount: cents / 100, currency: lodging.currency,
    breakdown: null, payments: lodging.payments, shares: lodging.shares, createdAt: lodging.createdAt };
};

const isTimeZone = (value: unknown): value is string => {
  if (typeof value !== "string" || value === "" || value.length > 64) return false;
  try { new Intl.DateTimeFormat("en-CA", { timeZone: value }); return true; } catch { return false; }
};
const issue = (field: string, code: string, message: string): ValidationIssue => ({ field, code, message });

/** Shape of what the client sent; the coherence with the stored lodging is checked by `applyLodging`. */
export const parseLodgingInput = (raw: unknown): Result<LodgingInput, ValidationError> => {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length === 0) {
    return err(new ValidationError([issue("lodging", "invalid", "Lodging must be a non-empty object.")]));
  }
  const record = raw as Record<string, unknown>, issues: ValidationIssue[] = [], input: LodgingInput = {};
  for (const key of Object.keys(record)) if (!(FIELDS as readonly string[]).includes(key)) issues.push(issue(key, "unsupported", `Lodging ${key} is not supported.`));
  if (record.name !== undefined) {
    const name = typeof record.name === "string" ? record.name.trim() : "";
    if (name === "") issues.push(issue("name", "required", "Lodging name is required."));
    else if ([...name].length > MAX_LODGING_NAME_LENGTH) issues.push(issue("name", "too_long", `Lodging name must have at most ${MAX_LODGING_NAME_LENGTH} characters.`));
    else input.name = name;
  }
  if (record.price === null) input.price = null;
  else if (record.price !== undefined) {
    const price = checkWritableAmount(record.price, { positive: true });
    if (price.ok) input.price = record.price as number;
    else issues.push(issue("price", price.code, "Lodging price must be positive, with at most 2 decimals and up to the allowed maximum."));
  }
  if (record.currency === null) input.currency = null;
  else if (record.currency !== undefined) {
    const currency = createCurrency(record.currency);
    if (currency.ok) input.currency = currency.value; else issues.push(issue("currency", "invalid", "Lodging currency must be ARS, EUR or USD."));
  }
  if (record.priceBasis !== undefined) {
    if (LODGING_PRICE_BASES.includes(record.priceBasis as LodgingPriceBasis)) input.priceBasis = record.priceBasis as LodgingPriceBasis;
    else issues.push(issue("priceBasis", "invalid", "Lodging priceBasis is not supported."));
  }
  if (record.timeZone !== undefined) {
    if (isTimeZone(record.timeZone)) input.timeZone = record.timeZone; else issues.push(issue("timeZone", "invalid", "Lodging timeZone is not supported."));
  }
  if (record.mapsUrl !== undefined) {
    if (record.mapsUrl === null || (typeof record.mapsUrl === "string" && record.mapsUrl.length <= MAX_MAPS_URL_LENGTH)) input.mapsUrl = (record.mapsUrl as string | null)?.trim() || null;
    else issues.push(issue("mapsUrl", "invalid", "Lodging mapsUrl must be text or null."));
  }
  if (record.payments !== undefined || record.shares !== undefined) {
    const rows = parsePostExpenseInput({ ...(record.payments === undefined ? {} : { payments: record.payments }), ...(record.shares === undefined ? {} : { shares: record.shares }) });
    if (rows.ok) Object.assign(input, rows.value); else issues.push(...rows.error.issues);
  }
  return issues.length > 0 ? err(new ValidationError(issues)) : ok(input);
};

/**
 * Merges the input into the stored lodging (or builds a new one) and validates the result. `memberIds` are the current members among the
 * users named by the input or the stored lodging: like in the expenses, a former member already named stays, a new stranger does not enter.
 */
export const applyLodging = ({ existing, input, identity, memberIds, context }: { existing: Lodging | undefined; input: LodgingInput;
  identity: Pick<Lodging, "id" | "tripId" | "destinationId" | "createdAt">; memberIds: readonly ObjectId[]; context: LodgingContext }): Result<Lodging, ValidationError> => {
  const draft: Lodging = { name: "", price: null, currency: null, priceBasis: "total", people: null, nights: null, mapsUrl: null, timeZone: "UTC",
    ...existing, ...input, payments: existing?.payments ?? [], shares: existing?.shares ?? [], ...identity };
  const issues: ValidationIssue[] = [];
  const merged = resolveLodging(draft, context);
  if (merged.name === "") issues.push(issue("name", "required", "Lodging name is required."));
  if (merged.price === null) {
    merged.currency = null;
    merged.priceBasis = "total"; merged.people = null; merged.nights = null;
    if ((input.payments?.length ?? 0) > 0 || (input.shares?.length ?? 0) > 0) issues.push(issue("price", "required", "Lodging price is required to register payments or shares."));
    return issues.length > 0 ? err(new ValidationError(issues)) : ok(merged);
  }
  if (merged.currency === null) issues.push(issue("currency", "required", "Lodging currency is required."));
  if (issues.length > 0) return err(new ValidationError(issues));
  const cents = lodgingTotalCents(merged);
  const known = (!lodgingChargesPeople(merged.priceBasis) || merged.people !== null) && (!lodgingChargesNights(merged.priceBasis) || merged.nights !== null);
  // The price is kept while the nights are not known yet; there is still no total to pay or share.
  if (!known) {
    return (input.payments?.length ?? 0) > 0 || (input.shares?.length ?? 0) > 0
      ? err(new ValidationError([issue("nights", "required", "Lodging nights are needed to register payments or shares.")])) : ok(merged);
  }
  if (cents === null || cents > MAX_AMOUNT_CENTS) return err(new ValidationError([issue("price", "exceeds_max", "Lodging total exceeds the allowed maximum.")]));
  const plan = applyPostExpense({ existing: existing === undefined ? undefined : lodgingAsExpense(merged), tripId: merged.tripId, postId: merged.id, id: merged.id,
    createdAt: merged.createdAt, memberIds, input: { totalAmount: cents / 100, currency: merged.currency!,
      ...(input.payments === undefined ? {} : { payments: input.payments }), ...(input.shares === undefined ? {} : { shares: input.shares }) } });
  return plan.ok ? ok({ ...merged, payments: plan.value.expense.payments, shares: plan.value.expense.shares }) : plan;
};
