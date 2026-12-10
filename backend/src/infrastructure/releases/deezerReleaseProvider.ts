import type {
  ExternalArtistMatch,
  ExternalRelease,
  ExternalReleaseTrack,
  ReleaseProvider,
} from "../../core/contracts/releaseProvider.js";
import {
  deezerGetAlbumDetail,
  deezerGetArtistAlbums,
  deezerSearchArtists,
} from "../providers/deezer.js";

function normalizeName(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mapRecordType(raw?: string): "album" | "ep" | "single" {
  const v = String(raw || "").toLowerCase();
  if (v === "ep") return "ep";
  if (v === "single") return "single";
  return "album";
}

function maxAllowedReleaseDateIso(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export class DeezerReleaseProvider implements ReleaseProvider {
  readonly name = "deezer";

  async resolveArtist(artistName: string): Promise<ExternalArtistMatch | null> {
    const target = normalizeName(artistName);
    if (!target) return null;

    const candidates = await deezerSearchArtists(artistName, 5);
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
    const albums = await deezerGetArtistAlbums(externalArtistId, 100);
    const maxDate = maxAllowedReleaseDateIso();
    const results: ExternalRelease[] = [];

    for (const al of albums) {
      if (!al?.id || !al?.title) continue;
      const dateStr = String(al.release_date || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      if (dateStr < sinceDateIso || dateStr > maxDate) continue;
      if (String(al.record_type || "").toLowerCase() === "compile") continue;

      results.push({
        externalId: String(al.id),
        title: String(al.title).trim(),
        releaseType: mapRecordType(al.record_type),
        releaseDate: dateStr,
        coverUrl:
          al.cover_xl || al.cover_big || al.cover_medium || al.cover || undefined,
        trackCount: typeof al.nb_tracks === "number" ? al.nb_tracks : undefined,
      });
    }

    return results;
  }

  async getReleaseTracks(
    externalReleaseId: string,
  ): Promise<ExternalReleaseTrack[]> {
    const album = await deezerGetAlbumDetail(externalReleaseId);
    const items = Array.isArray(album?.tracks?.data) ? album.tracks.data : [];
    return items
      .filter((t: any) => t && t.title)
      .map((t: any, idx: number) => ({
        trackNumber:
          typeof t.track_position === "number" && t.track_position > 0
            ? t.track_position
            : idx + 1,
        title: String(t.title).trim(),
        artistName: t.artist?.name ? String(t.artist.name).trim() : undefined,
        duration:
          typeof t.duration === "number" && t.duration > 0
            ? Math.round(t.duration)
            : undefined,
        isrc: t.isrc ? String(t.isrc).trim() : undefined,
        externalTrackId: t.id ? String(t.id) : undefined,
      }));
  }
}
