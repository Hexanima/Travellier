import { describe, expect, it } from "vitest";
import { cardLinkLabel, chainLabel, commentLabel, coverStaleMarginMs, likeLabel, mergeCovers } from "./memory-cards.js";
import { itineraryId } from "./itinerary-test-fixture.js";
import type { PostCard } from "./trip-post-api.js";

const tripId = itineraryId(1);
const at = (ms: number) => new Date(ms).toISOString();
const card = (n: number, cover?: { id: number; url: string; expiresAt: string }): PostCard => ({
  id: itineraryId(n), tripId, authorId: itineraryId(20), description: `Recuerdo ${n}`, mapsUrl: null,
  activityId: null, parentPostId: null, transportId: null, createdAt: "2026-01-01T10:00:00.000Z",
  likeCount: 0, commentCount: 0, descendantCount: 0, photoCount: cover ? 1 : 0, rootActivity: null,
  cover: cover ? { id: itineraryId(cover.id), order: 0, url: cover.url, expiresAt: cover.expiresAt } : null,
});
const now = Date.parse("2026-03-01T10:00:00.000Z");
const far = at(now + coverStaleMarginMs + 60_000);
const soon = at(now + coverStaleMarginMs - 1_000);

describe("mergeCovers", () => {
  it("conserva la url y el vencimiento anteriores mientras la foto sea la misma y falte para vencer", () => {
    const previous = [card(11, { id: 50, url: "https://s3/a?sig=old", expiresAt: far })];
    const next = [card(11, { id: 50, url: "https://s3/a?sig=new", expiresAt: at(now + 600_000) })];
    expect(mergeCovers(previous, next, now)[0]!.cover).toEqual({ id: itineraryId(50), order: 0, url: "https://s3/a?sig=old", expiresAt: far });
  });
  it("adopta la url nueva cuando la anterior está dentro del margen de vencimiento", () => {
    const previous = [card(11, { id: 50, url: "https://s3/a?sig=old", expiresAt: soon })];
    const next = [card(11, { id: 50, url: "https://s3/a?sig=new", expiresAt: at(now + 600_000) })];
    expect(mergeCovers(previous, next, now)[0]!.cover?.url).toBe("https://s3/a?sig=new");
  });
  it("adopta la url nueva cuando cambió el id de la foto", () => {
    const previous = [card(11, { id: 50, url: "https://s3/a?sig=old", expiresAt: far })];
    const next = [card(11, { id: 51, url: "https://s3/b?sig=new", expiresAt: far })];
    expect(mergeCovers(previous, next, now)[0]!.cover).toEqual({ id: itineraryId(51), order: 0, url: "https://s3/b?sig=new", expiresAt: far });
  });
  it("adopta la url nueva cuando la imagen anterior falló", () => {
    const previous = [card(11, { id: 50, url: "https://s3/a?sig=old", expiresAt: far })];
    const next = [card(11, { id: 50, url: "https://s3/a?sig=new", expiresAt: far })];
    expect(mergeCovers(previous, next, now, new Set([itineraryId(50)]))[0]!.cover?.url).toBe("https://s3/a?sig=new");
  });
  it("limpia la portada cuando el recuerdo se quedó sin fotos", () => {
    const previous = [card(11, { id: 50, url: "https://s3/a?sig=old", expiresAt: far })];
    expect(mergeCovers(previous, [card(11)], now)[0]!.cover).toBeNull();
  });
  it("deja la portada nueva de un recuerdo que antes no estaba en la lista", () => {
    const next = [card(12, { id: 50, url: "https://s3/a?sig=new", expiresAt: far })];
    expect(mergeCovers([], next, now)).toBe(next);
  });
  it("devuelve la misma lista cuando no hay nada que conservar", () => {
    const next = [card(11, { id: 50, url: "https://s3/a?sig=new", expiresAt: far })];
    expect(mergeCovers([card(11, { id: 50, url: "https://s3/a?sig=new", expiresAt: far })], next, now)).toBe(next);
  });
  it("no mezcla portadas entre recuerdos distintos", () => {
    const previous = [card(11, { id: 50, url: "https://s3/a?sig=old", expiresAt: far })];
    const next = [card(12, { id: 50, url: "https://s3/a?sig=new", expiresAt: far })];
    expect(mergeCovers(previous, next, now)[0]!.cover?.url).toBe("https://s3/a?sig=new");
  });
});

describe("contadores de la tarjeta", () => {
  it("usa el plural correcto y las etiquetas que ya usa la app", () => {
    expect([likeLabel(0), likeLabel(1), likeLabel(2)]).toEqual(["0 me gusta", "1 me gusta", "2 me gusta"]);
    expect([commentLabel(0), commentLabel(1), commentLabel(2)]).toEqual(["0 comentarios", "1 comentario", "2 comentarios"]);
    expect([chainLabel(0), chainLabel(1), chainLabel(2)]).toEqual(["0 continuaciones", "1 continuación", "2 continuaciones"]);
  });
});

describe("nombre accesible del enlace de la tarjeta", () => {
  it("nombra el recuerdo en una línea y avisa cuando no tiene texto", () => {
    expect(cardLinkLabel("Primera línea\n  Segunda  línea ")).toBe("Ver recuerdo: Primera línea Segunda línea");
    expect(cardLinkLabel(null)).toBe("Ver recuerdo sin texto");
    expect(cardLinkLabel("   ")).toBe("Ver recuerdo sin texto");
    expect(cardLinkLabel("abcdef", 3)).toBe("Ver recuerdo: abc…");
  });
});
