import type {
  ExternalAlbumCatalog,
  ExternalAlbumType,
  ExternalArtistAlbumItem,
  ExternalArtistCatalogPage,
  ExternalCatalogProvider,
  UnifiedAlbum,
  UnifiedArtist,
  UnifiedTrack,
} from "../../core/contracts/catalogProvider.js";
import { deduplicateCanonicalAlbums } from "../../core/services/albumDedup.js";
import {
  deezerGetAlbumDetail,
  deezerGetArtistAlbums,
  deezerGetArtistDetail,
  deezerGetArtistImage,
  deezerGetTrack,
  deezerSearchAlbums,
  deezerSearchArtists,
  deezerSearchTracks,
  isDeezerPlaceholderImage,
} from "./deezer.js";

export function normalizeDeezerFans(nbFan?: unknown): number | undefined {
  if (nbFan === null || nbFan === undefined || nbFan === "") return undefined;
  const n = Number(nbFan);
  if (!Number.isFinite(n) || n < 0) return undefined;
  if (n === 0) return 0;
  return Math.min(1, Math.log10(n + 1) / 7);
}

export function normalizeDeezerTrackRank(rank?: unknown): number | undefined {
  if (rank === null || rank === undefined || rank === "") return undefined;
  const n = Number(rank);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(1, n / 1_000_000);
}

function mapExternalAlbumType(
  raw?: string,
  totalTracks?: number,
): ExternalAlbumType {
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

function deduplicateArtistAlbums(
  items: ExternalArtistAlbumItem[],
): ExternalArtistAlbumItem[] {
  return deduplicateCanonicalAlbums(items).sort((a, b) => {
    const da = a.releaseDate || (a.year ? `${a.year}-00-00` : "");
    const db = b.releaseDate || (b.year ? `${b.year}-00-00` : "");
    return db.localeCompare(da);
  });
}

export async function enrichDeezerTracksIsrc(rawTracks: any[]): Promise<any[]> {
  const missing = rawTracks.filter((t: any) => !t?.isrc && t?.id);
  if (missing.length === 0) return rawTracks;

  const enrichedById = new Map<string, any>();
  const batchSize = 5;
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize);
    const details = await Promise.all(
      batch.map((t: any) => deezerGetTrack(String(t.id)).catch(() => null)),
    );
    for (const detail of details) {
      if (detail?.id) enrichedById.set(String(detail.id), detail);
    }
  }

  return rawTracks.map((t: any) => {
    const detail = t?.id ? enrichedById.get(String(t.id)) : null;
    if (!detail) return t;
    return {
      ...t,
      isrc: detail.isrc || t.isrc,
      track_position: detail.track_position ?? t.track_position,
      disk_number: detail.disk_number ?? t.disk_number,
    };
  });
}

export class DeezerCatalogStrategy implements ExternalCatalogProvider {
  readonly name = "deezer" as const;
  readonly prefix = "dz:" as const;

  isAvailable(): boolean {
    return true;
  }

  async searchArtists(query: string): Promise<UnifiedArtist[]> {
    const dz = await deezerSearchArtists(query, 15);
    const map = new Map<string, UnifiedArtist>();
    dz.forEach((d: any, idx: number) => {
      if (!d?.id || !d?.name) return;
      const k = String(d.name).toLowerCase();
      if (map.has(k)) return;
      const rawDzImg = d.picture_big || d.picture_medium || d.picture;
      const dzImg = isDeezerPlaceholderImage(rawDzImg) ? undefined : rawDzImg;
      map.set(k, {
        name: String(d.name),
        externalId: `${this.prefix}${d.id}`,
        image: dzImg,
        popularity: normalizeDeezerFans(d.nb_fan),
        providerRank: idx,
      });
    });
    return Array.from(map.values());
  }

  async searchAlbums(query: string, artist?: string): Promise<UnifiedAlbum[]> {
    const dzQuery = artist ? `${query} ${artist}` : query;
    const dz = await deezerSearchAlbums(dzQuery, 15);
    const candidates: UnifiedAlbum[] = [];
    dz.forEach((a: any, idx: number) => {
      if (!a?.id || !a?.title) return;
      if (a.record_type === "single" && a.nb_tracks === 1) return;
      candidates.push({
        title: String(a.title),
        artist: String(a.artist?.name || ""),
        externalId: `${this.prefix}${a.id}`,
        image: a.cover_xl || a.cover_big || a.cover_medium || undefined,
        trackCount: typeof a.nb_tracks === "number" ? a.nb_tracks : undefined,
        totalTracks: typeof a.nb_tracks === "number" ? a.nb_tracks : undefined,
        albumType: mapExternalAlbumType(a.record_type, a.nb_tracks),
        providerRank: idx,
        explicit:
          typeof a.explicit_lyrics === "boolean"
            ? a.explicit_lyrics
            : undefined,
      });
    });
    return deduplicateCanonicalAlbums(candidates);
  }

