import dotenv from "dotenv";
import fs from "fs";
import path from "path";

dotenv.config();

function env(k: string, d?: string): string {
  const v = process.env[k];
  if (v === undefined) {
    if (d !== undefined) return d;
    throw new Error(`Missing env: ${k}`);
  }
  return v;
}

function envBool(k: string, d: boolean): boolean {
  const v = process.env[k];
  return v === undefined ? d : v.toLowerCase() === "true";
}

function envInt(k: string, d: number): number {
  const v = process.env[k];
  if (v === undefined) return d;
  const p = parseInt(v, 10);
  return isNaN(p) ? d : p;
}

function envPath(k: string, defaultDockerPath: string): string {
  const v = process.env[k];
  if (v) {
    if (v.startsWith("/app") && !fs.existsSync("/app")) {
      return path.resolve(process.cwd(), "." + v.slice(4));
    }
    return v;
  }
  return fs.existsSync("/app")
    ? defaultDockerPath
    : path.resolve(process.cwd(), "." + defaultDockerPath.slice(4));
}

function normalizeDailyTime(raw: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return "06:30";
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return "06:30";
  }
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

const tidalClientId = env("TIDAL_CLIENT_ID", "").trim();
const tidalClientSecret = env("TIDAL_CLIENT_SECRET", "").trim();
const explicitReleaseProvider = process.env.RELEASE_PROVIDER?.trim().toLowerCase();
const resolvedReleaseProvider = explicitReleaseProvider
  ? explicitReleaseProvider
  : tidalClientId && tidalClientSecret
    ? "tidal"
    : "deezer";

export const config = {
  port: envInt("PORT", 3000),
  nodeEnv: env("NODE_ENV", "production"),
  dbPath: envPath("DB_PATH", "/app/data/library.db"),
  musicLibraryPath: envPath("MUSIC_LIBRARY_PATH", "/app/music/library"),
  downloadsPath: envPath("DOWNLOADS_PATH", "/app/music/.downloads"),
  downloadAdapterPath:
    process.env.DOWNLOAD_ADAPTER_PATH?.startsWith("/app") &&
    !fs.existsSync("/app")
      ? path.resolve(
          process.cwd(),
          "." + process.env.DOWNLOAD_ADAPTER_PATH.slice(4),
        )
      : process.env.DOWNLOAD_ADAPTER_PATH,
  downloadConcurrency: Math.min(8, Math.max(1, envInt("DOWNLOAD_CONCURRENCY", 4))),
  downloadCpuConcurrency: Math.min(
    4,
    Math.max(1, envInt("DOWNLOAD_CPU_CONCURRENCY", 2)),
  ),
  musicbrainzMinIntervalMs: Math.max(
    1000,
    envInt("MUSICBRAINZ_MIN_INTERVAL_MS", 1100),
  ),
  storageAdapterPath:
    process.env.STORAGE_ADAPTER_PATH?.startsWith("/app") &&
    !fs.existsSync("/app")
      ? path.resolve(
          process.cwd(),
          "." + process.env.STORAGE_ADAPTER_PATH.slice(4),
        )
      : process.env.STORAGE_ADAPTER_PATH,
  rcloneRemote: env("RCLONE_REMOTE", ""),
  cacheEnabled: envBool("CACHE_ENABLED", false),
  cacheDir: envPath("CACHE_DIR", "/app/music/.cache"),
  cacheWindowForward: envInt("CACHE_WINDOW_FORWARD", 5),
  cacheWindowBackward: envInt("CACHE_WINDOW_BACKWARD", 3),
  cacheMaxConcurrent: envInt("CACHE_MAX_CONCURRENT", 2),
  coversCacheDir: envPath("COVERS_CACHE_DIR", "/app/data/covers"),
  tidalClientId,
  tidalClientSecret,
  tidalCountryCode:
    (env("TIDAL_COUNTRY_CODE", "BR").trim().slice(0, 2) || "BR").toUpperCase(),
  lastfmApiKey: env("LASTFM_API_KEY", ""),
  acoustidApiKey: env("ACOUST_ID_API_KEY"),
  audioVerifyEnabled: envBool("AUDIO_VERIFY_ENABLED", true),
  audioVerifyMinScore: Math.min(
    1,
    Math.max(0.5, Number(process.env.AUDIO_VERIFY_MIN_SCORE || "0.85") || 0.85),
  ),
  audioVerifyTimeoutMs: Math.max(1000, envInt("AUDIO_VERIFY_TIMEOUT_MS", 8000)),
  coverUrlBase: env("COVER_URL_BASE", "/covers"),
  cleanupEnabled: envBool("CLEANUP_ENABLED", true),
  cleanupDays: envInt("CLEANUP_DAYS", 30),
  releasesEnabled: envBool("RELEASES_ENABLED", true),
  releaseProvider: resolvedReleaseProvider,
  releasesDailyTime: normalizeDailyTime(env("RELEASES_DAILY_TIME", "06:30")),
  releasesArtistDelayMs: Math.max(1500, envInt("RELEASES_ARTIST_DELAY_MS", 4500)),
  releasesIntervalHours: Math.max(1, envInt("RELEASES_INTERVAL_HOURS", 12)),
  releasesWindowDays: Math.max(1, envInt("RELEASES_WINDOW_DAYS", 30)),
  releasesRetentionDays: Math.max(
    envInt("RELEASES_RETENTION_DAYS", 60),
    Math.max(1, envInt("RELEASES_WINDOW_DAYS", 30)) + 15,
  ),
  releasesMinArtistTracks: Math.max(1, envInt("RELEASES_MIN_ARTIST_TRACKS", 1)),
  catalogArtistTtlDays: Math.max(1, envInt("CATALOG_ARTIST_TTL_DAYS", 14)),
};
