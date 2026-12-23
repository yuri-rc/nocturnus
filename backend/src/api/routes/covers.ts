import { FastifyInstance } from "fastify";
import { config } from "../../config/index.js";
import { getDb } from "../../infrastructure/database/client.js";
import { getCachedCover } from "../../core/services/streamingService.js";
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

const COVER_CACHE_CONTROL = "public, max-age=604800";
const ARTIST_COVER_CACHE_CONTROL = "public, max-age=86400";

function serveCoverFromTrack(filePath: string, rep: any) {
  if (!filePath || !fs.existsSync(filePath)) {
    return rep.code(404).send({ error: "File not found" });
  }
  const dir = path.dirname(filePath);
  const cached = getCachedCover(dir);
  if (cached && fs.existsSync(cached) && fs.statSync(cached).size > 0) {
    const buf = fs.readFileSync(cached);
    const isPng =
      buf.length >= 8 && buf.toString("hex", 0, 8) === "89504e470d0a1a0a";
    return rep
      .header("Content-Type", isPng ? "image/png" : "image/jpeg")
      .header("Cache-Control", COVER_CACHE_CONTROL)
      .send(buf);
  }

  if (!fs.existsSync(config.coversCacheDir)) {
    fs.mkdirSync(config.coversCacheDir, { recursive: true });
  }
  const rel = path.relative(config.musicLibraryPath, dir);
  const safeName = rel.replace(/[/\\]/g, "__") + "__cover.jpg";
  const targetCover = path.join(config.coversCacheDir, safeName);

  if (!fs.existsSync(targetCover) || fs.statSync(targetCover).size === 0) {
    try {
      execFileSync(
        "ffmpeg",
        ["-y", "-i", filePath, "-an", "-vcodec", "copy", targetCover],
        {
          timeout: 30000,
        },
      );
    } catch (e) {
      return rep.code(404).send({ error: "No cover" });
    }
  }

  if (!fs.existsSync(targetCover) || fs.statSync(targetCover).size === 0) {
    return rep.code(404).send({ error: "No cover" });
  }

  const buf = fs.readFileSync(targetCover);
  const isPng =
    buf.length >= 8 && buf.toString("hex", 0, 8) === "89504e470d0a1a0a";
  return rep
    .header("Content-Type", isPng ? "image/png" : "image/jpeg")
    .header("Cache-Control", COVER_CACHE_CONTROL)
    .send(buf);
}

function serveAlbumCover(albumId: string, rep: any) {
  const a = getDb()
    .prepare("SELECT folder_path FROM albums WHERE id = ?")
    .get(albumId) as any;
  if (a?.folder_path) {
    const cached = getCachedCover(a.folder_path);
    const cover = cached || path.join(a.folder_path, "cover.jpg");
    if (fs.existsSync(cover) && fs.statSync(cover).size > 0) {
      const buf = fs.readFileSync(cover);
      const isPng =
        buf.length >= 8 && buf.toString("hex", 0, 8) === "89504e470d0a1a0a";
      return rep
        .header("Content-Type", isPng ? "image/png" : "image/jpeg")
        .header("Cache-Control", COVER_CACHE_CONTROL)
        .send(buf);
    }
  }
  const t = getDb()
    .prepare("SELECT file_path FROM tracks WHERE album_id = ? LIMIT 1")
    .get(albumId) as any;
  return serveCoverFromTrack(t?.file_path, rep);
}

export async function coverRoutes(app: FastifyInstance) {
  app.get("/track/:id", async (req, rep) => {
    const { id } = req.params as any;
    const t = getDb()
      .prepare("SELECT album_id, file_path FROM tracks WHERE id = ?")
      .get(id) as any;
    if (t?.album_id) {
      const a = getDb()
        .prepare("SELECT folder_path FROM albums WHERE id = ?")
        .get(t.album_id) as any;
      if (a?.folder_path) {
        const cached = getCachedCover(a.folder_path);
        const cover = cached || path.join(a.folder_path, "cover.jpg");
        if (fs.existsSync(cover) && fs.statSync(cover).size > 0) {
          const buf = fs.readFileSync(cover);
          const isPng =
            buf.length >= 8 && buf.toString("hex", 0, 8) === "89504e470d0a1a0a";
          return rep
            .header("Content-Type", isPng ? "image/png" : "image/jpeg")
            .header("Cache-Control", COVER_CACHE_CONTROL)
            .send(buf);
        }
      }
    }
    return serveCoverFromTrack(t?.file_path, rep);
  });

  app.get("/album/:id", async (req, rep) => {
    const { id } = req.params as any;
    return serveAlbumCover(id, rep);
  });

function detectImageContentType(buf: Buffer, filePath?: string): string {
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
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
    const mime: Record<string, string> = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
      ".gif": "image/gif",
    };
    if (mime[ext]) return mime[ext];
  }
  return "image/jpeg";
}

