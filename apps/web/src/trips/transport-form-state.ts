import { validateUrbanTransportSteps } from "app-domain";
import type { JourneyTransport, TransportCurrency, TransportDirection, TransportInput, TransportType, UrbanTransportStep } from "./trip-journey-api.js";
import { dateProblem, splitDateTime, timeProblem } from "../components/date-text.js";
import { MAX_AMOUNT_TEXT } from "./amount-limits.js";
import { amountText, parseAmount, type AmountError } from "./expense-draft.js";
import { currentTimeZone, localStepInstant, parseLocalDateTime, toLocalDateTime } from "./transport-local-time.js";

const isCurrency = (value: string): value is TransportCurrency => value === "ARS" || value === "EUR" || value === "USD";

export type UrbanStepFormValues = { line: string; fromStop: string; toStop: string; estimatedTime: string; estimatedAt?: string };

export type TransportFormValues = {
  type: TransportType;
  departurePlace: string;
  departureAt: string;
  arrivalPlace: string;
  arrivalAt: string;
  costPerPerson: string;
  /** "" = not chosen yet. */
  costCurrency: string;
  flightNumber: string;
  company: string;
  steps: UrbanStepFormValues[];
  requiresTimeConfirmation?: boolean;
  legacyTimesConfirmed?: boolean;
  timeZone?: string;
  editedDates?: Partial<Record<"departureAt" | "arrivalAt", boolean>>;
};

export const costMessages: Record<AmountError, string> = {
  required: "Ingresá el costo.",
  invalid: "Ingresá un costo mayor a cero, por ejemplo 12,50.",
  precision: "El costo admite hasta 2 decimales. No lo redondeamos por vos.",
  exceeds_max: `El costo no puede superar ${MAX_AMOUNT_TEXT}. No lo redondeamos por vos.`,
};

export type FormValidation = { ok: true; value: TransportInput } | { ok: false; errors: Record<string, string> };

export type DestinationNeighbors = {
  previousArrivalAt?: string; previousDepartureAt?: string;
  nextArrivalAt?: string; nextDepartureAt?: string;
};

/** The stored cost as text: the formatted one when it reproduces the value exactly, otherwise the original number (never rounded or emptied). */
const storedCostText = (cost: number): { text: string; faithful: boolean } => {
  const formatted = amountText(cost);
  const parsed = formatted === "" ? undefined : parseAmount(formatted);
  if (parsed?.ok && parsed.amount === cost) return { text: formatted, faithful: true };
  return { text: String(cost), faithful: false };
};

export const formValuesFromTransport = (transport: JourneyTransport, timeZone = currentTimeZone()): TransportFormValues => ({
  timeZone,
  type: transport.type,
  departurePlace: transport.departurePlace,
  departureAt: toLocalDateTime(transport.departureAt, timeZone),
  arrivalPlace: transport.arrivalPlace,
  arrivalAt: toLocalDateTime(transport.arrivalAt, timeZone),
  costPerPerson: transport.costPerPerson === null ? "" : storedCostText(transport.costPerPerson).text,
  // A previous cost without a currency is never preselected: the person must choose it.
  costCurrency: transport.costCurrency ?? "",
  flightNumber: transport.type === "flight" ? transport.details.flightNumber ?? "" : "",
  company: transport.type === "bus_long" ? transport.details.company ?? "" : "",
  steps: transport.type === "bus_local" ? transport.details.steps.map((step) => ({ ...step,
    estimatedTime: step.estimatedAt ? toLocalDateTime(step.estimatedAt, timeZone).slice(-5) : step.estimatedTime!,
  })) : [],
  requiresTimeConfirmation: transport.type === "bus_local" && transport.details.steps.some((step) => !step.estimatedAt),
  legacyTimesConfirmed: false,
});

