import { ReactNode } from "react";
import "./styles.css";

export function Section({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`ui-section ${className}`.trim()}>{children}</section>
  );
}

function SectionHeader({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-section-header ${className}`.trim()}>{children}</div>
  );
}

function SectionTitle({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <h2 className={`ui-section-title ${className}`.trim()}>{children}</h2>
  );
}

function SectionAction({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-section-action ${className}`.trim()}>{children}</div>
  );
}

function SectionContent({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-section-content ${className}`.trim()}>{children}</div>
  );
}

Section.Header = SectionHeader;
Section.Title = SectionTitle;
Section.Action = SectionAction;
Section.Content = SectionContent;
