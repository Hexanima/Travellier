import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Icon, type IconName } from "../components/index.js";
import { markSeen, seenUntil } from "../notifications/seen-notices.js";
import type { TripNotificationApi } from "../notifications/trip-notification-api.js";
import { useTripRefresh } from "../trips/use-trip-refresh.js";
import { hasBottomNav } from "./bottom-nav-places.js";
import "./bottom-nav.css";

const places: readonly { to: string; label: string; icon: IconName }[] = [
  { to: "/trips", label: "Viajes", icon: "suitcase" }, { to: "/notifications", label: "Avisos", icon: "bell" }, { to: "/profile", label: "Perfil", icon: "user" },
];

/**
 * Barra principal. El punto de «Avisos» compara el aviso más nuevo con el último que esta cuenta vio en este dispositivo; abrir los avisos
 * lo apaga. Leerlos no cambia ninguna respuesta ni la marca «Modificado».
 */
export function BottomNav({ notifications, account }: { notifications: Pick<TripNotificationApi, "list">; account?: string }) {
  const { pathname } = useLocation();
  const [latest, setLatest] = useState<string>();
  const request = useRef(0);
  const check = useCallback(async () => {
    if (!account) return;
    const mine = ++request.current;
    try {
      const result = await notifications.list({ limit: 1 });
      if (mine === request.current && result.ok) setLatest(result.value.notifications[0]?.createdAt);
    } catch { /* el punto es un complemento */ }
  }, [notifications, account]);
  useEffect(() => { void check(); return () => { request.current += 1; }; }, [check, pathname]);
  useTripRefresh(check);
  const reading = pathname === "/notifications";
  useEffect(() => { if (reading && account && latest) markSeen(account, latest); }, [reading, account, latest]);
  if (!hasBottomNav(pathname)) return null;
  const unread = !reading && account !== undefined && latest !== undefined && latest > (seenUntil(account) ?? "");
  return <nav className="bottom-nav" aria-label="Principal">
    {places.map(({ to, label, icon }) => <NavLink key={to} to={to} end className="bottom-nav__item">
      <span className="bottom-nav__icon"><Icon name={icon} />{to === "/notifications" && unread ? <span className="bottom-nav__dot" /> : null}</span>
      <span>{label}{to === "/notifications" && unread ? <span className="ui-visually-hidden"> (hay nuevos)</span> : null}</span>
    </NavLink>)}
  </nav>;
}
