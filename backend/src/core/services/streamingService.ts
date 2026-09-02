import fs from "fs";
import path from "path";
import { spawn, type ChildProcess } from "child_process";
import { config } from "../../config/index.js";
import { getDb, nowSeconds } from "../../infrastructure/database/client.js";

interface CacheQueueItem {
  trackId: string;
}

let mountProcess: ChildProcess | null = null;
interface ActiveCopy {
  controller: AbortController;
  rs?: fs.ReadStream;
  ws?: fs.WriteStream;
  tempPath: string;
}

interface DeviceCacheWindow {
  queue: CacheQueueItem[];
  currentIndex: number;
  desired: Set<string>;
  generation: number;
  lastUpdated: number;
}

const activeCopies = new Map<string, ActiveCopy>();
const deviceWindows = new Map<string, DeviceCacheWindow>();
let currentGeneration = 0;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function getGlobalDesiredTracks(): Set<string> {
  const allDesired = new Set<string>();
  const now = Date.now();
  for (const [devId, win] of deviceWindows.entries()) {
    if (now - win.lastUpdated > 2 * 60 * 60 * 1000) {
      deviceWindows.delete(devId);
    } else {
      for (const tid of win.desired) {
        allDesired.add(tid);
      }
    }
  }
  return allDesired;
}

function abortCopy(trackId: string): void {
  const active = activeCopies.get(trackId);
  if (active) {
    active.controller.abort();
    try {
      active.rs?.destroy();
    } catch {}
    try {
      active.ws?.destroy();
    } catch {}
    if (fs.existsSync(active.tempPath)) {
      try {
        fs.rmSync(active.tempPath, { force: true });
      } catch {}
    }
    activeCopies.delete(trackId);
    console.log(`[CacheManager] Cancelado: ${trackId}`);
  }
}

export function startRcloneMount(): void {
  if (!config.rcloneRemote) return;
  if (!fs.existsSync(config.musicLibraryPath)) {
    fs.mkdirSync(config.musicLibraryPath, { recursive: true });
  }
  console.log(
    `[rclone] Iniciando mount de ${config.rcloneRemote} em ${config.musicLibraryPath}...`,
  );
  const args = [
    "mount",
    config.rcloneRemote,
    config.musicLibraryPath,
    "--read-only",
    "--allow-other",
    "--dir-cache-time",
    "9999h",
    "--poll-interval",
    "15s",
    "--buffer-size",
    "64M",
    "--drive-chunk-size",
    "64M",
    "--vfs-read-chunk-size",
    "32M",
    "--vfs-read-chunk-size-limit",
    "off",
    "--vfs-read-ahead",
    "128M",
    "--vfs-cache-mode",
    "off",
  ];
  try {
    mountProcess = spawn("rclone", args, { stdio: ["ignore", "pipe", "pipe"] });
    mountProcess.stdout?.on("data", (d: Buffer) =>
      console.log(`[rclone] ${d.toString().trim()}`),
    );
    mountProcess.stderr?.on("data", (d: Buffer) =>
      console.error(`[rclone] ${d.toString().trim()}`),
    );
    mountProcess.on("error", (err: any) =>
      console.error(`[rclone] Erro no processo de mount:`, err.message),
    );
    mountProcess.on("close", (code: number | null) =>
      console.log(`[rclone] Mount encerrado (código ${code})`),
    );
  } catch (e: any) {
    console.error(`[rclone] Falha ao disparar rclone mount:`, e.message);
  }
}

export function stopRcloneMount(): void {
  if (mountProcess) {
    console.log("[rclone] Encerrando mount...");
    try {
      mountProcess.kill("SIGTERM");
    } catch (e) {}
    mountProcess = null;
  }
}

export function initCacheDir(): void {
  if (!config.cacheEnabled) {
    console.log("[CacheManager] Desabilitado (CACHE_ENABLED=false)");
    return;
  }
  if (!fs.existsSync(config.cacheDir)) {
    fs.mkdirSync(config.cacheDir, { recursive: true });
  }
  const files = fs
    .readdirSync(config.cacheDir)
    .filter((f) => !f.endsWith(".tmp"));
  console.log(
    `[CacheManager] Iniciado. ${files.length} arquivo(s) em cache em ${config.cacheDir}`,
  );
}

