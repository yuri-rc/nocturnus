import type Database from "better-sqlite3";
import { generateId, nowSeconds } from "../database/client.js";

export interface MaterializationExistingTrackRow {
  id: string;
  title: string;
  isrc: string | null;
  disc_number: number | null;
  track_number: number | null;
  duration: number | null;
  file_path: string | null;
  origin: string | null;
}

export interface MaterializationAlbumRow {
  id: string;
  origin?: string | null;
  external_id?: string | null;
  year?: number | null;
  cover_path?: string | null;
}

export function findArtistOriginById(
  db: Database.Database,
  artistId: string,
): { origin?: string | null } | undefined {
  return db
    .prepare("SELECT origin FROM artists WHERE id = ?")
    .get(artistId) as { origin?: string | null } | undefined;
}

export function findArtistByNameInsensitive(
  db: Database.Database,
  name: string,
): { id: string; origin?: string | null } | undefined {
  return db
    .prepare("SELECT id, origin FROM artists WHERE name = ? COLLATE NOCASE")
    .get(name) as { id: string; origin?: string | null } | undefined;
}

export function promoteArtistToLibrary(
  db: Database.Database,
  artistId: string,
): void {
  db.prepare("UPDATE artists SET origin = 'library' WHERE id = ?").run(
    artistId,
  );
}

export function insertLibraryArtist(
  db: Database.Database,
  name: string,
  createdAt: number = nowSeconds(),
): string {
  const artistId = generateId();
  db.prepare(
    "INSERT INTO artists (id, name, cover_path, origin, created_at) VALUES (?, ?, NULL, 'library', ?)",
  ).run(artistId, name, createdAt);
  return artistId;
}

export function findAlbumById(
  db: Database.Database,
  albumId: string,
): MaterializationAlbumRow | undefined {
  return db
    .prepare(
      "SELECT id, origin, external_id, year, cover_path FROM albums WHERE id = ? LIMIT 1",
    )
    .get(albumId) as MaterializationAlbumRow | undefined;
}

export function findAlbumByExternalId(
  db: Database.Database,
  externalAlbumId: string,
): MaterializationAlbumRow | undefined {
  return db
    .prepare(
      "SELECT id, origin, external_id, year, cover_path FROM albums WHERE external_id = ? LIMIT 1",
    )
    .get(externalAlbumId) as MaterializationAlbumRow | undefined;
}

export function findAlbumByArtistAndTitle(
  db: Database.Database,
  artistId: string,
  title: string,
): MaterializationAlbumRow | undefined {
  return db
    .prepare(
      "SELECT id, origin, external_id, year, cover_path FROM albums WHERE artist_id = ? AND title = ? COLLATE NOCASE LIMIT 1",
    )
    .get(artistId, title) as MaterializationAlbumRow | undefined;
}

export function insertLibraryAlbum(
  db: Database.Database,
  params: {
    artistId: string;
    title: string;
    folderPath: string;
    year: number | null;
    externalId: string | null;
    createdAt?: number;
  },
): string {
  const albumId = generateId();
  db.prepare(
    `INSERT INTO albums (id, artist_id, title, folder_path, year, origin, external_id, created_at)
     VALUES (?, ?, ?, ?, ?, 'library', ?, ?)`,
  ).run(
    albumId,
    params.artistId,
    params.title,
    params.folderPath,
    params.year,
    params.externalId,
    params.createdAt ?? nowSeconds(),
  );
  return albumId;
}

export function updateAlbumMetadataAndPromote(
  db: Database.Database,
  params: {
    albumId: string;
    externalId: string | null;
    year: number | null;
  },
): void {
  db.prepare(
    `UPDATE albums
     SET external_id = COALESCE(external_id, ?),
         year = COALESCE(year, ?),
         origin = CASE WHEN origin = 'radio' THEN 'library' ELSE origin END
     WHERE id = ?`,
  ).run(params.externalId, params.year, params.albumId);
}

export function listAlbumTracksForMaterialization(
  db: Database.Database,
  albumId: string,
): MaterializationExistingTrackRow[] {
  return db
    .prepare(
      `SELECT id, title, isrc, disc_number, track_number, duration, file_path, origin
       FROM tracks
       WHERE album_id = ?`,
    )
    .all(albumId) as MaterializationExistingTrackRow[];
}

export function updateTrackMetadataAndPromote(
  db: Database.Database,
  params: {
    trackId: string;
    isrc: string | null;
    duration: number | null;
    trackNumber: number;
    discNumber: number;
  },
): void {
  db.prepare(
    `UPDATE tracks
     SET isrc = COALESCE(isrc, ?),
         duration = COALESCE(duration, ?),
         track_number = COALESCE(track_number, ?),
         disc_number = COALESCE(disc_number, ?),
         origin = CASE WHEN origin = 'radio' THEN 'library' ELSE origin END
     WHERE id = ?`,
  ).run(
    params.isrc,
    params.duration,
    params.trackNumber,
    params.discNumber,
    params.trackId,
  );
}

export function insertPendingTrack(
  db: Database.Database,
  params: {
    albumId: string;
    title: string;
    discNumber: number;
    trackNumber: number;
    duration: number | null;
    isrc: string | null;
    coverPath: string | null;
    artistName: string;
    createdAt?: number;
  },
): string {
  const localTrackId = generateId();
  db.prepare(
    `INSERT INTO tracks (
       id, album_id, title, file_path, disc_number, track_number, duration,
       isrc, cover_path, artist_name, origin, created_at
     ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 'library', ?)`,
  ).run(
    localTrackId,
    params.albumId,
    params.title,
    params.discNumber,
    params.trackNumber,
    params.duration,
    params.isrc,
    params.coverPath,
    params.artistName,
    params.createdAt ?? nowSeconds(),
  );
  return localTrackId;
}

export function listCatalogAlbumsByTitleNorm(
  db: Database.Database,
  titleNorm: string,
): Array<{ external_id: string; artist_name: string }> {
  return db
    .prepare(
      "SELECT external_id, artist_name FROM catalog_albums WHERE title_norm = ?",
    )
    .all(titleNorm) as Array<{ external_id: string; artist_name: string }>;
}

export function applyAlbumCoverPathIfMissing(
  db: Database.Database,
  albumId: string,
  publicPath: string,
): void {
  db.prepare(
    "UPDATE albums SET cover_path = ? WHERE id = ? AND cover_path IS NULL",
  ).run(publicPath, albumId);
  db.prepare(
    "UPDATE tracks SET cover_path = COALESCE(cover_path, ?) WHERE album_id = ?",
  ).run(publicPath, albumId);
}
