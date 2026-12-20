// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { MemoryPhotoCarousel } from "./MemoryPhotoCarousel.js";
import { itineraryId } from "./itinerary-test-fixture.js";
import type { PublishedPhoto } from "./trip-photo-api.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => { await act(async () => roots.splice(0).forEach((root) => root.unmount())); document.body.replaceChildren(); });
const tripId = itineraryId(1);
const postId = itineraryId(5);
const ok = <T,>(value: T) => ({ ok: true as const, value });
const photo = (n: number, order: number, url = `https://example.test/${n}.jpg`): PublishedPhoto => ({ id: itineraryId(n), order, url });

async function render(list: ReturnType<typeof vi.fn>, now?: () => number) {
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<MemoryRouter><MemoryPhotoCarousel tripId={tripId} postId={postId} list={list as never} {...(now ? { now } : {})} /></MemoryRouter>));
  return container;
}
const click = async (element: Element | null | undefined) => { expect(element).toBeTruthy(); await act(async () => element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))); };
const byText = (container: HTMLElement, selector: string, text: string) => Array.from(container.querySelectorAll(selector)).find((item) => item.textContent === text);
const track = (container: HTMLElement) => container.querySelector<HTMLElement>(".memory-photos__track");
const press = async (element: HTMLElement, key: string) => { await act(async () => element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))); };
/** jsdom no calcula layout ni implementa scrollTo: se fijan las posiciones y se observa la llamada. */
const layout = (container: HTMLElement) => {
  const node = track(container)!;
  const calls: { left?: number }[] = [];
  Object.defineProperty(node, "scrollTo", { configurable: true, writable: true, value: (options: { left?: number }) => calls.push(options) });
  node.querySelectorAll<HTMLElement>(".memory-photos__item").forEach((item, index) => Object.defineProperty(item, "offsetLeft", { configurable: true, value: index * 300 }));
  return { node, calls };
};

