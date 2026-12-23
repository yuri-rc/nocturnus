import crypto from "crypto";
import type Database from "better-sqlite3";
import type { ExternalAlbumType } from "../../infrastructure/providers/index.js";
import { parseDiscNumber } from "./discNumber.js";
import { extractPrimaryArtist } from "./artistName.js";
import { enqueueArtistMetadataWarmup } from "./radioService.js";
import { canonicalAlbumKey, deduplicateCanonicalAlbums } from "./albumDedup.js";

export function isExternalRef(ref: string): boolean {
  return ref.startsWith("td:") || ref.startsWith("dz:");
}

export function getProviderNameFromRef(externalId: string): "tidal" | "deezer" | "external" {
  if (externalId.startsWith("td:")) return "tidal";
  if (externalId.startsWith("dz:")) return "deezer";
  return "external";
}

export function stripProviderPrefix(externalId: string): string {
  if (externalId.startsWith("td:") || externalId.startsWith("dz:")) {
    return externalId.slice(3);
  }
  return externalId;
}

export function formatExternalId(provider: string, rawId: string): string {
  if (rawId.startsWith("td:") || rawId.startsWith("dz:")) return rawId;
  if (provider === "tidal") return `td:${rawId}`;
  if (provider === "deezer") return `dz:${rawId}`;
  return rawId;
}

