import fs from "fs";
import path from "path";
import { config } from "../../config/index.js";
import { getStorageAdapter } from "../../infrastructure/storage/index.js";
import {
  runCleanup,
  startCleanupScheduler,
} from "./libraryCleanupService.js";
import {
  getCachedPath,
  triggerWindowUpdate,
} from "./streamingCacheWindow.js";

export {
  getCachedPath,
  runCleanup,
  startCleanupScheduler,
  triggerWindowUpdate,
};

export function initCacheDir(): void {
  if (!config.cacheEnabled) {
    console.log("[CacheManager] Desabilitado (CACHE_ENABLED=false)");
    return;
  }
  if (!fs.existsSync(config.cacheDir)) {
    fs.mkdirSync(config.cacheDir, { recursive: true });
  }
  const files = fs.readdirSync(config.cacheDir);
  for (const f of files) {
    if (f.endsWith(".tmp")) {
      try {
        fs.rmSync(path.join(config.cacheDir, f), { force: true });
      } catch {}
    }
  }
  const validFiles = fs
    .readdirSync(config.cacheDir)
    .filter((f) => !f.endsWith(".tmp"));
  console.log(
    `[CacheManager] Iniciado. ${validFiles.length} arquivo(s) em cache em ${config.cacheDir}`,
  );
}

export function initCoversCacheDir(): void {
  if (!fs.existsSync(config.coversCacheDir)) {
    fs.mkdirSync(config.coversCacheDir, { recursive: true });
  }
}

export function getCachedCover(albumFolderPath: string): string | null {
  if (getStorageAdapter().name === "LocalStorageAdapter") return null;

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
