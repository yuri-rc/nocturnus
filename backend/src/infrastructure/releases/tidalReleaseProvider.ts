import type {
  ExternalArtistMatch,
  ExternalRelease,
  ExternalReleaseTrack,
  ReleaseProvider,
} from "../../core/contracts/releaseProvider.js";
import {
  tidalGetAlbumWithTracks,
  tidalGetArtistAlbumsPage,
  tidalSearch,
  type TidalPriority,
} from "../providers/tidal.js";

function normalizeName(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mapReleaseType(
  raw?: string,
  totalTracks?: number,
): "album" | "ep" | "single" {
  const v = String(raw || "").toLowerCase();
  if (v === "ep") return "ep";
  if (v === "single") {
    if (typeof totalTracks === "number" && totalTracks >= 3 && totalTracks <= 6) {
      return "ep";
    }
    return "single";
  }
  return "album";
}

function maxAllowedReleaseDateIso(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export class TidalReleaseProvider implements ReleaseProvider {
  readonly name = "tidal";

  constructor(private readonly defaultPriority: TidalPriority = "background") {}

  async resolveArtist(
    artistName: string,
    priority: TidalPriority = this.defaultPriority,
  ): Promise<ExternalArtistMatch | null> {
    const target = normalizeName(artistName);
    if (!target) return null;

    const res = await tidalSearch(artistName, priority);
    const candidates = res.artists;
    if (!candidates.length) return null;

    const exact = candidates.find((c) => normalizeName(c.name) === target);
    if (exact) {
      return { externalId: exact.id, name: exact.name };
    }

    const first = candidates[0];
    const firstNorm = normalizeName(first?.name || "");
    if (
      first?.id &&
      firstNorm &&
      (firstNorm.includes(target) || target.includes(firstNorm))
    ) {
      return { externalId: first.id, name: first.name };
    }

    return null;
  }

  async getArtistRecentReleases(
    externalArtistId: string,
    sinceDateIso: string,
    priority: TidalPriority = this.defaultPriority,
  ): Promise<ExternalRelease[]> {
    const maxPages = priority === "interactive" ? 5 : 3;
    const maxDate = maxAllowedReleaseDateIso();
    const results: ExternalRelease[] = [];
    const seenIds = new Set<string>();
    let cursor: string | undefined;

    for (let p = 0; p < maxPages; p++) {
      const page = await tidalGetArtistAlbumsPage(
        externalArtistId,
        cursor,
        priority,
      );

      for (const al of page.albums) {
        if (!al.id || !al.title || seenIds.has(al.id)) continue;
        seenIds.add(al.id);
        const dateStr = String(al.releaseDate || "").trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
        if (dateStr < sinceDateIso || dateStr > maxDate) continue;

        results.push({
          externalId: al.id,
          title: al.title,
          releaseType: mapReleaseType(al.albumType, al.totalTracks),
          releaseDate: dateStr,
          coverUrl: al.image,
          trackCount: al.totalTracks,
        });
      }

      if (!page.hasMore || !page.nextCursor) break;
      cursor = page.nextCursor;
    }

    return results;
  }

  async getReleaseTracks(
    externalReleaseId: string,
    priority: TidalPriority = this.defaultPriority,
  ): Promise<ExternalReleaseTrack[]> {
    const { album, tracks } = await tidalGetAlbumWithTracks(
      externalReleaseId,
      priority,
    );
    return tracks.map((t, idx) => ({
      trackNumber: t.trackNumber || idx + 1,
      title: t.title,
      artistName: t.artist || album.artist || undefined,
      duration: t.duration,
      isrc: t.isrc,
      externalTrackId: t.id,
    }));
  }
}
