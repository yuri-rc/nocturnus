import { getDb } from "../../infrastructure/database/client.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";
import type { StorageAdapter } from "../contracts/storage.js";

const RADIO_GC_STARTUP_DELAY_MS = 2 * 60 * 1000; // 2 min após boot
const RADIO_GC_INTERVAL_MS = 6 * 60 * 60 * 1000; // a cada 6 horas

let startupTimer: NodeJS.Timeout | null = null;
let intervalTimer: NodeJS.Timeout | null = null;
let isGcRunning = false;

function hasTable(db: ReturnType<typeof getDb>, tableName: string): boolean {
  const row = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
    )
    .get(tableName);
  return Boolean(row);
}

function hasWeeklyDiscoveryTracksTable(): boolean {
  return hasTable(getDb(), "weekly_discovery_tracks");
}

export async function runRadioGarbageCollector(
  storageAdapter: StorageAdapter = getStorageAdapter(),
): Promise<{ deletedTracks: number; deletedAlbums: number; deletedArtists: number }> {
  if (isGcRunning) {
    return { deletedTracks: 0, deletedAlbums: 0, deletedArtists: 0 };
  }
  isGcRunning = true;

  let deletedTracks = 0;
  let deletedAlbums = 0;
  let deletedArtists = 0;

  try {
    const db = getDb();

    // Proteção opcional para SPEC-28 (weekly_discovery_tracks) e SPEC-37 (user_saved_albums / user_saved_artists)
    const weeklyClause = hasWeeklyDiscoveryTracksTable()
      ? "AND t.id NOT IN (SELECT track_id FROM weekly_discovery_tracks WHERE track_id IS NOT NULL)"
      : "";
    const savedAlbumsClause = hasTable(db, "user_saved_albums")
      ? "AND (t.album_id IS NULL OR t.album_id NOT IN (SELECT album_id FROM user_saved_albums))"
      : "";
    const savedArtistsClause = hasTable(db, "user_saved_artists")
      ? "AND (al.artist_id IS NULL OR al.artist_id NOT IN (SELECT artist_id FROM user_saved_artists))"
      : "";

    // 1. Identificar faixas com origin = 'radio' e áudio baixado sem vínculo ativo com NENHUM usuário
    const orphanTracks = db
      .prepare(
        `SELECT t.id, t.file_path, t.album_id, al.artist_id
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         WHERE t.origin = 'radio'
           AND t.file_path IS NOT NULL
           AND t.id NOT IN (SELECT track_id FROM artist_radio_tracks WHERE track_id IS NOT NULL)
           AND t.id NOT IN (SELECT track_id FROM favorites)
           AND t.id NOT IN (SELECT track_id FROM playlist_tracks)
           ${weeklyClause}
           ${savedAlbumsClause}
           ${savedArtistsClause}`,
      )
      .all() as Array<{
      id: string;
      file_path: string | null;
      album_id: string | null;
      artist_id: string | null;
    }>;

    for (const track of orphanTracks) {
      // Remove arquivo físico estritamente via StorageAdapter (se nenhuma outra faixa apontar para ele)
      if (track.file_path) {
        const refRow = db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM tracks WHERE file_path = ? AND id != ?",
          )
          .get(track.file_path, track.id) as { cnt: number };
        if ((refRow?.cnt ?? 0) === 0) {
          try {
            await storageAdapter.deleteTrack(track.file_path);
          } catch (err: any) {
            console.warn(
              `[radio-gc] Aviso ao remover arquivo ${track.file_path}:`,
              err?.message || err,
            );
          }
        }
      }

      // Preserva histórico de execuções e registro da faixa na tracklist (file_path = NULL)
      db.prepare("UPDATE tracks SET file_path = NULL WHERE id = ? AND origin = 'radio'").run(
        track.id,
      );
      deletedTracks++;
    }

    if (deletedTracks > 0 || deletedAlbums > 0 || deletedArtists > 0) {
      console.log(
        `[radio-gc] Limpeza concluída: ${deletedTracks} faixas, ${deletedAlbums} álbuns, ${deletedArtists} artistas removidos.`,
      );
    }

    return { deletedTracks, deletedAlbums, deletedArtists };
  } finally {
    isGcRunning = false;
  }
}

export function startRadioGcScheduler(): void {
  stopRadioGcScheduler();

  startupTimer = setTimeout(() => {
    runRadioGarbageCollector().catch((err) => {
      console.error("[radio-gc] Erro no GC inicial:", err);
    });
  }, RADIO_GC_STARTUP_DELAY_MS);
  startupTimer.unref?.();

  intervalTimer = setInterval(() => {
    runRadioGarbageCollector().catch((err) => {
      console.error("[radio-gc] Erro no GC agendado:", err);
    });
  }, RADIO_GC_INTERVAL_MS);
  intervalTimer.unref?.();

  console.log("[radio-gc] Scheduler ativo (intervalo=6h).");
}

export function stopRadioGcScheduler(): void {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (intervalTimer) {
    clearInterval(intervalTimer);
    intervalTimer = null;
  }
}
