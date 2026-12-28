import type Database from "better-sqlite3";
import {
  generateId,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import {
  searchAlbum,
  getAlbumTracks,
} from "../../infrastructure/providers/index.js";
import {
  deezerSearchAlbums,
  deezerGetAlbumDetail,
} from "../../infrastructure/providers/deezer.js";
import { parseDiscNumber } from "./discNumber.js";

export function normalizeSimpleTitle(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function fetchDeezerAlbumYear(
  albumTitle: string,
  artistName: string,
): Promise<number | null> {
  if (!albumTitle || albumTitle === "Unknown") return null;
  try {
    const dz = await deezerSearchAlbums(
      `${albumTitle} ${artistName || ""}`.trim(),
      5,
    );
    if (dz?.[0]?.id) {
      const detail = await deezerGetAlbumDetail(String(dz[0].id));
      if (detail?.release_date) {
        return parseInt(String(detail.release_date).slice(0, 4), 10) || null;
      }
    }
  } catch {}
  return null;
}

export async function fetchDeezerAlbumTracksForHydration(
  albumTitle: string,
  artistName: string,
): Promise<{
  year: number | null;
  tracks: Array<{
    title: string;
    artist: string;
    duration?: number;
    isrc?: string;
    trackNumber?: number;
    discNumber: number;
  }>;
}> {
  const candidates = await deezerSearchAlbums(
    `${albumTitle} ${artistName}`.trim(),
    10,
  );
  if (!candidates.length) return { year: null, tracks: [] };
  const normTarget = normalizeSimpleTitle(albumTitle);
  const normArtist = normalizeSimpleTitle(artistName);
  const best =
    candidates.find(
      (c: any) =>
        normalizeSimpleTitle(String(c.title || "")) === normTarget &&
        normalizeSimpleTitle(String(c.artist?.name || "")) === normArtist,
    ) ||
    candidates.find(
      (c: any) => normalizeSimpleTitle(String(c.title || "")) === normTarget,
    ) ||
    candidates[0];
  if (!best?.id) return { year: null, tracks: [] };

  const detail = await deezerGetAlbumDetail(String(best.id));
  const year = detail?.release_date
    ? parseInt(String(detail.release_date).slice(0, 4), 10) || null
    : null;
  const rawTracks = Array.isArray(detail?.tracks?.data)
    ? detail.tracks.data
    : [];
  return {
    year,
    tracks: rawTracks.map((t: any, idx: number) => ({
      title: String(t.title || ""),
      artist: String(t.artist?.name || detail?.artist?.name || artistName),
      duration: Number(t.duration) || undefined,
      isrc: t.isrc || undefined,
      trackNumber: Number(t.track_position) || idx + 1,
      discNumber: parseDiscNumber(t.disk_number),
    })),
  };
}

const inFlightAlbumHydrations = new Map<
  string,
  Promise<{ inserted: number; updated: number }>
>();

export async function hydrateAlbumTracklist(
  db: Database.Database,
  opts: {
    albumId: string;
    albumTitle: string;
    artistName: string;
    externalAlbumId?: string;
    albumCoverUrl?: string | null;
    entityOrigin?: "library" | "radio";
    preferDeezer?: boolean;
  },
): Promise<{ inserted: number; updated: number }> {
  const existing = inFlightAlbumHydrations.get(opts.albumId);
  if (existing) return existing;

  const task = performHydrateAlbumTracklist(db, opts).finally(() => {
    inFlightAlbumHydrations.delete(opts.albumId);
  });
  inFlightAlbumHydrations.set(opts.albumId, task);
  return task;
}

async function performHydrateAlbumTracklist(
  db: Database.Database,
  opts: {
    albumId: string;
    albumTitle: string;
    artistName: string;
    externalAlbumId?: string;
    albumCoverUrl?: string | null;
    entityOrigin?: "library" | "radio";
    preferDeezer?: boolean;
  },
): Promise<{ inserted: number; updated: number }> {
  let resolvedYear: number | null = null;
  let extTracks: Array<{
    title: string;
    artist: string;
    duration?: number;
    isrc?: string;
    trackNumber?: number;
    discNumber?: number;
  }> = [];

  if (opts.preferDeezer) {
    try {
      const dz = await fetchDeezerAlbumTracksForHydration(
        opts.albumTitle,
        opts.artistName,
      );
      extTracks = dz.tracks;
      resolvedYear = dz.year;
    } catch {}
  }

  if (!extTracks.length) {
    try {
      let extAlbumId = opts.externalAlbumId;
      if (!extAlbumId) {
        const candidates = await searchAlbum(opts.albumTitle, opts.artistName);
        const normTarget = normalizeSimpleTitle(opts.albumTitle);
        const best =
          candidates.find(
            (c) => normalizeSimpleTitle(c.title) === normTarget,
          ) || candidates[0];
        extAlbumId = best?.externalId;
        if (best?.year && !resolvedYear) {
          resolvedYear = best.year;
        }
      }
      if (extAlbumId) {
        extTracks = await getAlbumTracks(extAlbumId);
      }
    } catch (err: any) {
      console.warn(
        `[hydrate] Falha ao buscar faixas no provedor primário para "${opts.albumTitle}", tentando Deezer:`,
        err?.message || err,
      );
    }
  }

  if (!extTracks.length && !opts.preferDeezer) {
    try {
      const dz = await fetchDeezerAlbumTracksForHydration(
        opts.albumTitle,
        opts.artistName,
      );
      extTracks = dz.tracks;
      if (!resolvedYear) resolvedYear = dz.year;
    } catch {}
  }

  if (resolvedYear) {
    db.prepare("UPDATE albums SET year = COALESCE(year, ?) WHERE id = ?").run(
      resolvedYear,
      opts.albumId,
    );
  }

  if (!extTracks.length) return { inserted: 0, updated: 0 };

  const origin = opts.entityOrigin || "library";
  let inserted = 0;
  let updated = 0;

  const tx = db.transaction(() => {
    const existingRows = db
      .prepare(
        "SELECT id, title, disc_number, track_number, isrc, file_path FROM tracks WHERE album_id = ?",
      )
      .all(opts.albumId) as Array<{
      id: string;
      title: string;
      disc_number: number | null;
      track_number: number | null;
      isrc: string | null;
      file_path: string | null;
    }>;

    for (const ext of extTracks) {
      const disc = parseDiscNumber(ext.discNumber);
      const normExtTitle = normalizeSimpleTitle(ext.title);

      const match = existingRows.find(
        (r) =>
          (ext.isrc && r.isrc === ext.isrc) ||
          (ext.trackNumber &&
            r.track_number === ext.trackNumber &&
            normalizeSimpleTitle(r.title) === normExtTitle) ||
          (normalizeSimpleTitle(r.title) === normExtTitle &&
            (r.disc_number ?? 1) === disc),
      );

      if (match) {
        const nextDisc =
          match.disc_number && match.disc_number > 1 ? match.disc_number : disc;
        const nextTrackNumber = match.track_number ?? ext.trackNumber ?? null;
        const needsUpdate =
          nextDisc !== (match.disc_number ?? 1) ||
          (!match.track_number && Boolean(ext.trackNumber)) ||
          (!match.isrc && Boolean(ext.isrc));
        if (needsUpdate) {
          db.prepare(
            `UPDATE tracks
             SET disc_number = ?,
                 track_number = COALESCE(track_number, ?),
                 isrc = COALESCE(isrc, ?),
                 duration = COALESCE(duration, ?)
             WHERE id = ?`,
          ).run(
            nextDisc,
            ext.trackNumber ?? null,
            ext.isrc ?? null,
            ext.duration ?? null,
            match.id,
          );
          match.disc_number = nextDisc;
          match.track_number = nextTrackNumber;
          updated++;
        }
      } else {
        const newId = generateId();
        db.prepare(
          `INSERT INTO tracks (id, album_id, title, file_path, disc_number, track_number, duration, isrc, cover_path, artist_name, origin, created_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          newId,
          opts.albumId,
          ext.title,
          disc,
          ext.trackNumber ?? null,
          ext.duration ?? null,
          ext.isrc ?? null,
          opts.albumCoverUrl ?? null,
          ext.artist || opts.artistName,
          origin,
          nowSeconds(),
        );
        existingRows.push({
          id: newId,
          title: ext.title,
          disc_number: disc,
          track_number: ext.trackNumber ?? null,
          isrc: ext.isrc ?? null,
          file_path: null,
        });
        inserted++;
      }
    }
  });

  tx();
  return { inserted, updated };
}
