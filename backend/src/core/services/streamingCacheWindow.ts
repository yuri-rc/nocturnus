import fs from "fs";
import path from "path";
import { config } from "../../config/index.js";
import { findTrackFilePathById } from "../../infrastructure/repositories/trackRepository.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";

interface CacheQueueItem {
  trackId: string;
}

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

const COMMON_EXTS = [".mp3", ".flac", ".m4a", ".ogg", ".opus", ".wav"];
const activeCopies = new Map<string, ActiveCopy>();
const deviceWindows = new Map<string, DeviceCacheWindow>();
let currentGeneration = 0;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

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

    // Async delete to not block event loop
    fs.promises.rm(active.tempPath, { force: true }).catch(() => {});

    activeCopies.delete(trackId);
    console.log(`[CacheManager] Cancelado: ${trackId}`);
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
      continue;
    }
    const tid = path.basename(file, path.extname(file));
    if (!globalDesired.has(tid) && !activeCopies.has(tid)) {
      fs.promises
        .rm(path.join(config.cacheDir, file), { force: true })
        .catch(() => {});
      console.log(`[CacheManager] Removido async: ${tid}`);
    }
  }

  const start = Math.max(0, win.currentIndex - config.cacheWindowBackward);
  const end = Math.min(
    win.queue.length - 1,
    win.currentIndex + config.cacheWindowForward,
  );

  const toFetch: { trackId: string; filePath: string }[] = [];

  const order = [win.currentIndex];
  for (let i = win.currentIndex + 1; i <= end; i++) order.push(i);
  for (let i = win.currentIndex - 1; i >= start; i--) order.push(i);

  for (const idx of order) {
    if (idx < 0 || idx >= win.queue.length) continue;
    const tid = win.queue[idx].trackId;
    if (!tid || getCachedPath(tid) || activeCopies.has(tid)) continue;
    const filePath = findTrackFilePathById(tid);
    if (!filePath) continue;
    try {
      fs.accessSync(filePath);
    } catch {
      continue;
    }
    toFetch.push({ trackId: tid, filePath });
  }

  // Delay starting the background cache by 2 seconds.
  // This allows the currently requested track to monopolize the FUSE network bandwidth
  // and fill the player's buffer instantly without fighting the background cache!
  if (toFetch.length > 0) {
    await new Promise((r) => setTimeout(r, 2000));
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
    const storage = getStorageAdapter();
    let copyPromise: Promise<void>;
    if (storage.copyToLocal) {
      copyPromise = storage.copyToLocal(sourcePath, tempPath, controller.signal);
    } else {
      copyPromise = new Promise<void>((resolve, reject) => {
        const rs = fs.createReadStream(sourcePath, { signal: controller.signal, highWaterMark: 1024 * 1024 });
        const ws = fs.createWriteStream(tempPath, { highWaterMark: 1024 * 1024 });
        entry.rs = rs;
        entry.ws = ws;
        rs.on("error", (err) => { try { ws.destroy(); } catch {} reject(err); });
        ws.on("error", (err) => { try { rs.destroy(); } catch {} reject(err); });
        ws.on("finish", resolve);
        rs.pipe(ws);
      });
    }
    await copyPromise;

    if (getGlobalDesiredTracks().has(trackId)) {
      fs.renameSync(tempPath, destPath);
      console.log(`[CacheManager] Cacheado rápido para [${deviceId}]: ${trackId}`);
    } else if (fs.existsSync(tempPath)) {
      try { fs.rmSync(tempPath, { force: true }); } catch {}
    }
  } catch (err: any) {
    if (fs.existsSync(tempPath)) {
      try { fs.rmSync(tempPath, { force: true }); } catch {}
    }
    if (err.name !== "AbortError") console.warn(`[CacheManager] Falha ao cachear ${trackId}:`, err.message);
  } finally {
    activeCopies.delete(trackId);
  }
}
