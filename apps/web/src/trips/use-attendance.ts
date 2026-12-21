import { useCallback, useEffect, useRef, useState } from "react";
import { sameValue } from "./same-value.js";
import { useTripRefreshLoader, type RefreshOutcome } from "./trip-refresh.js";
import type { TripParticipationApi } from "./trip-participation-api.js";

export type Attendance = ReadonlyMap<string, readonly string[]>;

/**
 * Who goes to each activity of the Trip. It is a complement: a failure keeps what was known (nothing at first) and never shows an error.
 * `undefined` means it is not known yet, which is different from nobody going.
 */
export function useAttendance(tripId: string | undefined, api: TripParticipationApi | undefined, version: unknown): Attendance | undefined {
  const [attendance, setAttendance] = useState<Attendance>();
  const request = useRef(0);
  const read = api?.attendance;
  const reload = useCallback(async (): Promise<RefreshOutcome> => {
    if (!tripId || !read) return { status: "ok" };
    const mine = ++request.current;
    try {
      const result = await read(tripId);
      if (!result.ok) return { status: "error" };
      if (mine !== request.current) return { status: "ok" };
      const next = new Map(result.value.map(({ activityId, userIds }) => [activityId, userIds] as const));
      setAttendance((current) => current && sameValue([...current], [...next]) ? current : next);
      return { status: "ok" };
    } catch { return { status: "error" }; }
  }, [tripId, read]);
  useEffect(() => { void reload(); return () => { request.current += 1; }; }, [reload, version]);
  // The others answer too: it follows the common refresh of the Trip.
  useTripRefreshLoader("attendance", reload);
  return attendance;
}
