// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateField, DateTimeField, TimeField } from "./DateField.js";
import { dateProblem, nextDateValue, settledDateValue, timeProblem } from "./date-text.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => { await act(async () => roots.splice(0).forEach((root) => root.unmount())); document.body.replaceChildren(); });

async function mount(Field: typeof DateField, initial = "", error?: string) {
  const changed = vi.fn();
  function Host() {
    const [value, setValue] = useState(initial);
    return <Field label="Salida" name="when" value={value} error={error} onChange={(next) => { changed(next); setValue(next); }} />;
  }
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<Host />));
  return { container, changed, input: container.querySelector<HTMLInputElement>('[name="when"]')! };
}
const write = (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
/** One character at a time, over what the field shows. */
const type = async (input: HTMLInputElement, text: string) => { for (const char of text) await write(input, input.value + char); };
const leave = (input: HTMLInputElement) => act(async () => { input.focus(); input.blur(); });
const DateTime = (props: Parameters<typeof DateField>[0]) => <DateTimeField {...props} timeLabel="Hora de salida" />;

describe("DateField", () => {
  it("shows day, month and year without depending on the browser language", async () => {
    const { input } = await mount(DateField, "2027-01-24");
    expect(input.type).toBe("text");
    expect(input.value).toBe("24/01/2027");
    expect(input.placeholder).toBe("dd/mm/aaaa");
  });
  it.each(["24012027", "24/01/2027", "24-01-2027"])("types %s as the 24th of January", async (text) => {
    const { input, changed } = await mount(DateField);
    await type(input, text);
    expect(input.value).toBe("24/01/2027");
    expect(changed).toHaveBeenLastCalledWith("2027-01-24");
  });
  it("completes a short date when leaving the field", async () => {
    const { input, changed } = await mount(DateField);
    await type(input, "5/1/27");
    expect(input.value).toBe("05/01/27");
    await leave(input);
    expect(input.value).toBe("05/01/2027");
    expect(changed).toHaveBeenLastCalledWith("2027-01-05");
  });
  it("can be erased to the end, separators included", async () => {
    const { input, changed } = await mount(DateField, "2027-01-24");
    while (input.value) await write(input, input.value.slice(0, -1));
    expect(changed).toHaveBeenLastCalledWith("");
  });
  it("lets the day of a full date be corrected in place", async () => {
    const { input, changed } = await mount(DateField, "2027-01-24");
    for (const step of ["2/01/2027", "/01/2027", "1/01/2027", "15/01/2027"]) { await write(input, step); expect(input.value).toBe(step); }
    expect(changed).toHaveBeenLastCalledWith("2027-01-15");
  });
  it("keeps an impossible date as typed, so it can be explained", async () => {
    const { input, changed } = await mount(DateField);
    await type(input, "30022027");
    await leave(input);
    expect(input.value).toBe("30/02/2027");
    expect(changed).toHaveBeenLastCalledWith("30/02/2027");
  });
  it("opens the calendar of the device and takes the day chosen there", async () => {
    const { container, input, changed } = await mount(DateField, "2027-01-24");
    const native = container.querySelector<HTMLInputElement>('input[type="date"]')!;
    const showPicker = vi.fn(); native.showPicker = showPicker;
    expect(native.value).toBe("2027-01-24");
    expect(native.name).toBe("");
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Abrir el calendario"]')!.click());
    expect(showPicker).toHaveBeenCalledOnce();
    await write(native, "2027-02-28");
    expect(changed).toHaveBeenLastCalledWith("2027-02-28");
    expect(input.value).toBe("28/02/2027");
  });
});

describe("TimeField", () => {
  it("uses 24 hours and places the separator alone", async () => {
    const { input, changed } = await mount(TimeField);
    await type(input, "1430");
    expect(changed).toHaveBeenLastCalledWith("14:30");
  });
  it("completes a lone hour when leaving the field", async () => {
    const { input } = await mount(TimeField);
    await type(input, "9");
    await leave(input);
    expect(input.value).toBe("09:00");
  });
});

describe("DateTimeField", () => {
  it("joins both halves and names each one", async () => {
    const { container, input, changed } = await mount(DateTime);
    await type(input, "24012027");
    await type(container.querySelector<HTMLInputElement>('[name="when-time"]')!, "0200");
    expect(changed).toHaveBeenLastCalledWith("2027-01-24T02:00");
    expect(container.querySelector("label")?.htmlFor).toBe(input.id);
    expect(container.querySelector('[name="when-time"]')?.getAttribute("aria-label")).toBe("Hora de salida");
  });
  it.each([["30/02/2027T04:00", "true", "false"], ["2027-01-24T", "false", "true"], ["2027-01-24T04:00", "true", "true"]])("marks what is wrong in %s", async (value, date, time) => {
    const { container, input } = await mount(DateTime, value, "Revisar");
    expect(input.getAttribute("aria-invalid")).toBe(date);
    expect(container.querySelector('[name="when-time"]')!.getAttribute("aria-invalid")).toBe(time);
  });
});

describe("date and time problems", () => {
  it.each([
    ["", "Ingresá la fecha."], ["24/01", "Completá la fecha con día, mes y año."], ["30/02/2027", "Febrero de 2027 tiene 28 días."], ["30/02/2028", "Febrero de 2028 tiene 29 días."],
    ["31/04/2027", "Abril de 2027 tiene 30 días."], ["01/24/2027", "El mes va del 01 al 12. Primero va el día y después el mes."], ["24/01/0027", "Revisá el año."], ["00/01/2027", "Revisá el día."],
    ["2027-01-24", undefined], ["2028-02-29", undefined],
  ])("%s → %s", (value, message) => expect(dateProblem(value)).toBe(message));
  it.each([["", "Ingresá la hora."], ["14:3", "Completá la hora con horas y minutos."], ["25:00", "La hora va de 00:00 a 23:59."], ["23:59", undefined]])("%s → %s", (value, message) => expect(timeProblem(value)).toBe(message));
  it("accepts the machine form when pasted and ignores letters", () => {
    expect(nextDateValue("2027-01-24", "")).toBe("2027-01-24");
    expect(nextDateValue("abc", "")).toBe("");
    expect(settledDateValue("24/01")).toBe("24/01");
  });
});
