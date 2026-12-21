// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PostDetailScreen } from "./PostDetailScreen.js";
import { MemoriesLayout } from "./TripMemoriesScreen.js";
import { itineraryId } from "./itinerary-test-fixture.js";
import type { PostDetail, PostResponse } from "./trip-post-api.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => { await act(async () => roots.splice(0).forEach((root) => root.unmount())); document.body.replaceChildren(); });
const tripId = itineraryId(1);
const postId = itineraryId(5);
const base = `/trips/${tripId}/memories`;
const zone = "America/Argentina/Buenos_Aires";
const ok = <T,>(value: T) => ({ ok: true as const, value });
const post = (extra: Partial<PostResponse> = {}): PostResponse => ({ id: postId, tripId, authorId: itineraryId(20), description: "Recuerdo 5",
  mapsUrl: null, activityId: null, parentPostId: null, transportId: null, createdAt: "2026-01-02T15:30:00.000Z", ...extra });
const detail = (): PostDetail => ({ post: post(), parent: null, children: [], rootActivityId: null });
const interaction = () => ({
  remove: vi.fn(),
  comments: { list: vi.fn().mockResolvedValue(ok([])), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
  likes: { summary: vi.fn().mockResolvedValue(ok({ post: { count: 0, likedByMe: false }, comments: {} })), setPostLike: vi.fn(), setCommentLike: vi.fn() },
  members: { list: vi.fn().mockResolvedValue(ok({ currentUserId: itineraryId(20), members: [] })) } });

async function render(get: ReturnType<typeof vi.fn>, photos?: { listForPost: ReturnType<typeof vi.fn> }) {
  const api = interaction();
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); roots.push(root);
  const tree = <Routes>
    <Route path="/trips/:tripId/memories" element={<MemoriesLayout />}>
      <Route path=":postId" element={<PostDetailScreen posts={{ get, remove: api.remove as never }} members={api.members as never} comments={api.comments as never}
        likes={api.likes as never} timeZone={zone} {...(photos ? { photos: photos as never } : {})} />} />
    </Route>
  </Routes>;
  await act(async () => root.render(<MemoryRouter initialEntries={[`${base}/${postId}`]}>{tree}</MemoryRouter>));
  return { container, api };
}
const images = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLImageElement>(".memory-photos__item img"));
const byText = (container: HTMLElement, selector: string, text: string) => Array.from(container.querySelectorAll(selector)).find((item) => item.textContent === text);
const click = async (element: Element | null | undefined) => { expect(element).toBeTruthy(); await act(async () => element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))); };
const type = async (container: HTMLElement, name: string, value: string) => {
  const element = container.querySelector(`[name="${name}"]`) as HTMLTextAreaElement; expect(element).toBeTruthy();
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(element, value); element.dispatchEvent(new Event("input", { bubbles: true })); });
};
const tab = (container: HTMLElement, name: string) => Array.from(container.querySelectorAll('[role="tab"]')).find((item) => item.textContent === name) as HTMLElement;
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; };

describe("PostDetailScreen photos", () => {
  it("muestra el carrusel con todas las fotos y pide la lista una sola vez", async () => {
    const listForPost = vi.fn().mockResolvedValue(ok([{ id: itineraryId(30), order: 0, url: "https://example.test/a.jpg" },
      { id: itineraryId(31), order: 1, url: "https://example.test/b.jpg" }]));
    const { container } = await render(vi.fn().mockResolvedValue(ok(detail())), { listForPost });
    expect(listForPost).toHaveBeenCalledTimes(1);
    expect(listForPost).toHaveBeenCalledWith(tripId, postId);
    expect(images(container).map((item) => item.getAttribute("alt"))).toEqual(["Foto 1 de 2", "Foto 2 de 2"]);
    expect(container.querySelector(".memory-photos__track")?.getAttribute("aria-label")).toBe("Fotos del recuerdo");
  });
  it("sin la prop de fotos no renderiza la sección", async () => {
    const { container } = await render(vi.fn().mockResolvedValue(ok(detail())));
    expect(container.querySelector(".memory-photos")).toBeNull();
    expect(container.textContent).toContain("Recuerdo 5");
    expect(container.textContent).not.toContain("Cargando fotos…");
  });
  it("no pide las fotos mientras el detalle no está listo", async () => {
    const pending = deferred<unknown>();
    const listForPost = vi.fn().mockResolvedValue(ok([]));
    const { container } = await render(vi.fn().mockReturnValue(pending.promise), { listForPost });
    expect(listForPost).not.toHaveBeenCalled();
    await act(async () => pending.resolve(ok(detail())));
    expect(listForPost).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".memory-photos")).toBeNull();
  });
  it("un fallo de las fotos no rompe el detalle ni pisa el borrador de comentario", async () => {
    const pending = deferred<unknown>();
    const listForPost = vi.fn().mockReturnValue(pending.promise);
    const { container } = await render(vi.fn().mockResolvedValue(ok(detail())), { listForPost });
    await click(tab(container, "Comentarios"));
    await type(container, "comment-new", "borrador");
    await act(async () => pending.resolve({ ok: false, error: { kind: "network" } }));
    expect(container.textContent).toContain("No pudimos cargar las fotos.");
    expect(byText(container, "button", "Reintentar")).toBeTruthy();
    expect(container.textContent).toContain("Recuerdo 5");
    expect((container.querySelector('[name="comment-new"]') as HTMLTextAreaElement).value).toBe("borrador");
  });
});
