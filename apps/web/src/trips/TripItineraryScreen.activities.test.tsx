// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { itineraryFixture, itineraryId, linkPost } from "./itinerary-test-fixture.js";
import type { TripItineraryResponse } from "./trip-itinerary-api.js";
import type { ActivityInput } from "./trip-activity-api.js";
import { TripItineraryScreen } from "./TripItineraryScreen.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => { await act(async () => roots.splice(0).forEach((root) => root.unmount())); document.body.replaceChildren(); });
async function render(value = itineraryFixture() as TripItineraryResponse, timeZone = "America/Argentina/Buenos_Aires") {
  const getItinerary = vi.fn().mockImplementation(async () => ({ ok: true, value: structuredClone(value) }));
  const create = vi.fn().mockImplementation(async (_tripId, input: ActivityInput) => {
    const saved = { ...(itineraryFixture() as TripItineraryResponse).activities[0], ...input, id: itineraryId(30), postIds: [] };
    value.activities.push(saved); return { ok: true, value: { activity: saved, participation: null } };
  });
  const get = vi.fn().mockImplementation(async (_tripId, id) => ({ ok: true, value: value.activities.find((a) => a.id === id) }));
  const update = vi.fn().mockImplementation(async (_tripId, id, input) => {
    const activity = value.activities.find((a) => a.id === id)!; Object.assign(activity, input); return { ok: true, value: { ...activity } };
  });
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<MemoryRouter initialEntries={[`/trips/${value.tripId}/itinerary`]}>
    <Routes><Route path="/trips/:tripId/itinerary" element={<TripItineraryScreen itinerary={{ get: getItinerary }} activities={{ create, get, update, remove: async () => ({ ok: false, error: { kind: "server" } }) }} timeZone={timeZone} />} /></Routes>
  </MemoryRouter>));
  return { container, create, get, update, getItinerary, value };
}
const button = (container: HTMLElement, label: string) => {
  const result = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent === label || item.getAttribute("aria-label") === label);
  expect(result, `Button ${label}`).toBeDefined(); return result!;
};
const click = async (container: HTMLElement, label: string) => act(async () => button(container, label).click());
/** One day is shown at a time: pick it in the strip. */
const showDay = async (container: HTMLElement, date: string) => act(async () => container.querySelector<HTMLElement>(`[data-day="${date}"]`)!.click());
const field = async (container: HTMLElement, name: string, value: string) => {
  const element = container.querySelector<HTMLInputElement>(`[name="${name}"]`); expect(element).not.toBeNull();
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value); element!.dispatchEvent(new Event("input", { bubbles: true })); });
};
const save = async (container: HTMLElement) => act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