  async searchTracks(query: string, artist?: string): Promise<UnifiedTrack[]> {
    const dzQuery = artist ? `${query} ${artist}` : query;
    const dz = await deezerSearchTracks(dzQuery, 15);
    const map = new Map<string, UnifiedTrack>();
    dz.forEach((t: any, idx: number) => {
      if (!t?.id || !t?.title) return;
      const artistName = String(t.artist?.name || "");
      const k = `${t.title}::${artistName}`.toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          title: String(t.title),
          artist: artistName,
          album: t.album?.title ? String(t.album.title) : undefined,
          duration: Number(t.duration) || undefined,
          externalId: `${this.prefix}${t.id}`,
          previewUrl: t.preview ? String(t.preview) : undefined,
          popularity: normalizeDeezerTrackRank(t.rank),
          providerRank: idx,
          albumImage:
            t.album?.cover_xl ||
            t.album?.cover_big ||
            t.album?.cover_medium ||
            undefined,
        });
      }
    });
    return Array.from(map.values());
  }

  async findArtistIdByName(name: string): Promise<string | undefined> {
    const dzFound = await deezerSearchArtists(name, 1).catch(() => []);
    const dzId = dzFound?.[0]?.id;
    return dzId ? String(dzId) : undefined;
  }

  async findAlbumIdByQuery(query: string): Promise<string | undefined> {
    const dzFound = await deezerSearchAlbums(query, 5).catch(() => []);
    const dzId = dzFound?.[0]?.id;
    return dzId ? String(dzId) : undefined;
  }

  async getArtistCatalog(
    rawExternalId: string,
    _options?: { cursor?: string },
  ): Promise<ExternalArtistCatalogPage> {
    const [dzArtist, rawAlbums] = await Promise.all([
      deezerGetArtistDetail(rawExternalId).catch(() => null),
      deezerGetArtistAlbums(rawExternalId, 100),
    ]);
    const artistName = String(
      dzArtist?.name || rawAlbums[0]?.artist?.name || "",
    );
    const rawDzArtistImage =
      dzArtist?.picture_xl ||
      dzArtist?.picture_big ||
      dzArtist?.picture_medium;
    const artistImage =
      (!isDeezerPlaceholderImage(rawDzArtistImage)
        ? rawDzArtistImage
        : undefined) ||
      (artistName
        ? await deezerGetArtistImage(artistName).catch(() => undefined)
        : undefined);

    const albums: ExternalArtistAlbumItem[] = rawAlbums
      .filter((a: any) => a?.id && a?.title)
      .map((a: any) => {
        const releaseDate = a.release_date ? String(a.release_date) : undefined;
        const year = releaseDate
          ? parseInt(releaseDate.slice(0, 4), 10)
          : undefined;
        const totalTracks =
          typeof a.nb_tracks === "number" ? a.nb_tracks : undefined;
        return {
          externalId: `${this.prefix}${a.id}`,
          title: String(a.title),
          artist: artistName,
          artistExternalId: `${this.prefix}${rawExternalId}`,
          albumType: mapExternalAlbumType(a.record_type, totalTracks),
          year: Number.isFinite(year) ? year : undefined,
          releaseDate,
          image: a.cover_xl || a.cover_big || a.cover_medium || undefined,
          totalTracks,
        };
      });

    return {
      artist: {
        externalId: `${this.prefix}${rawExternalId}`,
        name: artistName || `Artista ${rawExternalId}`,
        image: artistImage,
      },
      albums: deduplicateArtistAlbums(albums),
      nextCursor: null,
      hasMore: false,
    };
  }

  async getAlbumCatalog(rawExternalId: string): Promise<ExternalAlbumCatalog> {
    const dzAlbum = await deezerGetAlbumDetail(rawExternalId);
    const releaseDate = dzAlbum?.release_date
      ? String(dzAlbum.release_date)
      : undefined;
    const year = releaseDate
      ? parseInt(releaseDate.slice(0, 4), 10)
      : undefined;
    const baseTracks = Array.isArray(dzAlbum?.tracks?.data)
      ? dzAlbum.tracks.data
      : [];
    const rawTracks = await enrichDeezerTracksIsrc(baseTracks);
    const totalTracks =
      typeof dzAlbum?.nb_tracks === "number"
        ? dzAlbum.nb_tracks
        : rawTracks.length || undefined;

    return {
      album: {
        externalId: `${this.prefix}${rawExternalId}`,
        title: String(dzAlbum?.title || ""),
        artist: String(dzAlbum?.artist?.name || ""),
        artistExternalId: dzAlbum?.artist?.id
          ? `${this.prefix}${dzAlbum.artist.id}`
          : undefined,
        artistImage:
          dzAlbum?.artist?.picture_big ||
          dzAlbum?.artist?.picture_medium ||
          dzAlbum?.artist?.picture ||
          undefined,
        albumType: mapExternalAlbumType(dzAlbum?.record_type, totalTracks),
        year: Number.isFinite(year) ? year : undefined,
        releaseDate,
        image:
          dzAlbum?.cover_xl ||
          dzAlbum?.cover_big ||
          dzAlbum?.cover_medium ||
          undefined,
        totalTracks,
      },
      tracks: rawTracks.map((t: any, idx: number) => ({
        externalId: `${this.prefix}${t.id || idx}`,
        title: String(t.title || ""),
        artist: String(t.artist?.name || dzAlbum?.artist?.name || ""),
        duration: Number(t.duration) || undefined,
        isrc: t.isrc || undefined,
        trackNumber: Number(t.track_position) || idx + 1,
        discNumber: Number(t.disk_number) || 1,
      })),
    };
  }
}
