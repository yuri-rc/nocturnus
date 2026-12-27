import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { nowSeconds } from "../../infrastructure/database/client.js";
import { isTidalConfigured, isTidalRateLimited, TidalRateLimitError } from "../../infrastructure/providers/tidal.js";
import { DeezerReleaseProvider } from "../../infrastructure/releases/deezerReleaseProvider.js";
import { getReleaseProvider } from "../../infrastructure/releases/index.js";
import { TidalReleaseProvider } from "../../infrastructure/releases/tidalReleaseProvider.js";
import {
  findArtistForReleaseSync, getCachedExternalArtistId, insertReleaseWithTracks, listArtistAlbumTitles,
  listSavedArtistsForReleaseSync, releaseExists, touchExternalArtistLastChecked, upsertExternalArtistId,
  type ReleaseSyncArtistRow,
} from "../../infrastructure/repositories/releaseSyncRepository.js";
import type { ReleaseProvider } from "../contracts/releaseProvider.js";
import { upsertCatalogAlbumsFromProvider } from "./persistentCatalogService.js";
import {
  isoDateDaysAgo, normalizeReleaseTitle, purgeExpiredReleases,
  reconcileReleaseAfterTrackDownload, reconcileReleasesWithLibrary,
} from "./releaseReconciliationService.js";

export {
  isoDateDaysAgo, normalizeReleaseTitle, purgeExpiredReleases,
  reconcileReleaseAfterTrackDownload, reconcileReleasesWithLibrary,
};

export interface ReleaseSyncSummary {
  provider: string; checkedArtists: number; insertedReleases: number;
  reconciledReleases: number; purgedReleases: number; errors: number; abortedByRateLimit?: boolean;
}

export interface SingleArtistReleaseSyncResult {
  artistId: string; artistName: string; provider: string; insertedReleases: number; checkedAt: number;
}

export interface ReleaseSyncDeps {
  provider?: ReleaseProvider;
  sleep?: (ms: number) => Promise<void>;
  windowCutoffIso?: string;
}

let isSyncRunning = false;
const runningArtistSyncs = new Set<string>();
const RELEASE_REQUEST_COOLDOWN_MS = 1200;

export function isReleaseSyncRunning(): boolean { return isSyncRunning; }
export function isArtistReleaseSyncRunning(artistId: string): boolean { return runningArtistSyncs.has(artistId); }

