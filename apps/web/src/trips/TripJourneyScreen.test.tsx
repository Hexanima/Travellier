// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TripJourneyScreen } from "./TripJourneyScreen.js";
import type { JourneyTransport, TransportDirection, TransportInput, TripJourneyApi } from "./trip-journey-api.js";
import { itineraryFixture, withUnindicatedTransportCost } from "./itinerary-test-fixture.js";
import type { TripItineraryApi, TripItineraryResponse } from "./trip-itinerary-api.js";
import type { TripManagementApi, TripResult } from "./trip-management-api.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const tripId = "507f191e810c19729de860ea";
const first = { id: "507f1f77bcf86cd799439013", tripId, name: "Bariloche", order: 1, createdAt: "2026-09-24T12:00:00.000Z", hasRecords: false };
const second = { id: "507f1f77bcf86cd799439015", tripId, name: "Córdoba", order: 2, createdAt: "2026-09-24T12:00:00.000Z", hasRecords: false };
const third = { ...second, id: "507f1f77bcf86cd799439021", name: "Carlos Paz", order: 3 };
const trip = { kind: "member", id: tripId, name: "Patagonia", description: null,
  primaryDestination: { name: "Bariloche" }, visibility: "private", inviteCode: "VIAJE-X7K2",
  expenseMode: "register" };
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  document.body.replaceChildren();
});

async function render(options: { trip?: unknown; tripFailure?: unknown; destinations?: unknown; loadFailure?: boolean; failureCode?: string;
  transports?: JourneyTransport[]; itinerary?: TripItineraryApi } = {}) {
  const get = vi.fn().mockResolvedValue(options.tripFailure ?? { ok: true, value: options.trip ?? trip });
  const listDestinations = vi.fn().mockResolvedValue(options.loadFailure
    ? { ok: false, error: { kind: "network", ...(options.failureCode === undefined ? {} : { code: options.failureCode }) } }
    : { ok: true, value: options.destinations ?? [first] });
  const listTransports = vi.fn(async (_tripId: string, destinationId: string) => ({
    ok: true, value: (options.transports ?? []).filter((transport) => transport.destinationId === destinationId),
  }));
  const createDestination = vi.fn().mockResolvedValue({ ok: true, value: second });
  const deleteDestination = vi.fn().mockResolvedValue({ ok: true, value: undefined });
  const updateTransport = vi.fn(async (_tripId: string, destinationId: string, id: string, input: TransportInput): Promise<TripResult<JourneyTransport>> => ({
    ok: true, value: { ...input, id, tripId, destinationId },
  }));
  const createTransport = vi.fn(async (_tripId: string, destinationId: string, input: TransportInput) => ({
    ok: true, value: { ...input, id: "507f1f77bcf86cd799439019", tripId, destinationId },
  }));
  const journey = { listDestinations, listTransports, createDestination, deleteDestination,
    createTransport, updateTransport } as unknown as TripJourneyApi;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(<MemoryRouter initialEntries={[`/trips/${tripId}/journey`]}>
    <Routes><Route path="/trips/:tripId/journey" element={<TripJourneyScreen trips={{ get } as unknown as TripManagementApi}
      journey={journey} itinerary={options.itinerary} />} /></Routes>
  </MemoryRouter>));
  return { container, get, listDestinations, listTransports, createDestination, deleteDestination, createTransport, updateTransport };
}

