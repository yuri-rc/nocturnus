import type {
  ExternalAlbumCatalog,
  ExternalAlbumType,
  ExternalArtistAlbumItem,
  ExternalArtistCatalogPage,
  ExternalArtistInfo,
  ExternalCatalogProvider,
  UnifiedAlbum,
  UnifiedArtist,
  UnifiedTrack,
} from "../../core/contracts/catalogProvider.js";
import { deduplicateCanonicalAlbums } from "../../core/services/albumDedup.js";
import {
  isTidalConfigured,
  isTidalRateLimited,
  tidalGetAlbumWithTracks,
  tidalGetArtist,
  tidalGetArtistAlbumsPage,
  tidalSearch,
  type TidalSearchResult,
} from "./tidal.js";

const TIDAL_SEARCH_CACHE_TTL_MS = 20_000;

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

export class TidalCatalogStrategy implements ExternalCatalogProvider {
  readonly name = "tidal" as const;
  readonly prefix = "td:" as const;

  private searchCache = new Map<
    string,
    { expiresAt: number; promise: Promise<TidalSearchResult> }
  >();
  private artistNameHint = new Map<string, string>();
  private albumHint = new Map<string, { title: string; artist: string }>();
  private artistInfoCache = new Map<string, ExternalArtistInfo>();

  constructor(
    private readonly options?: {
      enrichArtistImage?: (
        name: string,
        timeoutMs: number,
      ) => Promise<string | undefined>;
    },
  ) {}

  isAvailable(): boolean {
    return isTidalConfigured() && !isTidalRateLimited();
  }

