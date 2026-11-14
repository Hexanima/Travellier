import "./itinerary.css";

/** Lo que muestra la minitarjeta del recuerdo del que viene una continuación: quién lo publicó, su texto y su primera foto, si tiene. */
export type MemoryParentCardProps = {
  author: string;
  description: string | null;
  /** Ausente sin foto, sin firma del servidor o cuando esa imagen ya falló: la minitarjeta se muestra igual, sin imagen. */
  thumbnail?: { url: string };
  onThumbnailError?: () => void;
};

/**
 * Minitarjeta del padre inmediato de un recuerdo (T155), distinta del chip de la actividad raíz. No es interactiva por sí misma:
 * en el diario toda la tarjeta lleva al detalle del recuerdo propio y en el detalle va dentro del enlace al recuerdo anterior.
 */
export function MemoryParentCard({ author, description, thumbnail, onThumbnailError }: MemoryParentCardProps) {
  return <span className="memory-parent-card">
    <span className="memory-parent-card__body">
      <span className="memory-parent-card__author">{author}</span>
      <span className="memory-parent-card__text">{description?.trim() ? description : "Recuerdo sin texto."}</span>
    </span>
    {thumbnail ? <img className="memory-parent-card__thumb" src={thumbnail.url} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
      onError={onThumbnailError} /> : null}
  </span>;
}
