import { useContext, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "./styles.css";
import { coverUrl } from "../../api/client";
import { PlaylistContext } from "../../context/PlaylistContext";
import { useWs } from "../../context/WsContext";
import { resolveNextIndex, type RepeatMode } from "../../utils/queuePlayback";
import { buildTrackPayload } from "./playerHelpers";
import { useTrackHydration } from "./useTrackHydration";
import { usePlayerAutoplay } from "./usePlayerAutoplay";
import { usePlayerWsSync } from "./usePlayerWsSync";
import { usePlayerAudioEngine } from "./usePlayerAudioEngine";
import { usePlayerMediaSession } from "./usePlayerMediaSession";
import { useListeningTelemetry } from "./useListeningTelemetry";
import { usePlayerTransport } from "./usePlayerTransport";
import { PlayerControls } from "./PlayerControls";
import { PlayerActions } from "./PlayerActions";

export function Player() {
  const navigate = useNavigate();
  const isLyrics = useLocation().pathname === "/lyrics";
  const pl = useContext(PlaylistContext);
  const ws = useWs();

  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const isController = ws.sessionId !== null && ws.role === "controller";
  const currentIndex = pl.playlist.findIndex((t) => t.id === pl.playing?.id);

  const audioRef = useRef<HTMLAudioElement>(null);
  const isApplyingRemote = useRef(false);
  const pendingRemoteSeekRef = useRef<number | null>(null);
  const lastTrackChangeAtRef = useRef(0);
  const playlistRef = useRef(pl.playlist);
  playlistRef.current = pl.playlist;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const repeatModeRef = useRef(pl.repeatMode);
  repeatModeRef.current = pl.repeatMode;
  const shuffleEnabledRef = useRef(pl.shuffleEnabled);
  shuffleEnabledRef.current = pl.shuffleEnabled;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const currentTimeRef = useRef(pl.currentTime);
  currentTimeRef.current = pl.currentTime;
  const playingRef = useRef(pl.playing);
  playingRef.current = pl.playing;

  const syncRefs = {
    audioRef,
    isApplyingRemote,
    pendingRemoteSeekRef,
    lastTrackChangeAtRef,
    playlistRef,
    currentIndexRef,
    repeatModeRef,
    shuffleEnabledRef,
    isPlayingRef,
    currentTimeRef,
    playingRef,
  };

  const hydration = useTrackHydration({
    playlist: pl.playlist,
    setPlaylist: pl.setPlaylist,
    setPlaying: pl.setPlaying,
  });

  const { stopPlaybackNormally, triggerAutoplayFetch } = usePlayerAutoplay({
    playlist: pl.playlist,
    currentIndex,
    playing: pl.playing,
    repeatMode: pl.repeatMode,
    duration,
    sessionId: ws.sessionId,
    isController,
    playlistRef,
    currentIndexRef,
    repeatModeRef,
    shuffleEnabledRef,
    playingRef,
    setPlaying: pl.setPlaying,
    setIsPlaying,
    sendStateUpdate: ws.sendStateUpdate,
    getAutoplaySession: pl.getAutoplaySession,
    appendAutoplayTracks: pl.appendAutoplayTracks,
    markAutoplayExhausted: pl.markAutoplayExhausted,
  });

  const { controllerTime } = usePlayerWsSync({
    sessionId: ws.sessionId,
    deviceId: ws.deviceId,
    isController,
    remoteState: ws.remoteState,
    lastCommand: ws.lastCommand,
    playing: pl.playing,
    isPlaying,
    duration,
    repeatMode: pl.repeatMode,
    shuffleEnabled: pl.shuffleEnabled,
    refs: syncRefs,
    setPlaying: pl.setPlaying,
    setIsPlaying,
    setCurrentTime: pl.setCurrentTime,
    setRepeatMode: pl.setRepeatMode,
    setShuffleMode: pl.setShuffleMode,
    resetAutoplaySession: pl.resetAutoplaySession,
    getServerNow: ws.getServerNow,
    sendStateUpdate: ws.sendStateUpdate,
    hydration,
  });

  const audio = usePlayerAudioEngine({
    audioRef,
    playing: pl.playing,
    playlist: pl.playlist,
    currentIndex,
    repeatMode: pl.repeatMode,
    duration,
    setDuration,
    setCurrentTime: pl.setCurrentTime,
    sessionId: ws.sessionId,
    isController,
    remoteTrackId: ws.remoteState?.currentTrack?.trackId,
    remoteIsPlaying: ws.remoteState?.isPlaying,
    remoteCurrentTime: controllerTime,
    remoteQueue: ws.remoteState?.queue,
    isApplyingRemote,
    pendingRemoteSeekRef,
    lastTrackChangeAtRef,
    sendCommand: ws.sendCommand,
    consumePendingResetAutoplayWs: pl.consumePendingResetAutoplayWs,
  });

  const rt = ws.remoteState?.currentTrack;
  const displayTrack =
    isController && rt
      ? {
          title: rt.title || pl.playing?.title || "",
          artistName: rt.artist || pl.playing?.artist?.name?.replace(/\//g, ", ") || "",
          coverPath: coverUrl(rt.coverUrl || pl.playing?.coverPath || ""),
        }
      : pl.playing
        ? {
            title: pl.playing.title,
            artistName: pl.playing.artist?.name?.replace(/\//g, ", ") || "",
            coverPath: coverUrl(pl.playing.coverPath || ""),
          }
        : null;

  const effectiveIsPlaying = isController ? (ws.remoteState?.isPlaying ?? false) : isPlaying;
  const effectiveCurrentTime = isController ? controllerTime : pl.currentTime;
  const effectiveDuration = isController && rt?.duration ? rt.duration : duration;
  const effectiveShuffle = isController ? (ws.remoteState?.shuffleEnabled ?? false) : pl.shuffleEnabled;
  const effectiveRepeatMode: RepeatMode = isController ? (ws.remoteState?.repeatMode ?? "off") : pl.repeatMode;

  const transport = usePlayerTransport({
    audioRef,
    isController,
    hasTrack: Boolean(displayTrack),
    playing: pl.playing,
    playlist: pl.playlist,
    currentIndex,
    currentTime: pl.currentTime,
    effectiveCurrentTime,
    duration,
    isPlaying,
    effectiveIsPlaying,
    repeatMode: pl.repeatMode,
    effectiveRepeatMode,
    effectiveShuffle,
    remoteQueue: ws.remoteState?.queue,
    remoteCurrentTrack: rt,
    sessionId: ws.sessionId,
    isApplyingRemote,
    setPlaying: pl.setPlaying,
    setCurrentTime: pl.setCurrentTime,
    toggleShuffle: pl.toggleShuffle,
    setRepeatMode: pl.setRepeatMode,
    sendCommand: ws.sendCommand,
  });

  usePlayerMediaSession({
    isController,
    playing: pl.playing,
    remoteCurrentTrack: rt,
    effectiveIsPlaying,
    effectiveCurrentTime,
    effectiveDuration,
    ...transport,
  });

  const activeTrackId = isController ? (rt?.trackId ?? null) : (pl.playing?.id ?? null);
  const { flushFinal, resetForRepeat } = useListeningTelemetry({
    activeTrackId,
    effectiveDuration,
    playingDuration: pl.playing?.duration,
    effectiveIsPlaying,
    isController,
    audioRef,
    deviceId: ws.deviceId,
    playInstanceId: ws.playInstanceId,
  });

  const handleAudioEnded = () => {
    flushFinal();
    if (pl.playing && (pl.repeatMode === "one" || (pl.repeatMode === "all" && pl.playlist.length === 1))) {
      resetForRepeat(pl.playing.id, duration || pl.playing.duration || 0);
      if (audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => {});
      }
      pl.setCurrentTime(0);
      setIsPlaying(true);
      if (ws.sessionId && !isController) {
        ws.sendCommand("PLAY", { ...buildTrackPayload(pl.playing, duration), currentTime: 0, queue: pl.playlist.map((t) => t.id) });
      }
      return;
    }
    const nextIdx = resolveNextIndex(currentIndex, pl.playlist.length, pl.repeatMode);
    if (nextIdx !== null && pl.playlist[nextIdx]) pl.setPlaying(pl.playlist[nextIdx]);
    else if (!isController && pl.playing && pl.repeatMode === "off") triggerAutoplayFetch("ended");
    else stopPlaybackNormally();
  };

  const currentTrackId = activeTrackId ?? "";

  return (
    <footer className="main-footer">
      <audio
        ref={audioRef}
        onTimeUpdate={audio.handleTimeUpdate}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={handleAudioEnded}
      />
      <audio ref={audio.prefetch1Ref} preload="auto" muted style={{ display: "none" }} />
      <audio ref={audio.prefetch2Ref} preload="auto" muted style={{ display: "none" }} />
      <section style={{ flex: 1, overflow: "hidden" }}>
        {!!displayTrack && (
          <>
            {displayTrack.coverPath ? <img src={displayTrack.coverPath} alt="" /> : <div className="cover-placeholder" />}
            <div>
              <h2>{displayTrack.title}</h2>
              <p>{displayTrack.artistName}</p>
            </div>
          </>
        )}
      </section>
      <PlayerControls
        hasTrack={Boolean(displayTrack)}
        isPlaying={effectiveIsPlaying}
        canPrev={transport.canPrev}
        canNext={transport.canNext}
        shuffleEnabled={effectiveShuffle}
        repeatMode={effectiveRepeatMode}
        currentTime={effectiveCurrentTime}
        duration={effectiveDuration}
        onToggleShuffle={transport.handleToggleShuffle}
        onPrevious={transport.playPrevious}
        onTogglePlay={transport.togglePlay}
        onNext={transport.playNext}
        onToggleRepeat={transport.handleToggleRepeat}
        onSeek={transport.handleSeekTime}
      />
      <PlayerActions
        currentTrackId={currentTrackId}
        isCurrentFavorite={currentTrackId ? pl.isFavorite(currentTrackId) : false}
        onToggleFavorite={pl.toggleFavorite}
        hasTrack={Boolean(displayTrack)}
        isLyrics={isLyrics}
        onToggleLyrics={() => (isLyrics ? navigate(-1) : navigate("/lyrics"))}
        queueOpen={pl.queueOpen}
        playlistLength={pl.playlist.length}
        onToggleQueue={() => { const next = !pl.queueOpen; pl.setQueueOpen(next); if (next) ws.setDeviceModalOpen(false); }}
        deviceModalOpen={ws.deviceModalOpen}
        sessionId={ws.sessionId}
        role={ws.role}
        onToggleDevices={() => { const next = !ws.deviceModalOpen; ws.setDeviceModalOpen(next); if (next) pl.setQueueOpen(false); }}
        volume={audio.volume}
        muted={audio.muted}
        onToggleMute={audio.toggleMute}
        onVolumeChange={audio.handleVolume}
        isController={isController}
      />
    </footer>
  );
}
