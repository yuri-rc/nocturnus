import { MouseEvent, ReactNode } from "react";
import * as Ph from "phosphor-react";
import "./styles.css";

export function TrackList({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-track-list ${className}`.trim()} role="list">
      {children}
    </div>
  );
}

function TrackListDiscHeader({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-track-disc-header ${className}`.trim()}>{children}</div>
  );
}

export interface TrackRowProps {
  children: ReactNode;
  active?: boolean;
  playable?: boolean;
  onClick?: (e: MouseEvent<HTMLDivElement>) => void;
  className?: string;
}

export function TrackRow({
  children,
  active = false,
  playable = true,
  onClick,
  className = "",
}: TrackRowProps) {
  const classes = [
    "ui-track-row",
    active ? "is-active" : "",
    playable ? "is-playable" : "is-unplayable",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      role="listitem"
      className={classes}
      onClick={playable ? onClick : undefined}
      aria-disabled={!playable || undefined}
    >
      {children}
    </div>
  );
}

function TrackRowIndex({
  index,
  active = false,
  playable = true,
  onPlayClick,
}: {
  index: number;
  active?: boolean;
  playable?: boolean;
  onPlayClick?: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <div className="ui-track-row-index">
      <span className={`ui-track-row-number${active ? " is-active" : ""}`}>
        {index}
      </span>
      {playable && (
        <button
          type="button"
          className="ui-track-row-play-btn"
          aria-label={`Reproduzir faixa ${index}`}
          onClick={(e) => {
            e.stopPropagation();
            onPlayClick?.(e);
          }}
        >
          <Ph.Play size={16} weight="fill" />
        </button>
      )}
    </div>
  );
}

function TrackRowCover({
  src,
  alt = "",
}: {
  src?: string | null;
  alt?: string;
}) {
  return (
    <div className="ui-track-row-cover">
      {src ? <img src={src} alt={alt} /> : <Ph.MusicNoteSimple size={18} />}
    </div>
  );
}

function TrackRowMain({
  title,
  subtitle,
  active = false,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  active?: boolean;
}) {
  return (
    <div className="ui-track-row-main">
      <span className={`ui-track-row-title${active ? " is-active" : ""}`}>
        {title}
      </span>
      {subtitle && <span className="ui-track-row-subtitle">{subtitle}</span>}
    </div>
  );
}

function TrackRowMeta({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-track-row-meta ${className}`.trim()}>{children}</div>
  );
}

function TrackRowActions({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`ui-track-row-actions ${className}`.trim()}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

TrackList.DiscHeader = TrackListDiscHeader;
TrackRow.Index = TrackRowIndex;
TrackRow.Cover = TrackRowCover;
TrackRow.Main = TrackRowMain;
TrackRow.Meta = TrackRowMeta;
TrackRow.Actions = TrackRowActions;
