import { useEffect, useRef } from "react";
import { coverUrl } from "../../api/client";
import type { Track } from "../../screens/Album";
import type { RemoteTrackSummary } from "./playerHelpers";

interface UsePlayerMediaSessionParams {
  isController: boolean;
  playing: Track | undefined;
  remoteCurrentTrack?: RemoteTrackSummary;
  effectiveIsPlaying: boolean;
  effectiveCurrentTime: number;
  effectiveDuration: number;
  canNext: boolean;
  canPrev: boolean;
  togglePlay: () => void;
  playNext: () => void;
  playPrevious: () => void;
  handleSeekTime: (newTime: number) => void;
}

export function usePlayerMediaSession({
  isController,
  playing,
  remoteCurrentTrack,
  effectiveIsPlaying,
  effectiveCurrentTime,
  effectiveDuration,
  canNext,
  canPrev,
  togglePlay,
  playNext,
  playPrevious,
  handleSeekTime,
}: UsePlayerMediaSessionParams) {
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
    const ms =
      typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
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
      const next = Math.max(
        0,
        mediaActionsRef.current.effectiveCurrentTime - offset,
      );
      mediaActionsRef.current.handleSeekTime(next);
    });
    safeSetHandler("seekforward", (details) => {
      const offset = details.seekOffset ?? 10;
      const max = mediaActionsRef.current.effectiveDuration || Infinity;
      const next = Math.min(
        max,
        mediaActionsRef.current.effectiveCurrentTime + offset,
      );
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
    const ms =
      typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
    if (!ms) return;
    try {
      ms.setActionHandler(
        "previoustrack",
        canPrev ? () => mediaActionsRef.current.playPrevious() : null,
      );
      ms.setActionHandler(
        "nexttrack",
        canNext ? () => mediaActionsRef.current.playNext() : null,
      );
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
    ? remoteCurrentTrack?.trackId
    : playing?.id;
  const mediaTitle = isController
    ? remoteCurrentTrack?.title
    : playing?.title;
  const mediaArtist = isController
    ? remoteCurrentTrack?.artist
    : playing?.artist?.name?.replace(/\//g, ", ") || "";
  const mediaAlbum = isController
    ? remoteCurrentTrack?.album
    : playing?.album?.title || "";
  const mediaArtworkUrl = mediaTrackId
    ? coverUrl(
        isController ? remoteCurrentTrack?.coverUrl : playing?.coverPath,
        { trackId: mediaTrackId },
      )
    : "";

  useEffect(() => {
    const ms =
      typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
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
    const ms =
      typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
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
}
