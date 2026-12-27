import {
  createPlaylistFromWeeklyDiscoveryTracks,
  deleteBlockedArtistFromWeeklyDiscoveryInDb,
  findWeeklySlotByJobId,
  getReadyWeeklyDiscoveryTrackRows,
  getWeeklyDiscoveryRow,
  listReadyWeeklyDiscoveryTrackIds,
  markWeeklySlotFailed,
  markWeeklySlotReady,
} from "../../infrastructure/repositories/weeklyDiscoveryRepository.js";
import {
  getCurrentIsoWeekKeyBRT,
  type GenerateWeeklyDiscoveryOptions,
} from "./weeklyDiscoveryHelpers.js";
import {
  generateWeeklyDiscovery,
  hasMinimumActivityForWeeklyDiscovery,
  recalculateWeeklyDiscoveryCounters,
} from "./weeklyDiscoveryGenerationService.js";

export type { GenerateWeeklyDiscoveryOptions };
export {
  getCurrentIsoWeekKeyBRT,
  hasMinimumActivityForWeeklyDiscovery,
  recalculateWeeklyDiscoveryCounters,
};

export function onWeeklyDiscoveryTrackReady(
  jobId: string,
  trackId: string,
): void {
  const slot = findWeeklySlotByJobId(jobId);
  if (!slot) return;
  markWeeklySlotReady(slot.discovery_id, slot.position, trackId);
  recalculateWeeklyDiscoveryCounters(slot.discovery_id);
}

export function onWeeklyDiscoveryTrackFailed(jobId: string): void {
  const slot = findWeeklySlotByJobId(jobId);
  if (!slot) return;
  markWeeklySlotFailed(slot.discovery_id, slot.position);
  recalculateWeeklyDiscoveryCounters(slot.discovery_id);
}

export function removeBlockedArtistFromWeeklyDiscovery(
  userId: string,
  artistNameNorm: string,
): number {
  const { discoveryId, removedCount } =
    deleteBlockedArtistFromWeeklyDiscoveryInDb(userId, artistNameNorm);
  if (discoveryId && removedCount > 0) {
    recalculateWeeklyDiscoveryCounters(discoveryId);
  }
  return removedCount;
}

export function getDiscoverWeekly(userId: string) {
  const discovery = getWeeklyDiscoveryRow(userId);
  if (!discovery) {
    return { discovery: null, tracks: [] };
  }

  const rows = getReadyWeeklyDiscoveryTrackRows(discovery.id);
  let seedArtists: string[] = [];
  try {
    seedArtists = discovery.seed_artists_json
      ? JSON.parse(discovery.seed_artists_json)
      : [];
  } catch {
    seedArtists = [];
  }

  const tracks = rows.map((r) => ({
    id: r.id,
    album_id: r.album_id,
    album_title: r.album_title || "Álbum",
    album_year: r.album_year ?? null,
    album_cover: r.album_cover || null,
    artist_id: r.track_artist_id || "",
    artist_name: r.artist_name || r.album_artist_name || r.slot_artist_name,
    artist_cover: r.artist_cover || null,
    title: r.title || r.track_title,
    file_path: r.file_path,
    track_number: r.track_number ?? r.position + 1,
    duration: r.duration ?? 0,
    isrc: r.isrc ?? null,
    cover_path: r.cover_path || r.album_cover || null,
    origin: r.origin || "library",
    position: r.position,
  }));

  const covers: string[] = [];
  for (const t of tracks) {
    if (t.cover_path && !covers.includes(t.cover_path)) {
      covers.push(t.cover_path);
      if (covers.length >= 4) break;
    }
  }

  return {
    discovery: {
      id: discovery.id,
      userId: discovery.user_id,
      weekKey: discovery.week_key,
      status: discovery.status,
      targetCount: discovery.target_count,
      readyCount: discovery.ready_count,
      failedCount: discovery.failed_count,
      seedArtists,
      covers,
      generatedAt: discovery.generated_at,
      updatedAt: discovery.updated_at,
    },
    tracks,
  };
}

export async function generateWeeklyDiscoveryForUser(
  userId: string,
  options: GenerateWeeklyDiscoveryOptions = {},
) {
  return generateWeeklyDiscovery(userId, options, getDiscoverWeekly);
}

export function saveDiscoverWeeklyAsPlaylist(
  userId: string,
  customName?: string,
) {
  const discovery = getWeeklyDiscoveryRow(userId);
  if (!discovery) {
    const err: any = new Error("Discover Weekly not found");
    err.statusCode = 404;
    throw err;
  }

  const readyTracks = listReadyWeeklyDiscoveryTrackIds(discovery.id);
  if (readyTracks.length === 0) {
    const err: any = new Error("No ready tracks to save");
    err.statusCode = 400;
    throw err;
  }

  const name =
    String(customName || "").trim() ||
    `Descobertas da Semana (${discovery.week_key})`;
  return createPlaylistFromWeeklyDiscoveryTracks({
    userId,
    name,
    description: `Salva a partir de Descobertas da Semana (${discovery.week_key})`,
    trackIds: readyTracks.map((r) => r.track_id),
  });
}
