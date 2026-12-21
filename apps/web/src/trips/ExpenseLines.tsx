import { formatCents, type ExpenseTotals } from "./expense-format.js";

const plural = (count: number, one: string, many: string) => count === 1 ? `1 ${one}` : `${count} ${many}`;

/** One line per currency, never summed across them. What cannot be summed is counted apart. */
export function ExpenseLines({ totals, empty }: { totals: ExpenseTotals; empty?: string }) {
  return <>
    {totals.byCurrency.map((entry) => <p className="itinerary-expense-total" key={entry.currency} data-expense-currency={entry.currency}>
      <strong>{formatCents(entry.totalCents, entry.currency)}</strong> · <span>{plural(entry.expenseCount, "gasto", "gastos")}</span></p>)}
    {totals.withoutCurrency.expenseCount > 0 ? <p className="itinerary-expense-total itinerary-expense-total--no-currency">
      {plural(totals.withoutCurrency.expenseCount, "gasto sin moneda indicada", "gastos sin moneda indicada")} (no se suman)</p> : null}
    {totals.invalidAmount.expenseCount > 0 ? <p className="itinerary-expense-total itinerary-expense-total--no-currency">
      {plural(totals.invalidAmount.expenseCount, "gasto con importe no válido", "gastos con importe no válido")} (no se suman)</p> : null}
    {totals.expenseCount === 0 && empty ? <p>{empty}</p> : null}
  </>;
}
