import { expenseCurrencies, type ExpenseCurrency } from "./expense-draft.js";
import { lodgingTotalCents } from "app-domain";
import type { ExpenseTotals } from "./expense-format.js";
import type { LodgingSummary } from "./trip-lodging-api.js";

export type TripTotal = { currency: ExpenseCurrency; totalCents: number; expensesCents: number; transportCents: number; lodgingCents: number };
/**
 * What the whole group spends, by currency and never converted: every expense, each place to stay and each transport for everyone, since the group travels together.
 * `travelers` is undefined when the members could not be read: then the transport is left out, and the screen has to say so.
 */
export const tripTotals = (expenses: ExpenseTotals, transport: readonly { currency: ExpenseCurrency; totalCents: number }[], travelers: number | undefined,
  lodgings: readonly LodgingSummary[] = []): TripTotal[] =>
  expenseCurrencies.flatMap((currency) => {
    const expensesCents = expenses.byCurrency.find((entry) => entry.currency === currency)?.totalCents ?? 0;
    const transportCents = (transport.find((entry) => entry.currency === currency)?.totalCents ?? 0) * (travelers ?? 0);
    const lodgingCents = lodgings.reduce((sum, lodging) => sum + (lodging.currency === currency ? lodgingTotalCents(lodging) ?? 0 : 0), 0);
    const totalCents = expensesCents + transportCents + lodgingCents;
    return totalCents > 0 ? [{ currency, expensesCents, transportCents, lodgingCents, totalCents }] : [];
  });
