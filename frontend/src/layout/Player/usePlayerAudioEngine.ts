import {
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type RefObject,
} from "react";
import { streamUrl, syncPlaybackQueue } from "../../api/client";
import type { Track } from "../../screens/Album";
import type { RepeatMode } from "../../utils/queuePlayback";
import { buildTrackPayload } from "./playerHelpers";

interface UsePlayerAudioEngineParams {
  audioRef: RefObject<HTMLAudioElement | null>;
  playing: Track | undefined;
  playlist: Track[];
  currentIndex: number;
  repeatMode: RepeatMode;
  duration: number;
  setDuration: (duration: number) => void;
  setCurrentTime: (time: number) => void;
  sessionId: string | null;
  isController: boolean;
  remoteTrackId?: string;
  remoteIsPlaying?: boolean;
  remoteCurrentTime?: number;
  remoteQueue?: string[];
  isApplyingRemote: MutableRefObject<boolean>;
  pendingRemoteSeekRef: MutableRefObject<number | null>;
  lastTrackChangeAtRef: MutableRefObject<number>;
  sendCommand: (action: string, payload?: any) => void;
  consumePendingResetAutoplayWs: () => boolean;
}

export function usePlayerAudioEngine({
  audioRef,
  playing,
  playlist,
  currentIndex,
  repeatMode,
  duration,
  setDuration,
  setCurrentTime,
  sessionId,
  isController,
  remoteTrackId,
  remoteIsPlaying,
  remoteCurrentTime,
  remoteQueue,
  isApplyingRemote,
  pendingRemoteSeekRef,
  lastTrackChangeAtRef,
  sendCommand,
  consumePendingResetAutoplayWs,
}: UsePlayerAudioEngineParams) {
  const [volume, setVolume] = useState<number>(() => {
    const v = localStorage.getItem("volume");
    return v != null && !isNaN(parseFloat(v)) ? parseFloat(v) : 1;
  });
  const [muted, setMuted] = useState<boolean>(
    () => localStorage.getItem("muted") === "1",
  );

  const prefetch1Ref = useRef<HTMLAudioElement>(null);
  const prefetch2Ref = useRef<HTMLAudioElement>(null);
  const prevIsControllerRef = useRef<boolean>(isController);
  const prevRemoteTrackIdRef = useRef<string | null>(null);
  const pendingRemoteTrackIdRef = useRef<string | null>(null);
  const prevSessionIdRef = useRef<string | null>(sessionId);
  if (sessionId !== prevSessionIdRef.current) {
    prevSessionIdRef.current = sessionId;
    if (!sessionId) {
      prevRemoteTrackIdRef.current = null;
      pendingRemoteTrackIdRef.current = null;
    }
  }
  if (remoteTrackId && remoteTrackId !== prevRemoteTrackIdRef.current) {
    prevRemoteTrackIdRef.current = remoteTrackId;
    pendingRemoteTrackIdRef.current = remoteTrackId;
  }
  const lastBroadcastQueueKeyRef = useRef<string>("");
  const prefetchedIds = useRef<{ next1: string | null; next2: string | null }>({
    next1: null,
    next2: null,
  });

  const toggleMute = () => setMuted((m) => !m);

  const handleVolume = (v: number) => {
    setVolume(v);
    setMuted(v === 0);
  };

  useEffect(() => {
    if (isController && audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute("src");
      audioRef.current.load();
    }
  }, [isController]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
      audioRef.current.muted = muted;
    }
    localStorage.setItem("volume", String(volume));
    localStorage.setItem("muted", muted ? "1" : "0");
  }, [volume, muted]);

  useEffect(() => {
    lastBroadcastQueueKeyRef.current = "";
  }, [sessionId]);

  useEffect(() => {
    const wasController = prevIsControllerRef.current;
    prevIsControllerRef.current = isController;
    const resumingFromController = wasController && !isController;

    const el = audioRef.current;
    if (isController || !el || !playing) return;
    lastTrackChangeAtRef.current = Date.now();
    const isFromRemote =
      isApplyingRemote.current || pendingRemoteTrackIdRef.current === playing.id;
    pendingRemoteTrackIdRef.current = null;
    const url = streamUrl(playing.id);
    el.src = url;
    el.load();

    const shouldPlay =
      resumingFromController
        ? remoteIsPlaying === true
        : !isFromRemote || remoteIsPlaying !== false;
    if (!shouldPlay) {
      el.pause();
    }

    const initialSeek =
      pendingRemoteSeekRef.current ??
      (resumingFromController && typeof remoteCurrentTime === "number"
        ? remoteCurrentTime
        : 0);
    pendingRemoteSeekRef.current = null;
    setCurrentTime(initialSeek);

    const onLoadedMetadata = () => {
      setDuration(el.duration || playing.duration || 0);
      if (initialSeek > 0) {
        el.currentTime = initialSeek;
      }
      if (shouldPlay) {
        el.play().catch(() => {});
      }
    };
    el.addEventListener("loadedmetadata", onLoadedMetadata, {
      once: true,
    });
    if (shouldPlay) {
      el.play().catch(() => {});
    }

    // Só envia PLAY se a faixa foi iniciada localmente — nunca devolve PLAY
    // para uma faixa recebida da sessão (nem ao trocar controller -> player).
    if (sessionId && !isFromRemote && !resumingFromController) {
      const trackPayload = buildTrackPayload(playing, duration);
      const shouldResetAutoplay = consumePendingResetAutoplayWs();
      sendCommand("PLAY", {
        ...trackPayload,
        currentTime: 0,
        queue: playlist.map((t) => t.id),
        ...(shouldResetAutoplay ? { resetAutoplay: true } : {}),
      });
    }

    return () => {
      el.removeEventListener("loadedmetadata", onLoadedMetadata);
    };
  }, [playing?.id, isController]);

  useEffect(() => {
    if (playlist.length > 0 && currentIndex >= 0) {
      syncPlaybackQueue(
        currentIndex,
        playlist.map((t) => ({ trackId: t.id })),
      );
    }
    if (sessionId && !isController && playlist.length > 0) {
      const ids = playlist.map((t) => t.id);
      const idsKey = JSON.stringify(ids);
      const remoteIds = remoteQueue ?? [];
      const remoteKey = JSON.stringify(remoteIds);
      // Nunca dispara REORDER_QUEUE só porque hydrateMissingTracks substituiu stubs mantendo os mesmos IDs
      // ou enquanto o estado remoto está sendo aplicado.
      if (isApplyingRemote.current || idsKey === remoteKey) {
        lastBroadcastQueueKeyRef.current = idsKey;
      } else if (idsKey !== lastBroadcastQueueKeyRef.current) {
        lastBroadcastQueueKeyRef.current = idsKey;
        sendCommand("REORDER_QUEUE", { queue: ids });
      }
    }
  }, [playlist, currentIndex]);

  // Pré-carregamento imediato na RAM: Pool Deslizante (Next +1 e Next +2)
  useEffect(() => {
    if (isController || currentIndex < 0 || playlist.length <= 1) {
      if (prefetch1Ref.current) {
        prefetch1Ref.current.removeAttribute("src");
        prefetch1Ref.current.load();
      }
      if (prefetch2Ref.current) {
        prefetch2Ref.current.removeAttribute("src");
        prefetch2Ref.current.load();
      }
      prefetchedIds.current = { next1: null, next2: null };
      return;
    }

    const next1 =
      repeatMode === "all" && playlist.length > 1
        ? playlist[(currentIndex + 1) % playlist.length]
        : playlist[currentIndex + 1];
    if (next1 && next1.id !== prefetchedIds.current.next1) {
      prefetchedIds.current.next1 = next1.id;
      if (prefetch1Ref.current) {
        prefetch1Ref.current.src = streamUrl(next1.id);
        prefetch1Ref.current.load();
      }
    } else if (!next1 && prefetch1Ref.current && prefetchedIds.current.next1) {
      prefetchedIds.current.next1 = null;
      prefetch1Ref.current.removeAttribute("src");
      prefetch1Ref.current.load();
    }

    const next2 =
      repeatMode === "all" && playlist.length > 2
        ? playlist[(currentIndex + 2) % playlist.length]
        : repeatMode === "all"
          ? undefined
          : playlist[currentIndex + 2];
    if (next2 && next2.id !== prefetchedIds.current.next2) {
      prefetchedIds.current.next2 = next2.id;
      if (prefetch2Ref.current) {
        prefetch2Ref.current.src = streamUrl(next2.id);
        prefetch2Ref.current.load();
      }
    } else if (!next2 && prefetch2Ref.current && prefetchedIds.current.next2) {
      prefetchedIds.current.next2 = null;
      prefetch2Ref.current.removeAttribute("src");
      prefetch2Ref.current.load();
    }
  }, [currentIndex, playlist, isController, repeatMode]);

  useEffect(() => {
    const handlePauseLocal = () => {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
    window.addEventListener("nocturnus:pause-local-audio", handlePauseLocal);
    return () => {
      window.removeEventListener(
        "nocturnus:pause-local-audio",
        handlePauseLocal,
      );
    };
  }, []);

  const handleTimeUpdate = () => {
    if (!audioRef.current || isController) return;
    const curr = audioRef.current.currentTime;
    const dur = audioRef.current.duration;
    setCurrentTime(curr);
    if (dur && !isNaN(dur) && dur !== duration) {
      setDuration(dur);
    }
  };

  return {
    volume,
    muted,
    toggleMute,
    handleVolume,
    prefetch1Ref,
    prefetch2Ref,
    handleTimeUpdate,
  };
}
