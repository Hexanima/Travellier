import { useEffect, useRef, useState } from "react";
import { loadPeople, type PhotoPeople } from "../trips/photo-people.js";
import type { TripItineraryApi } from "../trips/trip-itinerary-api.js";
import type { TripManagementApi } from "../trips/trip-management-api.js";
import type { TripMembersApi } from "../trips/trip-members-api.js";
import type { TripNotification } from "./trip-notification-api.js";

/** What the client already may see of each Trip, to say who did what. The notice itself keeps carrying only ids. */
export type NoticeContext = { trip?: string; people?: PhotoPeople; activities?: ReadonlyMap<string, string>; posts?: ReadonlyMap<string, string> };
export type NoticeSources = { trips?: Pick<TripManagementApi, "list">; members?: Pick<TripMembersApi, "list">; itinerary?: TripItineraryApi };

/** Reads each Trip of the listed notices once. Anything that cannot be read leaves the generic text: the notices never wait for it. */
export function useNoticeContext(items: readonly TripNotification[], { trips, members, itinerary }: NoticeSources): ReadonlyMap<string, NoticeContext> {
  const [contexts, setContexts] = useState<ReadonlyMap<string, NoticeContext>>(() => new Map());
  const asked = useRef(new Set<string>());
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const add = (tripId: string, part: NoticeContext) => { if (alive.current) setContexts((current) => new Map(current).set(tripId, { ...current.get(tripId), ...part })); };
    // Whoever was expelled can no longer read that Trip: its notice stays generic and nothing is asked.
    const pending = [...new Set(items.filter((item) => item.type !== "member.expelled").map((item) => item.tripId))].filter((tripId) => !asked.current.has(tripId));
    if (pending.length === 0) return;
    for (const tripId of pending) {
      asked.current.add(tripId);
      if (members) void loadPeople(members, tripId).then((people) => add(tripId, { people }));
      if (itinerary) void itinerary.get(tripId).then((result) => {
        if (!result.ok) return;
        add(tripId, { activities: new Map(result.value.activities.map((activity) => [activity.id, activity.title])),
          posts: new Map([...result.value.posts, ...result.value.unplacedPosts].flatMap((post) => post.description?.trim() ? [[post.id, post.description.trim()] as const] : [])) });
      }).catch(() => undefined);
    }
    if (trips) void trips.list().then((result) => { if (result.ok) for (const trip of result.value) if (pending.includes(trip.id)) add(trip.id, { trip: trip.name }); }).catch(() => undefined);
  }, [items, trips, members, itinerary]);
  return contexts;
}
