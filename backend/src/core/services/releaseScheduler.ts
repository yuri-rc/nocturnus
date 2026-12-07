import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { syncReleases } from "./releaseSyncService.js";

let startupTimer: NodeJS.Timeout | null = null;
let intervalTimer: NodeJS.Timeout | null = null;

export function startReleaseScheduler(db: Database.Database): void {
  if (!config.releasesEnabled || config.releaseProvider === "none") {
    console.log("[releases] Scheduler desabilitado por configuração.");
    return;
  }

  stopReleaseScheduler();

  const intervalMs = config.releasesIntervalHours * 60 * 60 * 1000;

  startupTimer = setTimeout(() => {
    syncReleases(db).catch((err) => {
      if (err?.message !== "RELEASE_SYNC_IN_PROGRESS") {
        console.error("[releases] Erro no sync inicial:", err);
      }
    });
  }, 60 * 1000);
  startupTimer.unref?.();

  intervalTimer = setInterval(() => {
    syncReleases(db).catch((err) => {
      if (err?.message !== "RELEASE_SYNC_IN_PROGRESS") {
        console.error("[releases] Erro no sync agendado:", err);
      }
    });
  }, intervalMs);
  intervalTimer.unref?.();

  console.log(
    `[releases] Scheduler ativo (provider=${config.releaseProvider}, intervalo=${config.releasesIntervalHours}h, janela=${config.releasesWindowDays}d, retencao=${config.releasesRetentionDays}d).`,
  );
}

export function stopReleaseScheduler(): void {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (intervalTimer) {
    clearInterval(intervalTimer);
    intervalTimer = null;
  }
}
