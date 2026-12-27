import fs from "fs";
import path from "path";
import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { deezerGetArtistImage } from "../../infrastructure/providers/index.js";
import { updateArtistCoverPath } from "../../infrastructure/repositories/retrospectiveRepository.js";
import type {
  RetrospectiveSoundtrack,
  SoundtrackItem,
  TopAlbumItem,
  TopArtistItem,
  TopTrackItem,
} from "../types/retrospective.js";

export function buildSoundtrack(
  topTracks: TopTrackItem[],
  topArtists: TopArtistItem[],
  topAlbums: TopAlbumItem[],
  extraPool: SoundtrackItem[] = [],
): RetrospectiveSoundtrack {
  const toSoundtrackItem = (t?: TopTrackItem): SoundtrackItem | null => {
    if (!t) return null;
    return {
      trackId: t.trackId,
      title: t.title,
      artistName: t.artistName,
      startSeconds: Math.floor((t.duration || 0) * 0.28),
    };
  };

  const pool: SoundtrackItem[] = [];
  const seenPool = new Set<string>();
  const pushPool = (item: SoundtrackItem | null) => {
    if (item && item.trackId && !seenPool.has(item.trackId)) {
      seenPool.add(item.trackId);
      pool.push(item);
    }
  };
  topTracks.forEach((t) => pushPool(toSoundtrackItem(t)));
  extraPool.forEach((e) => pushPool(e));

  const findById = (trackId?: string | null): SoundtrackItem | null =>
    trackId ? pool.find((p) => p.trackId === trackId) || null : null;

  const pickDistinct = (
    used: Set<string>,
    lastTrackId: string | null,
    preferred: Array<SoundtrackItem | null>,
  ): SoundtrackItem | null => {
    for (const cand of preferred) {
      if (cand && !used.has(cand.trackId) && cand.trackId !== lastTrackId) {
        used.add(cand.trackId);
        return cand;
      }
    }
    for (const cand of pool) {
      if (!used.has(cand.trackId) && cand.trackId !== lastTrackId) {
        used.add(cand.trackId);
        return cand;
      }
    }
    for (const cand of [...preferred, ...pool]) {
      if (cand && cand.trackId !== lastTrackId) return cand;
    }
    return preferred.find(Boolean) || pool[0] || null;
  };

  // Regra anti-spoiler: A intro utiliza a 2ª música mais ouvida (fallback 3ª / 1ª)
  const introItem = toSoundtrackItem(topTracks[1] || topTracks[2] || topTracks[0]);
  const topTrackItem = toSoundtrackItem(topTracks[0]);
  const artistTrackItem =
    findById(topArtists[0]?.topTrackId) || toSoundtrackItem(topTracks[1]) || topTrackItem;
  const albumTrackItem =
    findById(topAlbums[0]?.topTrackId) || toSoundtrackItem(topTracks[2]) || topTrackItem;

  const used = new Set<string>();
  if (introItem) used.add(introItem.trackId);
  if (topTrackItem) used.add(topTrackItem.trackId);
  const m03 = pickDistinct(used, topTrackItem?.trackId || null, [toSoundtrackItem(topTracks[2]), toSoundtrackItem(topTracks[1]), toSoundtrackItem(topTracks[3])]);
  const m04 = pickDistinct(used, m03?.trackId || null, [findById(topArtists[0]?.topTrackId), findById(topArtists[1]?.topTrackId), toSoundtrackItem(topTracks[3])]);
  const m05 = pickDistinct(used, m04?.trackId || null, [extraPool[0] || null, toSoundtrackItem(topTracks[4]), toSoundtrackItem(topTracks[1])]);
  const m06 = topTrackItem && topTrackItem.trackId !== m05?.trackId
    ? topTrackItem
    : pickDistinct(new Set(), m05?.trackId || null, [topTrackItem, introItem]);

  const usedAnnual = new Set<string>();
  if (introItem) usedAnnual.add(introItem.trackId);
  if (topTrackItem) usedAnnual.add(topTrackItem.trackId);
  const a03 = pickDistinct(usedAnnual, topTrackItem?.trackId || null, [toSoundtrackItem(topTracks[2]), toSoundtrackItem(topTracks[1]), toSoundtrackItem(topTracks[3])]);
  const a04 = pickDistinct(usedAnnual, a03?.trackId || null, [findById(topAlbums[0]?.topTrackId), findById(topAlbums[1]?.topTrackId), toSoundtrackItem(topTracks[3])]);
  const a05 = pickDistinct(usedAnnual, a04?.trackId || null, [findById(topArtists[0]?.topTrackId), findById(topArtists[1]?.topTrackId), toSoundtrackItem(topTracks[4])]);
  const a06 = pickDistinct(usedAnnual, a05?.trackId || null, [toSoundtrackItem(topTracks[3]), toSoundtrackItem(topTracks[4]), findById(topArtists[2]?.topTrackId)]);
  const a07 = pickDistinct(usedAnnual, a06?.trackId || null, [extraPool[0] || null, findById(topAlbums[2]?.topTrackId), toSoundtrackItem(topTracks[4])]);
  const a08 = pickDistinct(usedAnnual, a07?.trackId || null, [extraPool[1] || null, findById(topArtists[3]?.topTrackId), toSoundtrackItem(topTracks[1])]);
  const a09 = pickDistinct(usedAnnual, a08?.trackId || null, [findById(topArtists[4]?.topTrackId), toSoundtrackItem(topTracks[4]), toSoundtrackItem(topTracks[2])]);
  const a10 = topTrackItem && topTrackItem.trackId !== a09?.trackId
    ? topTrackItem
    : pickDistinct(new Set(), a09?.trackId || null, [topTrackItem, introItem]);

  return {
    intro: introItem,
    topTrack: topTrackItem,
    topArtist: artistTrackItem,
    topAlbum: albumTrackItem,
    summary: topTrackItem,
    chapters: {
      "M-01": introItem, "M-02": topTrackItem, "M-03": m03, "M-04": m04, "M-05": m05, "M-06": m06,
      "A-01": introItem, "A-02": topTrackItem, "A-03": a03, "A-04": a04, "A-05": a05,
      "A-06": a06, "A-07": a07, "A-08": a08, "A-09": a09, "A-10": a10,
    },
  };
}

export async function ensureArtistCovers(
  db: Database.Database,
  candidates: Array<{ artistId?: string | null; name: string; coverUrl: string | null }>,
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  const pending = candidates
    .filter((c) => {
      if (!c.artistId || !c.name) return false;
      if (!c.coverUrl) return true;
      return !fs.existsSync(path.join(config.coversCacheDir, path.basename(c.coverUrl)));
    })
    .slice(0, 6);

  if (pending.length === 0) return resolved;

  const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
    Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

  await Promise.allSettled(
    pending.map(async (artist) => {
      const artistId = artist.artistId!;
      try {
        const artistImgUrl = await withTimeout(deezerGetArtistImage(artist.name), 2500);
        if (!artistImgUrl) return;
        const res = await fetch(artistImgUrl, { signal: AbortSignal.timeout(2500) });
        if (!res.ok) return;
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.length === 0) return;

        const fileName = `artist__${artistId}.jpg`;
        fs.writeFileSync(path.join(config.coversCacheDir, fileName), buffer);
        const coverPath = `/covers/${fileName}`;
        updateArtistCoverPath(artistId, coverPath, db);
        resolved.set(artistId, coverPath);
      } catch {
        // Falha silenciosa para não bloquear a retrospectiva
      }
    }),
  );

  return resolved;
}
