import { ReactNode } from "react";
import logomark from "../../../assets/nocturnos_logomark.svg";
import "./styles.css";

export interface CollectionHeroProps {
  children: ReactNode;
  className?: string;
}

export function CollectionHero({
  children,
  className = "",
}: CollectionHeroProps) {
  return (
    <header className={`ui-collection-hero ${className}`.trim()}>
      {children}
    </header>
  );
}

export interface CollectionHeroCoverProps {
  src?: string | null;
  alt?: string;
  shape?: "square" | "circle";
  covers?: string[];
  fallbackIcon?: ReactNode;
  className?: string;
}

function CollectionHeroCover({
  src,
  alt = "",
  shape = "square",
  covers = [],
  fallbackIcon,
  className = "",
}: CollectionHeroCoverProps) {
  const classes = ["ui-collection-hero-cover", `shape-${shape}`, className]
    .filter(Boolean)
    .join(" ");

  if (covers.length >= 4) {
    return (
      <div className={classes}>
        <div className="ui-collection-hero-mosaic">
          {covers.slice(0, 4).map((url, idx) => (
            <img key={idx} src={url} alt="" />
          ))}
        </div>
      </div>
    );
  }

  const single = src || covers[0] || null;
  if (single) {
    return (
      <div className={classes}>
        <img src={single} alt={alt} />
      </div>
    );
  }

  return (
    <div className={`${classes} is-empty`}>
      {fallbackIcon || (
        <img
          src={logomark}
          alt="Nocturnus"
          className="ui-collection-hero-logomark"
        />
      )}
    </div>
  );
}

function CollectionHeroBody({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-collection-hero-body ${className}`.trim()}>
      {children}
    </div>
  );
}

function CollectionHeroEyebrow({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`ui-collection-hero-eyebrow ${className}`.trim()}>
      {children}
    </span>
  );
}

function CollectionHeroTitle({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <h1 className={`ui-collection-hero-title ${className}`.trim()}>
      {children}
    </h1>
  );
}

function CollectionHeroMeta({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-collection-hero-meta ${className}`.trim()}>
      {children}
    </div>
  );
}

function CollectionHeroActions({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-collection-hero-actions ${className}`.trim()}>
      {children}
    </div>
  );
}

CollectionHero.Cover = CollectionHeroCover;
CollectionHero.Body = CollectionHeroBody;
CollectionHero.Eyebrow = CollectionHeroEyebrow;
CollectionHero.Title = CollectionHeroTitle;
CollectionHero.Meta = CollectionHeroMeta;
CollectionHero.Actions = CollectionHeroActions;