export function initCoversCacheDir(): void {
  if (!fs.existsSync(config.coversCacheDir)) {
    fs.mkdirSync(config.coversCacheDir, { recursive: true });
  }
}

export function getCachedCover(albumFolderPath: string): string | null {
  if (!(config as any).rcloneRemote) return null;

  const coverInMount = path.join(albumFolderPath, "cover.jpg");
  const rel = path.relative(config.musicLibraryPath, albumFolderPath);
  const safeName = rel.replace(/[/\\]/g, "__") + "__cover.jpg";
  const cachedPath = path.join(config.coversCacheDir, safeName);

  if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size > 0) {
    return cachedPath;
  }

  if (!fs.existsSync(config.coversCacheDir)) {
    fs.mkdirSync(config.coversCacheDir, { recursive: true });
  }

  try {
    if (fs.existsSync(coverInMount) && fs.statSync(coverInMount).size > 0) {
      fs.copyFileSync(coverInMount, cachedPath);
      return cachedPath;
    }
  } catch (err: any) {
    console.warn(`[coverCache] Failed to cache cover: ${err.message}`);
  }

  return null;
}

const COMMON_EXTS = [".mp3", ".flac", ".m4a", ".ogg", ".opus", ".wav"];

export function getCachedPath(trackId: string): string | null {
  if (!config.cacheEnabled) return null;
  if (!fs.existsSync(config.cacheDir)) return null;

  for (const ext of COMMON_EXTS) {
    const candidate = path.join(config.cacheDir, `${trackId}${ext}`);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  try {
    const files = fs.readdirSync(config.cacheDir);
    const match = files.find(
      (f) => !f.endsWith(".tmp") && path.basename(f, path.extname(f)) === trackId,
    );
    return match ? path.join(config.cacheDir, match) : null;
  } catch {
    return null;
  }
}

function extractTrackId(item: any): string | null {
  if (!item) return null;
  if (typeof item === "string") return item.trim();
  if (typeof item.trackId === "string") return item.trackId.trim();
  if (typeof item.id === "string") return item.id.trim();
  return null;
}

export function triggerWindowUpdate(
  rawQueue: any[],
  currentIndex: number,
  deviceId: string = "default",
): void {
  if (!config.cacheEnabled) return;
  if (
    !Array.isArray(rawQueue) ||
    !rawQueue.length ||
    currentIndex < 0 ||
    currentIndex >= rawQueue.length
  )
    return;

  const queue: string[] = [];
  for (const item of rawQueue) {
    const tid = extractTrackId(item);
    if (tid) queue.push(tid);
  }
  if (!queue.length || currentIndex >= queue.length) return;

  const gen = ++currentGeneration;

  const start = Math.max(0, currentIndex - config.cacheWindowBackward);
  const end = Math.min(
    queue.length - 1,
    currentIndex + config.cacheWindowForward,
  );
  const deviceDesired = new Set<string>();
  for (let i = start; i <= end; i++) {
    deviceDesired.add(queue[i]);
  }

  deviceWindows.set(deviceId, {
    queue: queue.map((tid) => ({ trackId: tid })),
    currentIndex,
    desired: deviceDesired,
    generation: gen,
    lastUpdated: Date.now(),
  });

  const globalDesired = getGlobalDesiredTracks();

  for (const tid of Array.from(activeCopies.keys())) {
    if (!globalDesired.has(tid)) {
      abortCopy(tid);
    }
  }

  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    updateDeviceWindow(deviceId, gen).catch((err) => {
      console.error("[CacheManager] updateDeviceWindow erro:", err.message);
    });
  }, 100);
}

