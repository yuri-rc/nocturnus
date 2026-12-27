import type Database from "better-sqlite3";
import { findAlbumSummaryByArtistAndTitle } from "../../infrastructure/repositories/albumRepository.js";

export function buildDownloadSessions(db: Database.Database, rows: any[]) {
  const map = new Map<string, any>();
  for (const j of rows) {
    let p: any;
    try {
      p = JSON.parse(j.payload);
    } catch {
      p = {};
    }
    const q = p.query || {};
    const artist = q.artist || "Desconhecido";
    const album = q.album && q.album !== "Unknown" ? q.album : "";
    const key = `${artist.toLowerCase()}::${album.toLowerCase()}`;
    if (!map.has(key)) {
      let albumId: string | null = null;
      let coverPath: string | null = null;
      if (album) {
        const albumRow = findAlbumSummaryByArtistAndTitle(artist, album, db);
        if (albumRow) {
          albumId = albumRow.id;
          coverPath = albumRow.cover_path || null;
        }
      }
      map.set(key, {
        key,
        title: album || "Músicas avulsas",
        artist,
        albumId,
        coverPath,
        tracks: [],
      });
    }
    const s = map.get(key);
    s.tracks.push({
      jobId: j.id,
      status: j.status,
      error: j.error_message,
      title: q.title || "(sem título)",
      artist: q.trackArtist || q.artist || "",
      album: q.album || "",
      isrc: q.isrc || null,
      duration: q.duration || null,
      sourceUrl: p.sourceUrl || null,
      query: q,
      retryCount: j.retry_count,
    });
  }
  const sessions = [...map.values()];
  for (const s of sessions) {
    s.total = s.tracks.length;
    s.failed = s.tracks.filter((t: any) => t.status === "failed").length;
    s.pending = s.tracks.filter((t: any) => t.status === "pending").length;
    s.running = s.tracks.filter((t: any) => t.status === "running").length;
    s.completed = s.tracks.filter((t: any) => t.status === "completed").length;
  }
  return sessions;
}
