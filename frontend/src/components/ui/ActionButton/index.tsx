import { ButtonHTMLAttributes, ReactNode } from "react";
import "./styles.css";

export type ActionButtonVariant = "surface" | "primary" | "accent" | "ghost";

export interface ActionButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ActionButtonVariant;
  active?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}

export function ActionButton({
  variant = "surface",
  active = false,
  loading = false,
  icon,
  children,
  disabled,
  className = "",
  type = "button",
  ...rest
}: ActionButtonProps) {
  const classes = [
    "ui-action-button",
    `variant-${variant}`,
    active ? "is-active" : "",
    loading ? "is-loading" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type={type}
      className={classes}
      aria-pressed={active || undefined}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      {...rest}
    >
      {icon && (
        <span
          className={`ui-action-button-icon${loading ? " nocturnus-spin" : ""}`}
        >
          {icon}
        </span>
      )}
      <span className="ui-action-button-label">{children}</span>
    </button>
  );
}
