import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Icon } from "../components/index.js";
import { PhotoBrowser } from "./PhotoBrowser.js";
import { loadPeople, unknownPeople, type PhotoPeople } from "./photo-people.js";
import type { TripMembersApi } from "./trip-members-api.js";
import { useGalleryPages } from "./use-gallery.js";
import { useRestorePosition } from "./use-restore-position.js";
import { useInTripShell } from "./trip-state.js";
import { useTripRefreshLoader } from "./trip-refresh.js";
import { Heading } from "./Heading.js";
import { NewMemoryLink } from "./NewMemoryLink.js";
import "./itinerary.css";

export type TripPhotosScreenProps = { members: Pick<TripMembersApi, "list">; timeZone?: string };

export function TripPhotosScreen({ members, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone }: TripPhotosScreenProps) {
  const { tripId } = useParams();
  return <PhotosContent key={tripId} tripId={tripId ?? ""} members={members} timeZone={timeZone} />;
}

function PhotosContent({ tripId, members, timeZone }: { tripId: string; members: TripPhotosScreenProps["members"]; timeZone: string }) {
  const inShell = useInTripShell();
  const gallery = useGalleryPages();
  useTripRefreshLoader("photos", () => gallery.refreshFirstPage());
  const [people, setPeople] = useState<PhotoPeople>(unknownPeople);
  useEffect(() => {
    let cancelled = false;
    void loadPeople(members, tripId).then((loaded) => { if (!cancelled) setPeople(loaded); });
    return () => { cancelled = true; };
  }, [members, tripId]);
  useRestorePosition(gallery.photos.length > 0);

  const heading = useRef<HTMLHeadingElement>(null);
  const create = `/trips/${tripId}/memories/new`;
  const empty = <section className="trips-empty">
    <Heading level={inShell ? 3 : 2}>Todavía no hay fotos</Heading>
    <p>Las fotos aparecen cuando alguien las agrega a un recuerdo.</p>
    {/* Same destination as the floating button of this screen: the empty state offers the way out where the reader is looking, as in Diario, balance and the itinerary. */}
    <Link className="ui-button" to={create}>Crear un recuerdo con fotos</Link>
  </section>;
  const body = <div className="memory-feed">
      <header className="itinerary-header">
        {inShell ? <h2 className="ui-visually-hidden" ref={heading} tabIndex={-1}>Fotos</h2> : <h1 ref={heading} tabIndex={-1}>Fotos</h1>}
      </header>
      <NewMemoryLink to={create} />
      <PhotoBrowser gallery={gallery} people={people} timeZone={timeZone} tripId={tripId} label="Fotos del viaje" originLabel="fotos" empty={empty} focusTarget={() => heading.current} />
  </div>;
  if (inShell) return body;
  return <main className="app-shell trips-shell itinerary-shell">
    <div className="trips-panel">
      <Link className="trips-back" to={`/trips/${tripId}/memories`}><Icon name="back" />Volver a recuerdos</Link>
      {body}
    </div>
  </main>;
}