/** What to say when a date and time give no instant: the half that is wrong, or the clock change that skips that hour. */
const dateTimeProblem = (value: string): string => {
  const { date, time } = splitDateTime(value);
  if (!date && !time) return "Ingresá la fecha y la hora.";
  return dateProblem(date) ?? timeProblem(time) ?? "Esa hora no existe ese día por el cambio de horario. Elegí otra.";
};

const resolveDateTime = (value: string, timeZone: string, original?: string, edited = false) => {
  if (original && !edited && value === toLocalDateTime(original, timeZone)) return { date: new Date(original), iso: original };
  const date = parseLocalDateTime(value, timeZone);
  return date ? { date, iso: date.toISOString() } : undefined;
};

export const prepareTransportInput = (values: TransportFormValues, direction: TransportDirection,
  complementary?: Pick<JourneyTransport, "direction" | "departureAt" | "arrivalAt">,
  neighbors?: DestinationNeighbors,
  original?: Pick<JourneyTransport, "departureAt" | "arrivalAt"> & Partial<Pick<JourneyTransport, "costPerPerson">>): FormValidation => {
  const errors: Record<string, string> = {};
  const departurePlace = values.departurePlace.trim();
  const arrivalPlace = values.arrivalPlace.trim();
  if (!departurePlace) errors.departurePlace = "Ingresá el lugar de salida.";
  if (!arrivalPlace) errors.arrivalPlace = "Ingresá el lugar de llegada.";

  const timeZone = values.timeZone ?? currentTimeZone();
  const departure = resolveDateTime(values.departureAt, timeZone, original?.departureAt, values.editedDates?.departureAt);
  const arrival = resolveDateTime(values.arrivalAt, timeZone, original?.arrivalAt, values.editedDates?.arrivalAt);
  const departureAt = departure?.date;
  const arrivalAt = arrival?.date;
  if (!departureAt) errors.departureAt = dateTimeProblem(values.departureAt);
  if (!arrivalAt) errors.arrivalAt = dateTimeProblem(values.arrivalAt);
  if (departureAt && arrivalAt && arrivalAt.getTime() < departureAt.getTime()) {
    errors.arrivalAt = "La llegada no puede ser anterior a la salida.";
  }
  if (complementary?.direction === "return" && direction === "outbound" && arrivalAt &&
      arrivalAt.getTime() > Date.parse(complementary.departureAt)) {
    errors.arrivalAt = "La llegada al destino no puede ser posterior a su salida.";
  }
  if (complementary?.direction === "outbound" && direction === "return" && departureAt &&
      departureAt.getTime() < Date.parse(complementary.arrivalAt)) {
    errors.departureAt = "La salida del destino no puede ser anterior a su llegada.";
  }
  const destinationAt = direction === "outbound" ? arrivalAt : departureAt;
  const destinationField = direction === "outbound" ? "arrivalAt" : "departureAt";
  const destinationLabel = direction === "outbound" ? "La llegada" : "La salida";
  const previousAt = neighbors?.previousDepartureAt ?? neighbors?.previousArrivalAt;
  const nextAt = neighbors?.nextArrivalAt ?? neighbors?.nextDepartureAt;
  if (destinationAt && previousAt && destinationAt.getTime() < Date.parse(previousAt)) {
    errors[destinationField] = `${destinationLabel} no puede ser anterior a la ${neighbors?.previousDepartureAt ? "salida" : "llegada"} del destino anterior.`;
  }
  if (destinationAt && nextAt && destinationAt.getTime() > Date.parse(nextAt)) {
    errors[destinationField] = `${destinationLabel} no puede ser posterior ${neighbors?.nextArrivalAt ? "a la llegada al" : "a la salida del"} destino siguiente.`;
  }

  let costPerPerson: number | null = null;
  // A stored cost outside the input rules that the person did not touch travels as stored and is not validated.
  const stored = original?.costPerPerson;
  const hasCost = values.type === "flight" || values.type === "bus_long";
  const untouchedStored = hasCost && typeof stored === "number" && !storedCostText(stored).faithful && values.costPerPerson === String(stored);
  if (untouchedStored) {
    costPerPerson = stored;
    if (!isCurrency(values.costCurrency)) errors.costCurrency = "Elegí la moneda del costo.";
  } else if (hasCost && values.costPerPerson.trim() !== "") {
    const parsed = parseAmount(values.costPerPerson);
    if (!parsed.ok) errors.costPerPerson = costMessages[parsed.code];
    else {
      costPerPerson = parsed.amount;
      if (!isCurrency(values.costCurrency)) errors.costCurrency = "Elegí la moneda del costo.";
    }
  }
  const costCurrency: TransportCurrency | null = costPerPerson !== null && isCurrency(values.costCurrency) ? values.costCurrency : null;

  let steps: Extract<UrbanTransportStep, { estimatedAt: string }>[] = [];
  if (values.type === "bus_local") {
    if (values.steps.length === 0) errors["details.steps"] = "Agregá al menos un tramo.";
    let previousAt = departureAt;
    steps = values.steps.map((step, index) => {
      const next = { line: step.line.trim(), fromStop: step.fromStop.trim(), toStop: step.toStop.trim(),
        estimatedTime: step.estimatedTime.trim() };
      for (const field of ["line", "fromStop", "toStop"] as const) {
        if (!next[field]) errors[`details.steps[${index}].${field}`] = "Completá este campo.";
      }
      let stepAt = new Date(Number.NaN);
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(next.estimatedTime)) {
        errors[`details.steps[${index}].estimatedTime`] = timeProblem(next.estimatedTime)!;
      } else if (previousAt && arrivalAt && departureAt && arrivalAt >= departureAt) {
        const [hours, minutes] = next.estimatedTime.split(":").map(Number);
        if (step.estimatedAt && toLocalDateTime(step.estimatedAt, timeZone).slice(-5) === next.estimatedTime) {
          // Editing another field must not change a previously confirmed instant or its precision.
          stepAt = new Date(step.estimatedAt);
        } else {
          stepAt = localStepInstant(previousAt, hours!, minutes!, timeZone);
        }
        if (Number.isFinite(stepAt.getTime())) previousAt = stepAt;
      }
      return { line: next.line, fromStop: next.fromStop, toStop: next.toStop,
        estimatedAt: Number.isFinite(stepAt.getTime()) ? stepAt.toISOString() : "" };
    });
    if (departureAt && arrivalAt) {
      const checked = validateUrbanTransportSteps(steps.map((step) => ({ ...step, estimatedAt: new Date(step.estimatedAt!) })), departureAt, arrivalAt);
      if (!checked.ok) for (const issue of checked.error.issues) {
        const field = issue.field.replace(/\.estimatedAt$/, ".estimatedTime");
        errors[field] ??= "La hora del tramo debe respetar el orden y estar entre la salida y la llegada.";
      }
    }
    if (values.requiresTimeConfirmation && !values.legacyTimesConfirmed) {
      errors["details.steps"] = "Confirmá las horas de los tramos en tu zona local antes de guardar.";
    }
  }
  if (Object.keys(errors).length > 0 || !departure || !arrival) return { ok: false, errors };

  const base = { direction, departurePlace, departureAt: departure.iso, arrivalPlace,
    arrivalAt: arrival.iso, costPerPerson, costCurrency };
  switch (values.type) {
    case "bus_local":
      return { ok: true, value: { ...base, type: "bus_local", costPerPerson: null, costCurrency: null, details: { steps } } };
    case "bus_long": {
      const company = values.company.trim();
      return { ok: true, value: { ...base, type: "bus_long", details: { company: company || null } } };
    }
    case "flight": {
      const flightNumber = values.flightNumber.trim();
      return { ok: true, value: { ...base, type: "flight", details: { flightNumber: flightNumber || null } } };
    }
    case "car":
    case "other":
      return { ok: true, value: { ...base, type: values.type, costPerPerson: null, costCurrency: null, details: {} } };
  }
};
