import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import {
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import { getReleaseProvider } from "../../infrastructure/releases/index.js";
import { upsertCatalogAlbumsFromProvider } from "./persistentCatalogService.js";
import { TidalReleaseProvider } from "../../infrastructure/releases/tidalReleaseProvider.js";
import { DeezerReleaseProvider } from "../../infrastructure/releases/deezerReleaseProvider.js";
import {
  isTidalConfigured,
  isTidalRateLimited,
  TidalRateLimitError,
} from "../../infrastructure/providers/tidal.js";
import type { ReleaseProvider } from "../contracts/releaseProvider.js";

export interface ReleaseSyncSummary {
  provider: string;
  checkedArtists: number;
  insertedReleases: number;
  reconciledReleases: number;
  purgedReleases: number;
  errors: number;
  abortedByRateLimit?: boolean;
}

export interface SingleArtistReleaseSyncResult {
  artistId: string;
  artistName: string;
  provider: string;
  insertedReleases: number;
  checkedAt: number;
}

let isSyncRunning = false;
const runningArtistSyncs = new Set<string>();

export function isReleaseSyncRunning(): boolean {
  return isSyncRunning;
}

export function isArtistReleaseSyncRunning(artistId: string): boolean {
  return runningArtistSyncs.has(artistId);
}

export function normalizeReleaseTitle(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(
      /\s*[\(\[]\s*(deluxe|explicit|clean|remaster(?:ed)?|expanded|bonus(?:\s+track)?|special|anniversary|collector'?s?)[^\)\]]*[\)\]]/gi,
      "",
    )
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isoDateDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

const RELEASE_REQUEST_COOLDOWN_MS = 1200;

function getRateLimitRetryAfterSec(err: unknown): number | null {
  if (err instanceof TidalRateLimitError) {
    return err.retryAfterSec;
  }
  const msg = String((err as any)?.message || err || "");
  if (msg.includes("429")) {
    return 60;
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function purgeExpiredReleases(db: Database.Database): number {
  const retentionCutoff = isoDateDaysAgo(config.releasesRetentionDays);
  const res = db
    .prepare(
      `DELETE FROM releases
       WHERE release_date < ?
         AND status != 'downloading'`,
    )
    .run(retentionCutoff);
  return res.changes;
}

export function reconcileReleasesWithLibrary(db: Database.Database): number {
  const pendingReleases = db
    .prepare(
      `SELECT id, artist_id, title, normalized_title
       FROM releases
       WHERE status IN ('new', 'downloading')`,
    )
    .all() as Array<{
    id: string;
    artist_id: string;
    title: string;
    normalized_title: string;
  }>;

  if (!pendingReleases.length) return 0;

  const albumsByArtistStmt = db.prepare(
    `SELECT al.id, al.title, COUNT(t.id) AS track_count
     FROM albums al
     JOIN tracks t ON t.album_id = al.id AND t.file_path IS NOT NULL
     WHERE al.artist_id = ?
     GROUP BY al.id
     HAVING COUNT(t.id) > 0`,
  );
  const activeJobsStmt = db.prepare(
    `SELECT COUNT(*) AS cnt
     FROM jobs
     WHERE type = 'download'
       AND status IN ('pending', 'running')
       AND json_extract(payload, '$.releaseId') = ?`,
  );
  const markDownloadedStmt = db.prepare(
    `UPDATE releases
     SET status = 'downloaded', downloaded_album_id = ?, updated_at = ?
     WHERE id = ?`,
  );

  let reconciled = 0;
  const now = nowSeconds();

  for (const rel of pendingReleases) {
    const activeJobs = (activeJobsStmt.get(rel.id) as any)?.cnt || 0;
    if (activeJobs > 0) continue;

    const artistAlbums = albumsByArtistStmt.all(rel.artist_id) as Array<{
      id: string;
      title: string;
      track_count: number;
    }>;

    const match = artistAlbums.find(
      (al) =>
        al.title.toLowerCase().trim() === rel.title.toLowerCase().trim() ||
        normalizeReleaseTitle(al.title) === rel.normalized_title,
    );

    if (match) {
      markDownloadedStmt.run(match.id, now, rel.id);
      reconciled++;
    }
  }

  return reconciled;
}

export function reconcileReleaseAfterTrackDownload(
  db: Database.Database,
  releaseId: string | undefined,
  albumId: string | undefined,
  completedJobId?: string,
): void {
  if (!releaseId || !albumId) return;

  const rel = db
    .prepare(`SELECT id, track_count, status FROM releases WHERE id = ?`)
    .get(releaseId) as
    | { id: string; track_count: number; status: string }
    | undefined;
  if (!rel || rel.status === "downloaded") return;

  const activeJobs =
    (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM jobs
           WHERE type = 'download'
             AND status IN ('pending', 'running')
             AND (? IS NULL OR id != ?)
             AND json_extract(payload, '$.releaseId') = ?`,
        )
        .get(completedJobId ?? null, completedJobId ?? null, releaseId) as any
    )?.cnt || 0;

  if (activeJobs > 0) return;

  const albumTracksCount =
    (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM tracks
           WHERE album_id = ? AND file_path IS NOT NULL`,
        )
        .get(albumId) as any
    )?.cnt || 0;

  if (albumTracksCount >= Math.max(1, rel.track_count)) {
    db.prepare(
      `UPDATE releases
       SET status = 'downloaded', downloaded_album_id = ?, updated_at = ?
       WHERE id = ?`,
    ).run(albumId, nowSeconds(), releaseId);
  }
}

export async function syncReleases(
  db: Database.Database,
): Promise<ReleaseSyncSummary> {
  if (isSyncRunning) {
    throw new Error("RELEASE_SYNC_IN_PROGRESS");
  }

  const provider = getReleaseProvider();
  isSyncRunning = true;

  const summary: ReleaseSyncSummary = {
    provider: provider.name,
    checkedArtists: 0,
    insertedReleases: 0,
    reconciledReleases: 0,
    purgedReleases: 0,
    errors: 0,
  };

  try {
    summary.purgedReleases = purgeExpiredReleases(db);
    summary.reconciledReleases = reconcileReleasesWithLibrary(db);

    if (!config.releasesEnabled || provider.name === "none") {
      return summary;
    }

    const windowCutoffIso = isoDateDaysAgo(config.releasesWindowDays);

    const artists = db
      .prepare(
        `SELECT DISTINCT a.id, a.name
         FROM artists a
         JOIN user_saved_artists usa ON usa.artist_id = a.id
         LEFT JOIN artist_external_ids aei
           ON aei.artist_id = a.id AND aei.provider = ?
         ORDER BY COALESCE(aei.last_checked_at, 0) ASC, a.name ASC`,
      )
      .all(provider.name) as Array<{
      id: string;
      name: string;
    }>;

    const getCachedExtStmt = db.prepare(
      `SELECT external_artist_id
       FROM artist_external_ids
       WHERE artist_id = ? AND provider = ?`,
    );
    const saveExtStmt = db.prepare(
      `INSERT INTO artist_external_ids (artist_id, provider, external_artist_id, matched_name, updated_at, last_checked_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(artist_id, provider) DO UPDATE SET
         external_artist_id = excluded.external_artist_id,
         matched_name = excluded.matched_name,
         updated_at = excluded.updated_at,
         last_checked_at = excluded.last_checked_at`,
    );
    const touchLastCheckedStmt = db.prepare(
      `UPDATE artist_external_ids
       SET last_checked_at = ?
       WHERE artist_id = ? AND provider = ?`,
    );
    const existsReleaseStmt = db.prepare(
      `SELECT id FROM releases WHERE provider = ? AND external_id = ?`,
    );
    const artistAlbumsStmt = db.prepare(
      `SELECT title FROM albums WHERE artist_id = ?`,
    );
    const insertReleaseStmt = db.prepare(
      `INSERT INTO releases (
         id, artist_id, provider, external_id, title, normalized_title,
         release_type, release_date, cover_url, track_count, status,
         detected_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
    );
    const insertTrackStmt = db.prepare(
      `INSERT INTO release_tracks (
         id, release_id, track_number, title, artist_name, duration, isrc, external_track_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const persistReleaseTx = db.transaction(
      (
        artistId: string,
        rel: {
          externalId: string;
          title: string;
          normalizedTitle: string;
          releaseType: "album" | "ep" | "single";
          releaseDate: string;
          coverUrl?: string;
        },
        tracks: Array<{
          trackNumber: number;
          title: string;
          artistName?: string;
          duration?: number;
          isrc?: string;
          externalTrackId?: string;
        }>,
      ) => {
        const releaseId = generateId();
        const now = nowSeconds();
        insertReleaseStmt.run(
          releaseId,
          artistId,
          provider.name,
          rel.externalId,
          rel.title,
          rel.normalizedTitle,
          rel.releaseType,
          rel.releaseDate,
          rel.coverUrl || null,
          tracks.length,
          now,
          now,
        );
        for (const tr of tracks) {
          insertTrackStmt.run(
            generateId(),
            releaseId,
            tr.trackNumber,
            tr.title,
            tr.artistName || null,
            tr.duration ?? null,
            tr.isrc || null,
            tr.externalTrackId || null,
          );
        }
      },
    );

    const checkOneArtist = async (artist: { id: string; name: string }) => {
      let extRow = getCachedExtStmt.get(artist.id, provider.name) as
        | { external_artist_id: string }
        | undefined;

      let externalArtistId = extRow?.external_artist_id || "";
      if (!externalArtistId) {
        const match = await provider.resolveArtist(artist.name);
        const ts = nowSeconds();
        if (!match) {
          saveExtStmt.run(artist.id, provider.name, "", artist.name, ts, ts);
          return;
        }
        externalArtistId = match.externalId;
        saveExtStmt.run(
          artist.id,
          provider.name,
          match.externalId,
          match.name,
          ts,
          ts,
        );
        await sleep(RELEASE_REQUEST_COOLDOWN_MS);
      }

      const recent = await provider.getArtistRecentReleases(
        externalArtistId,
        windowCutoffIso,
      );

      if (recent.length > 0) {
        const existingAlbums = (
          artistAlbumsStmt.all(artist.id) as Array<{ title: string }>
        ).map((a) => ({
          raw: a.title.toLowerCase().trim(),
          norm: normalizeReleaseTitle(a.title),
        }));

        for (const rel of recent) {
          if (existsReleaseStmt.get(provider.name, rel.externalId)) {
            continue;
          }
          const normTitle = normalizeReleaseTitle(rel.title);
          const rawTitle = rel.title.toLowerCase().trim();
          const alreadyOwned = existingAlbums.some(
            (a) => a.raw === rawTitle || (normTitle && a.norm === normTitle),
          );
          if (alreadyOwned) continue;

          await sleep(RELEASE_REQUEST_COOLDOWN_MS);
          const tracks = await provider.getReleaseTracks(rel.externalId);
          if (!tracks.length) continue;

          persistReleaseTx(
            artist.id,
            {
              externalId: rel.externalId,
              title: rel.title,
              normalizedTitle: normTitle || rawTitle,
              releaseType: rel.releaseType,
              releaseDate: rel.releaseDate,
              coverUrl: rel.coverUrl,
            },
            tracks,
          );
          summary.insertedReleases++;
        }
      }

      touchLastCheckedStmt.run(nowSeconds(), artist.id, provider.name);
    };

    for (const artist of artists) {
      summary.checkedArtists++;
      try {
        await checkOneArtist(artist);
      } catch (err: any) {
        const retryAfterSec = getRateLimitRetryAfterSec(err);
        if (retryAfterSec !== null) {
          if (retryAfterSec <= 30) {
            console.warn(
              `[releases] Rate limit curto (${retryAfterSec}s) em "${artist.name}", aguardando e retentando 1x...`,
            );
            await sleep((retryAfterSec + 1) * 1000);
            try {
              await checkOneArtist(artist);
              await sleep(config.releasesArtistDelayMs);
              continue;
            } catch (retryErr: any) {
              summary.errors++;
              summary.abortedByRateLimit = true;
              console.warn(
                `[releases] Retentativa em "${artist.name}" falhou (${retryErr?.message || retryErr}); encerrando ciclo para preservar cota.`,
              );
              break;
            }
          } else {
            summary.errors++;
            summary.abortedByRateLimit = true;
            console.warn(
              `[releases] Rate limit longo (${retryAfterSec}s) em "${artist.name}"; encerrando ciclo imediatamente.`,
            );
            break;
          }
        }
        summary.errors++;
        const msg = err?.message || String(err);
        console.warn(`[releases] Erro ao verificar artista "${artist.name}":`, msg);
      }

      await sleep(config.releasesArtistDelayMs);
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
): Promise<SingleArtistReleaseSyncResult> {
  const artist = db
    .prepare(`SELECT id, name FROM artists WHERE id = ?`)
    .get(artistId) as { id: string; name: string } | undefined;
  if (!artist) {
    throw new Error("ARTIST_NOT_FOUND");
  }
  if (runningArtistSyncs.has(artistId)) {
    throw new Error("ARTIST_SYNC_IN_PROGRESS");
  }

  runningArtistSyncs.add(artistId);
  try {
    const windowCutoffIso = isoDateDaysAgo(config.releasesWindowDays);
    const primaryIsTidal =
      config.releaseProvider === "tidal" && isTidalConfigured();

    const runWithProvider = async (
      activeProvider: ReleaseProvider,
    ): Promise<SingleArtistReleaseSyncResult> => {
      const extRow = db
        .prepare(
          `SELECT external_artist_id FROM artist_external_ids WHERE artist_id = ? AND provider = ?`,
        )
        .get(artist.id, activeProvider.name) as
        | { external_artist_id: string }
        | undefined;

      let externalArtistId = extRow?.external_artist_id;
      const now = nowSeconds();
      if (!externalArtistId) {
        const match = await activeProvider.resolveArtist(artist.name);
        if (!match) {
          return {
            artistId: artist.id,
            artistName: artist.name,
            provider: activeProvider.name,
            insertedReleases: 0,
            checkedAt: now,
          };
        }
        externalArtistId = match.externalId;
        db.prepare(
          `INSERT INTO artist_external_ids (artist_id, provider, external_artist_id, matched_name, updated_at, last_checked_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(artist_id, provider) DO UPDATE SET
             external_artist_id = excluded.external_artist_id,
             matched_name = excluded.matched_name,
             updated_at = excluded.updated_at,
             last_checked_at = excluded.last_checked_at`,
        ).run(
          artist.id,
          activeProvider.name,
          match.externalId,
          match.name,
          now,
          now,
        );
      }

      const recent = await activeProvider.getArtistRecentReleases(
        externalArtistId,
        windowCutoffIso,
      );

      if (recent.length > 0 && activeProvider.name === "tidal") {
        const prefixedArtistId = externalArtistId.startsWith("td:")
          ? externalArtistId
          : `td:${externalArtistId}`;
        upsertCatalogAlbumsFromProvider(
          db,
          prefixedArtistId,
          artist.name,
          recent.map((rel) => ({
            externalId: rel.externalId.startsWith("td:")
              ? rel.externalId
              : `td:${rel.externalId}`,
            title: rel.title,
            artist: artist.name,
            albumType: rel.releaseType === "album" ? "album" : rel.releaseType === "ep" ? "ep" : "single",
            year: rel.releaseDate
              ? parseInt(rel.releaseDate.slice(0, 4), 10) || undefined
              : undefined,
            releaseDate: rel.releaseDate,
            image: rel.coverUrl,
            totalTracks: rel.trackCount,
          })),
        );
      }

      let insertedReleases = 0;
      if (recent.length > 0) {
        const existingAlbums = (
          db
            .prepare(`SELECT title FROM albums WHERE artist_id = ?`)
            .all(artist.id) as Array<{ title: string }>
        ).map((a) => ({
          raw: a.title.toLowerCase().trim(),
          norm: normalizeReleaseTitle(a.title),
        }));

        const existsReleaseStmt = db.prepare(
          `SELECT id FROM releases WHERE provider = ? AND external_id = ?`,
        );
        const insertReleaseStmt = db.prepare(
          `INSERT INTO releases (
             id, artist_id, provider, external_id, title, normalized_title,
             release_type, release_date, cover_url, track_count, status,
             detected_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
        );
        const insertTrackStmt = db.prepare(
          `INSERT INTO release_tracks (
             id, release_id, track_number, title, artist_name, duration, isrc, external_track_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        );

        for (const rel of recent) {
          if (existsReleaseStmt.get(activeProvider.name, rel.externalId)) {
            continue;
          }
          const normTitle = normalizeReleaseTitle(rel.title);
          const rawTitle = rel.title.toLowerCase().trim();
          const alreadyOwned = existingAlbums.some(
            (a) => a.raw === rawTitle || (normTitle && a.norm === normTitle),
          );
          if (alreadyOwned) continue;

          const tracks = await activeProvider.getReleaseTracks(rel.externalId);
          if (!tracks.length) continue;

          const tx = db.transaction(() => {
            const releaseId = generateId();
            const ts = nowSeconds();
            insertReleaseStmt.run(
              releaseId,
              artist.id,
              activeProvider.name,
              rel.externalId,
              rel.title,
              normTitle || rawTitle,
              rel.releaseType,
              rel.releaseDate,
              rel.coverUrl || null,
              tracks.length,
              ts,
              ts,
            );
            for (const tr of tracks) {
              insertTrackStmt.run(
                generateId(),
                releaseId,
                tr.trackNumber,
                tr.title,
                tr.artistName || null,
                tr.duration ?? null,
                tr.isrc || null,
                tr.externalTrackId || null,
              );
            }
          });
          tx();
          insertedReleases++;
        }
      }

      const checkedAt = nowSeconds();
      db.prepare(
        `UPDATE artist_external_ids SET last_checked_at = ? WHERE artist_id = ? AND provider = ?`,
      ).run(checkedAt, artist.id, activeProvider.name);

      return {
        artistId: artist.id,
        artistName: artist.name,
        provider: activeProvider.name,
        insertedReleases,
        checkedAt,
      };
    };

    if (primaryIsTidal && !isTidalRateLimited()) {
      try {
        return await runWithProvider(new TidalReleaseProvider("interactive"));
      } catch (err) {
        if (getRateLimitRetryAfterSec(err) === null) {
          console.warn(
            `[releases] Sync manual TIDAL falhou para "${artist.name}", tentando Deezer:`,
            (err as any)?.message || err,
          );
        }
        return await runWithProvider(new DeezerReleaseProvider());
      }
    }

    return await runWithProvider(new DeezerReleaseProvider());
  } finally {
    runningArtistSyncs.delete(artistId);
  }
}
