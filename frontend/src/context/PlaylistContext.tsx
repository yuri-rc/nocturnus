import React, {
  createContext,
  ReactNode,
  useState,
  useEffect,
  useContext,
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
  playing: Track | undefined;
  setPlaying: React.Dispatch<React.SetStateAction<Track | undefined>>;
  updateTrackLyrics: (id: string, lyrics: string | null) => void;
  queueOpen: boolean;
  setQueueOpen: React.Dispatch<React.SetStateAction<boolean>>;
  removeFromPlaylist: (id: string) => void;
  reorderPlaylist: (fromId: string, toId: string) => void;
  recentlyPlayed: Track[];
  currentTime: number;
  setCurrentTime: React.Dispatch<React.SetStateAction<number>>;
  favoriteIds: Set<string>;
  toggleFavorite: (trackId: string) => Promise<void>;
  isFavorite: (trackId: string) => boolean;
}
interface PlaylistProviderProps {
  children: ReactNode;
}

export const PlaylistContext = createContext({} as PlaylistContextType);

export function PlaylistProvider({ children }: PlaylistProviderProps) {
  const [playlist, setPlaylist] = useState<Track[]>([]);
  const [playing, setPlaying] = useState<Track>();
  const [playbackSource, setPlaybackSource] = useState<PlaybackSource | null>(
    null,
  );
  const [currentTime, setCurrentTime] = useState(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const { activeProfile, profileVersion } = useContext(ProfileContext);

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
    setPlaylist((pl) => pl.filter((t) => t.id !== id));
    setPlaying((p) => {
      if (p && p.id === id) {
        const remaining = playlist.filter((t) => t.id !== id);
        return remaining[0] ?? undefined;
      }
      return p;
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
    const items = isShuffle ? shuffle(tracks) : tracks;
    setPlaylist(items);
    setPlaying(items[0]);
    setPlaybackSource(source || null);
  };

  const playTrackInList = (
    tracks: Track[],
    startIndex: number,
    source?: PlaybackSource,
  ) => {
    if (!tracks.length) return;
    setPlaylist(tracks);
    setPlaying(tracks[startIndex] || tracks[0]);
    setPlaybackSource(source || null);
  };

  const addToQueue = (items: Track | Track[]) => {
    const trackList = Array.isArray(items) ? items : [items];
    if (trackList.length === 0) return;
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
        playing,
        setPlaying,
        updateTrackLyrics,
        queueOpen,
        setQueueOpen,
        removeFromPlaylist,
        reorderPlaylist,
        recentlyPlayed,
        currentTime,
        setCurrentTime,
        favoriteIds,
        toggleFavorite,
        isFavorite,
      }}
    >
      {children}
    </PlaylistContext.Provider>
  );
}
