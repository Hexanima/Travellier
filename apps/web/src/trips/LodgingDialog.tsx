import { useRef, useState, type FormEvent } from "react";
import { networkNotice } from "../api/index.js";
import { Button, Feedback, Modal, SelectField, TextField } from "../components/index.js";
import { DiscardChangesModal } from "./DiscardChangesModal.js";
import { SplitEditor } from "./ExpenseSplitForm.js";
import { emptySplit, splitInput, splitTotals, type SplitDraft } from "./expense-split.js";
import { lodgingBreakdown, lodgingForm, lodgingMissing, lodgingTotal, priceBasisLabels, serverLodgingErrors, splitTooHigh, validateLodging,
  type LodgingErrors, type LodgingForm } from "./lodging-view.js";
import type { PhotoPeople } from "./photo-people.js";
import type { LodgingSummary, TripLodging, TripLodgingApi } from "./trip-lodging-api.js";
import type { TripFailure } from "./trip-management-api.js";
import { lodgingTotalCents, resolveLodging, type LodgingPriceBasis, type LodgingStay } from "app-domain";
import { currentTimeZone } from "./transport-local-time.js";
import "./itinerary.css";
import "./expenses.css";

const saveFailure = "No pudimos guardar la estadía. Intentá nuevamente.";
const taken = "Alguien ya cargó la estadía de este destino. Cerrá y actualizá la pantalla.";
const gone = "Esta estadía ya no existe. Cerrá y actualizá la pantalla.";
const failureText = (error: TripFailure | undefined) => error?.kind === "not-found" ? gone : error?.code === "JourneyConflictError" ? taken : networkNotice(error, saveFailure);

type FormProps = { tripId: string; destinationId: string; existing?: TripLodging;
  /** What the total is worked out from: nobody is asked what the Trip already knows. */
  memberCount: number; transports: readonly LodgingStay[];
  lodgings: Pick<TripLodgingApi, "create" | "update">; onSaved: (lodging: TripLodging) => void; onClose: () => void };
export function LodgingDialog({ tripId, destinationId, existing, memberCount, transports, lodgings, onSaved, onClose }: FormProps) {
  const [initial] = useState(() => lodgingForm(existing));
  const [form, setForm] = useState(initial);
  const timeZone = currentTimeZone();
  const [errors, setErrors] = useState<LodgingErrors>({});
  const [failure, setFailure] = useState<string>();
  const [saving, setSaving] = useState(false);
  const busy = useRef(false), exitRef = useRef<(() => void) | null>(null), formRef = useRef<HTMLFormElement>(null);
  const update = (change: Partial<LodgingForm>) => {
    setForm((current) => ({ ...current, ...change }));
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !(key in change))));
    setFailure(undefined);
  };
  const showErrors = (found: LodgingErrors) => {
    setErrors(found);
    const first = (["name", "mapsUrl", "price", "currency", "priceBasis"] as const).find((key) => found[key]);
    if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current) return;
    const checked = validateLodging(form);
    if (!checked.ok) { showErrors(checked.errors); return; }
    busy.current = true; setSaving(true); setFailure(undefined);
    try {
      const result = existing ? await lodgings.update(tripId, existing.id, { ...checked.value, timeZone }) : await lodgings.create(tripId, destinationId, { ...checked.value, timeZone });
      if (result.ok) { onSaved(result.value); return; }
      const mapped = result.error.kind === "validation" ? serverLodgingErrors(result.error.fields) : undefined;
      if (mapped?.split) setFailure(splitTooHigh);
      else if (mapped && Object.keys(mapped.errors).length > 0) showErrors(mapped.errors);
      else setFailure(failureText(result.error));
    } catch { setFailure(saveFailure); } finally { busy.current = false; setSaving(false); }
  };
  // Worked out with the same rule as the server; the name is not needed to see the price.
  const checked = validateLodging({ ...form, name: form.name.trim() || "-", mapsUrl: "" });
  const preview = checked.ok && checked.value.price !== null
    ? resolveLodging({ ...checked.value, people: null, nights: null, destinationId, timeZone } as unknown as LodgingSummary, { memberCount, transports }) : undefined;
  const field = (name: keyof LodgingForm) => ({ name, value: form[name], error: errors[name], loading: saving });
  const priced = form.price.trim() !== "";
  return <div className="activity-dialog"><Modal isOpen title={existing ? "Editar estadía" : "Agregar estadía"} loading={saving} onClose={() => exitRef.current?.()}>
    <form ref={formRef} className="activity-form" onSubmit={(event) => void submit(event)} noValidate>
      <TextField label="Nombre del lugar" {...field("name")} onChange={(event) => update({ name: event.target.value })} />
      <TextField label="Link de Google Maps (opcional)" inputMode="url" {...field("mapsUrl")} onChange={(event) => update({ mapsUrl: event.target.value })} />
      <div className="activity-date-time">
        <TextField label="Precio (opcional)" inputMode="decimal" autoComplete="off" {...field("price")} onChange={(event) => update({ price: event.target.value })} />
        <SelectField label="Moneda" {...field("currency")} disabled={!priced} onChange={(event) => update({ currency: event.target.value as LodgingForm["currency"] })}>
          <option value="">Elegí</option><option value="ARS">ARS</option><option value="EUR">EUR</option><option value="USD">USD</option></SelectField>
      </div>
      {priced ? <SelectField label="¿Cómo se cobra?" {...field("priceBasis")} onChange={(event) => update({ priceBasis: event.target.value as LodgingPriceBasis })}>
        {Object.entries(priceBasisLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField> : null}
      {preview && lodgingTotal(preview) ? <p className="lodging-preview" role="status"><strong>Total: {lodgingTotal(preview)}</strong>
        {lodgingBreakdown(preview) ? <span className="itinerary-secondary">{lodgingBreakdown(preview)}</span> : null}</p>
        : preview ? <p className="itinerary-secondary" role="status">{lodgingMissing(preview)}</p> : null}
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
