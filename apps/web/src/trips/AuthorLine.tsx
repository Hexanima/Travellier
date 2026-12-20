import type { ReactNode } from "react";
import { Avatar } from "../components/index.js";
import { authorLabel, personName, type PhotoPeople } from "./photo-people.js";
import "./itinerary.css";

/** Quién y cuándo, en el mismo formato en el diario, el detalle y los comentarios. */
export function AuthorLine({ people, authorId, children }: { people: PhotoPeople; authorId: string; children: ReactNode }) {
  return <span className="author-line">
    <Avatar name={personName(people, authorId)} />
    <span className="author-line__text">
      <strong className="author-line__name">{authorLabel(people, authorId)}</strong>
      <span className="itinerary-secondary">{children}</span>
    </span>
  </span>;
}
