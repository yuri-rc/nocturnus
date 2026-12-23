import { ButtonHTMLAttributes, ReactNode } from "react";
import "./styles.css";

export type IconButtonVariant = "ghost" | "surface" | "primary" | "accent";
export type IconButtonSize = "sm" | "md" | "lg";

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  icon: ReactNode;
  ariaLabel: string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  active?: boolean;
  loading?: boolean;
}

export function IconButton({
  icon,
  ariaLabel,
  variant = "ghost",
  size = "md",
  active = false,
  loading = false,
  disabled,
  className = "",
  type = "button",
  ...rest
}: IconButtonProps) {
  const classes = [
    "ui-icon-button",
    `variant-${variant}`,
    `size-${size}`,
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
      aria-label={ariaLabel}
      aria-pressed={active || undefined}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      {...rest}
    >
      <span className={`ui-icon-button-glyph${loading ? " nocturnus-spin" : ""}`}>
        {icon}
      </span>
    </button>
  );
}
