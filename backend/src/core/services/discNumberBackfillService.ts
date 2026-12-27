import { getDb } from "../../infrastructure/database/client.js";
import { readAudioDiscNumberFromFile } from "./discNumber.js";
import { hydrateAlbumTracklist } from "./albumHydrationService.js";

const BACKFILL_KEY = "backfill_disc_number_v3";
let backfillRunning = false;

export async function runDiscNumberBackfill(opts?: {
  force?: boolean;
}): Promise<{
  processedAlbums: number;
  updatedTracks: number;
  insertedTracks: number;
}> {
  if (backfillRunning) {
    return { processedAlbums: 0, updatedTracks: 0, insertedTracks: 0 };
  }
  backfillRunning = true;
  let processedAlbums = 0;
  let updatedTracks = 0;
  let insertedTracks = 0;

  try {
    const db = getDb();
    if (!opts?.force) {
      const done = db
        .prepare("SELECT 1 FROM __migrations WHERE name = ?")
        .get(BACKFILL_KEY);
      if (done) {
        return { processedAlbums: 0, updatedTracks: 0, insertedTracks: 0 };
      }
    }

    // Prioridade 1: álbuns com colisão de track_number ou faixas com track_number NULL
    const priority1 = db
      .prepare(
        `SELECT DISTINCT album_id
         FROM tracks
         WHERE track_number IS NOT NULL
         GROUP BY album_id, track_number
         HAVING COUNT(*) > 1
         UNION
         SELECT DISTINCT album_id
         FROM tracks
         WHERE track_number IS NULL`,
      )
      .all() as Array<{ album_id: string }>;

    // Prioridade 2: álbuns com apenas disc_number = 1, incompletos (<= 2 faixas), sem faixas hidratadas ou sem ano
    const priority2 = db
      .prepare(
        `SELECT al.id AS album_id
         FROM albums al
         JOIN tracks t ON t.album_id = al.id
         WHERE al.title NOT IN ('Unknown', 'Single')
         GROUP BY al.id
         HAVING MAX(COALESCE(t.disc_number, 1)) = 1
             OR COUNT(*) <= 2
             OR SUM(CASE WHEN t.file_path IS NULL THEN 1 ELSE 0 END) = 0
             OR al.year IS NULL`,
      )
      .all() as Array<{ album_id: string }>;

    const seen = new Set<string>();
    const candidateIds: string[] = [];
    for (const row of [...priority1, ...priority2]) {
      if (!seen.has(row.album_id)) {
        seen.add(row.album_id);
        candidateIds.push(row.album_id);
      }
    }

    for (const albumId of candidateIds) {
      try {
        const album = db
          .prepare(
            `SELECT al.id, al.title, al.cover_path, al.year, al.origin, ar.name AS artist_name
             FROM albums al
             JOIN artists ar ON ar.id = al.artist_id
             WHERE al.id = ?`,
          )
          .get(albumId) as
          | {
              id: string;
              title: string;
              cover_path: string | null;
              year: number | null;
              origin: "library" | "radio";
              artist_name: string;
            }
          | undefined;
        if (!album) continue;

        // Camada 1: leitura de tags locais (zero rede)
        const localTracks = db
          .prepare(
            "SELECT id, file_path, disc_number FROM tracks WHERE album_id = ? AND file_path IS NOT NULL",
          )
          .all(albumId) as Array<{
          id: string;
          file_path: string;
          disc_number: number | null;
        }>;

        const tagUpdates: Array<{ id: string; disc: number }> = [];
        for (const t of localTracks) {
          const disc = await readAudioDiscNumberFromFile(t.file_path);
          if (disc && disc > 1 && disc !== (t.disc_number ?? 1)) {
            tagUpdates.push({ id: t.id, disc });
          }
        }
        if (tagUpdates.length > 0) {
          db.transaction(() => {
            const stmt = db.prepare(
              "UPDATE tracks SET disc_number = ? WHERE id = ? AND COALESCE(disc_number, 1) <= 1",
            );
            for (const u of tagUpdates) {
              const res = stmt.run(u.disc, u.id);
              updatedTracks += res.changes;
            }
          })();
        }

        // Camada 2: provedor externo se ainda há colisão ou tracklist incompleta
        const hasCollision = Boolean(
          db
            .prepare(
              `SELECT 1 FROM tracks
               WHERE album_id = ? AND track_number IS NOT NULL
               GROUP BY disc_number, track_number
               HAVING COUNT(*) > 1
               LIMIT 1`,
            )
            .get(albumId),
        );
        const hasNullTrackNumber = Boolean(
          db
            .prepare(
              "SELECT 1 FROM tracks WHERE album_id = ? AND track_number IS NULL LIMIT 1",
            )
            .get(albumId),
        );
        const trackCountRow = db
          .prepare(
            `SELECT COUNT(*) AS cnt,
                    SUM(CASE WHEN file_path IS NULL THEN 1 ELSE 0 END) AS unhydrated_cnt
             FROM tracks WHERE album_id = ?`,
          )
          .get(albumId) as { cnt: number; unhydrated_cnt: number };
        const hasNoHydratedTracks = (trackCountRow.unhydrated_cnt ?? 0) === 0;

        if (
          (hasCollision ||
            hasNullTrackNumber ||
            hasNoHydratedTracks ||
            !album.year ||
            trackCountRow.cnt <= 2) &&
          album.title &&
          album.title !== "Unknown" &&
          album.title !== "Single"
        ) {
          const res = await hydrateAlbumTracklist(db, {
            albumId: album.id,
            albumTitle: album.title,
            artistName: album.artist_name,
            albumCoverUrl: album.cover_path,
            entityOrigin: album.origin || "library",
            preferDeezer: true,
          });
          updatedTracks += res.updated;
          insertedTracks += res.inserted;
          // Rate-limit gentil entre consultas externas
          await new Promise((r) => setTimeout(r, 800));
        }

        processedAlbums++;
      } catch (err: any) {
        console.warn(
          `[backfill] Erro no álbum ${albumId}:`,
          err?.message || err,
        );
      }
    }

    db.prepare(
      "INSERT OR IGNORE INTO __migrations (name, applied_at) VALUES (?, strftime('%s','now'))",
    ).run(BACKFILL_KEY);

    if (updatedTracks > 0 || insertedTracks > 0) {
      console.log(
        `[backfill] Concluído: ${processedAlbums} álbuns, ${updatedTracks} faixas atualizadas, ${insertedTracks} faixas hidratadas.`,
      );
    }
    return { processedAlbums, updatedTracks, insertedTracks };
  } finally {
    backfillRunning = false;
  }
}

export function scheduleDiscNumberBackfill(): void {
  const timer = setTimeout(() => {
    runDiscNumberBackfill().catch((err) => {
      console.warn(
        "[backfill] Erro no backfill de disc_number:",
        err?.message || err,
      );
    });
  }, 5000);
  timer.unref?.();
}
