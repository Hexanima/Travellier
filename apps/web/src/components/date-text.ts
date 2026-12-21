/**
 * Dates and times as the person types them: day/month/year and 24 hours, whatever the language of the browser.
 * A complete and valid text becomes the machine value («2027-01-24», «14:30»); anything else travels as typed,
 * so it is never lost and the form can say what is wrong with it.
 */
const monthNames = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const firstYear = 1900;
const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/;
const typedDate = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * Groups the digits as they are typed; a separator typed by hand closes the group («5/» → «05/»).
 * Other groups are not completed: someone correcting the day of a full date is still typing it.
 */
const group = (text: string, separator: string, sizes: readonly number[]): string => {
  if (!/\d/.test(text)) return "";
  const parts = text.replace(/[^\d]+/g, separator).split(separator).slice(0, sizes.length);
  const out: string[] = [];
  parts.forEach((part, index) => {
    const last = index === parts.length - 1;
    if (!last) {
      const closed = part !== "" && index === parts.length - 2 && parts[index + 1] === "";
      out.push(closed ? part.slice(0, sizes[index]).padStart(sizes[index]!, "0") : part.slice(0, sizes[index]));
      return;
    }
    let rest = part;
    for (let at = index; at < sizes.length; at += 1) {
      out.push(rest.slice(0, sizes[at]));
      if (rest.length < sizes[at]!) return;
      rest = rest.slice(sizes[at]);
    }
  });
  return out.join(separator);
};
/** While deleting nothing is completed: otherwise the separator would come back and could never be erased. */
const typed = (text: string, previous: string, separator: string, sizes: readonly number[]): string =>
  text.length < previous.length ? text.replace(new RegExp(`[^\\d${separator}]`, "g"), "") : group(text, separator, sizes);

/** Text to show for a value: the machine form is turned around, a text in progress stays as it is. */
export const dateText = (value: string): string => {
  const iso = isoDate.exec(value);
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : value;
};
const toDateValue = (text: string): string => {
  const parts = typedDate.exec(text);
  if (!parts) return text;
  const value = `${parts[3]}-${parts[2]}-${parts[1]}`;
  return isDate(value) ? value : text;
};
export const isDate = (value: string): boolean => {
  const iso = isoDate.exec(value);
  if (!iso) return false;
  const [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  return year >= firstYear && month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);
};
export const isTime = (value: string): boolean => clock.test(value);

/** Value after a keystroke (or a paste, which may bring the machine form). */
export const nextDateValue = (text: string, previous: string): string =>
  isDate(text.trim()) ? text.trim() : toDateValue(typed(text, dateText(previous), "/", [2, 2, 4]));
export const nextTimeValue = (text: string, previous: string): string => typed(text, previous, ":", [2, 2]);

/** On leaving the field: «5/1/27» is 05/01/2027 and «9» is 09:00. */
export const settledDateValue = (value: string): string => {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(value);
  return parts ? toDateValue(`${parts[1]!.padStart(2, "0")}/${parts[2]!.padStart(2, "0")}/${parts[3]!.length === 2 ? `20${parts[3]}` : parts[3]}`) : value;
};
export const settledTimeValue = (value: string): string => {
  const parts = /^(\d{1,2}):?(\d{2})?$/.exec(value);
  return parts ? `${parts[1]!.padStart(2, "0")}:${parts[2] ?? "00"}` : value;
};

/** What is wrong with a date, in words; nothing when it is valid. */
export const dateProblem = (value: string): string | undefined => {
  if (!value) return "Ingresá la fecha.";
  if (isDate(value)) return undefined;
  const parts = typedDate.exec(dateText(value));
  if (!parts) return "Completá la fecha con día, mes y año.";
  const [day, month, year] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  if (month < 1 || month > 12) return "El mes va del 01 al 12. Primero va el día y después el mes.";
  if (year < firstYear) return "Revisá el año.";
  return day < 1 ? "Revisá el día." : `${monthNames[month - 1]} de ${year} tiene ${daysIn(year, month)} días.`;
};
export const timeProblem = (value: string): string | undefined => {
  if (!value) return "Ingresá la hora.";
  if (isTime(value)) return undefined;
  return /^\d{2}:\d{2}$/.test(value) ? "La hora va de 00:00 a 23:59." : "Completá la hora con horas y minutos.";
};

/** Date and time together, as «2027-01-24T14:30»; each half may still be a text in progress. */
export const splitDateTime = (value: string): { date: string; time: string } => {
  const at = value.indexOf("T");
  return at < 0 ? { date: value, time: "" } : { date: value.slice(0, at), time: value.slice(at + 1) };
};
export const joinDateTime = (date: string, time: string): string => date || time ? `${date}T${time}` : "";
