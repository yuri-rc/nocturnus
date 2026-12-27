import type Database from "better-sqlite3";
import {
  generateId,
  getDb,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import {
  findAlbumHistoryCard,
  findArtistHistoryCard,
  findPlaylistHistoryCard,
  listFrequentlyPlayedGroups,
  listPlaylistCoverRows,
  listRecentAlbumIds,
  listRecentArtistIds,
  listRecentlyPlayedGroups,
  listRecentSharedPlaylistIds,
  recordPlaybackHistory,
  recordPlaybackHistoryBatch,
  type HistoryGroupRow,
} from "../../infrastructure/repositories/homeRepository.js";
import { ValidationError } from "../errors/domainErrors.js";

const VALID_ITEM_TYPES = new Set(["playlist", "album", "artist"]);

export function resolvePlayedAt(raw: unknown): number {
  const now = nowSeconds();
  if (
    typeof raw === "number" &&
    Number.isFinite(raw) &&
    raw > 0 &&
    raw <= now + 300
  ) {
    return Math.round(raw);
  }
  return now;
}

export function enrichHistoryItems(
  db: Database.Database,
  rows: HistoryGroupRow[],
): any[] {
  const results: any[] = [];

  for (const r of rows) {
    if (r.item_type === "album") {
      const al = findAlbumHistoryCard(r.item_id, db);
      if (!al) continue;
      results.push({
        id: al.id,
        type: "album",
        title: al.title,
        subtitle: al.artist_name || "Álbum",
        coverPath: al.cover_path || `/covers/album/${al.id}`,
        artistId: al.artist_id,
        artistName: al.artist_name,
        playCount: r.play_count,
        lastPlayedAt: r.last_played_at,
      });
    } else if (r.item_type === "playlist") {
      const p = findPlaylistHistoryCard(r.item_id, db);
      if (!p) continue;

      let covers: string[] = [];
      if (p.cover_path) {
        covers = [p.cover_path];
      } else {
        const coverRows = listPlaylistCoverRows(p.id, db);
        const distinctCovers: string[] = [];
        const seenKeys = new Set<string>();
        for (const cr of coverRows) {
          const cover =
            cr.track_cover || cr.album_cover || `/covers/album/${cr.album_id}`;
          const key = cr.album_id || cr.track_id;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            distinctCovers.push(cover);
            if (distinctCovers.length === 4) break;
          }
        }
        covers = distinctCovers;
      }

      results.push({
        id: p.id,
        type: "playlist",
        title: p.name,
        subtitle: "Playlist",
        coverPath: p.cover_path || (covers.length > 0 ? covers[0] : null),
        covers,
        trackCount: p.track_count || 0,
        playCount: r.play_count,
        lastPlayedAt: r.last_played_at,
      });
    } else if (r.item_type === "artist") {
      const ar = findArtistHistoryCard(r.item_id, db);
      if (!ar) continue;
      results.push({
        id: ar.id,
        type: "artist",
        title: ar.name,
        subtitle: "Artista",
        coverPath: ar.cover_path || null,
        artistId: ar.id,
        artistName: ar.name,
        playCount: r.play_count,
        lastPlayedAt: r.last_played_at,
      });
    }
  }

  return results;
}

export function recordPlay(
  userId: string,
  body: any,
  db: Database.Database = getDb(),
) {
  const { itemType, itemId, trackId, playedAt } = body || {};
  if (!itemType || !itemId || !trackId) {
    throw new ValidationError("itemType, itemId and trackId are required");
  }
  if (!VALID_ITEM_TYPES.has(itemType)) {
    throw new ValidationError(
      `Invalid itemType: ${itemType}. Valid options: playlist, album, artist`,
    );
  }

  const ts = resolvePlayedAt(playedAt);
  const id = generateId();
  recordPlaybackHistory(
    { id, userId, itemType, itemId, trackId, playedAt: ts },
    db,
  );
  return { success: true, id, playedAt: ts };
}

export function recordPlayBatch(
  userId: string,
  body: any,
  db: Database.Database = getDb(),
) {
  if (!body || !Array.isArray(body.records)) {
    throw new ValidationError("records array is required");
  }
  if (body.records.length > 200) {
    throw new ValidationError("Maximum 200 records allowed per batch");
  }

  const validItems = body.records
    .filter(
      (item: any) =>
        item &&
        typeof item.itemType === "string" &&
        VALID_ITEM_TYPES.has(item.itemType) &&
        typeof item.itemId === "string" &&
        item.itemId.trim() &&
        typeof item.trackId === "string" &&
        item.trackId.trim(),
    )
    .map((item: any) => ({
      id: generateId(),
      itemType: item.itemType,
      itemId: item.itemId,
      trackId: item.trackId,
      playedAt: resolvePlayedAt(item.playedAt),
    }));

  const inserted = recordPlaybackHistoryBatch(userId, validItems, db);
  return { processed: body.records.length, inserted };
}

export function getRecentlyPlayed(
  userId: string,
  db: Database.Database = getDb(),
) {
  const rows = listRecentlyPlayedGroups(userId, 10, db);
  return { items: enrichHistoryItems(db, rows) };
}

export function getFrequentlyPlayed(
  userId: string,
  db: Database.Database = getDb(),
) {
  const rows = listFrequentlyPlayedGroups(userId, 10, db);
  return { items: enrichHistoryItems(db, rows) };
}

export function getDiscover(db: Database.Database = getDb()) {
  const albumRows = listRecentAlbumIds(12, db);
  const artistRows = listRecentArtistIds(12, db);
  const sharedPlaylistRows = listRecentSharedPlaylistIds(12, db);

  return {
    recentAlbums: enrichHistoryItems(
      db,
      albumRows.map((a) => ({
        item_type: "album",
        item_id: a.id,
        play_count: 0,
        last_played_at: a.created_at || 0,
      })),
    ),
    artists: enrichHistoryItems(
      db,
      artistRows.map((a) => ({
        item_type: "artist",
        item_id: a.id,
        play_count: 0,
        last_played_at: a.created_at || 0,
      })),
    ),
    sharedPlaylists: enrichHistoryItems(
      db,
      sharedPlaylistRows.map((p) => ({
        item_type: "playlist",
        item_id: p.id,
        play_count: 0,
        last_played_at: p.created_at || 0,
      })),
    ),
  };
}
