import { List, ListItem } from "../components/index.js";
import { ExpenseLines } from "./ExpenseLines.js";
import { formatExpenseAmount, formatLocalDate, totalsOf } from "./expense-format.js";
import { authorLabel, type PhotoPeople } from "./photo-people.js";
import { PostLink } from "./post-navigation.js";
import { expenseAnchor } from "./post-origin.js";
import { tripExpensePosts, type PostWithExpense } from "./trip-expense-posts.js";
import type { TripItineraryResponse } from "./trip-itinerary-api.js";

const line = (text: string | null | undefined) => text?.replace(/\s+/g, " ").trim() || undefined;

/** How much the Trip spent, by currency. */
export function TripExpenseTotals({ itinerary }: { itinerary: TripItineraryResponse }) {
  return <section className="activity-detail trip-expenses" aria-labelledby="trip-expenses-total">
    <h2 id="trip-expenses-total">Total gastado</h2>
    <ExpenseLines totals={totalsOf(tripExpensePosts(itinerary))} />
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
