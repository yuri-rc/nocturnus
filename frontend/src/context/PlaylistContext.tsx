import React, {
  createContext,
  ReactNode,
  useState,
  useEffect,
  useContext,
  useRef,
} from "react";
import { Track } from "src/screens/Album";
import {
  addToFavorites,
  getFavorites,
  removeFromFavorites,
  syncPlaybackQueue,
  recordPlayback,
  HomeItemType,
} from "../api/client";
import { ProfileContext } from "./ProfileContext";
import { useWs } from "./WsContext";
import {
  RepeatMode,
  nextRepeatMode,
  buildShuffledQueue,
  restoreUnshuffledQueue,
  insertPlayNext,
} from "../utils/queuePlayback";
import {
  AutoplaySession,
  createEmptyAutoplaySession,
  resetAutoplaySessionState,
  addToAutoplayBlacklist,
  filterAndRecordAutoplayBatch,
  markAutoplayExhaustedState,
} from "../utils/autoplaySession";

export interface PlaybackSource {
  type:
    | "album"
    | "playlist"
    | "artist"
    | "favorites"
    | "track"
    | "queue"
    | "search"
    | "unknown";
  id?: string;
}

interface PlaylistContextType {
  playlist: Track[];
  setPlaylist: React.Dispatch<React.SetStateAction<Track[]>>;
  playbackSource: PlaybackSource | null;
  setPlaybackSource: React.Dispatch<
    React.SetStateAction<PlaybackSource | null>
  >;
  playAlbum: (
    tracks: Track[],
    isShuffle?: boolean,
    source?: PlaybackSource,
  ) => void;
  playTrackInList: (
    tracks: Track[],
    startIndex: number,
    source?: PlaybackSource,
  ) => void;
  addToQueue: (items: Track | Track[]) => void;
  playNext: (items: Track | Track[]) => void;
  playing: Track | undefined;
  setPlaying: React.Dispatch<React.SetStateAction<Track | undefined>>;
  updateTrackLyrics: (id: string, lyrics: string | null) => void;
  queueOpen: boolean;
  setQueueOpen: React.Dispatch<React.SetStateAction<boolean>>;
  removeFromPlaylist: (id: string) => void;
  reorderPlaylist: (fromId: string, toId: string) => void;
  shuffleEnabled: boolean;
  repeatMode: RepeatMode;
  toggleShuffle: () => void;
  setShuffleMode: (enabled: boolean) => Track[];
  toggleRepeat: () => void;
  setRepeatMode: React.Dispatch<React.SetStateAction<RepeatMode>>;
  recentlyPlayed: Track[];
  currentTime: number;
  setCurrentTime: React.Dispatch<React.SetStateAction<number>>;
  favoriteIds: Set<string>;
  toggleFavorite: (trackId: string) => Promise<void>;
  isFavorite: (trackId: string) => boolean;
  resetAutoplaySession: (tracks: Track[] | string[]) => void;
  getAutoplaySession: () => AutoplaySession;
  appendAutoplayTracks: (sessionId: number, tracks: Track[]) => Track[];
  markAutoplayExhausted: (sessionId: number) => void;
  isAutoplayTrack: (trackId: string) => boolean;
  consumePendingResetAutoplayWs: () => boolean;
}
interface PlaylistProviderProps {
  children: ReactNode;
}

export const PlaylistContext = createContext({} as PlaylistContextType);

