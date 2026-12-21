// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LodgingSection } from "./LodgingSection.js";
import type { PhotoPeople } from "./photo-people.js";
import { createTripLodgingApi, type TripLodging } from "./trip-lodging-api.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => { await act(async () => roots.splice(0).forEach((root) => root.unmount())); document.body.replaceChildren(); });
const id = (n: number) => n.toString(16).padStart(24, "0");
const me = id(20), beto = id(21);
const people: PhotoPeople = { loaded: true, currentUserId: me, names: new Map([[me, "Ana"], [beto, "Beto"]]) };
const house = (extra: Partial<TripLodging> = {}): TripLodging => ({ id: id(1), tripId: id(2), destinationId: id(3), name: "Casa", price: 10000, currency: "ARS", priceBasis: "per_person_night", people: 4, nights: 3,
  mapsUrl: null, payments: [], shares: [], createdAt: "2026-12-01T10:00:00.000Z", ...extra });
const local = (day: string, hour: string) => new Date(`${day}T${hour}:00`).toISOString();
/** Del 30 al 2: tres noches. */
const transports = [{ destinationId: id(3), direction: "outbound", arrivalAt: local("2026-12-30", "12:00"), departureAt: local("2026-12-30", "09:00") }, { destinationId: id(3), direction: "return", departureAt: local("2027-01-02", "10:00"), arrivalAt: local("2027-01-02", "13:00") }];
async function render(items: TripLodging[], options: { balance?: boolean; api?: object; transports?: object[] } = {}) {
  const api = { list: vi.fn(), create: vi.fn(async (_trip: string, _destination: string, input: object) => ({ ok: true, value: house({ ...input }) })),
    update: vi.fn(async (_trip: string, _id: string, input: object) => ({ ok: true, value: house({ ...input }) })), remove: vi.fn(async () => ({ ok: true, value: undefined })), ...options.api };
  const onSaved = vi.fn(), onRemoved = vi.fn();
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<LodgingSection tripId={id(2)} destinationId={id(3)} destinationName="Córdoba" items={items} transports={(options.transports ?? transports) as never} people={people} balance={options.balance ?? false}
    lodgings={api as never} onSaved={onSaved} onRemoved={onRemoved} />));
  return { container, api, onSaved, onRemoved };
}
const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter((item) => item.textContent === label || item.getAttribute("aria-label") === label).at(-1)!;
const click = (label: string) => act(async () => button(label).click());
const type = (name: string, value: string) => act(async () => {
  const element = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[role="dialog"] [name="${name}"]`)!;
  Object.getOwnPropertyDescriptor(element.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
});
const submit = () => act(async () => { document.querySelector('[role="dialog"] form')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
const dialog = () => document.querySelector('[role="dialog"]');

describe("LodgingSection", () => {
  it("con un solo lugar calcula personas y noches sin preguntar nada", async () => {
    const { container, api, onSaved } = await render([]);
    expect(container.textContent).toContain("Todavía no cargaste dónde se quedan.");
    await click("Agregar estadía");
    expect(dialog()!.querySelector('[type="date"]')).toBeNull();
    await type("name", "Casa");
    await type("price", "10000"); await type("currency", "ARS"); await type("priceBasis", "per_person_night");
    expect(dialog()!.textContent).toContain("Total: ARS 60.000,00"); expect(dialog()!.textContent).toContain("ARS 10.000,00 × 2 personas × 3 noches");
    expect(dialog()!.querySelector('[name="people"], [name="nights"]')).toBeNull();
    await submit();
    expect(api.create).toHaveBeenCalledExactlyOnceWith(id(2), id(3), { name: "Casa", price: 10000, currency: "ARS", priceBasis: "per_person_night", mapsUrl: null,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    expect(onSaved).toHaveBeenCalledTimes(1); expect(dialog()).toBeNull();
  });
  it("un destino tiene un solo lugar: con uno cargado no ofrece otro, y avisa si alguien se adelantó", async () => {
    const { container } = await render([house()]);
    expect(Array.from(container.querySelectorAll("button")).some((item) => item.textContent?.startsWith("Agregar"))).toBe(false);
    await render([], { api: { create: vi.fn().mockResolvedValue({ ok: false, error: { kind: "client", code: "JourneyConflictError" } }) } });
    await click("Agregar estadía"); await type("name", "Hostel"); await submit();
    expect(dialog()!.textContent).toContain("Alguien ya cargó la estadía de este destino.");
  });
  it("sin los transportes cargados explica por qué todavía no hay total", async () => {
    await render([], { transports: [] });
    await click("Agregar estadía"); await type("price", "10"); await type("currency", "USD"); await type("priceBasis", "per_night");
    expect(dialog()!.textContent).toContain("El total se calcula cuando cargues la llegada y la salida del destino.");
  });
  it("no envía un formulario con errores y pregunta antes de perder lo escrito", async () => {
    const { api } = await render([]);
    await click("Agregar estadía"); await submit();
    expect(dialog()!.textContent).toContain("Ingresá el nombre del lugar."); expect(api.create).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute("name")).toBe("name");
    await type("name", "Casa"); await click("Cerrar");
    expect(document.body.textContent).toContain("Si salís ahora, vas a perder los cambios de la estadía.");
    await click("Descartar"); expect(dialog()).toBeNull();
  });
  it("muestra el total y su cuenta; pagos y reparto solo en modo balance", async () => {
    const register = await render([house()]);
    expect(register.container.textContent).toContain("Casa · ARS 120.000,00"); expect(register.container.textContent).toContain("ARS 10.000,00 × 4 personas × 3 noches");
    expect(register.container.textContent).not.toContain("reparto");
    const settled = await render([house()], { balance: true });
    expect(settled.container.textContent).toContain("Falta completar quién pagó o el reparto");
  });
  it("guarda quién pagó y el reparto con el mismo editor de los gastos", async () => {
    const { api } = await render([house()], { balance: true });
    await click("Pagos y reparto de Casa");
    expect(dialog()!.textContent).toContain("Total: ARS 120.000,00");
    await type("payments-add", me); await click("Agregar pago");
    const row = dialog()!.querySelector('[data-section="payments"] [data-row] input')!.getAttribute("name")!;
    await type(row, "120000"); await submit();
    expect(api.update).toHaveBeenCalledExactlyOnceWith(id(2), id(1), { payments: [{ userId: me, unit: "amount", value: 120000 }],
      shares: [{ userId: me, unit: "remainder", value: null }, { userId: beto, unit: "remainder", value: null }] });
    expect(dialog()).toBeNull();
  });
  it("explica que el nuevo precio quedó por debajo de lo ya repartido", async () => {
    const update = vi.fn().mockResolvedValue({ ok: false, error: { kind: "validation", fields: [{ field: "expense.payments", code: "exceeds_total", message: "x" }] } });
    await render([house()], { api: { update } });
    await click("Editar Casa"); await type("price", "1"); await submit();
    expect(dialog()!.textContent).toContain("Ajustalos primero en «Pagos y reparto»"); expect(button("Guardar cambios").disabled).toBe(false);
  });
  it("elimina con confirmación, y una ya eliminada por otro cuenta como eliminada", async () => {
    const { api, onRemoved } = await render([house()], { api: { remove: vi.fn().mockResolvedValue({ ok: false, error: { kind: "not-found" } }) } });
    await click("Eliminar Casa"); expect(api.remove).not.toHaveBeenCalled();
    await click("Eliminar"); expect(onRemoved).toHaveBeenCalledExactlyOnceWith(id(1)); expect(dialog()).toBeNull();
  });
});

describe("lectura de estadías", () => {
  it("distingue que el destino ya tiene estadía", async () => {
    const result = await createTripLodgingApi({ post: async () => ({ ok: false, error: { kind: "client", status: 409, code: "JourneyConflictError" } }) } as never).create(id(2), id(3), {} as never);
    expect(result).toMatchObject({ ok: false, error: { code: "JourneyConflictError" } });
  });
  const read = (lodging: unknown) => createTripLodgingApi({ get: async () => ({ ok: true, value: { lodgings: [lodging] } }) } as never).list(id(2));
  it("acepta la forma esperada y rechaza un precio sin moneda", async () => {
    expect((await read(house())).ok).toBe(true);
    expect((await read(house({ price: null, currency: null, priceBasis: "total", people: null, nights: null }))).ok).toBe(true);
    for (const bad of [house({ currency: null }), house({ nights: 0 }), { ...house(), priceBasis: "weekly" }, { ...house(), payments: undefined }, null]) expect((await read(bad)).ok).toBe(false);
  });
});