async function updateDeviceWindow(
  deviceId: string,
  gen: number,
): Promise<void> {
  const win = deviceWindows.get(deviceId);
  if (!win || win.generation !== gen) return;
  if (!fs.existsSync(config.cacheDir)) {
    fs.mkdirSync(config.cacheDir, { recursive: true });
  }

  const globalDesired = getGlobalDesiredTracks();

  for (const tid of Array.from(activeCopies.keys())) {
    if (!globalDesired.has(tid)) {
      abortCopy(tid);
    }
  }

  for (const file of fs.readdirSync(config.cacheDir)) {
    if (file.endsWith(".tmp")) {
      fs.rmSync(path.join(config.cacheDir, file), { force: true });
      continue;
    }
    const tid = path.basename(file, path.extname(file));
    if (!globalDesired.has(tid) && !activeCopies.has(tid)) {
      fs.rmSync(path.join(config.cacheDir, file), { force: true });
      console.log(`[CacheManager] Removido: ${tid}`);
    }
  }

  const start = Math.max(0, win.currentIndex - config.cacheWindowBackward);
  const end = Math.min(
    win.queue.length - 1,
    win.currentIndex + config.cacheWindowForward,
  );

  const db = getDb();
  const toFetch: { trackId: string; filePath: string }[] = [];

  const order = [win.currentIndex];
  for (let i = win.currentIndex + 1; i <= end; i++) order.push(i);
  for (let i = win.currentIndex - 1; i >= start; i--) order.push(i);

  for (const idx of order) {
    if (idx < 0 || idx >= win.queue.length) continue;
    const tid = win.queue[idx].trackId;
    if (!tid || getCachedPath(tid) || activeCopies.has(tid)) continue;
    const row = db
      .prepare("SELECT file_path FROM tracks WHERE id = ?")
      .get(tid) as any;
    if (!row?.file_path) continue;
    try {
      fs.accessSync(row.file_path);
    } catch {
      continue;
    }
    toFetch.push({ trackId: tid, filePath: row.file_path });
  }

  for (const item of toFetch) {
    const currentWin = deviceWindows.get(deviceId);
    if (!currentWin || currentWin.generation !== gen) return;
    await copyToCache(item.trackId, item.filePath, deviceId, gen);
  }
}

async function copyToCache(
  trackId: string,
  sourcePath: string,
  deviceId: string,
  gen: number,
): Promise<void> {
  const currentWin = deviceWindows.get(deviceId);
  if (!currentWin || currentWin.generation !== gen || activeCopies.has(trackId))
    return;
  const ext = path.extname(sourcePath) || ".mp3";
  const destPath = path.join(config.cacheDir, `${trackId}${ext}`);
  const tempPath = `${destPath}.tmp`;

  const controller = new AbortController();
  const entry: ActiveCopy = { controller, tempPath };
  activeCopies.set(trackId, entry);

  try {
    await new Promise<void>((resolve, reject) => {
      const rs = fs.createReadStream(sourcePath, {
        signal: controller.signal,
        highWaterMark: 1024 * 1024,
      });
      const ws = fs.createWriteStream(tempPath, {
        highWaterMark: 1024 * 1024,
      });
      entry.rs = rs;
      entry.ws = ws;

      rs.on("error", (err) => {
        try {
          ws.destroy();
        } catch {}
        reject(err);
      });
      ws.on("error", (err) => {
        try {
          rs.destroy();
        } catch {}
        reject(err);
      });
      ws.on("finish", resolve);
      rs.pipe(ws);
    });

    const globalDesired = getGlobalDesiredTracks();
    if (globalDesired.has(trackId)) {
      fs.renameSync(tempPath, destPath);
      console.log(`[CacheManager] Cacheado para [${deviceId}]: ${trackId}`);
    } else {
      if (fs.existsSync(tempPath)) {
        try {
          fs.rmSync(tempPath, { force: true });
        } catch {}
      }
    }
  } catch (err: any) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.rmSync(tempPath, { force: true });
      } catch {}
    }
    if (err.name !== "AbortError") {
      console.warn(`[CacheManager] Falha ao cachear ${trackId}:`, err.message);
    }
  } finally {
    activeCopies.delete(trackId);
  }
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

export function runCleanup(): void {
  const db = getDb();
  const cutoff = nowSeconds() - config.cleanupDays * 86400;
  const rows = db
    .prepare(
      `SELECT t.id, t.file_path FROM tracks t WHERE COALESCE(t.last_played_at, t.created_at) < ? AND t.file_path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM favorites f WHERE f.track_id = t.id) AND NOT EXISTS (SELECT 1 FROM playlist_tracks pt JOIN playlists p ON p.id = pt.playlist_id WHERE pt.track_id = t.id AND p.is_radio = 0)`,
    )
    .all(cutoff) as any[];

  for (const r of rows) {
    try {
      if (fs.existsSync(r.file_path)) {
        fs.unlinkSync(r.file_path);
      }
      db.prepare("UPDATE tracks SET file_path = NULL WHERE id = ?").run(r.id);
    } catch (e: any) {
      console.error(`[cleanup] Failed to delete ${r.file_path}:`, e.message);
    }
  }
}