function sendImageFile(
  filePath: string,
  rep: any,
  cacheControl = ARTIST_COVER_CACHE_CONTROL,
) {
  const buf = fs.readFileSync(filePath);
  return rep
    .header("Content-Type", detectImageContentType(buf, filePath))
    .header("Cache-Control", cacheControl)
    .send(buf);
}

  app.get("/artist/:id", async (req, rep) => {
    const { id } = req.params as any;
    const a = getDb()
      .prepare("SELECT id, cover_path FROM artists WHERE id = ?")
      .get(id) as any;
    if (!a?.cover_path) {
      return rep.code(404).send({ error: "Artist cover not found" });
    }

    const coverPath: string = String(a.cover_path).trim();
    if (/^https?:\/\//i.test(coverPath)) {
      const artistsCacheDir = path.join(config.coversCacheDir, "artists");
      const cachedImg = path.join(artistsCacheDir, `${id}.img`);
      if (fs.existsSync(cachedImg) && fs.statSync(cachedImg).isFile() && fs.statSync(cachedImg).size > 0) {
        return sendImageFile(cachedImg, rep);
      }

      try {
        const res = await fetch(coverPath, { signal: AbortSignal.timeout(10000) });
        const contentType = (res.headers.get("content-type") || "").toLowerCase();
        if (!res.ok || !contentType.startsWith("image/")) {
          return rep.code(404).send({ error: "Artist cover not found" });
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length === 0) {
          return rep.code(404).send({ error: "Artist cover not found" });
        }
        if (!fs.existsSync(artistsCacheDir)) {
          fs.mkdirSync(artistsCacheDir, { recursive: true });
        }
        const tmpPath = path.join(artistsCacheDir, `${id}.tmp`);
        fs.writeFileSync(tmpPath, buf);
        fs.renameSync(tmpPath, cachedImg);
        return rep.header("Content-Type", detectImageContentType(buf)).send(buf);
      } catch {
        return rep.code(404).send({ error: "Artist cover not found" });
      }
    }

    const clean = coverPath.replace(/^(\/api)?\/covers\/?/, "");
    if (!clean) {
      return rep.code(404).send({ error: "Artist cover not found" });
    }

    const cached = path.join(config.coversCacheDir, clean);
    if (fs.existsSync(cached) && fs.statSync(cached).isFile() && fs.statSync(cached).size > 0) {
      return sendImageFile(cached, rep);
    }

    const resolvedLib = path.resolve(config.musicLibraryPath);
    const resolved = path.resolve(path.join(resolvedLib, clean));
    if (
      resolved.startsWith(resolvedLib + path.sep) &&
      fs.existsSync(resolved) &&
      fs.statSync(resolved).isFile() &&
      fs.statSync(resolved).size > 0
    ) {
      return sendImageFile(resolved, rep);
    }

    return rep.code(404).send({ error: "Artist cover not found" });
  });

  app.get("/*", async (req, rep) => {
    const rawPath =
      (req.params as any)["*"] ||
      req.url.replace(/^(\/api)?\/covers\/?/, "");
    if (!rawPath) return rep.code(400).send({ error: "Bad Request" });

    // 1. Checa primeiro no cache local de capas permanente
    const inCoversCache = path.join(config.coversCacheDir, rawPath);
    if (fs.existsSync(inCoversCache) && fs.statSync(inCoversCache).isFile()) {
      const ext = path.extname(inCoversCache).toLowerCase();
      const mime: Record<string, string> = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
        ".gif": "image/gif",
      };
      return rep
        .header("Content-Type", mime[ext] || "application/octet-stream")
        .header("Cache-Control", COVER_CACHE_CONTROL)
        .send(fs.createReadStream(inCoversCache));
    }

    // 2. Fallback para arquivos dentro da biblioteca de músicas
    const lib = config.musicLibraryPath;
    const reqPath = path.join(lib, rawPath);
    const resolved = path.resolve(reqPath);
    const resolvedLib = path.resolve(lib);
    if (!resolved.startsWith(resolvedLib))
      return rep.code(403).send({ error: "Forbidden" });
    if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
      return rep.code(404).send({ error: "Not Found" });
    }
    const ext = path.extname(resolved).toLowerCase();
    const mime: Record<string, string> = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
      ".gif": "image/gif",
    };
    return rep
      .header("Content-Type", mime[ext] || "application/octet-stream")
      .header("Cache-Control", COVER_CACHE_CONTROL)
      .send(fs.createReadStream(resolved));
  });
}
