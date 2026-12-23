import React, { ReactNode, MouseEvent, CSSProperties, useState, useEffect } from "react";
import logomark from "../../assets/nocturnos_logomark.svg";
import "./styles.css";

export interface CardProps {
  children: ReactNode;
  onClick?: (e: MouseEvent<HTMLButtonElement | HTMLDivElement>) => void;
  className?: string;
  style?: CSSProperties;
  ariaLabel?: string;
  asDiv?: boolean;
}

export function Card({
  children,
  onClick,
  className = "",
  style,
  ariaLabel,
  asDiv = false,
}: CardProps) {
  const combinedClassName = `nocturnus-card ${className}`.trim();

  if (asDiv || !onClick) {
    return (
      <div
        className={combinedClassName}
        style={style}
        onClick={onClick}
        role={onClick ? "button" : undefined}
        tabIndex={onClick ? 0 : undefined}
        aria-label={ariaLabel}
        onKeyDown={
          onClick
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onClick(e as any);
                }
              }
            : undefined
        }
      >
        {children}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={combinedClassName}
      style={style}
      onClick={onClick}
      aria-label={ariaLabel}
    >
      {children}
    </button>
  );
}

export interface CardCoverProps {
  src?: string | null;
  alt?: string;
  shape?: "square" | "circle";
  covers?: string[];
  fallbackIcon?: ReactNode;
  className?: string;
  size?: number;
  style?: CSSProperties;
}

function CardCover({
  src,
  alt = "",
  shape = "square",
  covers = [],
  fallbackIcon,
  className = "",
  size,
  style,
}: CardCoverProps) {
  const customStyle: CSSProperties = {
    ...(size
      ? { width: size, height: size, minWidth: size, minHeight: size }
      : {}),
    ...style,
  };

  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  // 1. Mosaico 2x2 para playlists (quando houver 4 ou mais capas distintas)
  if (covers && covers.length >= 4) {
    return (
      <div
        className={`nocturnus-card-cover shape-${shape} ${className}`.trim()}
        style={customStyle}
      >
        <div className="nocturnus-card-mosaic">
          {covers.slice(0, 4).map((c, i) => (
            <img key={i} src={c} alt="" className="mosaic-img" />
          ))}
        </div>
      </div>
    );
  }

  // 2. Capa única explícita ou primeira capa
  const singleImage = src || (covers && covers.length > 0 ? covers[0] : null);
  if (singleImage && !imgError) {
    return (
      <div
        className={`nocturnus-card-cover shape-${shape} ${className}`.trim()}
        style={customStyle}
      >
        <img
          src={singleImage}
          alt={alt}
          onError={() => setImgError(true)}
        />
      </div>
    );
  }

  // 4. Fallback / Placeholder
  return (
    <div
      className={`nocturnus-card-cover shape-${shape} cover-empty ${className}`.trim()}
      style={customStyle}
    >
      <div className="nocturnus-card-fallback">
        {fallbackIcon || (
          <img src={logomark} alt="Nocturnus" className="fallback-logomark" />
        )}
      </div>
    </div>
  );
}

export interface CardContentProps {
  children: ReactNode;
  align?: "left" | "center";
  className?: string;
  style?: CSSProperties;
}

function CardContent({
  children,
  align = "left",
  className = "",
  style,
}: CardContentProps) {
  return (
    <div
      className={`nocturnus-card-content align-${align} ${className}`.trim()}
      style={style}
    >
      {children}
    </div>
  );
}

export interface CardTitleProps {
  children: ReactNode;
  className?: string;
  title?: string;
  style?: CSSProperties;
}

function CardTitle({ children, className = "", title, style }: CardTitleProps) {
  const titleAttr =
    title || (typeof children === "string" ? children : undefined);
  return (
    <p
      className={`nocturnus-card-title ${className}`.trim()}
      title={titleAttr}
      style={style}
    >
      {children}
    </p>
  );
}

export interface CardSubtitleProps {
  children: ReactNode;
  className?: string;
  onClickSecondary?: (
    e: MouseEvent<HTMLParagraphElement | HTMLSpanElement>,
  ) => void;
  style?: CSSProperties;
}

function CardSubtitle({
  children,
  className = "",
  onClickSecondary,
  style,
}: CardSubtitleProps) {
  const isClickable = !!onClickSecondary;

  const handleClick = (e: MouseEvent<HTMLParagraphElement>) => {
    if (onClickSecondary) {
      e.stopPropagation();
      onClickSecondary(e);
    }
  };

  return (
    <p
      className={`nocturnus-card-subtitle ${isClickable ? "clickable" : ""} ${className}`.trim()}
      onClick={isClickable ? handleClick : undefined}
      style={style}
    >
      {children}
    </p>
  );
}

export interface CardExtraProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

function CardExtra({ children, className = "", style }: CardExtraProps) {
  return (
    <div className={`nocturnus-card-extra ${className}`.trim()} style={style}>
      {children}
    </div>
  );
}

export interface CardBadgeProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

function CardBadge({ children, className = "", style }: CardBadgeProps) {
  return (
    <span className={`nocturnus-card-badge ${className}`.trim()} style={style}>
      {children}
    </span>
  );
}

export interface CardPlayButtonProps {
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  icon: ReactNode;
  ariaLabel?: string;
  className?: string;
}

function CardPlayButton({
  onClick,
  icon,
  ariaLabel = "Reproduzir",
  className = "",
}: CardPlayButtonProps) {
  return (
    <button
      type="button"
      className={`nocturnus-card-play-btn ${className}`.trim()}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
    >
      {icon}
    </button>
  );
}

// Composition Pattern Attachments
Card.Cover = CardCover;
Card.Content = CardContent;
Card.Title = CardTitle;
Card.Subtitle = CardSubtitle;
Card.Extra = CardExtra;
Card.Badge = CardBadge;
Card.PlayButton = CardPlayButton;
