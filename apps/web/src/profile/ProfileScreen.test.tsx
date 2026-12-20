// @vitest-environment jsdom

import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProfileScreen } from "./ProfileScreen.js";
import { initials } from "./display-name.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
const profile = { name: "Nico", email: "nico@example.test", avatar: null };

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  document.body.replaceChildren();
});

const render = async (auth: ComponentProps<typeof ProfileScreen>["auth"], onLocalLogout?: () => Promise<void>) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(<MemoryRouter><ProfileScreen auth={auth} {...(onLocalLogout ? { onLocalLogout } : {})} /></MemoryRouter>));
  return container;
};

const submit = async (container: HTMLElement) => {
  await act(async () => {
    container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};

describe("ProfileScreen", () => {
  it("loads and displays the authenticated profile", async () => {
    const container = await render({ getProfile: vi.fn().mockResolvedValue({ ok: true, value: profile }) });

    expect((container.querySelector('[name="name"]') as HTMLInputElement).value).toBe("Nico");
    expect(container.textContent).toContain("nico@example.test");
  });

  it("saves the name, reloads visible data and reports success", async () => {
    const getProfile = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: profile })
      .mockResolvedValueOnce({ ok: true, value: { ...profile, name: "Nicolás" } });
    const updateProfile = vi.fn().mockResolvedValue({ ok: true, value: { ...profile, name: "Nicolás" } });
    const container = await render({ getProfile, updateProfile });
    const input = container.querySelector('[name="name"]') as HTMLInputElement;

    await act(async () => {
      input.value = "Nicolás";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await submit(container);

    expect(updateProfile).toHaveBeenCalledWith({ name: "Nicolás" });
    expect(getProfile).toHaveBeenCalledTimes(2);
    expect((container.querySelector('[name="name"]') as HTMLInputElement).value).toBe("Nicolás");
    expect(container.querySelector('[role="status"]')?.textContent).toContain("guardado");
  });

  it("un timeout al guardar tiene su propio texto (T150)", async () => {
    const updateProfile = vi.fn().mockResolvedValue({ ok: false, error: { kind: "network", code: "TimeoutError" } });
    const container = await render({ getProfile: vi.fn().mockResolvedValue({ ok: true, value: profile }), updateProfile });
    await submit(container);

    expect(container.textContent).toContain("La conexión tardó demasiado. Intentá nuevamente.");
    expect(container.textContent).not.toContain("No pudimos guardar tu perfil");
  });

  it("una conexión caída al guardar conserva el texto de siempre (T150)", async () => {
    const updateProfile = vi.fn().mockResolvedValue({ ok: false, error: { kind: "network", code: "NetworkError" } });
    const container = await render({ getProfile: vi.fn().mockResolvedValue({ ok: true, value: profile }), updateProfile });
    await submit(container);

    expect(container.textContent).toContain("No pudimos guardar tu perfil. Intentá nuevamente.");
    expect(container.textContent).not.toContain("tardó demasiado");
  });

  it("shows a field error without saving an empty name", async () => {
    const updateProfile = vi.fn();
    const container = await render({ getProfile: vi.fn().mockResolvedValue({ ok: true, value: profile }), updateProfile });
    const input = container.querySelector('[name="name"]') as HTMLInputElement;

    await act(async () => {
      input.value = "   ";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await submit(container);

    expect(updateProfile).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Ingresá tu nombre");
  });

  it("keeps the previous profile and reports a failed save", async () => {
    const container = await render({
      getProfile: vi.fn().mockResolvedValue({ ok: true, value: profile }),
      updateProfile: vi.fn().mockResolvedValue({ ok: false, error: { kind: "network" } }),
    });
    await submit(container);

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("No pudimos guardar");
  });

  it("shows an error and a retry action when loading fails", async () => {
    const getProfile = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: { kind: "network" } })
      .mockResolvedValueOnce({ ok: true, value: profile });
    const container = await render({ getProfile });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("No pudimos cargar");
    await act(async () => {
      [...container.querySelectorAll("button")].find((button) => button.textContent === "Reintentar")?.click();
    });
    expect(getProfile).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("nico@example.test");
  });

  it("un timeout al cargar el perfil tiene su propio texto (T150)", async () => {
    const getProfile = vi.fn().mockResolvedValue({ ok: false, error: { kind: "network", code: "TimeoutError" } });
    const container = await render({ getProfile });

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("La conexión tardó demasiado. Intentá nuevamente.");
    expect(container.textContent).not.toContain("No pudimos cargar tu perfil");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Reintentar")).toBe(true);
  });

  it("una conexión caída al cargar el perfil conserva el texto de siempre (T150)", async () => {
    const getProfile = vi.fn().mockResolvedValue({ ok: false, error: { kind: "network", code: "NetworkError" } });
    const container = await render({ getProfile });

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("No pudimos cargar tu perfil.");
    expect(container.textContent).not.toContain("tardó demasiado");
  });

  it("displays an existing avatar through its temporary view URL", async () => {
    const container = await render({
      getProfile: vi.fn().mockResolvedValue({ ok: true, value: { ...profile, avatar: "avatars/user/old.jpg" } }),
      getAvatarUrl: vi.fn().mockResolvedValue({ ok: true, value: { url: "https://s3.example.test/old" } }),
    });

    expect(container.querySelector("img")?.src).toBe("https://s3.example.test/old");
  });

  it("uploads a selected photo before saving its key and refreshes the visible avatar", async () => {
    const getProfile = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: profile })
      .mockResolvedValueOnce({ ok: true, value: { ...profile, avatar: "avatars/user/new.jpg" } });
    const uploadAvatar = vi.fn().mockResolvedValue({ ok: true, value: { avatar: "avatars/user/new.jpg" } });
    const updateProfile = vi.fn().mockResolvedValue({ ok: true, value: { ...profile, avatar: "avatars/user/new.jpg" } });
    const getAvatarUrl = vi.fn().mockResolvedValue({ ok: true, value: { url: "https://s3.example.test/new" } });
    const container = await render({ getProfile, uploadAvatar, updateProfile, getAvatarUrl });
    const file = new File(["image"], "new.jpg", { type: "image/jpeg" });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    await act(async () => {
      Object.defineProperty(input, "files", { configurable: true, value: [file] });
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await submit(container);

    expect(uploadAvatar).toHaveBeenCalledWith(file);
    expect(updateProfile).toHaveBeenCalledWith({ name: "Nico", avatar: "avatars/user/new.jpg" });
    expect(getProfile).toHaveBeenCalledTimes(2);
    expect(container.querySelector("img")?.src).toBe("https://s3.example.test/new");
  });

  it("does not update the profile if the photo upload fails", async () => {
    const updateProfile = vi.fn();
    const container = await render({
      getProfile: vi.fn().mockResolvedValue({ ok: true, value: profile }),
      uploadAvatar: vi.fn().mockResolvedValue({ ok: false, error: { kind: "network" } }),
      updateProfile,
    });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      Object.defineProperty(input, "files", { configurable: true, value: [new File(["image"], "new.jpg", { type: "image/jpeg" })] });
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await submit(container);

    expect(updateProfile).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("No pudimos guardar");
  });

  it("loads a profile without a name, leaves the field empty and allows saving a name", async () => {
    const nameless = { ...profile, name: null };
    const getProfile = vi.fn().mockResolvedValue({ ok: true, value: nameless });
    const updateProfile = vi.fn().mockResolvedValue({ ok: true, value: profile });
    const container = await render({ getProfile, updateProfile });
    const input = container.querySelector('[name="name"]') as HTMLInputElement;

    expect(input.value).toBe("");
    expect(container.textContent).toContain("Todavía no cargaste tu nombre");
    expect(container.textContent).toContain("nico@example.test");
    await submit(container);
    expect(updateProfile).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Ingresá tu nombre.");

    await act(async () => {
      input.value = "Nico";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await submit(container);
    expect(updateProfile).toHaveBeenCalledWith({ name: "Nico" });
  });
  it("resumen: iniciales con nombre accesible cuando no hay foto, nombre y email visibles", async () => {
    const container = await render({ getProfile: vi.fn().mockResolvedValue({ ok: true, value: { ...profile, name: "Nico Pérez" } }) });
    const summary = container.querySelector(".profile-summary")!;
    const avatar = summary.querySelector(".profile-avatar")!;

    expect(avatar.textContent).toBe("NP");
    expect(avatar.getAttribute("role")).toBe("img");
    expect(avatar.getAttribute("aria-label")).toBe("Sin foto de perfil");
    expect(summary.textContent).toContain("Nico Pérez");
    expect(summary.textContent).toContain("nico@example.test");
  });

  it("resumen: con foto usa una imagen con texto alternativo y sin iniciales", async () => {
    const container = await render({
      getProfile: vi.fn().mockResolvedValue({ ok: true, value: { ...profile, avatar: "avatars/user/old.jpg" } }),
      getAvatarUrl: vi.fn().mockResolvedValue({ ok: true, value: { url: "https://s3.example.test/old" } }),
    });
    const image = container.querySelector(".profile-summary img.profile-avatar");

    expect(image?.getAttribute("alt")).toBe("Foto de perfil");
    expect(container.querySelector(".profile-avatar--empty")).toBeNull();
  });

  it("rechaza una foto de tipo inválido o de más de 5 MB con el mismo texto y sin guardar", async () => {
    const updateProfile = vi.fn();
    const container = await render({ getProfile: vi.fn().mockResolvedValue({ ok: true, value: profile }), updateProfile });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const pick = async (file: File) => act(async () => {
      Object.defineProperty(input, "files", { configurable: true, value: [file] });
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await pick(new File(["x"], "a.gif", { type: "image/gif" }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Elegí una imagen JPG, PNG o WebP.");
    await pick(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "a.jpg", { type: "image/jpeg" }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("La foto debe pesar menos de 5 MB.");
    await submit(container);
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("no repite la salida a los viajes (la da la barra principal) ni incluye copy de estudio ni funciones futuras", async () => {
    const container = await render({ getProfile: vi.fn().mockResolvedValue({ ok: true, value: profile }) });

    expect(container.querySelector('a[href="/trips"]')).toBeNull();
    expect(container.textContent).not.toMatch(/estudio|próximamente|futur/i);
  });

  it("initials: dos letras con nombre completo, una con un nombre y ninguna sin nombre", () => {
    expect(initials("nico pérez gómez")).toBe("NP");
    expect(initials("Nico")).toBe("N");
    expect(initials(null)).toBe("");
    expect(initials("  ")).toBe("");
  });
});

describe("ProfileScreen: logout guard", () => {
  const api = () => ({ getProfile: vi.fn().mockResolvedValue({ ok: true, value: profile }) });
  const logoutButton = (container: HTMLElement) => Array.from(container.querySelectorAll("button")).find((item) => /^Cerrar sesión|^Cerrando sesión/.test(item.textContent ?? ""))!;
  const tap = async (element: Element) => { await act(async () => { element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); }); };

  it("ignores a second tap, shows the closing state without losing focus, and recovers when it finishes", async () => {
    let finish: () => void = () => undefined;
    const onLocalLogout = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const container = await render(api(), onLocalLogout);
    const button = logoutButton(container);
    button.focus();
    await tap(button);
    await tap(logoutButton(container));
    expect(onLocalLogout).toHaveBeenCalledTimes(1);
    const closing = logoutButton(container);
    expect(closing).toBe(button);
    expect(closing.textContent).toBe("Cerrando sesión…");
    expect(closing.getAttribute("aria-disabled")).toBe("true");
    expect(closing.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(closing);
    await act(async () => { finish(); });
    expect(logoutButton(container).textContent).toBe("Cerrar sesión");
    expect(logoutButton(container).hasAttribute("aria-disabled")).toBe(false);
    await tap(logoutButton(container));
    expect(onLocalLogout).toHaveBeenCalledTimes(2);
  });
  it("recovers when the logout rejects", async () => {
    const onLocalLogout = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined);
    const container = await render(api(), onLocalLogout);
    await tap(logoutButton(container));
    expect(logoutButton(container).textContent).toBe("Cerrar sesión");
  });
  it("offers it even when the profile could not be read", async () => {
    const onLocalLogout = vi.fn().mockResolvedValue(undefined);
    const container = await render({ getProfile: vi.fn().mockResolvedValue({ ok: false, error: { kind: "server" } }) }, onLocalLogout);
    await tap(logoutButton(container));
    expect(onLocalLogout).toHaveBeenCalledTimes(1);
  });
});
