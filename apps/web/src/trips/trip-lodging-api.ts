import { LODGING_PRICE_BASES, type LodgingPriceBasis } from "app-domain";
import { networkCode, type ApiClientError, type HttpClient } from "../api/index.js";
import { isId, isRecord, isTimestamp, serverFailure } from "./api-failure.js";
import { expenseCurrencies, type ExpenseCurrency } from "./expense-draft.js";
import type { TripResult } from "./trip-management-api.js";
import type { ExpensePaymentRow, ExpenseShareRow } from "./trip-post-api.js";

/** A place to stay as every screen of the Trip sees it. `people` and `nights` are worked out by the server: null when the price does not use them or they are not known yet. */
export type LodgingSummary = { id: string; tripId: string; destinationId: string; name: string; price: number | null; currency: ExpenseCurrency | null;
  priceBasis: LodgingPriceBasis; people: number | null; nights: number | null; mapsUrl: string | null; createdAt: string };
export type TripLodging = LodgingSummary & { payments: ExpensePaymentRow[]; shares: ExpenseShareRow[] };
export type LodgingFields = Omit<LodgingSummary, "id" | "tripId" | "destinationId" | "createdAt" | "people" | "nights">;
/** Merge-patch: an absent key stays as it was. */
export type LodgingPatch = Partial<LodgingFields> & { timeZone?: string; payments?: ExpensePaymentRow[]; shares?: ExpenseShareRow[] };
export type TripLodgingApi = {
  list: (tripId: string) => Promise<TripResult<TripLodging[]>>;
  create: (tripId: string, destinationId: string, input: LodgingFields & { timeZone: string }) => Promise<TripResult<TripLodging>>;
  update: (tripId: string, lodgingId: string, input: LodgingPatch) => Promise<TripResult<TripLodging>>;
  remove: (tripId: string, lodgingId: string) => Promise<TripResult<void>>;
};

const nullable = (value: unknown, valid: (item: unknown) => boolean) => value === null || valid(value);
const isCount = (value: unknown) => Number.isSafeInteger(value) && (value as number) > 0;
export const isLodgingSummary = (value: unknown): value is LodgingSummary => {
  if (!isRecord(value) || !isId(value.id) || !isId(value.tripId) || !isId(value.destinationId) || typeof value.name !== "string" || value.name.trim() === "" ||
    !LODGING_PRICE_BASES.includes(value.priceBasis as LodgingPriceBasis) || !nullable(value.people, isCount) || !nullable(value.nights, isCount) ||
    !nullable(value.mapsUrl, (item) => typeof item === "string") || !isTimestamp(value.createdAt)) return false;
  return value.price === null ? value.currency === null
    : typeof value.price === "number" && Number.isFinite(value.price) && value.price > 0 && expenseCurrencies.includes(value.currency as ExpenseCurrency);
};
const isRow = (units: readonly string[]) => (value: unknown) => isRecord(value) && isId(value.userId) && units.includes(value.unit as string) &&
  (value.unit === "remainder" || value.unit === "excluded" ? value.value === null : typeof value.value === "number" && Number.isFinite(value.value));
const isLodging = (value: unknown): value is TripLodging => isRecord(value) &&
  Array.isArray(value.payments) && value.payments.every(isRow(["amount", "percent"])) && Array.isArray(value.shares) && value.shares.every(isRow(["amount", "percent", "remainder", "excluded"])) && isLodgingSummary(value);
const failure = (error: ApiClientError): TripResult<never> => ({ ok: false, error: { kind: error.kind, ...networkCode(error),
  // The destination already has its place (one at most): somebody else loaded it first.
  ...(error.status === 409 && error.code === "JourneyConflictError" ? { code: error.code } : {}),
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
