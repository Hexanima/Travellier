import type { ItineraryPostResponse, TripItineraryResponse } from "./trip-itinerary-api.js";

export type PostWithExpense = ItineraryPostResponse & { expense: NonNullable<ItineraryPostResponse["expense"]> };

/** Every expense of the Trip once, also the ones outside the itinerary days. */
export const tripExpensePosts = (itinerary: Pick<TripItineraryResponse, "posts" | "unplacedPosts">): PostWithExpense[] =>
  [...new Map([...itinerary.posts, ...itinerary.unplacedPosts].map((post) => [post.id, post])).values()]
    .filter((post): post is PostWithExpense => post.expense !== null);
