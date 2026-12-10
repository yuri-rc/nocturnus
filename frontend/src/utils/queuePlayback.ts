export type RepeatMode = "off" | "all" | "one";

export function nextRepeatMode(current: RepeatMode): RepeatMode {
  if (current === "off") return "all";
  if (current === "all") return "one";
  return "off";
}

export function buildShuffledQueue<T>(
  queue: T[],
  currentIndex: number,
  random: () => number = Math.random,
): T[] {
  if (queue.length <= 1) return [...queue];
  const safeIndex = Math.max(0, Math.min(currentIndex, queue.length - 1));
  const current = queue[safeIndex];
  const others = queue.filter((_, index) => index !== safeIndex);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  return [current, ...others];
}

export function restoreUnshuffledQueue<T extends { id: string }>(
  originalSnapshot: T[],
  currentQueue: T[],
  currentTrackId?: string,
): { queue: T[]; currentIndex: number } {
  if (currentQueue.length === 0) {
    return { queue: [], currentIndex: 0 };
  }

  const availableById = new Map<string, T[]>();
  for (const track of currentQueue) {
    const bucket = availableById.get(track.id);
    if (bucket) {
      bucket.push(track);
    } else {
      availableById.set(track.id, [track]);
    }
  }

  const restored: T[] = [];
  for (const snapTrack of originalSnapshot) {
    const bucket = availableById.get(snapTrack.id);
    if (bucket && bucket.length > 0) {
      restored.push(bucket.shift()!);
    }
  }

  for (const track of currentQueue) {
    const bucket = availableById.get(track.id);
    if (bucket && bucket.length > 0) {
      restored.push(bucket.shift()!);
    }
  }

  const foundIndex = currentTrackId
    ? restored.findIndex((t) => t.id === currentTrackId)
    : -1;
  return {
    queue: restored,
    currentIndex: foundIndex >= 0 ? foundIndex : 0,
  };
}

export function resolveNextIndex(
  currentIndex: number,
  queueLength: number,
  repeatMode: RepeatMode,
): number | null {
  if (queueLength <= 0) return null;
  if (currentIndex < 0) return 0;
  if (currentIndex < queueLength - 1) return currentIndex + 1;
  if (repeatMode === "all") return 0;
  return null;
}

export function resolvePrevIndex(
  currentIndex: number,
  queueLength: number,
  repeatMode: RepeatMode,
): number | null {
  if (queueLength <= 0) return null;
  if (currentIndex > 0) return currentIndex - 1;
  if (repeatMode === "all" && queueLength > 1) return queueLength - 1;
  return null;
}

export function insertPlayNext<T extends { id: string }>(
  queue: T[],
  currentIndex: number,
  incoming: T[],
): { queue: T[]; currentIndex: number; insertedCount: number } {
  if (incoming.length === 0) {
    return { queue, currentIndex, insertedCount: 0 };
  }

  const seenIncoming = new Set<string>();
  const uniqueIncoming: T[] = [];
  for (const item of incoming) {
    if (!seenIncoming.has(item.id)) {
      seenIncoming.add(item.id);
      uniqueIncoming.push(item);
    }
  }

  if (queue.length === 0 || currentIndex < 0 || currentIndex >= queue.length) {
    return {
      queue: uniqueIncoming,
      currentIndex: 0,
      insertedCount: uniqueIncoming.length,
    };
  }

  const currentTrack = queue[currentIndex];
  const toInsert = uniqueIncoming.filter((t) => t.id !== currentTrack.id);
  if (toInsert.length === 0) {
    return { queue, currentIndex, insertedCount: 0 };
  }

  const insertIds = new Set(toInsert.map((t) => t.id));
  const base = queue.filter(
    (t, idx) => idx === currentIndex || !insertIds.has(t.id),
  );
  const anchorIndex = base.findIndex((t) => t.id === currentTrack.id);
  if (anchorIndex < 0) {
    return {
      queue: [...toInsert, ...base],
      currentIndex: 0,
      insertedCount: toInsert.length,
    };
  }

  const updated = [
    ...base.slice(0, anchorIndex + 1),
    ...toInsert,
    ...base.slice(anchorIndex + 1),
  ];
  return {
    queue: updated,
    currentIndex: anchorIndex,
    insertedCount: toInsert.length,
  };
}
