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
  mapsUrl: null, checkIn: null, checkOut: null, payments: [], shares: [], createdAt: "2026-12-01T10:00:00.000Z", ...extra });
async function render(items: TripLodging[], options: { balance?: boolean; api?: object } = {}) {
  const api = { list: vi.fn(), create: vi.fn(async (_trip: string, _destination: string, input: object) => ({ ok: true, value: house({ ...input }) })),
    update: vi.fn(async (_trip: string, _id: string, input: object) => ({ ok: true, value: house({ ...input }) })), remove: vi.fn(async () => ({ ok: true, value: undefined })), ...options.api };
  const onSaved = vi.fn(), onRemoved = vi.fn();
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<LodgingSection tripId={id(2)} destinationId={id(3)} destinationName="Córdoba" items={items} transports={[]} people={people} balance={options.balance ?? false}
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
  it("agrega una estadía que cobra por persona y por noche, mostrando el total antes de guardar", async () => {
    const { container, api, onSaved } = await render([]);
    expect(container.textContent).toContain("Todavía no cargaste dónde se quedan.");
    await click("Agregar estadía");
    await type("name", "Casa"); await type("checkIn", "2026-12-30"); await type("checkOut", "2027-01-02");
    await type("price", "10000"); await type("currency", "ARS"); await type("priceBasis", "per_person_night");
    expect(dialog()!.textContent).toContain("Total: ARS 60.000,00"); expect(dialog()!.textContent).toContain("ARS 10.000,00 × 2 personas × 3 noches");
    await submit();
    expect(api.create).toHaveBeenCalledExactlyOnceWith(id(2), id(3), { name: "Casa", price: 10000, currency: "ARS", priceBasis: "per_person_night", people: 2, nights: 3, mapsUrl: null, checkIn: "2026-12-30", checkOut: "2027-01-02" });
    expect(onSaved).toHaveBeenCalledTimes(1); expect(dialog()).toBeNull();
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
  const read = (lodging: unknown) => createTripLodgingApi({ get: async () => ({ ok: true, value: { lodgings: [lodging] } }) } as never).list(id(2));
  it("acepta la forma esperada y rechaza un precio sin lo que necesita para calcularse", async () => {
    expect((await read(house())).ok).toBe(true);
    expect((await read(house({ price: null, currency: null, priceBasis: "total", people: null, nights: null }))).ok).toBe(true);
    for (const bad of [house({ currency: null }), house({ nights: null }), { ...house(), priceBasis: "weekly" }, { ...house(), payments: undefined }, null]) expect((await read(bad)).ok).toBe(false);
  });
});
