import { useRef, type Dispatch, type SetStateAction } from "react";
import { coverUrl, getTracksBatch } from "../../api/client";
import type { Track } from "../../screens/Album";
import { formatPlayerTime, type RemoteTrackSummary } from "./playerHelpers";

interface UseTrackHydrationParams {
  playlist: Track[];
  setPlaylist: Dispatch<SetStateAction<Track[]>>;
  setPlaying: Dispatch<SetStateAction<Track | undefined>>;
}

export function isStubTrack(t: Track | null | undefined): boolean {
  return !t || !t.title || t.title === t.id || t.title === "Faixa" || !t.artist?.name;
}

export function useTrackHydration({
  playlist,
  setPlaylist,
  setPlaying,
}: UseTrackHydrationParams) {
  const trackCacheRef = useRef<Map<string, Track>>(new Map());
  const inFlightBatchRef = useRef<Set<string>>(new Set());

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
        setPlaying((prev) =>
          prev && map.has(prev.id) ? map.get(prev.id)! : prev,
        );
      })
      .finally(() => {
        missing.forEach((id) => inFlightBatchRef.current.delete(id));
      });
  };

  const buildStubOrCachedTrack = (
    tid: string,
    rt?: RemoteTrackSummary,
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
      title:
        isCurrent && rt.title && rt.title !== tid ? rt.title : "Carregando...",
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
      formattedDuration: formatPlayerTime(isCurrent ? rt.duration : 0),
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

  const syncQueueFromIds = (queueIds: string[], rt?: RemoteTrackSummary) => {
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

  return {
    isStubTrack,
    hydrateMissingTracks,
    buildStubOrCachedTrack,
    syncQueueFromIds,
  };
}
