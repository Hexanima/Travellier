// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App.js";
import type { NativeAppUrlApi } from "./navigation/app-url-listener.js";
import type { NativeSessionStorage } from "./auth/native-session-storage.js";
import { getRememberedFilter, resetRememberedFilter } from "./trips/trips-filter-memory.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  resetRememberedFilter();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  document.body.replaceChildren();
});

const storage = (session: boolean): NativeSessionStorage => ({
  read: vi.fn().mockResolvedValue(session ? { accessToken: "access", refreshToken: "refresh" } : null),
  save: vi.fn().mockResolvedValue(undefined),
  clear: vi.fn().mockResolvedValue(undefined),
});

const tripId = "507f191e810c19729de860ea";
const memberTrip = {
  id: tripId, name: "Patagonia", description: null,
  primaryDestination: { name: "Bariloche" },
  expenseMode: "register",
};

const adminMembers = { list: async () => ({ ok: true, value: { currentUserId: "admin", ownerId: "admin", members: [
  { id: "membership", userId: "admin", name: "Admin", role: "admin", isOwner: true, joinedAt: "2026-09-24T12:00:00.000Z" },
] } }) };
const participantMembers = { list: async () => ({ ok: true, value: { currentUserId: "member", ownerId: "owner", members: [
  { id: "owner-membership", userId: "owner", name: "Titular", role: "admin", isOwner: true, joinedAt: "2026-09-24T12:00:00.000Z" },
  { id: "member-membership", userId: "member", name: "Integrante", role: "participant", isOwner: false, joinedAt: "2026-09-25T12:00:00.000Z" },
] } }) };
const changeSelect = (container: HTMLElement, name: string, value: string) => act(async () => {
  const select = container.querySelector(`[name="${name}"]`) as HTMLSelectElement;
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
});

async function render(path: string, session: boolean, trips: Record<string, unknown>, journey?: Record<string, unknown>, members?: Record<string, unknown>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(
    <MemoryRouter initialEntries={[path]}>
      <App
        auth={{ refresh: vi.fn().mockResolvedValue({ ok: true, value: { accessToken: "new", refreshToken: "new-refresh" } }) }}
        sessionStorage={storage(session)}
        trips={trips as never}
        journey={journey as never}
        members={members as never}
      />
    </MemoryRouter>,
  ));
  return container;
}

