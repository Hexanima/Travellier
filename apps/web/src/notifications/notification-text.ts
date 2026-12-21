import { noticeBodyLines, noticeHeadline, type NoticeEvent } from "app-domain";
import type { TripNotification } from "./trip-notification-api.js";
import type { NoticeContext } from "./use-notice-context.js";

/**
 * Texts of the notices, built in the client: the backend sends ids and dates only. With the context of the Trip (read with the permissions of
 * the person) the headline says who did what; without it, or for someone no longer in the Trip, the generic text shared with the push stays.
 */
export type NoticeText = {
  headline: string;
  lines: string[];
  /** Every incompatible plan of an unlinked participation, each one openable by its id (the screen builds the link). */
  incompatible: { activityId: string; text: string }[];
  /** Only for an unlinked participation: the action goes to the itinerary and the note makes clear that reading changes nothing. */
  decision?: { action: "Revisar y decidir"; note: "El aviso no cambia tu respuesta." };
};

/** The zone is injectable; by default it is the device's. */
export const formatNoticeTime = (iso: string, timeZone?: string): string =>
  new Intl.DateTimeFormat("es-AR", { ...(timeZone ? { timeZone } : {}), day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
const clock = (iso: string, timeZone?: string): string =>
  new Intl.DateTimeFormat("es-AR", { ...(timeZone ? { timeZone } : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

export const formatDuration = (minutes: number): string => {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours > 0 ? `${hours} h` : "", rest > 0 ? `${rest} min` : ""].filter(Boolean).join(" ");
};

/** Headline and lines without a time come from the single text contract of `app-domain` (shared with the push); lines with a time are built here. */
const shared = (notification: TripNotification) => {
  const event = { type: notification.type, payload: notification.payload } as unknown as NoticeEvent;
  return { headline: noticeHeadline(event), lines: noticeBodyLines(event) };
};

const known = (context: NoticeContext | undefined, userId: string): string | undefined => {
  if (!context?.people?.loaded) return undefined;
  if (userId === context.people.currentUserId) return "Vos";
  return context.people.names.get(userId) || undefined;
};
const quoted = (text: string | undefined, max = 80): string | undefined => {
  const clean = text?.replace(/\s+/g, " ").trim();
  return clean ? `«${clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean}»` : undefined;
};
/** The personal headline, or undefined when what it would name is not known. */
const personalHeadline = (notification: TripNotification, context: NoticeContext | undefined): string | undefined => {
  const activity = (id: string) => quoted(context?.activities?.get(id)) ?? "una actividad";
  switch (notification.type) {
    case "post.created": { const who = known(context, notification.payload.actorId); return who && `${who} publicó un recuerdo`; }
    case "comment.created": { const who = known(context, notification.payload.actorId); return who && `${who} comentó un recuerdo`; }
    case "activity.created": { const who = known(context, notification.payload.actorId); return who && `${who} creó ${activity(notification.payload.activityId)}`; }
    case "activity.updated": { const who = known(context, notification.payload.actorId); return who && `${who} cambió ${activity(notification.payload.activityId)}`; }
    case "member.joined": { const who = known(context, notification.payload.userId); return who && `${who} se sumó al viaje`; }
    default: return undefined;
  }
};

export const describeNotification = (notification: TripNotification, timeZone?: string, context?: NoticeContext): NoticeText => {
  const common = shared(notification);
  const headline = personalHeadline(notification, context) ?? common.headline;
  const about = notification.type === "post.created" || notification.type === "comment.created" ? quoted(context?.posts?.get(notification.payload.postId))
    : notification.type === "activity.participant_unlinked" ? quoted(context?.activities?.get(notification.payload.activityId)) : undefined;
  const lines = about ? [about, ...common.lines] : common.lines;
  switch (notification.type) {
    case "activity.created":
      return { headline, incompatible: [], lines: [`Empieza el ${formatNoticeTime(notification.payload.scheduledAt, timeZone)}.`, ...lines] };
    case "activity.participant_unlinked": {
      const { newInterval, incompatibleActivities } = notification.payload;
      const title = (id: string) => { const found = quoted(context?.activities?.get(id)); return found ? `${found}: ` : ""; };
      return {
        headline,
        lines: [...(about ? [about] : []), `Nuevo horario: ${formatNoticeTime(newInterval.startsAt, timeZone)}${newInterval.endsAt !== null ? ` – ${clock(newInterval.endsAt, timeZone)}` : ""}.`, ...common.lines],
        incompatible: incompatibleActivities.map((plan) => ({ activityId: plan.activityId,
          text: `${title(plan.activityId)}${plan.reason === "overlap" ? "Se superpone" : "Mismo horario"}: ${formatNoticeTime(plan.scheduledAt, timeZone)}${plan.durationMinutes !== null ? ` (${formatDuration(plan.durationMinutes)})` : ""}` })),
        decision: { action: "Revisar y decidir", note: "El aviso no cambia tu respuesta." },
      };
    }
    default:
      return { headline, lines, incompatible: [] };
  }
};