function getRateLimitRetryAfterSec(err: unknown): number | null {
  if (err instanceof TidalRateLimitError) return err.retryAfterSec;
  return String((err as any)?.message || err || "").includes("429") ? 60 : null;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function syncArtistReleasesWithProvider(
  db: Database.Database,
  artist: ReleaseSyncArtistRow,
  activeProvider: ReleaseProvider,
  options: {
    windowCutoffIso: string; saveNegativeMatch: boolean;
    cooldownMs: number; cacheCatalogAlbums: boolean; sleepFn: (ms: number) => Promise<void>;
  },
): Promise<{ insertedReleases: number; checkedAt: number }> {
  let externalArtistId = getCachedExternalArtistId(db, artist.id, activeProvider.name) || "";
  if (!externalArtistId) {
    const match = await activeProvider.resolveArtist(artist.name);
    const ts = nowSeconds();
    if (!match) {
      if (options.saveNegativeMatch) {
        upsertExternalArtistId(db, {
          artistId: artist.id, provider: activeProvider.name,
          externalArtistId: "", matchedName: artist.name, timestamp: ts,
        });
      }
      return { insertedReleases: 0, checkedAt: ts };
    }
    externalArtistId = match.externalId;
    upsertExternalArtistId(db, {
      artistId: artist.id, provider: activeProvider.name,
      externalArtistId: match.externalId, matchedName: match.name, timestamp: ts,
    });
    if (options.cooldownMs > 0) await options.sleepFn(options.cooldownMs);
  }

  const recent = await activeProvider.getArtistRecentReleases(externalArtistId, options.windowCutoffIso);
  if (options.cacheCatalogAlbums && recent.length > 0 && activeProvider.name === "tidal") {
    const prefixedArtistId = externalArtistId.startsWith("td:") ? externalArtistId : `td:${externalArtistId}`;
    upsertCatalogAlbumsFromProvider(
      db, prefixedArtistId, artist.name,
      recent.map((rel) => ({
        externalId: rel.externalId.startsWith("td:") ? rel.externalId : `td:${rel.externalId}`,
        title: rel.title, artist: artist.name,
        albumType: rel.releaseType === "album" ? "album" : rel.releaseType === "ep" ? "ep" : "single",
        year: rel.releaseDate ? parseInt(rel.releaseDate.slice(0, 4), 10) || undefined : undefined,
        releaseDate: rel.releaseDate, image: rel.coverUrl, totalTracks: rel.trackCount,
      })),
    );
  }

  let insertedReleases = 0;
  if (recent.length > 0) {
    const existingAlbums = listArtistAlbumTitles(db, artist.id).map((title) => ({
      raw: title.toLowerCase().trim(), norm: normalizeReleaseTitle(title),
    }));
    for (const rel of recent) {
      if (releaseExists(db, activeProvider.name, rel.externalId)) continue;
      const normTitle = normalizeReleaseTitle(rel.title);
      const rawTitle = rel.title.toLowerCase().trim();
      if (existingAlbums.some((a) => a.raw === rawTitle || (normTitle && a.norm === normTitle))) continue;
      if (options.cooldownMs > 0) await options.sleepFn(options.cooldownMs);
      const tracks = await activeProvider.getReleaseTracks(rel.externalId);
      if (!tracks.length) continue;

      insertReleaseWithTracks(db, {
        artistId: artist.id, provider: activeProvider.name,
        release: {
          externalId: rel.externalId, title: rel.title, normalizedTitle: normTitle || rawTitle,
          releaseType: rel.releaseType, releaseDate: rel.releaseDate, coverUrl: rel.coverUrl,
        },
        tracks,
      });
      insertedReleases++;
    }
  }

  const checkedAt = nowSeconds();
  touchExternalArtistLastChecked(db, artist.id, activeProvider.name, checkedAt);
  return { insertedReleases, checkedAt };
}

export async function syncReleases(db: Database.Database, deps: ReleaseSyncDeps = {}): Promise<ReleaseSyncSummary> {
  if (isSyncRunning) throw new Error("RELEASE_SYNC_IN_PROGRESS");

  const provider = deps.provider ?? getReleaseProvider();
  const sleepFn = deps.sleep ?? defaultSleep;
  isSyncRunning = true;
  const summary: ReleaseSyncSummary = {
    provider: provider.name, checkedArtists: 0, insertedReleases: 0,
    reconciledReleases: 0, purgedReleases: 0, errors: 0,
  };

  try {
    summary.purgedReleases = purgeExpiredReleases(db);
    summary.reconciledReleases = reconcileReleasesWithLibrary(db);
    if (!config.releasesEnabled || provider.name === "none") return summary;

    const windowCutoffIso = deps.windowCutoffIso ?? isoDateDaysAgo(config.releasesWindowDays);
    const artists = listSavedArtistsForReleaseSync(db, provider.name);
    const checkOneArtist = async (artist: ReleaseSyncArtistRow) => {
      const res = await syncArtistReleasesWithProvider(db, artist, provider, {
        windowCutoffIso, saveNegativeMatch: true, cooldownMs: RELEASE_REQUEST_COOLDOWN_MS,
        cacheCatalogAlbums: false, sleepFn,
      });
      summary.insertedReleases += res.insertedReleases;
    };

    for (const artist of artists) {
      summary.checkedArtists++;
      try {
        await checkOneArtist(artist);
      } catch (err: any) {
        const retryAfterSec = getRateLimitRetryAfterSec(err);
        if (retryAfterSec !== null) {
          if (retryAfterSec <= 30) {
            console.warn(`[releases] Rate limit curto (${retryAfterSec}s) em "${artist.name}", aguardando e retentando 1x...`);
            await sleepFn((retryAfterSec + 1) * 1000);
            try {
              await checkOneArtist(artist);
              await sleepFn(config.releasesArtistDelayMs);
              continue;
            } catch (retryErr: any) {
              summary.errors++;
              summary.abortedByRateLimit = true;
              console.warn(`[releases] Retentativa em "${artist.name}" falhou (${retryErr?.message || retryErr}); encerrando ciclo.`);
              break;
            }
          }
          summary.errors++;
          summary.abortedByRateLimit = true;
          console.warn(`[releases] Rate limit longo (${retryAfterSec}s) em "${artist.name}"; encerrando ciclo imediatamente.`);
          break;
        }
        summary.errors++;
        console.warn(`[releases] Erro ao verificar artista "${artist.name}":`, err?.message || String(err));
      }
      await sleepFn(config.releasesArtistDelayMs);
    }

    console.log("[releases] Sync concluído:", summary);
    return summary;
  } finally {
    isSyncRunning = false;
  }
}

export async function syncSingleArtistReleases(
  db: Database.Database,
  artistId: string,
  deps: ReleaseSyncDeps = {},
): Promise<SingleArtistReleaseSyncResult> {
  const artist = findArtistForReleaseSync(db, artistId);
  if (!artist) throw new Error("ARTIST_NOT_FOUND");
  if (runningArtistSyncs.has(artistId)) throw new Error("ARTIST_SYNC_IN_PROGRESS");

  runningArtistSyncs.add(artistId);
  try {
    const windowCutoffIso = deps.windowCutoffIso ?? isoDateDaysAgo(config.releasesWindowDays);
    const sleepFn = deps.sleep ?? defaultSleep;
    const runWithProvider = async (activeProvider: ReleaseProvider): Promise<SingleArtistReleaseSyncResult> => {
      const res = await syncArtistReleasesWithProvider(db, artist, activeProvider, {
        windowCutoffIso, saveNegativeMatch: false, cooldownMs: 0, cacheCatalogAlbums: true, sleepFn,
      });
      return {
        artistId: artist.id, artistName: artist.name, provider: activeProvider.name,
        insertedReleases: res.insertedReleases, checkedAt: res.checkedAt,
      };
    };

    if (deps.provider) return await runWithProvider(deps.provider);
    const primaryIsTidal = config.releaseProvider === "tidal" && isTidalConfigured();
    if (primaryIsTidal && !isTidalRateLimited()) {
      try {
        return await runWithProvider(new TidalReleaseProvider("interactive"));
      } catch (err) {
        if (getRateLimitRetryAfterSec(err) === null) {
          console.warn(`[releases] Sync manual TIDAL falhou para "${artist.name}", tentando Deezer:`, (err as any)?.message || err);
        }
        return await runWithProvider(new DeezerReleaseProvider());
      }
    }
    return await runWithProvider(new DeezerReleaseProvider());
  } finally {
    runningArtistSyncs.delete(artistId);
  }
}
