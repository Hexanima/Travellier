import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { networkNotice } from "../api/index.js";
import { Button, Feedback } from "../components/index.js";
import type { TripFailure } from "./trip-management-api.js";
import type { PublishedPhoto, TripPhotoApi } from "./trip-photo-api.js";
import "./itinerary.css";

/** Throttle de la renovación de urls firmadas, como en la galería del viaje. */
export const photoRenewIntervalMs = 10_000;
const loadFailure = "No pudimos cargar las fotos. Revisá tu conexión e intentá nuevamente.";
const renewFailure = "No pudimos renovar algunas fotos. Se conservan las que ya estaban cargadas.";

type State = { kind: "loading" } | { kind: "error"; error: TripFailure } | { kind: "ready"; items: readonly PublishedPhoto[] };
/** El orden visible es siempre `order`, sin depender de cómo llegue la respuesta. */
const byOrder = (items: readonly PublishedPhoto[]) => [...items].sort((a, b) => a.order - b.order);
export type MemoryPhotoCarouselProps = { tripId: string; postId: string; list: TripPhotoApi["listForPost"]; now?: () => number };

/**
 * Todas las fotos del recuerdo en un carrusel horizontal con snapping. Las urls firmadas viven solo en el `img` (nunca en estado de historial,
 * url ni almacenamiento) y se vuelven a pedir cuando una imagen falla por vencimiento, con el mismo criterio que la galería del viaje.
 */