export function normLoose(value?: string | null): string {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export interface ResolvedArtistRef {
  localArtistId: string | null;
  externalId: string | null;
  provider: "tidal" | "deezer" | "external" | null;
  artistRow: any | null;
}

export function resolveArtistRef(
  db: Database.Database,
  ref: string,
  hintName?: string,
): ResolvedArtistRef {
  const cleanRef = String(ref || "").trim();
  if (!cleanRef) {
    return { localArtistId: null, externalId: null, provider: null, artistRow: null };
  }

  if (isExternalRef(cleanRef)) {
    const provider = getProviderNameFromRef(cleanRef);
    const rawId = stripProviderPrefix(cleanRef);

    const link = db
      .prepare(
        `SELECT aei.artist_id, ar.*
         FROM artist_external_ids aei
         JOIN artists ar ON ar.id = aei.artist_id
         WHERE aei.provider = ? AND (aei.external_artist_id = ? OR aei.external_artist_id = ?)
         LIMIT 1`,
      )
      .get(provider, rawId, cleanRef) as any;

    if (link) {
      return {
        localArtistId: link.artist_id,
        externalId: cleanRef,
        provider,
        artistRow: link,
      };
    }

    const catRow = db
      .prepare("SELECT name FROM catalog_artists WHERE external_id = ?")
      .get(cleanRef) as { name: string } | undefined;
    const candidateName = hintName || catRow?.name;

    if (candidateName) {
      const targetNorm = normLoose(candidateName);
      const allArtists = db
        .prepare("SELECT * FROM artists")
        .all() as Array<any>;
      const matched = allArtists.find(
        (ar) => normLoose(ar.name) === targetNorm,
      );
      if (matched) {
        return {
          localArtistId: matched.id,
          externalId: cleanRef,
          provider,
          artistRow: matched,
        };
      }
    }

    return {
      localArtistId: null,
      externalId: cleanRef,
      provider,
      artistRow: null,
    };
  }

  const artistRow = db
    .prepare("SELECT * FROM artists WHERE id = ?")
    .get(cleanRef) as any;
  if (!artistRow) {
    return { localArtistId: null, externalId: null, provider: null, artistRow: null };
  }

  const extLinks = db
    .prepare(
      `SELECT provider, external_artist_id
       FROM artist_external_ids
       WHERE artist_id = ?
       ORDER BY CASE provider WHEN 'tidal' THEN 0 WHEN 'deezer' THEN 1 ELSE 2 END ASC`,
    )
    .all(cleanRef) as Array<{ provider: string; external_artist_id: string }>;

  const bestLink = extLinks[0];
  if (bestLink) {
    return {
      localArtistId: artistRow.id,
      externalId: formatExternalId(bestLink.provider, bestLink.external_artist_id),
      provider: getProviderNameFromRef(
        formatExternalId(bestLink.provider, bestLink.external_artist_id),
      ),
      artistRow,
    };
  }

  const targetNorm = normLoose(artistRow.name);
  const catMatch = db
    .prepare(
      `SELECT external_id, provider FROM catalog_artists
       WHERE name_norm = ?
       ORDER BY CASE provider WHEN 'tidal' THEN 0 WHEN 'deezer' THEN 1 ELSE 2 END ASC
       LIMIT 1`,
    )
    .get(targetNorm) as { external_id: string; provider: string } | undefined;

  return {
    localArtistId: artistRow.id,
    externalId: catMatch?.external_id ?? null,
    provider: catMatch
      ? getProviderNameFromRef(catMatch.external_id)
      : null,
    artistRow,
  };
}

export interface ResolvedAlbumRef {
  localAlbumId: string | null;
  externalId: string | null;
  albumRow: any | null;
}

export function resolveAlbumRef(
  db: Database.Database,
  ref: string,
): ResolvedAlbumRef {
  const cleanRef = String(ref || "").trim();
  if (!cleanRef) {
    return { localAlbumId: null, externalId: null, albumRow: null };
  }

  if (isExternalRef(cleanRef)) {
    const byExtId = db
      .prepare(
        `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover
         FROM albums al
         LEFT JOIN artists ar ON ar.id = al.artist_id
         WHERE al.external_id = ?
         LIMIT 1`,
      )
      .get(cleanRef) as any;

    if (byExtId) {
      return {
        localAlbumId: byExtId.id,
        externalId: cleanRef,
        albumRow: byExtId,
      };
    }

    const catAlbum = db
      .prepare("SELECT title, artist_name FROM catalog_albums WHERE external_id = ?")
      .get(cleanRef) as { title: string; artist_name: string } | undefined;

    if (catAlbum) {
      const targetKey = `${normLoose(catAlbum.artist_name)}::${normLoose(catAlbum.title)}`;
      const localCandidates = db
        .prepare(
          `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover,
                  (SELECT COUNT(*) FROM tracks t WHERE t.album_id = al.id AND t.file_path IS NOT NULL) AS downloaded_tracks
           FROM albums al
           LEFT JOIN artists ar ON ar.id = al.artist_id`,
        )
        .all() as Array<any>;

      const matched =
        localCandidates.find(
          (row) =>
            Number(row.downloaded_tracks || 0) > 0 &&
            `${normLoose(row.artist_name)}::${normLoose(row.title)}` === targetKey,
        ) ||
        localCandidates.find(
          (row) =>
            `${normLoose(row.artist_name)}::${normLoose(row.title)}` === targetKey,
        );

      if (matched) {
        return {
          localAlbumId: matched.id,
          externalId: cleanRef,
          albumRow: matched,
        };
      }
    }

    return { localAlbumId: null, externalId: cleanRef, albumRow: null };
  }

  const albumRow = db
    .prepare(
      `SELECT al.*, ar.name AS artist_name, ar.cover_path AS artist_cover
       FROM albums al
       LEFT JOIN artists ar ON ar.id = al.artist_id
       WHERE al.id = ?`,
    )
    .get(cleanRef) as any;

  if (!albumRow) {
    return { localAlbumId: null, externalId: null, albumRow: null };
  }

  if (albumRow.external_id) {
    return {
      localAlbumId: albumRow.id,
      externalId: albumRow.external_id,
      albumRow,
    };
  }

  const titleNorm = normLoose(albumRow.title);
  const artistNorm = normLoose(albumRow.artist_name);
  const catMatch = db
    .prepare(
      `SELECT external_id, artist_name FROM catalog_albums
       WHERE title_norm = ?`,
    )
    .all(titleNorm) as Array<{ external_id: string; artist_name: string }>;

  const foundCat = catMatch.find(
    (c) => normLoose(c.artist_name) === artistNorm,
  );

  return {
    localAlbumId: albumRow.id,
    externalId: foundCat?.external_id ?? null,
    albumRow,
  };
}

export function materializeArtistForAction(
  db: Database.Database,
  params: {
    externalId: string;
    name: string;
    imageUrl?: string | null;
  },
): string {
  const primaryName = extractPrimaryArtist(params.name) || params.name;
  const existing = resolveArtistRef(db, params.externalId, primaryName);
  const provider = getProviderNameFromRef(params.externalId);
  const rawExtId = stripProviderPrefix(params.externalId);
  const now = Math.floor(Date.now() / 1000);

  if (existing.localArtistId) {
    if (provider === "tidal" || provider === "deezer") {
      db.prepare(
        `INSERT INTO artist_external_ids (artist_id, provider, external_artist_id, matched_name, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(artist_id, provider) DO UPDATE SET
           external_artist_id = excluded.external_artist_id,
           matched_name = excluded.matched_name,
           updated_at = excluded.updated_at`,
      ).run(existing.localArtistId, provider, rawExtId, primaryName, now);
    }
    return existing.localArtistId;
  }

  const artistId = crypto.randomUUID();
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO artists (id, name, cover_path, origin, created_at)
       VALUES (?, ?, NULL, 'library', ?)`,
    ).run(artistId, primaryName, now);

    if (provider === "tidal" || provider === "deezer") {
      db.prepare(
        `INSERT INTO artist_external_ids (artist_id, provider, external_artist_id, matched_name, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(artist_id, provider) DO UPDATE SET
           external_artist_id = excluded.external_artist_id,
           matched_name = excluded.matched_name,
           updated_at = excluded.updated_at`,
      ).run(artistId, provider, rawExtId, primaryName, now);
    }
  });
  tx();

  enqueueArtistMetadataWarmup(primaryName, artistId);

  return artistId;
}

export type AlbumAvailability = "full" | "partial" | "remote";

export interface LocalAlbumSummary {
  id: string;
  external_id?: string | null;
  artist_id: string;
  artist_name: string;
  artist_cover?: string | null;
  title: string;
  year?: number | null;
  cover_path?: string | null;
  is_saved?: boolean;
  saved_at?: number | null;
  total_tracks: number;
  downloaded_tracks: number;
  unplayable_tracks?: number;
  disc_count: number;
}

export interface CatalogAlbumSummary {
  externalId: string;
  title: string;
  artist: string;
  artistExternalId?: string;
  albumType?: ExternalAlbumType;
  year?: number;
  releaseDate?: string;
  image?: string;
  totalTracks?: number;
}

export interface UnifiedArtistAlbumItem {
  id: string;
  localAlbumId: string | null;
  externalId: string | null;
  title: string;
  artist_name: string;
  artist_cover: string | null;
  cover_path: string | null;
  image: string | null;
  year: number | null;
  releaseDate: string | null;
  albumType: ExternalAlbumType;
  availability: AlbumAvailability;
  downloadStatus?: "downloaded" | "downloading" | "queued";
  is_saved: boolean;
  saved_at: number | null;
  total_tracks: number;
  downloaded_tracks: number;
  disc_count: number;
}

export function computeAlbumAvailability(params: {
  downloadedTracks: number;
  unplayableTracks: number;
  expectedTracks: number;
}): AlbumAvailability {
  const { downloadedTracks, unplayableTracks, expectedTracks } = params;
  if (downloadedTracks <= 0) return "remote";
  if (
    unplayableTracks === 0 &&
    (expectedTracks <= 0 || downloadedTracks >= expectedTracks)
  ) {
    return "full";
  }
  return "partial";
}

export function mergeArtistDiscography(params: {
  localAlbums: LocalAlbumSummary[];
  catalogAlbums: CatalogAlbumSummary[];
  activeAlbumJobs?: Map<string, "downloading" | "queued">;
}): UnifiedArtistAlbumItem[] {
  const { localAlbums, catalogAlbums, activeAlbumJobs } = params;
  const result: UnifiedArtistAlbumItem[] = [];
  const matchedLocalIds = new Set<string>();

  const localByExtId = new Map<string, LocalAlbumSummary>();
  const localByLooseTitle = new Map<string, LocalAlbumSummary>();
  const localByCanonicalTitle = new Map<string, LocalAlbumSummary>();

  for (const l of localAlbums) {
    if (l.external_id) {
      localByExtId.set(l.external_id, l);
    }
    const key = normLoose(l.title);
    if (key && !localByLooseTitle.has(key)) {
      localByLooseTitle.set(key, l);
    }
    const canonKey = canonicalAlbumKey("", l.title, undefined, l.total_tracks);
    if (canonKey && !localByCanonicalTitle.has(canonKey)) {
      localByCanonicalTitle.set(canonKey, l);
    }
  }

  const dedupedCatalog = deduplicateCanonicalAlbums(catalogAlbums);
  const seenCatalogExtIds = new Set<string>();
  const seenCatalogCanonKeys = new Set<string>();

  for (const cat of dedupedCatalog) {
    if (!cat.externalId || seenCatalogExtIds.has(cat.externalId)) continue;
    const titleKey = normLoose(cat.title);
    const canonKey = canonicalAlbumKey("", cat.title, cat.albumType, cat.totalTracks);
    if (canonKey && seenCatalogCanonKeys.has(canonKey)) continue;
    seenCatalogExtIds.add(cat.externalId);
    if (canonKey) seenCatalogCanonKeys.add(canonKey);

    const localMatch =
      localByExtId.get(cat.externalId) ??
      (titleKey ? localByLooseTitle.get(titleKey) : undefined) ??
      (canonKey ? localByCanonicalTitle.get(canonKey) : undefined);

    if (localMatch) {
      matchedLocalIds.add(localMatch.id);
      const expectedTracks = Math.max(
        Number(cat.totalTracks || 0),
        Number(localMatch.total_tracks || 0),
      );
      const downloadedTracks = Number(localMatch.downloaded_tracks || 0);
      const unplayableTracks =
        localMatch.unplayable_tracks ??
        Math.max(0, Number(localMatch.total_tracks || 0) - downloadedTracks);
      const availability = computeAlbumAvailability({
        downloadedTracks,
        unplayableTracks,
        expectedTracks,
      });

      const activeKey = `${normLoose(localMatch.artist_name)}::${normLoose(localMatch.title)}`;
      const activeJob = activeAlbumJobs?.get(activeKey);
      const downloadStatus =
        activeJob ?? (availability === "full" ? "downloaded" : undefined);

      result.push({
        id: localMatch.id,
        localAlbumId: localMatch.id,
        externalId: cat.externalId,
        title: localMatch.title,
        artist_name: localMatch.artist_name,
        artist_cover: localMatch.artist_cover ?? null,
        cover_path: localMatch.cover_path ?? null,
        image: cat.image ?? null,
        year: localMatch.year ?? cat.year ?? null,
        releaseDate: cat.releaseDate ?? (localMatch.year ? String(localMatch.year) : null),
        albumType: cat.albumType || "album",
        availability,
        ...(downloadStatus ? { downloadStatus } : {}),
        is_saved: Boolean(localMatch.is_saved),
        saved_at: localMatch.saved_at ?? null,
        total_tracks: expectedTracks || downloadedTracks,
        downloaded_tracks: downloadedTracks,
        disc_count: localMatch.disc_count || 1,
      });
    } else {
      const activeKey = `${normLoose(cat.artist)}::${normLoose(cat.title)}`;
      const activeJob = activeAlbumJobs?.get(activeKey);
      result.push({
        id: cat.externalId,
        localAlbumId: null,
        externalId: cat.externalId,
        title: cat.title,
        artist_name: cat.artist,
        artist_cover: null,
        cover_path: null,
        image: cat.image ?? null,
        year: cat.year ?? null,
        releaseDate: cat.releaseDate ?? (cat.year ? String(cat.year) : null),
        albumType: cat.albumType || "album",
        availability: "remote",
        ...(activeJob ? { downloadStatus: activeJob } : {}),
        is_saved: false,
        saved_at: null,
        total_tracks: cat.totalTracks ?? 0,
        downloaded_tracks: 0,
        disc_count: 1,
      });
    }
  }

  for (const l of localAlbums) {
    if (matchedLocalIds.has(l.id)) continue;
    const downloadedTracks = Number(l.downloaded_tracks || 0);
    const totalTracks = Number(l.total_tracks || 0);
    const unplayableTracks =
      l.unplayable_tracks ?? Math.max(0, totalTracks - downloadedTracks);
    const availability = computeAlbumAvailability({
      downloadedTracks,
      unplayableTracks,
      expectedTracks: totalTracks,
    });
    const activeKey = `${normLoose(l.artist_name)}::${normLoose(l.title)}`;
    const activeJob = activeAlbumJobs?.get(activeKey);
    const downloadStatus =
      activeJob ?? (availability === "full" ? "downloaded" : undefined);

    result.push({
      id: l.id,
      localAlbumId: l.id,
      externalId: l.external_id ?? null,
      title: l.title,
      artist_name: l.artist_name,
      artist_cover: l.artist_cover ?? null,
      cover_path: l.cover_path ?? null,
      image: null,
      year: l.year ?? null,
      releaseDate: l.year ? String(l.year) : null,
      albumType: "album",
      availability,
      ...(downloadStatus ? { downloadStatus } : {}),
      is_saved: Boolean(l.is_saved),
      saved_at: l.saved_at ?? null,
      total_tracks: totalTracks,
      downloaded_tracks: downloadedTracks,
      disc_count: l.disc_count || 1,
    });
  }

  result.sort((a, b) => {
    const yearDiff = (b.year || 0) - (a.year || 0);
    if (yearDiff !== 0) return yearDiff;
    const dateA = a.releaseDate || "";
    const dateB = b.releaseDate || "";
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
  });

  return result;
}

export interface LocalTrackRow {
  id: string;
  album_id: string;
  title: string;
  artist_id?: string | null;
  artist_name?: string | null;
  artist_cover?: string | null;
  album_title?: string | null;
  album_cover?: string | null;
  cover_path?: string | null;
  duration?: number | null;
  isrc?: string | null;
  track_number?: number | null;
  disc_number?: number | null;
  file_path?: string | null;
  play_count?: number | null;
  is_downloaded?: boolean;
  download_status?: "completed" | "queued" | "downloading" | "failed" | "none";
}

export interface CatalogTrackItem {
  externalId: string;
  title: string;
  artist: string;
  duration?: number;
  isrc?: string;
  trackNumber?: number;
  discNumber?: number;
}

export interface UnifiedAlbumTrackItem {
  id: string;
  external_track_id: string | null;
  album_id: string;
  artist_id: string | null;
  title: string;
  artist_name: string;
  artist_cover: string | null;
  album_title: string;
  album_cover: string | null;
  cover_path: string | null;
  duration: number;
  isrc: string | null;
  track_number: number;
  disc_number: number;
  file_path: string | null;
  is_downloaded: boolean;
  download_status: "completed" | "queued" | "downloading" | "failed" | "none";
}

export function mergeAlbumTracklist(params: {
  albumRef: string;
  albumTitle: string;
  artistId: string | null;
  artistName: string;
  localTracks: LocalTrackRow[];
  catalogTracks: CatalogTrackItem[];
  jobStatusByTrackId?: Map<string, "queued" | "downloading" | "failed">;
  jobStatusByKey?: Map<string, "queued" | "downloading" | "failed">;
}): UnifiedAlbumTrackItem[] {
  const {
    albumRef,
    albumTitle,
    artistId,
    artistName,
    localTracks,
    catalogTracks,
    jobStatusByTrackId,
    jobStatusByKey,
  } = params;

  const matchedLocalIds = new Set<string>();
  const localByIsrc = new Map<string, LocalTrackRow>();
  const localByPos = new Map<string, LocalTrackRow>();
  const localByTitle = new Map<string, LocalTrackRow>();

  for (const t of localTracks) {
    if (t.isrc) {
      localByIsrc.set(t.isrc.trim().toLowerCase(), t);
    }
    const disc = parseDiscNumber(t.disc_number);
    const num = Number(t.track_number || 0);
    if (num > 0) {
      localByPos.set(`${disc}:${num}`, t);
    }
    const titleKey = normLoose(t.title);
    if (titleKey && !localByTitle.has(titleKey)) {
      localByTitle.set(titleKey, t);
    }
  }

  const resolveJobStatus = (
    localId: string | null,
    title: string,
    isDownloaded: boolean,
  ): "completed" | "queued" | "downloading" | "failed" | "none" => {
    if (isDownloaded) return "completed";
    if (localId && jobStatusByTrackId?.has(localId)) {
      return jobStatusByTrackId.get(localId)!;
    }
    const key = `${albumTitle.trim().toLowerCase()}::${title.trim().toLowerCase()}`;
    return jobStatusByKey?.get(key) || "none";
  };

  const merged: UnifiedAlbumTrackItem[] = [];

  catalogTracks.forEach((ct, idx) => {
    const trackNum = ct.trackNumber ?? idx + 1;
    const discNum = parseDiscNumber(ct.discNumber);
    const isrcKey = ct.isrc ? ct.isrc.trim().toLowerCase() : "";
    const posKey = `${discNum}:${trackNum}`;
    const titleKey = normLoose(ct.title);

    const localMatch =
      (isrcKey ? localByIsrc.get(isrcKey) : undefined) ||
      localByPos.get(posKey) ||
      (titleKey ? localByTitle.get(titleKey) : undefined);

    if (localMatch && !matchedLocalIds.has(localMatch.id)) {
      matchedLocalIds.add(localMatch.id);
      const isDownloaded = Boolean(localMatch.file_path);
      merged.push({
        id: localMatch.id,
        external_track_id: ct.externalId || null,
        album_id: localMatch.album_id,
        artist_id: localMatch.artist_id ?? artistId,
        title: localMatch.title,
        artist_name: localMatch.artist_name || ct.artist || artistName,
        artist_cover: localMatch.artist_cover ?? null,
        album_title: localMatch.album_title || albumTitle,
        album_cover: localMatch.album_cover ?? localMatch.cover_path ?? null,
        cover_path: localMatch.cover_path ?? localMatch.album_cover ?? null,
        duration: Number(localMatch.duration || ct.duration || 0),
        isrc: localMatch.isrc || ct.isrc || null,
        track_number: Number(localMatch.track_number || trackNum),
        disc_number: parseDiscNumber(localMatch.disc_number ?? discNum),
        file_path: localMatch.file_path ?? null,
        is_downloaded: isDownloaded,
        download_status: resolveJobStatus(localMatch.id, localMatch.title, isDownloaded),
      });
    } else {
      merged.push({
        id: `ext:${ct.externalId}`,
        external_track_id: ct.externalId,
        album_id: albumRef,
        artist_id: artistId,
        title: ct.title,
        artist_name: ct.artist || artistName,
        artist_cover: null,
        album_title: albumTitle,
        album_cover: null,
        cover_path: null,
        duration: Number(ct.duration || 0),
        isrc: ct.isrc || null,
        track_number: trackNum,
        disc_number: discNum,
        file_path: null,
        is_downloaded: false,
        download_status: resolveJobStatus(null, ct.title, false),
      });
    }
  });

  for (const t of localTracks) {
    if (matchedLocalIds.has(t.id)) continue;
    const isDownloaded = Boolean(t.file_path);
    merged.push({
      id: t.id,
      external_track_id: null,
      album_id: t.album_id,
      artist_id: t.artist_id ?? artistId,
      title: t.title,
      artist_name: t.artist_name || artistName,
      artist_cover: t.artist_cover ?? null,
      album_title: t.album_title || albumTitle,
      album_cover: t.album_cover ?? t.cover_path ?? null,
      cover_path: t.cover_path ?? t.album_cover ?? null,
      duration: Number(t.duration || 0),
      isrc: t.isrc || null,
      track_number: Number(t.track_number || 1),
      disc_number: parseDiscNumber(t.disc_number),
      file_path: t.file_path ?? null,
      is_downloaded: isDownloaded,
      download_status: resolveJobStatus(t.id, t.title, isDownloaded),
    });
  }

  merged.sort((a, b) => {
    if (a.disc_number !== b.disc_number) return a.disc_number - b.disc_number;
    if (a.track_number !== b.track_number) return a.track_number - b.track_number;
    return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
  });

  return merged;
}
