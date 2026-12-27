import type Database from "better-sqlite3";

export interface ExternalLinkRow {
  provider: string;
  external_artist_id: string;
}

export interface CatalogArtistMatchRow {
  external_id: string;
  provider: string;
}

export interface CatalogAlbumTitleMatchRow {
  external_id: string;
  artist_name: string;
}

export function findArtistByExternalLink(
  db: Database.Database,
  provider: string,
  rawId: string,
  fullRef: string,
): any | undefined {
  return db
    .prepare(
      `SELECT aei.artist_id, ar.*
       FROM artist_external_ids aei
       JOIN artists ar ON ar.id = aei.artist_id
       WHERE aei.provider = ? AND (aei.external_artist_id = ? OR aei.external_artist_id = ?)
       LIMIT 1`,
    )
    .get(provider, rawId, fullRef);
}

export function findCatalogArtistName(
  db: Database.Database,
  externalId: string,
): string | undefined {
  const row = db
    .prepare("SELECT name FROM catalog_artists WHERE external_id = ?")
    .get(externalId) as { name: string } | undefined;
  return row?.name;
}

export function listAllLocalArtists(db: Database.Database): Array<any> {
  return db.prepare("SELECT * FROM artists").all() as Array<any>;
}

export function findArtistById(
  db: Database.Database,
  artistId: string,
): any | undefined {
  return db.prepare("SELECT * FROM artists WHERE id = ?").get(artistId);
}

export function listArtistExternalLinksOrdered(
  db: Database.Database,
  artistId: string,
): ExternalLinkRow[] {
  return db
    .prepare(
      `SELECT provider, external_artist_id
       FROM artist_external_ids
       WHERE artist_id = ?
       ORDER BY CASE provider WHEN 'tidal' THEN 0 WHEN 'deezer' THEN 1 ELSE 2 END ASC`,
    )
    .all(artistId) as ExternalLinkRow[];
}

export function findCatalogArtistByNormName(
  db: Database.Database,
  nameNorm: string,
): CatalogArtistMatchRow | undefined {
  return db
    .prepare(
      `SELECT external_id, provider FROM catalog_artists
       WHERE name_norm = ?
       ORDER BY CASE provider WHEN 'tidal' THEN 0 WHEN 'deezer' THEN 1 ELSE 2 END ASC
       LIMIT 1`,
    )
    .get(nameNorm) as CatalogArtistMatchRow | undefined;
}

export function findAlbumWithArtistByExternalId(
  db: Database.Database,
  externalId: string,
): any | undefined {
  return db
    .prepare(
      `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover
       FROM albums al
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE al.external_id = ?
       LIMIT 1`,
    )
    .get(externalId);
}

export function findCatalogAlbumSummary(
  db: Database.Database,
  externalId: string,
): { title: string; artist_name: string } | undefined {
  return db
    .prepare("SELECT title, artist_name FROM catalog_albums WHERE external_id = ?")
    .get(externalId) as { title: string; artist_name: string } | undefined;
}

export function listLocalAlbumsWithDownloadCounts(
  db: Database.Database,
): Array<any> {
  return db
    .prepare(
      `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
              (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks
       FROM albums al
       LEFT JOIN artists ar ON ar.id = al.artist_id`,
    )
    .all() as Array<any>;
}

export function findAlbumWithArtistById(
  db: Database.Database,
  albumId: string,
): any | undefined {
  return db
    .prepare(
      `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover
       FROM albums al
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE al.id = ?`,
    )
    .get(albumId);
}

export function listCatalogAlbumsByTitleNorm(
  db: Database.Database,
  titleNorm: string,
): CatalogAlbumTitleMatchRow[] {
  return db
    .prepare(
      `SELECT external_id, artist_name FROM catalog_albums
       WHERE title_norm = ?`,
    )
    .all(titleNorm) as CatalogAlbumTitleMatchRow[];
}

export function upsertArtistExternalLink(
  db: Database.Database,
  params: {
    artistId: string;
    provider: "tidal" | "deezer";
    externalArtistId: string;
    matchedName: string;
    updatedAt: number;
  },
): void {
  db.prepare(
    `INSERT INTO artist_external_ids (artist_id, provider, external_artist_id, matched_name, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(artist_id, provider) DO UPDATE SET
       external_artist_id = excluded.external_artist_id,
       matched_name = excluded.matched_name,
       updated_at = excluded.updated_at`,
  ).run(
    params.artistId,
    params.provider,
    params.externalArtistId,
    params.matchedName,
    params.updatedAt,
  );
}

export function createLibraryArtistWithOptionalExternalLink(
  db: Database.Database,
  params: {
    artistId: string;
    name: string;
    createdAt: number;
    externalLink?: {
      provider: "tidal" | "deezer";
      externalArtistId: string;
      matchedName: string;
    };
  },
): void {
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO artists (id, name, cover_path, origin, created_at)
       VALUES (?, ?, NULL, 'library', ?)`,
    ).run(params.artistId, params.name, params.createdAt);

    if (params.externalLink) {
      upsertArtistExternalLink(db, {
        artistId: params.artistId,
        provider: params.externalLink.provider,
        externalArtistId: params.externalLink.externalArtistId,
        matchedName: params.externalLink.matchedName,
        updatedAt: params.createdAt,
      });
    }
  });
  tx();
}
