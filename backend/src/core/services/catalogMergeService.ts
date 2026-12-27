import type { ExternalAlbumType } from "../contracts/catalogProvider.js";
import { canonicalAlbumKey, deduplicateCanonicalAlbums } from "./albumDedup.js";
import { normLoose } from "./catalogRefHelpers.js";

export * from "./catalogTracklistMergeService.js";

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
        releaseDate:
          cat.releaseDate ?? (localMatch.year ? String(localMatch.year) : null),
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
