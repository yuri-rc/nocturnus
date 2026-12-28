import {
  useEffect,
  useState,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from "react";
import type { Track } from "../../screens/Album";
import {
  resolveNextIndex,
  resolvePrevIndex,
  type RepeatMode,
} from "../../utils/queuePlayback";
import { buildTrackPayload, type RemoteTrackSummary } from "./playerHelpers";

export interface PlayerSyncRefs {
  audioRef: RefObject<HTMLAudioElement | null>;
  isApplyingRemote: MutableRefObject<boolean>;
  pendingRemoteSeekRef: MutableRefObject<number | null>;
  lastTrackChangeAtRef: MutableRefObject<number>;
  playlistRef: MutableRefObject<Track[]>;
  currentIndexRef: MutableRefObject<number>;
  repeatModeRef: MutableRefObject<RepeatMode>;
  shuffleEnabledRef: MutableRefObject<boolean>;
  isPlayingRef: MutableRefObject<boolean>;
  currentTimeRef: MutableRefObject<number>;
  playingRef: MutableRefObject<Track | undefined>;
}

interface RemoteStateSnapshot {
  fromDeviceId?: string;
  currentTrack?: RemoteTrackSummary;
  currentTime?: number;
  isPlaying: boolean;
  timestamp?: number;
  queue?: string[];
  repeatMode?: RepeatMode;
  shuffleEnabled?: boolean;
}

interface UsePlayerWsSyncParams {
  sessionId: string | null;
  deviceId: string | null;
  isController: boolean;
  remoteState: RemoteStateSnapshot | null;
  lastCommand: { action: string; payload?: any; timestamp?: number } | null;
  playing: Track | undefined;
  isPlaying: boolean;
  duration: number;
  repeatMode: RepeatMode;
  shuffleEnabled: boolean;
  refs: PlayerSyncRefs;
  setPlaying: Dispatch<SetStateAction<Track | undefined>>;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  setCurrentTime: Dispatch<SetStateAction<number>>;
  setRepeatMode: (mode: RepeatMode) => void;
  setShuffleMode: (enabled: boolean) => Track[];
  resetAutoplaySession: (seedTrackIds: string[]) => void;
  getServerNow: () => number;
  sendStateUpdate: (state: {
    currentTrack?: RemoteTrackSummary;
    currentTime: number;
    isPlaying: boolean;
    queue: string[];
    repeatMode: RepeatMode;
    shuffleEnabled: boolean;
  }) => void;
  hydration: {
    isStubTrack: (t: Track | null | undefined) => boolean;
    hydrateMissingTracks: (ids: string[]) => void;
    buildStubOrCachedTrack: (tid: string, rt?: RemoteTrackSummary) => Track;
    syncQueueFromIds: (queueIds: string[], rt?: RemoteTrackSummary) => void;
  };
}

export function usePlayerWsSync(p: UsePlayerWsSyncParams) {
  const { sessionId, deviceId, isController, remoteState, lastCommand, playing, isPlaying, duration, repeatMode, shuffleEnabled, refs, hydration } = p;
  const [controllerTime, setControllerTime] = useState(0);

  const buildCurrentState = (overrides: {
    currentTime?: number;
    isPlaying?: boolean;
    queue?: string[];
    repeatMode?: RepeatMode;
    shuffleEnabled?: boolean;
  }) => ({
    currentTrack: refs.playingRef.current
      ? buildTrackPayload(refs.playingRef.current, duration)
      : undefined,
    currentTime: overrides.currentTime ?? (refs.audioRef.current?.currentTime ?? refs.currentTimeRef.current),
    isPlaying: overrides.isPlaying ?? refs.isPlayingRef.current,
    queue: overrides.queue ?? refs.playlistRef.current.map((t) => t.id),
    repeatMode: overrides.repeatMode ?? refs.repeatModeRef.current,
    shuffleEnabled: overrides.shuffleEnabled ?? refs.shuffleEnabledRef.current,
  });

  useEffect(() => {
    if (!remoteState || !sessionId) return;
    if (!isController && remoteState.fromDeviceId && deviceId && remoteState.fromDeviceId === deviceId) {
      return;
    }

    const rt = remoteState.currentTrack;
    if (isController) {
      if (rt && (rt.trackId !== playing?.id || hydration.isStubTrack(playing))) {
        const resolved = hydration.buildStubOrCachedTrack(rt.trackId, rt);
        p.setPlaying(resolved);
        if (hydration.isStubTrack(resolved)) hydration.hydrateMissingTracks([rt.trackId]);
      }
      if (remoteState.queue && remoteState.queue.length > 0) {
        hydration.syncQueueFromIds(remoteState.queue, rt);
      }
      return;
    }

    refs.isApplyingRemote.current = true;
    const delta =
      remoteState.isPlaying && remoteState.timestamp
        ? Math.max(0, (p.getServerNow() - remoteState.timestamp) / 1000)
        : 0;
    const rawSyncedTime = (remoteState.currentTime ?? 0) + delta;
    const syncedTime =
      rt?.duration && rt.duration > 0 ? Math.min(rawSyncedTime, rt.duration) : rawSyncedTime;

    if (rt && rt.trackId !== refs.playingRef.current?.id) {
      refs.pendingRemoteSeekRef.current = syncedTime > 0 ? syncedTime : null;
      const resolved = hydration.buildStubOrCachedTrack(rt.trackId, rt);
      p.setPlaying(resolved);
      if (hydration.isStubTrack(resolved)) hydration.hydrateMissingTracks([rt.trackId]);
      if (typeof remoteState.currentTime === "number") p.setCurrentTime(syncedTime);
      p.setIsPlaying(remoteState.isPlaying);
    } else {
      if (rt && hydration.isStubTrack(refs.playingRef.current)) {
        const resolved = hydration.buildStubOrCachedTrack(rt.trackId, rt);
        if (!hydration.isStubTrack(resolved)) p.setPlaying(resolved);
        else hydration.hydrateMissingTracks([rt.trackId]);
      }
      if (remoteState.isPlaying !== refs.isPlayingRef.current) {
        if (remoteState.isPlaying) {
          refs.audioRef.current?.play().catch(() => {});
          p.setIsPlaying(true);
        } else {
          refs.audioRef.current?.pause();
          p.setIsPlaying(false);
        }
      }
      if (
        typeof remoteState.currentTime === "number" &&
        refs.audioRef.current &&
        Math.abs(refs.audioRef.current.currentTime - syncedTime) > 2.0
      ) {
        const recentlyChanged = Date.now() - refs.lastTrackChangeAtRef.current < 1500;
        if (!(recentlyChanged && syncedTime < 1.0 && refs.audioRef.current.currentTime > 0.5)) {
          refs.audioRef.current.currentTime = syncedTime;
          p.setCurrentTime(syncedTime);
        }
      }
    }

    if (remoteState.queue && remoteState.queue.length > 0) {
      hydration.syncQueueFromIds(remoteState.queue, rt);
    }
    if (remoteState.repeatMode && remoteState.repeatMode !== refs.repeatModeRef.current) {
      p.setRepeatMode(remoteState.repeatMode);
    }
    if (typeof remoteState.shuffleEnabled === "boolean" && remoteState.shuffleEnabled !== refs.shuffleEnabledRef.current) {
      p.setShuffleMode(remoteState.shuffleEnabled);
    }

    const timer = setTimeout(() => {
      refs.isApplyingRemote.current = false;
    }, 300);
    return () => clearTimeout(timer);
  }, [remoteState, sessionId, isController, deviceId]);

  useEffect(() => {
    if (!lastCommand || isController || !sessionId) return;
    refs.isApplyingRemote.current = true;
    const { action, payload, timestamp } = lastCommand;
    const delta = timestamp ? Math.max(0, (p.getServerNow() - timestamp) / 1000) : 0;

    if (action === "PAUSE") {
      refs.audioRef.current?.pause();
      p.setIsPlaying(false);
      p.sendStateUpdate(buildCurrentState({ isPlaying: false }));
    } else if (action === "PLAY") {
      if (payload?.resetAutoplay === true) {
        const seedIds =
          Array.isArray(payload?.queue) && payload.queue.length > 0
            ? payload.queue.map((id: any) => String(id))
            : payload?.trackId
              ? [String(payload.trackId)]
              : [];
        if (seedIds.length > 0) p.resetAutoplaySession(seedIds);
      }
      if (Array.isArray(payload?.queue) && payload.queue.length > 0) {
        hydration.syncQueueFromIds(payload.queue, payload?.trackId ? payload : undefined);
      }
      if (payload?.trackId && payload.trackId !== refs.playingRef.current?.id) {
        const targetPos = typeof payload?.currentTime === "number" ? payload.currentTime + delta : 0;
        refs.pendingRemoteSeekRef.current = targetPos > 0 ? targetPos : null;
        const resolved = hydration.buildStubOrCachedTrack(payload.trackId, payload);
        p.setPlaying(resolved);
        if (hydration.isStubTrack(resolved)) hydration.hydrateMissingTracks([payload.trackId]);
        p.setCurrentTime(targetPos);
        p.setIsPlaying(true);
        p.sendStateUpdate({
          ...buildCurrentState({ currentTime: targetPos, isPlaying: true }),
          currentTrack: buildTrackPayload(resolved, duration),
        });
      } else {
        let nextTime: number | undefined;
        if (typeof payload?.currentTime === "number" && refs.audioRef.current && (!payload?.trackId || payload.trackId === refs.playingRef.current?.id)) {
          const target = payload.currentTime + delta;
          refs.audioRef.current.currentTime = target;
          p.setCurrentTime(target);
          nextTime = target;
        }
        refs.audioRef.current?.play().catch(() => {});
        p.setIsPlaying(true);
        p.sendStateUpdate(buildCurrentState({ currentTime: nextTime, isPlaying: true }));
      }
    } else if (action === "REORDER_QUEUE" && Array.isArray(payload?.queue)) {
      hydration.syncQueueFromIds(payload.queue);
    } else if (action === "SEEK" && typeof payload?.currentTime === "number") {
      const target = payload.currentTime + delta;
      const keepPlaying = refs.isPlayingRef.current || Boolean(refs.audioRef.current && !refs.audioRef.current.paused);
      if (refs.audioRef.current) {
        refs.audioRef.current.currentTime = target;
        if (keepPlaying) refs.audioRef.current.play().catch(() => {});
      }
      p.setCurrentTime(target);
      p.sendStateUpdate(buildCurrentState({ currentTime: target, isPlaying: keepPlaying }));
    } else if (action === "SET_REPEAT") {
      const mode = payload?.repeatMode;
      if (mode === "off" || mode === "all" || mode === "one") {
        p.setRepeatMode(mode);
        p.sendStateUpdate(buildCurrentState({ repeatMode: mode }));
      }
    } else if (action === "SET_SHUFFLE" && typeof payload?.enabled === "boolean") {
      const nextQueue = p.setShuffleMode(payload.enabled);
      p.sendStateUpdate(buildCurrentState({ queue: nextQueue.map((t) => t.id), shuffleEnabled: payload.enabled }));
    } else if (action === "NEXT" && refs.playlistRef.current.length > 0) {
      const nextIdx = resolveNextIndex(refs.currentIndexRef.current, refs.playlistRef.current.length, refs.repeatModeRef.current);
      if (nextIdx !== null && refs.playlistRef.current[nextIdx]) {
        refs.pendingRemoteSeekRef.current = null;
        p.setCurrentTime(0);
        p.setPlaying(refs.playlistRef.current[nextIdx]);
      }
    } else if (action === "PREV" && refs.playlistRef.current.length > 0) {
      const prevIdx = resolvePrevIndex(refs.currentIndexRef.current, refs.playlistRef.current.length, refs.repeatModeRef.current);
      if (prevIdx !== null && refs.playlistRef.current[prevIdx]) {
        refs.pendingRemoteSeekRef.current = null;
        p.setCurrentTime(0);
        p.setPlaying(refs.playlistRef.current[prevIdx]);
      }
    }

    const timer = setTimeout(() => {
      refs.isApplyingRemote.current = false;
    }, 300);
    return () => clearTimeout(timer);
  }, [lastCommand, isController, sessionId]);

  useEffect(() => {
    if (!isController) return;
    const baseTime = remoteState?.currentTime ?? 0;
    const baseTs = remoteState?.timestamp ?? p.getServerNow();
    const maxDur = remoteState?.currentTrack?.duration || 0;
    const update = () => {
      if (!remoteState?.isPlaying) {
        setControllerTime(baseTime);
        return;
      }
      const next = baseTime + Math.max(0, (p.getServerNow() - baseTs) / 1000);
      setControllerTime(maxDur > 0 ? Math.min(next, maxDur) : next);
    };
    update();
    if (!remoteState?.isPlaying) return;
    const interval = window.setInterval(update, 500);
    return () => clearInterval(interval);
  }, [isController, remoteState?.currentTime, remoteState?.isPlaying, remoteState?.timestamp, remoteState?.currentTrack?.duration]);

  useEffect(() => {
    if (!sessionId || isController || refs.isApplyingRemote.current) return;
    p.sendStateUpdate(buildCurrentState({ repeatMode, shuffleEnabled }));
  }, [shuffleEnabled, repeatMode, sessionId, isController]);

  return { controllerTime };
}