  private getCachedSearch(q: string): Promise<TidalSearchResult> {
    const key = q.trim().toLowerCase();
    const hit = this.searchCache.get(key);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.promise;
    }
    const promise = tidalSearch(q, "interactive").catch((err) => {
      this.searchCache.delete(key);
      throw err;
    });
    if (this.searchCache.size >= 50) {
      const first = this.searchCache.keys().next().value;
      if (first) this.searchCache.delete(first);
    }
    this.searchCache.set(key, {
      expiresAt: Date.now() + TIDAL_SEARCH_CACHE_TTL_MS,
      promise,
    });
    return promise;
  }

  private setArtistHint(id: string | undefined, name: string | undefined): void {
    if (!id || !name) return;
    if (this.artistNameHint.size >= 500) {
      const first = this.artistNameHint.keys().next().value;
      if (first) this.artistNameHint.delete(first);
    }
    this.artistNameHint.set(id, name);
  }

  private setAlbumHint(
    id: string | undefined,
    title: string | undefined,
    artist: string | undefined,
  ): void {
    if (!id || !title) return;
    if (this.albumHint.size >= 500) {
      const first = this.albumHint.keys().next().value;
      if (first) this.albumHint.delete(first);
    }
    this.albumHint.set(id, { title, artist: artist || "" });
  }

  getArtistFallbackName(rawExternalId: string): string | undefined {
    const fullId = `${this.prefix}${rawExternalId}`;
    return (
      this.artistInfoCache.get(fullId)?.name || this.artistNameHint.get(fullId)
    );
  }

  getAlbumHint(
    rawExternalId: string,
  ): { title: string; artist: string } | undefined {
    return this.albumHint.get(`${this.prefix}${rawExternalId}`);
  }

  async searchArtists(query: string): Promise<UnifiedArtist[]> {
    const td = await this.getCachedSearch(query);
    return td.artists.map((a) => {
      const tdId = `${this.prefix}${a.id}`;
      this.setArtistHint(tdId, a.name);
      return {
        name: a.name,
        externalId: tdId,
        image: a.image,
        popularity: a.popularity,
        isTopHit: a.isTopHit,
        providerRank: a.providerRank,
      };
    });
  }

  async searchAlbums(query: string, artist?: string): Promise<UnifiedAlbum[]> {
    const fullQuery = artist ? `${query} ${artist}` : query;
    const td = artist
      ? await tidalSearch(fullQuery, "interactive")
      : await this.getCachedSearch(query);
    const candidates: UnifiedAlbum[] = [];
    for (const a of td.albums) {
      const albumType = mapExternalAlbumType(a.albumType, a.totalTracks);
      if (albumType === "single" && (a.totalTracks === 1 || !a.totalTracks)) {
        continue;
      }
      const tdId = `${this.prefix}${a.id}`;
      this.setAlbumHint(tdId, a.title, a.artist);
      if (a.artistId) this.setArtistHint(`${this.prefix}${a.artistId}`, a.artist);
      candidates.push({
        title: a.title,
        artist: a.artist,
        externalId: tdId,
        year: a.releaseDate ? parseInt(a.releaseDate.slice(0, 4), 10) : undefined,
        releaseDate: a.releaseDate,
        image: a.image,
        trackCount: a.totalTracks,
        totalTracks: a.totalTracks,
        albumType,
        popularity: a.popularity,
        artistPopularity: a.artistPopularity,
        isTopHit: a.isTopHit,
        providerRank: a.providerRank,
        explicit: a.explicit,
        mediaTags: a.mediaTags,
      });
    }
    return deduplicateCanonicalAlbums(candidates);
  }

  async searchTracks(query: string, artist?: string): Promise<UnifiedTrack[]> {
    const fullQuery = artist ? `${query} ${artist}` : query;
    const td = artist
      ? await tidalSearch(fullQuery, "interactive")
      : await this.getCachedSearch(query);
    const map = new Map<string, UnifiedTrack>();
    for (const t of td.tracks) {
      const k = `${t.title}::${t.artist}`.toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          title: t.title,
          artist: t.artist,
          album: t.album,
          duration: t.duration,
          isrc: t.isrc,
          externalId: `${this.prefix}${t.id}`,
          popularity: t.popularity,
          artistPopularity: t.artistPopularity,
          isTopHit: t.isTopHit,
          providerRank: t.providerRank,
          albumImage: t.albumImage,
          trackNumber: t.trackNumber,
          discNumber: t.discNumber,
        });
      }
    }
    return Array.from(map.values());
  }

  async getArtistCatalog(
    rawExternalId: string,
    options?: { cursor?: string },
  ): Promise<ExternalArtistCatalogPage> {
    const originalExternalId = `${this.prefix}${rawExternalId}`;
    const cursor = options?.cursor?.trim() || undefined;
    let artistInfo = this.artistInfoCache.get(originalExternalId);
    const pagePromise = tidalGetArtistAlbumsPage(
      rawExternalId,
      cursor,
      "interactive",
      artistInfo?.name || this.artistNameHint.get(originalExternalId) || "",
    );

    let page: Awaited<typeof pagePromise>;
    if (!artistInfo || !cursor) {
      const [tdArtist, fetchedPage] = await Promise.all([
        tidalGetArtist(rawExternalId, "interactive"),
        pagePromise,
      ]);
      page = fetchedPage;
      const dzImage = this.options?.enrichArtistImage
        ? await this.options.enrichArtistImage(tdArtist.name, 1500)
        : undefined;
      artistInfo = {
        externalId: originalExternalId,
        name: tdArtist.name,
        image: dzImage || tdArtist.image,
      };
      if (this.artistInfoCache.size >= 200) {
        const first = this.artistInfoCache.keys().next().value;
        if (first) this.artistInfoCache.delete(first);
      }
      this.artistInfoCache.set(originalExternalId, artistInfo);
      this.setArtistHint(originalExternalId, tdArtist.name);
    } else {
      page = await pagePromise;
    }

    const mapped: ExternalArtistAlbumItem[] = page.albums.map((a) => {
      const tdAlbId = `${this.prefix}${a.id}`;
      this.setAlbumHint(tdAlbId, a.title, a.artist || artistInfo!.name);
      return {
        externalId: tdAlbId,
        title: a.title,
        artist: a.artist || artistInfo!.name,
        artistExternalId: originalExternalId,
        albumType: mapExternalAlbumType(a.albumType, a.totalTracks),
        year: a.releaseDate ? parseInt(a.releaseDate.slice(0, 4), 10) : undefined,
        releaseDate: a.releaseDate,
        image: a.image,
        totalTracks: a.totalTracks,
      };
    });

    return {
      artist: artistInfo,
      albums: deduplicateArtistAlbums(mapped),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }

  async getAlbumCatalog(rawExternalId: string): Promise<ExternalAlbumCatalog> {
    const originalExternalId = `${this.prefix}${rawExternalId}`;
    const { album, tracks } = await tidalGetAlbumWithTracks(
      rawExternalId,
      "interactive",
    );
    const releaseDate = album.releaseDate || undefined;
    const year = releaseDate ? parseInt(releaseDate.slice(0, 4), 10) : undefined;
    const totalTracks = album.totalTracks ?? (tracks.length || undefined);

    return {
      album: {
        externalId: originalExternalId,
        title: album.title,
        artist: album.artist,
        artistExternalId: album.artistId
          ? `${this.prefix}${album.artistId}`
          : undefined,
        artistImage: album.artistImage,
        albumType: mapExternalAlbumType(album.albumType, totalTracks),
        year: Number.isFinite(year) ? year : undefined,
        releaseDate,
        image: album.image,
        totalTracks,
      },
      tracks: tracks.map((t, idx) => ({
        externalId: `${this.prefix}${t.id || idx}`,
        title: t.title,
        artist: t.artist || album.artist,
        duration: t.duration,
        isrc: t.isrc,
        trackNumber: t.trackNumber || idx + 1,
        discNumber: t.discNumber || 1,
      })),
    };
  }
}
