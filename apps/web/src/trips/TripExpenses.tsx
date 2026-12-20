import { List, ListItem } from "../components/index.js";
import { ExpenseLines } from "./ExpenseLines.js";
import { formatCents, formatExpenseAmount, formatLocalDate, totalsOf } from "./expense-format.js";
import { authorLabel, type PhotoPeople } from "./photo-people.js";
import { PostLink } from "./post-navigation.js";
import { expenseAnchor } from "./post-origin.js";
import { tripExpensePosts, type PostWithExpense } from "./trip-expense-posts.js";
import type { TripItineraryResponse } from "./trip-itinerary-api.js";
import { tripTotals } from "./trip-total.js";
import { lodgingBreakdown, lodgingMissing, lodgingTotal } from "./lodging-view.js";

const line = (text: string | null | undefined) => text?.replace(/\s+/g, " ").trim() || undefined;

/** What the Trip costs to the whole group: expenses, places to stay and transport together, with the part of each one below. */
export function TripExpenseTotals({ itinerary, travelers }: { itinerary: TripItineraryResponse; travelers?: number }) {
  const expenses = totalsOf(tripExpensePosts(itinerary));
  const transport = itinerary.transportCostTotals.byCurrency;
  const totals = tripTotals(expenses, transport, travelers, itinerary.lodgings);
  const missingTransport = travelers === undefined && transport.length > 0;
  if (totals.length === 0 && expenses.expenseCount === 0 && !missingTransport) return null;
  return <section className="activity-detail trip-expenses" aria-labelledby="trip-expenses-total">
    <h2 id="trip-expenses-total">Total del viaje</h2>
    {totals.map(({ currency, totalCents, expensesCents, transportCents, lodgingCents }) => <div key={currency} data-trip-total={currency}>
      <p className="trip-total">{formatCents(totalCents, currency)}</p>
      <p className="itinerary-secondary">{[expensesCents > 0 ? `Gastos ${formatCents(expensesCents, currency)}` : "", lodgingCents > 0 ? `Estadía ${formatCents(lodgingCents, currency)}` : "", transportCents > 0 ? `Transporte ${formatCents(transportCents, currency)}` : ""].filter(Boolean).join(" · ")}</p>
    </div>)}
    {/* What cannot be added is said, never left out in silence. */}
    <ExpenseLines totals={{ ...expenses, byCurrency: [] }} />
    {missingTransport ? <p className="itinerary-secondary">Falta sumar el transporte: no pudimos leer cuántos integrantes son.</p> : null}
  </section>;
}

/** All of them, newest first, each one opening its memory. The date is the one of the expense: its activity, or the publication. */
export function TripExpenseList({ itinerary, people, tripId, timeZone }: { itinerary: TripItineraryResponse; people: PhotoPeople; tripId: string; timeZone: string }) {
  const dates = new Map(itinerary.expenses.map((row) => [row.postId, row.occurredAt]));
  const activities = new Map(itinerary.activities.map((activity) => [activity.id, activity.title]));
  const dateOf = (post: PostWithExpense) => dates.get(post.id) ?? post.createdAt;
  const rows = tripExpensePosts(itinerary).sort((a, b) => Date.parse(dateOf(b)) - Date.parse(dateOf(a)) || a.id.localeCompare(b.id));
  return <section className="activity-detail trip-expenses" aria-labelledby="trip-expenses-list">
    <h2 id="trip-expenses-list">Detalle</h2>
    <List className="itinerary-posts" aria-label="Gastos del viaje">
      {rows.map((post) => {
        const activity = post.context.rootActivityId ? activities.get(post.context.rootActivityId) : undefined;
        return <ListItem className="itinerary-nested-post" key={post.id} data-trip-expense={post.id} tabIndex={-1}>
          <PostLink className="trip-expense" tripId={tripId} postId={post.id} anchor={expenseAnchor(post.id)} label="balance">
            <span className="trip-expense__title">{line(post.expense.breakdown) ?? line(post.description) ?? "Gasto sin detalle"}</span>
            <strong className="trip-expense__amount">{formatExpenseAmount(post.expense)}</strong>
            <span className="itinerary-secondary">{authorLabel(people, post.authorId)} · <time dateTime={dateOf(post)}>{formatLocalDate(dateOf(post), timeZone)}</time>{activity ? ` · ${activity}` : ""}</span>
          </PostLink>
        </ListItem>;
      })}
    </List>
  </section>;
}

/** The places to stay that have a price, with how it is made up. */
export function TripLodgingCosts({ itinerary }: { itinerary: TripItineraryResponse }) {
  const places = (itinerary.lodgings ?? []).filter((lodging) => lodging.price !== null);
  const destinations = new Map(itinerary.destinations.map((destination) => [destination.id, destination.name]));
  if (places.length === 0) return null;
  return <section className="activity-detail trip-expenses" aria-labelledby="trip-lodging-costs">
    <h2 id="trip-lodging-costs">Estadía</h2>
    <List className="itinerary-posts" aria-label="Estadías del viaje">
      {places.map((lodging) => <ListItem className="itinerary-nested-post trip-expense" key={lodging.id} data-trip-lodging={lodging.id}>
        <span className="trip-expense__title">{lodging.name}</span><strong className="trip-expense__amount">{lodgingTotal(lodging) ?? "Sin total"}</strong>
        <span className="itinerary-secondary">{[destinations.get(lodging.destinationId), lodgingBreakdown(lodging), lodgingMissing(lodging)].filter(Boolean).join(" · ")}</span>
      </ListItem>)}
    </List>
  </section>;
}
