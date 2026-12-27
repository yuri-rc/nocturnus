import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { getDb } from "../../infrastructure/database/client.js";
import { findAlbumFolderPath } from "../../infrastructure/repositories/albumRepository.js";
import { findArtistCoverById } from "../../infrastructure/repositories/artistRepository.js";
import {
  findFirstTrackFilePathByAlbumId,
  findTrackCoverSourceById,
} from "../../infrastructure/repositories/trackRepository.js";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../errors/domainErrors.js";
import { getCachedCover } from "./streamingService.js";

const execFileAsync = promisify(execFile);

export const COVER_CACHE_CONTROL = "public, max-age=604800";
export const ARTIST_COVER_CACHE_CONTROL = "public, max-age=86400";

const EXT_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export interface CoverResponse {
  contentType: string;
  cacheControl?: string;
  body: Buffer | fs.ReadStream;
}

export function detectImageContentType(buf: Buffer, filePath?: string): string {
  if (
    buf.length >= 4 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  if (buf.length >= 4 && buf.toString("ascii", 0, 4) === "GIF8") {
    return "image/gif";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (EXT_MIME[ext]) return EXT_MIME[ext];
  }
  return "image/jpeg";
}

function isWithinRoot(targetPath: string, rootDir: string): boolean {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  return (
    resolvedTarget === resolvedRoot ||
    resolvedTarget.startsWith(resolvedRoot + path.sep)
  );
}

function readImageBufferResponse(
  filePath: string,
  cacheControl = COVER_CACHE_CONTROL,
): CoverResponse {
  const buf = fs.readFileSync(filePath);
  return {
    contentType: detectImageContentType(buf, filePath),
    cacheControl,
    body: buf,
  };
}

function isNonEmptyFile(filePath: string): boolean {
  return (
    fs.existsSync(filePath) &&
    fs.statSync(filePath).isFile() &&
    fs.statSync(filePath).size > 0
  );
}

async function resolveCoverFromTrackFile(
  filePath: string | null | undefined,
): Promise<CoverResponse> {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new NotFoundError("File not found");
  }
  const dir = path.dirname(filePath);
  const cached = getCachedCover(dir);
  if (cached && isNonEmptyFile(cached)) {
    return readImageBufferResponse(cached, COVER_CACHE_CONTROL);
  }

  if (!fs.existsSync(config.coversCacheDir)) {
    fs.mkdirSync(config.coversCacheDir, { recursive: true });
  }
  const rel = path.relative(config.musicLibraryPath, dir);
  const safeName = rel.replace(/[/\\]/g, "__") + "__cover.jpg";
  const targetCover = path.join(config.coversCacheDir, safeName);

  if (!isNonEmptyFile(targetCover)) {
    try {
      await execFileAsync(
        "ffmpeg",
        ["-y", "-i", filePath, "-an", "-vcodec", "copy", targetCover],
        { timeout: 30000 },
      );
    } catch {
      throw new NotFoundError("No cover");
    }
  }

  if (!isNonEmptyFile(targetCover)) {
    throw new NotFoundError("No cover");
  }

  return readImageBufferResponse(targetCover, COVER_CACHE_CONTROL);
}

function tryReadAlbumFolderCover(
  albumId: string,
  db: Database.Database,
): CoverResponse | null {
  const album = findAlbumFolderPath(albumId, db);
  if (!album?.folder_path) return null;
  const cached = getCachedCover(album.folder_path);
  const cover = cached || path.join(album.folder_path, "cover.jpg");
  if (isNonEmptyFile(cover)) {
    return readImageBufferResponse(cover, COVER_CACHE_CONTROL);
  }
  return null;
}

export async function getTrackCover(
  trackId: string,
  db: Database.Database = getDb(),
): Promise<CoverResponse> {
  const track = findTrackCoverSourceById(trackId, db);
  if (track?.album_id) {
    const albumCover = tryReadAlbumFolderCover(track.album_id, db);
    if (albumCover) return albumCover;
  }
  return resolveCoverFromTrackFile(track?.file_path);
}

