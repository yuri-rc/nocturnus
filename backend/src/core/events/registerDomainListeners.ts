import { getDb } from "../../infrastructure/database/client.js";
import {
  enqueueArtistMetadataWarmup,
  onRadioTrackReady,
  onRadioTrackFailed,
  promoteTrackToLibrary,
} from "../services/radioService.js";
import { reconcileReleaseAfterTrackDownload } from "../services/releaseSyncService.js";
import {
  onWeeklyDiscoveryTrackReady,
  onWeeklyDiscoveryTrackFailed,
} from "../services/weeklyDiscoveryService.js";
import { DomainEventBus, domainEventBus } from "./eventBus.js";

let defaultBusRegistered = false;

export function registerDomainListeners(
  bus: DomainEventBus = domainEventBus,
): void {
  if (bus === domainEventBus) {
    if (defaultBusRegistered) return;
    defaultBusRegistered = true;
  }

  bus.on("artist:library-ready", ({ artistName, artistId }) => {
    enqueueArtistMetadataWarmup(artistName, artistId);
  });

  bus.on("track:ingested", (payload) => {
    if (payload.releaseId) {
      reconcileReleaseAfterTrackDownload(
        getDb(),
        payload.releaseId,
        payload.albumId,
        payload.jobId,
      );
    }
  });

  bus.on("track:ingested", (payload) => {
    if (!payload.isRadioJob && payload.existingTrackOrigin === "radio") {
      promoteTrackToLibrary(payload.trackId);
    }
  });

  bus.on("track:ingested", (payload) => {
    if (payload.isRadioJob && payload.weeklyDiscoveryId) {
      onWeeklyDiscoveryTrackReady(payload.jobId, payload.trackId);
    }
  });

  bus.on("track:ingested", (payload) => {
    if (payload.isRadioJob && !payload.weeklyDiscoveryId) {
      onRadioTrackReady(payload.jobId, payload.trackId);
    }
  });

  bus.on("job:failed", (payload) => {
    if (payload.jobType === "radio") {
      onRadioTrackFailed(payload.jobId);
    }
  });

  bus.on("job:failed", (payload) => {
    if (payload.jobType === "radio") {
      onWeeklyDiscoveryTrackFailed(payload.jobId);
    }
  });
}
