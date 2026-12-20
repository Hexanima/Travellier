import { useRef, useState, type FormEvent } from "react";
import { networkNotice } from "../api/index.js";
import { Button, Feedback, Modal, SelectField, TextField } from "../components/index.js";
import { DiscardChangesModal } from "./DiscardChangesModal.js";
import { SplitEditor } from "./ExpenseSplitForm.js";
import { emptySplit, splitInput, splitTotals, type SplitDraft } from "./expense-split.js";
import { lodgingBreakdown, lodgingForm, lodgingTotal, nightsBetween, priceBasisLabels, serverLodgingErrors, splitTooHigh, usesNights, usesPeople, validateLodging,
  type LodgingErrors, type LodgingForm } from "./lodging-view.js";
import type { PhotoPeople } from "./photo-people.js";
import type { LodgingSummary, TripLodging, TripLodgingApi } from "./trip-lodging-api.js";
import type { TripFailure } from "./trip-management-api.js";
import { lodgingTotalCents, type LodgingPriceBasis } from "app-domain";
import "./itinerary.css";
import "./expenses.css";

const saveFailure = "No pudimos guardar la estadía. Intentá nuevamente.";
const gone = "Esta estadía ya no existe. Cerrá y actualizá la pantalla.";
const failureText = (error: TripFailure | undefined) => error?.kind === "not-found" ? gone : networkNotice(error, saveFailure);

type FormProps = { tripId: string; destinationId: string; existing?: TripLodging; defaults: { people?: number; checkIn?: string; checkOut?: string };
  lodgings: Pick<TripLodgingApi, "create" | "update">; onSaved: (lodging: TripLodging) => void; onClose: () => void };