describe("MemoryPhotoCarousel", () => {
  it("muestra todas las fotos del recuerdo ordenadas por order, con nombre accesible Foto N de M", async () => {
    const list = vi.fn().mockResolvedValue(ok([photo(31, 2, "https://example.test/b.jpg"), photo(30, 0, "https://example.test/a.jpg"), photo(32, 1, "https://example.test/c.jpg")]));
    const container = await render(list);
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith(tripId, postId);
    const images = Array.from(container.querySelectorAll<HTMLImageElement>(".memory-photos__item img"));
    expect(images.map((item) => item.getAttribute("src"))).toEqual(["https://example.test/a.jpg", "https://example.test/c.jpg", "https://example.test/b.jpg"]);
    expect(images.map((item) => item.getAttribute("alt"))).toEqual(["Foto 1 de 3", "Foto 2 de 3", "Foto 3 de 3"]);
  });
  it("el carrusel tiene nombre accesible y es alcanzable por teclado", async () => {
    const container = await render(vi.fn().mockResolvedValue(ok([photo(30, 0)])));
    const node = track(container);
    expect(node?.getAttribute("aria-label")).toBe("Fotos del recuerdo");
    expect(node?.tabIndex).toBe(0);
  });
  it("las flechas y Home/End mueven de foto", async () => {
    const container = await render(vi.fn().mockResolvedValue(ok([photo(30, 0), photo(31, 1), photo(32, 2)])));
    const { node, calls } = layout(container);
    await press(node, "ArrowRight");
    await press(node, "ArrowRight");
    await press(node, "ArrowLeft");
    await press(node, "End");
    await press(node, "Home");
    expect(calls.map((item) => item.left)).toEqual([300, 600, 300, 600, 0]);
    await press(node, "ArrowLeft");
    expect(calls).toHaveLength(5);
  });
  it("un recuerdo sin fotos no renderiza la sección", async () => {
    const container = await render(vi.fn().mockResolvedValue(ok([])));
    expect(container.querySelector("section")).toBeNull();
    expect(container.textContent).toBe("");
  });
  it("un fallo de carga muestra el aviso y Reintentar vuelve a pedir", async () => {
    const list = vi.fn().mockResolvedValueOnce({ ok: false, error: { kind: "network" } }).mockResolvedValueOnce(ok([photo(30, 0)]));
    const container = await render(list);
    expect(container.textContent).toContain("No pudimos cargar las fotos.");
    await click(byText(container, "button", "Reintentar"));
    expect(list).toHaveBeenCalledTimes(2);
    expect(container.querySelectorAll(".memory-photos__item img")).toHaveLength(1);
  });
  it("una url vencida se vuelve a pedir y la foto se muestra con la nueva", async () => {
    const list = vi.fn().mockResolvedValueOnce(ok([photo(30, 0, "https://example.test/old.jpg")])).mockResolvedValueOnce(ok([photo(30, 0, "https://example.test/new.jpg")]));
    const container = await render(list, () => 1_000_000);
    const image = container.querySelector<HTMLImageElement>(".memory-photos__item img")!;
    await act(async () => image.dispatchEvent(new Event("error", { bubbles: false })));
    expect(list).toHaveBeenCalledTimes(2);
    expect(container.querySelector<HTMLImageElement>(".memory-photos__item img")?.getAttribute("src")).toBe("https://example.test/new.jpg");
  });
  it("mientras la petición está en vuelo no renderiza la sección Fotos", async () => {
    let settle: (value: unknown) => void = () => {};
    const list = vi.fn().mockReturnValue(new Promise((resolve) => { settle = resolve; }));
    const container = await render(list);
    expect(byText(container, "h3", "Fotos")).toBeUndefined();
    expect(container.querySelector("section")).toBeNull();
    await act(async () => { settle(ok([photo(30, 0)])); });
    expect(byText(container, "h3", "Fotos")).toBeTruthy();
  });
  it("un recuerdo ajeno o inexistente explica la falta de acceso y no ofrece reintento", async () => {
    for (const kind of ["not-found", "forbidden"] as const) {
      const container = await render(vi.fn().mockResolvedValue({ ok: false, error: { kind } }));
      expect(container.textContent).toContain("Las fotos de este recuerdo no están disponibles para tu cuenta.");
      expect(byText(container, "button", "Reintentar")).toBeUndefined();
    }
  });
  it("con la sesión vencida avisa y ofrece iniciar sesión, sin reintento", async () => {
    const container = await render(vi.fn().mockResolvedValue({ ok: false, error: { kind: "unauthorized" } }));
    expect(container.textContent).toContain("Tu sesión venció. Volvé a iniciar sesión.");
    expect(byText(container, "button", "Reintentar")).toBeUndefined();
    const link = byText(container, "a", "Iniciar sesión");
    expect(link?.getAttribute("href")).toBe("/login");
  });
  it("un desplazamiento manual deja las flechas donde quedó la vista", async () => {
    const container = await render(vi.fn().mockResolvedValue(ok([photo(30, 0), photo(31, 1), photo(32, 2)])));
    const { node, calls } = layout(container);
    await act(async () => { node.scrollLeft = 600; node.dispatchEvent(new Event("scroll", { bubbles: false })); });
    await press(node, "ArrowLeft");
    expect(calls.map((item) => item.left)).toEqual([300]);
  });
  it("una foto que sigue fallando tras renovar muestra el reintento de la imagen", async () => {
    const list = vi.fn().mockResolvedValue(ok([photo(30, 0, "https://example.test/same.jpg")]));
    const container = await render(list, () => 1_000_000);
    const image = container.querySelector<HTMLImageElement>(".memory-photos__item img")!;
    await act(async () => image.dispatchEvent(new Event("error", { bubbles: false })));
    expect(list).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("No se pudo cargar la imagen");
    await click(byText(container, "button", "Reintentar"));
    expect(list).toHaveBeenCalledTimes(3);
  });
});
