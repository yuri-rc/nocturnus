import type Database from "better-sqlite3";
import {
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import type { DomainEventBus } from "../events/eventBus.js";

export function findLinkedExistingAudio(
  db: Database.Database,
  query: any,
): { file_path: string; duration?: number | null } | undefined {
  return db
    .prepare(
      `SELECT t.file_path, t.duration
       FROM tracks t
       JOIN albums al ON al.id = t.album_id
       JOIN artists ar ON ar.id = al.artist_id
       WHERE t.file_path IS NOT NULL
         AND (
           (? IS NOT NULL AND LOWER(TRIM(t.isrc)) = LOWER(TRIM(?)))
           OR (
             LOWER(TRIM(COALESCE(t.artist_name, ar.name))) IN (LOWER(TRIM(?)), LOWER(TRIM(?)))
             AND LOWER(TRIM(t.title)) = LOWER(TRIM(?))
           )
         )
       ORDER BY CASE WHEN t.origin = 'library' THEN 0 ELSE 1 END
       LIMIT 1`,
    )
    .get(
      query.isrc || null,
      query.isrc || null,
      query.artist || "",
      query.trackArtist || query.artist || "",
      query.title || "",
    ) as { file_path: string; duration?: number | null } | undefined;
}

export function resolveOrCreateArtist(
  db: Database.Database,
  primaryArtist: string,
  entityOrigin: "library" | "radio",
  isRadioJob: boolean,
  eventBus: DomainEventBus,
): { id: string; origin: string; name?: string } {
  let artist = db
    .prepare("SELECT id, origin FROM artists WHERE name = ? COLLATE NOCASE")
    .get(primaryArtist) as { id: string; origin: string } | undefined;

  if (!artist) {
    const artistId = generateId();
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES (?, ?, ?, ?)",
    ).run(artistId, primaryArtist, entityOrigin, nowSeconds());
    artist = { id: artistId, origin: entityOrigin };
    if (!isRadioJob) {
      eventBus.emit("artist:library-ready", {
        artistId,
        artistName: primaryArtist,
      });
    }
  } else if (!isRadioJob && artist.origin === "radio") {
    db.prepare("UPDATE artists SET origin = 'library' WHERE id = ?").run(
      artist.id,
    );
    artist.origin = "library";
    eventBus.emit("artist:library-ready", {
      artistId: artist.id,
      artistName: primaryArtist,
    });
  }
  return artist;
}

export function findExistingAlbum(
  db: Database.Database,
  payload: any,
  query: any,
  albumTitle: string,
  artistId: string,
): { id: string; artist_id?: string; origin: string } | undefined {
  let album: { id: string; artist_id?: string; origin: string } | undefined;
  if (typeof payload.targetAlbumId === "string" && payload.targetAlbumId.trim()) {
    album = db
      .prepare("SELECT id, artist_id, origin FROM albums WHERE id = ? LIMIT 1")
      .get(payload.targetAlbumId.trim()) as any;
  }
  if (!album && typeof payload.targetTrackId === "string" && payload.targetTrackId.trim()) {
    const hintedTrack = db
      .prepare("SELECT album_id FROM tracks WHERE id = ? LIMIT 1")
      .get(payload.targetTrackId.trim()) as { album_id?: string } | undefined;
    if (hintedTrack?.album_id) {
      album = db
        .prepare("SELECT id, artist_id, origin FROM albums WHERE id = ? LIMIT 1")
        .get(hintedTrack.album_id) as any;
    }
  }
  const externalAlbumIdHint =
    typeof query.externalAlbumId === "string" && query.externalAlbumId.trim()
      ? query.externalAlbumId.trim()
      : null;
  if (!album && externalAlbumIdHint) {
    album = db
      .prepare("SELECT id, artist_id, origin FROM albums WHERE external_id = ? LIMIT 1")
      .get(externalAlbumIdHint) as any;
  }
  if (!album) {
    album = db
      .prepare(
        "SELECT id, artist_id, origin FROM albums WHERE title = ? COLLATE NOCASE AND artist_id = ?",
      )
      .get(albumTitle, artistId) as any;
  }
  return album;
}

export function findExistingTrack(
  db: Database.Database,
  payload: any,
  query: any,
  albumId: string,
  resolvedDiscNumber: number,
): { id: string; origin: string; disc_number?: number | null } | undefined {
  let existing: { id: string; origin: string; disc_number?: number | null } | undefined;
  if (typeof payload.targetTrackId === "string" && payload.targetTrackId.trim()) {
    existing = db
      .prepare("SELECT id, origin, disc_number FROM tracks WHERE id = ?")
      .get(payload.targetTrackId.trim()) as any;
  }
  if (!existing && query.isrc) {
    existing = db
      .prepare("SELECT id, origin, disc_number FROM tracks WHERE album_id = ? AND isrc = ? LIMIT 1")
      .get(albumId, query.isrc) as any;
  }
  if (!existing && typeof query.trackNumber === "number" && query.trackNumber > 0) {
    existing = db
      .prepare(
        "SELECT id, origin, disc_number FROM tracks WHERE album_id = ? AND COALESCE(disc_number, 1) = ? AND track_number = ? LIMIT 1",
      )
      .get(albumId, resolvedDiscNumber, query.trackNumber) as any;
  }
  if (!existing) {
    existing = db
      .prepare(
        "SELECT id, origin, disc_number FROM tracks WHERE album_id = ? AND LOWER(title) = LOWER(?) AND COALESCE(disc_number, 1) = ? LIMIT 1",
      )
      .get(albumId, query.title || "", resolvedDiscNumber) as any;
  }
  if (!existing) {
    existing = db
      .prepare("SELECT id, origin, disc_number FROM tracks WHERE album_id = ? AND LOWER(title) = LOWER(?) LIMIT 1")
      .get(albumId, query.title || "") as any;
  }
  return existing;
}
