import { useId, useRef, useState, type ComponentProps } from "react";
import { Button, Icon, type IconName } from "../components/index.js";
import { TransportForm } from "./TransportForm.js";
import { formatTransportCost } from "./transport-cost-summary.js";
import { transportLabels } from "./transport-detail.js";

const icons: Record<keyof typeof transportLabels, IconName> = { flight: "plane", bus_long: "bus", bus_local: "bus", car: "car", other: "route" };
type Props = ComponentProps<typeof TransportForm> & { defaultOpen?: boolean };

/**
 * One segment of a destination: what is loaded, in one glance, and its form only when it is asked for. The form stays mounted while closed,
 * so what was typed is not lost by folding it.
 */
export function TransportSection({ defaultOpen = false, onSaved, ...form }: Props) {
  const { direction, existing } = form;
  const [open, setOpen] = useState(defaultOpen);
  const [savedNow, setSavedNow] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const moment = new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const name = direction === "outbound" ? "la llegada" : "la salida";
  return <section className="journey-direction">
    <div className="journey-summary" ref={summary}>
      <h3>{direction === "outbound" ? "Llegada al destino" : "Salida del destino"}</h3>
      {existing ? <div className="journey-summary__facts">
        <Icon name={icons[existing.type]} />
        <p><strong>{transportLabels[existing.type]}</strong> · {existing.departurePlace} → {existing.arrivalPlace}
          <span className="itinerary-secondary">{moment.format(new Date(existing.departureAt))} → {moment.format(new Date(existing.arrivalAt))}</span>
          {existing.costPerPerson !== null ? <span className="itinerary-secondary">{formatTransportCost(existing.costPerPerson, existing.costCurrency ?? null)} por persona</span> : null}</p>
      </div> : <p className="itinerary-secondary">Todavía no cargaste {name}.</p>}
      {savedNow && !open ? <p className="journey-summary__saved" role="status">Cambios guardados</p> : null}
      <Button variant="secondary" aria-expanded={open} aria-controls={panelId} onClick={() => { setOpen((value) => !value); setSavedNow(false); }}>
        {open ? "Cerrar" : existing ? `Editar ${name}` : `Agregar ${name}`}</Button>
    </div>
    <div id={panelId} hidden={!open}>
      <TransportForm {...form} onSaved={(transport) => {
        onSaved(transport);
        setOpen(false); setSavedNow(true);
        summary.current?.querySelector("button")?.focus();
      }} />
    </div>
  </section>;
}