export function MemoryPhotoCarousel({ tripId, postId, list, now = Date.now }: MemoryPhotoCarouselProps) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [renewFailed, setRenewFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** La foto visible vive fuera del render: desplazarse no tiene que volver a dibujar el carril. */
  const index = useRef(0);
  const track = useRef<HTMLUListElement>(null);
  const alive = useRef(true);
  /** Las fotos vigentes fuera del render: la renovación asincrónica las compara con lo que trae. */
  const current = useRef<readonly PublishedPhoto[]>([]);
  /** Por foto, la url que ya falló: una url renovada que vuelve a fallar no pide otra renovación. */
  const tried = useRef(new Map<string, string>());
  const lastRenew = useRef(0);
  const renewing = useRef(false);

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    tried.current.clear(); lastRenew.current = 0; renewing.current = false;
    setState((previous) => previous.kind === "ready" ? previous : { kind: "loading" });
    void (async () => {
      try {
        const result = await list(tripId, postId);
        if (cancelled) return;
        if (result.ok) {
          const ordered = byOrder(result.value);
          current.current = ordered;
          setState({ kind: "ready", items: ordered });
          setFailed(new Set()); setRenewFailed(false); index.current = 0;
        } else setState({ kind: "error", error: result.error });
      } catch {
        if (!cancelled) setState({ kind: "error", error: { kind: "network" } });
      }
    })();
    return () => { cancelled = true; alive.current = false; };
  }, [tripId, postId, list, attempt]);

  /** Una sola renovación a la vez: pide las urls de nuevo y conserva lo que ya está en pantalla si falla. */
  const renew = useCallback(() => {
    if (renewing.current) return;
    renewing.current = true;
    lastRenew.current = now();
    void (async () => {
      try {
        const result = await list(tripId, postId);
        if (!alive.current) return;
        if (!result.ok) {
          setRenewFailed(true);
          setFailed((previous) => {
            const next = new Set(previous);
            for (const item of current.current) if (item.url !== undefined && tried.current.get(item.id) === item.url) next.add(item.id);
            return next;
          });
          return;
        }
        const before = new Map(current.current.map((item) => [item.id, item.url]));
        current.current = byOrder(result.value);
        setState({ kind: "ready", items: current.current });
        setRenewFailed(false);
        // Una foto con url nueva tiene otra oportunidad; la que volvió igual después de fallar se muestra como fallida.
        setFailed((previous) => {
          const next = new Set(previous);
          for (const item of current.current) {
            if (before.get(item.id) !== item.url) next.delete(item.id);
            else if (item.url !== undefined && tried.current.get(item.id) === item.url) next.add(item.id);
          }
          return next;
        });
      } catch {
        if (alive.current) setRenewFailed(true);
      } finally {
        renewing.current = false;
      }
    })();
  }, [list, tripId, postId, now]);

  const imageError = useCallback((photo: PublishedPhoto) => {
    if (photo.url === undefined) return;
    const markFailed = () => setFailed((previous) => new Set(previous).add(photo.id));
    if (tried.current.get(photo.id) === photo.url) { if (!renewing.current) markFailed(); return; }
    if (tried.current.has(photo.id)) { markFailed(); return; } // la url renovada también falló
    tried.current.set(photo.id, photo.url);
    if (renewing.current) return; // ya hay una renovación en curso: espera sus urls
    if (lastRenew.current !== 0 && now() - lastRenew.current < photoRenewIntervalMs) { markFailed(); return; }
    renew();
  }, [now, renew]);

  const retryImage = useCallback((photoId: string) => {
    tried.current.delete(photoId);
    setFailed((previous) => { const next = new Set(previous); next.delete(photoId); return next; });
    renew();
  }, [renew]);
  const retryRenew = useCallback(() => { setRenewFailed(false); tried.current.clear(); renew(); }, [renew]);

  const items = state.kind === "ready" ? state.items : [];
  const move = (target: number) => {
    const node = track.current;
    const clamped = Math.max(0, Math.min(target, items.length - 1));
    if (clamped === index.current) return;
    index.current = clamped;
    const item = node?.children.item(clamped);
    // jsdom no implementa scrollTo: el contrato de scroll-snap se verifica en navegador.
    if (node && item instanceof HTMLElement && typeof node.scrollTo === "function") node.scrollTo({ left: item.offsetLeft - node.offsetLeft });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const target = event.key === "ArrowRight" ? index.current + 1 : event.key === "ArrowLeft" ? index.current - 1
      : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : undefined;
    if (target === undefined) return;
    event.preventDefault();
    move(target);
  };
  /** Un desplazamiento manual deja las flechas donde quedó la vista. */
  const onScroll = () => {
    const node = track.current;
    if (!node) return;
    let best = 0;
    let distance = Number.POSITIVE_INFINITY;
    Array.from(node.children).forEach((child, position) => {
      if (!(child instanceof HTMLElement)) return;
      const value = Math.abs(child.offsetLeft - node.offsetLeft - node.scrollLeft);
      if (value < distance) { distance = value; best = position; }
    });
    index.current = best;
  };

  // Mientras no se sabe si el recuerdo tiene fotos no se dibuja nada: la mayoría son solo texto y una sección «Fotos» que aparece y desaparece molesta.
  if (state.kind === "loading" || (state.kind === "ready" && items.length === 0)) return null;
  const error = state.kind === "error" ? state.error : undefined;
  const unavailable = error !== undefined && ["not-found", "forbidden"].includes(error.kind);
  const errorText = error === undefined ? undefined
    : unavailable ? "Las fotos de este recuerdo no están disponibles para tu cuenta."
    : error.kind === "unauthorized" ? "Tu sesión venció. Volvé a iniciar sesión."
    : networkNotice(error, loadFailure);
  const name = (position: number) => `Foto ${position + 1} de ${items.length}`;
  return <section className="activity-detail memory-photos" aria-labelledby="memory-photos-title">
    <h3 id="memory-photos-title" className="ui-visually-hidden">Fotos</h3>
    {errorText ? <div className="trips-state">
      <Feedback variant="error">{errorText}</Feedback>
      {unavailable ? null
        : error?.kind === "unauthorized" ? <Link to="/login">Iniciar sesión</Link>
        : <Button onClick={() => setAttempt((value) => value + 1)}>Reintentar</Button>}
    </div> : null}
    {renewFailed ? <div className="trips-state">
      <Feedback variant="error">{renewFailure}</Feedback>
      <Button onClick={retryRenew}>Reintentar</Button>
    </div> : null}
    {items.length > 0 ? <ul className="memory-photos__track" ref={track} tabIndex={0} aria-label="Fotos del recuerdo" onKeyDown={onKeyDown} onScroll={onScroll}>
      {items.map((item, position) => <li className="memory-photos__item" key={item.id} data-memory-photo={item.id}>
        {item.url !== undefined && !failed.has(item.id)
          ? <img src={item.url} alt={name(position)} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => imageError(item)} />
          : <div className="memory-photos__failed">
            <p>{name(position)}</p>
            <p>No se pudo cargar la imagen</p>
            <button type="button" className="ui-button" aria-label={`Reintentar ${name(position).toLowerCase()}`} onClick={() => retryImage(item.id)}>Reintentar</button>
          </div>}
      </li>)}
    </ul> : null}
  </section>;
}
