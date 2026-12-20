import { describe, expect, it } from "vitest";
import { lodgingBreakdown, lodgingForm, lodgingTotal, nightsBetween, validateLodging, type LodgingForm } from "./lodging-view.js";
import type { LodgingSummary } from "./trip-lodging-api.js";
import { tripTotals } from "./trip-total.js";

const form = (extra: Partial<LodgingForm> = {}): LodgingForm => ({ name: "Casa", price: "10000", currency: "ARS", priceBasis: "per_person_night", people: "4", nights: "3", mapsUrl: "", checkIn: "", checkOut: "", ...extra });
const errors = (extra: Partial<LodgingForm>) => { const result = validateLodging(form(extra)); return result.ok ? {} : result.errors; };
const value = (extra: Partial<LodgingForm> = {}) => { const result = validateLodging(form(extra)); if (!result.ok) throw new Error(JSON.stringify(result.errors)); return result.value as LodgingSummary; };

describe("precio de la estadía", () => {
  it("explica de dónde sale el total según cómo se cobra", () => {
    expect(lodgingTotal(value())).toBe("ARS 120.000,00");
    expect(lodgingBreakdown(value())).toBe("ARS 10.000,00 × 4 personas × 3 noches");
    expect(lodgingBreakdown(value({ priceBasis: "per_night", nights: "1" }))).toBe("ARS 10.000,00 × 1 noche");
    expect(lodgingBreakdown(value({ priceBasis: "total" }))).toBeUndefined();
  });
  it("suma al total del viaje en su moneda", () => {
    const expenses = { byCurrency: [], withoutCurrency: { expenseCount: 0 }, invalidAmount: { expenseCount: 0 }, expenseCount: 0 };
    expect(tripTotals(expenses, [{ currency: "ARS", totalCents: 100 }], 2, [value(), value({ currency: "USD" })])).toEqual([
      { currency: "ARS", expensesCents: 0, transportCents: 200, lodgingCents: 12_000_000, totalCents: 12_000_200 }, { currency: "USD", expensesCents: 0, transportCents: 0, lodgingCents: 12_000_000, totalCents: 12_000_000 }]);
  });
});

describe("formulario de la estadía", () => {
  it("el precio es opcional y sin él no viaja nada del cobro", () => {
    expect(value({ price: " " })).toMatchObject({ price: null, currency: null, priceBasis: "total", people: null, nights: null });
  });
  it("pide solo lo que usa la forma de cobro", () => {
    expect(Object.keys(errors({ people: "", nights: "0" }))).toEqual(["people", "nights"]);
    expect(errors({ priceBasis: "total", people: "", nights: "" })).toEqual({});
    expect(Object.keys(errors({ name: " ", price: "1,234", currency: "", mapsUrl: "hola" })).sort()).toEqual(["currency", "mapsUrl", "name", "price"]);
    expect(Object.keys(errors({ checkIn: "2026-12-20", checkOut: "2026-12-20" }))).toEqual(["checkOut"]);
  });
  it("una estadía nueva propone las fechas del destino, sus noches y los integrantes", () => {
    expect(lodgingForm(undefined, { people: 4, checkIn: "2026-12-30", checkOut: "2027-01-02" })).toMatchObject({ people: "4", nights: "3", checkIn: "2026-12-30", priceBasis: "total" });
    expect(nightsBetween("2026-12-20", "")).toBeUndefined();
  });
});