export async function getAlbumCover(
  albumId: string,
  db: Database.Database = getDb(),
): Promise<CoverResponse> {
  const albumCover = tryReadAlbumFolderCover(albumId, db);
  if (albumCover) return albumCover;
  const track = findFirstTrackFilePathByAlbumId(albumId, db);
  return resolveCoverFromTrackFile(track?.file_path);
}

export async function getArtistCover(
  artistId: string,
  db: Database.Database = getDb(),
): Promise<CoverResponse> {
  const artist = findArtistCoverById(artistId, db);
  if (!artist?.cover_path) {
    throw new NotFoundError("Artist cover not found");
  }

  const coverPath = String(artist.cover_path).trim();
  if (/^https?:\/\//i.test(coverPath)) {
    const artistsCacheDir = path.join(config.coversCacheDir, "artists");
    const cachedImg = path.join(artistsCacheDir, `${artistId}.img`);
    if (isNonEmptyFile(cachedImg)) {
      return readImageBufferResponse(cachedImg, ARTIST_COVER_CACHE_CONTROL);
    }
    try {
      const res = await fetch(coverPath, { signal: AbortSignal.timeout(10000) });
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (!res.ok || !contentType.startsWith("image/")) {
        throw new NotFoundError("Artist cover not found");
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0) {
        throw new NotFoundError("Artist cover not found");
      }
      if (!fs.existsSync(artistsCacheDir)) {
        fs.mkdirSync(artistsCacheDir, { recursive: true });
      }
      const tmpPath = path.join(artistsCacheDir, `${artistId}.tmp`);
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, cachedImg);
      return { contentType: detectImageContentType(buf), body: buf };
    } catch {
      throw new NotFoundError("Artist cover not found");
    }
  }

  const clean = coverPath.replace(/^(\/api)?\/covers\/?/, "");
  if (!clean) {
    throw new NotFoundError("Artist cover not found");
  }

  const cached = path.join(config.coversCacheDir, clean);
  if (isWithinRoot(cached, config.coversCacheDir) && isNonEmptyFile(cached)) {
    return readImageBufferResponse(cached, ARTIST_COVER_CACHE_CONTROL);
  }

  const resolvedLib = path.resolve(config.musicLibraryPath);
  const resolved = path.resolve(path.join(resolvedLib, clean));
  if (isWithinRoot(resolved, resolvedLib) && isNonEmptyFile(resolved)) {
    return readImageBufferResponse(resolved, ARTIST_COVER_CACHE_CONTROL);
  }

  throw new NotFoundError("Artist cover not found");
}

export function getStaticCoverByRelativePath(
  rawPath: string,
  roots?: { coversCacheDir?: string; musicLibraryPath?: string },
): CoverResponse {
  if (!rawPath) throw new ValidationError("Bad Request");

  const coversCacheDir = roots?.coversCacheDir ?? config.coversCacheDir;
  const musicLibraryPath = roots?.musicLibraryPath ?? config.musicLibraryPath;

  const inCoversCache = path.resolve(path.join(coversCacheDir, rawPath));
  if (!isWithinRoot(inCoversCache, coversCacheDir)) {
    throw new ForbiddenError("Forbidden");
  }
  if (fs.existsSync(inCoversCache) && fs.statSync(inCoversCache).isFile()) {
    const ext = path.extname(inCoversCache).toLowerCase();
    return {
      contentType: EXT_MIME[ext] || "application/octet-stream",
      cacheControl: COVER_CACHE_CONTROL,
      body: fs.createReadStream(inCoversCache),
    };
  }

  const resolved = path.resolve(path.join(musicLibraryPath, rawPath));
  if (!isWithinRoot(resolved, musicLibraryPath)) {
    throw new ForbiddenError("Forbidden");
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    throw new NotFoundError("Not Found");
  }
  const ext = path.extname(resolved).toLowerCase();
  return {
    contentType: EXT_MIME[ext] || "application/octet-stream",
    cacheControl: COVER_CACHE_CONTROL,
    body: fs.createReadStream(resolved),
  };
}
