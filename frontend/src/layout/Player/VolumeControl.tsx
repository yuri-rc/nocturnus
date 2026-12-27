import * as Ph from "phosphor-react";
import { ProgressBar } from "../../components/ProgressBar";
import { IconButton } from "../../components/ui/IconButton";

interface VolumeControlProps {
  volume: number;
  muted: boolean;
  onToggleMute: () => void;
  onVolumeChange: (value: number) => void;
  disabled?: boolean;
}

export function VolumeControl({
  volume,
  muted,
  onToggleMute,
  onVolumeChange,
  disabled = false,
}: VolumeControlProps) {
  const effectiveMuted = disabled || muted;
  const display = effectiveMuted ? 0 : volume;

  return (
    <div className="volume-container">
      <IconButton
        variant="ghost"
        size="sm"
        className="volume-button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) onToggleMute();
        }}
        ariaLabel={
          disabled
            ? "Áudio desativado no modo Controle"
            : effectiveMuted
              ? "Desmutar"
              : "Mutar"
        }
        icon={
          effectiveMuted || volume === 0 ? (
            <Ph.SpeakerSlash size={24} weight="bold" />
          ) : (
            <Ph.SpeakerHigh size={24} weight="bold" />
          )
        }
      />
      <ProgressBar
        value={display}
        max={1}
        step={0.01}
        disabled={disabled}
        onChange={(v) => {
          if (!disabled) onVolumeChange(v);
        }}
        className="volume-slider"
        ariaLabel="Volume"
      />
    </div>
  );
}
