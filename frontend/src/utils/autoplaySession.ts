export interface AutoplaySession {
  sessionId: number;
  seedTrackIds: string[];
  blacklist: Set<string>;
  autoplayTrackIds: Set<string>;
  exhausted: boolean;
}

export interface AutoplaySeedCandidate {
  id: string;
  artist?: { id?: string; name?: string };
}

export const AUTOPLAY_MAX_SEEDS = 100;
export const AUTOPLAY_PREFETCH_THRESHOLD = 2;

export function createEmptyAutoplaySession(): AutoplaySession {
  return {
    sessionId: 0,
    seedTrackIds: [],
    blacklist: new Set<string>(),
    autoplayTrackIds: new Set<string>(),
    exhausted: false,
  };
}

export function sampleSeedTrackIds(
  input: Array<AutoplaySeedCandidate | string>,
): string[] {
  const uniqueIds: string[] = [];
  const seenIds = new Set<string>();
  const artistBuckets = new Map<string, string[]>();

  for (const item of input) {
    const id = typeof item === "string" ? item.trim() : String(item?.id || "").trim();
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    uniqueIds.push(id);

    const artistKey =
      typeof item === "string"
        ? id
        : (item.artist?.id || item.artist?.name || "__unknown__")
            .trim()
            .toLowerCase();
    let bucket = artistBuckets.get(artistKey);
    if (!bucket) {
      bucket = [];
      artistBuckets.set(artistKey, bucket);
    }
    bucket.push(id);
  }

  if (uniqueIds.length <= AUTOPLAY_MAX_SEEDS) {
    return uniqueIds;
  }

  // Round-robin por artista até 100 para manter representatividade
  const result: string[] = [];
  const bucketList = Array.from(artistBuckets.values());
  let round = 0;
  while (result.length < AUTOPLAY_MAX_SEEDS) {
    let addedInRound = false;
    for (const bucket of bucketList) {
      if (round < bucket.length) {
        result.push(bucket[round]);
        addedInRound = true;
        if (result.length >= AUTOPLAY_MAX_SEEDS) break;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }
  return result;
}

export function resetAutoplaySessionState(
  prev: AutoplaySession,
  contextTracks: Array<AutoplaySeedCandidate | string>,
): AutoplaySession {
  const seedTrackIds = sampleSeedTrackIds(contextTracks);
  const blacklist = new Set<string>();
  for (const item of contextTracks) {
    const id = typeof item === "string" ? item.trim() : String(item?.id || "").trim();
    if (id) blacklist.add(id);
  }
  return {
    sessionId: prev.sessionId + 1,
    seedTrackIds,
    blacklist,
    autoplayTrackIds: new Set<string>(),
    exhausted: false,
  };
}

export function addToAutoplayBlacklist(
  session: AutoplaySession,
  trackIds: string[],
): void {
  for (const raw of trackIds) {
    const id = String(raw || "").trim();
    if (id) session.blacklist.add(id);
  }
}

export function filterAndRecordAutoplayBatch<T extends { id: string }>(
  session: AutoplaySession,
  expectedSessionId: number,
  candidates: T[],
): T[] {
  if (session.sessionId !== expectedSessionId) {
    return [];
  }
  const added: T[] = [];
  for (const track of candidates) {
    const id = String(track?.id || "").trim();
    if (!id || session.blacklist.has(id)) continue;
    session.blacklist.add(id);
    session.autoplayTrackIds.add(id);
    added.push(track);
  }
  return added;
}

export function markAutoplayExhaustedState(
  session: AutoplaySession,
  expectedSessionId: number,
): boolean {
  if (session.sessionId !== expectedSessionId) return false;
  session.exhausted = true;
  return true;
}

export function shouldPrefetchAutoplay(params: {
  queueLength: number;
  currentIndex: number;
  repeatModeOff: boolean;
  isController: boolean;
  isOnline: boolean;
  inFlight: boolean;
  hasSeed: boolean;
  exhausted: boolean;
  threshold?: number;
}): boolean {
  if (
    !params.repeatModeOff ||
    params.isController ||
    !params.isOnline ||
    params.inFlight ||
    !params.hasSeed ||
    params.exhausted ||
    params.queueLength <= 0 ||
    params.currentIndex < 0
  ) {
    return false;
  }
  const limit = params.threshold ?? AUTOPLAY_PREFETCH_THRESHOLD;
  const remainingAfterCurrent = params.queueLength - 1 - params.currentIndex;
  return remainingAfterCurrent <= limit;
}
