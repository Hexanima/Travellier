import { expenseCurrencies, type ExpenseCurrency } from "./expense-draft.js";
import type { ExpenseTotals } from "./expense-format.js";

export type TripTotal = { currency: ExpenseCurrency; totalCents: number; expensesCents: number; transportCents: number };
/**
 * What the whole group spends, by currency and never converted: every expense plus each transport for everyone, since the group travels together.
 * `travelers` is undefined when the members could not be read: then the transport is left out, and the screen has to say so.
 */
export const tripTotals = (expenses: ExpenseTotals, transport: readonly { currency: ExpenseCurrency; totalCents: number }[], travelers: number | undefined): TripTotal[] =>
  expenseCurrencies.flatMap((currency) => {
    const expensesCents = expenses.byCurrency.find((entry) => entry.currency === currency)?.totalCents ?? 0;
    const transportCents = (transport.find((entry) => entry.currency === currency)?.totalCents ?? 0) * (travelers ?? 0);
    return expensesCents + transportCents > 0 ? [{ currency, expensesCents, transportCents, totalCents: expensesCents + transportCents }] : [];
  });