describe("App Trip routes", () => {
  it("edits the expense mode without offering the retired voting and visibility settings, even for a legacy Trip", async () => {
    const legacy = await render(`/trips/${tripId}/config`, true, { get: async () => ({ ok: true, value: { ...memberTrip, votingEnabled: true, visibility: "public" } }) });
    expect(legacy.querySelector('[name="votingEnabled"]')).toBeNull();
    expect(legacy.querySelector('[name="visibility"]')).toBeNull();
    const active = { ...memberTrip };
    const updateConfiguration = vi.fn().mockResolvedValue({ ok: true, value: active });
    const container = await render(`/trips/${tripId}/config`, true, { get: async () => ({ ok: true, value: active }), updateConfiguration }, undefined, adminMembers);
    expect(container.querySelector('[name="expenseMode"]')).not.toBeNull();
    expect(container.querySelector('[name="votingEnabled"]')).toBeNull();
    await changeSelect(container, "expenseMode", "balance");
    await act(async () => container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(updateConfiguration).toHaveBeenCalledWith(tripId, { expenseMode: "balance" });
    expect(container.textContent).toContain("Configuración guardada");
  });
  it("connects admin group deletion and reloads My Trips", async () => {
    const deleteTrip = vi.fn().mockResolvedValue({ ok: true, value: undefined });
    const list = vi.fn().mockResolvedValue({ ok: true, value: [] });
    const container = await render(`/trips/${tripId}/members`, true, {
      get: async () => ({ ok: true, value: memberTrip }), deleteTrip, list,
    }, undefined, {
      list: async () => ({ ok: true, value: { currentUserId: "admin", ownerId: "admin", members: [
        { id: "membership", userId: "admin", name: "Admin", role: "admin", isOwner: true, joinedAt: new Date().toISOString() },
      ] } }),
    });
    await act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Eliminar viaje")?.click());
    await act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Eliminar definitivamente")?.click());
    expect(deleteTrip).toHaveBeenCalledWith(tripId);
    expect(list).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Mis viajes");
  });
  it("connects leaving the Trip: calls the API, reloads My Trips and keeps no Trip data", async () => {
    const leave = vi.fn().mockResolvedValue({ ok: true, value: undefined });
    const list = vi.fn().mockResolvedValue({ ok: true, value: [] });
    const container = await render(`/trips/${tripId}/members`, true, {
      get: async () => ({ ok: true, value: { ...memberTrip, inviteCode: "VIAJE-X7K2" } }), list,
    }, undefined, {
      list: async () => ({ ok: true, value: { currentUserId: "ana", ownerId: "owner", members: [
        { id: "m1", userId: "owner", name: "Nico", role: "admin", isOwner: true, joinedAt: new Date().toISOString() },
        { id: "m2", userId: "ana", name: "Ana", role: "participant", isOwner: false, joinedAt: new Date().toISOString() },
      ] } }), leave,
    });
    const press = (label: string) => act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === label)?.click());
    await press("Salir del viaje");
    await press("Confirmar salida");
    expect(leave).toHaveBeenCalledWith(tripId);
    expect(list).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Mis viajes");
    expect(container.textContent).not.toContain("Patagonia");
  });
  it("connects destination deletion from the protected journey route", async () => {
    const first = { id: "507f191e810c19729de860e1", tripId, name: "Bariloche", order: 1, createdAt: new Date().toISOString(), hasRecords: false };
    const second = { ...first, id: "507f191e810c19729de860e2", name: "Córdoba", order: 2 };
    const deleteDestination = vi.fn().mockResolvedValue({ ok: true, value: undefined });
    const container = await render(`/trips/${tripId}/journey`, true, {
      get: async () => ({ ok: true, value: memberTrip }),
    }, {
      listDestinations: vi.fn().mockResolvedValueOnce({ ok: true, value: [first, second] })
        .mockResolvedValue({ ok: true, value: [first] }),
      listTransports: async () => ({ ok: true, value: [] }), deleteDestination,
    });
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Eliminar destino Córdoba"]')?.click());
    await act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Confirmar eliminación")?.click());
    expect(deleteDestination).toHaveBeenCalledWith(tripId, second.id);
    expect(container.querySelectorAll(".journey-destination")).toHaveLength(1);
  });
  it("guards the journey route before login", async () => {
    const get = vi.fn();
    const container = await render(`/trips/${tripId}/journey`, false, { get });
    expect(container.textContent).toContain("Iniciar sesión");
    expect(get).not.toHaveBeenCalled();
  });

  it("has no public discovery: the old address leads to My Trips", async () => {
    const container = await render("/trips/explore", true, { list: vi.fn().mockResolvedValue({ ok: true, value: [] }) });
    expect(container.querySelector("h1")?.textContent).toBe("Mis viajes");
    expect(container.querySelector('a[href="/trips/join"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Explorar");
  });
  it("lets a signed-in user enter a code and confirms joining before sending it", async () => {
    const joinByCode = vi.fn().mockResolvedValue({ ok: true, value: { tripId, joined: true } });
    const container = await render("/trips/join", true, { joinByCode });
    expect(container.textContent).toContain("Ingresar código");
    const input = container.querySelector('[name="code"]') as HTMLInputElement;
    await act(async () => container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(container.textContent).toContain("Ingresá un código");
    expect(joinByCode).not.toHaveBeenCalled();
    await act(async () => { input.value = " VIAJE-X7K2 "; });
    await act(async () => container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(container.textContent).toContain("Confirmar unión");
    expect(joinByCode).not.toHaveBeenCalled();
    await act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Confirmar unión")?.click());
    expect(joinByCode).toHaveBeenCalledWith("VIAJE-X7K2");
    expect(container.textContent).toContain("Te uniste al viaje");
  });

  it("guards the manual code and member screens before login", async () => {
    const get = vi.fn();
    const listMembers = vi.fn();
    const join = await render("/trips/join", false, {});
    expect(join.textContent).toContain("Iniciar sesión");
    const members = await render(`/trips/${tripId}/members`, false, { get, listMembers });
    expect(members.textContent).toContain("Iniciar sesión");
    expect(get).not.toHaveBeenCalled();
    expect(listMembers).not.toHaveBeenCalled();
  });
  it("guards the Trip list without requesting private data before login", async () => {
    const list = vi.fn();
    const container = await render("/trips", false, { list });

    expect(container.textContent).toContain("Iniciar sesión");
    expect(container.textContent).not.toContain("Mis viajes");
    expect(list).not.toHaveBeenCalled();
  });

  it("loads the list after restoring a session", async () => {
    const list = vi.fn().mockResolvedValue({ ok: true, value: [] });
    const container = await render("/trips", true, { list });

    expect(list).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Mis viajes");
    expect(container.textContent).toContain("Todavía no tenés viajes");
  });

  it("opens the creation screen only for a signed-in user", async () => {
    const create = vi.fn();
    const publicView = await render("/trips/new", false, { create });
    expect(publicView.textContent).toContain("Iniciar sesión");
    expect(create).not.toHaveBeenCalled();

    const privateView = await render("/trips/new", true, { create });
    expect(privateView.textContent).toContain("Crear viaje");
    expect(privateView.querySelector('[name="primaryDestination"]')).not.toBeNull();
    expect(privateView.querySelector('input[type="date"]')).toBeNull();
  });

  it("abre la configuración desde la cabecera del viaje, también para un participante (T153)", async () => {
    const container = await render(`/trips/${tripId}/itinerary`, true, { get: async () => ({ ok: true, value: memberTrip }) }, undefined, participantMembers);
    const settings = container.querySelector<HTMLElement>(`.trip-shell-header a[href="/trips/${tripId}/config"]`);
    expect(settings).not.toBeNull();
    await act(async () => settings?.click());
    expect(container.textContent).toContain("Configuración del viaje");
  });

  it("does not request Trip configuration before login", async () => {
    const get = vi.fn();
    const container = await render(`/trips/${tripId}/config`, false, { get });

    expect(container.textContent).toContain("Iniciar sesión");
    expect(get).not.toHaveBeenCalled();
  });

  it("loads member settings and persists them after reopening the screen", async () => {
    let stored = { ...memberTrip };
    const get = vi.fn(async () => ({ ok: true, value: { ...stored } }));
    const updateConfiguration = vi.fn(async (_id: string, input: Record<string, unknown>) => {
      stored = { ...stored, ...input };
      return { ok: true, value: { ...stored } };
    });
    const trips = { get, updateConfiguration };
    const first = await render(`/trips/${tripId}/config`, true, trips, undefined, adminMembers);

    expect(first.querySelector('[name="votingEnabled"]')).toBeNull();
    expect(first.querySelector('[name="expenseMode"]')).toHaveProperty("value", "register");
    await act(async () => {
      for (const [name, value] of [["expenseMode", "balance"]]) {
        const select = first.querySelector(`[name="${name}"]`) as HTMLSelectElement;
        select.value = value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await act(async () => first.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

    expect(updateConfiguration).toHaveBeenCalledExactlyOnceWith(tripId, { expenseMode: "balance" });
    expect(first.textContent).toContain("Configuración guardada");
    const second = await render(`/trips/${tripId}/config`, true, trips, undefined, adminMembers);
    expect(second.querySelector('[name="votingEnabled"]')).toBeNull();
    expect(second.querySelector('[name="expenseMode"]')).toHaveProperty("value", "balance");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("keeps edited settings after a failed save and offers retry", async () => {
    const get = vi.fn().mockResolvedValue({ ok: true, value: memberTrip });
    const updateConfiguration = vi.fn().mockResolvedValue({ ok: false, error: { kind: "network" } });
    const container = await render(`/trips/${tripId}/config`, true, { get, updateConfiguration }, undefined, adminMembers);
    await act(async () => {
      const select = container.querySelector('[name="expenseMode"]') as HTMLSelectElement;
      select.value = "balance";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

    expect(container.querySelector('[name="expenseMode"]')).toHaveProperty("value", "balance");
    expect(container.textContent).toContain("No pudimos guardar");
    expect(updateConfiguration).toHaveBeenCalledOnce();
  });

  it("hides configuration controls if membership is lost before saving", async () => {
    const get = vi.fn().mockResolvedValue({ ok: true, value: memberTrip });
    const updateConfiguration = vi.fn().mockResolvedValue({ ok: false, error: { kind: "not-found" } });
    const container = await render(`/trips/${tripId}/config`, true, { get, updateConfiguration }, undefined, adminMembers);
    await changeSelect(container, "expenseMode", "balance");
    await act(async () => container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

    expect(updateConfiguration).toHaveBeenCalledOnce();
    expect(container.querySelector("form")).toBeNull();
    expect(container.textContent).toContain("No encontramos este viaje");
  });

  it("explains the effect of changing the expense mode before saving", async () => {
    const get = vi.fn().mockResolvedValue({ ok: true, value: memberTrip });
    const container = await render(`/trips/${tripId}/config`, true, { get }, undefined, adminMembers);
    await act(async () => {
      const expenses = container.querySelector('[name="expenseMode"]') as HTMLSelectElement;
      expenses.value = "balance";
      expenses.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.textContent).not.toContain("actividades existentes");
    expect(container.textContent).toContain("gastos anteriores se conservan");
  });

  describe("Active/Finished list", () => {
    const dated = (id: string, name: string, endAt: string | null) =>
      ({ id, name, description: null, primaryDestination: { name: "Destino" }, startAt: null, endAt });
    const finishedTrip = dated(tripId, "Terminado", "2020-01-09T10:00:00.000Z");
    const activeTrip = dated("507f191e810c19729de860eb", "Futuro", "2099-01-09T10:00:00.000Z");
    const names = (container: HTMLElement) => [...container.querySelectorAll(".trips-item h2")].map((el) => el.textContent);
    const tabButton = (container: HTMLElement, label: string) => [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((el) => el.textContent === label);
    const backLink = (container: HTMLElement) => [...container.querySelectorAll("a")].find((a) => a.textContent === "Volver a mis viajes");
    const itineraryBackLink = (container: HTMLElement) => [...container.querySelectorAll("a")].find((a) => a.textContent === "Volver al itinerario");

    it("keeps Finalizados selected when coming back from a Trip with the back link", async () => {
      const list = vi.fn().mockResolvedValue({ ok: true, value: [finishedTrip, activeTrip] });
      const container = await render("/trips", true, { list, get: async () => ({ ok: true, value: memberTrip }) });
      expect(names(container)).toEqual(["Futuro"]);
      await act(async () => tabButton(container, "Finalizados")?.click());
      await act(async () => container.querySelector<HTMLElement>(`a[href="/trips/${tripId}/itinerary"]`)?.click());
      await act(async () => container.querySelector<HTMLElement>(`.trip-shell-header a[href="/trips/${tripId}/config"]`)?.click());
      expect(container.textContent).toContain("Configuración del viaje");
      await act(async () => itineraryBackLink(container)?.click());
      await act(async () => backLink(container)?.click());
      expect(tabButton(container, "Finalizados")?.getAttribute("aria-selected")).toBe("true");
      expect(names(container)).toEqual(["Terminado"]);
    });

    it("forgets the selected tab when the session is closed", async () => {
      const list = vi.fn().mockResolvedValue({ ok: true, value: [finishedTrip, activeTrip] });
      const container = await render("/trips", true, { list });
      await act(async () => tabButton(container, "Finalizados")?.click());
      expect(getRememberedFilter()).toBe("finished");
      await act(async () => container.querySelector<HTMLElement>('.bottom-nav a[href="/profile"]')?.click());
      await act(async () => [...container.querySelectorAll("button")].find((button) => button.textContent === "Cerrar sesión")?.click());
      expect(getRememberedFilter()).toBe("active");
    });

    describe("with the default HTTP client", () => {
      let unauthorizedProfile = false;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      const fakeFetch = vi.fn(async (url: string, init: RequestInit) => {
        const path = new URL(url).pathname;
        const body = typeof init.body === "string" ? JSON.parse(init.body) as Record<string, string> : undefined;
        if (path === "/auth/refresh") return json({ accessToken: "access-A", refreshToken: "r-A" });
        if (path === "/auth/login") return json({ accessToken: "access-B", refreshToken: `r-${body?.email}` });
        if (path === "/trips") return json({ trips: [finishedTrip, activeTrip] });
        if (path === "/profile") return unauthorizedProfile ? json({ error: { code: "Unauthorized", message: "x" } }, 401) : json({ profile: { name: "Nico", email: "a@example.test", avatar: null } });
        return json({}, 404);
      });
      let navigateTo: (path: string) => void = () => undefined;
      function Navigator() { const navigate = useNavigate(); navigateTo = (path) => navigate(path); return null; }
      beforeEach(() => { unauthorizedProfile = false; vi.stubGlobal("fetch", fakeFetch); });
      afterEach(() => { vi.unstubAllGlobals(); });
      // The launch URL never resolves, so an authenticated session is not redirected away from /login.
      const nativeApp: NativeAppUrlApi = {
        addListener: vi.fn(async () => ({ remove: vi.fn().mockResolvedValue(undefined) })),
        getLaunchUrl: vi.fn(() => new Promise<undefined>(() => undefined)),
      };
      const renderApi = async () => {
        const container = document.createElement("div");
        document.body.append(container);
        const root = createRoot(container);
        roots.push(root);
        await act(async () => root.render(
          <MemoryRouter initialEntries={["/trips"]}><App apiBaseUrl="https://api.test" sessionStorage={storage(true)} nativeApp={nativeApp} /><Navigator /></MemoryRouter>,
        ));
        return container;
      };

      it("forgets the selected tab when a 401 ends the session", async () => {
        const container = await renderApi();
        await act(async () => tabButton(container, "Finalizados")?.click());
        expect(getRememberedFilter()).toBe("finished");
        unauthorizedProfile = true;
        await act(async () => container.querySelector<HTMLElement>('a[href="/profile"]')?.click());
        expect(container.textContent).toContain("Iniciar sesión");
        expect(getRememberedFilter()).toBe("active");
      });

      it("opens the list in Activos after another account signs in", async () => {
        const container = await renderApi();
        await act(async () => tabButton(container, "Finalizados")?.click());
        expect(getRememberedFilter()).toBe("finished");
        await act(async () => navigateTo("/login"));
        await act(async () => {
          (container.querySelector("[name=email]") as HTMLInputElement).value = "b@example.test";
          (container.querySelector("[name=password]") as HTMLInputElement).value = "secret-pass";
          container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        });
        expect(getRememberedFilter()).toBe("active");
        expect(tabButton(container, "Activos")?.getAttribute("aria-selected")).toBe("true");
        expect(names(container)).toEqual(["Futuro"]);
      });
    });

    it("moves a Trip between tabs after its dates change and the list is loaded again on the way back", async () => {
      const list = vi.fn()
        .mockResolvedValueOnce({ ok: true, value: [dated(tripId, "Patagonia", "2099-01-09T10:00:00.000Z")] })
        .mockResolvedValue({ ok: true, value: [dated(tripId, "Patagonia", "2020-01-09T10:00:00.000Z")] });
      const container = await render("/trips", true, { list, get: async () => ({ ok: true, value: memberTrip }) }, undefined, adminMembers);
      expect(names(container)).toEqual(["Patagonia"]);
      await act(async () => container.querySelector<HTMLElement>(`a[href="/trips/${tripId}/itinerary"]`)?.click());
      await act(async () => container.querySelector<HTMLElement>(`.trip-shell-header a[href="/trips/${tripId}/config"]`)?.click());
      expect(container.textContent).toContain("Configuración del viaje");
      await act(async () => itineraryBackLink(container)?.click());
      await act(async () => backLink(container)?.click());
      expect(list).toHaveBeenCalledTimes(2);
      expect(names(container)).toEqual([]);
      await act(async () => tabButton(container, "Finalizados")?.click());
      expect(names(container)).toEqual(["Patagonia"]);
    });
  });
});

describe("App Trip routes: invitación por link", () => {
  it("conserva el texto y el código, y usa el panel y el contenedor de viajes", async () => {
    const joinByCode = vi.fn().mockResolvedValue({ ok: true, value: { tripId, joined: true } });
    const container = await render("/invite/VIAJE-X7K2", true, { joinByCode });
    expect(container.querySelector("h1")?.textContent).toBe("Unirse a un viaje");
    expect(container.querySelector("main.app-shell.trips-shell")).not.toBeNull();
    expect(container.querySelector("section.status-panel.invite-panel strong")?.textContent).toBe("VIAJE-X7K2");
    const confirm = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Confirmar unión");
    expect(confirm).toBeDefined();
    expect(joinByCode).not.toHaveBeenCalled();
    await act(async () => confirm?.click());
    expect(joinByCode).toHaveBeenCalledWith("VIAJE-X7K2");
    expect(container.textContent).toContain("Te uniste al viaje.");
  });
});

describe("Invitación por código: el timeout se distingue de la conexión caída (T150)", () => {
  const alertText = (container: HTMLElement) => container.querySelector('[role="alert"]')?.textContent ?? "";
  const confirmJoin = (container: HTMLElement) =>
    act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Confirmar unión")?.click());

  it("muestra el texto del timeout y conserva el reintento", async () => {
    const joinByCode = vi.fn().mockResolvedValue({ ok: false, error: { kind: "network", code: "TimeoutError" } });
    const container = await render("/invite/VIAJE-X7K2", true, { joinByCode });
    await confirmJoin(container);
    expect(alertText(container)).toBe("La conexión tardó demasiado. Intentá nuevamente.");
    expect(Array.from(container.querySelectorAll("button")).some((button) => button.textContent === "Confirmar unión")).toBe(true);
  });

  it("conserva el texto de siempre con la conexión caída", async () => {
    const joinByCode = vi.fn().mockResolvedValue({ ok: false, error: { kind: "network", code: "NetworkError" } });
    const container = await render("/invite/VIAJE-X7K2", true, { joinByCode });
    await confirmJoin(container);
    expect(alertText(container)).toBe("No pudimos confirmar la unión. Intentá nuevamente.");
  });

  it("conserva el texto del código inválido", async () => {
    const joinByCode = vi.fn().mockResolvedValue({ ok: false, error: { kind: "not-found" } });
    const container = await render("/invite/VIAJE-X7K2", true, { joinByCode });
    await confirmJoin(container);
    expect(alertText(container)).toBe("El código de invitación no es válido.");
  });
});
