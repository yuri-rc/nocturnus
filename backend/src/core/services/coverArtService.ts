import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { downloadCpuLimiter } from "./asyncLimiter.js";
import { deezerGetArtistImage } from "../../infrastructure/providers/index.js";
import { deezerSearchAlbums } from "../../infrastructure/providers/deezer.js";

const execFileAsync = promisify(execFile);

const inFlightAlbumCovers = new Map<string, Promise<string | null>>();
const inFlightArtistCovers = new Map<string, Promise<string | null>>();

function hasValidFile(filePath: string): boolean {
  return fs.existsSync(filePath) && fs.statSync(filePath).size > 0;
}

function ensureCoversDir(): void {
  if (!fs.existsSync(config.coversCacheDir)) {
    fs.mkdirSync(config.coversCacheDir, { recursive: true });
  }
}

export interface EnsureAlbumCoverOpts {
  albumId: string;
  albumTitle: string;
  artistName: string;
  coverHints?: Array<string | null | undefined>;
  downloadedFilePath?: string | null;
}

export async function ensureAlbumCover(
  db: Database.Database,
  opts: EnsureAlbumCoverOpts,
): Promise<string | null> {
  const existing = inFlightAlbumCovers.get(opts.albumId);
  if (existing) return existing;

  const task = resolveAndStoreAlbumCover(db, opts).finally(() => {
    inFlightAlbumCovers.delete(opts.albumId);
  });
  inFlightAlbumCovers.set(opts.albumId, task);
  return task;
}

async function resolveAndStoreAlbumCover(
  db: Database.Database,
  opts: EnsureAlbumCoverOpts,
): Promise<string | null> {
  ensureCoversDir();

  const albumCoverFileName = `album__${opts.albumId}.jpg`;
  const albumCoverPath = path.join(config.coversCacheDir, albumCoverFileName);

  if (!hasValidFile(albumCoverPath)) {
    // 1. Prioridade máxima: capa oficial vinda do payload
    let imgUrl = opts.coverHints?.find(
      (hint): hint is string =>
        typeof hint === "string" && hint.trim().length > 0,
    );

    // 2. Fallback: capa oficial no Deezer
    if (!imgUrl && opts.albumTitle && opts.albumTitle !== "Unknown") {
      try {
        const dz = await deezerSearchAlbums(
          `${opts.albumTitle} ${opts.artistName || ""}`.trim(),
          5,
        );
        imgUrl =
          dz?.[0]?.cover_xl ||
          dz?.[0]?.cover_big ||
          dz?.[0]?.cover_medium ||
          undefined;
      } catch {}
    }

    if (imgUrl) {
      try {
        const res = await fetch(imgUrl);
        if (res.ok) {
          const buffer = Buffer.from(await res.arrayBuffer());
          fs.writeFileSync(albumCoverPath, buffer);
        }
      } catch {}
    }

    // 3. Fallback final: extrair capa embutida do arquivo via ffmpeg (assíncrono)
    if (opts.downloadedFilePath && !hasValidFile(albumCoverPath)) {
      try {
        await downloadCpuLimiter.run(() =>
          execFileAsync(
            "ffmpeg",
            [
              "-y",
              "-i",
              opts.downloadedFilePath!,
              "-an",
              "-vcodec",
              "copy",
              albumCoverPath,
            ],
            { timeout: 15000 },
          ),
        );
      } catch {}
    }
  }

  const albumCoverUrl = hasValidFile(albumCoverPath)
    ? `/covers/${albumCoverFileName}`
    : null;

  if (albumCoverUrl) {
    db.prepare("UPDATE albums SET cover_path = ? WHERE id = ?").run(
      albumCoverUrl,
      opts.albumId,
    );
  }

  return albumCoverUrl;
}

export interface EnsureArtistCoverOpts {
  artistId: string;
  artistName: string;
  fallbackImageUrl?: string | null;
}

export async function ensureArtistCover(
  db: Database.Database,
  opts: EnsureArtistCoverOpts,
): Promise<string | null> {
  const existing = inFlightArtistCovers.get(opts.artistId);
  if (existing) return existing;

  const task = resolveAndStoreArtistCover(db, opts).finally(() => {
    inFlightArtistCovers.delete(opts.artistId);
  });
  inFlightArtistCovers.set(opts.artistId, task);
  return task;
}

async function resolveAndStoreArtistCover(
  db: Database.Database,
  opts: EnsureArtistCoverOpts,
): Promise<string | null> {
  const currentArtist = db
    .prepare("SELECT cover_path FROM artists WHERE id = ?")
    .get(opts.artistId) as { cover_path?: string | null } | undefined;

  if (currentArtist?.cover_path) {
    return currentArtist.cover_path;
  }

  ensureCoversDir();
  const artistCoverFileName = `artist__${opts.artistId}.jpg`;
  const artistCoverPath = path.join(config.coversCacheDir, artistCoverFileName);

  try {
    // Deezer é prioridade para foto de artista (atualizada); TIDAL entra como fallback
    const deezerImgUrl = await deezerGetArtistImage(opts.artistName);
    const fallbackImgUrl =
      typeof opts.fallbackImageUrl === "string" &&
      opts.fallbackImageUrl.trim().length > 0
        ? opts.fallbackImageUrl.trim()
        : undefined;
    const artistImgUrl = deezerImgUrl || fallbackImgUrl;
    if (artistImgUrl) {
      const res = await fetch(artistImgUrl);
      if (res.ok) {
        const buffer = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(artistCoverPath, buffer);
        const artistCoverUrl = `/covers/${artistCoverFileName}`;
        db.prepare("UPDATE artists SET cover_path = ? WHERE id = ?").run(
          artistCoverUrl,
          opts.artistId,
        );
        return artistCoverUrl;
      }
    }
  } catch (err: any) {
    console.warn(`[worker] Falha ao buscar imagem do artista:`, err.message);
  }

  return null;
}