export function PlaylistProvider({ children }: PlaylistProviderProps) {
  const [playlist, setPlaylistState] = useState<Track[]>([]);
  const setPlaylist: React.Dispatch<React.SetStateAction<Track[]>> = (
    updater,
  ) => {
    setPlaylistState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      return next.filter((t) => Boolean(t.filePath));
    });
  };
  const [playing, setPlaying] = useState<Track>();
  const [playbackSource, setPlaybackSource] = useState<PlaybackSource | null>(
    null,
  );
  const [currentTime, setCurrentTime] = useState(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("off");
  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const { activeProfile, profileVersion } = useContext(ProfileContext);
  const { sessionId, role, sendCommand } = useWs();
  const [queueFeedback, setQueueFeedback] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const originalPlaylistRef = useRef<Track[] | null>(null);
  const playlistRef = useRef<Track[]>(playlist);
  playlistRef.current = playlist;
  const playingRef = useRef<Track | undefined>(playing);
  playingRef.current = playing;
  const autoplaySessionRef = useRef<AutoplaySession>(
    createEmptyAutoplaySession(),
  );
  const pendingResetAutoplayWsRef = useRef(false);

  const resetAutoplaySession = (tracks: Track[] | string[]) => {
    autoplaySessionRef.current = resetAutoplaySessionState(
      autoplaySessionRef.current,
      tracks,
    );
  };

  const getAutoplaySession = () => autoplaySessionRef.current;

  const appendAutoplayTracks = (
    targetSessionId: number,
    candidates: Track[],
  ): Track[] => {
    const playable = candidates.filter((t) => Boolean(t.filePath));
    const added = filterAndRecordAutoplayBatch(
      autoplaySessionRef.current,
      targetSessionId,
      playable,
    );
    if (added.length === 0) return [];
    setPlaylist((prev) => {
      const existing = new Set(prev.map((t) => t.id));
      const unique = added.filter((t) => !existing.has(t.id));
      if (unique.length === 0) return prev;
      return [...prev, ...unique];
    });
    if (originalPlaylistRef.current !== null) {
      const existingSnap = new Set(
        originalPlaylistRef.current.map((t) => t.id),
      );
      const uniqueSnap = added.filter((t) => !existingSnap.has(t.id));
      if (uniqueSnap.length > 0) {
        originalPlaylistRef.current = [
          ...originalPlaylistRef.current,
          ...uniqueSnap,
        ];
      }
    }
    return added;
  };

  const markAutoplayExhausted = (targetSessionId: number) => {
    markAutoplayExhaustedState(autoplaySessionRef.current, targetSessionId);
  };

  const isAutoplayTrack = (trackId: string): boolean => {
    return autoplaySessionRef.current.autoplayTrackIds.has(trackId);
  };

  const consumePendingResetAutoplayWs = (): boolean => {
    const val = pendingResetAutoplayWsRef.current;
    pendingResetAutoplayWsRef.current = false;
    return val;
  };

  const showQueueFeedback = (message: string) => {
    setQueueFeedback(message);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setQueueFeedback(null);
      feedbackTimerRef.current = null;
    }, 2500);
  };

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!activeProfile) {
      setFavoriteIds(new Set());
      return;
    }
    getFavorites()
      .then((favs) => {
        setFavoriteIds(new Set(favs.map((f) => f.id)));
      })
      .catch(() => {});
  }, [activeProfile?.id, profileVersion]);

  useEffect(() => {
    if (!playing) return;
    setRecentlyPlayed((prev) => {
      if (prev[0]?.id === playing.id) return prev;
      return [playing, ...prev.filter((t) => t.id !== playing.id)].slice(0, 50);
    });

    if (isAutoplayTrack(playing.id)) {
      if (playbackSource !== null) {
        setPlaybackSource(null);
      }
      return;
    }

    if (
      playbackSource &&
      (playbackSource.type === "album" ||
        playbackSource.type === "playlist" ||
        playbackSource.type === "artist") &&
      playbackSource.id
    ) {
      recordPlayback(playbackSource.type, playbackSource.id, playing.id);
    }
  }, [playing?.id]);

  useEffect(() => {
    if (!playing || playlist.length === 0) return;
    const currentIndex = playlist.findIndex((t) => t.id === playing.id);
    if (currentIndex < 0) return;
    const queue = playlist.map((t) => ({ trackId: t.id }));
    syncPlaybackQueue(currentIndex, queue);
  }, [playing?.id, playlist]);

  const removeFromPlaylist = (id: string) => {
    setPlaylist((pl) => {
      const removedIdx = pl.findIndex((t) => t.id === id);
      const remaining = pl.filter((t) => t.id !== id);
      setPlaying((p) => {
        if (p && p.id === id) {
          if (remaining.length === 0) return undefined;
          const nextIdx =
            removedIdx >= 0
              ? Math.min(removedIdx, remaining.length - 1)
              : 0;
          return remaining[nextIdx];
        }
        return p;
      });
      return remaining;
    });
  };

  const reorderPlaylist = (fromId: string, toId: string) => {
    setPlaylist((pl) => {
      const from = pl.findIndex((t) => t.id === fromId);
      const to = pl.findIndex((t) => t.id === toId);
      if (from === -1 || to === -1 || from === to) return pl;
      const next = [...pl];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  function shuffle(array: Track[]) {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  const playAlbum = (
    tracks: Track[],
    isShuffle: boolean = false,
    source?: PlaybackSource,
  ) => {
    const playable = tracks.filter((t) => Boolean(t.filePath));
    if (!playable.length) return;
    resetAutoplaySession(playable);
    pendingResetAutoplayWsRef.current = true;
    if (isShuffle) {
      originalPlaylistRef.current = [...playable];
      setShuffleEnabled(true);
      const items = shuffle(playable);
      setPlaylist(items);
      setPlaying(items[0]);
    } else {
      originalPlaylistRef.current = null;
      setShuffleEnabled(false);
      setPlaylist(playable);
      setPlaying(playable[0]);
    }
    setPlaybackSource(source || null);
  };

  const playTrackInList = (
    tracks: Track[],
    startIndex: number,
    source?: PlaybackSource,
  ) => {
    const targetId = tracks[startIndex]?.id;
    const playable = tracks.filter((t) => Boolean(t.filePath));
    if (!playable.length) return;
    resetAutoplaySession(playable);
    pendingResetAutoplayWsRef.current = true;
    const safeIdx = targetId
      ? Math.max(0, playable.findIndex((t) => t.id === targetId))
      : 0;
    originalPlaylistRef.current = null;
    setShuffleEnabled(false);
    setPlaylist(playable);
    setPlaying(playable[safeIdx] || playable[0]);
    setPlaybackSource(source || null);
  };

  const setShuffleMode = (enabling: boolean): Track[] => {
    setShuffleEnabled(enabling);
    const currentList = playlistRef.current;
    const currentPlaying = playingRef.current;
    if (enabling) {
      if (originalPlaylistRef.current === null && currentList.length > 0) {
        originalPlaylistRef.current = [...currentList];
      }
      if (currentList.length > 1) {
        const currentIdx = currentPlaying
          ? currentList.findIndex((t) => t.id === currentPlaying.id)
          : 0;
        const shuffled = buildShuffledQueue(
          currentList,
          currentIdx >= 0 ? currentIdx : 0,
        );
        setPlaylist(shuffled);
        return shuffled;
      }
      return currentList;
    } else {
      const snapshot = originalPlaylistRef.current;
      originalPlaylistRef.current = null;
      if (snapshot && currentList.length > 0) {
        const { queue: restored } = restoreUnshuffledQueue(
          snapshot,
          currentList,
          currentPlaying?.id,
        );
        setPlaylist(restored);
        return restored;
      }
      return currentList;
    }
  };

  const toggleShuffle = () => {
    setShuffleMode(!shuffleEnabled);
  };

  const toggleRepeat = () => {
    setRepeatMode((prev) => nextRepeatMode(prev));
  };

  const addToQueue = (items: Track | Track[]) => {
    const trackList = (Array.isArray(items) ? items : [items]).filter((t) =>
      Boolean(t.filePath),
    );
    if (trackList.length === 0) return;
    const wasEmpty = playlistRef.current.length === 0 && !playingRef.current;
    if (wasEmpty) {
      resetAutoplaySession(trackList);
      pendingResetAutoplayWsRef.current = true;
    } else {
      addToAutoplayBlacklist(
        autoplaySessionRef.current,
        trackList.map((t) => t.id),
      );
    }
    setPlaylist((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      const newItems = trackList.filter((t) => !existingIds.has(t.id));
      const updated = [...prev, ...newItems];
      if (!playing && updated.length > 0) {
        setPlaying(updated[0]);
      }
      return updated;
    });
  };

  const playNext = (items: Track | Track[]) => {
    const trackList = (Array.isArray(items) ? items : [items]).filter((t) =>
      Boolean(t.filePath),
    );
    if (trackList.length === 0) return;

    const prev = playlistRef.current;
    const currentPlaying = playingRef.current;
    const isController = sessionId !== null && role === "controller";

    if (prev.length === 0 || !currentPlaying) {
      const { queue: started, insertedCount } = insertPlayNext([], -1, trackList);
      if (insertedCount === 0) return;
      resetAutoplaySession(started);
      pendingResetAutoplayWsRef.current = true;
      setPlaylist(started);
      setPlaying(started[0]);
      if (isController) {
        const first = started[0];
        const ids = started.map((t) => t.id);
        sendCommand("REORDER_QUEUE", { queue: ids });
        sendCommand("PLAY", {
          trackId: first.id,
          title: first.title,
          artist: first.artist?.name || "",
          album: first.album?.title || "",
          coverUrl: first.coverPath
            ? first.coverPath.replace(/^http:\/\/(localhost|127\.0\.0\.1):3000/, "")
            : undefined,
          duration: first.duration || 0,
          currentTime: 0,
          queue: ids,
          resetAutoplay: true,
        });
      }
      showQueueFeedback(
        insertedCount === 1
          ? "Tocará a seguir"
          : `${insertedCount} músicas tocarão a seguir`,
      );
      return;
    }

    addToAutoplayBlacklist(
      autoplaySessionRef.current,
      trackList.map((t) => t.id),
    );

    const currentIndex = prev.findIndex((t) => t.id === currentPlaying.id);
    const { queue: updated, insertedCount } = insertPlayNext(
      prev,
      currentIndex,
      trackList,
    );
    if (insertedCount === 0) {
      showQueueFeedback("Esta música já está tocando agora");
      return;
    }

    if (originalPlaylistRef.current !== null) {
      const snap = originalPlaylistRef.current;
      const snapIdx = snap.findIndex((t) => t.id === currentPlaying.id);
      originalPlaylistRef.current = insertPlayNext(
        snap,
        snapIdx >= 0 ? snapIdx : 0,
        trackList,
      ).queue;
    }

    setPlaylist(updated);
    if (isController) {
      sendCommand("REORDER_QUEUE", { queue: updated.map((t) => t.id) });
    }
    showQueueFeedback(
      insertedCount === 1
        ? "Tocará a seguir"
        : `${insertedCount} músicas tocarão a seguir`,
    );
  };

  const toggleFavorite = async (trackId: string) => {
    const isFav = favoriteIds.has(trackId);
    try {
      if (isFav) {
        await removeFromFavorites(trackId);
        setFavoriteIds((prev) => {
          const next = new Set(prev);
          next.delete(trackId);
          return next;
        });
      } else {
        await addToFavorites(trackId);
        setFavoriteIds((prev) => {
          const next = new Set(prev);
          next.add(trackId);
          return next;
        });
      }
    } catch (err) {
      console.error("Erro ao alterar favorito:", err);
    }
  };

  const isFavorite = (trackId: string) => favoriteIds.has(trackId);

  const updateTrackLyrics = (id: string, lyrics: string | null) => {
    setPlaying((p) => (p && p.id === id ? { ...p, lyrics } : p));
    setPlaylist((pl) => pl.map((t) => (t.id === id ? { ...t, lyrics } : t)));
  };

  return (
    <PlaylistContext.Provider
      value={{
        playlist,
        setPlaylist,
        playbackSource,
        setPlaybackSource,
        playAlbum,
        playTrackInList,
        addToQueue,
        playNext,
        playing,
        setPlaying,
        updateTrackLyrics,
        queueOpen,
        setQueueOpen,
        removeFromPlaylist,
        reorderPlaylist,
        shuffleEnabled,
        repeatMode,
        toggleShuffle,
        setShuffleMode,
        toggleRepeat,
        setRepeatMode,
        recentlyPlayed,
        currentTime,
        setCurrentTime,
        favoriteIds,
        toggleFavorite,
        isFavorite,
        resetAutoplaySession,
        getAutoplaySession,
        appendAutoplayTracks,
        markAutoplayExhausted,
        isAutoplayTrack,
        consumePendingResetAutoplayWs,
      }}
    >
      {children}
      {queueFeedback && (
        <div className="queue-feedback-toast" role="status" aria-live="polite">
          {queueFeedback}
        </div>
      )}
    </PlaylistContext.Provider>
  );
}
