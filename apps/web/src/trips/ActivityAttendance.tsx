import { Avatar } from "../components/index.js";
import { authorLabel, personName, type PhotoPeople } from "./photo-people.js";
import "./itinerary.css";

const maxFaces = 4;

/** Quién va, con la respuesta propia primero. En la agenda alcanza con las caras y el resumen; en el detalle se nombra a todos. */
export function ActivityAttendance({ userIds, people, detailed = false }: { userIds: readonly string[]; people: PhotoPeople; detailed?: boolean }) {
  if (userIds.length === 0) return <p className="activity-attendance itinerary-secondary">Todavía no va nadie.</p>;
  const ordered = [...userIds].sort((a, b) => Number(b === people.currentUserId) - Number(a === people.currentUserId) || authorLabel(people, a).localeCompare(authorLabel(people, b), "es"));
  const names = ordered.map((id) => authorLabel(people, id));
  const shown = detailed || names.length <= 2 ? names : names.slice(0, 2);
  const rest = names.length - shown.length;
  const list = rest > 0 ? `${shown.join(", ")} y ${rest} más` : shown.length > 1 ? `${shown.slice(0, -1).join(", ")} y ${shown[shown.length - 1]}` : shown[0];
  return <p className="activity-attendance">
    <span className="activity-attendance__faces">{ordered.slice(0, maxFaces).map((id) => <Avatar key={id} small name={personName(people, id)} />)}</span>
    <span>{names.length > 1 ? `Van ${names.length}: ${list}` : names[0] === "Vos" ? "Por ahora vas solo vos" : `Va ${list}`}</span>
  </p>;
}
