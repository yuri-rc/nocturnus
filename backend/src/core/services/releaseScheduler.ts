import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { nowSeconds } from "../../infrastructure/database/client.js";
import { syncReleases } from "./releaseSyncService.js";

const SCHEDULER_TIMEZONE = "America/Sao_Paulo";
const LAST_DAILY_RUN_KEY = "releases_last_daily_run_brt";
const BOOT_CATCHUP_DELAY_MS = 90 * 1000;

let startupTimer: NodeJS.Timeout | null = null;
let dailyTimer: NodeJS.Timeout | null = null;

export interface BrtDateTimeParts {
  dateStr: string; // YYYY-MM-DD
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function getBrtDateTimeParts(nowMs = Date.now()): BrtDateTimeParts {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: SCHEDULER_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date(nowMs));
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value || 0);

  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = get("hour");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = get("minute");
  const second = get("second");
  const dateStr = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  return { dateStr, year, month, day, hour, minute, second };
}

function parseDailyTime(dailyTimeHHMM: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(dailyTimeHHMM || "06:30").trim());
  if (!m) return { hour: 6, minute: 30 };
  const hour = Math.min(23, Math.max(0, Number(m[1])));
  const minute = Math.min(59, Math.max(0, Number(m[2])));
  return { hour, minute };
}

function brtWallClockToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): number {
  // Estimativa inicial UTC-3 e ajuste fino contra Intl para ser imune a horário de verão
  let guess = Date.UTC(year, month - 1, day, hour + 3, minute, 0, 0);
  const actual = getBrtDateTimeParts(guess);
  const actualMinutes = actual.hour * 60 + actual.minute;
  const targetMinutes = hour * 60 + minute;
  let diffMinutes = targetMinutes - actualMinutes;
  if (actual.day !== day) {
    const guessUtcDay = Date.UTC(actual.year, actual.month - 1, actual.day);
    const targetUtcDay = Date.UTC(year, month - 1, day);
    diffMinutes += Math.round((targetUtcDay - guessUtcDay) / 60_000);
  }
  guess += diffMinutes * 60_000;
  return guess;
}

export function computeNextDailyRunDelayMs(
  nowMs = Date.now(),
  dailyTimeHHMM = config.releasesDailyTime || "06:30",
): number {
  const { hour, minute } = parseDailyTime(dailyTimeHHMM);
  const nowParts = getBrtDateTimeParts(nowMs);
  let targetMs = brtWallClockToUtcMs(
    nowParts.year,
    nowParts.month,
    nowParts.day,
    hour,
    minute,
  );

  if (targetMs <= nowMs) {
    const tomorrowUtc = new Date(
      Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + 1),
    );
    targetMs = brtWallClockToUtcMs(
      tomorrowUtc.getUTCFullYear(),
      tomorrowUtc.getUTCMonth() + 1,
      tomorrowUtc.getUTCDate(),
      hour,
      minute,
    );
  }

  return Math.max(1000, targetMs - nowMs);
}

export function shouldRunBootCatchup(
  nowMs: number,
  lastRunDateBrt: string | null | undefined,
  dailyTimeHHMM = config.releasesDailyTime || "06:30",
): boolean {
  const { hour, minute } = parseDailyTime(dailyTimeHHMM);
  const nowParts = getBrtDateTimeParts(nowMs);
  const passedWindow =
    nowParts.hour > hour ||
    (nowParts.hour === hour && nowParts.minute >= minute);
  if (!passedWindow) return false;
  return lastRunDateBrt !== nowParts.dateStr;
}

function getLastDailyRunDateBrt(db: Database.Database): string | null {
  try {
    const row = db
      .prepare(`SELECT value FROM scheduler_state WHERE key = ?`)
      .get(LAST_DAILY_RUN_KEY) as { value: string } | undefined;
    return row?.value || null;
  } catch {
    return null;
  }
}

function markDailyRunCompletedBrt(
  db: Database.Database,
  dateStr: string,
): void {
  db.prepare(
    `INSERT INTO scheduler_state (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at`,
  ).run(LAST_DAILY_RUN_KEY, dateStr, nowSeconds());
}

async function runDailyCycle(db: Database.Database, source: string): Promise<void> {
  try {
    const summary = await syncReleases(db);
    if (!summary.abortedByRateLimit) {
      const todayBrt = getBrtDateTimeParts(Date.now()).dateStr;
      markDailyRunCompletedBrt(db, todayBrt);
    }
  } catch (err: any) {
    if (err?.message !== "RELEASE_SYNC_IN_PROGRESS") {
      console.error(`[releases] Erro no sync (${source}):`, err);
    }
  }
}

function scheduleNextDailyRun(db: Database.Database): void {
  const delayMs = computeNextDailyRunDelayMs(
    Date.now(),
    config.releasesDailyTime,
  );
  dailyTimer = setTimeout(async () => {
    await runDailyCycle(db, "agendado-diario");
    scheduleNextDailyRun(db);
  }, delayMs);
  dailyTimer.unref?.();
}

export function startReleaseScheduler(db: Database.Database): void {
  if (!config.releasesEnabled || config.releaseProvider === "none") {
    console.log("[releases] Scheduler desabilitado por configuração.");
    return;
  }

  stopReleaseScheduler();

  startupTimer = setTimeout(() => {
    const lastRun = getLastDailyRunDateBrt(db);
    if (shouldRunBootCatchup(Date.now(), lastRun, config.releasesDailyTime)) {
      console.log(
        `[releases] Catch-up diário pendente (ultimo=${lastRun || "nunca"}); iniciando sync...`,
      );
      void runDailyCycle(db, "catchup-boot");
    } else {
      console.log(
        `[releases] Catch-up ignorado (ultimo=${lastRun || "nunca"}, janela=${config.releasesDailyTime} BRT).`,
      );
    }
  }, BOOT_CATCHUP_DELAY_MS);
  startupTimer.unref?.();

  scheduleNextDailyRun(db);

  console.log(
    `[releases] Scheduler ativo (provider=${config.releaseProvider}, horario=${config.releasesDailyTime} BRT, delayArtista=${config.releasesArtistDelayMs}ms, janela=${config.releasesWindowDays}d, retencao=${config.releasesRetentionDays}d).`,
  );
}

export function stopReleaseScheduler(): void {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (dailyTimer) {
    clearTimeout(dailyTimer);
    dailyTimer = null;
  }
}
