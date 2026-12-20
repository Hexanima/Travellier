import { lodgingChargesNights, lodgingChargesPeople, lodgingTotalCents, resolveExpense, type ExpensePayment, type ExpenseShare, type LodgingPriceBasis } from "app-domain";
import { parseAmount, amountText, type ExpenseCurrency } from "./expense-draft.js";
import { formatCents } from "./expense-format.js";
import { parseMapsLink } from "./maps-link.js";
import type { LodgingFields, LodgingSummary, TripLodging } from "./trip-lodging-api.js";

export const priceBasisLabels: Record<LodgingPriceBasis, string> = { total: "Total de la estadía", per_person: "Por persona", per_night: "Por noche", per_person_night: "Por persona y noche" };
const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

export const lodgingTotal = (lodging: LodgingSummary): string | undefined => {
  const cents = lodgingTotalCents(lodging);
  return cents === null || lodging.currency === null ? undefined : formatCents(cents, lodging.currency);
};
/** «ARS 10.000,00 × 4 personas × 3 noches»: how the total is made up; nothing when the price already is the total. */
export const lodgingBreakdown = (lodging: LodgingSummary): string | undefined => {
  const unit = lodgingTotal(lodging) === undefined || lodging.priceBasis === "total" ? null : lodgingTotalCents({ ...lodging, priceBasis: "total" });
  return unit === null ? undefined : [formatCents(unit, lodging.currency!), ...(lodgingChargesPeople(lodging.priceBasis) ? [count(lodging.people ?? 0, "persona", "personas")] : []),
    ...(lodgingChargesNights(lodging.priceBasis) ? [count(lodging.nights ?? 0, "noche", "noches")] : [])].join(" × ");
};
/** Why a place with a price still has no total: something of the Trip is missing, not of the place. */
export const lodgingMissing = (lodging: LodgingSummary): string | undefined => lodging.price === null || lodgingTotal(lodging) !== undefined ? undefined
  : lodgingChargesNights(lodging.priceBasis) && lodging.nights === null ? "El total se calcula cuando cargues la llegada y la salida del destino." : "No pudimos calcular el total.";
/** Whether who paid and the split are ready for the balance; undefined without a price, when there is nothing to settle. */
export const lodgingSettled = (lodging: TripLodging): boolean | undefined => {
  const cents = lodgingTotalCents(lodging);
  return cents === null || lodging.currency === null ? undefined : resolveExpense({ totalAmount: cents / 100, currency: lodging.currency,
    payments: lodging.payments as ExpensePayment[], shares: lodging.shares as ExpenseShare[] }).status === "complete";
};

// ---- formulario
export type LodgingForm = { name: string; price: string; currency: "" | ExpenseCurrency; priceBasis: LodgingPriceBasis; mapsUrl: string };
export type LodgingErrors = Partial<Record<keyof LodgingForm, string>>;
export const lodgingForm = (existing?: LodgingSummary): LodgingForm => ({ name: existing?.name ?? "", price: existing?.price != null ? amountText(existing.price) : "", currency: existing?.currency ?? "", priceBasis: existing?.priceBasis ?? "total",
    mapsUrl: existing?.mapsUrl ?? "" });
const amountErrors = { required: "Ingresá el precio.", invalid: "Ingresá un precio mayor a cero, por ejemplo 12,50.", precision: "Admite hasta 2 decimales.", exceeds_max: "El precio es demasiado alto." } as const;

export const validateLodging = (form: LodgingForm): { ok: true; value: LodgingFields } | { ok: false; errors: LodgingErrors } => {
  const errors: LodgingErrors = {}, name = form.name.trim(), mapsUrl = form.mapsUrl.trim();
  if (name === "") errors.name = "Ingresá el nombre del lugar."; else if ([...name].length > 120) errors.name = "Admite hasta 120 caracteres.";
  if (mapsUrl !== "" && parseMapsLink(mapsUrl).kind !== "valid") errors.mapsUrl = "Pegá un link de Google Maps válido.";
  const stay = { name, mapsUrl: mapsUrl || null };
  // The price is optional: staying at a friend's house is also a place.
  if (form.price.trim() === "") return Object.keys(errors).length > 0 ? { ok: false, errors }
    : { ok: true, value: { ...stay, price: null, currency: null, priceBasis: "total" } };
  const price = parseAmount(form.price);
  if (!price.ok) errors.price = amountErrors[price.code];
  if (form.currency === "") errors.currency = "Elegí la moneda.";
  if (Object.keys(errors).length > 0 || !price.ok || form.currency === "") return { ok: false, errors };
  return { ok: true, value: { ...stay, price: price.amount, currency: form.currency, priceBasis: form.priceBasis } };
};
const serverMessages: LodgingErrors = { name: "Revisá el nombre.", price: "El total de la estadía es demasiado alto o no es válido.", currency: "Elegí la moneda.", mapsUrl: "Revisá el link de Maps." };
export const splitTooHigh = "Los pagos o el reparto cargados superan el nuevo precio. Ajustalos primero en «Pagos y reparto».";
export const serverLodgingErrors = (fields: readonly { field: string }[] | undefined): { errors: LodgingErrors; split: boolean } => ({
  errors: Object.fromEntries((fields ?? []).flatMap(({ field }) => field in serverMessages ? [[field, serverMessages[field as keyof LodgingForm]]] : [])),
  split: (fields ?? []).some(({ field }) => field.startsWith("expense.")) });