export function LodgingDialog({ tripId, destinationId, existing, defaults, lodgings, onSaved, onClose }: FormProps) {
  const [initial] = useState(() => lodgingForm(existing, defaults));
  const [form, setForm] = useState(initial);
  // While nobody types the nights they follow the dates; a typed number is respected.
  const [nightsTyped, setNightsTyped] = useState(existing?.nights != null);
  const [errors, setErrors] = useState<LodgingErrors>({});
  const [failure, setFailure] = useState<string>();
  const [saving, setSaving] = useState(false);
  const busy = useRef(false), exitRef = useRef<(() => void) | null>(null), formRef = useRef<HTMLFormElement>(null);
  const update = (change: Partial<LodgingForm>) => {
    setForm((current) => {
      const next = { ...current, ...change };
      if (!nightsTyped && ("checkIn" in change || "checkOut" in change)) next.nights = String(nightsBetween(next.checkIn, next.checkOut) ?? "");
      return next;
    });
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !(key in change))));
    setFailure(undefined);
  };
  const showErrors = (found: LodgingErrors) => {
    setErrors(found);
    const first = (["name", "checkIn", "checkOut", "mapsUrl", "price", "currency", "priceBasis", "people", "nights"] as const).find((key) => found[key]);
    if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current) return;
    const checked = validateLodging(form);
    if (!checked.ok) { showErrors(checked.errors); return; }
    busy.current = true; setSaving(true); setFailure(undefined);
    try {
      const result = existing ? await lodgings.update(tripId, existing.id, checked.value) : await lodgings.create(tripId, destinationId, checked.value);
      if (result.ok) { onSaved(result.value); return; }
      const mapped = result.error.kind === "validation" ? serverLodgingErrors(result.error.fields) : undefined;
      if (mapped?.split) setFailure(splitTooHigh);
      else if (mapped && Object.keys(mapped.errors).length > 0) showErrors(mapped.errors);
      else setFailure(failureText(result.error));
    } catch { setFailure(saveFailure); } finally { busy.current = false; setSaving(false); }
  };
  const checked = validateLodging(form);
  const preview = checked.ok && checked.value.price !== null ? checked.value as LodgingSummary : undefined;
  const field = (name: keyof LodgingForm) => ({ name, value: form[name], error: errors[name], loading: saving });
  const priced = form.price.trim() !== "";
  return <div className="activity-dialog"><Modal isOpen title={existing ? "Editar estadía" : "Agregar estadía"} loading={saving} onClose={() => exitRef.current?.()}>
    <form ref={formRef} className="activity-form" onSubmit={(event) => void submit(event)} noValidate>
      <TextField label="Nombre del lugar" {...field("name")} onChange={(event) => update({ name: event.target.value })} />
      <div className="activity-date-time">
        <TextField label="Entrada (opcional)" type="date" {...field("checkIn")} onChange={(event) => update({ checkIn: event.target.value })} />
        <TextField label="Salida (opcional)" type="date" {...field("checkOut")} onChange={(event) => update({ checkOut: event.target.value })} />
      </div>
      <TextField label="Link de Google Maps (opcional)" inputMode="url" {...field("mapsUrl")} onChange={(event) => update({ mapsUrl: event.target.value })} />
      <div className="activity-date-time">
        <TextField label="Precio (opcional)" inputMode="decimal" autoComplete="off" {...field("price")} onChange={(event) => update({ price: event.target.value })} />
        <SelectField label="Moneda" {...field("currency")} disabled={!priced} onChange={(event) => update({ currency: event.target.value as LodgingForm["currency"] })}>
          <option value="">Elegí</option><option value="ARS">ARS</option><option value="EUR">EUR</option><option value="USD">USD</option></SelectField>
      </div>
      {priced ? <SelectField label="¿Cómo se cobra?" {...field("priceBasis")} onChange={(event) => update({ priceBasis: event.target.value as LodgingPriceBasis })}>
        {Object.entries(priceBasisLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField> : null}
      {priced && form.priceBasis !== "total" ? <div className="activity-date-time">
        {usesPeople(form.priceBasis) ? <TextField label="Personas" inputMode="numeric" {...field("people")} onChange={(event) => update({ people: event.target.value })} /> : null}
        {usesNights(form.priceBasis) ? <TextField label="Noches" inputMode="numeric" {...field("nights")} onChange={(event) => { setNightsTyped(true); update({ nights: event.target.value }); }} /> : null}
      </div> : null}
      {preview && lodgingTotal(preview) ? <p className="lodging-preview" role="status"><strong>Total: {lodgingTotal(preview)}</strong>
        {lodgingBreakdown(preview) ? <span className="itinerary-secondary">{lodgingBreakdown(preview)}</span> : null}</p> : null}
      {failure ? <Feedback variant="error">{failure}</Feedback> : null}
      <Button type="submit" loading={saving}>{existing ? "Guardar cambios" : "Agregar estadía"}</Button>
      <DiscardChangesModal dirty={JSON.stringify(form) !== JSON.stringify(initial)} saving={saving} exitRef={exitRef}
        message="Si salís ahora, vas a perder los cambios de la estadía." onDiscard={onClose} />
    </form>
  </Modal></div>;
}

type SplitProps = { tripId: string; lodging: TripLodging; people: PhotoPeople; lodgings: Pick<TripLodgingApi, "update">; onSaved: (lodging: TripLodging) => void; onClose: () => void };
/** Who paid the place and how it is shared, with the same editor as the expenses; here it is saved on the spot. */
export function LodgingSplitDialog({ tripId, lodging, people, lodgings, onSaved, onClose }: SplitProps) {
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const leaving = useRef(false), exitRef = useRef<(() => void) | null>(null);
  const cents = lodgingTotalCents(lodging);
  const totals = cents === null || lodging.currency === null ? undefined : splitTotals(null, { totalAmount: cents / 100, currency: lodging.currency } as never);
  const accept = async (split: SplitDraft) => {
    const input = splitInput(split, lodging);
    if (Object.keys(input).length === 0) { onClose(); return; }
    leaving.current = true; setSaving(true); setFailure(undefined);
    try {
      const result = await lodgings.update(tripId, lodging.id, input);
      if (result.ok) { onSaved(result.value); return; }
      setFailure(result.error.kind === "validation" ? "Alguna fila ya no es válida: puede que esa persona haya salido del viaje o que haya cambiado el precio. Cerrá y volvé a intentar." : failureText(result.error));
    } catch { setFailure(saveFailure); }
    leaving.current = false; setSaving(false);
  };
  return <div className="activity-dialog"><Modal isOpen title="Pagos y reparto" loading={saving} onClose={() => exitRef.current ? exitRef.current() : onClose()}>
    <p className="itinerary-secondary lodging-split__name">{lodging.name}</p>
    {totals?.ok ? <SplitEditor split={emptySplit()} onAccept={(split) => void accept(split)} saved={lodging} people={people} totals={totals.totals}
      leaving={leaving} back={onClose} direct={{ saving, exitRef, ...(failure ? { error: failure } : {}) }} /> : null}
  </Modal></div>;
}
