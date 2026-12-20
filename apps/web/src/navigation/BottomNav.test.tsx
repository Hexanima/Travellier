// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useNavigate, type NavigateFunction } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seenUntil } from "../notifications/seen-notices.js";
import { BottomNav } from "./BottomNav.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => { await act(async () => roots.splice(0).forEach((root) => root.unmount())); document.body.replaceChildren(); globalThis.localStorage?.clear(); });
let go: NavigateFunction = () => undefined;
function Spy() { go = useNavigate(); return null; }
const page = (createdAt?: string) => ({ ok: true, value: { notifications: createdAt ? [{ createdAt }] : [], nextCursor: null } });
async function render(path: string, list: ReturnType<typeof vi.fn>, account: string | undefined = "cuenta-a") {
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<MemoryRouter initialEntries={[path]}><Spy /><BottomNav notifications={{ list } as never} {...(account ? { account } : {})} /></MemoryRouter>));
  return container;
}
const notices = (container: HTMLElement) => container.querySelector('a[href="/notifications"]')!;

describe("BottomNav", () => {
  it("lleva a Viajes, Avisos y Perfil y marca dónde se está", async () => {
    const container = await render("/trips", vi.fn().mockResolvedValue(page()));
    expect(Array.from(container.querySelectorAll("a")).map((item) => [item.getAttribute("href"), item.textContent])).toEqual([["/trips", "Viajes"], ["/notifications", "Avisos"], ["/profile", "Perfil"]]);
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe("Viajes");
  });
  it("avisa que hay nuevos hasta que la persona abre los avisos, por cuenta", async () => {
    const list = vi.fn().mockResolvedValue(page("2026-12-20T10:00:00.000Z"));
    const container = await render("/trips", list);
    expect(notices(container).textContent).toContain("hay nuevos");
    await act(async () => go("/notifications"));
    expect(notices(container).textContent).toBe("Avisos");
    expect(seenUntil("cuenta-a")).toBe("2026-12-20T10:00:00.000Z");
    await act(async () => go("/trips"));
    expect(notices(container).textContent).toBe("Avisos");
    expect(notices(await render("/trips", list, "cuenta-b")).textContent).toContain("hay nuevos");
  });
  it("sin avisos o sin poder leerlos no muestra nada ni rompe la barra", async () => {
    expect(notices(await render("/trips", vi.fn().mockResolvedValue(page()))).textContent).toBe("Avisos");
    expect(notices(await render("/trips", vi.fn().mockRejectedValue(new Error("red")))).textContent).toBe("Avisos");
  });
});
