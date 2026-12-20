import type { ButtonHTMLAttributes, ReactNode } from "react";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  error?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  /** `quiet`: sin relleno ni borde, para acciones que acompañan un contenido. */
  variant?: "primary" | "secondary" | "quiet";
}

export function Button({
  children,
  className,
  disabled = false,
  error = false,
  loading = false,
  loadingLabel = "Guardando…",
  type = "button",
  variant = "primary",
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={["ui-button", variant !== "primary" && `ui-button--${variant}`, className].filter(Boolean).join(" ")}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-error={error || undefined}
    >
      {loading ? loadingLabel : children}
    </button>
  );
}
