import type {
  ExternalArtistMatch,
  ExternalRelease,
  ExternalReleaseTrack,
  ReleaseProvider,
} from "../../core/contracts/releaseProvider.js";
import {
  spotifyGetAlbumTracks,
  spotifyGetArtistAlbums,
  spotifySearchArtist,
} from "../providers/spotify.js";

function normalizeName(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mapAlbumType(raw?: string, totalTracks?: number): "album" | "ep" | "single" {
  const v = String(raw || "").toLowerCase();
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

export class SpotifyReleaseProvider implements ReleaseProvider {
  readonly name = "spotify";

  async resolveArtist(artistName: string): Promise<ExternalArtistMatch | null> {
    const target = normalizeName(artistName);
    if (!target) return null;

    const candidates = await spotifySearchArtist(artistName);
    if (!candidates.length) return null;

    const exact = candidates.find(
      (c: any) => c?.id && normalizeName(String(c.name || "")) === target,
    );
    if (exact) {
      return { externalId: String(exact.id), name: String(exact.name) };
    }

    const first = candidates[0];
    const firstNorm = normalizeName(String(first?.name || ""));
    if (
      first?.id &&
      firstNorm &&
      (firstNorm.includes(target) || target.includes(firstNorm))
    ) {
      return { externalId: String(first.id), name: String(first.name) };
    }

    return null;
  }

  async getArtistRecentReleases(
    externalArtistId: string,
    sinceDateIso: string,
  ): Promise<ExternalRelease[]> {
    const albums = await spotifyGetArtistAlbums(externalArtistId, 10);
    const maxDate = maxAllowedReleaseDateIso();
    const seenIds = new Set<string>();
    const results: ExternalRelease[] = [];

    for (const al of albums) {
      if (!al?.id || !al?.name || seenIds.has(al.id)) continue;
      if (al.release_date_precision !== "day") continue;
      const dateStr = String(al.release_date || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      if (dateStr < sinceDateIso || dateStr > maxDate) continue;

      seenIds.add(al.id);
      results.push({
        externalId: String(al.id),
        title: String(al.name).trim(),
        releaseType: mapAlbumType(al.album_type, al.total_tracks),
        releaseDate: dateStr,
        coverUrl: al.images?.[0]?.url || undefined,
        trackCount:
          typeof al.total_tracks === "number" ? al.total_tracks : undefined,
      });
    }

    return results;
  }

  async getReleaseTracks(
    externalReleaseId: string,
  ): Promise<ExternalReleaseTrack[]> {
    const tracks = await spotifyGetAlbumTracks(externalReleaseId);
    return tracks
      .filter((t: any) => t && t.name)
      .map((t: any, idx: number) => ({
        trackNumber:
          typeof t.track_number === "number" && t.track_number > 0
            ? t.track_number
            : idx + 1,
        title: String(t.name).trim(),
        artistName:
          (t.artists || [])
            .map((a: any) => a?.name)
            .filter(Boolean)
            .join(", ") || undefined,
        duration:
          typeof t.duration_ms === "number" && t.duration_ms > 0
            ? Math.round(t.duration_ms / 1000)
            : undefined,
        isrc: t.external_ids?.isrc ? String(t.external_ids.isrc).trim() : undefined,
        externalTrackId: t.id ? String(t.id) : undefined,
      }));
  }
}
