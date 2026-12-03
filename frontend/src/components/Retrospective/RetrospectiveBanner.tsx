import * as Ph from "phosphor-react";
import type { RetrospectiveHighlight } from "../../api/client";
import nocturnusLogomark from "../../assets/nocturnus_logomark.svg";
import "./styles.css";

interface RetrospectiveBannerProps {
  highlight: RetrospectiveHighlight;
  onOpen: () => void;
}

export function RetrospectiveBanner({ highlight, onOpen }: RetrospectiveBannerProps) {
  const title =
    highlight.periodType === "annual"
      ? `Sua Retrospectiva ${highlight.periodLabel} chegou`
      : `Sua Retrospectiva de ${highlight.periodLabel} chegou`;

  return (
    <button
      type="button"
      className="retro-banner"
      onClick={onOpen}
      aria-label={title}
    >
      <img
        src={nocturnusLogomark}
        alt=""
        className="retro-banner-watermark"
        aria-hidden="true"
      />
      <div className="retro-banner-content">
        <span className="retro-banner-eyebrow">
          {highlight.periodType === "annual" ? "EDIÇÃO ANUAL" : "RETROSPECTIVA DO MÊS"}
        </span>
        <strong className="retro-banner-title">{title}</strong>
        <span className="retro-banner-subtitle">Toque para reviver seus momentos</span>
      </div>
      <div className="retro-banner-action" aria-hidden="true">
        <Ph.Play size={22} weight="fill" />
      </div>
    </button>
  );
}
