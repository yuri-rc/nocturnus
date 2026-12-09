import { getDb } from "../../infrastructure/database/client.js";
import {
  generateWeeklyDiscoveryForUser,
  getCurrentIsoWeekKeyBRT,
} from "./weeklyDiscoveryService.js";

const STARTUP_DELAY_MS = 15 * 1000; // +15s no boot (catch-up idempotente)
const CHECK_INTERVAL_MS = 30 * 60 * 1000; // a cada 30 minutos

let startupTimer: NodeJS.Timeout | null = null;
let intervalTimer: NodeJS.Timeout | null = null;
let isChecking = false;

export async function checkAndGenerateWeeklyDiscoveries(): Promise<void> {
  if (isChecking) return;
  isChecking = true;

  try {
    const db = getDb();
    const currentWeekKey = getCurrentIsoWeekKeyBRT();
    const users = db.prepare("SELECT id FROM users ORDER BY created_at ASC").all() as Array<{
      id: string;
    }>;

    const checkStmt = db.prepare(
      "SELECT week_key FROM weekly_discoveries WHERE user_id = ?",
    );

    // Escalonado: 1 usuário por vez para não sobrecarregar o Raspberry Pi
    for (const u of users) {
      const existing = checkStmt.get(u.id) as { week_key: string } | undefined;
      if (existing && existing.week_key === currentWeekKey) {
        continue;
      }

      try {
        await generateWeeklyDiscoveryForUser(u.id, {
          weekKey: currentWeekKey,
          force: false,
          ignoreActivityThreshold: false,
        });
      } catch (err: any) {
        console.error(
          `[discover-weekly-scheduler] Erro ao gerar semana ${currentWeekKey} para user=${u.id}:`,
          err?.message || err,
        );
      }
    }
  } finally {
    isChecking = false;
  }
}

export function startWeeklyDiscoveryScheduler(): void {
  stopWeeklyDiscoveryScheduler();

  startupTimer = setTimeout(() => {
    checkAndGenerateWeeklyDiscoveries().catch((err) => {
      console.error("[discover-weekly-scheduler] Erro no catch-up inicial:", err);
    });
  }, STARTUP_DELAY_MS);
  startupTimer.unref?.();

  intervalTimer = setInterval(() => {
    checkAndGenerateWeeklyDiscoveries().catch((err) => {
      console.error("[discover-weekly-scheduler] Erro na verificação periódica:", err);
    });
  }, CHECK_INTERVAL_MS);
  intervalTimer.unref?.();

  console.log(
    "[discover-weekly-scheduler] Scheduler ativo (segunda 00:00 America/Sao_Paulo, check=30min).",
  );
}

export function stopWeeklyDiscoveryScheduler(): void {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (intervalTimer) {
    clearInterval(intervalTimer);
    intervalTimer = null;
  }
}
