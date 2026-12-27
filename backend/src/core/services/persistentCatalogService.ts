import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import type {
  ExternalAlbumCatalog,
  ExternalArtistCatalogPage,
} from "../contracts/catalogProvider.js";
import {
  getExternalAlbumCatalog,
  getExternalArtistCatalog,
} from "../../infrastructure/providers/index.js";
import {
  normalizeCatalogText,
  persistAlbumCatalog,
  persistArtistCatalogPage,
  readAlbumCatalogFromSqlite,
  readArtistCatalogFromSqlite,
  upsertCatalogAlbumsFromProvider,
} from "../../infrastructure/repositories/persistentCatalogRepository.js";

export { normalizeCatalogText, upsertCatalogAlbumsFromProvider };

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function getProviderFromExternalId(externalId: string): string {
  if (externalId.startsWith("td:")) return "tidal";
  if (externalId.startsWith("dz:")) return "deezer";
  return "external";
}

const inFlightArtistRevalidations = new Set<string>();

export type ArtistCatalogFetcher = (
  externalId: string,
  options?: { cursor?: string; bypassMemoryCache?: boolean },
) => Promise<ExternalArtistCatalogPage>;

export type AlbumCatalogFetcher = (
  externalId: string,
  options?: { bypassMemoryCache?: boolean },
) => Promise<ExternalAlbumCatalog>;

function revalidateArtistCatalogInBackground(
  db: Database.Database,
  externalId: string,
  fetchProvider: ArtistCatalogFetcher,
): void {
  if (inFlightArtistRevalidations.has(externalId)) return;
  inFlightArtistRevalidations.add(externalId);

  void (async () => {
    try {
      const fresh = await fetchProvider(externalId, { bypassMemoryCache: true });
      const artistExternalId = fresh.artist.externalId || externalId;
      persistArtistCatalogPage(
        db,
        externalId,
        getProviderFromExternalId(artistExternalId),
        fresh,
        true,
      );
    } catch (err: any) {
      console.warn(
        `[persistentCatalog] Falha na revalidação em background para ${externalId}:`,
        err?.message || err,
      );
    } finally {
      inFlightArtistRevalidations.delete(externalId);
    }
  })();
}

export async function getPersistentArtistCatalog(
  db: Database.Database,
  externalId: string,
  options?: {
    cursor?: string;
    forceRefresh?: boolean;
    ttlDays?: number;
    fetchProvider?: ArtistCatalogFetcher;
  },
): Promise<ExternalArtistCatalogPage> {
  const cursor = options?.cursor?.trim() || undefined;
  const forceRefresh = Boolean(options?.forceRefresh);
  const fetchProvider = options?.fetchProvider ?? getExternalArtistCatalog;
  const ttlSeconds =
    Math.max(1, options?.ttlDays ?? config.catalogArtistTtlDays) * 86400;

  if (!forceRefresh && !cursor) {
    const cached = readArtistCatalogFromSqlite(db, externalId);
    if (cached) {
      const age = nowSec() - cached.fetchedAt;
      if (age >= ttlSeconds) {
        revalidateArtistCatalogInBackground(db, externalId, fetchProvider);
      }
      return cached.page;
    }
  }

  const fresh = await fetchProvider(externalId, {
    cursor,
    bypassMemoryCache: forceRefresh,
  });
  const artistExternalId = fresh.artist.externalId || externalId;
  persistArtistCatalogPage(
    db,
    externalId,
    getProviderFromExternalId(artistExternalId),
    fresh,
    !cursor,
  );
  return fresh;
}

export async function getPersistentAlbumCatalog(
  db: Database.Database,
  externalId: string,
  options?: {
    forceRefresh?: boolean;
    fetchProvider?: AlbumCatalogFetcher;
  },
): Promise<ExternalAlbumCatalog> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const fetchProvider = options?.fetchProvider ?? getExternalAlbumCatalog;

  if (!forceRefresh) {
    const cached = readAlbumCatalogFromSqlite(db, externalId);
    if (cached) return cached;
  }

  const fresh = await fetchProvider(externalId, {
    bypassMemoryCache: forceRefresh,
  });
  persistAlbumCatalog(db, externalId, fresh);
  return fresh;
}
