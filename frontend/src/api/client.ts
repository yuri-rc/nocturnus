import axios from "axios";
import type { Album as AppAlbum, Artist as AppArtist } from "../screens/Home";
import type { Track as AppTrack } from "../screens/Album";

export const API_BASE = "http://localhost:3000";
export const USER_ID = "IIOBkClq89zH";

const http = axios.create({
  baseURL: API_BASE,
  headers: { "X-User-Id": USER_ID },
});

function formatDuration(sec?: number | null): string {
  if (!sec || sec <= 0) return "0:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function coverUrl(
  input?: string | null,
  opts?: { trackId?: string; albumId?: string },
): string {
  if (input) {
    if (/^https?:\/\//.test(input)) return input;
    if (input.startsWith("/covers/")) return `${API_BASE}${input}`;
    if (input.startsWith("covers/")) return `${API_BASE}/${input}`;
    return `${API_BASE}/covers/${encodeURIComponent(input)}`;
  }
  if (opts?.trackId)
    return `${API_BASE}/covers/track/${encodeURIComponent(opts.trackId)}`;
  if (opts?.albumId)
    return `${API_BASE}/covers/album/${encodeURIComponent(opts.albumId)}`;
  return "";
}

let artistMap: Record<string, string> | null = null;
let artistCoverMap: Record<string, string> | null = null;

async function ensureArtists(): Promise<Record<string, string>> {
  if (artistMap) return artistMap;
  try {
    const { data } = await http.get("/api/artists?limit=1000");
    artistMap = {};
    artistCoverMap = {};
    for (const a of data.artists || []) {
      artistMap[a.id] = a.name;
      artistCoverMap![a.id] = a.cover_path || "";
    }
  } catch {
    artistMap = {};
    artistCoverMap = {};
  }
  return artistMap;
}

export function mapAlbum(a: any, artistName?: string): AppAlbum {
  const name =
    artistName ??
    (a.artist_name as string) ??
    (artistMap && artistMap[a.artist_id]) ??
    "Desconhecido";
  const rawCover =
    (a.artist_cover as string) ||
    (artistCoverMap && artistCoverMap[a.artist_id]) ||
    "";
  const artistCover = rawCover
    ? rawCover.startsWith("http")
      ? rawCover
      : coverUrl(rawCover)
    : "";
  return {
    id: a.id,
    title: a.title,
    folderPath: a.folder_path || "",
    coverPath: a.cover_path
      ? coverUrl(a.cover_path)
      : `${API_BASE}/covers/album/${encodeURIComponent(a.id)}`,
    year: a.year || 0,
    createdAt: a.created_at || "",
    artist: {
      id: a.artist_id || "",
      name,
      coverPath: artistCover,
      createdAt: "",
    },
  };
}

export function mapTrack(
  t: any,
  ctx: { artistName: string; albumTitle: string; artistCoverPath?: string },
): AppTrack {
  const trackArtistName = t.artist_name || ctx.artistName;
  const trackArtistCover = t.artist_cover
    ? t.artist_cover.startsWith("http")
      ? t.artist_cover
      : coverUrl(t.artist_cover)
    : ctx.artistCoverPath || "";
  return {
    id: t.id,
    title: t.title,
    filePath: t.file_path || "",
    trackNumber: t.track_number || 0,
    duration: t.duration || 0,
    fileSize: t.file_size ?? null,
    bitrate: t.bitrate ?? null,
    spotifyId: t.spotify_id ?? null,
    deezerId: t.deezer_id ?? null,
    isrc: t.isrc ?? null,
    popularity: t.popularity ?? null,
    previewUrl: t.preview_url ?? null,
    createdAt: t.created_at || "",
    formattedDuration: formatDuration(t.duration),
    coverPath: coverUrl(t.cover_path, { trackId: t.id }),
    album: {
      id: t.album_id || "",
      title: ctx.albumTitle,
      folderPath: "",
      coverPath: "",
      year: 0,
      createdAt: "",
      artist: {
        id: "",
        name: trackArtistName,
        coverPath: trackArtistCover,
        createdAt: "",
      },
    },
    artist: {
      id: "",
      name: trackArtistName,
      coverPath: trackArtistCover,
      createdAt: "",
    },
    lyrics: t.lyrics ?? null,
  };
}

export async function getAlbums(): Promise<AppAlbum[]> {
  await ensureArtists();
  const { data } = await http.get("/api/albums");
  return (data.albums || []).map((a: any) => mapAlbum(a));
}

export async function getAlbum(id: string): Promise<AppAlbum> {
  await ensureArtists();
  const { data } = await http.get(`/api/albums/${id}`);
  return mapAlbum(data);
}

export async function getAlbumTracks(id: string): Promise<AppTrack[]> {
  const album = await getAlbum(id);
  const { data } = await http.get(`/api/albums/${id}/tracks`);
  return (data.tracks || []).map((t: any) =>
    mapTrack(t, {
      artistName: album.artist.name,
      albumTitle: album.title,
      artistCoverPath: album.artist.coverPath,
    }),
  );
}

export async function deleteAlbum(id: string): Promise<void> {
  await http.delete(`/api/albums/${id}`);
}

export function streamUrl(id: string): string {
  return `${API_BASE}/api/tracks/${id}/stream?userId=${encodeURIComponent(USER_ID)}`;
}

export async function getArtists(): Promise<AppArtist[]> {
  const { data } = await http.get("/api/artists", { params: { limit: 1000 } });
  return (data.artists || []).map((a: any) => ({
    id: a.id,
    name: a.name,
    coverPath: a.cover_path ? coverUrl(a.cover_path) : "",
    createdAt: a.created_at || "",
  }));
}

export async function getArtist(id: string): Promise<AppArtist> {
  const { data } = await http.get(`/api/artists/${id}`);
  return {
    id: data.id,
    name: data.name,
    coverPath: data.cover_path ? coverUrl(data.cover_path) : "",
    createdAt: data.created_at || "",
  };
}

export async function getArtistAlbums(artistId: string): Promise<AppAlbum[]> {
  await ensureArtists();
  const { data } = await http.get("/api/albums", {
    params: { artistId, limit: 1000 },
  });
  return (data.albums || []).map((a: any) => mapAlbum(a));
}

export async function getTrack(id: string): Promise<AppTrack> {
  const { data: t } = await http.get(`/api/tracks/${id}`);
  const album = await getAlbum(t.album_id);
  return mapTrack(t, {
    artistName: album.artist.name,
    albumTitle: album.title,
    artistCoverPath: album.artist.coverPath,
  });
}

export async function fetchTrackLyrics(
  id: string,
): Promise<{ lyrics: string; lyricsSynced: boolean }> {
  const { data } = await http.post(`/api/tracks/${id}/lyrics`);
  return { lyrics: data.lyrics, lyricsSynced: !!data.lyricsSynced };
}

export async function getFavorites(): Promise<AppTrack[]> {
  const { data } = await http.get("/api/favorites");
  return (data.favorites || []).map((t: any) =>
    mapTrack(t, {
      artistName: t.artist_name || "Desconhecido",
      albumTitle: t.album_title || "Álbum",
      artistCoverPath: t.artist_cover,
    }),
  );
}

export async function addToFavorites(trackId: string): Promise<void> {
  await http.post(`/api/favorites`, { trackId });
}

export async function removeFromFavorites(trackId: string): Promise<void> {
  await http.delete(`/api/favorites/${trackId}`);
}

export interface AppPlaylist {
  id: string;
  name: string;
  description?: string | null;
  coverPath?: string | null;
  covers: string[];
  trackCount: number;
  totalDurationSeconds: number;
  createdAt: string;
}

export interface AppPlaylistDetails extends AppPlaylist {
  tracks: AppTrack[];
}

export async function getPlaylists(): Promise<AppPlaylist[]> {
  const { data } = await http.get("/api/playlists");
  return (data.playlists || []).map((p: any) => ({
    id: p.id,
    name: p.name,
    description: p.description || null,
    coverPath: p.cover_path
      ? p.cover_path.startsWith("http")
        ? p.cover_path
        : coverUrl(p.cover_path)
      : null,
    covers: (p.covers || []).map((c: string) =>
      c.startsWith("http") ? c : coverUrl(c),
    ),
    trackCount: p.track_count || 0,
    totalDurationSeconds: p.total_duration || 0,
    createdAt: p.created_at ? new Date(p.created_at * 1000).toISOString() : "",
  }));
}

export async function createPlaylist(
  name: string,
  description?: string,
  coverPath?: string,
): Promise<AppPlaylist> {
  const { data: p } = await http.post("/api/playlists", {
    name,
    description,
    cover_path: coverPath,
  });
  return {
    id: p.id,
    name: p.name,
    description: p.description || null,
    coverPath: p.cover_path
      ? p.cover_path.startsWith("http")
        ? p.cover_path
        : coverUrl(p.cover_path)
      : null,
    covers: (p.covers || []).map((c: string) =>
      c.startsWith("http") ? c : coverUrl(c),
    ),
    trackCount: p.track_count || 0,
    totalDurationSeconds: p.total_duration || 0,
    createdAt: p.created_at ? new Date(p.created_at * 1000).toISOString() : "",
  };
}

export async function getPlaylist(id: string): Promise<AppPlaylistDetails> {
  const { data: p } = await http.get(`/api/playlists/${id}`);
  const tracks: AppTrack[] = (p.tracks || []).map((t: any) =>
    mapTrack(t, {
      artistName: t.artist_name || "Desconhecido",
      albumTitle: t.album_title || "Álbum",
      artistCoverPath: t.artist_cover,
    }),
  );
  return {
    id: p.id,
    name: p.name,
    description: p.description || null,
    coverPath: p.cover_path
      ? p.cover_path.startsWith("http")
        ? p.cover_path
        : coverUrl(p.cover_path)
      : null,
    covers: (p.covers || []).map((c: string) =>
      c.startsWith("http") ? c : coverUrl(c),
    ),
    trackCount: p.track_count || tracks.length,
    totalDurationSeconds:
      p.total_duration || tracks.reduce((sum, t) => sum + (t.duration || 0), 0),
    createdAt: p.created_at ? new Date(p.created_at * 1000).toISOString() : "",
    tracks,
  };
}

export async function deletePlaylist(id: string): Promise<void> {
  await http.delete(`/api/playlists/${id}`);
}

export async function addTrackToPlaylist(
  playlistId: string,
  trackId: string,
): Promise<void> {
  await http.post(`/api/playlists/${playlistId}/tracks`, { trackId });
}

export async function removeTrackFromPlaylist(
  playlistId: string,
  trackId: string,
): Promise<void> {
  await http.delete(`/api/playlists/${playlistId}/tracks/${trackId}`);
}

export type HomeItemType = "album" | "playlist" | "artist";

export interface HomeActivityItem {
  id: string;
  type: HomeItemType;
  title: string;
  subtitle: string;
  coverPath?: string | null;
  covers?: string[];
  artistId?: string;
  artistName?: string;
  albumId?: string;
  trackCount?: number;
  playCount: number;
  lastPlayedAt: number;
}

export async function recordPlayback(
  itemType: HomeItemType,
  itemId: string,
  trackId: string,
): Promise<void> {
  try {
    await http.post("/api/home/record", { itemType, itemId, trackId });
  } catch (err) {
    console.error("Failed to record playback:", err);
  }
}

export async function getRecentlyPlayed(): Promise<HomeActivityItem[]> {
  const { data } = await http.get("/api/home/recently-played");
  return (data.items || []).map((item: any) => ({
    ...item,
    coverPath: item.coverPath
      ? item.coverPath.startsWith("http")
        ? item.coverPath
        : coverUrl(item.coverPath)
      : null,
    covers: (item.covers || []).map((c: string) =>
      c.startsWith("http") ? c : coverUrl(c),
    ),
  }));
}

export async function getFrequentlyPlayed(): Promise<HomeActivityItem[]> {
  const { data } = await http.get("/api/home/frequently-played");
  return (data.items || []).map((item: any) => ({
    ...item,
    coverPath: item.coverPath
      ? item.coverPath.startsWith("http")
        ? item.coverPath
        : coverUrl(item.coverPath)
      : null,
    covers: (item.covers || []).map((c: string) =>
      c.startsWith("http") ? c : coverUrl(c),
    ),
  }));
}

export interface SearchArtistItem {
  kind: "artist";
  name: string;
  image?: string;
  local: boolean;
}
export interface SearchAlbumItem {
  kind: "album";
  id?: string;
  title: string;
  artist: string;
  cover?: string;
  spotifyId?: string;
  local: boolean;
}
export interface SearchTrackItem {
  kind: "track";
  id?: string;
  title: string;
  artist: string;
  album?: string;
  cover?: string;
  isrc?: string;
  duration?: number;
  albumId?: string;
  local: boolean;
}
export type SearchItem = SearchArtistItem | SearchAlbumItem | SearchTrackItem;

export async function getSearch(
  q: string,
): Promise<{ local: SearchItem[]; external: SearchItem[] }> {
  const { data } = await http.get("/api/search", { params: { q } });
  return {
    local: mapSearchResults(data.local, true),
    external: mapSearchResults(data.external, false),
  };
}

function mapSearchResults(group: any, local: boolean): SearchItem[] {
  const items: SearchItem[] = [];
  if (local) {
    for (const a of group?.artists || []) {
      items.push({
        kind: "artist",
        name: a.name,
        image: coverUrl(a.cover_path || a.image),
        local,
      });
    }
  }
  for (const al of group?.albums || []) {
    items.push({
      kind: "album",
      id: al.id,
      title: al.title,
      artist: al.artist_name || al.artist || "",
      cover: coverUrl(al.cover_path || al.image, { albumId: al.id }),
      spotifyId: al.spotifyId,
      local,
    });
  }
  for (const t of group?.tracks || []) {
    items.push({
      kind: "track",
      id: t.id,
      title: t.title,
      artist: t.artist_name || t.artist || "",
      album: t.album_title || t.album,
      cover: coverUrl(t.cover_path || t.image || t.albumImage, {
        trackId: t.id,
      }),
      isrc: t.isrc,
      duration: t.duration,
      albumId: t.album_id,
      local,
    });
  }
  return items;
}

export async function downloadAlbum(spotifyAlbumId: string) {
  const { data } = await http.post("/api/downloads/album", { spotifyAlbumId });
  return data;
}

export async function downloadTrack(query: {
  artist: string;
  title: string;
  album?: string;
  isrc?: string;
  duration?: number;
}) {
  const { data } = await http.post("/api/downloads", { type: "track", query });
  return data;
}

export interface DownloadTrackItem {
  jobId: string;
  status: "pending" | "running" | "completed" | "failed" | "cancelled";
  error?: string | null;
  title: string;
  artist: string;
  album?: string;
  isrc?: string | null;
  duration?: number | null;
  ytMusicUrl?: string | null;
  query: any;
  retryCount: number;
}

export interface DownloadSession {
  key: string;
  title: string;
  artist: string;
  albumId: string | null;
  coverPath: string | null;
  tracks: DownloadTrackItem[];
  total: number;
  failed: number;
  pending: number;
  running: number;
  completed: number;
}

export interface WorkerStatus {
  running: boolean;
  currentJobId?: string | null;
  currentTitle?: string | null;
}

export async function getDownloadSessions(): Promise<DownloadSession[]> {
  const { data } = await http.get("/api/downloads/sessions");
  return data.sessions || [];
}

export async function getWorkerStatus(): Promise<WorkerStatus> {
  const { data } = await http.get("/api/downloads/worker-status");
  return data;
}

export async function retryWithLinks(
  items: { jobId?: string; query: any; ytMusicUrl: string }[],
): Promise<any> {
  const { data } = await http.post("/api/downloads/retry-with-link", { items });
  return data;
}

export async function retryJob(jobId: string): Promise<any> {
  const { data } = await http.post(`/api/downloads/${jobId}/retry`);
  return data;
}

export async function cancelDownload(jobId: string): Promise<void> {
  await http.post(`/api/downloads/${jobId}/cancel`);
}

export async function syncPlaybackQueue(
  currentIndex: number,
  queue: Array<{ trackId: string }>,
): Promise<void> {
  try {
    await http.post("/api/playback/queue", { currentIndex, queue });
  } catch (err) {
    console.warn("[client] syncPlaybackQueue error:", err);
  }
}
