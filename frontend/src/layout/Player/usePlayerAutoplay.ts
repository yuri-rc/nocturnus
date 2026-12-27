import { useEffect, useRef, type MutableRefObject } from "react";
import { getAutoplayTracks } from "../../api/client";
import type { Track } from "../../screens/Album";
import { shouldPrefetchAutoplay } from "../../utils/autoplaySession";
import type { RepeatMode } from "../../utils/queuePlayback";
import { buildTrackPayload } from "./playerHelpers";

interface AutoplaySessionSnapshot {
  sessionId: number;
  seedTrackIds: string[];
  blacklist: Set<string>;
  exhausted: boolean;
}

interface UsePlayerAutoplayParams {
  playlist: Track[];
  currentIndex: number;
  playing: Track | undefined;
  repeatMode: RepeatMode;
  duration: number;
  sessionId: string | null;
  isController: boolean;
  playlistRef: MutableRefObject<Track[]>;
  currentIndexRef: MutableRefObject<number>;
  repeatModeRef: MutableRefObject<RepeatMode>;
  shuffleEnabledRef: MutableRefObject<boolean>;
  playingRef: MutableRefObject<Track | undefined>;
  setPlaying: (track: Track | undefined) => void;
  setIsPlaying: (playing: boolean) => void;
  sendStateUpdate: (state: {
    currentTrack?: ReturnType<typeof buildTrackPayload>;
    currentTime: number;
    isPlaying: boolean;
    queue: string[];
    repeatMode: RepeatMode;
    shuffleEnabled: boolean;
  }) => void;
  getAutoplaySession: () => AutoplaySessionSnapshot;
  appendAutoplayTracks: (sessionId: number, tracks: Track[]) => Track[];
  markAutoplayExhausted: (sessionId: number) => void;
}

export function usePlayerAutoplay({
  playlist,
  currentIndex,
  playing,
  repeatMode,
  duration,
  sessionId,
  isController,
  playlistRef,
  currentIndexRef,
  repeatModeRef,
  shuffleEnabledRef,
  playingRef,
  setPlaying,
  setIsPlaying,
  sendStateUpdate,
  getAutoplaySession,
  appendAutoplayTracks,
  markAutoplayExhausted,
}: UsePlayerAutoplayParams) {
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

  return {
    stopPlaybackNormally,
    triggerAutoplayFetch,
  };
}
