import type {
  ExternalAlbumCatalog,
  ExternalArtistCatalogPage,
  ExternalCatalogProvider,
  UnifiedAlbum,
  UnifiedArtist,
  UnifiedTrack,
} from "../../core/contracts/catalogProvider.js";

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_CACHE_MAX_ENTRIES = 100;

export interface CatalogProviderChainOptions {
  cacheTtlMs?: number;
  cacheMaxEntries?: number;
  enrichArtistImage?: (
    name: string,
    timeoutMs: number,
  ) => Promise<string | undefined>;
}

export class CatalogProviderChain {
  private readonly cache = new Map<
    string,
    { expiresAt: number; value: unknown }
  >();
  private readonly cacheTtlMs: number;
  private readonly cacheMaxEntries: number;
  private readonly enrichArtistImage?: (
    name: string,
    timeoutMs: number,
  ) => Promise<string | undefined>;

  constructor(
    private readonly strategies: ExternalCatalogProvider[],
    options?: CatalogProviderChainOptions,
  ) {
    this.cacheTtlMs = options?.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.cacheMaxEntries =
      options?.cacheMaxEntries ?? DEFAULT_CACHE_MAX_ENTRIES;
    this.enrichArtistImage = options?.enrichArtistImage;
  }

  private getCached<T>(key: string): T | undefined {
    const hit = this.cache.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return undefined;
    }
    return hit.value as T;
  }

  private setCached(key: string, value: unknown): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.cacheMaxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, {
      expiresAt: Date.now() + this.cacheTtlMs,
      value,
    });
  }

  private resolveByExternalId(externalId: string): {
    strategy: ExternalCatalogProvider;
    rawId: string;
  } | null {
    for (const s of this.strategies) {
      if (externalId.startsWith(s.prefix)) {
        return { strategy: s, rawId: externalId.slice(s.prefix.length) };
      }
    }
    const fallback = this.strategies[this.strategies.length - 1];
    if (!fallback) return null;
    return { strategy: fallback, rawId: externalId };
  }

  private getFallbackStrategies(
    primary: ExternalCatalogProvider,
  ): ExternalCatalogProvider[] {
    return this.strategies.filter((s) => s !== primary && s.isAvailable());
  }

  async searchArtists(query: string): Promise<UnifiedArtist[]> {
    const map = new Map<string, UnifiedArtist>();

    for (const strategy of this.strategies) {
      if (!strategy.isAvailable()) continue;
      try {
        const items = await strategy.searchArtists(query);
        for (const item of items) {
          const k = item.name.toLowerCase();
          if (!map.has(k)) {
            map.set(k, item);
          }
        }
        if (map.size > 0) break;
      } catch (err: any) {
        console.warn(
          `[searchArtist] ${strategy.name} falhou, tentando fallback:`,
          err?.message || err,
        );
      }
    }

    if (this.enrichArtistImage) {
      const topArtists = Array.from(map.values()).slice(0, 5);
      await Promise.allSettled(
        topArtists.map(async (a) => {
          if (a.image) return;
          try {
            const img = await this.enrichArtistImage!(a.name, 1200);
            if (img) a.image = img;
          } catch {}
        }),
      );
    }

    return Array.from(map.values());
  }

  async searchAlbums(query: string, artist?: string): Promise<UnifiedAlbum[]> {
    for (const strategy of this.strategies) {
      if (!strategy.isAvailable()) continue;
      try {
        return await strategy.searchAlbums(query, artist);
      } catch (err: any) {
        console.warn(
          `[searchAlbum] ${strategy.name} falhou, tentando fallback:`,
          err?.message || err,
        );
      }
    }
    return [];
  }

  async searchTracks(query: string, artist?: string): Promise<UnifiedTrack[]> {
    for (const strategy of this.strategies) {
      if (!strategy.isAvailable()) continue;
      try {
        return await strategy.searchTracks(query, artist);
      } catch (err: any) {
        console.warn(
          `[searchTrack] ${strategy.name} falhou, tentando fallback:`,
          err?.message || err,
        );
      }
    }
    return [];
  }

  async getExternalArtistCatalog(
    externalId: string,
    options?: { cursor?: string; bypassMemoryCache?: boolean },
  ): Promise<ExternalArtistCatalogPage> {
    const cursor = options?.cursor?.trim() || undefined;
    const cacheKey = `artist:${externalId}:${cursor || "first"}`;
    if (!options?.bypassMemoryCache) {
      const cached = this.getCached<ExternalArtistCatalogPage>(cacheKey);
      if (cached) return cached;
    }

    const resolved = this.resolveByExternalId(externalId);
    if (!resolved) {
      throw new Error(`No catalog provider configured for ${externalId}`);
    }

    try {
      const result = await resolved.strategy.getArtistCatalog(resolved.rawId, {
        cursor,
      });
      this.setCached(cacheKey, result);
      return result;
    } catch (err) {
      const hintName = resolved.strategy.getArtistFallbackName?.(resolved.rawId);
      if (hintName && !cursor) {
        for (const fallback of this.getFallbackStrategies(resolved.strategy)) {
          if (!fallback.findArtistIdByName) continue;
          const fallbackId = await fallback.findArtistIdByName(hintName);
          if (!fallbackId) continue;
          const fallbackResult = await fallback.getArtistCatalog(fallbackId);
          this.setCached(cacheKey, fallbackResult);
          return fallbackResult;
        }
      }
      throw err;
    }
  }

  async getExternalAlbumCatalog(
    externalId: string,
    options?: {
      bypassMemoryCache?: boolean;
      hints?: { artist?: string; title?: string };
    },
  ): Promise<ExternalAlbumCatalog> {
    const cacheKey = `album:${externalId}`;
    if (!options?.bypassMemoryCache) {
      const cached = this.getCached<ExternalAlbumCatalog>(cacheKey);
      if (cached) return cached;
    }

    const resolved = this.resolveByExternalId(externalId);
    if (!resolved) {
      throw new Error(`No catalog provider configured for ${externalId}`);
    }

    try {
      const result = await resolved.strategy.getAlbumCatalog(resolved.rawId);
      this.setCached(cacheKey, result);
      return result;
    } catch (err) {
      const hint =
        resolved.strategy.getAlbumHint?.(resolved.rawId) ??
        (options?.hints?.title
          ? { title: options.hints.title, artist: options.hints.artist || "" }
          : undefined);
      if (hint) {
        const query = `${hint.title} ${hint.artist}`.trim();
        for (const fallback of this.getFallbackStrategies(resolved.strategy)) {
          if (!fallback.findAlbumIdByQuery) continue;
          const fallbackId = await fallback.findAlbumIdByQuery(query);
          if (!fallbackId) continue;
          const fallbackResult = await fallback.getAlbumCatalog(fallbackId);
          this.setCached(cacheKey, fallbackResult);
          return fallbackResult;
        }
      }
      throw err;
    }
  }

  async getAlbumTracks(
    albumExternalId: string,
    hints?: { artist?: string; title?: string },
  ): Promise<UnifiedTrack[]> {
    const cat = await this.getExternalAlbumCatalog(albumExternalId, { hints });
    return cat.tracks.map((t) => ({
      title: t.title,
      artist: t.artist,
      duration: t.duration,
      isrc: t.isrc,
      externalId: t.externalId,
      trackNumber: t.trackNumber,
      discNumber: t.discNumber ?? 1,
    }));
  }
}
