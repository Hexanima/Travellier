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
 * A place to stay in a destination; optional and as many as needed. `people` and `nights` are stored with the price (null when the basis does
 * not use them), so what was paid never changes because somebody joins or leaves the Trip. `checkIn`/`checkOut` are calendar dates of the
 * place, without a time zone. `payments` and `shares` follow the rules of the expenses and are never proposed by the server.
 */
export interface Lodging {
  id: ObjectId; tripId: ObjectId; destinationId: ObjectId;
  name: string;
  price: number | null; currency: Currency | null; priceBasis: LodgingPriceBasis; people: number | null; nights: number | null;
  mapsUrl: string | null; checkIn: string | null; checkOut: string | null;
  payments: ExpensePayment[]; shares: ExpenseShare[];
  createdAt: Date;
}
export type LodgingPricing = Pick<Lodging, "price" | "priceBasis" | "people" | "nights">;
/** Merge-patch by key: an absent key is untouched. */
export type LodgingInput = Partial<Omit<Lodging, "id" | "tripId" | "destinationId" | "createdAt">>;

export const MAX_LODGING_NAME_LENGTH = 120;
export const MAX_LODGING_PEOPLE = 100;
export const MAX_LODGING_NIGHTS = 365;
const MAX_MAPS_URL_LENGTH = 2048;
const FIELDS = ["name", "price", "currency", "priceBasis", "people", "nights", "mapsUrl", "checkIn", "checkOut", "payments", "shares"] as const;

/** Exact cents of the whole stay; null without a price or when it cannot be represented. */
export const lodgingTotalCents = ({ price, priceBasis, people, nights }: LodgingPricing): number | null => {
  if (price === null) return null;
  const unit = toCents(price);
  if (!unit.ok) return null;
  const total = BigInt(unit.value) * BigInt(lodgingChargesPeople(priceBasis) ? people ?? 0 : 1) * BigInt(lodgingChargesNights(priceBasis) ? nights ?? 0 : 1);
  return total > 0n && total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : null;
};

/** The lodging seen as an expense, for the shared rules of payments, shares and balance; undefined when there is nothing to pay. */
export const lodgingAsExpense = (lodging: Lodging): PostExpense | undefined => {
  const cents = lodgingTotalCents(lodging);
  return cents === null ? undefined : { id: lodging.id, tripId: lodging.tripId, postId: lodging.id, totalAmount: cents / 100, currency: lodging.currency,
    breakdown: null, payments: lodging.payments, shares: lodging.shares, createdAt: lodging.createdAt };
};

const isCalendarDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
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
  for (const [field, max] of [["people", MAX_LODGING_PEOPLE], ["nights", MAX_LODGING_NIGHTS]] as const) {
    const value = record[field];
    if (value === undefined) continue;
    if (value === null || (Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= max)) input[field] = value as number | null;
    else issues.push(issue(field, "invalid", `Lodging ${field} must be an integer between 1 and ${max}.`));
  }
  if (record.mapsUrl !== undefined) {
    if (record.mapsUrl === null || (typeof record.mapsUrl === "string" && record.mapsUrl.length <= MAX_MAPS_URL_LENGTH)) input.mapsUrl = (record.mapsUrl as string | null)?.trim() || null;
    else issues.push(issue("mapsUrl", "invalid", "Lodging mapsUrl must be text or null."));
  }
  for (const field of ["checkIn", "checkOut"] as const) {
    const value = record[field];
    if (value === undefined) continue;
    if (value === null || isCalendarDate(value)) input[field] = value; else issues.push(issue(field, "invalid", `Lodging ${field} must be a date.`));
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
export const applyLodging = ({ existing, input, identity, memberIds }: { existing: Lodging | undefined; input: LodgingInput;
  identity: Pick<Lodging, "id" | "tripId" | "destinationId" | "createdAt">; memberIds: readonly ObjectId[] }): Result<Lodging, ValidationError> => {
  const merged: Lodging = { name: "", price: null, currency: null, priceBasis: "total", people: null, nights: null, mapsUrl: null, checkIn: null, checkOut: null,
    ...existing, ...input, payments: existing?.payments ?? [], shares: existing?.shares ?? [], ...identity };
  const issues: ValidationIssue[] = [];
  if (merged.name === "") issues.push(issue("name", "required", "Lodging name is required."));
  if (merged.checkIn !== null && merged.checkOut !== null && merged.checkOut <= merged.checkIn) issues.push(issue("checkOut", "before_check_in", "Lodging checkOut must be after checkIn."));
  // Only what the basis uses is kept: a leftover number would look like part of the price.
  if (!lodgingChargesPeople(merged.priceBasis)) merged.people = null;
  if (!lodgingChargesNights(merged.priceBasis)) merged.nights = null;
  if (merged.price === null) {
    merged.currency = null;
    merged.priceBasis = "total"; merged.people = null; merged.nights = null;
    if ((input.payments?.length ?? 0) > 0 || (input.shares?.length ?? 0) > 0) issues.push(issue("price", "required", "Lodging price is required to register payments or shares."));
    return issues.length > 0 ? err(new ValidationError(issues)) : ok(merged);
  }
  if (merged.currency === null) issues.push(issue("currency", "required", "Lodging currency is required."));
  if (lodgingChargesPeople(merged.priceBasis) && merged.people === null) issues.push(issue("people", "required", "Lodging people is required."));
  if (lodgingChargesNights(merged.priceBasis) && merged.nights === null) issues.push(issue("nights", "required", "Lodging nights is required."));
  if (issues.length > 0) return err(new ValidationError(issues));
  const cents = lodgingTotalCents(merged);
  if (cents === null || cents > MAX_AMOUNT_CENTS) return err(new ValidationError([issue("price", "exceeds_max", "Lodging total exceeds the allowed maximum.")]));
  const plan = applyPostExpense({ existing: existing === undefined ? undefined : lodgingAsExpense(merged), tripId: merged.tripId, postId: merged.id, id: merged.id,
    createdAt: merged.createdAt, memberIds, input: { totalAmount: cents / 100, currency: merged.currency!,
      ...(input.payments === undefined ? {} : { payments: input.payments }), ...(input.shares === undefined ? {} : { shares: input.shares }) } });
  return plan.ok ? ok({ ...merged, payments: plan.value.expense.payments, shares: plan.value.expense.shares }) : plan;
};
