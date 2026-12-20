import { lodgingTotalCents, resolveExpense, type ExpensePayment, type ExpenseShare, type LodgingPriceBasis } from "app-domain";
import { parseAmount, amountText, type ExpenseCurrency } from "./expense-draft.js";
import { formatCents } from "./expense-format.js";
import { parseMapsLink } from "./maps-link.js";
import type { LodgingFields, LodgingSummary, TripLodging } from "./trip-lodging-api.js";

export const priceBasisLabels: Record<LodgingPriceBasis, string> = { total: "Total de la estadía", per_person: "Por persona", per_night: "Por noche", per_person_night: "Por persona y noche" };
export const usesPeople = (basis: LodgingPriceBasis) => basis === "per_person" || basis === "per_person_night";
export const usesNights = (basis: LodgingPriceBasis) => basis === "per_night" || basis === "per_person_night";
const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

export const lodgingTotal = (lodging: LodgingSummary): string | undefined => {
  const cents = lodgingTotalCents(lodging);
  return cents === null || lodging.currency === null ? undefined : formatCents(cents, lodging.currency);
};
/** «ARS 10.000,00 × 4 personas × 3 noches»: how the total is made up; nothing when the price already is the total. */
export const lodgingBreakdown = (lodging: LodgingSummary): string | undefined => {
  const unit = lodging.price === null || lodging.currency === null || lodging.priceBasis === "total" ? null : lodgingTotalCents({ ...lodging, priceBasis: "total" });
  return unit === null ? undefined : [formatCents(unit, lodging.currency!), ...(usesPeople(lodging.priceBasis) ? [count(lodging.people ?? 0, "persona", "personas")] : []),
    ...(usesNights(lodging.priceBasis) ? [count(lodging.nights ?? 0, "noche", "noches")] : [])].join(" × ");
};
const day = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
export const lodgingDates = ({ checkIn, checkOut }: Pick<LodgingSummary, "checkIn" | "checkOut">): string | undefined => {
  const text = (value: string) => day.format(new Date(`${value}T00:00:00.000Z`));
  return checkIn && checkOut ? `${text(checkIn)} → ${text(checkOut)}` : checkIn ? `Desde ${text(checkIn)}` : checkOut ? `Hasta ${text(checkOut)}` : undefined;
};
/** Whether who paid and the split are ready for the balance; undefined without a price, when there is nothing to settle. */
export const lodgingSettled = (lodging: TripLodging): boolean | undefined => {
  const cents = lodgingTotalCents(lodging);
  return cents === null || lodging.currency === null ? undefined : resolveExpense({ totalAmount: cents / 100, currency: lodging.currency,
    payments: lodging.payments as ExpensePayment[], shares: lodging.shares as ExpenseShare[] }).status === "complete";
};

// ---- formulario
export type LodgingForm = { name: string; price: string; currency: "" | ExpenseCurrency; priceBasis: LodgingPriceBasis; people: string; nights: string; mapsUrl: string; checkIn: string; checkOut: string };
export type LodgingErrors = Partial<Record<keyof LodgingForm, string>>;
export const nightsBetween = (checkIn: string, checkOut: string): number | undefined => {
  const nights = (Date.parse(`${checkOut}T00:00:00.000Z`) - Date.parse(`${checkIn}T00:00:00.000Z`)) / 86_400_000;
  return Number.isInteger(nights) && nights > 0 ? nights : undefined;
};
export const lodgingForm = (existing: LodgingSummary | undefined, defaults: { people?: number; checkIn?: string; checkOut?: string }): LodgingForm => {
  const checkIn = existing ? existing.checkIn ?? "" : defaults.checkIn ?? "", checkOut = existing ? existing.checkOut ?? "" : defaults.checkOut ?? "";
  const nights = existing?.nights ?? nightsBetween(checkIn, checkOut), people = existing?.people ?? defaults.people;
  return { name: existing?.name ?? "", price: existing?.price != null ? amountText(existing.price) : "", currency: existing?.currency ?? "", priceBasis: existing?.priceBasis ?? "total",
    people: people ? String(people) : "", nights: nights ? String(nights) : "", mapsUrl: existing?.mapsUrl ?? "", checkIn, checkOut };
};
const amountErrors = { required: "Ingresá el precio.", invalid: "Ingresá un precio mayor a cero, por ejemplo 12,50.", precision: "Admite hasta 2 decimales.", exceeds_max: "El precio es demasiado alto." } as const;
const whole = (text: string, max: number) => /^\d{1,3}$/.test(text.trim()) && Number(text) >= 1 && Number(text) <= max ? Number(text) : undefined;

export const validateLodging = (form: LodgingForm): { ok: true; value: LodgingFields } | { ok: false; errors: LodgingErrors } => {
  const errors: LodgingErrors = {}, name = form.name.trim(), mapsUrl = form.mapsUrl.trim();
  if (name === "") errors.name = "Ingresá el nombre del lugar."; else if ([...name].length > 120) errors.name = "Admite hasta 120 caracteres.";
  if (mapsUrl !== "" && parseMapsLink(mapsUrl).kind !== "valid") errors.mapsUrl = "Pegá un link de Google Maps válido.";
  if (form.checkIn && form.checkOut && form.checkOut <= form.checkIn) errors.checkOut = "La salida tiene que ser después de la entrada.";
  const stay = { name, mapsUrl: mapsUrl || null, checkIn: form.checkIn || null, checkOut: form.checkOut || null };
  // The price is optional: staying at a friend's house is also a place.
  if (form.price.trim() === "") return Object.keys(errors).length > 0 ? { ok: false, errors }
    : { ok: true, value: { ...stay, price: null, currency: null, priceBasis: "total", people: null, nights: null } };
  const price = parseAmount(form.price);
  const people = usesPeople(form.priceBasis) ? whole(form.people, 100) : null, nights = usesNights(form.priceBasis) ? whole(form.nights, 365) : null;
  if (!price.ok) errors.price = amountErrors[price.code];
  if (form.currency === "") errors.currency = "Elegí la moneda.";
  if (people === undefined) errors.people = "Ingresá cuántas personas, de 1 a 100.";
  if (nights === undefined) errors.nights = "Ingresá cuántas noches, de 1 a 365.";
  if (Object.keys(errors).length > 0 || !price.ok || form.currency === "" || people === undefined || nights === undefined) return { ok: false, errors };
  return { ok: true, value: { ...stay, price: price.amount, currency: form.currency, priceBasis: form.priceBasis, people, nights } };
};
const serverMessages: LodgingErrors = { name: "Revisá el nombre.", price: "El total de la estadía es demasiado alto o no es válido.", currency: "Elegí la moneda.", people: "Revisá las personas.",
  nights: "Revisá las noches.", mapsUrl: "Revisá el link de Maps.", checkIn: "Revisá la fecha.", checkOut: "Revisá la fecha." };
export const splitTooHigh = "Los pagos o el reparto cargados superan el nuevo precio. Ajustalos primero en «Pagos y reparto».";
export const serverLodgingErrors = (fields: readonly { field: string }[] | undefined): { errors: LodgingErrors; split: boolean } => ({
  errors: Object.fromEntries((fields ?? []).flatMap(({ field }) => field in serverMessages ? [[field, serverMessages[field as keyof LodgingForm]]] : [])),
  split: (fields ?? []).some(({ field }) => field.startsWith("expense.")) });
