// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoriesLayout, TripMemoriesScreen } from "./TripMemoriesScreen.js";
import { itineraryId } from "./itinerary-test-fixture.js";
import { coverStaleMarginMs } from "./memory-cards.js";
import type { PostCard } from "./trip-post-api.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => { await act(async () => roots.splice(0).forEach((root) => root.unmount())); document.body.replaceChildren(); });
const tripId = itineraryId(1);
const author = itineraryId(20);
const far = () => new Date(Date.now() + coverStaleMarginMs + 600_000).toISOString();
const card = (n: number, extra: Partial<PostCard> = {}): PostCard => ({
  id: itineraryId(n), tripId, authorId: author, description: `Recuerdo ${n}`, mapsUrl: null,
  activityId: null, parentPostId: null, transportId: null, createdAt: "2026-01-01T10:00:00.000Z",
  likeCount: 0, commentCount: 0, descendantCount: 0, photoCount: 0, rootActivity: null, cover: null, ...extra,
});
const cover = (n: number) => ({ id: itineraryId(n), order: 0, url: `https://fotos.example/${itineraryId(n)}.jpg?sig=1`, expiresAt: far() });

let where = "";
function Spy() { where = useLocation().pathname; return null; }
async function render(posts: PostCard[], members?: ReturnType<typeof vi.fn>) {
  const list = vi.fn().mockResolvedValue({ ok: true, value: posts });
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<MemoryRouter initialEntries={[`/trips/${tripId}/memories`]}><Spy /><Routes>
    <Route path="/trips/:tripId/memories" element={<MemoriesLayout />}>
      <Route index element={<TripMemoriesScreen posts={{ list }} {...(members ? { members: { list: members } } : {})} timeZone="UTC" />} />
      <Route path=":postId" element={<p data-detail>DETALLE</p>} />
    </Route>
  </Routes></MemoryRouter>));
  return container;
}
const cardOf = (container: HTMLElement, n: number) => container.querySelector<HTMLElement>(`li[data-memory="${itineraryId(n)}"]`)!;
const click = async (element: Element | null | undefined) => { expect(element).toBeTruthy(); await act(async () => element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))); };

