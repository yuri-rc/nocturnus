import { useContext, useEffect, useMemo, useRef, useState } from "react";
import "./styles.css";
import * as Ph from "phosphor-react";
import { PlaylistContext } from "../../context/PlaylistContext";
import { useWs } from "../../context/WsContext";
import { useNavigate, useLocation } from "react-router-dom";
import {
  streamUrl,
  syncPlaybackQueue,
  coverUrl,
  getTracksBatch,
  recordPlay,
  getAutoplayTracks,
} from "../../api/client";
import { Track } from "../../screens/Album";
import { ProgressBar } from "../../components/ProgressBar";
import { VolumeControl } from "./VolumeControl";
import {
  RepeatMode,
  nextRepeatMode,
  resolveNextIndex,
  resolvePrevIndex,
} from "../../utils/queuePlayback";
import { shouldPrefetchAutoplay } from "../../utils/autoplaySession";

export function Player() {
  const navigate = useNavigate();
  const location = useLocation();
  const isLyrics = location.pathname === "/lyrics";
  const audioRef = useRef<HTMLAudioElement>(null);

  const {
    playing,
    playlist,
    setPlaylist,
    setPlaying,
    currentTime,
    setCurrentTime,
    queueOpen,
    setQueueOpen,
    shuffleEnabled,
    repeatMode,
    toggleShuffle,
    setShuffleMode,
    toggleRepeat,
    setRepeatMode,
    resetAutoplaySession,
    getAutoplaySession,
    appendAutoplayTracks,
    markAutoplayExhausted,
    consumePendingResetAutoplayWs,
    isFavorite,
    toggleFavorite,
  } = useContext(PlaylistContext);

  const {
    deviceId,
    sessionId,
    role,
    remoteState,
    deviceModalOpen,
    setDeviceModalOpen,
    sendCommand,
    sendStateUpdate,
    getServerNow,
    lastCommand,
    playInstanceId,
  } = useWs();

  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState<number>(() => {
    const v = localStorage.getItem("volume");
    return v != null && !isNaN(parseFloat(v)) ? parseFloat(v) : 1;
  });
  const [muted, setMuted] = useState<boolean>(
    () => localStorage.getItem("muted") === "1",
  );

  const isApplyingRemote = useRef(false);
  const pendingRemoteSeekRef = useRef<number | null>(null);
  const lastStateSyncAt = useRef(0);
  const lastTrackChangeAtRef = useRef(0);
  const trackCacheRef = useRef<Map<string, Track>>(new Map());
  const inFlightBatchRef = useRef<Set<string>>(new Set());
  const [controllerTime, setControllerTime] = useState(0);
  const isController = sessionId !== null && role === "controller";
  const prefetch1Ref = useRef<HTMLAudioElement>(null);
  const prefetch2Ref = useRef<HTMLAudioElement>(null);
  const prefetchedIds = useRef<{ next1: string | null; next2: string | null }>({
    next1: null,
    next2: null,
  });

  const isStubTrack = (t: Track | null | undefined): boolean =>
    !t || !t.title || t.title === t.id || t.title === "Faixa" || !t.artist?.name;

  const hydrateMissingTracks = (ids: string[]) => {
    const missing = ids.filter(
      (id) =>
        id &&
        !inFlightBatchRef.current.has(id) &&
        !trackCacheRef.current.has(id),
    );
    if (missing.length === 0) return;
    missing.forEach((id) => inFlightBatchRef.current.add(id));
    getTracksBatch(missing)
      .then((tracks) => {
        if (tracks.length === 0) return;
        const map = new Map<string, Track>();
        for (const t of tracks) {
          trackCacheRef.current.set(t.id, t);
          map.set(t.id, t);
        }
        setPlaylist((prev) => prev.map((item) => map.get(item.id) ?? item));
        setPlaying((prev) => (prev && map.has(prev.id) ? map.get(prev.id)! : prev));
      })
      .finally(() => {
        missing.forEach((id) => inFlightBatchRef.current.delete(id));
      });
  };

  const buildTrackPayload = (t: Track, fallbackDuration = 0) => ({
    trackId: t.id,
    title: t.title,
    artist: t.artist?.name || "",
    album: t.album?.title || "",
    coverUrl: t.coverPath
      ? t.coverPath.replace(/^http:\/\/(localhost|127\.0\.0\.1):3000/, "")
      : undefined,
    duration: t.duration || fallbackDuration || 0,
  });

  const currentIndex = playlist.findIndex((t) => t.id === playing?.id);
  const playlistRef = useRef(playlist);
  playlistRef.current = playlist;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const repeatModeRef = useRef(repeatMode);
  repeatModeRef.current = repeatMode;
  const shuffleEnabledRef = useRef(shuffleEnabled);
  shuffleEnabledRef.current = shuffleEnabled;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const autoplayInFlightRef = useRef(false);
  const autoplayLastErrorAtRef = useRef(0);
  const playNextAfterPrefetchRef = useRef(false);

  const stopPlaybackNormally = (
    fallbackTrack?: Track,
    fallbackDuration?: number,
  ) => {
    setIsPlaying(false);
    const targetTrack = fallbackTrack ?? playingRef.current;
    const targetDuration = fallbackDuration ?? duration;
    if (sessionId && !isController) {
      sendStateUpdate({
        currentTrack: targetTrack
          ? buildTrackPayload(targetTrack, targetDuration)
          : undefined,
        currentTime: 0,
        isPlaying: false,
        queue: playlistRef.current.map((t) => t.id),
        repeatMode: repeatModeRef.current,
        shuffleEnabled: shuffleEnabledRef.current,
      });
    }
  };

  const triggerAutoplayFetch = (mode: "prefetch" | "ended") => {
    const session = getAutoplaySession();
    const isOnline =
      typeof navigator === "undefined" ? true : navigator.onLine !== false;

    if (mode === "prefetch") {
      if (Date.now() - autoplayLastErrorAtRef.current < 15_000) return;
      const shouldFetch = shouldPrefetchAutoplay({
        queueLength: playlistRef.current.length,
        currentIndex: currentIndexRef.current,
        repeatModeOff: repeatModeRef.current === "off",
        isController,
        isOnline,
        inFlight: autoplayInFlightRef.current,
        hasSeed: session.seedTrackIds.length > 0,
        exhausted: session.exhausted,
      });
      if (!shouldFetch) return;
    } else {
      if (
        isController ||
        !playingRef.current ||
        repeatModeRef.current !== "off" ||
        !isOnline ||
        session.seedTrackIds.length === 0 ||
        session.exhausted
      ) {
        stopPlaybackNormally();
        return;
      }
      if (autoplayInFlightRef.current) {
        playNextAfterPrefetchRef.current = true;
        return;
      }
    }

    const reqSessionId = session.sessionId;
    const seedTrackIds = [...session.seedTrackIds];
    const excludeIds = Array.from(session.blacklist);
    const endedTrack = playingRef.current;
    const endedDuration = duration;

    autoplayInFlightRef.current = true;
    if (mode === "ended") {
      playNextAfterPrefetchRef.current = true;
    }

    getAutoplayTracks(seedTrackIds, excludeIds, 10)
      .then((result) => {
        if (result === null) {
          autoplayLastErrorAtRef.current = Date.now();
          if (playNextAfterPrefetchRef.current) {
            playNextAfterPrefetchRef.current = false;
            if (playingRef.current?.id === endedTrack?.id) {
              stopPlaybackNormally(endedTrack, endedDuration);
            }
          }
          return;
        }

        if (result.length === 0) {
          markAutoplayExhausted(reqSessionId);
          if (playNextAfterPrefetchRef.current) {
            playNextAfterPrefetchRef.current = false;
            if (playingRef.current?.id === endedTrack?.id) {
              stopPlaybackNormally(endedTrack, endedDuration);
            }
          }
          return;
        }

        const added = appendAutoplayTracks(reqSessionId, result);
        if (added.length === 0) {
          markAutoplayExhausted(reqSessionId);
          if (playNextAfterPrefetchRef.current) {
            playNextAfterPrefetchRef.current = false;
            if (playingRef.current?.id === endedTrack?.id) {
              stopPlaybackNormally(endedTrack, endedDuration);
            }
          }
          return;
        }

        if (playNextAfterPrefetchRef.current) {
          playNextAfterPrefetchRef.current = false;
          if (!endedTrack || playingRef.current?.id === endedTrack.id) {
            setPlaying(added[0]);
          }
        }
      })
      .finally(() => {
        autoplayInFlightRef.current = false;
      });
  };

  useEffect(() => {
    triggerAutoplayFetch("prefetch");
  }, [currentIndex, playlist.length, playing?.id, repeatMode, isController]);

  const displayTrack =
    isController && remoteState?.currentTrack
      ? {
          title: remoteState.currentTrack.title,
          artistName: remoteState.currentTrack.artist,
          coverPath: remoteState.currentTrack.coverUrl || "",
        }
      : playing
        ? {
            title: playing.title,
            artistName: playing.artist?.name?.replace(/\//g, ", ") || "",
            coverPath: playing.coverPath || "",
          }
        : null;

  const effectiveIsPlaying = isController
    ? (remoteState?.isPlaying ?? false)
    : isPlaying;

  const effectiveCurrentTime = isController ? controllerTime : currentTime;

  const effectiveDuration =
    isController && remoteState?.currentTrack?.duration
      ? remoteState.currentTrack.duration
      : duration;

  const effectiveShuffle = isController
    ? (remoteState?.shuffleEnabled ?? false)
    : shuffleEnabled;

  const effectiveRepeatMode: RepeatMode = isController
    ? (remoteState?.repeatMode ?? "off")
    : repeatMode;

  const canNext = useMemo(() => {
    if (isController) {
      const q = remoteState?.queue ?? [];
      const tid = remoteState?.currentTrack?.trackId;
      const idx = tid ? q.indexOf(tid) : -1;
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
    remoteState?.queue,
    remoteState?.currentTrack?.trackId,
    effectiveRepeatMode,
    currentIndex,
    playlist.length,
    repeatMode,
  ]);

  const canPrev = useMemo(() => {
    if (!displayTrack) return false;
    if (isController) {
      const q = remoteState?.queue ?? [];
      const tid = remoteState?.currentTrack?.trackId;
      const idx = tid ? q.indexOf(tid) : -1;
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
    displayTrack,
    isController,
    remoteState?.queue,
    remoteState?.currentTrack?.trackId,
    effectiveRepeatMode,
    effectiveCurrentTime,
    currentIndex,
    repeatMode,
    playlist.length,
    currentTime,
  ]);

  function playNext() {
    if (isController) {
      if (!canNext) return;
      sendCommand("NEXT");
    } else {
      if (!playing) return;
      const nextIdx = resolveNextIndex(
        currentIndex,
        playlist.length,
        repeatMode,
      );
      if (nextIdx !== null && playlist[nextIdx]) {
        setPlaying(playlist[nextIdx]);
      }
    }
  }

  function playPrevious() {
    if (isController) {
      if (!canPrev) return;
      if (effectiveCurrentTime > 3) {
        sendCommand("SEEK", { currentTime: 0 });
      } else {
        sendCommand("PREV");
      }
    } else {
      if (!playing) return;
      const currPos = audioRef.current?.currentTime ?? currentTime;
      if (currPos > 3) {
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
        }
        setCurrentTime(0);
        if (sessionId && !isApplyingRemote.current) {
          sendCommand("SEEK", { currentTime: 0 });
        }
        return;
      }
      const prevIdx = resolvePrevIndex(
        currentIndex,
        playlist.length,
        repeatMode,
      );
      if (prevIdx !== null && playlist[prevIdx]) {
        setPlaying(playlist[prevIdx]);
      } else {
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
        }
        setCurrentTime(0);
        if (sessionId && !isApplyingRemote.current) {
          sendCommand("SEEK", { currentTime: 0 });
        }
      }
    }
  }

  const handleToggleShuffle = () => {
    if (!displayTrack) return;
    if (isController) {
      sendCommand("SET_SHUFFLE", { enabled: !effectiveShuffle });
      return;
    }
    toggleShuffle();
  };

  const handleToggleRepeat = () => {
    if (!displayTrack) return;
    const next = nextRepeatMode(effectiveRepeatMode);
    if (isController) {
      sendCommand("SET_REPEAT", { repeatMode: next });
      return;
    }
    setRepeatMode(next);
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  const handleSeekTime = (newTime: number) => {
    if (isController) {
      sendCommand("SEEK", { currentTime: newTime });
    } else {
      setCurrentTime(newTime);
      if (audioRef.current) {
        audioRef.current.currentTime = newTime;
      }
      if (sessionId && !isApplyingRemote.current) {
        sendCommand("SEEK", { currentTime: newTime });
      }
    }
  };

  const togglePlay = () => {
    if (isController) {
      if (effectiveIsPlaying) {
        sendCommand("PAUSE");
      } else {
        sendCommand("PLAY", {
          trackId: remoteState?.currentTrack?.trackId || playing?.id,
          currentTime: effectiveCurrentTime,
        });
      }
    } else {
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
    }
  };

  const mediaActionsRef = useRef({
    togglePlay,
    playNext,
    playPrevious,
    handleSeekTime,
    canNext,
    canPrev,
    effectiveIsPlaying,
    effectiveCurrentTime,
    effectiveDuration,
  });
  mediaActionsRef.current = {
    togglePlay,
    playNext,
    playPrevious,
    handleSeekTime,
    canNext,
    canPrev,
    effectiveIsPlaying,
    effectiveCurrentTime,
    effectiveDuration,
  };

  useEffect(() => {
    const ms = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
    if (!ms) return;
    const safeSetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null,
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported MediaSession actions
      }
    };

    safeSetHandler("play", () => {
      if (!mediaActionsRef.current.effectiveIsPlaying) {
        mediaActionsRef.current.togglePlay();
      }
    });
    safeSetHandler("pause", () => {
      if (mediaActionsRef.current.effectiveIsPlaying) {
        mediaActionsRef.current.togglePlay();
      }
    });
    safeSetHandler("seekto", (details) => {
      if (typeof details.seekTime === "number") {
        mediaActionsRef.current.handleSeekTime(details.seekTime);
      }
    });
    safeSetHandler("seekbackward", (details) => {
      const offset = details.seekOffset ?? 10;
      const next = Math.max(0, mediaActionsRef.current.effectiveCurrentTime - offset);
      mediaActionsRef.current.handleSeekTime(next);
    });
    safeSetHandler("seekforward", (details) => {
      const offset = details.seekOffset ?? 10;
      const max = mediaActionsRef.current.effectiveDuration || Infinity;
      const next = Math.min(max, mediaActionsRef.current.effectiveCurrentTime + offset);
      mediaActionsRef.current.handleSeekTime(next);
    });

    return () => {
      safeSetHandler("play", null);
      safeSetHandler("pause", null);
      safeSetHandler("seekto", null);
      safeSetHandler("seekbackward", null);
      safeSetHandler("seekforward", null);
      safeSetHandler("previoustrack", null);
      safeSetHandler("nexttrack", null);
    };
  }, []);

  useEffect(() => {
    const ms = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
    if (!ms) return;
    try {
      ms.setActionHandler("previoustrack", canPrev ? () => mediaActionsRef.current.playPrevious() : null);
      ms.setActionHandler("nexttrack", canNext ? () => mediaActionsRef.current.playNext() : null);
    } catch {
      // Ignore unsupported MediaSession actions
    }
  }, [canPrev, canNext]);

  useEffect(() => {
    const unsubscribe = window.electronAPI?.onMediaCommand?.((cmd) => {
      const actions = mediaActionsRef.current;
      switch (cmd.type) {
        case "play":
          if (!actions.effectiveIsPlaying) actions.togglePlay();
          break;
        case "pause":
        case "stop":
          if (actions.effectiveIsPlaying) actions.togglePlay();
          break;
        case "playpause":
          actions.togglePlay();
          break;
        case "next":
          if (actions.canNext) actions.playNext();
          break;
        case "previous":
          if (actions.canPrev) actions.playPrevious();
          break;
        case "seekBy":
          if (typeof cmd.offsetSeconds === "number") {
            const max = actions.effectiveDuration || Infinity;
            const next = Math.max(
              0,
              Math.min(max, actions.effectiveCurrentTime + cmd.offsetSeconds),
            );
            actions.handleSeekTime(next);
          }
          break;
        case "seekTo":
          if (typeof cmd.positionSeconds === "number") {
            const max = actions.effectiveDuration || Infinity;
            const next = Math.max(0, Math.min(max, cmd.positionSeconds));
            actions.handleSeekTime(next);
          }
          break;
      }
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  const mediaTrackId = isController
    ? remoteState?.currentTrack?.trackId
    : playing?.id;
  const mediaTitle = isController
    ? remoteState?.currentTrack?.title
    : playing?.title;
  const mediaArtist = isController
    ? remoteState?.currentTrack?.artist
    : playing?.artist?.name?.replace(/\//g, ", ") || "";
  const mediaAlbum = isController
    ? remoteState?.currentTrack?.album
    : playing?.album?.title || "";
  const mediaArtworkUrl = mediaTrackId
    ? coverUrl(
        isController ? remoteState?.currentTrack?.coverUrl : playing?.coverPath,
        { trackId: mediaTrackId },
      )
    : "";

  useEffect(() => {
    const ms = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
    if (ms) {
      if (mediaTrackId && mediaTitle) {
        ms.metadata = new MediaMetadata({
          title: mediaTitle,
          artist: mediaArtist || "",
          album: mediaAlbum || "",
          artwork: mediaArtworkUrl ? [{ src: mediaArtworkUrl }] : [],
        });
        ms.playbackState = effectiveIsPlaying ? "playing" : "paused";
      } else {
        ms.metadata = null;
        ms.playbackState = "none";
      }
    }

    window.electronAPI?.updateMediaState?.({
      trackId: mediaTrackId || undefined,
      title: mediaTitle || undefined,
      artist: mediaArtist || undefined,
      album: mediaAlbum || undefined,
      artworkUrl: mediaArtworkUrl || undefined,
      duration: effectiveDuration || 0,
      playbackStatus: !mediaTrackId
        ? "Stopped"
        : effectiveIsPlaying
          ? "Playing"
          : "Paused",
      canGoNext: canNext,
      canGoPrevious: canPrev,
    });
  }, [
    mediaTrackId,
    mediaTitle,
    mediaArtist,
    mediaAlbum,
    mediaArtworkUrl,
    effectiveDuration,
    effectiveIsPlaying,
    canNext,
    canPrev,
  ]);

  useEffect(() => {
    const ms = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
    if (!ms || typeof ms.setPositionState !== "function") return;
    if (!mediaTrackId || !effectiveDuration || effectiveDuration <= 0) return;
    try {
      ms.setPositionState({
        duration: effectiveDuration,
        playbackRate: 1,
        position: Math.max(0, Math.min(effectiveDuration, effectiveCurrentTime)),
      });
    } catch {
      // Ignore invalid position state transitions
    }
  }, [mediaTrackId, effectiveDuration, effectiveCurrentTime]);

  const buildStubOrCachedTrack = (
    tid: string,
    rt?: {
      trackId: string;
      title: string;
      artist: string;
      album: string;
      coverUrl?: string;
      duration: number;
    },
  ): Track => {
    const cached = trackCacheRef.current.get(tid);
    if (cached && !isStubTrack(cached)) return cached;
    const existing = playlist.find((t) => t.id === tid && !isStubTrack(t));
    if (existing) {
      trackCacheRef.current.set(tid, existing);
      return existing;
    }
    const isCurrent = rt && tid === rt.trackId;
    return {
      id: tid,
      title: isCurrent && rt.title && rt.title !== tid ? rt.title : "Carregando...",
      artist: {
        id: "",
        name: isCurrent ? rt.artist : "",
        coverPath: "",
      },
      album: {
        id: "",
        title: isCurrent ? rt.album : "",
        coverPath: "",
      },
      coverPath:
        coverUrl(isCurrent ? rt.coverUrl : undefined, { trackId: tid }) || "",
      duration: isCurrent ? rt.duration : 0,
      formattedDuration: formatTime(isCurrent ? rt.duration : 0),
      filePath: "",
      trackNumber: 1,
      fileSize: null,
      bitrate: null,
      deezerId: null,
      isrc: null,
      popularity: null,
      previewUrl: null,
      createdAt: "",
      lyrics: null,
    } as Track;
  };

  const syncQueueFromIds = (
    queueIds: string[],
    rt?: {
      trackId: string;
      title: string;
      artist: string;
      album: string;
      coverUrl?: string;
      duration: number;
    },
  ) => {
    if (!queueIds || queueIds.length === 0) return;
    const currentIds = playlist.map((t) => t.id);
    if (JSON.stringify(currentIds) !== JSON.stringify(queueIds)) {
      const missingIds: string[] = [];
      const newPlaylist = queueIds.map((tid) => {
        const resolved = buildStubOrCachedTrack(tid, rt);
        if (isStubTrack(resolved)) missingIds.push(tid);
        return resolved;
      });
      setPlaylist(newPlaylist);
      if (missingIds.length > 0) {
        hydrateMissingTracks(missingIds);
      }
    }
  };

  // Synchronize remoteState updates on Player and Controller devices
  useEffect(() => {
    if (!remoteState || !sessionId) return;
    if (
      !isController &&
      remoteState.fromDeviceId &&
      deviceId &&
      remoteState.fromDeviceId === deviceId
    ) {
      return; // Ignore our own echo in player mode
    }

    const rt = remoteState.currentTrack;

    if (isController) {
      if (rt && (rt.trackId !== playing?.id || isStubTrack(playing))) {
        const resolved = buildStubOrCachedTrack(rt.trackId, rt);
        setPlaying(resolved);
        if (isStubTrack(resolved)) {
          hydrateMissingTracks([rt.trackId]);
        }
      }
      if (remoteState.queue && remoteState.queue.length > 0) {
        syncQueueFromIds(remoteState.queue, rt);
      }
      return;
    }

    isApplyingRemote.current = true;
    const delta =
      remoteState.isPlaying && remoteState.timestamp
        ? Math.max(0, (getServerNow() - remoteState.timestamp) / 1000)
        : 0;
    const rawSyncedTime = (remoteState.currentTime ?? 0) + delta;
    const syncedTime =
      rt?.duration && rt.duration > 0
        ? Math.min(rawSyncedTime, rt.duration)
        : rawSyncedTime;

    if (rt && rt.trackId !== playingRef.current?.id) {
      pendingRemoteSeekRef.current = syncedTime > 0 ? syncedTime : null;
      const resolved = buildStubOrCachedTrack(rt.trackId, rt);
      setPlaying(resolved);
      if (isStubTrack(resolved)) {
        hydrateMissingTracks([rt.trackId]);
      }
      if (typeof remoteState.currentTime === "number") {
        setCurrentTime(syncedTime);
      }
      setIsPlaying(remoteState.isPlaying);
    } else {
      if (rt && isStubTrack(playingRef.current)) {
        const resolved = buildStubOrCachedTrack(rt.trackId, rt);
        if (!isStubTrack(resolved)) setPlaying(resolved);
        else hydrateMissingTracks([rt.trackId]);
      }
      if (remoteState.isPlaying !== isPlaying) {
        if (remoteState.isPlaying) {
          audioRef.current?.play().catch(() => {});
          setIsPlaying(true);
        } else {
          audioRef.current?.pause();
          setIsPlaying(false);
        }
      }
      if (
        typeof remoteState.currentTime === "number" &&
        audioRef.current &&
        Math.abs(audioRef.current.currentTime - syncedTime) > 2.0
      ) {
        const recentlyChanged = Date.now() - lastTrackChangeAtRef.current < 1500;
        if (
          !(
            recentlyChanged &&
            syncedTime < 1.0 &&
            audioRef.current.currentTime > 0.5
          )
        ) {
          audioRef.current.currentTime = syncedTime;
          setCurrentTime(syncedTime);
        }
      }
    }

    // Synchronize Queue if remoteState has a queue
    if (remoteState.queue && remoteState.queue.length > 0) {
      syncQueueFromIds(remoteState.queue, rt);
    }
    if (
      remoteState.repeatMode &&
      remoteState.repeatMode !== repeatModeRef.current
    ) {
      setRepeatMode(remoteState.repeatMode);
    }
    if (
      typeof remoteState.shuffleEnabled === "boolean" &&
      remoteState.shuffleEnabled !== shuffleEnabledRef.current
    ) {
      setShuffleMode(remoteState.shuffleEnabled);
    }

    const timer = setTimeout(() => {
      isApplyingRemote.current = false;
    }, 300);
    return () => clearTimeout(timer);
  }, [remoteState, sessionId, isController, deviceId]);

  // React to incoming remote COMMANDs on Player device
  useEffect(() => {
    if (!lastCommand || isController || !sessionId) return;
    isApplyingRemote.current = true;
    const { action, payload, timestamp } = lastCommand;
    const delta = timestamp
      ? Math.max(0, (getServerNow() - timestamp) / 1000)
      : 0;

    if (action === "PAUSE") {
      audioRef.current?.pause();
      setIsPlaying(false);
    } else if (action === "PLAY") {
      if (payload?.resetAutoplay === true) {
        const seedIds =
          Array.isArray(payload?.queue) && payload.queue.length > 0
            ? payload.queue.map((id: any) => String(id))
            : payload?.trackId
              ? [String(payload.trackId)]
              : [];
        if (seedIds.length > 0) {
          resetAutoplaySession(seedIds);
        }
      }
      if (Array.isArray(payload?.queue) && payload.queue.length > 0) {
        syncQueueFromIds(payload.queue, payload?.trackId ? payload : undefined);
      }
      if (payload?.trackId && payload.trackId !== playingRef.current?.id) {
        const targetPos =
          typeof payload?.currentTime === "number"
            ? payload.currentTime + delta
            : 0;
        pendingRemoteSeekRef.current = targetPos > 0 ? targetPos : null;
        const resolved = buildStubOrCachedTrack(payload.trackId, payload);
        setPlaying(resolved);
        if (isStubTrack(resolved)) {
          hydrateMissingTracks([payload.trackId]);
        }
        setCurrentTime(targetPos);
        setIsPlaying(true);
      } else {
        if (
          typeof payload?.currentTime === "number" &&
          audioRef.current &&
          (!payload?.trackId || payload.trackId === playingRef.current?.id)
        ) {
          const target = payload.currentTime + delta;
          audioRef.current.currentTime = target;
          setCurrentTime(target);
        }
        audioRef.current?.play().catch(() => {});
        setIsPlaying(true);
      }
    } else if (action === "REORDER_QUEUE" && Array.isArray(payload?.queue)) {
      syncQueueFromIds(payload.queue);
    } else if (action === "SEEK" && typeof payload?.currentTime === "number") {
      const target = payload.currentTime + delta;
      if (audioRef.current) audioRef.current.currentTime = target;
      setCurrentTime(target);
    } else if (action === "SET_REPEAT") {
      const mode = payload?.repeatMode;
      if (mode === "off" || mode === "all" || mode === "one") {
        setRepeatMode(mode);
        sendStateUpdate({
          currentTrack: playingRef.current
            ? buildTrackPayload(playingRef.current, duration)
            : undefined,
          currentTime:
            audioRef.current?.currentTime ?? currentTimeRef.current,
          isPlaying: isPlayingRef.current,
          queue: playlistRef.current.map((t) => t.id),
          repeatMode: mode,
          shuffleEnabled: shuffleEnabledRef.current,
        });
      }
    } else if (action === "SET_SHUFFLE") {
      if (typeof payload?.enabled === "boolean") {
        const nextQueue = setShuffleMode(payload.enabled);
        sendStateUpdate({
          currentTrack: playingRef.current
            ? buildTrackPayload(playingRef.current, duration)
            : undefined,
          currentTime:
            audioRef.current?.currentTime ?? currentTimeRef.current,
          isPlaying: isPlayingRef.current,
          queue: nextQueue.map((t) => t.id),
          repeatMode: repeatModeRef.current,
          shuffleEnabled: payload.enabled,
        });
      }
    } else if (action === "NEXT" && playlistRef.current.length > 0) {
      const nextIdx = resolveNextIndex(
        currentIndexRef.current,
        playlistRef.current.length,
        repeatModeRef.current,
      );
      if (nextIdx !== null && playlistRef.current[nextIdx]) {
        pendingRemoteSeekRef.current = null;
        setCurrentTime(0);
        setPlaying(playlistRef.current[nextIdx]);
      }
    } else if (action === "PREV" && playlistRef.current.length > 0) {
      const prevIdx = resolvePrevIndex(
        currentIndexRef.current,
        playlistRef.current.length,
        repeatModeRef.current,
      );
      if (prevIdx !== null && playlistRef.current[prevIdx]) {
        pendingRemoteSeekRef.current = null;
        setCurrentTime(0);
        setPlaying(playlistRef.current[prevIdx]);
      }
    }

    const timer = setTimeout(() => {
      isApplyingRemote.current = false;
    }, 300);
    return () => clearTimeout(timer);
  }, [lastCommand, isController, sessionId]);

  // Smooth real-time timeline interpolation in Controller mode
  useEffect(() => {
    if (!isController) return;
    const baseTime = remoteState?.currentTime ?? 0;
    const baseTs = remoteState?.timestamp ?? getServerNow();
    const maxDur = remoteState?.currentTrack?.duration || 0;

    const update = () => {
      if (!remoteState?.isPlaying) {
        setControllerTime(baseTime);
        return;
      }
      const elapsed = Math.max(0, (getServerNow() - baseTs) / 1000);
      const next = baseTime + elapsed;
      setControllerTime(maxDur > 0 ? Math.min(next, maxDur) : next);
    };

    update();
    if (!remoteState?.isPlaying) return;
    const interval = window.setInterval(update, 500);
    return () => clearInterval(interval);
  }, [
    isController,
    remoteState?.currentTime,
    remoteState?.isPlaying,
    remoteState?.timestamp,
    remoteState?.currentTrack?.duration,
  ]);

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
    if (!sessionId || isController || isApplyingRemote.current) return;
    sendStateUpdate({
      currentTrack: playingRef.current
        ? buildTrackPayload(playingRef.current, duration)
        : undefined,
      currentTime: audioRef.current?.currentTime ?? currentTimeRef.current,
      isPlaying: isPlayingRef.current,
      queue: playlistRef.current.map((t) => t.id),
      repeatMode,
      shuffleEnabled,
    });
  }, [shuffleEnabled, repeatMode, sessionId, isController]);

  useEffect(() => {
    if (isController || !audioRef.current || !playing) return;
    lastTrackChangeAtRef.current = Date.now();
    const url = streamUrl(playing.id);
    audioRef.current.src = url;
    audioRef.current.load();
    const shouldPlay =
      !isApplyingRemote.current || remoteState?.isPlaying !== false;
    if (shouldPlay) {
      audioRef.current.play().catch(() => {});
    } else {
      audioRef.current.pause();
    }

    const initialSeek = pendingRemoteSeekRef.current ?? 0;
    pendingRemoteSeekRef.current = null;
    setCurrentTime(initialSeek);

    const onLoadedMetadata = () => {
      if (!audioRef.current) return;
      setDuration(audioRef.current.duration || playing.duration || 0);
      if (initialSeek > 0) {
        audioRef.current.currentTime = initialSeek;
      }
    };
    audioRef.current.addEventListener("loadedmetadata", onLoadedMetadata, {
      once: true,
    });

    if (sessionId && !isApplyingRemote.current) {
      const trackPayload = buildTrackPayload(playing, duration);
      const shouldResetAutoplay = consumePendingResetAutoplayWs();
      sendCommand("PLAY", {
        ...trackPayload,
        currentTime: 0,
        queue: playlist.map((t) => t.id),
        ...(shouldResetAutoplay ? { resetAutoplay: true } : {}),
      });
    }
  }, [playing?.id, isController]);

  useEffect(() => {
    if (playlist.length > 0 && currentIndex >= 0) {
      syncPlaybackQueue(
        currentIndex,
        playlist.map((t) => ({ trackId: t.id })),
      );
    }
    if (
      sessionId &&
      !isController &&
      !isApplyingRemote.current &&
      playlist.length > 0
    ) {
      const ids = playlist.map((t) => t.id);
      const remoteIds = remoteState?.queue ?? [];
      if (JSON.stringify(ids) !== JSON.stringify(remoteIds)) {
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

    // Next +1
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

    // Next +2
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

  const handleTimeUpdate = () => {
    if (!audioRef.current || isController) return;
    const curr = audioRef.current.currentTime;
    const dur = audioRef.current.duration;
    setCurrentTime(curr);
    if (dur && !isNaN(dur) && dur !== duration) {
      setDuration(dur);
    }
  };

  const activeTrackId = isController
    ? (remoteState?.currentTrack?.trackId ?? null)
    : (playing?.id ?? null);

  const playAccRef = useRef<{
    trackId: string;
    duration: number;
    accumulatedSec: number;
    clientEventId: string;
    playInstanceId: string | null;
    initialFlushed: boolean;
    finalFlushed: boolean;
  } | null>(null);

  const genClientEventId = () =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const flushPlayAcc = (
    acc: NonNullable<typeof playAccRef.current>,
    final: boolean,
  ) => {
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
        duration: effectiveDuration || playing?.duration || 0,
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
    const dur = effectiveDuration || playing?.duration || 0;
    if (dur > 0) playAccRef.current.duration = dur;
    if (playInstanceId && !playAccRef.current.playInstanceId) {
      playAccRef.current.playInstanceId = playInstanceId;
    }
  }, [activeTrackId, effectiveDuration, playing?.duration, playInstanceId]);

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
    const handlePauseLocal = () => {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
    window.addEventListener("nocturnus:pause-local-audio", handlePauseLocal);
    return () => {
      window.removeEventListener("nocturnus:pause-local-audio", handlePauseLocal);
    };
  }, []);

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

  return (
    <footer className="main-footer">
      <audio
        ref={audioRef}
        onTimeUpdate={handleTimeUpdate}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          if (playAccRef.current) {
            flushPlayAcc(playAccRef.current, true);
          }
          if (
            playing &&
            (repeatMode === "one" ||
              (repeatMode === "all" && playlist.length === 1))
          ) {
            playAccRef.current = {
              trackId: playing.id,
              duration: duration || playing.duration || 0,
              accumulatedSec: 0,
              clientEventId: genClientEventId(),
              playInstanceId: null,
              initialFlushed: false,
              finalFlushed: false,
            };
            if (audioRef.current) {
              audioRef.current.currentTime = 0;
              audioRef.current.play().catch(() => {});
            }
            setCurrentTime(0);
            setIsPlaying(true);
            if (sessionId && !isController) {
              sendCommand("PLAY", {
                ...buildTrackPayload(playing, duration),
                currentTime: 0,
                queue: playlist.map((t) => t.id),
              });
            }
            return;
          }
          const nextIdx = resolveNextIndex(
            currentIndex,
            playlist.length,
            repeatMode,
          );
          if (nextIdx !== null && playlist[nextIdx]) {
            setPlaying(playlist[nextIdx]);
          } else if (!isController && playing && repeatMode === "off") {
            triggerAutoplayFetch("ended");
          } else {
            stopPlaybackNormally();
          }
        }}
      />
      <audio ref={prefetch1Ref} preload="auto" muted style={{ display: "none" }} />
      <audio ref={prefetch2Ref} preload="auto" muted style={{ display: "none" }} />
      <section style={{ flex: 1, overflow: "hidden" }}>
        {!!displayTrack && (
          <>
            {displayTrack.coverPath ? (
              <img src={displayTrack.coverPath} alt="" />
            ) : (
              <div className="cover-placeholder" />
            )}
            <div>
              <h2>{displayTrack.title}</h2>
              <p>{displayTrack.artistName}</p>
            </div>
          </>
        )}
      </section>
      <section className="player-control">
        <div>
          <button
            type="button"
            className={`player-action${effectiveShuffle ? " active" : ""}`}
            onClick={handleToggleShuffle}
            disabled={!displayTrack}
            aria-pressed={effectiveShuffle}
            aria-label="Ordem aleatória"
            title={
              effectiveShuffle
                ? "Desativar ordem aleatória"
                : "Ativar ordem aleatória"
            }
          >
            <Ph.Shuffle size={20} weight="bold" />
          </button>
          <div>
            <button onClick={playPrevious} disabled={!canPrev}>
              <Ph.SkipBack size={22} weight="fill" />
            </button>
            <button
              className="play-button-container"
              onClick={togglePlay}
              disabled={!displayTrack}
            >
              {effectiveIsPlaying && <Ph.Pause size={20} weight="fill" />}
              {!effectiveIsPlaying && !!displayTrack && (
                <Ph.Play size={20} weight="fill" />
              )}
              {!effectiveIsPlaying && !displayTrack && (
                <Ph.Square size={20} weight="fill" />
              )}
            </button>
            <button onClick={playNext} disabled={!canNext}>
              <Ph.SkipForward size={22} weight="fill" />
            </button>
          </div>
          <button
            type="button"
            className={`player-action${effectiveRepeatMode !== "off" ? " active" : ""}`}
            onClick={handleToggleRepeat}
            disabled={!displayTrack}
            aria-pressed={effectiveRepeatMode !== "off"}
            aria-label={
              effectiveRepeatMode === "one"
                ? "Repetindo música atual"
                : effectiveRepeatMode === "all"
                  ? "Repetindo fila"
                  : "Repetir"
            }
            title={
              effectiveRepeatMode === "off"
                ? "Repetir fila"
                : effectiveRepeatMode === "all"
                  ? "Repetir música atual"
                  : "Desativar repetição"
            }
          >
            {effectiveRepeatMode === "one" ? (
              <Ph.RepeatOnce size={20} weight="bold" />
            ) : (
              <Ph.Repeat size={20} weight="bold" />
            )}
          </button>
        </div>
        <div className="slider-container">
          <p>{formatTime(effectiveCurrentTime)}</p>
          <ProgressBar
            value={effectiveCurrentTime}
            max={effectiveDuration || 100}
            onChange={handleSeekTime}
            ariaLabel="Progresso da música"
          />
          <p>{formatTime(effectiveDuration)}</p>
        </div>
      </section>
      <section style={{ flex: 1, justifyContent: "flex-end" }}>
        {(() => {
          const currentTrackId = activeTrackId ?? "";
          const isCurrentFavorite = currentTrackId
            ? isFavorite(currentTrackId)
            : false;
          return (
            <button
              className={`player-action${isCurrentFavorite ? " active" : ""}`}
              aria-pressed={isCurrentFavorite}
              aria-label={
                isCurrentFavorite ? "Remover dos favoritos" : "Favoritar"
              }
              disabled={!currentTrackId}
              onClick={() => {
                if (currentTrackId) {
                  void toggleFavorite(currentTrackId);
                }
              }}
            >
              <Ph.Heart
                size={24}
                weight={isCurrentFavorite ? "fill" : "bold"}
              />
            </button>
          );
        })()}
        <button
          className={`lyrics-button${isLyrics ? " active" : ""}`}
          aria-pressed={isLyrics}
          disabled={!displayTrack && !isLyrics}
          onClick={() => (isLyrics ? navigate(-1) : navigate("/lyrics"))}
        >
          <Ph.MicrophoneStage size={24} weight="bold" />
        </button>
        <button
          className={`queue-button${queueOpen ? " active" : ""}`}
          aria-pressed={queueOpen}
          aria-label="Fila"
          disabled={!displayTrack && !queueOpen && playlist.length === 0}
          onClick={() => {
            const next = !queueOpen;
            setQueueOpen(next);
            if (next) setDeviceModalOpen(false);
          }}
        >
          <Ph.Queue size={24} weight="bold" />
        </button>
        <button
          className={`player-action${deviceModalOpen ? " active" : ""}`}
          aria-pressed={deviceModalOpen}
          aria-label="Dispositivos"
          title={
            sessionId
              ? `Conectado à sessão (${role === "player" ? "🔊 Player" : "🔇 Controller"})`
              : "Conectar a um dispositivo"
          }
          onClick={() => {
            const next = !deviceModalOpen;
            setDeviceModalOpen(next);
            if (next) setQueueOpen(false);
          }}
        >
          <Ph.Monitor size={24} weight="bold" />
        </button>
        <VolumeControl
          volume={volume}
          muted={muted}
          onToggleMute={toggleMute}
          onVolumeChange={handleVolume}
          disabled={isController}
        />
      </section>
    </footer>
  );
}
