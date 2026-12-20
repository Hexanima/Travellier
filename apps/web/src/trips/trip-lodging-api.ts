import { LODGING_PRICE_BASES, lodgingTotalCents, type LodgingPriceBasis } from "app-domain";
import { networkCode, type ApiClientError, type HttpClient } from "../api/index.js";
import { isId, isRecord, isTimestamp, serverFailure } from "./api-failure.js";
import { expenseCurrencies, type ExpenseCurrency } from "./expense-draft.js";
import type { TripResult } from "./trip-management-api.js";
import type { ExpensePaymentRow, ExpenseShareRow } from "./trip-post-api.js";

/** A place to stay as every screen of the Trip sees it. Without a price, currency and factors are null. */
export type LodgingSummary = { id: string; tripId: string; destinationId: string; name: string; price: number | null; currency: ExpenseCurrency | null;
  priceBasis: LodgingPriceBasis; people: number | null; nights: number | null; mapsUrl: string | null; checkIn: string | null; checkOut: string | null; createdAt: string };
export type TripLodging = LodgingSummary & { payments: ExpensePaymentRow[]; shares: ExpenseShareRow[] };
export type LodgingFields = Omit<LodgingSummary, "id" | "tripId" | "destinationId" | "createdAt">;
/** Merge-patch: an absent key stays as it was. */
export type LodgingPatch = Partial<LodgingFields> & { payments?: ExpensePaymentRow[]; shares?: ExpenseShareRow[] };
export type TripLodgingApi = {
  list: (tripId: string) => Promise<TripResult<TripLodging[]>>;
  create: (tripId: string, destinationId: string, input: LodgingFields) => Promise<TripResult<TripLodging>>;
  update: (tripId: string, lodgingId: string, input: LodgingPatch) => Promise<TripResult<TripLodging>>;
  remove: (tripId: string, lodgingId: string) => Promise<TripResult<void>>;
};

const nullable = (value: unknown, valid: (item: unknown) => boolean) => value === null || valid(value);
const isCount = (value: unknown) => Number.isSafeInteger(value) && (value as number) > 0;
const isDate = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
export const isLodgingSummary = (value: unknown): value is LodgingSummary => {
  if (!isRecord(value) || !isId(value.id) || !isId(value.tripId) || !isId(value.destinationId) || typeof value.name !== "string" || value.name.trim() === "" ||
    !LODGING_PRICE_BASES.includes(value.priceBasis as LodgingPriceBasis) || !nullable(value.people, isCount) || !nullable(value.nights, isCount) ||
    !nullable(value.mapsUrl, (item) => typeof item === "string") || !nullable(value.checkIn, isDate) || !nullable(value.checkOut, isDate) || !isTimestamp(value.createdAt)) return false;
  // A price always comes with its currency and the factors it needs: otherwise the total would be wrong in silence.
  return value.price === null ? value.currency === null
    : expenseCurrencies.includes(value.currency as ExpenseCurrency) && lodgingTotalCents(value as unknown as LodgingSummary) !== null;
};
const isRow = (units: readonly string[]) => (value: unknown) => isRecord(value) && isId(value.userId) && units.includes(value.unit as string) &&
  (value.unit === "remainder" || value.unit === "excluded" ? value.value === null : typeof value.value === "number" && Number.isFinite(value.value));
const isLodging = (value: unknown): value is TripLodging => isRecord(value) &&
  Array.isArray(value.payments) && value.payments.every(isRow(["amount", "percent"])) && Array.isArray(value.shares) && value.shares.every(isRow(["amount", "percent", "remainder", "excluded"])) && isLodgingSummary(value);
const failure = (error: ApiClientError): TripResult<never> => ({ ok: false, error: { kind: error.kind, ...networkCode(error),
  ...(error.fields ? { fields: error.fields.map(({ field, code, message }) => ({ field, code, message })) } : {}) } });

export const createTripLodgingApi = (client: Pick<HttpClient, "get" | "post" | "patch" | "delete">): TripLodgingApi => {
  const path = (tripId: string, lodgingId?: string) => `/trips/${encodeURIComponent(tripId)}/lodgings${lodgingId === undefined ? "" : `/${encodeURIComponent(lodgingId)}`}`;
  const one = (value: unknown): TripResult<TripLodging> => isRecord(value) && isLodging(value.lodging) ? { ok: true, value: value.lodging } : serverFailure;
  return {
    list: async (tripId) => {
      const result = await client.get<unknown>(path(tripId));
      if (!result.ok) return failure(result.error);
      return isRecord(result.value) && Array.isArray(result.value.lodgings) && result.value.lodgings.every(isLodging) ? { ok: true, value: result.value.lodgings } : serverFailure;
    },
    create: async (tripId, destinationId, input) => {
      const result = await client.post<unknown>(path(tripId), { destinationId, ...input });
      return result.ok ? one(result.value) : failure(result.error);
    },
    update: async (tripId, lodgingId, input) => {
      const result = await client.patch<unknown>(path(tripId, lodgingId), input);
      return result.ok ? one(result.value) : failure(result.error);
    },
    remove: async (tripId, lodgingId) => {
      const result = await client.delete<void>(path(tripId, lodgingId));
      return result.ok ? { ok: true, value: undefined } : failure(result.error);
    },
  };
};
