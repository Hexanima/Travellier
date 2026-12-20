import { useLayoutEffect, useRef, useState } from "react";

/**
 * Texto de la tarjeta en dos líneas (recorte de CSS: el texto completo sigue en el DOM). El degradado solo aparece cuando de verdad
 * queda texto afuera; un texto que entra completo no se difumina ni reserva una segunda línea vacía.
 */
export function MemoryExcerpt({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [clipped, setClipped] = useState(true);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => { if (node.clientHeight > 0) setClipped(node.scrollHeight > node.clientHeight + 1); };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [text]);
  return <span className="memory-card__excerpt">
    <p ref={ref} className="itinerary-post-description memory-card__text">{text}</p>
    {clipped ? <span className="memory-card__fade" aria-hidden="true" /> : null}
  </span>;
}
