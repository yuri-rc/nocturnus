import { useEffect, useRef, type RefObject } from "react";
import { recordPlay } from "../../api/client";

interface PlayAccumulator {
  trackId: string;
  duration: number;
  accumulatedSec: number;
  clientEventId: string;
  playInstanceId: string | null;
  initialFlushed: boolean;
  finalFlushed: boolean;
}

interface UseListeningTelemetryParams {
  activeTrackId: string | null;
  effectiveDuration: number;
  playingDuration?: number;
  effectiveIsPlaying: boolean;
  isController: boolean;
  audioRef: RefObject<HTMLAudioElement | null>;
  deviceId: string | null;
  playInstanceId: string | null;
}

function genClientEventId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function useListeningTelemetry({
  activeTrackId,
  effectiveDuration,
  playingDuration,
  effectiveIsPlaying,
  isController,
  audioRef,
  deviceId,
  playInstanceId,
}: UseListeningTelemetryParams) {
  const playAccRef = useRef<PlayAccumulator | null>(null);

  const flushPlayAcc = (acc: PlayAccumulator, final: boolean) => {
    const listenedSeconds = Math.floor(acc.accumulatedSec);
    const minThreshold =
      acc.duration > 0 ? Math.min(30, Math.floor(acc.duration * 0.5)) : 30;
    if (listenedSeconds < minThreshold) return;
    if (final && acc.finalFlushed) return;
    if (!final && acc.initialFlushed) return;

    if (final) {
      acc.finalFlushed = true;
    } else {
      acc.initialFlushed = true;
    }

    const completed =
      acc.duration > 0 && listenedSeconds >= acc.duration * 0.85;
    recordPlay({
      trackId: acc.trackId,
      listenedSeconds,
      completed,
      deviceId: deviceId || undefined,
      playInstanceId: acc.playInstanceId || undefined,
      clientEventId: acc.clientEventId,
    });
  };

  useEffect(() => {
    if (playAccRef.current && playAccRef.current.trackId !== activeTrackId) {
      flushPlayAcc(playAccRef.current, true);
      playAccRef.current = null;
    }
    if (activeTrackId && !playAccRef.current) {
      playAccRef.current = {
        trackId: activeTrackId,
        duration: effectiveDuration || playingDuration || 0,
        accumulatedSec: 0,
        clientEventId: genClientEventId(),
        playInstanceId: playInstanceId || null,
        initialFlushed: false,
        finalFlushed: false,
      };
    }
  }, [activeTrackId]);

  useEffect(() => {
    if (!playAccRef.current || playAccRef.current.trackId !== activeTrackId) {
      return;
    }
    const dur = effectiveDuration || playingDuration || 0;
    if (dur > 0) playAccRef.current.duration = dur;
    if (playInstanceId && !playAccRef.current.playInstanceId) {
      playAccRef.current.playInstanceId = playInstanceId;
    }
  }, [activeTrackId, effectiveDuration, playingDuration, playInstanceId]);

  useEffect(() => {
    if (!activeTrackId) return;
    if (!effectiveIsPlaying) {
      const pauseTimer = window.setTimeout(() => {
        if (playAccRef.current) {
          flushPlayAcc(playAccRef.current, false);
        }
      }, 10_000);
      return () => clearTimeout(pauseTimer);
    }

    let lastTick = Date.now();
    const interval = window.setInterval(() => {
      const now = Date.now();
      const deltaSec = Math.min(1.5, Math.max(0, (now - lastTick) / 1000));
      lastTick = now;

      if (!isController) {
        const audio = audioRef.current;
        if (!audio || audio.paused || audio.seeking || audio.readyState < 2) {
          return;
        }
      }

      const acc = playAccRef.current;
      if (!acc || acc.trackId !== activeTrackId) return;

      acc.accumulatedSec += deltaSec;
      const minThreshold =
        acc.duration > 0 ? Math.min(30, Math.floor(acc.duration * 0.5)) : 30;
      if (!acc.initialFlushed && acc.accumulatedSec >= minThreshold) {
        flushPlayAcc(acc, false);
      }
    }, 500);

    return () => clearInterval(interval);
  }, [activeTrackId, effectiveIsPlaying, isController]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      if (playAccRef.current) {
        flushPlayAcc(playAccRef.current, true);
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      if (playAccRef.current) {
        flushPlayAcc(playAccRef.current, true);
      }
    };
  }, []);

  const flushFinal = () => {
    if (playAccRef.current) {
      flushPlayAcc(playAccRef.current, true);
    }
  };

  const resetForRepeat = (trackId: string, duration: number) => {
    playAccRef.current = {
      trackId,
      duration,
      accumulatedSec: 0,
      clientEventId: genClientEventId(),
      playInstanceId: null,
      initialFlushed: false,
      finalFlushed: false,
    };
  };

  return {
    flushFinal,
    resetForRepeat,
  };
}
