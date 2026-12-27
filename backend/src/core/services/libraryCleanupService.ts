import fs from "fs";
import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { getDb, nowSeconds } from "../../infrastructure/database/client.js";
import {
  clearTrackFilePath,
  listStaleUnpinnedTracks,
} from "../../infrastructure/repositories/trackRepository.js";

export interface CleanupOptions {
  db?: Database.Database;
  cleanupDays?: number;
  now?: () => number;
  fileExists?: (filePath: string) => boolean;
  deleteFile?: (filePath: string) => void;
}

export function startCleanupScheduler(): void {
  if (!config.cleanupEnabled) return;
  function schedule() {
    const now = new Date();
    const next = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      3,
      0,
      0,
    );
    if (next <= now) next.setDate(next.getDate() + 1);
    const delay = next.getTime() - now.getTime();
    setTimeout(() => {
      runCleanup();
      schedule();
    }, delay);
  }
  schedule();
}

export function runCleanup(opts: CleanupOptions = {}): number {
  const db = opts.db ?? getDb();
  const cleanupDays = opts.cleanupDays ?? config.cleanupDays;
  const now = opts.now ?? nowSeconds;
  const fileExists = opts.fileExists ?? ((p: string) => fs.existsSync(p));
  const deleteFile = opts.deleteFile ?? ((p: string) => fs.unlinkSync(p));

  const cutoff = now() - cleanupDays * 86400;
  const rows = listStaleUnpinnedTracks(cutoff, db);
  let cleaned = 0;

  for (const r of rows) {
    try {
      if (fileExists(r.file_path)) {
        deleteFile(r.file_path);
      }
      clearTrackFilePath(r.id, db);
      cleaned++;
    } catch (e: any) {
      console.error(`[cleanup] Failed to delete ${r.file_path}:`, e.message);
    }
  }

  return cleaned;
}
