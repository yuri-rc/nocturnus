import type Database from "better-sqlite3";
import {
  generateId,
  getDb,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { trackExistsById } from "../../infrastructure/repositories/favoriteRepository.js";
import {
  addTrackToPlaylist as insertPlaylistTrack,
  createPlaylist as insertPlaylist,
  deleteOwnedPlaylist,
  findOwnedPlaylistById,
  findVisiblePlaylistById,
  getMaxPlaylistTrackPosition,
  isTrackInPlaylist,
  listPlaylistCoverSources,
  listPlaylistTrackIds,
  listPlaylistTracks,
  listVisiblePlaylists,
  removeTrackFromPlaylist as deletePlaylistTrack,
  reorderPlaylistTracks,
  updatePlaylist as persistPlaylistUpdate,
} from "../../infrastructure/repositories/playlistRepository.js";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../errors/domainErrors.js";
import { promoteTrackToLibrary } from "./radioService.js";

export interface PlaylistServiceOptions {
  db?: Database.Database;
  promoteTrack?: (trackId: string) => void;
}

export function buildPlaylistCovers(
  coverPath: string | null | undefined,
  rows: Array<{
    track_id?: string;
    id?: string;
    album_id?: string | null;
    track_cover?: string | null;
    cover_path?: string | null;
    album_cover?: string | null;
  }>,
): string[] {
  if (coverPath) {
    return [coverPath];
  }
  const distinctCovers: string[] = [];
  const seenKeys = new Set<string>();
  for (const r of rows) {
    const cover =
      r.track_cover ||
      r.cover_path ||
      r.album_cover ||
      `/covers/album/${r.album_id}`;
    const key = r.album_id || r.track_id || r.id || "";
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      distinctCovers.push(cover);
      if (distinctCovers.length === 4) break;
    }
  }
  return distinctCovers;
}

export function listPlaylists(
  userId: string,
  db: Database.Database = getDb(),
): any[] {
  const playlists = listVisiblePlaylists(userId, db);
  for (const p of playlists) {
    if (p.cover_path) {
      p.covers = [p.cover_path];
    } else {
      const rows = listPlaylistCoverSources(p.id, db);
      p.covers = buildPlaylistCovers(null, rows);
    }
  }
  return playlists;
}

export function createPlaylist(
  userId: string,
  body: any,
  db: Database.Database = getDb(),
): any {
  if (!body?.name?.trim()) {
    throw new ValidationError("name is required");
  }
  const id = generateId();
  const name = body.name.trim();
  const description = body.description?.trim() || null;
  const coverPath = body.cover_path?.trim() || null;
  const created = insertPlaylist(
    {
      id,
      userId,
      name,
      description,
      coverPath,
      createdAt: nowSeconds(),
    },
    db,
  );
  return {
    ...created,
    track_count: 0,
    total_duration: 0,
    covers: coverPath ? [coverPath] : [],
  };
}

export function getPlaylistDetail(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
): any {
  const playlist = findVisiblePlaylistById(id, userId, db);
  if (!playlist) {
    throw new NotFoundError("Not Found");
  }
  const tracks = listPlaylistTracks(id, db);
  const covers = buildPlaylistCovers(playlist.cover_path, tracks);
  const totalDuration = tracks.reduce((acc, t) => acc + (t.duration || 0), 0);

  return {
    ...playlist,
    track_count: tracks.length,
    total_duration: totalDuration,
    covers,
    tracks,
  };
}

export function updatePlaylist(
  userId: string,
  id: string,
  method: string,
  body: any,
  db: Database.Database = getDb(),
): any {
  const b = body || {};
  const existing = findOwnedPlaylistById(id, userId, db);
  if (!existing) {
    throw new NotFoundError("Not Found");
  }

  const rawShared =
    b.is_shared !== undefined
      ? b.is_shared
      : b.isShared !== undefined
        ? b.isShared
        : undefined;
  const hasSharedUpdate = rawShared !== undefined;

  if (b.name !== undefined && !String(b.name).trim()) {
    throw new ValidationError("name is required");
  }
  if (method === "PUT" && b.name === undefined && !hasSharedUpdate) {
    throw new ValidationError("name is required");
  }

  const name = b.name !== undefined ? String(b.name).trim() : existing.name;
  const description =
    b.description !== undefined
      ? b.description?.trim() || null
      : existing.description;
  const coverPath =
    b.cover_path !== undefined
      ? b.cover_path?.trim() || null
      : existing.cover_path;
  const isShared = hasSharedUpdate ? (rawShared ? 1 : 0) : existing.is_shared;

  return persistPlaylistUpdate(id, { name, description, coverPath, isShared }, db);
}

export function deletePlaylist(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
): void {
  const removed = deleteOwnedPlaylist(id, userId, db);
  if (!removed) {
    throw new NotFoundError("Not Found");
  }
}

export function addTrackToPlaylist(
  userId: string,
  playlistId: string,
  body: any,
  opts: PlaylistServiceOptions = {},
): { playlistId: string; trackId: string; position: number } {
  const db = opts.db ?? getDb();
  const promote = opts.promoteTrack ?? promoteTrackToLibrary;
  const playlist = findOwnedPlaylistById(playlistId, userId, db);
  if (!playlist) {
    throw new NotFoundError("Not Found");
  }
  if (!body?.trackId) {
    throw new ValidationError("trackId is required");
  }
  if (!trackExistsById(body.trackId, db)) {
    throw new NotFoundError("Track not found");
  }
  if (isTrackInPlaylist(playlistId, body.trackId, db)) {
    throw new ConflictError("Track already in playlist");
  }

  const position =
    body.position !== undefined
      ? body.position
      : getMaxPlaylistTrackPosition(playlistId, db) + 1;

  insertPlaylistTrack(playlistId, body.trackId, position, nowSeconds(), db);
  promote(body.trackId);
  return { playlistId, trackId: body.trackId, position };
}

export function removeTrackFromPlaylist(
  userId: string,
  playlistId: string,
  trackId: string,
  db: Database.Database = getDb(),
): void {
  const playlist = findOwnedPlaylistById(playlistId, userId, db);
  if (!playlist) {
    throw new NotFoundError("Not Found");
  }
  const removed = deletePlaylistTrack(playlistId, trackId, db);
  if (!removed) {
    throw new NotFoundError("Track not in playlist");
  }
}

export function reorderPlaylist(
  userId: string,
  playlistId: string,
  trackIds: unknown,
  db: Database.Database = getDb(),
): { reordered: true } {
  const playlist = findOwnedPlaylistById(playlistId, userId, db);
  if (!playlist) {
    throw new NotFoundError("Not Found");
  }
  if (!Array.isArray(trackIds)) {
    throw new ValidationError("trackIds array is required");
  }

  const currentIds = listPlaylistTrackIds(playlistId, db);
  const currentSet = new Set(currentIds);
  const newSet = new Set(trackIds);
  if (
    currentSet.size !== newSet.size ||
    ![...currentSet].every((id) => newSet.has(id))
  ) {
    throw new ValidationError("trackIds must contain the exact same tracks");
  }

  reorderPlaylistTracks(playlistId, trackIds as string[], db);
  return { reordered: true };
}
