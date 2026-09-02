import * as Ph from "phosphor-react";
import { ProgressBar } from "../../components/ProgressBar";

interface VolumeControlProps {
  volume: number;
  muted: boolean;
  onToggleMute: () => void;
  onVolumeChange: (value: number) => void;
}

export function VolumeControl({
  volume,
  muted,
  onToggleMute,
  onVolumeChange,
}: VolumeControlProps) {
  const display = muted ? 0 : volume;

  return (
    <div className="volume-container">
      <button
        className="volume-button"
        onClick={onToggleMute}
        aria-label={muted ? "Desmutar" : "Mutar"}
      >
        {muted || volume === 0 ? (
          <Ph.SpeakerSlash size={24} weight="bold" />
        ) : (
          <Ph.SpeakerHigh size={24} weight="bold" />
        )}
      </button>
      <ProgressBar
        value={display}
        max={1}
        step={0.01}
        onChange={onVolumeChange}
        className="volume-slider"
        ariaLabel="Volume"
      />
    </div>
  );
}
