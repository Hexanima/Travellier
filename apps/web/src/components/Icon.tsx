/** Íconos de trazo, un solo peso para toda la app. Siempre decorativos: el nombre lo da el texto (visible u oculto) del control. */
const paths = {
  heart: "M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z",
  comment: "M4 5h16v11H10l-5 4v-4H4z",
  chain: "M9.5 14.5l5-5M11 7l1.6-1.6a4 4 0 0 1 5.9 5.6L17 12.6M13 17l-1.6 1.6A4 4 0 0 1 5.5 13L7 11.4",
  plus: "M12 5v14M5 12h14",
  pin: "M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  refresh: "M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6",
  settings: "M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM4 7h10M18 7h2M4 17h2M10 17h10",
  back: "M15 5l-7 7 7 7",
  forward: "M9 5l7 7-7 7",
  suitcase: "M8.5 7V4h7v3M4 7h16v13H4zM9 7v13M15 7v13",
  bell: "M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0",
  plane: "M10.5 13.5L3.5 11 5 9.5l6.5.5L16 5.5c1-1 2.7-1.4 3.3-.8.7.6.2 2.3-.8 3.3L14 12.5l.5 6.5L13 20.5zM10.5 13.5L7 17",
  bus: "M5 17V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v11zM5 11h14M8 17v2.5M16 17v2.5M8 14h.01M16 14h.01",
  car: "M4 16v-4l2-5.5h12L20 12v4zM4 12h16M7 16v2.5M17 16v2.5M7.5 14h.01M16.5 14h.01",
  route: "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6",
  bed: "M3.5 19V6M3.5 16h17M20.5 19v-5a3 3 0 0 0-3-3h-7v5M7 13a1.75 1.75 0 1 0 0-3.5A1.75 1.75 0 0 0 7 13z",
  camera: "M4 8h4l1.5-3h5L16 8h4v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01",
  money: "M4 6h16v12H4zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  calendar: "M4 6h16v14H4zM4 10.5h16M8.5 3.5V8M15.5 3.5V8",
  users: "M9 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 19.5a6.5 6.5 0 0 1 13 0M16 5.2a3.5 3.5 0 0 1 0 6.6M18 14.2a6.5 6.5 0 0 1 3.5 5.3",
} as const;
export type IconName = keyof typeof paths;

export function Icon({ name, filled = false, className }: { name: IconName; filled?: boolean; className?: string }) {
  return <svg className={["ui-icon", className].filter(Boolean).join(" ")} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={paths[name]} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
