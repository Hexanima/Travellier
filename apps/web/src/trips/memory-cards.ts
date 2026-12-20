import { staleMarginMs } from "./gallery-pages.js";
import type { PostCard, PostResponse } from "./trip-post-api.js";

/**
 * Margen de vencimiento de una portada firmada: el mismo criterio que la galería (`staleMarginMs` de `gallery-pages`, usado por
 * `use-gallery`), para que la lista y la galería decidan igual cuándo una url firmada ya no sirve.
 */
export const coverStaleMarginMs = staleMarginMs;

/** Un recuerdo tal como puede llegar a la lista: el post siempre, los campos de tarjeta solo si quien lo trajo los conoce. */
export type ListedMemory = PostResponse & Partial<Omit<PostCard, keyof PostResponse>>;

/** Completa los campos de tarjeta ausentes (un recuerdo guardado localmente no los tiene): contadores en 0, sin actividad raíz ni portada. */
export const cardOf = (post: ListedMemory): PostCard => ({
  ...post,
  likeCount: post.likeCount ?? 0, commentCount: post.commentCount ?? 0, descendantCount: post.descendantCount ?? 0, photoCount: post.photoCount ?? 0,
  rootActivity: post.rootActivity ?? null, cover: post.cover ?? null,
});

/**
 * Conserva la url firmada que ya está en pantalla mientras siga sirviendo, así un refresco silencioso no vuelve a descargar cada portada:
 * cada respuesta firma de nuevo y traería una url distinta para la misma foto. Adopta la url nueva al cambiar la foto, al quedar la anterior
 * dentro del margen de vencimiento (`coverStaleMarginMs`) y cuando esa imagen ya falló. Una url conservada mantiene su propio vencimiento:
 * nunca hereda el de la url nueva. Devuelve la misma lista recibida si no hay nada que conservar, para que `sameValue` no cambie el estado.
 */
export function mergeCovers(previous: readonly PostCard[], next: readonly PostCard[], now: number, failed: ReadonlySet<string> = new Set()): PostCard[] {
  const before = new Map(previous.map((post) => [post.id, post.cover]));
  let kept = false;
  const merged = next.map((post) => {
    const old = before.get(post.id);
    const cover = post.cover;
    if (!cover || !old || old.id !== cover.id || old.url === cover.url) return post;
    if (failed.has(cover.id) || Date.parse(old.expiresAt) - now <= coverStaleMarginMs) return post;
    kept = true;
    return { ...post, cover: { ...cover, url: old.url, expiresAt: old.expiresAt } };
  });
  return kept ? merged : next as PostCard[];
}

/** Nombre accesible del enlace estirado de la tarjeta: el enlace ya no envuelve el texto, así que lo nombra con una línea del recuerdo. */
export const cardLinkLabel = (description: string | null, max = 140): string => {
  const clean = description?.replace(/\s+/g, " ").trim();
  if (!clean) return "Ver recuerdo sin texto";
  return `Ver recuerdo: ${clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean}`;
};
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
/** «Me gusta» es invariable, como en el detalle del recuerdo. */
export const likeLabel = (count: number) => plural(count, "me gusta", "me gusta");
export const commentLabel = (count: number) => plural(count, "comentario", "comentarios");
/** Las continuaciones de la cadena del recuerdo. */
export const chainLabel = (count: number) => plural(count, "continuación", "continuaciones");
