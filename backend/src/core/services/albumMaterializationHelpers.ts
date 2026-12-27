import fs from "fs";
import path from "path";
import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import {
  applyAlbumCoverPathIfMissing,
  type MaterializationExistingTrackRow,
} from "../../infrastructure/repositories/albumMaterializationRepository.js";
import { normLoose } from "./catalogIdentityService.js";
import { parseDiscNumber } from "./discNumber.js";

export interface MaterializeAlbumTrackInput {
  title: string;
  artist?: string | null;
  duration?: number | null;
  isrc?: string | null;
  externalId?: string | null;
  trackNumber?: number | null;
  discNumber?: number | null;
}

export interface MaterializeAlbumInput {
  externalAlbumId?: string | null;
  localAlbumId?: string | null;
  artistName: string;
  artistExternalId?: string | null;
  artistImageUrl?: string | null;
  albumTitle: string;
  year?: number | null;
  albumCoverUrl?: string | null;
  tracks: MaterializeAlbumTrackInput[];
}

export interface MaterializedTrackRef {
  localTrackId: string;
  externalId?: string;
  title: string;
  discNumber: number;
  trackNumber: number;
  isrc?: string;
  filePath: string | null;
}

export interface MaterializeAlbumResult {
  artistId: string;
  albumId: string;
  tracks: MaterializedTrackRef[];
}

export interface MaterializeSingleTrackInput {
  artist: string;
  trackArtist?: string | null;
  title: string;
  album?: string | null;
  isrc?: string | null;
  duration?: number | null;
  externalId?: string | null;
  externalAlbumId?: string | null;
  artistExternalId?: string | null;
  artistImageUrl?: string | null;
  albumCoverUrl?: string | null;
  trackNumber?: number | null;
  discNumber?: number | null;
  year?: number | null;
}

export function findMatchingTrack(
  existingTracks: MaterializationExistingTrackRow[],
  input: MaterializeAlbumTrackInput,
  discNumber: number,
  trackNumber: number,
): MaterializationExistingTrackRow | undefined {
  const inputIsrc = input.isrc ? String(input.isrc).trim().toLowerCase() : "";
  if (inputIsrc) {
    const byIsrc = existingTracks.find(
      (row) => row.isrc && String(row.isrc).trim().toLowerCase() === inputIsrc,
    );
    if (byIsrc) return byIsrc;
  }

  if (trackNumber > 0) {
    const byPosition = existingTracks.find(
      (row) =>
        parseDiscNumber(row.disc_number) === discNumber &&
        Number(row.track_number || 0) === trackNumber,
    );
    if (byPosition) return byPosition;
  }

  const inputTitleNorm = normLoose(input.title);
  if (inputTitleNorm) {
    const byTitleAndDisc = existingTracks.find(
      (row) =>
        parseDiscNumber(row.disc_number) === discNumber &&
        normLoose(row.title) === inputTitleNorm,
    );
    if (byTitleAndDisc) return byTitleAndDisc;

    const byTitle = existingTracks.find(
      (row) => normLoose(row.title) === inputTitleNorm,
    );
    if (byTitle) return byTitle;
  }

  return undefined;
}

export function ensureAlbumCoverCachedAsync(
  db: Database.Database,
  albumId: string,
  coverUrl: string,
): void {
  const trimmedUrl = String(coverUrl || "").trim();
  if (!albumId || !trimmedUrl || !/^https?:\/\//i.test(trimmedUrl)) {
    return;
  }

  void (async () => {
    try {
      if (!fs.existsSync(config.coversCacheDir)) {
        fs.mkdirSync(config.coversCacheDir, { recursive: true });
      }
      const fileName = `album__${albumId}.jpg`;
      const destPath = path.join(config.coversCacheDir, fileName);
      if (!fs.existsSync(destPath) || fs.statSync(destPath).size === 0) {
        const res = await fetch(trimmedUrl, {
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) return;
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.length === 0) return;
        fs.writeFileSync(destPath, buffer);
      }

      const publicPath = `/covers/${fileName}`;
      applyAlbumCoverPathIfMissing(db, albumId, publicPath);
    } catch {
      // Non-blocking best-effort cache warmup.
    }
  })();
}
