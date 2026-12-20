import { useRef, useState } from "react";
import { networkNotice } from "../api/index.js";
import { Button, Icon, Modal } from "../components/index.js";
import { LocationPreview } from "./LocationPreview.js";
import { LodgingDialog, LodgingSplitDialog } from "./LodgingDialog.js";
import { lodgingBreakdown, lodgingDates, lodgingSettled, lodgingTotal } from "./lodging-view.js";
import type { PhotoPeople } from "./photo-people.js";
import { toLocalDateTime, currentTimeZone } from "./transport-local-time.js";
import type { JourneyTransport } from "./trip-journey-api.js";
import type { TripLodging, TripLodgingApi } from "./trip-lodging-api.js";
import "./itinerary.css";

type Props = { tripId: string; destinationId: string; destinationName: string; items: readonly TripLodging[]; transports: readonly JourneyTransport[]; people: PhotoPeople;
  /** Who paid and the split only matter when the Trip settles its balance. */ balance: boolean;
  lodgings: TripLodgingApi; onSaved: (lodging: TripLodging) => void; onRemoved: (lodgingId: string) => void };
type Open = { kind: "new" } | { kind: "edit" | "split" | "delete"; lodging: TripLodging };

/** Places to stay in a destination: none, one or several. */
export function LodgingSection({ tripId, destinationId, destinationName, items, transports, people, balance, lodgings, onSaved, onRemoved }: Props) {
  const [open, setOpen] = useState<Open>();
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string>();
  const busy = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const localDay = (iso: string | undefined) => iso === undefined ? undefined : toLocalDateTime(iso, currentTimeZone()).slice(0, 10);
  const defaults = { ...(people.loaded ? { people: people.names.size } : {}), checkIn: localDay(transports.find((item) => item.direction === "outbound")?.arrivalAt),
    checkOut: localDay(transports.find((item) => item.direction === "return")?.departureAt) };
  const close = () => setOpen(undefined);
  const saved = (lodging: TripLodging) => { onSaved(lodging); close(); };
  const remove = async (lodging: TripLodging) => {
    if (busy.current) return;
    busy.current = true; setRemoving(true); setRemoveError(undefined);
    const failed = "No pudimos eliminar la estadía. Intentá nuevamente.";
    try {
      const result = await lodgings.remove(tripId, lodging.id);
      // Somebody else already deleted it: the outcome that was wanted.
      if (result.ok || result.error.kind === "not-found") { onRemoved(lodging.id); close(); heading.current?.focus(); } else setRemoveError(networkNotice(result.error, failed));
    } catch { setRemoveError(failed); } finally { busy.current = false; setRemoving(false); }
  };
  return <section className="journey-direction journey-lodging" aria-label={`Estadía en ${destinationName}`}>
    <div className="journey-summary">
      <h3 ref={heading} tabIndex={-1}>Estadía</h3>
      {items.length === 0 ? <p className="itinerary-secondary">Todavía no cargaste dónde se quedan.</p> : <ul className="lodging-list">
        {items.map((lodging) => {
          const total = lodgingTotal(lodging), detail = [lodgingBreakdown(lodging), lodgingDates(lodging)].filter(Boolean);
          return <li key={lodging.id} data-lodging={lodging.id}>
            <div className="journey-summary__facts"><Icon name="bed" /><p><strong>{lodging.name}</strong>{total ? ` · ${total}` : ""}
              {detail.map((text) => <span key={text} className="itinerary-secondary">{text}</span>)}
              {balance && lodgingSettled(lodging) === false ? <span className="itinerary-secondary">Falta completar quién pagó o el reparto</span> : null}</p></div>
            <LocationPreview value={lodging.mapsUrl} context="activity" />
            <div className="lodging-actions">
              <Button variant="secondary" aria-label={`Editar ${lodging.name}`} onClick={() => setOpen({ kind: "edit", lodging })}>Editar</Button>
              {balance && total && people.loaded ? <Button variant="secondary" aria-label={`Pagos y reparto de ${lodging.name}`} onClick={() => setOpen({ kind: "split", lodging })}>Pagos y reparto</Button> : null}
              <Button variant="quiet" error aria-label={`Eliminar ${lodging.name}`} onClick={() => { setRemoveError(undefined); setOpen({ kind: "delete", lodging }); }}>Eliminar</Button>
            </div>
          </li>;
        })}
      </ul>}
      <Button variant="secondary" onClick={() => setOpen({ kind: "new" })}><Icon name="plus" />{items.length === 0 ? "Agregar estadía" : "Agregar otra estadía"}</Button>
    </div>
    {open?.kind === "new" || open?.kind === "edit" ? <LodgingDialog tripId={tripId} destinationId={destinationId} defaults={defaults} lodgings={lodgings} onSaved={saved} onClose={close}
      {...(open.kind === "edit" ? { existing: open.lodging } : {})} /> : null}
    {open?.kind === "split" ? <LodgingSplitDialog tripId={tripId} lodging={open.lodging} people={people} lodgings={lodgings} onSaved={saved} onClose={close} /> : null}
    {open?.kind === "delete" ? <div className="members-dialog"><Modal isOpen closeOnEscape title="Eliminar estadía" loading={removing} error={removeError} onClose={close}>
      <p>Se elimina «{open.lodging.name}» con su precio{balance ? ", sus pagos y su reparto" : ""}. No se puede deshacer.</p>
      <div className="trip-members-actions">
        <Button variant="secondary" onClick={close}>Cancelar</Button>
        <Button error loading={removing} loadingLabel="Eliminando…" onClick={() => void remove(open.lodging)}>Eliminar</Button>
      </div>
    </Modal></div> : null}
  </section>;
}
