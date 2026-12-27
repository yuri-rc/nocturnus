import { normLoose } from "./catalogRefHelpers.js";
import { parseDiscNumber } from "./discNumber.js";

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
    if (t.isrc) localByIsrc.set(t.isrc.trim().toLowerCase(), t);
    const num = Number(t.track_number || 0);
    if (num > 0) localByPos.set(`${parseDiscNumber(t.disc_number)}:${num}`, t);
    const titleKey = normLoose(t.title);
    if (titleKey && !localByTitle.has(titleKey)) localByTitle.set(titleKey, t);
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
    const localMatch =
      (isrcKey ? localByIsrc.get(isrcKey) : undefined) ||
      localByPos.get(`${discNum}:${trackNum}`) ||
      (normLoose(ct.title) ? localByTitle.get(normLoose(ct.title)) : undefined);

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
        download_status: resolveJobStatus(
          localMatch.id,
          localMatch.title,
          isDownloaded,
        ),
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