describe("tarjetas del diario (T155)", () => {
  it("cada recuerdo es una tarjeta", async () => {
    const container = await render([card(11)]);
    expect(cardOf(container, 11).classList.contains("memory-card")).toBe(true);
    expect(container.querySelectorAll("li.memory-card").length).toBe(1);
  });
  it("el título de la actividad raíz va arriba, antes de la portada, en el chip de actividad", async () => {
    const container = await render([card(11, { rootActivity: { id: itineraryId(40), title: "Visita al museo" }, cover: cover(50), photoCount: 1 })]);
    const item = cardOf(container, 11);
    const chip = item.querySelector(".memory-card__activity");
    expect(chip?.textContent).toBe("Visita al museo");
    const image = item.querySelector("img")!;
    expect(chip!.compareDocumentPosition(image) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("sin actividad raíz no muestra nada en ese lugar", async () => {
    const container = await render([card(11, { cover: cover(50), photoCount: 1 })]);
    expect(cardOf(container, 11).querySelector(".memory-card__activity")).toBeNull();
  });
  it("muestra solo la primera foto aunque el recuerdo tenga más", async () => {
    const container = await render([card(11, { cover: cover(50), photoCount: 4 })]);
    const images = cardOf(container, 11).querySelectorAll("img");
    expect(images.length).toBe(1);
    expect(images[0]!.getAttribute("src")).toBe(`https://fotos.example/${itineraryId(50)}.jpg?sig=1`);
    expect(images[0]!.getAttribute("alt")).toBe("");
  });
  it("la descripción completa queda en el DOM dentro del elemento recortado, con el degradado decorativo", async () => {
    const description = "Primera línea del recuerdo.\nSegunda línea.\nTercera línea que no se ve.";
    const container = await render([card(11, { description })]);
    const item = cardOf(container, 11);
    expect(item.querySelector(".memory-card__text")?.textContent).toBe(description);
    const fade = item.querySelector(".memory-card__fade");
    expect(fade?.getAttribute("aria-hidden")).toBe("true");
    expect(fade?.textContent).toBe("");
    expect(fade?.querySelector("a, button")).toBeNull();
  });
  it("la fila de contadores nombra me gusta, comentarios y cadenas con el plural correcto", async () => {
    const container = await render([card(11, { likeCount: 1, commentCount: 1, descendantCount: 1 }), card(12, { createdAt: "2026-01-02T10:00:00.000Z", likeCount: 0, commentCount: 2, descendantCount: 3 })]);
    const counters = (n: number) => Array.from(cardOf(container, n).querySelectorAll(".memory-card__counter")).map((item) => item.textContent);
    expect(counters(11)).toEqual(["1 me gusta", "1 comentario", "1 cadena"]);
    expect(counters(12)).toEqual(["0 me gusta", "2 comentarios", "3 cadenas"]);
  });
  it("la fecha de publicación acompaña a los contadores", async () => {
    const container = await render([card(11)]);
    const meta = cardOf(container, 11).querySelector(".memory-card__meta");
    expect(meta?.textContent).toContain("Publicado");
    expect(meta?.querySelector(".memory-card__counters")).toBeTruthy();
  });
  it("el enlace es hermano del contenido, no descendiente del parrafo recortado, y lleva su propio nombre accesible", async () => {
    const container = await render([card(11, { description: "Primera linea\nSegunda linea", cover: cover(50), photoCount: 1 })]);
    const item = cardOf(container, 11);
    const link = item.querySelector<HTMLAnchorElement>("a.memory-card__link")!;
    // El overlay estirado se resuelve contra la tarjeta: cualquier ancestro intermedio recortaria el area tocable al extracto.
    expect(link.parentElement).toBe(item);
    expect(link.closest(".memory-card__excerpt")).toBeNull();
    expect(link.closest(".memory-card__text")).toBeNull();
    expect(item.querySelector(".memory-card__text a")).toBeNull();
    expect(link.querySelector(".memory-card__text, .memory-card__excerpt, img")).toBeNull();
    expect(link.textContent).toContain("Ver recuerdo");
    expect(item.querySelector(".memory-card__text")?.textContent).toBe("Primera linea\nSegunda linea");
  });
  it("el enlace de la tarjeta lleva al detalle", async () => {
    const container = await render([card(11, { cover: cover(50), photoCount: 1 })]);
    const link = cardOf(container, 11).querySelector<HTMLAnchorElement>("a.memory-card__link")!;
    expect(link.getAttribute("href")).toBe(`/trips/${tripId}/memories/${itineraryId(11)}`);
    await click(link);
    expect(where).toBe(`/trips/${tripId}/memories/${itineraryId(11)}`);
    expect(document.querySelector("[data-detail]")).not.toBeNull();
  });
  it("un recuerdo sin portada no tiene área de foto", async () => {
    const container = await render([card(11)]);
    const item = cardOf(container, 11);
    expect(item.querySelector("img")).toBeNull();
    expect(item.querySelector(".memory-card__cover")).toBeNull();
    expect(item.querySelector(".memory-card__failed")).toBeNull();
  });
  it("«Editar» queda fuera del enlace de la tarjeta", async () => {
    const container = await render([card(11)]);
    const item = cardOf(container, 11);
    const edit = item.querySelector(`a[href="/trips/${tripId}/memories/${itineraryId(11)}/edit"]`);
    expect(edit?.textContent).toBe("Editar");
    expect(item.querySelector("a.memory-card__link a, a.memory-card__link button")).toBeNull();
    expect(edit!.closest("a.memory-card__link")).toBeNull();
  });
  it("«Editar gasto» de un recuerdo ajeno también queda fuera del enlace", async () => {
    const members = vi.fn().mockResolvedValue({ ok: true, value: { currentUserId: itineraryId(21), members: [{ userId: itineraryId(21), name: "Ana", role: "admin" }] } });
    const container = await render([card(11)], members);
    const edit = cardOf(container, 11).querySelector(`a[href="/trips/${tripId}/memories/${itineraryId(11)}/edit"]`);
    expect(edit?.textContent).toBe("Editar gasto");
    expect(edit!.closest("a.memory-card__link")).toBeNull();
  });
  it("una portada que no carga usa el tratamiento de miniatura no disponible, sin romper la tarjeta", async () => {
    const container = await render([card(11, { cover: cover(50), photoCount: 1 })]);
    await act(async () => { cardOf(container, 11).querySelector("img")!.dispatchEvent(new Event("error")); });
    expect(cardOf(container, 11).querySelector("img")).toBeNull();
    expect(cardOf(container, 11).querySelector(".memory-card__failed")?.textContent).toBe("Miniatura no disponible");
    expect(cardOf(container, 11).querySelector(".memory-card__text")?.textContent).toBe("Recuerdo 11");
  });
  it("una continuacion muestra la minitarjeta del padre inmediato con autor, texto y miniatura, sin enlace propio", async () => {
    const members = vi.fn().mockResolvedValue({ ok: true, value: { currentUserId: itineraryId(21),
      members: [{ userId: author, name: "Ana", role: "participant" }, { userId: itineraryId(21), name: "Beto", role: "admin" }] } });
    const container = await render([card(11, { description: "Padre", cover: cover(50), photoCount: 1 }),
      card(12, { description: "Hijo", parentPostId: itineraryId(11), createdAt: "2026-01-02T10:00:00.000Z",
        rootActivity: { id: itineraryId(40), title: "Visita al museo" } })], members);
    const child = cardOf(container, 12);
    const mini = child.querySelector(".memory-parent-card")!;
    expect(mini).toBeTruthy();
    expect(mini.querySelector(".memory-parent-card__author")?.textContent).toBe("Ana");
    expect(mini.querySelector(".memory-parent-card__text")?.textContent).toBe("Padre");
    expect(mini.querySelector("img")?.getAttribute("src")).toBe(`https://fotos.example/${itineraryId(50)}.jpg?sig=1`);
    expect(mini.querySelector("img")?.getAttribute("alt")).toBe("");
    // En el listado la minitarjeta no es tocable por separado: toda la tarjeta lleva al detalle del recuerdo propio.
    expect(mini.querySelector("a, button")).toBeNull();
    expect(mini.closest("a")).toBeNull();
    // Convive con el chip de la actividad raiz, que dice otra cosa.
    expect(child.querySelector(".memory-card__activity")?.textContent).toBe("Visita al museo");
    // Un recuerdo independiente no tiene minitarjeta.
    expect(cardOf(container, 11).querySelector(".memory-parent-card")).toBeNull();
  });
  it("sin el padre en la lista no inventa la minitarjeta, y sin su foto la muestra sin imagen", async () => {
    const container = await render([card(12, { parentPostId: itineraryId(99) }),
      card(13, { description: "Padre sin foto", createdAt: "2026-01-03T10:00:00.000Z" }),
      card(14, { parentPostId: itineraryId(13), createdAt: "2026-01-04T10:00:00.000Z" })]);
    expect(cardOf(container, 12).querySelector(".memory-parent-card")).toBeNull();
    const mini = cardOf(container, 14).querySelector(".memory-parent-card")!;
    expect(mini.querySelector("img")).toBeNull();
    expect(mini.querySelector(".memory-parent-card__text")?.textContent).toBe("Padre sin foto");
    expect(mini.querySelector(".memory-parent-card__author")?.textContent).toBe("Integrante");
  });
  it("el orden del diario no cambia: publicación descendente", async () => {
    const container = await render([card(11, { createdAt: "2026-01-01T10:00:00.000Z" }), card(12, { createdAt: "2026-01-03T10:00:00.000Z" }), card(13, { createdAt: "2026-01-02T10:00:00.000Z" })]);
    expect(Array.from(container.querySelectorAll("li.memory-card")).map((item) => item.getAttribute("data-memory")))
      .toEqual([itineraryId(12), itineraryId(13), itineraryId(11)]);
  });
});
