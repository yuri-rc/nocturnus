import { config } from "../../config/index.js";
import {
  DomainError,
  NotFoundError,
  ValidationError,
} from "../errors/domainErrors.js";
import {
  blockArtistForUser,
  generateArtistRadio,
  getArtistRadio,
  getAutoplayTracks,
  getBlockedArtists,
  saveArtistRadioAsPlaylist,
  unblockArtistForUser,
} from "./radioService.js";
import {
  generateWeeklyDiscoveryForUser,
  getDiscoverWeekly,
  saveDiscoverWeeklyAsPlaylist,
} from "./weeklyDiscoveryService.js";

function rethrowAsDomainError(err: any, fallbackMessage: string): never {
  if (err instanceof DomainError) throw err;
  const status =
    typeof err?.statusCode === "number" ? err.statusCode : 500;
  throw new DomainError(err?.message || fallbackMessage, status);
}

export async function getAutoplayFromQuery(
  userId: string,
  query: { seedTrackId?: string; exclude?: string; limit?: string },
) {
  if (!query.seedTrackId?.trim()) {
    throw new ValidationError("seedTrackId is required");
  }
  const excludeIds = query.exclude
    ? query.exclude
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
        .slice(0, 50)
    : [];
  const parsedLimit = Math.max(
    1,
    Math.min(20, parseInt(String(query.limit || "10"), 10) || 10),
  );
  const tracks = await getAutoplayTracks(
    userId,
    [query.seedTrackId.trim()],
    excludeIds,
    parsedLimit,
  );
  return { tracks };
}

export async function getAutoplayFromBody(
  userId: string,
  body: {
    seedTrackIds?: unknown;
    seedTrackId?: unknown;
    excludeIds?: unknown;
    limit?: unknown;
  } = {},
) {
  const rawSeeds: string[] = [];
  if (Array.isArray(body.seedTrackIds)) {
    for (const item of body.seedTrackIds) {
      const s = String(item || "").trim();
      if (s) rawSeeds.push(s);
    }
  }
  if (typeof body.seedTrackId === "string" && body.seedTrackId.trim()) {
    rawSeeds.push(body.seedTrackId.trim());
  }

  const seedTrackIds = Array.from(new Set(rawSeeds)).slice(0, 100);
  if (seedTrackIds.length === 0) {
    throw new ValidationError("seedTrackIds is required");
  }

  const rawExclude = Array.isArray(body.excludeIds) ? body.excludeIds : [];
  const excludeIds = Array.from(
    new Set(
      rawExclude.map((item) => String(item || "").trim()).filter(Boolean),
    ),
  ).slice(0, 5000);

  const parsedLimit = Math.max(
    1,
    Math.min(20, Math.floor(Number(body.limit) || 10)),
  );

  const tracks = await getAutoplayTracks(
    userId,
    seedTrackIds,
    excludeIds,
    parsedLimit,
  );
  return { tracks };
}

export function getArtistRadioDetails(userId: string, artistId: string) {
  return getArtistRadio(userId, artistId);
}

export async function triggerArtistRadioGeneration(
  userId: string,
  artistId: string,
) {
  try {
    return await generateArtistRadio(userId, artistId);
  } catch (err) {
    rethrowAsDomainError(err, "Failed to generate radio");
  }
}

export function saveArtistRadioPlaylist(
  userId: string,
  artistId: string,
  name?: string,
) {
  try {
    const playlist = saveArtistRadioAsPlaylist(userId, artistId, name);
    return { playlist };
  } catch (err) {
    rethrowAsDomainError(err, "Failed to save playlist");
  }
}

export function listBlockedArtists(userId: string) {
  const blockedArtists = getBlockedArtists(userId).map((r) => ({
    artistNameNorm: r.artist_name_norm,
    artistName: r.artist_name,
    mbid: r.mbid,
    deezerId: r.deezer_id,
    createdAt: r.created_at,
  }));
  return { blockedArtists };
}

export function blockArtist(
  userId: string,
  body: { artistName?: string; mbid?: string; deezerId?: number } = {},
) {
  if (!body.artistName?.trim()) {
    throw new ValidationError("artistName is required");
  }
  try {
    const { blocked, removedRadioTracks } = blockArtistForUser(userId, {
      artistName: body.artistName,
      mbid: body.mbid,
      deezerId: body.deezerId,
    });
    return {
      blockedArtist: {
        artistNameNorm: blocked.artist_name_norm,
        artistName: blocked.artist_name,
        mbid: blocked.mbid,
        deezerId: blocked.deezer_id,
        createdAt: blocked.created_at,
      },
      removedRadioTracks,
    };
  } catch (err: any) {
    throw new ValidationError(err?.message || "Invalid request");
  }
}

export function unblockArtist(userId: string, artistNameNorm: string): void {
  const removed = unblockArtistForUser(
    userId,
    decodeURIComponent(artistNameNorm),
  );
  if (!removed) {
    throw new NotFoundError("Blocked artist not found");
  }
}

export function getUserDiscoverWeekly(userId: string) {
  return getDiscoverWeekly(userId);
}

export function saveDiscoverWeeklyPlaylist(userId: string, name?: string) {
  try {
    const playlist = saveDiscoverWeeklyAsPlaylist(userId, name);
    return { playlist };
  } catch (err) {
    rethrowAsDomainError(err, "Failed to save playlist");
  }
}

export async function debugGenerateDiscoverWeekly(
  userId: string,
  body: { weekKey?: string } = {},
  nodeEnv: string = config.nodeEnv,
) {
  if (nodeEnv === "production") {
    throw new NotFoundError("Not found");
  }
  try {
    return await generateWeeklyDiscoveryForUser(userId, {
      weekKey: body.weekKey?.trim() || undefined,
      force: true,
      ignoreActivityThreshold: true,
    });
  } catch (err) {
    rethrowAsDomainError(err, "Failed to generate Discover Weekly");
  }
}
