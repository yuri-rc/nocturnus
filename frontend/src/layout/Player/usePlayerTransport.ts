import { useMemo, type MutableRefObject, type RefObject } from "react";
import type { Track } from "../../screens/Album";
import {
  nextRepeatMode,
  resolveNextIndex,
  resolvePrevIndex,
  type RepeatMode,
} from "../../utils/queuePlayback";
import { buildTrackPayload, type RemoteTrackSummary } from "./playerHelpers";

interface UsePlayerTransportParams {
  audioRef: RefObject<HTMLAudioElement | null>;
  isController: boolean;
  hasTrack: boolean;
  playing: Track | undefined;
  playlist: Track[];
  currentIndex: number;
  currentTime: number;
  effectiveCurrentTime: number;
  duration: number;
  isPlaying: boolean;
  effectiveIsPlaying: boolean;
  repeatMode: RepeatMode;
  effectiveRepeatMode: RepeatMode;
  effectiveShuffle: boolean;
  remoteQueue?: string[];
  remoteCurrentTrack?: RemoteTrackSummary;
  sessionId: string | null;
  isApplyingRemote: MutableRefObject<boolean>;
  setPlaying: (track: Track | undefined) => void;
  setCurrentTime: (time: number) => void;
  toggleShuffle: () => void;
  setRepeatMode: (mode: RepeatMode) => void;
  sendCommand: (action: string, payload?: any) => void;
}

export function usePlayerTransport({
  audioRef,
  isController,
  hasTrack,
  playing,
  playlist,
  currentIndex,
  currentTime,
  effectiveCurrentTime,
  duration,
  isPlaying,
  effectiveIsPlaying,
  repeatMode,
  effectiveRepeatMode,
  effectiveShuffle,
  remoteQueue,
  remoteCurrentTrack,
  sessionId,
  isApplyingRemote,
  setPlaying,
  setCurrentTime,
  toggleShuffle,
  setRepeatMode,
  sendCommand,
}: UsePlayerTransportParams) {
  const canNext = useMemo(() => {
    if (isController) {
      const q =
        remoteQueue && remoteQueue.length > 0
          ? remoteQueue
          : playlist.map((t) => t.id);
      const activeId = remoteCurrentTrack?.trackId || playing?.id;
      const idx = activeId ? q.indexOf(activeId) : -1;
      return (
        q.length > 1 &&
        (effectiveRepeatMode === "all" || (idx >= 0 && idx < q.length - 1))
      );
    }
    return (
      playlist.length > 1 &&
      (repeatMode === "all" ||
        (currentIndex >= 0 && currentIndex < playlist.length - 1))
    );
  }, [
    isController,
    remoteQueue,
    remoteCurrentTrack?.trackId,
    playing?.id,
    effectiveRepeatMode,
    currentIndex,
    playlist,
    repeatMode,
  ]);

  const canPrev = useMemo(() => {
    if (!hasTrack) return false;
    if (isController) {
      const q =
        remoteQueue && remoteQueue.length > 0
          ? remoteQueue
          : playlist.map((t) => t.id);
      const activeId = remoteCurrentTrack?.trackId || playing?.id;
      const idx = activeId ? q.indexOf(activeId) : -1;
      return (
        idx > 0 ||
        (effectiveRepeatMode === "all" && q.length > 1) ||
        effectiveCurrentTime > 3
      );
    }
    return (
      currentIndex > 0 ||
      (repeatMode === "all" && playlist.length > 1) ||
      currentTime > 3
    );
  }, [
    hasTrack,
    isController,
    remoteQueue,
    remoteCurrentTrack?.trackId,
    playing?.id,
    effectiveRepeatMode,
    effectiveCurrentTime,
    currentIndex,
    repeatMode,
    playlist,
    currentTime,
  ]);

  const playNext = () => {
    if (isController) {
      if (canNext) sendCommand("NEXT");
      return;
    }
    if (!playing) return;
    const nextIdx = resolveNextIndex(currentIndex, playlist.length, repeatMode);
    if (nextIdx !== null && playlist[nextIdx]) setPlaying(playlist[nextIdx]);
  };

  const playPrevious = () => {
    if (isController) {
      if (!canPrev) return;
      if (effectiveCurrentTime > 3) sendCommand("SEEK", { currentTime: 0 });
      else sendCommand("PREV");
      return;
    }
    if (!playing) return;
    const currPos = audioRef.current?.currentTime ?? currentTime;
    if (currPos > 3) {
      const shouldKeepPlaying = isPlaying || Boolean(audioRef.current && !audioRef.current.paused);
      if (audioRef.current) {
        audioRef.current.currentTime = 0;
        if (shouldKeepPlaying) {
          audioRef.current.play().catch(() => {});
        }
      }
      setCurrentTime(0);
      if (sessionId && !isApplyingRemote.current) {
        sendCommand("SEEK", { currentTime: 0 });
      }
      return;
    }
    const prevIdx = resolvePrevIndex(currentIndex, playlist.length, repeatMode);
    if (prevIdx !== null && playlist[prevIdx]) {
      setPlaying(playlist[prevIdx]);
      return;
    }
    if (audioRef.current) audioRef.current.currentTime = 0;
    setCurrentTime(0);
    if (sessionId && !isApplyingRemote.current) {
      sendCommand("SEEK", { currentTime: 0 });
    }
  };

  const handleToggleShuffle = () => {
    if (!hasTrack) return;
    if (isController) sendCommand("SET_SHUFFLE", { enabled: !effectiveShuffle });
    else toggleShuffle();
  };

  const handleToggleRepeat = () => {
    if (!hasTrack) return;
    const next = nextRepeatMode(effectiveRepeatMode);
    if (isController) sendCommand("SET_REPEAT", { repeatMode: next });
    else setRepeatMode(next);
  };

  const handleSeekTime = (newTime: number) => {
    if (isController) {
      sendCommand("SEEK", { currentTime: newTime });
      return;
    }
    setCurrentTime(newTime);
    if (audioRef.current) audioRef.current.currentTime = newTime;
    if (sessionId && !isApplyingRemote.current) {
      sendCommand("SEEK", { currentTime: newTime });
    }
  };

  const togglePlay = () => {
    if (isController) {
      if (effectiveIsPlaying) sendCommand("PAUSE");
      else {
        sendCommand("PLAY", {
          trackId: remoteCurrentTrack?.trackId || playing?.id,
          currentTime: effectiveCurrentTime,
        });
      }
      return;
    }
    if (isPlaying) {
      audioRef.current?.pause();
      if (sessionId && !isApplyingRemote.current) sendCommand("PAUSE");
    } else {
      audioRef.current?.play().catch(() => {});
      if (sessionId && !isApplyingRemote.current && playing) {
        sendCommand("PLAY", {
          ...buildTrackPayload(playing, duration),
          currentTime: audioRef.current?.currentTime ?? currentTime,
          queue: playlist.map((t) => t.id),
        });
      }
    }
  };

  return {
    canNext,
    canPrev,
    playNext,
    playPrevious,
    handleToggleShuffle,
    handleToggleRepeat,
    handleSeekTime,
    togglePlay,
  };
}
