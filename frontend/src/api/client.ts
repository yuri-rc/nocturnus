import axios from "axios";
import { clearQueryCache, invalidateDomains } from "../data/queryCache";
import type { Album as AppAlbum, Artist as AppArtist } from "../screens/Home";
import type { Track as AppTrack } from "../screens/Album";

export const DEFAULT_API_BASE = "http://localhost:3000";
export const SERVER_URL_STORAGE_KEY = "nocturnus_server_url";
export const ACTIVE_PROFILE_STORAGE_KEY = "nocturnus_active_profile";

export function normalizeServerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  try {
    const url = new URL(candidate);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      !url.hostname
    ) {
      return null;
    }
    const cleanPath = url.pathname.replace(/\/+$/, "");
    return `${url.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

export function getApiBase(): string {
  try {
    const saved = localStorage.getItem(SERVER_URL_STORAGE_KEY);
    if (saved) {
      const normalized = normalizeServerUrl(saved);
      if (normalized) return normalized;
    }
  } catch {
    // ignore storage access errors
  }

  const envBase = (import.meta as any).env?.VITE_API_BASE;
  if (typeof envBase === "string") {
    const normalizedEnv = normalizeServerUrl(envBase);
    if (normalizedEnv) return normalizedEnv;
  }

  return DEFAULT_API_BASE;
}

export function setApiBase(raw: string): string {
  const normalized = normalizeServerUrl(raw);
  if (!normalized) {
    throw new Error("URL do servidor inválida.");
  }
  localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
  http.defaults.baseURL = normalized;
  artistMap = null;
  artistCoverMap = null;
  clearQueryCache();
  window.dispatchEvent(
    new CustomEvent("nocturnus:server-url-changed", { detail: normalized }),
  );
  return normalized;
}

export function resetApiBase(): string {
  localStorage.removeItem(SERVER_URL_STORAGE_KEY);
  const fallback = getApiBase();
  http.defaults.baseURL = fallback;
  artistMap = null;
  artistCoverMap = null;
  clearQueryCache();
  window.dispatchEvent(
    new CustomEvent("nocturnus:server-url-changed", { detail: fallback }),
  );
  return fallback;
}

export function onApiBaseChanged(cb: (url: string) => void): () => void {
  const handler = (evt: Event) => {
    const custom = evt as CustomEvent<string>;
    cb(custom.detail || getApiBase());
  };
  window.addEventListener("nocturnus:server-url-changed", handler);
  return () =>
    window.removeEventListener("nocturnus:server-url-changed", handler);
}

export async function testServerConnection(
  raw: string,
): Promise<{ ok: boolean; normalizedUrl?: string; error?: string }> {
  const normalized = normalizeServerUrl(raw);
  if (!normalized) {
    return {
      ok: false,
      error: "Endereço inválido. Ex.: http://192.168.0.10:3000",
    };
  }
  try {
    const res = await fetch(`${normalized}/health`, {
      method: "GET",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      return {
        ok: false,
        normalizedUrl: normalized,
        error: `Servidor respondeu com HTTP ${res.status}.`,
      };
    }
    try {
      const data = await res.json();
      if (data && data.status && data.status !== "ok") {
        return {
          ok: false,
          normalizedUrl: normalized,
          error: "Servidor respondeu com status inesperado.",
        };
      }
    } catch {
      // HTTP 200 without JSON body still counts as reachable
    }
    return { ok: true, normalizedUrl: normalized };
  } catch {
    return {
      ok: false,
      normalizedUrl: normalized,
      error: "Não foi possível conectar ao servidor.",
    };
  }
}

export interface UserProfile {
  id: string;
  name: string;
  color: string;
  avatar_url?: string | null;
  created_at?: number;
}

export function getStoredProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === "string" && typeof parsed.name === "string") {
      return {
        id: parsed.id,
        name: parsed.name,
        color: parsed.color || "#521A41",
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function setStoredProfile(profile: UserProfile | null): void {
  artistMap = null;
  artistCoverMap = null;
  if (profile) {
    localStorage.setItem(
      ACTIVE_PROFILE_STORAGE_KEY,
      JSON.stringify({ id: profile.id, name: profile.name, color: profile.color }),
    );
  } else {
    localStorage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
  }
}

let onUserNotFoundCallback: (() => void) | null = null;
export function setOnUserNotFoundHandler(cb: (() => void) | null): void {
  onUserNotFoundCallback = cb;
}

const http = axios.create({
  baseURL: getApiBase(),
});

http.interceptors.request.use((config) => {
  config.baseURL = getApiBase();
  const profile = getStoredProfile();
  if (profile?.id) {
    config.headers = config.headers || {};
    config.headers["X-User-Id"] = profile.id;
  }
  return config;
});

http.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const errCode = error?.response?.data?.error;
    if (status === 404 && errCode === "USER_NOT_FOUND") {
      setStoredProfile(null);
      onUserNotFoundCallback?.();
    }
    return Promise.reject(error);
  },
);

export async function getUsers(): Promise<UserProfile[]> {
  const { data } = await http.get("/api/users");
  return (data.users || []).map((u: any) => ({
    id: u.id,
    name: u.name,
    color: u.color || "#521A41",
    avatar_url: u.avatar_url ?? null,
    created_at: u.created_at,
  }));
}

export async function createUser(name: string): Promise<UserProfile> {
  const { data: u } = await http.post("/api/users", { name: name.trim() });
  return {
    id: u.id,
    name: u.name,
    color: u.color || "#521A41",
    avatar_url: u.avatar_url ?? null,
    created_at: u.created_at,
  };
}

export async function deleteUser(id: string): Promise<void> {
  await http.delete(`/api/users/${encodeURIComponent(id)}`);
}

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
  const base = getApiBase();
  if (input) {
    if (/^https?:\/\//.test(input)) {
      if (
        base !== DEFAULT_API_BASE &&
        (input.startsWith("http://localhost:3000") ||
          input.startsWith("http://127.0.0.1:3000"))
      ) {
        return input.replace(/^https?:\/\/(?:localhost|127\.0\.0\.1):3000/, base);
      }
      return input;
    }
    if (input.startsWith("/covers/")) return `${base}${input}`;
    if (input.startsWith("covers/")) return `${base}/${input}`;
    return `${base}/covers/${encodeURIComponent(input)}`;
  }
  if (opts?.trackId)
    return `${base}/covers/track/${encodeURIComponent(opts.trackId)}`;
  if (opts?.albumId)
    return `${base}/covers/album/${encodeURIComponent(opts.albumId)}`;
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
  const resolvedCover = a.cover_path
    ? coverUrl(a.cover_path)
    : a.image
      ? a.image
      : a.localAlbumId || (a.id && !String(a.id).startsWith("td:") && !String(a.id).startsWith("dz:"))
        ? `${getApiBase()}/covers/album/${encodeURIComponent(a.localAlbumId || a.id)}`
        : "";
  return {
    id: a.id,
    title: a.title,
    folderPath: a.folder_path || "",
    coverPath: resolvedCover,
    year: a.year || 0,
    createdAt: a.created_at || "",
    isSaved: Boolean(a.is_saved ?? a.isSaved ?? false),
    savedAt: a.saved_at ?? a.savedAt ?? null,
    externalId: a.external_id ?? a.externalId ?? null,
    localAlbumId: a.local_album_id ?? a.localAlbumId ?? null,
    albumType: a.album_type ?? a.albumType ?? undefined,
    availability: a.availability ?? undefined,
    downloadStatus: a.downloadStatus ?? undefined,
    missingTracksCount:
      typeof a.missing_tracks_count === "number"
        ? a.missing_tracks_count
        : undefined,
    releaseDate: a.release_date ?? a.releaseDate ?? null,
    totalTracks:
      typeof a.total_tracks === "number" ? a.total_tracks : undefined,
    downloadedTracks:
      typeof a.downloaded_tracks === "number" ? a.downloaded_tracks : undefined,
    discCount: typeof a.disc_count === "number" ? a.disc_count : undefined,
    artist: {
      id: a.artist_id || "",
      name,
      coverPath: artistCover || a.artist_image || "",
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
    filePath: t.file_path ?? null,
    discNumber: Number(t.disc_number) >= 1 ? Number(t.disc_number) : 1,
    isDownloaded: Boolean(t.file_path),
    downloadStatus:
      t.download_status || (t.file_path ? "completed" : "none"),
    trackNumber: t.track_number || 0,
    duration: t.duration || 0,
    fileSize: t.file_size ?? null,
    bitrate: t.bitrate ?? null,
    deezerId: t.deezer_id ?? null,
    isrc: t.isrc ?? null,
    popularity: t.popularity ?? null,
    previewUrl: t.preview_url ?? null,
    createdAt: t.created_at || "",
    formattedDuration: formatDuration(t.duration),
    coverPath: coverUrl(t.cover_path || t.album_cover, {
      trackId: t.id,
      albumId: t.album_id,
    }),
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
  const { data } = await http.get("/api/albums", { params: { limit: 1000 } });
  return (data.albums || []).map((a: any) => mapAlbum(a));
}

export async function getAlbum(
  id: string,
  opts?: { refresh?: boolean },
): Promise<AppAlbum> {
  await ensureArtists();
  const { data } = await http.get(`/api/albums/${encodeURIComponent(id)}`, {
    params: opts?.refresh ? { refresh: "true" } : undefined,
  });
  return mapAlbum(data);
}

export async function getAlbumTracks(
  id: string,
  opts?: { refresh?: boolean },
): Promise<AppTrack[]> {
  const album = await getAlbum(id, opts);
  const { data } = await http.get(`/api/albums/${encodeURIComponent(id)}/tracks`, {
    params: opts?.refresh ? { refresh: "true" } : undefined,
  });
  return (data.tracks || []).map((t: any) =>
    mapTrack(t, {
      artistName: album.artist.name,
      albumTitle: album.title,
      artistCoverPath: album.artist.coverPath,
    }),
  );
}

export async function getTracksBatch(ids: string[]): Promise<AppTrack[]> {
  const cleanIds = Array.from(
    new Set(ids.filter((id) => typeof id === "string" && id.trim().length > 0)),
  );
  if (cleanIds.length === 0) return [];
  const results: AppTrack[] = [];
  for (let i = 0; i < cleanIds.length; i += 100) {
    const chunk = cleanIds.slice(i, i + 100);
    try {
      const { data } = await http.post("/api/tracks/batch", { ids: chunk });
      for (const t of data.tracks || []) {
        results.push(
          mapTrack(t, {
            artistName: t.artist_name || "Desconhecido",
            albumTitle: t.album_title || "Álbum",
          }),
        );
      }
    } catch {
      // ignore batch error
    }
  }
  return results;
}

export async function deleteAlbum(id: string): Promise<void> {
  await http.delete(`/api/albums/${id}`);
  invalidateDomains("library", "home", "releases", "favorites");
}

export function streamUrl(id: string): string {
  const userId = getStoredProfile()?.id || "";
  return `${getApiBase()}/api/tracks/${id}/stream?userId=${encodeURIComponent(userId)}`;
}

export async function getArtists(): Promise<AppArtist[]> {
  const { data } = await http.get("/api/artists", { params: { limit: 1000 } });
  return (data.artists || []).map((a: any) => ({
    id: a.id,
    name: a.name,
    coverPath: a.cover_path ? coverUrl(a.cover_path) : "",
    createdAt: a.created_at || "",
    isFollowed: Boolean(a.is_followed ?? a.isFollowed ?? true),
    followedAt: a.followed_at ?? a.followedAt ?? null,
  }));
}

export async function getArtist(
  id: string,
  opts?: { refresh?: boolean },
): Promise<AppArtist> {
  const { data } = await http.get(`/api/artists/${encodeURIComponent(id)}`, {
    params: opts?.refresh ? { refresh: "true" } : undefined,
  });
  return {
    id: data.id,
    name: data.name,
    coverPath: data.image
      ? data.image
      : data.cover_path
        ? coverUrl(data.cover_path)
        : "",
    createdAt: data.created_at || "",
    isFollowed: Boolean(data.is_followed ?? data.isFollowed ?? false),
    followedAt: data.followed_at ?? data.followedAt ?? null,
    externalId: data.externalId ?? null,
    isLocal: Boolean(data.is_local ?? true),
    nextCursor: data.nextCursor ?? null,
    hasMore: Boolean(data.hasMore),
  };
}

export async function getArtistAlbumsPage(
  artistId: string,
  opts?: { refresh?: boolean; cursor?: string },
): Promise<{ albums: AppAlbum[]; nextCursor: string | null; hasMore: boolean }> {
  const params: Record<string, string> = {};
  if (opts?.refresh) params.refresh = "true";
  if (opts?.cursor) params.cursor = opts.cursor;
  const { data } = await http.get(
    `/api/artists/${encodeURIComponent(artistId)}/albums`,
    { params: Object.keys(params).length ? params : undefined },
  );
  return {
    albums: (data.albums || []).map((a: any) => mapAlbum(a)),
    nextCursor: data.nextCursor ?? null,
    hasMore: Boolean(data.hasMore),
  };
}

// CRÍTICO: usar /api/artists/:id/albums (todo o catálogo do servidor daquele artista com is_saved)
// em vez de /api/albums?artistId=... (que agora filtra apenas user_saved_albums do perfil)
export async function getArtistAlbums(artistId: string): Promise<AppAlbum[]> {
  const page = await getArtistAlbumsPage(artistId);
  return page.albums;
}

export async function saveAlbum(albumId: string): Promise<void> {
  await http.post(`/api/albums/${encodeURIComponent(albumId)}/save`);
  invalidateDomains("library");
}

export async function unsaveAlbum(albumId: string): Promise<void> {
  await http.delete(`/api/albums/${encodeURIComponent(albumId)}/save`);
  invalidateDomains("library");
}

export async function followArtist(
  artistId: string,
  meta?: { name?: string; image?: string },
): Promise<{ artistId: string; is_followed: boolean; followed_at: number }> {
  const { data } = await http.post(
    `/api/artists/${encodeURIComponent(artistId)}/follow`,
    meta,
  );
  artistMap = null;
  artistCoverMap = null;
  invalidateDomains("library", "releases", "discover_weekly");
  return data;
}

export async function unfollowArtist(artistId: string): Promise<void> {
  await http.delete(`/api/artists/${encodeURIComponent(artistId)}/follow`);
  artistMap = null;
  artistCoverMap = null;
  invalidateDomains("library", "releases", "discover_weekly");
}

export interface ArtistFavoritesResponse {
  artist: AppArtist;
  tracks: AppTrack[];
  total: number;
}

export async function getArtistFavorites(
  artistId: string,
): Promise<ArtistFavoritesResponse> {
  const { data } = await http.get(
    `/api/artists/${encodeURIComponent(artistId)}/favorites`,
  );
  const artist: AppArtist = {
    id: data.artist.id,
    name: data.artist.name,
    coverPath: data.artist.cover_path ? coverUrl(data.artist.cover_path) : "",
    createdAt: data.artist.created_at || "",
  };
  const tracks: AppTrack[] = (data.tracks || []).map((t: any) => {
    const mapped = mapTrack(t, {
      artistName: t.artist_name || artist.name,
      albumTitle: t.album_title || "Álbum",
      artistCoverPath: artist.coverPath,
    });
    const albumCover = coverUrl(t.album_cover, { albumId: t.album_id });
    return {
      ...mapped,
      artist: {
        ...mapped.artist,
        id: t.artist_id || artist.id,
      },
      album: {
        ...mapped.album,
        year: t.album_year || 0,
        coverPath: albumCover,
        artist: {
          ...mapped.album.artist,
          id: t.artist_id || artist.id,
        },
      },
    };
  });
  return {
    artist,
    tracks,
    total: typeof data.total === "number" ? data.total : tracks.length,
  };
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
  invalidateDomains("favorites", "library", "home");
}

export async function removeFromFavorites(trackId: string): Promise<void> {
  await http.delete(`/api/favorites/${trackId}`);
  invalidateDomains("favorites", "library", "home");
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
  userId?: string;
  isShared?: boolean;
  ownerName?: string | null;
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
    userId: p.user_id,
    isShared: Boolean(p.is_shared),
    ownerName: p.ownerName ?? null,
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
  invalidateDomains("playlists", "library", "home");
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
    userId: p.user_id,
    isShared: Boolean(p.is_shared),
    ownerName: p.ownerName ?? null,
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
    userId: p.user_id,
    isShared: Boolean(p.is_shared),
    ownerName: p.ownerName ?? null,
    tracks,
  };
}

export async function updatePlaylistSharing(
  id: string,
  isShared: boolean,
): Promise<{ isShared: boolean }> {
  const { data } = await http.patch(`/api/playlists/${id}`, {
    is_shared: isShared,
  });
  invalidateDomains("playlists", "library", "home");
  return { isShared: Boolean(data.is_shared) };
}

export async function deletePlaylist(id: string): Promise<void> {
  await http.delete(`/api/playlists/${id}`);
  invalidateDomains("playlists", "library", "home");
}

export async function addTrackToPlaylist(
  playlistId: string,
  trackId: string,
): Promise<void> {
  await http.post(`/api/playlists/${playlistId}/tracks`, { trackId });
  invalidateDomains("playlists", "library");
}

export async function removeTrackFromPlaylist(
  playlistId: string,
  trackId: string,
): Promise<void> {
  await http.delete(`/api/playlists/${playlistId}/tracks/${trackId}`);
  invalidateDomains("playlists", "library");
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
    invalidateDomains("home");
  } catch (err) {
    console.error("Failed to record playback:", err);
  }
}

export interface RecordPlayPayload {
  trackId: string;
  listenedSeconds: number;
  completed?: boolean;
  sourceType?:
    | "album"
    | "playlist"
    | "artist"
    | "search"
    | "favorites"
    | "tracks"
    | "track";
  deviceId?: string;
  playInstanceId?: string;
  clientEventId?: string;
}

export async function recordPlay(payload: RecordPlayPayload): Promise<void> {
  try {
    await http.post("/api/plays", payload);
  } catch (err) {
    console.warn("Failed to record play:", err);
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

export interface HomeDiscoverData {
  recentAlbums: HomeActivityItem[];
  artists: HomeActivityItem[];
  sharedPlaylists: HomeActivityItem[];
}

function mapHomeItems(items: any[]): HomeActivityItem[] {
  return (items || []).map((item: any) => ({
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

export async function getHomeDiscover(): Promise<HomeDiscoverData> {
  const { data } = await http.get("/api/home/discover");
  return {
    recentAlbums: mapHomeItems(data.recentAlbums || []),
    artists: mapHomeItems(data.artists || []),
    sharedPlaylists: mapHomeItems(data.sharedPlaylists || []),
  };
}

export type SearchSectionKey = "artists" | "albums" | "tracks";
export type ExternalAlbumType = "album" | "ep" | "single";

export interface SearchArtistItem {
  kind: "artist";
  id?: string;
  name: string;
  externalId?: string;
  image?: string;
  local: boolean;
  isFollowed?: boolean;
}
export type ExternalDownloadStatus = "downloaded" | "downloading" | "queued";

export interface SearchAlbumItem {
  kind: "album";
  id?: string;
  title: string;
  artist: string;
  cover?: string;
  externalId?: string;
  albumType?: ExternalAlbumType;
  totalTracks?: number;
  releaseDate?: string;
  local: boolean;
  downloadStatus?: ExternalDownloadStatus;
  localAlbumId?: string;
  isSaved?: boolean;
}
export interface SearchTrackItem {
  kind: "track";
  id?: string;
  title: string;
  artist: string;
  album?: string;
  cover?: string;
  externalId?: string;
  isrc?: string;
  duration?: number;
  albumId?: string;
  local: boolean;
  downloadStatus?: ExternalDownloadStatus;
  localAlbumId?: string;
  localTrackId?: string;
}
export type SearchItem = SearchArtistItem | SearchAlbumItem | SearchTrackItem;

const DEFAULT_SECTION_ORDER: SearchSectionKey[] = [
  "artists",
  "albums",
  "tracks",
];

function normalizeSectionOrder(raw: unknown): SearchSectionKey[] {
  if (!Array.isArray(raw)) return [...DEFAULT_SECTION_ORDER];
  const valid = raw.filter(
    (s): s is SearchSectionKey =>
      s === "artists" || s === "albums" || s === "tracks",
  );
  if (valid.length === 0) return [...DEFAULT_SECTION_ORDER];
  for (const k of DEFAULT_SECTION_ORDER) {
    if (!valid.includes(k)) valid.push(k);
  }
  return valid;
}

export async function searchLocal(
  q: string,
  signal?: AbortSignal,
): Promise<{
  local: SearchItem[];
  localSectionOrder: SearchSectionKey[];
}> {
  const { data } = await http.get("/api/search/local", {
    params: { q },
    signal,
  });
  return {
    local: mapSearchResults(data.local, true),
    localSectionOrder: normalizeSectionOrder(data?.local?.sectionOrder),
  };
}

export async function searchExternal(
  q: string,
  signal?: AbortSignal,
): Promise<{
  external: SearchItem[];
  externalSectionOrder: SearchSectionKey[];
}> {
  const { data } = await http.get("/api/search/external", {
    params: { q },
    signal,
  });
  return {
    external: mapSearchResults(data.external, false),
    externalSectionOrder: normalizeSectionOrder(data?.external?.sectionOrder),
  };
}

export async function getSearch(q: string): Promise<{
  local: SearchItem[];
  external: SearchItem[];
  localSectionOrder: SearchSectionKey[];
  externalSectionOrder: SearchSectionKey[];
}> {
  const { data } = await http.get("/api/search", { params: { q } });
  return {
    local: mapSearchResults(data.local, true),
    external: mapSearchResults(data.external, false),
    localSectionOrder: normalizeSectionOrder(data?.local?.sectionOrder),
    externalSectionOrder: normalizeSectionOrder(data?.external?.sectionOrder),
  };
}

function mapSearchResults(group: any, local: boolean): SearchItem[] {
  const items: SearchItem[] = [];
  for (const a of group?.artists || []) {
    items.push({
      kind: "artist",
      id: a.id,
      name: a.name,
      externalId: a.externalId,
      image: coverUrl(a.image || a.cover_path),
      local,
      isFollowed: Boolean(a.is_followed ?? a.isFollowed ?? false),
    });
  }
  for (const al of group?.albums || []) {
    items.push({
      kind: "album",
      id: al.id,
      title: al.title,
      artist: al.artist_name || al.artist || "",
      cover: coverUrl(al.cover_path || al.image, { albumId: al.id }),
      externalId: al.externalId,
      albumType: al.albumType,
      totalTracks: al.totalTracks ?? al.trackCount,
      releaseDate: al.releaseDate,
      local,
      downloadStatus: al.downloadStatus,
      localAlbumId: al.localAlbumId,
      isSaved: Boolean(al.is_saved ?? al.isSaved ?? false),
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
      externalId: t.externalId || t.id,
      isrc: t.isrc,
      duration: t.duration,
      albumId: t.album_id,
      local,
      downloadStatus: t.downloadStatus,
      localAlbumId: t.localAlbumId,
      localTrackId: t.localTrackId,
    });
  }
  return items;
}

export async function downloadAlbum(externalId: string) {
  const { data } = await http.post("/api/downloads/album", { externalId });
  invalidateDomains("library");
  return data;
}

export async function downloadMissingAlbumTracks(idOrExternalId: string) {
  const { data } = await http.post(
    `/api/albums/${encodeURIComponent(idOrExternalId)}/download-missing`,
  );
  invalidateDomains("library");
  return data;
}

export async function downloadExternalAlbum(params: {
  externalId?: string;
  title: string;
  artist: string;
}) {
  if (params.externalId) {
    return downloadAlbum(params.externalId);
  }
  const { data } = await http.post("/api/downloads/album", {
    query: { album: params.title, artist: params.artist },
  });
  invalidateDomains("library");
  return data;
}

export async function downloadTrack(query: {
  artist: string;
  title: string;
  album?: string;
  isrc?: string;
  duration?: number;
  externalAlbumId?: string;
  externalId?: string;
  trackNumber?: number;
  discNumber?: number;
  year?: number;
  albumCoverUrl?: string;
}) {
  const { data } = await http.post("/api/downloads", { type: "track", query });
  invalidateDomains("library");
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
  sourceUrl?: string | null;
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

export interface ActiveDownloadJob {
  jobId: string;
  title: string;
  artist: string;
  album?: string;
  type?: "download" | "radio";
  progress: number;
}

export interface WorkerStatus {
  running: boolean;
  currentJobId?: string | null;
  currentTitle?: string | null;
  runningCount?: number;
  concurrency?: number;
  activeJobs?: ActiveDownloadJob[];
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
  items: { jobId?: string; query: any; sourceUrl: string }[],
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

function getDeviceId(): string {
  let id = localStorage.getItem("nocturnus_device_id");
  if (!id) {
    id = "dev_" + Math.random().toString(36).substr(2, 9) + "_" + Date.now();
    localStorage.setItem("nocturnus_device_id", id);
  }
  return id;
}

export async function syncPlaybackQueue(
  currentIndex: number,
  queue: Array<{ trackId: string }>,
): Promise<void> {
  try {
    const deviceId = getDeviceId();
    await http.post(
      "/api/playback/queue",
      { currentIndex, queue },
      { headers: { "x-device-id": deviceId } }
    );
  } catch (err) {
    console.warn("[client] syncPlaybackQueue error:", err);
  }
}

export type RetrospectivePeriodType = "monthly" | "annual";

export interface RetrospectiveAvailableItem {
  periodType: RetrospectivePeriodType;
  periodKey: string;
  periodLabel: string;
  generatedAt: number;
  seenAt: number | null;
}

export interface RetrospectiveHighlight {
  periodType: RetrospectivePeriodType;
  periodKey: string;
  periodLabel: string;
  reason: "unseen" | "recent";
}

export interface RetrospectiveAvailableResponse {
  available: RetrospectiveAvailableItem[];
  highlight: RetrospectiveHighlight | null;
}

export interface SoundtrackItem {
  trackId: string;
  title: string;
  artistName: string;
  startSeconds: number;
}

export interface RetrospectiveSoundtrack {
  intro: SoundtrackItem | null;
  topTrack: SoundtrackItem | null;
  topArtist: SoundtrackItem | null;
  topAlbum: SoundtrackItem | null;
  summary: SoundtrackItem | null;
  chapters?: Record<string, SoundtrackItem | null>;
}

export interface RetrospectiveTopTrackItem {
  rank: number;
  trackId: string;
  title: string;
  artistName: string;
  albumTitle: string;
  coverUrl: string | null;
  plays: number;
  totalSeconds: number;
  duration: number;
  completionRate: number;
  peakDay: string;
  peakDayPlays: number;
}

export interface RetrospectiveTopArtistItem {
  rank: number;
  artistId: string | null;
  name: string;
  coverUrl: string | null;
  plays: number;
  totalSeconds: number;
  sharePercent: number;
  topTrackId: string | null;
  topTrackTitle: string | null;
}

export interface RetrospectiveTopAlbumItem {
  rank: number;
  albumId: string | null;
  title: string;
  artistName: string;
  coverUrl: string | null;
  year: number | null;
  plays: number;
  totalSeconds: number;
  distinctTracksHeard: number;
  totalAlbumTracks: number;
  coverageRatio: number;
  topTrackId: string | null;
}

export interface ArtistSprintMonthData {
  month: string;
  cumulativeSeconds: number;
  rank: number;
}

export interface ArtistSprintEntry {
  artistName: string;
  coverUrl: string | null;
  history: ArtistSprintMonthData[];
}

export interface ListeningAge {
  averageYear: number;
  dominantDecadeLabel: string;
  tagline: string;
}

export interface PeakPeriodInfo {
  period: "madrugada" | "manha" | "tarde" | "noite";
  sharePercent: number;
}

export interface RecordDayInfo {
  date: string;
  totalMinutes: number;
  totalPlays: number;
  signatureTrack: {
    trackId: string;
    title: string;
    artistName: string;
    coverUrl: string | null;
  } | null;
}

export interface RhythmInfo {
  peakPeriod: PeakPeriodInfo;
  longestStreakDays: number;
  recordDay: RecordDayInfo | null;
}

export interface HonorableMentions {
  nearMissArtist: { name: string; subtitle: string; coverUrl: string | null; plays: number } | null;
  nearMissTrack: { name: string; subtitle: string; coverUrl: string | null; plays: number } | null;
  infiniteReplay: {
    trackId: string;
    title: string;
    artistName: string;
    coverUrl: string | null;
    date: string;
    playsInDay: number;
  } | null;
  noSkipTrack: {
    trackId: string;
    title: string;
    artistName: string;
    coverUrl: string | null;
    completionRate: number;
    totalPlays: number;
  } | null;
}

export interface ArchetypeInfo {
  id: string;
  title: string;
  subtitle: string;
  highlightStat: string;
}

export interface RetrospectiveTotals {
  totalSeconds: number;
  totalMinutes: number;
  totalHours: number;
  totalPlays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  activeDays: number;
  deltaVsPreviousPercent: number | null;
}

export interface RetrospectivePayload {
  version: 1;
  periodType: RetrospectivePeriodType;
  periodKey: string;
  periodLabel: string;
  generatedAt: number;
  totals: RetrospectiveTotals;
  topTracks: RetrospectiveTopTrackItem[];
  topArtists: RetrospectiveTopArtistItem[];
  topAlbums: RetrospectiveTopAlbumItem[];
  artistSprint: ArtistSprintEntry[];
  listeningAge: ListeningAge | null;
  rhythm: RhythmInfo;
  honorableMentions: HonorableMentions;
  archetype: ArchetypeInfo;
  soundtrack: RetrospectiveSoundtrack;
  topPlaylistTrackIds: string[];
}

export async function getAvailableRetrospectives(): Promise<RetrospectiveAvailableResponse> {
  const { data } = await http.get("/api/retrospective/available");
  return {
    available: data?.available || [],
    highlight: data?.highlight || null,
  };
}

export async function getRetrospective(
  type: RetrospectivePeriodType,
  key: string,
): Promise<{ payload: RetrospectivePayload; seenAt: number | null }> {
  const { data } = await http.get(
    `/api/retrospective/${encodeURIComponent(type)}/${encodeURIComponent(key)}`,
  );
  return data;
}

export async function markRetrospectiveSeen(
  type: RetrospectivePeriodType,
  key: string,
): Promise<void> {
  await http.post(
    `/api/retrospective/${encodeURIComponent(type)}/${encodeURIComponent(key)}/seen`,
  );
  invalidateDomains("retrospectives", "home");
}

export async function getDebugMockRetrospective(
  type: RetrospectivePeriodType,
): Promise<RetrospectivePayload> {
  const { data } = await http.get("/api/retrospective/debug-mock", {
    params: { type },
  });
  return data;
}

export type ReleaseType = "album" | "ep" | "single";
export type ReleaseStatus = "new" | "downloading" | "downloaded";
export type ReleaseTrackDownloadStatus =
  | "idle"
  | "pending"
  | "running"
  | "completed"
  | "failed";

export interface ReleaseItem {
  id: string;
  artistId: string;
  artistName: string;
  artistCover: string | null;
  title: string;
  releaseType: ReleaseType;
  releaseDate: string;
  year: number;
  coverUrl: string | null;
  trackCount: number;
  status: ReleaseStatus;
  downloadedAlbumId: string | null;
  isRelease: true;
  isSeen: boolean;
  isDismissed: boolean;
  detectedAt: number;
}

export interface ReleaseTrackItem {
  id: string;
  releaseId: string;
  trackNumber: number;
  title: string;
  artistName: string;
  duration: number;
  isrc: string | null;
  downloadStatus: ReleaseTrackDownloadStatus;
}

export interface ReleaseDetail extends ReleaseItem {
  tracks: ReleaseTrackItem[];
}

function mapRelease(r: any): ReleaseItem {
  return {
    id: r.id,
    artistId: r.artistId,
    artistName: r.artistName || "Desconhecido",
    artistCover: r.artistCover ? coverUrl(r.artistCover) : null,
    title: r.title,
    releaseType: r.releaseType || "album",
    releaseDate: r.releaseDate || "",
    year: r.year || 0,
    coverUrl: r.coverUrl ? coverUrl(r.coverUrl) : null,
    trackCount: r.trackCount || 0,
    status: r.status || "new",
    downloadedAlbumId: r.downloadedAlbumId || null,
    isRelease: true,
    isSeen: Boolean(r.isSeen),
    isDismissed: Boolean(r.isDismissed),
    detectedAt: r.detectedAt || 0,
  };
}

export async function getHomeReleases(): Promise<ReleaseItem[]> {
  const { data } = await http.get("/api/releases", {
    params: { scope: "home" },
  });
  return (data?.releases || []).map(mapRelease);
}

export async function getArtistReleases(artistId: string): Promise<ReleaseItem[]> {
  const { data } = await http.get("/api/releases", {
    params: { scope: "all", artistId },
  });
  return (data?.releases || []).map(mapRelease);
}

export async function getRelease(id: string): Promise<ReleaseDetail> {
  const { data } = await http.get(`/api/releases/${encodeURIComponent(id)}`);
  return {
    ...mapRelease(data),
    tracks: (data?.tracks || []).map((t: any) => ({
      id: t.id,
      releaseId: t.releaseId,
      trackNumber: t.trackNumber || 0,
      title: t.title,
      artistName: t.artistName || data.artistName || "Desconhecido",
      duration: t.duration || 0,
      isrc: t.isrc || null,
      downloadStatus: t.downloadStatus || "idle",
    })),
  };
}

export async function markReleaseSeen(id: string): Promise<void> {
  await http.post(`/api/releases/${encodeURIComponent(id)}/seen`);
  invalidateDomains("releases", "home");
}

export async function markAllReleasesSeen(): Promise<void> {
  await http.post("/api/releases/seen-all");
  invalidateDomains("releases", "home");
}

export async function dismissRelease(id: string): Promise<void> {
  await http.post(`/api/releases/${encodeURIComponent(id)}/dismiss`);
  invalidateDomains("releases", "home");
}

export async function downloadRelease(id: string): Promise<any> {
  const { data } = await http.post(
    `/api/releases/${encodeURIComponent(id)}/download`,
  );
  invalidateDomains("releases");
  return data;
}

export async function downloadReleaseTrack(
  releaseId: string,
  trackId: string,
): Promise<any> {
  const { data } = await http.post(
    `/api/releases/${encodeURIComponent(releaseId)}/tracks/${encodeURIComponent(trackId)}/download`,
  );
  invalidateDomains("releases");
  return data;
}

export interface ArtistReleaseSyncResult {
  artistId: string;
  artistName: string;
  provider: string;
  insertedReleases: number;
  checkedAt: number;
}

export async function syncArtistReleases(
  artistId: string,
): Promise<ArtistReleaseSyncResult> {
  const { data } = await http.post<ArtistReleaseSyncResult>(
    `/api/releases/sync/${encodeURIComponent(artistId)}`,
  );
  invalidateDomains("releases", "home", "library");
  return data;
}

export async function downloadLibraryTrack(trackId: string): Promise<any> {
  const { data } = await http.post(
    `/api/tracks/${encodeURIComponent(trackId)}/download`,
  );
  invalidateDomains("library");
  return data;
}

export type ArtistRadioStatus = "idle" | "generating" | "ready" | "failed";

export interface ArtistRadio {
  id: string;
  userId: string;
  artistId: string;
  artistName: string;
  artistCover: string | null;
  status: ArtistRadioStatus;
  targetCount: number;
  readyCount: number;
  failedCount: number;
  featuredArtists: string[];
  generatedAt: number | null;
  updatedAt: number;
}

export interface ArtistRadioResponse {
  radio: ArtistRadio | null;
  tracks: AppTrack[];
}

export interface BlockedArtist {
  artistNameNorm: string;
  artistName: string;
  mbid: string | null;
  deezerId: number | null;
  createdAt: number;
}

function mapArtistRadioResponse(data: any): ArtistRadioResponse {
  const rawRadio = data?.radio;
  const radio: ArtistRadio | null = rawRadio
    ? {
        id: rawRadio.id,
        userId: rawRadio.userId,
        artistId: rawRadio.artistId,
        artistName: rawRadio.artistName || "",
        artistCover: rawRadio.artistCover ? coverUrl(rawRadio.artistCover) : null,
        status: rawRadio.status || "idle",
        targetCount: rawRadio.targetCount || 50,
        readyCount: rawRadio.readyCount || 0,
        failedCount: rawRadio.failedCount || 0,
        featuredArtists: Array.isArray(rawRadio.featuredArtists)
          ? rawRadio.featuredArtists
          : [],
        generatedAt: rawRadio.generatedAt ?? null,
        updatedAt: rawRadio.updatedAt || 0,
      }
    : null;

  const tracks: AppTrack[] = (data?.tracks || []).map((t: any) =>
    mapTrack(t, {
      artistName: t.artist_name || radio?.artistName || "Desconhecido",
      albumTitle: t.album_title || "Álbum",
      artistCoverPath: t.artist_cover ? coverUrl(t.artist_cover) : undefined,
    }),
  );

  return { radio, tracks };
}

export async function getArtistRadio(
  artistId: string,
): Promise<ArtistRadioResponse> {
  const { data } = await http.get(
    `/api/radio/artist/${encodeURIComponent(artistId)}`,
  );
  return mapArtistRadioResponse(data);
}

export async function generateArtistRadio(
  artistId: string,
): Promise<ArtistRadioResponse> {
  const { data } = await http.post(
    `/api/radio/artist/${encodeURIComponent(artistId)}/generate`,
  );
  invalidateDomains("radio");
  return mapArtistRadioResponse(data);
}

export async function saveRadioAsPlaylist(
  artistId: string,
  name?: string,
): Promise<AppPlaylist> {
  const { data } = await http.post(
    `/api/radio/artist/${encodeURIComponent(artistId)}/save-playlist`,
    name ? { name } : {},
  );
  invalidateDomains("playlists", "library", "home");
  const p = data.playlist;
  return {
    id: p.id,
    name: p.name,
    description: p.description || null,
    coverPath: p.cover_path ? coverUrl(p.cover_path) : null,
    covers: [],
    trackCount: p.track_count || 0,
    totalDurationSeconds: p.total_duration || 0,
    createdAt: p.created_at ? new Date(p.created_at * 1000).toISOString() : "",
    userId: p.user_id,
    isShared: Boolean(p.is_shared),
  };
}

export async function getBlockedArtists(): Promise<BlockedArtist[]> {
  const { data } = await http.get("/api/radio/blocked-artists");
  return data?.blockedArtists || [];
}

export async function blockArtist(
  artistName: string,
  opts?: { mbid?: string; deezerId?: number },
): Promise<void> {
  await http.post("/api/radio/blocked-artists", {
    artistName,
    ...(opts?.mbid ? { mbid: opts.mbid } : {}),
    ...(opts?.deezerId != null ? { deezerId: opts.deezerId } : {}),
  });
  invalidateDomains("blocked_artists", "radio", "discover_weekly");
}

export async function unblockArtist(artistNameNorm: string): Promise<void> {
  await http.delete(
    `/api/radio/blocked-artists/${encodeURIComponent(artistNameNorm)}`,
  );
  invalidateDomains("blocked_artists", "radio", "discover_weekly");
}

export type WeeklyDiscoveryStatus = "generating" | "ready" | "failed";

export interface WeeklyDiscovery {
  id: string;
  userId: string;
  weekKey: string;
  status: WeeklyDiscoveryStatus;
  targetCount: number;
  readyCount: number;
  failedCount: number;
  seedArtists: string[];
  covers: string[];
  generatedAt: number;
  updatedAt: number;
}

export interface WeeklyDiscoveryResponse {
  discovery: WeeklyDiscovery | null;
  tracks: AppTrack[];
}

function mapWeeklyDiscoveryResponse(data: any): WeeklyDiscoveryResponse {
  const raw = data?.discovery;
  const discovery: WeeklyDiscovery | null = raw
    ? {
        id: raw.id,
        userId: raw.userId,
        weekKey: raw.weekKey || "",
        status: raw.status || "ready",
        targetCount: raw.targetCount || 30,
        readyCount: raw.readyCount || 0,
        failedCount: raw.failedCount || 0,
        seedArtists: Array.isArray(raw.seedArtists) ? raw.seedArtists : [],
        covers: Array.isArray(raw.covers)
          ? raw.covers.filter(Boolean).map((c: string) => coverUrl(c))
          : [],
        generatedAt: raw.generatedAt || 0,
        updatedAt: raw.updatedAt || 0,
      }
    : null;

  const tracks: AppTrack[] = (data?.tracks || []).map((t: any) =>
    mapTrack(t, {
      artistName: t.artist_name || "Desconhecido",
      albumTitle: t.album_title || "Álbum",
      artistCoverPath: t.artist_cover ? coverUrl(t.artist_cover) : undefined,
    }),
  );

  return { discovery, tracks };
}

export async function getDiscoverWeekly(): Promise<WeeklyDiscoveryResponse> {
  const { data } = await http.get("/api/radio/discover-weekly");
  return mapWeeklyDiscoveryResponse(data);
}

export async function saveDiscoverWeeklyAsPlaylist(
  name?: string,
): Promise<AppPlaylist> {
  const { data } = await http.post(
    "/api/radio/discover-weekly/save-playlist",
    name ? { name } : {},
  );
  invalidateDomains("playlists", "library", "home");
  const p = data.playlist;
  return {
    id: p.id,
    name: p.name,
    description: p.description || null,
    coverPath: p.cover_path ? coverUrl(p.cover_path) : null,
    covers: [],
    trackCount: p.track_count || 0,
    totalDurationSeconds: p.total_duration || 0,
    createdAt: p.created_at ? new Date(p.created_at * 1000).toISOString() : "",
    userId: p.user_id,
    isShared: Boolean(p.is_shared),
  };
}

export async function debugGenerateDiscoverWeekly(
  weekKey?: string,
): Promise<WeeklyDiscoveryResponse> {
  const { data } = await http.post(
    "/api/radio/discover-weekly/debug-generate",
    weekKey ? { weekKey } : {},
  );
  invalidateDomains("discover_weekly");
  return mapWeeklyDiscoveryResponse(data);
}

export async function getAutoplayTracks(
  seedTrackIds: string[],
  excludeIds: string[] = [],
  limit = 10,
): Promise<AppTrack[] | null> {
  const cleanSeeds = Array.from(
    new Set(seedTrackIds.map((id) => String(id || "").trim()).filter(Boolean)),
  ).slice(0, 100);
  if (cleanSeeds.length === 0) return null;

  const cleanExclude = Array.from(
    new Set(excludeIds.map((id) => String(id || "").trim()).filter(Boolean)),
  ).slice(-5000);

  try {
    const { data } = await http.post("/api/radio/autoplay", {
      seedTrackIds: cleanSeeds,
      excludeIds: cleanExclude,
      limit,
    });
    const rawTracks = Array.isArray(data?.tracks) ? data.tracks : [];
    return rawTracks.map((t: any) =>
      mapTrack(t, {
        artistName: t.artist_name || "Desconhecido",
        albumTitle: t.album_title || "",
        artistCoverPath: t.artist_cover ? coverUrl(t.artist_cover) : undefined,
      }),
    );
  } catch {
    return null;
  }
}
