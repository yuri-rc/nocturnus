import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import {
  getExternalAlbumCatalog,
  getExternalArtistCatalog,
  type ExternalAlbumCatalog,
  type ExternalArtistAlbumItem,
  type ExternalArtistCatalogPage,
} from "../../infrastructure/providers/index.js";

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

export function normalizeCatalogText(value?: string | null): string {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function getProviderFromExternalId(externalId: string): string {
  if (externalId.startsWith("td:")) return "tidal";
  if (externalId.startsWith("dz:")) return "deezer";
  return "external";
}

const inFlightArtistRevalidations = new Set<string>();

export function upsertCatalogAlbumsFromProvider(
  db: Database.Database,
  artistExternalId: string,
  artistName: string,
  albums: Array<{
    externalId: string;
    title: string;
    artist?: string;
    albumType?: string;
    year?: number;
    releaseDate?: string;
    image?: string;
    totalTracks?: number;
  }>,
  fetchedAt: number = nowSec(),
): void {
  if (!albums.length) return;

  const stmt = db.prepare(`
    INSERT INTO catalog_albums (
      external_id, artist_external_id, artist_name, title, title_norm,
      album_type, year, release_date, cover_url, total_tracks, fetched_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(external_id) DO UPDATE SET
      artist_external_id = excluded.artist_external_id,
      artist_name = excluded.artist_name,
      title = excluded.title,
      title_norm = excluded.title_norm,
      album_type = excluded.album_type,
      year = COALESCE(excluded.year, catalog_albums.year),
      release_date = COALESCE(excluded.release_date, catalog_albums.release_date),
      cover_url = COALESCE(excluded.cover_url, catalog_albums.cover_url),
      total_tracks = COALESCE(excluded.total_tracks, catalog_albums.total_tracks),
      fetched_at = excluded.fetched_at
  `);

  const runTx = db.transaction(() => {
    for (const al of albums) {
      if (!al.externalId || !al.title) continue;
      stmt.run(
        al.externalId,
        artistExternalId,
        al.artist || artistName,
        al.title,
        normalizeCatalogText(al.title),
        al.albumType || "album",
        al.year ?? null,
        al.releaseDate ?? null,
        al.image ?? null,
        al.totalTracks ?? null,
        fetchedAt,
      );
    }
  });

  runTx();
}

function persistArtistCatalogPage(
  db: Database.Database,
  requestedExternalId: string,
  page: ExternalArtistCatalogPage,
  isFirstPage: boolean,
): void {
  const now = nowSec();
  const artistExternalId = page.artist.externalId || requestedExternalId;
  const provider = getProviderFromExternalId(artistExternalId);

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO catalog_artists (
        external_id, provider, name, name_norm, image_url,
        next_cursor, has_more, fetched_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(external_id) DO UPDATE SET
        provider = excluded.provider,
        name = excluded.name,
        name_norm = excluded.name_norm,
        image_url = COALESCE(excluded.image_url, catalog_artists.image_url),
        next_cursor = CASE
          WHEN ? = 1 THEN excluded.next_cursor
          ELSE COALESCE(excluded.next_cursor, catalog_artists.next_cursor)
        END,
        has_more = excluded.has_more,
        fetched_at = CASE
          WHEN ? = 1 THEN excluded.fetched_at
          ELSE catalog_artists.fetched_at
        END,
        updated_at = excluded.updated_at
    `).run(
      artistExternalId,
      provider,
      page.artist.name,
      normalizeCatalogText(page.artist.name),
      page.artist.image ?? null,
      page.nextCursor ?? null,
      page.hasMore ? 1 : 0,
      now,
      now,
      isFirstPage ? 1 : 0,
      isFirstPage ? 1 : 0,
    );

    upsertCatalogAlbumsFromProvider(
      db,
      artistExternalId,
      page.artist.name,
      page.albums,
      now,
    );
  });

  tx();
}

function readArtistCatalogFromSqlite(
  db: Database.Database,
  externalId: string,
): { page: ExternalArtistCatalogPage; fetchedAt: number } | null {
  const artistRow = db
    .prepare("SELECT * FROM catalog_artists WHERE external_id = ?")
    .get(externalId) as
    | {
        external_id: string;
        name: string;
        image_url: string | null;
        next_cursor: string | null;
        has_more: number;
        fetched_at: number;
      }
    | undefined;

  if (!artistRow) return null;

  const albumRows = db
    .prepare(
      `SELECT * FROM catalog_albums
       WHERE artist_external_id = ?
       ORDER BY COALESCE(year, 0) DESC, COALESCE(release_date, '') DESC, title COLLATE NOCASE ASC`,
    )
    .all(externalId) as Array<{
    external_id: string;
    artist_external_id: string;
    artist_name: string;
    title: string;
    album_type: "album" | "ep" | "single";
    year: number | null;
    release_date: string | null;
    cover_url: string | null;
    total_tracks: number | null;
  }>;

  const albums: ExternalArtistAlbumItem[] = albumRows.map((row) => ({
    externalId: row.external_id,
    title: row.title,
    artist: row.artist_name,
    artistExternalId: row.artist_external_id,
    albumType: row.album_type || "album",
    year: row.year ?? undefined,
    releaseDate: row.release_date ?? undefined,
    image: row.cover_url ?? undefined,
    totalTracks: row.total_tracks ?? undefined,
  }));

  return {
    fetchedAt: artistRow.fetched_at,
    page: {
      artist: {
        externalId: artistRow.external_id,
        name: artistRow.name,
        image: artistRow.image_url ?? undefined,
      },
      albums,
      nextCursor: artistRow.next_cursor ?? null,
      hasMore: Boolean(artistRow.has_more),
    },
  };
}

export type ArtistCatalogFetcher = (
  externalId: string,
  options?: { cursor?: string; bypassMemoryCache?: boolean },
) => Promise<ExternalArtistCatalogPage>;

export type AlbumCatalogFetcher = (
  externalId: string,
  options?: { bypassMemoryCache?: boolean },
) => Promise<ExternalAlbumCatalog>;

function revalidateArtistCatalogInBackground(
  db: Database.Database,
  externalId: string,
  fetchProvider: ArtistCatalogFetcher,
): void {
  if (inFlightArtistRevalidations.has(externalId)) return;
  inFlightArtistRevalidations.add(externalId);

  void (async () => {
    try {
      const fresh = await fetchProvider(externalId, { bypassMemoryCache: true });
      persistArtistCatalogPage(db, externalId, fresh, true);
    } catch (err: any) {
      console.warn(
        `[persistentCatalog] Falha na revalidação em background para ${externalId}:`,
        err?.message || err,
      );
    } finally {
      inFlightArtistRevalidations.delete(externalId);
    }
  })();
}

export async function getPersistentArtistCatalog(
  db: Database.Database,
  externalId: string,
  options?: {
    cursor?: string;
    forceRefresh?: boolean;
    ttlDays?: number;
    fetchProvider?: ArtistCatalogFetcher;
  },
): Promise<ExternalArtistCatalogPage> {
  const cursor = options?.cursor?.trim() || undefined;
  const forceRefresh = Boolean(options?.forceRefresh);
  const fetchProvider = options?.fetchProvider ?? getExternalArtistCatalog;
  const ttlSeconds =
    Math.max(1, options?.ttlDays ?? config.catalogArtistTtlDays) * 86400;

  if (!forceRefresh && !cursor) {
    const cached = readArtistCatalogFromSqlite(db, externalId);
    if (cached) {
      const age = nowSec() - cached.fetchedAt;
      if (age >= ttlSeconds) {
        revalidateArtistCatalogInBackground(db, externalId, fetchProvider);
      }
      return cached.page;
    }
  }

  const fresh = await fetchProvider(externalId, {
    cursor,
    bypassMemoryCache: forceRefresh,
  });
  persistArtistCatalogPage(db, externalId, fresh, !cursor);
  return fresh;
}

function persistAlbumCatalog(
  db: Database.Database,
  requestedExternalId: string,
  catalog: ExternalAlbumCatalog,
): void {
  const now = nowSec();
  const albumExternalId = catalog.album.externalId || requestedExternalId;

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO catalog_albums (
        external_id, artist_external_id, artist_name, title, title_norm,
        album_type, year, release_date, cover_url, total_tracks, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(external_id) DO UPDATE SET
        artist_external_id = COALESCE(NULLIF(excluded.artist_external_id, ''), catalog_albums.artist_external_id),
        artist_name = excluded.artist_name,
        title = excluded.title,
        title_norm = excluded.title_norm,
        album_type = excluded.album_type,
        year = COALESCE(excluded.year, catalog_albums.year),
        release_date = COALESCE(excluded.release_date, catalog_albums.release_date),
        cover_url = COALESCE(excluded.cover_url, catalog_albums.cover_url),
        total_tracks = COALESCE(excluded.total_tracks, catalog_albums.total_tracks),
        fetched_at = excluded.fetched_at
    `).run(
      albumExternalId,
      catalog.album.artistExternalId || "",
      catalog.album.artist,
      catalog.album.title,
      normalizeCatalogText(catalog.album.title),
      catalog.album.albumType || "album",
      catalog.album.year ?? null,
      catalog.album.releaseDate ?? null,
      catalog.album.image ?? null,
      catalog.album.totalTracks ?? catalog.tracks.length ?? null,
      now,
    );

    db.prepare("DELETE FROM catalog_tracks WHERE album_external_id = ?").run(
      albumExternalId,
    );

    const insertTrack = db.prepare(`
      INSERT INTO catalog_tracks (
        id, album_external_id, external_track_id, title, artist_name,
        duration, isrc, track_number, disc_number, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    catalog.tracks.forEach((track, idx) => {
      const extTrackId = track.externalId || `${albumExternalId}:${idx + 1}`;
      const rowId = `${albumExternalId}::${extTrackId}::${idx}`;
      insertTrack.run(
        rowId,
        albumExternalId,
        extTrackId,
        track.title,
        track.artist || catalog.album.artist,
        track.duration ?? null,
        track.isrc ?? null,
        track.trackNumber ?? idx + 1,
        track.discNumber ?? 1,
        now,
      );
    });
  });

  tx();
}

function readAlbumCatalogFromSqlite(
  db: Database.Database,
  externalId: string,
): ExternalAlbumCatalog | null {
  const albumRow = db
    .prepare("SELECT * FROM catalog_albums WHERE external_id = ?")
    .get(externalId) as
    | {
        external_id: string;
        artist_external_id: string;
        artist_name: string;
        title: string;
        album_type: "album" | "ep" | "single";
        year: number | null;
        release_date: string | null;
        cover_url: string | null;
        total_tracks: number | null;
      }
    | undefined;

  if (!albumRow) return null;

  const trackRows = db
    .prepare(
      `SELECT * FROM catalog_tracks
       WHERE album_external_id = ?
       ORDER BY disc_number ASC, track_number ASC, title COLLATE NOCASE ASC`,
    )
    .all(externalId) as Array<{
    external_track_id: string | null;
    title: string;
    artist_name: string;
    duration: number | null;
    isrc: string | null;
    track_number: number;
    disc_number: number;
  }>;

  if (trackRows.length === 0) return null;

  let artistImage: string | undefined;
  if (albumRow.artist_external_id) {
    const artistRow = db
      .prepare("SELECT image_url FROM catalog_artists WHERE external_id = ?")
      .get(albumRow.artist_external_id) as
      | { image_url: string | null }
      | undefined;
    artistImage = artistRow?.image_url ?? undefined;
  }

  return {
    album: {
      externalId: albumRow.external_id,
      title: albumRow.title,
      artist: albumRow.artist_name,
      artistExternalId: albumRow.artist_external_id || undefined,
      artistImage,
      albumType: albumRow.album_type || "album",
      year: albumRow.year ?? undefined,
      releaseDate: albumRow.release_date ?? undefined,
      image: albumRow.cover_url ?? undefined,
      totalTracks: albumRow.total_tracks ?? trackRows.length,
    },
    tracks: trackRows.map((t, idx) => ({
      externalId: t.external_track_id || `${externalId}:${idx + 1}`,
      title: t.title,
      artist: t.artist_name,
      duration: t.duration ?? undefined,
      isrc: t.isrc ?? undefined,
      trackNumber: t.track_number,
      discNumber: t.disc_number,
    })),
  };
}

export async function getPersistentAlbumCatalog(
  db: Database.Database,
  externalId: string,
  options?: {
    forceRefresh?: boolean;
    fetchProvider?: AlbumCatalogFetcher;
  },
): Promise<ExternalAlbumCatalog> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const fetchProvider = options?.fetchProvider ?? getExternalAlbumCatalog;

  if (!forceRefresh) {
    const cached = readAlbumCatalogFromSqlite(db, externalId);
    if (cached) return cached;
  }

  const fresh = await fetchProvider(externalId, {
    bypassMemoryCache: forceRefresh,
  });
  persistAlbumCatalog(db, externalId, fresh);
  return fresh;
}
