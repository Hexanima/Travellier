import { useRef } from "react";
import { Icon } from "./Icon.js";
import { FieldLayout, type BaseFieldProps } from "./FormField.js";
import { dateProblem, dateText, isDate, joinDateTime, nextDateValue, nextTimeValue, settledDateValue, settledTimeValue, splitDateTime, timeProblem } from "./date-text.js";

interface ControlProps {
  "aria-describedby"?: string;
  "aria-invalid": boolean;
  "aria-label"?: string;
  disabled: boolean;
  id?: string;
  name: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
}

/** The text is ours because a native date input follows the language of the browser (month first in English). Its calendar is kept. */
function DateControl({ value, onChange, calendarLabel, ...props }: ControlProps & { calendarLabel: string }) {
  const calendar = useRef<HTMLInputElement>(null);
  const open = () => {
    const native = calendar.current;
    if (!native) return;
    try { native.showPicker(); } catch { native.focus(); native.click(); }
  };
  return <div className="ui-date-control">
    <input {...props} className="ui-control" type="text" inputMode="numeric" autoComplete="off" placeholder="dd/mm/aaaa"
      value={dateText(value)} onChange={(event) => onChange(nextDateValue(event.target.value, value))}
      onBlur={() => { const settled = settledDateValue(value); if (settled !== value) onChange(settled); }} />
    <input ref={calendar} className="ui-date-control__native" type="date" tabIndex={-1} aria-hidden="true" disabled={props.disabled}
      value={isDate(value) ? value : ""} onChange={(event) => { if (event.target.value) onChange(event.target.value); }} />
    <button className="ui-date-control__open" type="button" disabled={props.disabled} aria-label={calendarLabel} onClick={open}>
      <Icon name="calendar" />
    </button>
  </div>;
}

/** Always 24 hours, as the rest of the app. */
function TimeControl({ value, onChange, ...props }: ControlProps) {
  return <input {...props} className="ui-control" type="text" inputMode="numeric" autoComplete="off" placeholder="hh:mm"
    value={value} onChange={(event) => onChange(nextTimeValue(event.target.value, value))}
    onBlur={() => { const settled = settledTimeValue(value); if (settled !== value) onChange(settled); }} />;
}

export interface DateFieldProps extends BaseFieldProps { name: string; required?: boolean; value: string; onChange: (value: string) => void }

export function DateField({ name, required, value, onChange, ...layout }: DateFieldProps) {
  return <FieldLayout {...layout}>{(control) => <DateControl {...control} name={name} required={required} value={value} onChange={onChange} calendarLabel="Abrir el calendario" />}</FieldLayout>;
}

export function TimeField({ name, required, value, onChange, ...layout }: DateFieldProps) {
  return <FieldLayout {...layout}>{(control) => <TimeControl {...control} name={name} required={required} value={value} onChange={onChange} />}</FieldLayout>;
}

export interface DateTimeFieldProps extends DateFieldProps { timeLabel: string }

/** One label and one error for both halves; the time is named «<name>-time». */
export function DateTimeField({ name, required, value, onChange, timeLabel, ...layout }: DateTimeFieldProps) {
  const { date, time } = splitDateTime(value);
  // The half that is wrong is marked; when both are valid on their own, the moment is what is wrong.
  const wrongDate = dateProblem(date) !== undefined, wrongTime = timeProblem(time) !== undefined, failed = Boolean(layout.error);
  return <FieldLayout {...layout}>{(control) => <div className="ui-date-time">
    <DateControl {...control} aria-invalid={failed && (wrongDate || !wrongTime)} name={name} required={required} value={date} onChange={(next) => onChange(joinDateTime(next, time))} calendarLabel="Abrir el calendario" />
    <TimeControl {...control} id={undefined} aria-label={timeLabel} aria-invalid={failed && (wrongTime || !wrongDate)} name={`${name}-time`} required={required} value={time} onChange={(next) => onChange(joinDateTime(date, next))} />
  </div>}</FieldLayout>;
}
