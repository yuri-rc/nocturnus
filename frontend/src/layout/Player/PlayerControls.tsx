import * as Ph from "phosphor-react";
import { ProgressBar } from "../../components/ProgressBar";
import { IconButton } from "../../components/ui/IconButton";
import type { RepeatMode } from "../../utils/queuePlayback";
import { formatPlayerTime } from "./playerHelpers";

interface PlayerControlsProps {
  hasTrack: boolean;
  isPlaying: boolean;
  canPrev: boolean;
  canNext: boolean;
  shuffleEnabled: boolean;
  repeatMode: RepeatMode;
  currentTime: number;
  duration: number;
  onToggleShuffle: () => void;
  onPrevious: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onToggleRepeat: () => void;
  onSeek: (time: number) => void;
}

export function PlayerControls({
  hasTrack,
  isPlaying,
  canPrev,
  canNext,
  shuffleEnabled,
  repeatMode,
  currentTime,
  duration,
  onToggleShuffle,
  onPrevious,
  onTogglePlay,
  onNext,
  onToggleRepeat,
  onSeek,
}: PlayerControlsProps) {
  return (
    <section className="player-control">
      <div>
        <IconButton
          variant="ghost"
          size="sm"
          className={`player-action${shuffleEnabled ? " active" : ""}`}
          active={shuffleEnabled}
          onClick={onToggleShuffle}
          disabled={!hasTrack}
          ariaLabel="Ordem aleatória"
          title={
            shuffleEnabled
              ? "Desativar ordem aleatória"
              : "Ativar ordem aleatória"
          }
          icon={<Ph.Shuffle size={20} weight="bold" />}
        />
        <div>
          <IconButton
            variant="ghost"
            size="sm"
            className="player-transport-btn"
            ariaLabel="Faixa anterior"
            onClick={onPrevious}
            disabled={!canPrev}
            icon={<Ph.SkipBack size={22} weight="fill" />}
          />
          <IconButton
            variant="primary"
            size="sm"
            className="play-button-container"
            ariaLabel={isPlaying ? "Pausar" : "Reproduzir"}
            onClick={onTogglePlay}
            disabled={!hasTrack}
            icon={
              isPlaying ? (
                <Ph.Pause size={20} weight="fill" />
              ) : hasTrack ? (
                <Ph.Play size={20} weight="fill" />
              ) : (
                <Ph.Square size={20} weight="fill" />
              )
            }
          />
          <IconButton
            variant="ghost"
            size="sm"
            className="player-transport-btn"
            ariaLabel="Próxima faixa"
            onClick={onNext}
            disabled={!canNext}
            icon={<Ph.SkipForward size={22} weight="fill" />}
          />
        </div>
        <IconButton
          variant="ghost"
          size="sm"
          className={`player-action${repeatMode !== "off" ? " active" : ""}`}
          active={repeatMode !== "off"}
          onClick={onToggleRepeat}
          disabled={!hasTrack}
          ariaLabel={
            repeatMode === "one"
              ? "Repetindo música atual"
              : repeatMode === "all"
                ? "Repetindo fila"
                : "Repetir"
          }
          title={
            repeatMode === "off"
              ? "Repetir fila"
              : repeatMode === "all"
                ? "Repetir música atual"
                : "Desativar repetição"
          }
          icon={
            repeatMode === "one" ? (
              <Ph.RepeatOnce size={20} weight="bold" />
            ) : (
              <Ph.Repeat size={20} weight="bold" />
            )
          }
        />
      </div>
      <div className="slider-container">
        <p>{formatPlayerTime(currentTime)}</p>
        <ProgressBar
          value={currentTime}
          max={duration || 100}
          onChange={onSeek}
          ariaLabel="Progresso da música"
        />
        <p>{formatPlayerTime(duration)}</p>
      </div>
    </section>
  );
}
