// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ActivityAttendance } from "./ActivityAttendance.js";
import type { PhotoPeople } from "./photo-people.js";
import { createTripParticipationApi } from "./trip-participation-api.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => { await act(async () => roots.splice(0).forEach((root) => root.unmount())); document.body.replaceChildren(); globalThis.localStorage?.clear(); });
const people = { names: new Map([["a", "Ana"], ["b", "Beto"], ["c", "Carla"], ["d", "Dani"]]), currentUserId: "a", loaded: true } as unknown as PhotoPeople;
const text = async (userIds: string[], detailed = false) => {
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<ActivityAttendance userIds={userIds} people={people} detailed={detailed} />));
  return container.textContent;
};

describe("ActivityAttendance", () => {
  it("nombra a quienes van, con la respuesta propia primero", async () => {
    expect(await text([])).toBe("Todavía no va nadie.");
    expect(await text(["a"])).toBe("Por ahora vas solo vos");
    expect(await text(["b"])).toBe("Va Beto");
    expect(await text(["b", "a"])).toBe("Van 2: Vos y Beto");
  });
  it("resume en la agenda y nombra a todos en el detalle", async () => {
    expect(await text(["d", "c", "b", "a"])).toBe("Van 4: Vos, Beto y 2 más");
    expect(await text(["d", "c", "b", "a"], true)).toBe("Van 4: Vos, Beto, Carla y Dani");
  });
});

describe("lectura de la asistencia", () => {
  const trip = "0123456789abcdef01234567", user = "0123456789abcdef01234568";
  const read = (value: unknown) => createTripParticipationApi({ get: async () => ({ ok: true, value }), put: async () => ({ ok: true, value: null }) } as never).attendance!(trip);
  it("acepta solo la forma esperada", async () => {
    expect(await read({ attendance: [{ activityId: trip, userIds: [user] }] })).toEqual({ ok: true, value: [{ activityId: trip, userIds: [user] }] });
    for (const bad of [null, {}, { attendance: [{ activityId: "x", userIds: [] }] }, { attendance: [{ activityId: trip, userIds: ["../x"] }] }]) expect((await read(bad)).ok).toBe(false);
  });
});