describe("itinerary activity flows", () => {
  it("creates from an enabled band and displays the saved activity chronologically", async () => {
    const { container, create, getItinerary } = await render();
    expect(container.querySelectorAll('[data-itinerary-kind="transit_out"] button:not(.transport-title),[data-itinerary-kind="transit_return"] button:not(.transport-title)')).toHaveLength(0);
    await click(container, "Crear actividad");
    await field(container, "title", "Nueva actividad"); await field(container, "time", "10:30"); await save(container);
    expect(create).toHaveBeenCalledOnce(); expect(getItinerary).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(Array.from(container.querySelectorAll('[data-itinerary-kind="activity"] [data-itinerary-item]')).map((item) => item.getAttribute("data-itinerary-item")))
      .toEqual([8, 10, 30, 9].map(itineraryId));
    expect(container.textContent).toContain("Actividad guardada");
  });
  it("creates from an empty band", async () => {
    const fixture = itineraryFixture() as TripItineraryResponse; fixture.activities = []; fixture.posts = []; fixture.days.forEach((d) => { d.items = d.items.filter((i) => i.kind === "transport"); });
    const { container, create } = await render(fixture);
    await click(container, "Crear actividad"); await field(container, "title", "Primera actividad"); await field(container, "time", "09:00"); await save(container);
    expect(create).toHaveBeenCalledOnce(); expect(container.textContent).toContain("Primera actividad");
  });
  it("creates at the second occurrence of a repeated local hour within the enabled band", async () => {
    const fixture = itineraryFixture() as TripItineraryResponse;
    fixture.days = [{ ...fixture.days[1], date: "2026-11-01T00:00:00.000Z",
      startsAt: "2026-11-01T06:00:00.000Z", endsAt: "2026-11-01T07:00:00.000Z", items: [] }];
    fixture.activities = []; fixture.posts = []; fixture.transports = [];
    const { container, create } = await render(fixture, "America/New_York");
    await click(container, "Crear actividad"); await field(container, "title", "Paseo al amanecer");
    await field(container, "time", "01:30"); await save(container);
    expect(create).toHaveBeenCalledWith(fixture.tripId, expect.objectContaining({ dayId: fixture.days[0].id, scheduledAt: "2026-11-01T06:30:00.000Z" }));
    expect(container.querySelector('[data-itinerary-date="2026-11-01"]')?.textContent).toContain("Paseo al amanecer");
  });
  it("uses the canonical UTC day when one local creation band merges two dates", async () => {
    const fixture = itineraryFixture() as TripItineraryResponse;
    const first = { ...fixture.days[1], startsAt: "2026-09-25T20:00:00.000Z", endsAt: "2026-09-26T00:00:00.000Z", items: [] };
    const next = { ...first, id: itineraryId(40), date: "2026-09-26T00:00:00.000Z", startsAt: first.endsAt, endsAt: "2026-09-26T02:00:00.000Z", order: 2 };
    fixture.days = [first, next]; fixture.activities = []; fixture.posts = []; fixture.transports = [];
    const { container, create } = await render(fixture);
    expect(Array.from(container.querySelectorAll("button")).filter((b) => b.textContent === "Crear actividad")).toHaveLength(1);
    await click(container, "Crear actividad"); await field(container, "title", "Después de cenar"); await field(container, "time", "22:00"); await save(container);
    expect(create).toHaveBeenCalledWith(fixture.tripId, expect.objectContaining({ dayId: next.id, scheduledAt: "2026-09-26T01:00:00.000Z" }));
    expect(container.querySelector('[data-itinerary-date="2026-09-25"]')?.textContent).toContain("Después de cenar");
  });
  it("creates at final midnight from the preceding activity band and displays it on the departure date", async () => {
    const fixture = itineraryFixture() as TripItineraryResponse;
    const first = { ...fixture.days[1], endsAt: "2026-09-26T00:00:00.000Z", items: [] };
    const last = { ...first, id: itineraryId(40), date: first.endsAt, startsAt: first.endsAt, endsAt: "2026-09-26T03:00:00.000Z", order: 3 };
    const returning = { ...fixture.days[2], date: first.endsAt, startsAt: last.endsAt, endsAt: "2026-09-26T06:00:00.000Z", items: [], order: 4 };
    fixture.days = [first, last, returning]; fixture.activities = []; fixture.posts = []; fixture.transports = [];
    const { container, create } = await render(fixture);
    await showDay(container, "2026-09-26");
    expect(container.querySelector('[data-itinerary-date="2026-09-26"]')?.textContent).not.toContain("Crear actividad");
    await showDay(container, "2026-09-25");
    await click(container, "Crear actividad"); await field(container, "title", "Despedida");
    await field(container, "date", "2026-09-26"); await field(container, "time", "00:00"); await save(container);
    expect(create).toHaveBeenCalledWith(fixture.tripId, expect.objectContaining({ dayId: last.id, scheduledAt: last.endsAt }));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    await showDay(container, "2026-09-26");
    expect(container.querySelector('[data-itinerary-date="2026-09-26"]')?.textContent).toContain("Despedida");
  });
  it.each([
    ["UTC", "2026-09-25T10:00:00.123Z", "2026-09-25T10:00:59.789Z"],
    ["UTC", "2026-09-25T10:00:00.123Z", "2026-09-25T10:00:00.124Z"],
    ["America/New_York", "2026-11-01T06:00:00.123Z", "2026-11-01T06:00:00.789Z"],
  ])("creates by selecting the exact start of a band without a complete minute in %s: %s–%s", async (timeZone, startsAt, endsAt) => {
    const fixture = itineraryFixture() as TripItineraryResponse;
    fixture.days = [{ ...fixture.days[1], date: `${startsAt.slice(0, 10)}T00:00:00.000Z`, startsAt, endsAt, items: [] }];
    fixture.activities = []; fixture.posts = []; fixture.transports = [];
    const { container, create } = await render(fixture, timeZone);
    await click(container, "Crear actividad"); await field(container, "title", "Apenas llegamos");
    await click(container, "Usar la primera hora disponible"); await save(container);
    expect(create).toHaveBeenCalledWith(fixture.tripId, expect.objectContaining({ dayId: fixture.days[0].id, scheduledAt: startsAt }));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("Apenas llegamos");
  });
  it("closing with the × asks first when there are unsaved changes, and keeps them if the person stays", async () => {
    const { container, create } = await render();
    await click(container, "Crear actividad"); await field(container, "title", "A medio escribir"); await click(container, "Cerrar");
    expect(document.body.textContent).toContain("Si salís ahora, vas a perder los cambios de esta actividad.");
    expect(container.querySelector('[name="title"]')).toHaveProperty("value", "A medio escribir");
    const discard = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent === "Descartar")!;
    await act(async () => discard.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull(); expect(create).not.toHaveBeenCalled();
  });
  it("cancels without writing and restores focus to the trigger", async () => {
    const { container, create } = await render(); const trigger = button(container, "Crear actividad"); trigger.focus();
    await click(container, "Crear actividad"); await click(container, "Cerrar");
    expect(container.querySelector('[role="dialog"]')).toBeNull(); expect(create).not.toHaveBeenCalled(); expect(document.activeElement).toBe(trigger);
  });
  it("opens detail, edits, and reorders without duplicating associated posts", async () => {
    const fixture = itineraryFixture() as TripItineraryResponse; fixture.activities[0].mapsUrl = "https://maps.app.goo.gl/example";
    linkPost(fixture.posts[0], { activityId: fixture.activities[0].id }); fixture.activities[0].postIds = [fixture.posts[0].id];
    const { container, get, update } = await render(fixture);
    await click(container, "Paseo por el centro");
    expect(get).toHaveBeenCalledWith(fixture.tripId, itineraryId(8));
    expect(container.querySelector('[role="dialog"]')?.textContent).not.toContain("Confirmada");
    expect(container.querySelector('[role="dialog"] a[href="https://maps.app.goo.gl/example"]')).not.toBeNull();
    await click(container, "Editar actividad"); await field(container, "title", "Paseo nocturno"); await field(container, "time", "14:00"); await save(container);
    expect(update).toHaveBeenCalledWith(fixture.tripId, itineraryId(8), { title: "Paseo nocturno", scheduledAt: "2026-09-25T17:00:00.000Z" });
    expect(container.querySelectorAll(`[data-itinerary-post="${itineraryId(10)}"]`)).toHaveLength(1);
    expect(Array.from(container.querySelectorAll('[data-itinerary-kind="activity"] [data-itinerary-item]')).map((i) => i.getAttribute("data-itinerary-item"))).toEqual([itineraryId(9), itineraryId(8)]);
  });
  const withDescendant = () => {
    const fixture = itineraryFixture() as TripItineraryResponse;
    const next = { ...fixture.days[1], id: itineraryId(40), date: "2026-09-26T00:00:00.000Z",
      startsAt: "2026-09-26T00:00:00.000Z", endsAt: "2026-09-26T18:00:00.000Z", items: [] };
    fixture.days.push(next);
    linkPost(fixture.posts[0], { activityId: fixture.activities[0].id });
    // A descendant carries no own activityId: only its context points to the root activity.
    const child = linkPost({ ...fixture.posts[0], id: itineraryId(41), description: "Respuesta", expense: null, createdAt: "2026-09-25T15:00:00.000Z" },
      { parentPostId: fixture.posts[0].id, rootActivityId: fixture.activities[0].id });
    fixture.posts.push(child);
    fixture.activities[0].postIds = [fixture.posts[0].id, child.id];
    return { fixture, next, child };
  };
  it("reschedules to another local date of the same destination and moves the activity with its linked posts and descendants", async () => {
    const { fixture, next, child } = withDescendant();
    const { container, update, getItinerary } = await render(fixture);
    await click(container, "Paseo por el centro"); await click(container, "Editar actividad");
    await field(container, "date", "2026-09-26"); await save(container);
    expect(update).toHaveBeenCalledWith(fixture.tripId, itineraryId(8), { dayId: next.id, scheduledAt: "2026-09-26T12:00:00.000Z" });
    expect(getItinerary).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('[data-itinerary-date="2026-09-25"]')?.textContent).not.toContain("Paseo por el centro");
    await showDay(container, "2026-09-26");
    expect(container.querySelector('[data-itinerary-date="2026-09-26"]')?.textContent).toContain("Paseo por el centro");
    const moved = Array.from(container.querySelectorAll('[data-itinerary-date="2026-09-26"] [data-itinerary-post]')).map((n) => n.getAttribute("data-itinerary-post"));
    expect(moved).toEqual([fixture.posts[0].id, child.id]);
    for (const post of fixture.posts.slice(0, 1).concat(child)) expect(container.querySelectorAll(`[data-itinerary-post="${post.id}"]`)).toHaveLength(1);
  });
  it("keeps the descendants under the edited activity before the refresh arrives", async () => {
    const { fixture, child } = withDescendant();
    const { container, update, getItinerary } = await render(fixture);
    await click(container, "Paseo por el centro"); await click(container, "Editar actividad");
    let resolve!: (value: unknown) => void;
    getItinerary.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await field(container, "time", "14:00"); await save(container);
    expect(update).toHaveBeenCalledOnce();
    const nested = () => container.querySelector(`[data-itinerary-item="${itineraryId(8)}"] [data-itinerary-post="${child.id}"]`);
    expect(nested()).not.toBeNull();
    expect(container.querySelectorAll(`[data-itinerary-post="${child.id}"]`)).toHaveLength(1);
    await act(async () => resolve({ ok: true, value: structuredClone(fixture) }));
    expect(nested()).not.toBeNull();
  });
  const row = (container: HTMLElement, n: number) => container.querySelector<HTMLElement>(`[data-itinerary-item="${itineraryId(n)}"]`)!;
  it("shows the derived end and duration in the agenda only when a duration exists", async () => {
    const fixture = itineraryFixture() as TripItineraryResponse; fixture.activities[0].durationMinutes = 90;
    const { container } = await render(fixture);
    expect(row(container, 8).querySelector(".itinerary-item-time")?.textContent).toBe("09:00");
    expect(row(container, 8).textContent).toContain("Hasta 10:30");
    expect(row(container, 8).textContent).toContain("1 h 30 min");
    expect(row(container, 8).textContent).not.toContain(" del ");
    expect(row(container, 9).querySelector(".itinerary-item-time")?.textContent).toBe("11:00");
    expect(row(container, 9).textContent).not.toContain("Hasta"); expect(row(container, 9).textContent).not.toMatch(/\d h/);
  });
  it("shows the end date when the activity finishes on another local day", async () => {
    const fixture = itineraryFixture() as TripItineraryResponse;
    Object.assign(fixture.activities[0], { scheduledAt: "2026-09-25T17:30:00.123Z", durationMinutes: 600 });
    const { container } = await render(fixture);
    expect(row(container, 8).textContent).toMatch(/Hasta 00:30 del 26 sep/);
  });
  it("shows the range and duration in the detail", async () => {
    const fixture = itineraryFixture() as TripItineraryResponse; fixture.activities[0].durationMinutes = 90;
    const { container } = await render(fixture);
    await click(container, "Paseo por el centro");
    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Hasta 10:30"); expect(dialog.textContent).toContain("1 h 30 min");
    await click(container, "Cerrar"); await click(container, "Visita al museo");
    expect(container.querySelector('[role="dialog"]')!.textContent).not.toMatch(/\d h/);
    expect(container.querySelector('[role="dialog"]')!.textContent).not.toContain("Hasta");
  });
  it("does not leave blank lines in the detail time paragraph with or without duration", async () => {
    const fixture = itineraryFixture() as TripItineraryResponse; fixture.activities[0].durationMinutes = 90;
    const { container } = await render(fixture);
    const paragraph = () => container.querySelector('[role="dialog"] .activity-detail time')!.parentElement!;
    const brCount = () => paragraph().querySelectorAll("br").length;
    const consecutiveBr = () => [...paragraph().querySelectorAll("br")].some((br) => br.nextSibling?.nodeName === "BR");
    await click(container, "Paseo por el centro");
    expect(brCount()).toBe(1); expect(consecutiveBr()).toBe(false);
    expect(paragraph().querySelector("time")!.nextSibling?.nodeName).toBe("BR");
    await click(container, "Cerrar"); await click(container, "Visita al museo");
    expect(brCount()).toBe(0);
    expect(paragraph().querySelector("time")!.nextSibling).toBeNull();
  });
  it("updates the agenda and the detail after saving a new duration without resending the instant", async () => {
    const { container, update } = await render();
    await click(container, "Paseo por el centro"); await click(container, "Editar actividad");
    await field(container, "durationHours", "2"); await save(container);
    expect(update).toHaveBeenCalledWith(itineraryFixture().tripId, itineraryId(8), { durationMinutes: 120 });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(row(container, 8).textContent).toContain("Hasta 11:00"); expect(row(container, 8).textContent).toContain("2 h");
    await click(container, "Paseo por el centro");
    expect(container.querySelector('[role="dialog"]')!.textContent).toContain("2 h");
  });
  it("shows saved content even if reloading fails and retries only the GET", async () => {
    const { container, create, getItinerary } = await render();
    getItinerary.mockResolvedValueOnce({ ok: false, error: { kind: "network" } });
    await click(container, "Crear actividad"); await field(container, "title", "Guardada"); await field(container, "time", "10:30"); await save(container);
    expect(container.textContent).toContain("Guardada"); expect(container.textContent).toContain("No pudimos actualizar el itinerario");
    await click(container, "Actualizar itinerario");
    expect(create).toHaveBeenCalledOnce(); expect(getItinerary).toHaveBeenCalledTimes(3);
    expect(container.textContent).not.toContain("No pudimos actualizar el itinerario");
  });
  it.each(["not-found", "forbidden", "unauthorized", "network"])("handles %s while loading detail", async (kind) => {
    const { container, get } = await render(); get.mockResolvedValue({ ok: false, error: { kind } });
    await click(container, "Paseo por el centro");
    expect(container.querySelector('[role="dialog"] [role="alert"]')).not.toBeNull();
    expect(container.querySelector('[role="dialog"]')?.textContent).not.toContain("Editar actividad");
    if (kind === "network") { get.mockResolvedValue({ ok: true, value: itineraryFixture().activities[0] }); await click(container, "Reintentar"); expect(container.textContent).toContain("Editar actividad"); }
    if (kind === "unauthorized") expect(container.querySelector('[role="dialog"] a[href="/login"]')).not.toBeNull();
  });
  it("does not render unsafe stored Maps links as actionable URLs", async () => {
    const fixture = itineraryFixture() as TripItineraryResponse; fixture.activities[0].mapsUrl = "javascript:alert(1)";
    const { container } = await render(fixture); await click(container, "Paseo por el centro");
    expect(container.querySelector('[role="dialog"] a[href^="javascript:"]')).toBeNull();
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Vínculo de Maps no válido");
  });
  it("ignores a detail response arriving after the modal closes", async () => {
    let resolve!: (value: unknown) => void;
    const { container, get } = await render(); get.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    await click(container, "Paseo por el centro"); await click(container, "Cerrar"); await click(container, "Visita al museo");
    await act(async () => resolve({ ok: true, value: itineraryFixture().activities[0] }));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Visita al museo");
    expect(container.querySelector('[role="dialog"]')?.textContent).not.toContain("Paseo por el centro");
  });
});
