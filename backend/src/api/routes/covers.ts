import { FastifyInstance } from "fastify";
import { config } from "../../config/index.js";
import { getDb } from "../../infrastructure/database/client.js";
import { getCachedCover } from "../../core/services/streamingService.js";
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

function serveCoverFromTrack(filePath: string, rep: any) {
  if (!filePath || !fs.existsSync(filePath)) {
    return rep.code(404).send({ error: "File not found" });
  }
  const dir = path.dirname(filePath);
  const cover = getCachedCover(dir) || path.join(dir, "cover.jpg");
  if (!fs.existsSync(cover)) {
    try {
      execFileSync(
        "ffmpeg",
        ["-y", "-i", filePath, "-an", "-vcodec", "copy", cover],
        {
          timeout: 30000,
        },
      );
    } catch (e) {
      return rep.code(404).send({ error: "No cover" });
    }
  }
  if (!fs.existsSync(cover)) return rep.code(404).send({ error: "No cover" });
  const buf = fs.readFileSync(cover);
  const isPng =
    buf.length >= 8 && buf.toString("hex", 0, 8) === "89504e470d0a1a0a";
  return rep
    .header("Content-Type", isPng ? "image/png" : "image/jpeg")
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
        .send(buf);
    }
  }
  const t = getDb()
    .prepare("SELECT file_path FROM tracks WHERE album_id = ? LIMIT 1")
    .get(albumId) as any;
  return serveCoverFromTrack(t?.file_path, rep);
}

export async function coverRoutes(app: FastifyInstance) {
  app.get("/*", async (req, rep) => {
    const url = req.url.replace("/covers/", "").replace("/covers", "");
    if (!url) return rep.code(400).send({ error: "Bad Request" });
    const lib = config.musicLibraryPath;
    const reqPath = path.join(lib, url);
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
      .send(fs.createReadStream(resolved));
  });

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
}
