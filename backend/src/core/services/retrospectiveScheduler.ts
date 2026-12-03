import Database from 'better-sqlite3';
import { RetrospectiveService } from './retrospectiveService.js';

export class RetrospectiveScheduler {
  private timer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private retrospectiveService: RetrospectiveService;

  constructor(private db: Database.Database) {
    this.retrospectiveService = new RetrospectiveService(db);
  }

  public start(): void {
    // Executa a verificação inicial de catch-up após 5 segundos do boot
    this.startupTimer = setTimeout(() => {
      this.checkAndGeneratePendingRetrospectives().catch(console.error);
      this.compactOldPlays().catch(console.error);
    }, 5000);
    this.startupTimer.unref?.();

    // Configura o timer leve recorrente (a cada 15 minutos)
    this.timer = setInterval(() => {
      this.checkAndGeneratePendingRetrospectives().catch(console.error);
    }, 15 * 60 * 1000);

    this.timer.unref?.();
  }

  public stop(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async checkAndGeneratePendingRetrospectives(): Promise<void> {
    const brtNow = this.getBRTDateParts();
    const users = this.db.prepare(`SELECT id FROM users`).all() as { id: string }[];

    // 1. Verificação do Mês Anterior
    const lastMonthParts = this.getLastMonthParts(brtNow.year, brtNow.month);
    const lastMonthKey = `${lastMonthParts.year}-${lastMonthParts.month.toString().padStart(2, '0')}`;

    const checkStmt = this.db.prepare(`
      SELECT id FROM retrospective_snapshots 
      WHERE user_id = ? AND period_type = ? AND period_key = ?
    `);

    for (const u of users) {
      const exists = checkStmt.get(u.id, 'monthly', lastMonthKey);
      if (!exists) {
        await this.retrospectiveService.generateSnapshot(u.id, 'monthly', lastMonthKey);
      }
    }

    // 2. Verificação do Anual (Se data em BRT >= 1º de Dezembro)
    if (brtNow.month === 12) {
      const annualKey = String(brtNow.year);
      for (const u of users) {
        const exists = checkStmt.get(u.id, 'annual', annualKey);
        if (!exists) {
          await this.retrospectiveService.generateSnapshot(u.id, 'annual', annualKey);
        }
      }
    }
  }

  public async compactOldPlays(): Promise<void> {
    const brtNow = this.getBRTDateParts();

    // A compactação só é executada a partir de 31 de janeiro
    if (brtNow.month === 1 && brtNow.day < 31) return;

    const targetYear = brtNow.year - 1;
    const targetYearStr = String(targetYear);

    const users = this.db.prepare(`SELECT id FROM users`).all() as { id: string }[];

    for (const u of users) {
      // Confirma se a retrospectiva anual do ano alvo já foi consolidada
      const annualSnapshot = this.db
        .prepare(
          `
        SELECT id FROM retrospective_snapshots 
        WHERE user_id = ? AND period_type = 'annual' AND period_key = ?
      `,
        )
        .get(u.id, targetYearStr);

      if (!annualSnapshot) continue;

      const startEpoch = Math.floor(new Date(Date.UTC(targetYear, 0, 1, 3, 0, 0)).getTime() / 1000);
      const endEpoch = Math.floor(
        new Date(Date.UTC(targetYear + 1, 0, 1, 2, 59, 59)).getTime() / 1000,
      );

      const oldPlays = this.db
        .prepare(
          `
        SELECT * FROM plays 
        WHERE user_id = ? AND played_at >= ? AND played_at <= ?
      `,
        )
        .all(u.id, startEpoch, endEpoch) as any[];

      if (oldPlays.length === 0) continue;

      // Agrupa os registros antigos por mês (em BRT)
      const aggregated = new Map<string, any>();

      for (const p of oldPlays) {
        const dateStr = new Date((p.played_at - 3 * 3600) * 1000).toISOString();
        const yearMonth = dateStr.substring(0, 7);
        const trackKey = p.track_id || `${p.track_title}-${p.artist_name}`;

        const key = `${yearMonth}_${trackKey}`;
        const existing = aggregated.get(key) || {
          userId: u.id,
          yearMonth,
          trackKey,
          trackId: p.track_id || null,
          trackTitle: p.track_title,
          artistName: p.artist_name,
          albumTitle: p.album_title,
          albumYear: p.album_year || null,
          playCount: 0,
          totalSeconds: 0,
          completedCount: 0,
        };

        existing.playCount += 1;
        existing.totalSeconds += p.listened_seconds || 0;
        if (p.completed) existing.completedCount += 1;

        aggregated.set(key, existing);
      }

      // Executa a escrita e a remoção em uma única transação atômica
      const insertStmt = this.db.prepare(`
        INSERT INTO play_stats_monthly (
          user_id, year_month, track_key, track_id, track_title, artist_name, album_title, album_year, play_count, total_seconds, completed_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, year_month, track_key) DO UPDATE SET
          play_count = play_count + excluded.play_count,
          total_seconds = total_seconds + excluded.total_seconds,
          completed_count = completed_count + excluded.completed_count
      `);

      const deleteStmt = this.db.prepare(`
        DELETE FROM plays WHERE user_id = ? AND played_at >= ? AND played_at <= ?
      `);

      const transaction = this.db.transaction(() => {
        for (const item of aggregated.values()) {
          insertStmt.run(
            item.userId,
            item.yearMonth,
            item.trackKey,
            item.trackId,
            item.trackTitle,
            item.artistName,
            item.albumTitle,
            item.albumYear,
            item.playCount,
            item.totalSeconds,
            item.completedCount,
          );
        }
        deleteStmt.run(u.id, startEpoch, endEpoch);
      });

      transaction();
    }
  }

  private getBRTDateParts(): { year: number; month: number; day: number; hour: number } {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    });

    const parts = formatter.formatToParts(new Date());
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }

    return {
      year: parseInt(map.year, 10),
      month: parseInt(map.month, 10),
      day: parseInt(map.day, 10),
      hour: parseInt(map.hour, 10),
    };
  }

  private getLastMonthParts(year: number, month: number): { year: number; month: number } {
    if (month === 1) {
      return { year: year - 1, month: 12 };
    }
    return { year, month: month - 1 };
  }
}

export function startRetrospectiveScheduler(db: Database.Database): RetrospectiveScheduler {
  const scheduler = new RetrospectiveScheduler(db);
  scheduler.start();
  return scheduler;
}
