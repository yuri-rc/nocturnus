import { getDb } from "../../infrastructure/database/client.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";
import type { StorageAdapter } from "../contracts/storage.js";

const RADIO_GC_STARTUP_DELAY_MS = 2 * 60 * 1000; // 2 min após boot
const RADIO_GC_INTERVAL_MS = 6 * 60 * 60 * 1000; // a cada 6 horas

let startupTimer: NodeJS.Timeout | null = null;
let intervalTimer: NodeJS.Timeout | null = null;
let isGcRunning = false;

function hasWeeklyDiscoveryTracksTable(): boolean {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'weekly_discovery_tracks'",
    )
    .get();
  return Boolean(row);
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

    // Proteção opcional para SPEC-28 (weekly_discovery_tracks) caso já exista no banco
    const weeklyClause = hasWeeklyDiscoveryTracksTable()
      ? "AND t.id NOT IN (SELECT track_id FROM weekly_discovery_tracks WHERE track_id IS NOT NULL)"
      : "";

    // 1. Identificar faixas com origin = 'radio' sem vínculo ativo com NENHUM usuário
    const orphanTracks = db
      .prepare(
        `SELECT t.id, t.file_path, t.album_id, al.artist_id
         FROM tracks t
         LEFT JOIN albums al ON al.id = t.album_id
         WHERE t.origin = 'radio'
           AND t.id NOT IN (SELECT track_id FROM artist_radio_tracks WHERE track_id IS NOT NULL)
           AND t.id NOT IN (SELECT track_id FROM favorites)
           AND t.id NOT IN (SELECT track_id FROM playlist_tracks)
           ${weeklyClause}`,
      )
      .all() as Array<{
      id: string;
      file_path: string | null;
      album_id: string | null;
      artist_id: string | null;
    }>;

    for (const track of orphanTracks) {
      // Remove arquivo físico estritamente via StorageAdapter
      if (track.file_path) {
        try {
          await storageAdapter.deleteTrack(track.file_path);
        } catch (err: any) {
          console.warn(
            `[radio-gc] Aviso ao remover arquivo ${track.file_path}:`,
            err?.message || err,
          );
        }
      }

      // Preserva histórico de execuções em plays (ON DELETE SET NULL + desvinculação explícita)
      db.prepare("UPDATE plays SET track_id = NULL WHERE track_id = ?").run(track.id);
      db.prepare("DELETE FROM tracks WHERE id = ? AND origin = 'radio'").run(track.id);
      deletedTracks++;

      // Limpa álbuns 'radio' que ficaram sem nenhuma faixa
      if (track.album_id) {
        const remainingInAlbum = db
          .prepare("SELECT COUNT(*) AS count FROM tracks WHERE album_id = ?")
          .get(track.album_id) as { count: number };
        if (remainingInAlbum.count === 0) {
          const r = db
            .prepare("DELETE FROM albums WHERE id = ? AND origin = 'radio'")
            .run(track.album_id);
          deletedAlbums += r.changes;
        }
      }

      // Limpa artistas 'radio' que ficaram sem nenhuma faixa e sem álbuns
      if (track.artist_id) {
        const remainingInArtist = db
          .prepare(
            `SELECT COUNT(*) AS count
             FROM tracks t
             JOIN albums al ON al.id = t.album_id
             WHERE al.artist_id = ?`,
          )
          .get(track.artist_id) as { count: number };
        const remainingAlbums = db
          .prepare("SELECT COUNT(*) AS count FROM albums WHERE artist_id = ?")
          .get(track.artist_id) as { count: number };
        if (remainingInArtist.count === 0 && remainingAlbums.count === 0) {
          const r = db
            .prepare("DELETE FROM artists WHERE id = ? AND origin = 'radio'")
            .run(track.artist_id);
          deletedArtists += r.changes;
        }
      }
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
