import { ReactNode } from "react";
import * as Ph from "phosphor-react";
import "./styles.css";

export interface StateViewProps {
  variant: "loading" | "empty" | "error";
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function StateView({
  variant,
  icon,
  title,
  description,
  action,
  className = "",
}: StateViewProps) {
  const defaultIcon =
    variant === "loading" ? (
      <Ph.CircleNotch size={36} weight="bold" className="nocturnus-spin" />
    ) : variant === "error" ? (
      <Ph.WarningCircle size={40} weight="bold" />
    ) : (
      <Ph.MusicNotesSimple size={40} weight="bold" />
    );

  return (
    <div
      className={`ui-state-view variant-${variant} ${className}`.trim()}
      role={variant === "error" ? "alert" : "status"}
    >
      <div className="ui-state-view-icon">{icon ?? defaultIcon}</div>
      <h3 className="ui-state-view-title">{title}</h3>
      {description && <p className="ui-state-view-description">{description}</p>}
      {action && <div className="ui-state-view-action">{action}</div>}
    </div>
  );
}
