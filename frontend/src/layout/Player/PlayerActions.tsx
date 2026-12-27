import * as Ph from "phosphor-react";
import { IconButton } from "../../components/ui/IconButton";
import { VolumeControl } from "./VolumeControl";

interface PlayerActionsProps {
  currentTrackId: string;
  isCurrentFavorite: boolean;
  onToggleFavorite: (trackId: string) => void;
  hasTrack: boolean;
  isLyrics: boolean;
  onToggleLyrics: () => void;
  queueOpen: boolean;
  playlistLength: number;
  onToggleQueue: () => void;
  deviceModalOpen: boolean;
  sessionId: string | null;
  role: string;
  onToggleDevices: () => void;
  volume: number;
  muted: boolean;
  onToggleMute: () => void;
  onVolumeChange: (value: number) => void;
  isController: boolean;
}

export function PlayerActions({
  currentTrackId,
  isCurrentFavorite,
  onToggleFavorite,
  hasTrack,
  isLyrics,
  onToggleLyrics,
  queueOpen,
  playlistLength,
  onToggleQueue,
  deviceModalOpen,
  sessionId,
  role,
  onToggleDevices,
  volume,
  muted,
  onToggleMute,
  onVolumeChange,
  isController,
}: PlayerActionsProps) {
  return (
    <section style={{ flex: 1, justifyContent: "flex-end" }}>
      <IconButton
        variant="ghost"
        size="sm"
        className={`player-action${isCurrentFavorite ? " active" : ""}`}
        active={isCurrentFavorite}
        ariaLabel={isCurrentFavorite ? "Remover dos favoritos" : "Favoritar"}
        disabled={!currentTrackId}
        onClick={() => {
          if (currentTrackId) {
            void onToggleFavorite(currentTrackId);
          }
        }}
        icon={
          <Ph.Heart size={24} weight={isCurrentFavorite ? "fill" : "bold"} />
        }
      />
      <IconButton
        variant="ghost"
        size="sm"
        className={`lyrics-button${isLyrics ? " active" : ""}`}
        active={isLyrics}
        ariaLabel="Letras"
        disabled={!hasTrack && !isLyrics}
        onClick={onToggleLyrics}
        icon={<Ph.MicrophoneStage size={24} weight="bold" />}
      />
      <IconButton
        variant="ghost"
        size="sm"
        className={`queue-button${queueOpen ? " active" : ""}`}
        active={queueOpen}
        ariaLabel="Fila"
        disabled={!hasTrack && !queueOpen && playlistLength === 0}
        onClick={onToggleQueue}
        icon={<Ph.Queue size={24} weight="bold" />}
      />
      <IconButton
        variant="ghost"
        size="sm"
        className={`player-action${deviceModalOpen ? " active" : ""}`}
        active={deviceModalOpen}
        ariaLabel="Dispositivos"
        title={
          sessionId
            ? `Conectado à sessão (${role === "player" ? "🔊 Player" : "🔇 Controller"})`
            : "Conectar a um dispositivo"
        }
        onClick={onToggleDevices}
        icon={<Ph.Monitor size={24} weight="bold" />}
      />
      <VolumeControl
        volume={volume}
        muted={muted}
        onToggleMute={onToggleMute}
        onVolumeChange={onVolumeChange}
        disabled={isController}
      />
    </section>
  );
}