const change = async (form: HTMLFormElement, name: string, value: string) => act(async () => {
  const input = form.querySelector(`[name="${name}"]`) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const submit = async (form: HTMLFormElement) => act(async () => {
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
});
const transport = (destinationId: string, direction: TransportDirection, departureAt: string, arrivalAt: string): JourneyTransport => ({
  id: `${direction === "outbound" ? "607f" : "707f"}${destinationId.slice(4)}`,
  tripId, destinationId, direction, type: "car",
  departurePlace: "A", arrivalPlace: "B", costPerPerson: null, details: {},
  departureAt: new Date(departureAt).toISOString(), arrivalAt: new Date(arrivalAt).toISOString(),
});
const sameDestination = () => [
  transport(first.id, "outbound", "2026-10-10T08:00", "2026-10-10T10:00"),
  transport(first.id, "return", "2026-10-10T18:00", "2026-10-10T20:00"),
];

describe("TripJourneyScreen", () => {
  it("returns to the Trip itinerary, where it is opened from", async () => {
    const { container } = await render();
    const back = container.querySelector<HTMLAnchorElement>("a.trips-back");
    expect(back?.getAttribute("href")).toBe(`/trips/${tripId}/itinerary`);
    expect(back?.textContent).toBe("Volver al itinerario");
  });

  const button = (container: HTMLElement, label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
    .find((element) => (element.getAttribute("aria-label") ?? element.textContent) === label)!;

  it("hides deletion of the last destination", async () => {
    const { container, deleteDestination } = await render();
    expect(button(container, "Eliminar destino Bariloche")).toBeUndefined();
    expect(container.querySelector(".journey-delete-destination")).toBeNull();
    expect(deleteDestination).not.toHaveBeenCalled();
  });

  it("hides deletion of destinations with transports", async () => {
    const { container } = await render({ destinations: [first, second], transports: sameDestination() });
    expect(button(container, "Eliminar destino Bariloche")).toBeUndefined();
    expect(button(container, "Eliminar destino Córdoba").disabled).toBe(false);
    expect(container.textContent).not.toContain("Este destino tiene registros asociados y no se puede eliminar.");
  });

  it("hides deletion for records reported by the API even without transports", async () => {
    const { container } = await render({ destinations: [{ ...first, hasRecords: true }, second] });
    expect(button(container, "Eliminar destino Bariloche")).toBeUndefined();
    expect(button(container, "Eliminar destino Córdoba")).toBeDefined();
  });

  it("hides deletion while record availability is unknown", async () => {
    const { container } = await render({ destinations: [{ ...first, hasRecords: undefined }, second] });
    expect(button(container, "Eliminar destino Bariloche")).toBeUndefined();
  });

  it("requires confirmation, allows cancellation and reloads the remaining destinations after deletion", async () => {
    const { container, deleteDestination, listDestinations } = await render({ destinations: [first, second] });
    await act(async () => button(container, "Eliminar destino Bariloche").click());
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Bariloche");
    expect(deleteDestination).not.toHaveBeenCalled();
    await act(async () => button(container, "Cancelar").click());
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(deleteDestination).not.toHaveBeenCalled();
    listDestinations.mockResolvedValueOnce({ ok: true, value: [{ ...second, order: 1 }] });
    await act(async () => button(container, "Eliminar destino Bariloche").click());
    await act(async () => button(container, "Confirmar eliminación").click());
    expect(deleteDestination).toHaveBeenCalledWith(tripId, first.id);
    expect(container.querySelectorAll(".journey-destination")).toHaveLength(1);
    expect(container.querySelector(".journey-order")?.textContent).toBe("Destino 1");
    expect(container.querySelector(".journey-destination")?.textContent).toContain("Córdoba");
  });

  it("preserves destinations and hides deletion after the server reports new records", async () => {
    const { container, deleteDestination } = await render({ destinations: [first, second] });
    deleteDestination.mockResolvedValueOnce({ ok: false, error: { kind: "deletion-conflict" } });
    await act(async () => button(container, "Eliminar destino Córdoba").click());
    await act(async () => button(container, "Confirmar eliminación").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("registros asociados");
    expect(container.querySelectorAll(".journey-destination")).toHaveLength(2);
    expect(button(container, "Eliminar destino Córdoba")).toBeUndefined();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("reloads and hides deletion after another member removes all other destinations", async () => {
    const { container, deleteDestination, listDestinations } = await render({ destinations: [first, second] });
    deleteDestination.mockResolvedValueOnce({ ok: false, error: { kind: "last-destination" } });
    listDestinations.mockResolvedValueOnce({ ok: true, value: [{ ...second, order: 1 }] });
    await act(async () => button(container, "Eliminar destino Córdoba").click());
    await act(async () => button(container, "Confirmar eliminación").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("al menos un destino");
    expect(button(container, "Eliminar destino Córdoba")).toBeUndefined();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("prevents duplicate requests and transport/add mutations during deletion", async () => {
    const { container, deleteDestination } = await render({ destinations: [first, second] });
    let complete!: (value: unknown) => void;
    deleteDestination.mockReturnValueOnce(new Promise((resolve) => { complete = resolve; }));
    await act(async () => button(container, "Eliminar destino Córdoba").click());
    const confirm = button(container, "Confirmar eliminación");
    await act(async () => { confirm.click(); confirm.click(); });
    expect(deleteDestination).toHaveBeenCalledTimes(1);
    expect(container.querySelector<HTMLButtonElement>('.journey-add button')?.disabled).toBe(true);
    const transportButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('.journey-transport-form button[type="submit"]'));
    expect(transportButtons).toHaveLength(4);
    expect(transportButtons.every((element) => element.disabled)).toBe(true);
    await act(async () => complete({ ok: false, error: { kind: "network" } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Intentá nuevamente");
  });
  it.each([
    { side: "previous", direction: "outbound" },
    { side: "previous", direction: "return" },
    { side: "next", direction: "outbound" },
    { side: "next", direction: "return" },
  ] as const)("bounds $direction against the $side known destination across empty destinations", async ({ side, direction }) => {
    const later = { ...third, order: 4 };
    const empty = { ...second, id: "507f1f77bcf86cd799439022", name: "Destino vacío", order: 3 };
    const previous = side === "previous";
    const current = previous ? later : first;
    const known = previous
      ? transport(first.id, "return", "2026-10-12T18:00", "2026-10-12T20:00")
      : transport(later.id, "outbound", "2026-10-11T08:00", "2026-10-11T10:00");
    const edited = transport(current.id, direction,
      previous ? "2026-10-11T08:00" : "2026-10-12T18:00",
      previous ? "2026-10-11T10:00" : "2026-10-12T20:00");
    const { container, updateTransport } = await render({ destinations: [later, empty, second, first], transports: [known, edited] });
    const forms = container.querySelectorAll<HTMLFormElement>("form.journey-transport-form");
    const form = forms[(previous ? 6 : 0) + (direction === "outbound" ? 0 : 1)];
    const field = direction === "outbound" ? "arrivalAt" : "departureAt";
    await submit(form);
    expect(updateTransport).not.toHaveBeenCalled();
    expect(form.querySelector(`[name="${field}"][aria-invalid="true"]`)).not.toBeNull();

    const valid = previous ? "2026-10-12T18:00" : "2026-10-11T10:00";
    await change(form, "departureAt", valid);
    await change(form, "arrivalAt", valid);
    await submit(form);
    expect(updateTransport).toHaveBeenCalledOnce();
  });

  it.each(["previous", "next"] as const)("uses the strongest %s known boundary rather than the nearest partial destination", async (side) => {
    const previous = side === "previous";
    const current = previous ? third : first;
    const direction = previous ? "outbound" : "return";
    const transports = previous ? [
      transport(first.id, "return", "2026-10-12T18:00", "2026-10-12T20:00"),
      transport(second.id, "outbound", "2026-10-11T08:00", "2026-10-11T10:00"),
    ] : [
      transport(second.id, "return", "2026-10-12T18:00", "2026-10-12T20:00"),
      transport(third.id, "outbound", "2026-10-11T08:00", "2026-10-11T10:00"),
    ];
    transports.push(transport(current.id, direction, "2026-10-12T08:00", "2026-10-12T10:00"));
    const { container, updateTransport } = await render({ destinations: [third, first, second], transports });
    const form = container.querySelectorAll<HTMLFormElement>("form.journey-transport-form")[previous ? 4 : 1];
    await submit(form);
    expect(updateTransport).not.toHaveBeenCalled();
    expect(form.querySelector(`[name="${previous ? "arrivalAt" : "departureAt"}"][aria-invalid="true"]`)).not.toBeNull();
  });

  it.each(["outbound", "return"] as const)("blocks %s before the known arrival of a previous partial destination", async (direction) => {
    const { container, createTransport, updateTransport } = await render({ destinations: [second, first], transports: [
      transport(first.id, "outbound", "2026-10-12T08:00", "2026-10-12T10:00"),
    ] });
    const forms = container.querySelectorAll<HTMLFormElement>("form.journey-transport-form");
    const form = forms[direction === "outbound" ? 2 : 3];
    await change(form, "departurePlace", "A");
    await change(form, "arrivalPlace", "B");
    await change(form, "departureAt", "2026-10-11T08:00");
    await change(form, "arrivalAt", "2026-10-11T10:00");
    await submit(form);
    expect(createTransport).not.toHaveBeenCalled();
    expect(updateTransport).not.toHaveBeenCalled();
    expect(form.querySelector(`[name="${direction === "outbound" ? "arrivalAt" : "departureAt"}"][aria-invalid="true"]`)).not.toBeNull();
  });

  it.each(["outbound", "return"] as const)("blocks %s after the known departure of a next partial destination", async (direction) => {
    const { container, updateTransport } = await render({ destinations: [first, second], transports: [
      transport(first.id, direction, "2026-10-12T08:00", "2026-10-12T10:00"),
      transport(second.id, "return", "2026-10-11T18:00", "2026-10-11T20:00"),
    ] });
    const form = container.querySelectorAll<HTMLFormElement>("form.journey-transport-form")[direction === "outbound" ? 0 : 1];
    await submit(form);
    expect(updateTransport).not.toHaveBeenCalled();
    expect(form.querySelector(`[name="${direction === "outbound" ? "arrivalAt" : "departureAt"}"][aria-invalid="true"]`)).not.toBeNull();
  });

  it.each(["outbound", "return"] as const)("coordinates concurrent saves starting with %s and revalidates the other form", async (direction) => {
    const transports = sameDestination();
    const { container, updateTransport } = await render({ transports });
    const forms = container.querySelectorAll<HTMLFormElement>("form.journey-transport-form");
    await change(forms[0], "arrivalAt", "2026-10-10T16:00");
    await change(forms[1], "departureAt", "2026-10-10T12:00");
    let resolveSave!: (result: TripResult<JourneyTransport>) => void;
    updateTransport.mockImplementationOnce(() => new Promise<TripResult<JourneyTransport>>((resolve) => { resolveSave = resolve; }));
    const firstIndex = direction === "outbound" ? 0 : 1;
    const otherIndex = 1 - firstIndex;
    await act(async () => {
      forms[firstIndex].dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      forms[otherIndex].dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(updateTransport).toHaveBeenCalledOnce();
    expect(forms[otherIndex].querySelector('button[type="submit"]')).toHaveProperty("disabled", true);
    await act(async () => {
      resolveSave({ ok: true, value: { ...transports[firstIndex], ...updateTransport.mock.calls[0][3] } });
      // Submit before React renders the new props to exercise validation against the confirmed response.
      await Promise.resolve();
      forms[otherIndex].dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(forms[otherIndex].querySelector('button[type="submit"]')).toHaveProperty("disabled", false);
    await submit(forms[otherIndex]);
    expect(updateTransport).toHaveBeenCalledOnce();
    const field = direction === "outbound" ? "departureAt" : "arrivalAt";
    expect(forms[otherIndex].querySelector(`[name="${field}"][aria-invalid="true"]`)).not.toBeNull();
    await change(forms[otherIndex], field, direction === "outbound" ? "2026-10-10T16:00" : "2026-10-10T12:00");
    await submit(forms[otherIndex]);
    expect(updateTransport).toHaveBeenCalledTimes(2);
  });

  it.each(["rejected", "thrown"] as const)("releases the shared save lock after a %s request", async (failure) => {
    const { container, updateTransport } = await render({ transports: sameDestination() });
    let rejectSave!: (error: Error) => void;
    let resolveSave!: (result: TripResult<JourneyTransport>) => void;
    updateTransport.mockImplementationOnce(() => new Promise<TripResult<JourneyTransport>>((resolve, reject) => {
      resolveSave = resolve; rejectSave = reject;
    }));
    const forms = container.querySelectorAll<HTMLFormElement>("form.journey-transport-form");
    await submit(forms[0]);
    expect(forms[1].querySelector('button[type="submit"]')).toHaveProperty("disabled", true);
    await act(async () => {
      if (failure === "thrown") rejectSave(new Error("Connection lost"));
      else resolveSave({ ok: false, error: { kind: "network" } });
    });
    expect(forms[1].querySelector('button[type="submit"]')).toHaveProperty("disabled", false);
    await submit(forms[1]);
    expect(updateTransport).toHaveBeenCalledTimes(2);
  });

  it("blocks conflicts with ordered neighbors in either direction and uses their latest saved times", async () => {
    const transports: JourneyTransport[] = [first, second].flatMap((destination) =>
      (["outbound", "return"] as const).map((direction, index) => ({
        id: `${destination.id.slice(0, -1)}${destination.order * 2 + index + 4}`, tripId, destinationId: destination.id, direction, type: "car",
        departurePlace: "A", arrivalPlace: "B", costPerPerson: null, details: {},
        departureAt: new Date(destination === first
          ? (direction === "outbound" ? "2026-10-10T08:00" : "2026-10-12T12:00")
          : (direction === "outbound" ? "2026-10-12T13:00" : "2026-10-14T12:00")).toISOString(),
        arrivalAt: new Date(destination === first
          ? (direction === "outbound" ? "2026-10-10T10:00" : "2026-10-12T14:00")
          : (direction === "outbound" ? "2026-10-12T15:00" : "2026-10-14T14:00")).toISOString(),
      })));
    const { container, updateTransport } = await render({ destinations: [second, first], transports });
    const forms = container.querySelectorAll<HTMLFormElement>("form.journey-transport-form");

    await change(forms[2], "departureAt", "2026-10-11T08:00");
    await change(forms[2], "arrivalAt", "2026-10-11T10:00");
    await submit(forms[2]);
    expect(updateTransport).not.toHaveBeenCalled();
    expect(forms[2].textContent).toContain("La llegada no puede ser anterior a la salida del destino anterior.");
    expect(forms[2].querySelector('[name="arrivalAt"][aria-invalid="true"]')).not.toBeNull();

    await change(forms[2], "departureAt", "2026-10-12T10:00");
    await change(forms[2], "arrivalAt", "2026-10-12T12:00");
    await submit(forms[2]);
    expect(updateTransport).toHaveBeenCalledOnce();
    await change(forms[1], "departureAt", "2026-10-12T13:00");
    await submit(forms[1]);
    expect(updateTransport).toHaveBeenCalledOnce();
    expect(forms[1].textContent).toContain("La salida no puede ser posterior a la llegada al destino siguiente.");
    expect(forms[1].querySelector('[name="departureAt"][aria-invalid="true"]')).not.toBeNull();

    await change(forms[1], "departureAt", "2026-10-12T11:00");
    await submit(forms[1]);
    expect(updateTransport).toHaveBeenCalledTimes(2);
    await change(forms[2], "arrivalAt", "2026-10-12T10:30");
    await submit(forms[2]);
    expect(updateTransport).toHaveBeenCalledTimes(2);
    expect(forms[2].querySelector('[name="arrivalAt"][aria-invalid="true"]')).not.toBeNull();
  });

  it("uses the latest saved complementary transport when validating either form", async () => {
    const transports: JourneyTransport[] = (["outbound", "return"] as const).map((direction, index) => ({
      id: `507f1f77bcf86cd79943901${index + 6}`, tripId, destinationId: first.id, direction, type: "car",
      departurePlace: "A", arrivalPlace: "B", costPerPerson: null, details: {},
      departureAt: new Date(direction === "outbound" ? "2026-10-10T08:00" : "2026-10-10T12:00").toISOString(),
      arrivalAt: new Date(direction === "outbound" ? "2026-10-10T10:00" : "2026-10-10T14:00").toISOString(),
    }));
    const { container, updateTransport } = await render({ transports });
    const forms = container.querySelectorAll<HTMLFormElement>("form.journey-transport-form");
    await change(forms[0], "arrivalAt", "2026-10-10T13:00");
    await submit(forms[0]);
    expect(updateTransport).not.toHaveBeenCalled();
    expect(forms[0].querySelector('[name="arrivalAt"][aria-invalid="true"]')).not.toBeNull();

    await change(forms[0], "arrivalAt", "2026-10-10T11:00");
    await submit(forms[0]);
    expect(updateTransport).toHaveBeenCalledOnce();
    await change(forms[1], "departureAt", "2026-10-10T10:30");
    await submit(forms[1]);
    expect(updateTransport).toHaveBeenCalledOnce();
    expect(forms[1].querySelector('[name="departureAt"][aria-invalid="true"]')).not.toBeNull();
  });

  it("shows destinations in persisted order and both directions for each", async () => {
    const { container, listTransports } = await render({ destinations: [second, first] });
    const headings = Array.from(container.querySelectorAll("h2")).map((heading) => heading.textContent);
    expect(headings).toEqual(["Bariloche", "Córdoba", "Agregar destino"]);
    expect(container.querySelectorAll("form.journey-transport-form")).toHaveLength(4);
    expect(listTransports).toHaveBeenCalledWith(tripId, first.id);
    expect(listTransports).toHaveBeenCalledWith(tripId, second.id);
  });

  it("appends a destination without choosing an order manually", async () => {
    const { container, createDestination } = await render();
    const input = container.querySelector('[name="destinationName"]') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, " Córdoba ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector("form.journey-add-destination")?.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })));
    expect(createDestination).toHaveBeenCalledWith(tripId, "Córdoba");
    expect(Array.from(container.querySelectorAll("h2")).map((heading) => heading.textContent)).toEqual([
      "Bariloche", "Córdoba", "Agregar destino",
    ]);
  });

  it("does not expose forms to a non-member public preview", async () => {
    const { container, listDestinations } = await render({ trip: { ...trip, kind: "public" } });
    expect(container.textContent).toContain("integrantes");
    expect(container.querySelector("form")).toBeNull();
    expect(listDestinations).not.toHaveBeenCalled();
  });

  it("offers retry when loading destinations fails", async () => {
    const { container, listDestinations } = await render({ loadFailure: true });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("cargar");
    expect(container.querySelector("form")).toBeNull();
    listDestinations.mockResolvedValueOnce({ ok: true, value: [first] });
    await act(async () => Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Reintentar")?.click());
    expect(container.querySelectorAll("form.journey-transport-form")).toHaveLength(2);
  });

  it("un timeout al cargar los destinos tiene su propio texto y conserva el reintento (T150)", async () => {
    const { container, listDestinations } = await render({ loadFailure: true, failureCode: "TimeoutError" });
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("La conexión tardó demasiado. Intentá nuevamente.");
    expect(alert?.textContent).not.toContain("No pudimos cargar los destinos y transportes");
    listDestinations.mockResolvedValueOnce({ ok: true, value: [first] });
    await act(async () => Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Reintentar")?.click());
    expect(container.querySelectorAll("form.journey-transport-form")).toHaveLength(2);
  });

  it("una conexión caída al cargar los destinos conserva el texto de siempre (T150)", async () => {
    const { container } = await render({ loadFailure: true, failureCode: "NetworkError" });
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("No pudimos cargar los destinos y transportes.");
    expect(alert?.textContent).not.toContain("tardó demasiado");
  });

  it("el timeout al cargar el viaje se distingue, y el viaje inexistente conserva su texto (T150)", async () => {
    const { container } = await render({ tripFailure: { ok: false, error: { kind: "network", code: "TimeoutError" } } });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("La conexión tardó demasiado. Intentá nuevamente.");
    const missing = await render({ tripFailure: { ok: false, error: { kind: "not-found" } } });
    expect(missing.container.querySelector('[role="alert"]')?.textContent).toBe("No encontramos este viaje.");
  });

  describe("transport cost totals", () => {
    const itineraryApi = (value: TripItineraryResponse = itineraryFixture() as TripItineraryResponse) =>
      ({ get: vi.fn().mockResolvedValue({ ok: true, value }) });
    const flush = () => act(async () => { await Promise.resolve(); });

    it("shows the per-currency total of the trip, apart from expenses and balance", async () => {
      const itinerary = itineraryApi();
      const { container } = await render({ itinerary });
      expect(itinerary.get).toHaveBeenCalledWith(tripId);
      expect(container.querySelector('[data-transport-currency="ARS"]')?.textContent).toContain("ARS 999,00");
      expect(container.textContent).toContain("Total del viaje");
      expect(container.textContent).toContain("No es un gasto ni entra en el balance");
      expect(container.querySelectorAll("form.journey-transport-form")).toHaveLength(2);
    });

    it("lists a previous cost without currency apart", async () => {
      const { container } = await render({ itinerary: itineraryApi(withUnindicatedTransportCost(itineraryFixture() as TripItineraryResponse)) });
      expect(container.querySelector("[data-transport-cost-unindicated]")?.textContent).toContain("Moneda sin indicar");
    });

    it("does not block the screen when the itinerary fails, and offers a retry", async () => {
      const itinerary = { get: vi.fn().mockResolvedValueOnce({ ok: false, error: { kind: "network" } })
        .mockResolvedValue({ ok: true, value: itineraryFixture() }) };
      const { container } = await render({ itinerary: itinerary as unknown as TripItineraryApi });
      expect(container.querySelector("[data-transport-costs]")).toBeNull();
      expect(container.querySelector("[data-transport-costs-unavailable]")?.textContent).toContain("No pudimos cargar los totales");
      expect(container.querySelectorAll("form.journey-transport-form")).toHaveLength(2);
      await act(async () => Array.from(container.querySelectorAll("button")).find((item) => item.textContent === "Reintentar totales")?.click());
      expect(container.querySelector("[data-transport-costs]")).not.toBeNull();
      expect(container.querySelector("[data-transport-costs-unavailable]")).toBeNull();
    });

    it("un timeout al cargar los totales tiene su propio texto y conserva el reintento (T150)", async () => {
      const itinerary = { get: vi.fn().mockResolvedValue({ ok: false, error: { kind: "network", code: "TimeoutError" } }) };
      const { container } = await render({ itinerary: itinerary as unknown as TripItineraryApi });
      expect(container.querySelector("[data-transport-costs-unavailable]")?.textContent)
        .toContain("La conexión tardó demasiado. Intentá nuevamente.");
      expect(container.textContent).not.toContain("No pudimos cargar los totales");
      expect(Array.from(container.querySelectorAll("button")).some((item) => item.textContent === "Reintentar totales")).toBe(true);
    });

    it("una conexión caída al cargar los totales conserva el texto de siempre (T150)", async () => {
      const itinerary = { get: vi.fn().mockResolvedValue({ ok: false, error: { kind: "network", code: "NetworkError" } }) };
      const { container } = await render({ itinerary: itinerary as unknown as TripItineraryApi });
      expect(container.querySelector("[data-transport-costs-unavailable]")?.textContent)
        .toContain("No pudimos cargar los totales de costo de transporte.");
      expect(container.textContent).not.toContain("tardó demasiado");
    });

    it("refreshes only the totals after saving a transport, keeping destinations and entered forms", async () => {
      const itinerary = itineraryApi();
      const { container, listDestinations, listTransports, createTransport } = await render({ itinerary });
      const forms = () => Array.from(container.querySelectorAll<HTMLFormElement>("form.journey-transport-form"));
      await change(forms()[1]!, "departurePlace", "Sin guardar");
      const calls = { destinations: listDestinations.mock.calls.length, transports: listTransports.mock.calls.length };
      const updated = itineraryFixture() as TripItineraryResponse;
      updated.transportCostTotals = { byCurrency: [{ currency: "EUR", totalCents: 4000, transportCount: 1 }], withoutCurrency: { transportCount: 0 } };
      itinerary.get.mockResolvedValueOnce({ ok: true, value: updated });
      await change(forms()[0]!, "departurePlace", "AEP");
      await change(forms()[0]!, "arrivalPlace", "BRC");
      await change(forms()[0]!, "departureAt", "2026-10-10T08:00");
      await change(forms()[0]!, "arrivalAt", "2026-10-10T10:00");
      await submit(forms()[0]!);
      await flush();
      expect(createTransport).toHaveBeenCalledOnce();
      expect(itinerary.get).toHaveBeenCalledTimes(2);
      expect(listDestinations.mock.calls.length).toBe(calls.destinations);
      expect(listTransports.mock.calls.length).toBe(calls.transports);
      expect(container.querySelector('[data-transport-currency="EUR"]')?.textContent).toContain("EUR 40,00");
      expect(container.querySelector('[data-transport-currency="ARS"]')).toBeNull();
      expect((forms()[1]!.querySelector('[name="departurePlace"]') as HTMLInputElement).value).toBe("Sin guardar");
    });

    it("keeps the previous totals with a stale warning when the refresh after saving fails, and retries", async () => {
      const itinerary = itineraryApi();
      const { container, createTransport } = await render({ itinerary });
      const forms = () => Array.from(container.querySelectorAll<HTMLFormElement>("form.journey-transport-form"));
      expect(container.querySelector("[data-transport-costs-stale]")).toBeNull();
      itinerary.get.mockResolvedValueOnce({ ok: false, error: { kind: "network" } });
      await change(forms()[0]!, "departurePlace", "AEP");
      await change(forms()[0]!, "arrivalPlace", "BRC");
      await change(forms()[0]!, "departureAt", "2026-10-10T08:00");
      await change(forms()[0]!, "arrivalAt", "2026-10-10T10:00");
      await submit(forms()[0]!);
      await flush();
      expect(createTransport).toHaveBeenCalledOnce();
      expect(container.querySelector('[data-transport-currency="ARS"]')?.textContent).toContain("ARS 999,00");
      expect(container.querySelector("[data-transport-costs-unavailable]")).toBeNull();
      expect(container.querySelector("[data-transport-costs-stale]")?.textContent).toContain("Los totales pueden estar desactualizados");
      await act(async () => Array.from(container.querySelectorAll("button")).find((item) => item.textContent === "Reintentar totales")?.click());
      expect(container.querySelector("[data-transport-costs-stale]")).toBeNull();
      expect(container.querySelector('[data-transport-currency="ARS"]')?.textContent).toContain("ARS 999,00");
    });

    it("behaves as before without an itinerary client", async () => {
      const { container } = await render();
      expect(container.querySelector("[data-transport-costs]")).toBeNull();
      expect(container.querySelector("[data-transport-costs-unavailable]")).toBeNull();
    });
  });
});

describe("tramos: resumen y formulario", () => {
  const toggles = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLButtonElement>(".journey-summary > button"));
  const panel = (button: HTMLButtonElement) => document.getElementById(button.getAttribute("aria-controls")!)!;
  it("con transportes cargados muestra el resumen y abre el formulario al editar, sin perder lo escrito al plegarlo", async () => {
    const { container } = await render({ transports: sameDestination() });
    expect(container.querySelector(".journey-summary")?.textContent).toContain("Auto · A → B");
    const edit = toggles(container)[0]!;
    expect(edit.textContent).toBe("Editar la llegada"); expect(panel(edit).hidden).toBe(true);
    await act(async () => edit.click());
    expect(edit.textContent).toBe("Cerrar"); expect(edit.getAttribute("aria-expanded")).toBe("true"); expect(panel(edit).hidden).toBe(false);
    await change(panel(edit).querySelector("form")!, "arrivalPlace", "Otro lugar");
    await act(async () => edit.click()); await act(async () => edit.click());
    expect((panel(edit).querySelector('[name="arrivalPlace"]') as HTMLInputElement).value).toBe("Otro lugar");
  });
  it("en un viaje sin transportes abre solo la primera llegada", async () => {
    const { container } = await render({ destinations: [first, second] });
    expect(toggles(container).map((button) => button.textContent)).toEqual(["Cerrar", "Agregar la salida", "Agregar la llegada", "Agregar la salida"]);
  });
  it("al guardar vuelve al resumen y lo dice", async () => {
    const { container, updateTransport } = await render({ transports: sameDestination() });
    const edit = toggles(container)[0]!;
    await act(async () => edit.click());
    await change(panel(edit).querySelector("form")!, "arrivalPlace", "Centro");
    await submit(panel(edit).querySelector("form")!);
    expect(updateTransport).toHaveBeenCalledTimes(1);
    expect(panel(edit).hidden).toBe(true);
    expect(container.querySelector(".journey-summary")?.textContent).toContain("A → Centro");
    expect(container.querySelector(".journey-summary__saved")?.textContent).toBe("Cambios guardados");
    expect(document.activeElement).toBe(edit);
  });
});
