import {
  createPlaylistFromRadioTracks,
  findRadioSlotByJobId,
  getArtistRadioRow,
  getArtistSummaryById,
  listReadyRadioTrackIds,
  markRadioSlotFailed,
  markRadioSlotReady,
  promoteTrackToLibraryInDb,
} from "../../infrastructure/repositories/radioRepository.js";
import {
  interleaveByArtist,
  isArtistBlocked,
  normalizeArtistName,
  normalizeTrackKey,
  selectRadioCandidates,
  type BlockedArtistRow,
  type CandidateTrack,
  type SimilarArtistCandidate,
} from "./radioNormalization.js";
import {
  blockArtistForUser,
  getBlockedArtists,
  unblockArtistForUser,
} from "./artistBlockService.js";
import {
  enqueueArtistMetadataWarmup,
  getSimilarArtistsCached,
  scheduleArtistMetadataBackfill,
} from "./similarArtistsService.js";
import { getAutoplayTracks } from "./autoplayService.js";
import {
  buildRadioResponse,
  generateArtistRadio,
  recalculateRadioCounters,
} from "./radioGenerationService.js";

export type { SimilarArtistCandidate, BlockedArtistRow, CandidateTrack };

export {
  normalizeArtistName,
  normalizeTrackKey,
  interleaveByArtist,
  selectRadioCandidates,
  getBlockedArtists,
  isArtistBlocked,
  blockArtistForUser,
  unblockArtistForUser,
  getSimilarArtistsCached,
  enqueueArtistMetadataWarmup,
  scheduleArtistMetadataBackfill,
  getAutoplayTracks,
  recalculateRadioCounters,
  generateArtistRadio,
};

export function promoteTrackToLibrary(trackId: string): void {
  promoteTrackToLibraryInDb(trackId);
}

export function getArtistRadio(userId: string, artistId: string) {
  return buildRadioResponse(userId, artistId);
}

export function onRadioTrackReady(jobId: string, trackId: string): void {
  const slot = findRadioSlotByJobId(jobId);
  if (!slot) return;
  markRadioSlotReady(slot.radio_id, slot.position, trackId);
  recalculateRadioCounters(slot.radio_id);
}

export function onRadioTrackFailed(jobId: string): void {
  const slot = findRadioSlotByJobId(jobId);
  if (!slot) return;
  markRadioSlotFailed(slot.radio_id, slot.position);
  recalculateRadioCounters(slot.radio_id);
}

export function saveArtistRadioAsPlaylist(
  userId: string,
  artistId: string,
  customName?: string,
) {
  const radio = getArtistRadioRow(userId, artistId);
  if (!radio) {
    const err: any = new Error("Radio not found");
    err.statusCode = 404;
    throw err;
  }

  const artist = getArtistSummaryById(artistId);
  const readyTracks = listReadyRadioTrackIds(radio.id);
  if (readyTracks.length === 0) {
    const err: any = new Error("No ready tracks to save");
    err.statusCode = 400;
    throw err;
  }

  const artistLabel = artist?.name || "Artista";
  const name = String(customName || "").trim() || `Rádio de ${artistLabel}`;
  return createPlaylistFromRadioTracks({
    userId,
    name,
    description: `Salva a partir da Rádio de ${artistLabel}`,
    trackIds: readyTracks.map((r) => r.track_id),
  });
}
