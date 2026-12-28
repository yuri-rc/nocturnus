export type RepeatMode = "off" | "all" | "one";

export interface QueueMutationResult<T> {
  queue: T[];
  currentIndex: number;
  manualQueueCount: number;
  insertedCount: number;
}

export interface ClearManualQueueResult<T> {
  queue: T[];
  currentIndex: number;
  manualQueueCount: number;
  removedCount: number;
  removedIds: string[];
}

export function clampManualQueueCount(
  queueLength: number,
  currentIndex: number,
  manualQueueCount: number,
): number {
  if (queueLength <= 0 || currentIndex < 0 || currentIndex >= queueLength) {
    return 0;
  }
  const max = Math.max(0, queueLength - 1 - currentIndex);
  return Math.max(0, Math.min(Math.floor(manualQueueCount), max));
}

export function nextRepeatMode(current: RepeatMode): RepeatMode {
  if (current === "off") return "all";
  if (current === "all") return "one";
  return "off";
}

export function buildShuffledQueue<T>(
  queue: T[],
  currentIndex: number,
  random: () => number = Math.random,
  manualQueueCount = 0,
): T[] {
  if (queue.length <= 1) return [...queue];
  const safeIndex = Math.max(0, Math.min(currentIndex, queue.length - 1));
  const clampedManual = clampManualQueueCount(
    queue.length,
    safeIndex,
    manualQueueCount,
  );
  const current = queue[safeIndex];
  const manualItems = queue.slice(safeIndex + 1, safeIndex + 1 + clampedManual);
  const others = [
    ...queue.slice(0, safeIndex),
    ...queue.slice(safeIndex + 1 + clampedManual),
  ];
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  return [current, ...manualItems, ...others];
}

export function restoreUnshuffledQueue<T extends { id: string }>(
  originalSnapshot: T[],
  currentQueue: T[],
  currentTrackId?: string,
  manualQueueCount = 0,
): { queue: T[]; currentIndex: number; manualQueueCount: number } {
  if (currentQueue.length === 0) {
    return { queue: [], currentIndex: 0, manualQueueCount: 0 };
  }

  const currIdx = currentTrackId
    ? currentQueue.findIndex((t) => t.id === currentTrackId)
    : -1;
  const clampedManual =
    currIdx >= 0
      ? clampManualQueueCount(currentQueue.length, currIdx, manualQueueCount)
      : 0;
  const manualSlice =
    currIdx >= 0 && clampedManual > 0
      ? currentQueue.slice(currIdx + 1, currIdx + 1 + clampedManual)
      : [];
  const manualStart = currIdx + 1;
  const manualEnd = currIdx + 1 + clampedManual;
  const remainingCurrent =
    manualSlice.length > 0
      ? currentQueue.filter((_, idx) => idx < manualStart || idx >= manualEnd)
      : currentQueue;

  const availableById = new Map<string, T[]>();
  for (const track of remainingCurrent) {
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

  for (const track of remainingCurrent) {
    const bucket = availableById.get(track.id);
    if (bucket && bucket.length > 0) {
      restored.push(bucket.shift()!);
    }
  }

  const foundIndex = currentTrackId
    ? restored.findIndex((t) => t.id === currentTrackId)
    : -1;
  const safeFoundIndex = foundIndex >= 0 ? foundIndex : 0;
  const finalQueue =
    manualSlice.length > 0
      ? [
          ...restored.slice(0, safeFoundIndex + 1),
          ...manualSlice,
          ...restored.slice(safeFoundIndex + 1),
        ]
      : restored;

  return {
    queue: finalQueue,
    currentIndex: safeFoundIndex,
    manualQueueCount: clampManualQueueCount(
      finalQueue.length,
      safeFoundIndex,
      manualSlice.length,
    ),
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

function insertIntoManualZone<T extends { id: string }>(
  queue: T[],
  currentIndex: number,
  manualQueueCount: number,
  incoming: T[],
  position: "start" | "end",
): QueueMutationResult<T> {
  if (incoming.length === 0) {
    return {
      queue,
      currentIndex,
      manualQueueCount: clampManualQueueCount(
        queue.length,
        currentIndex,
        manualQueueCount,
      ),
      insertedCount: 0,
    };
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
      manualQueueCount: 0,
      insertedCount: uniqueIncoming.length,
    };
  }

  const clampedManual = clampManualQueueCount(
    queue.length,
    currentIndex,
    manualQueueCount,
  );
  const currentTrack = queue[currentIndex];
  const toInsert = uniqueIncoming.filter((t) => t.id !== currentTrack.id);
  if (toInsert.length === 0) {
    return {
      queue,
      currentIndex,
      manualQueueCount: clampedManual,
      insertedCount: 0,
    };
  }

  const insertIds = new Set(toInsert.map((t) => t.id));
  const base: T[] = [];
  let removedFromManual = 0;
  for (let idx = 0; idx < queue.length; idx++) {
    const track = queue[idx];
    if (idx === currentIndex || !insertIds.has(track.id)) {
      base.push(track);
    } else if (idx > currentIndex && idx <= currentIndex + clampedManual) {
      removedFromManual++;
    }
  }

  const survivingManual = Math.max(0, clampedManual - removedFromManual);
  const anchorIndex = base.findIndex((t) => t.id === currentTrack.id);
  if (anchorIndex < 0) {
    const updated = [...toInsert, ...base];
    return {
      queue: updated,
      currentIndex: 0,
      manualQueueCount: clampManualQueueCount(
        updated.length,
        0,
        survivingManual + toInsert.length,
      ),
      insertedCount: toInsert.length,
    };
  }

  const insertAt =
    position === "start" ? anchorIndex + 1 : anchorIndex + 1 + survivingManual;
  const updated = [
    ...base.slice(0, insertAt),
    ...toInsert,
    ...base.slice(insertAt),
  ];
  const nextManualCount = clampManualQueueCount(
    updated.length,
    anchorIndex,
    survivingManual + toInsert.length,
  );
  return {
    queue: updated,
    currentIndex: anchorIndex,
    manualQueueCount: nextManualCount,
    insertedCount: toInsert.length,
  };
}

export function insertAddToQueue<T extends { id: string }>(
  queue: T[],
  currentIndex: number,
  manualQueueCount: number,
  incoming: T[],
): QueueMutationResult<T> {
  return insertIntoManualZone(
    queue,
    currentIndex,
    manualQueueCount,
    incoming,
    "end",
  );
}

export function insertPlayNext<T extends { id: string }>(
  queue: T[],
  currentIndex: number,
  incoming: T[],
  manualQueueCount = 0,
): QueueMutationResult<T> {
  return insertIntoManualZone(
    queue,
    currentIndex,
    manualQueueCount,
    incoming,
    "start",
  );
}

export function clearManualQueueItems<T extends { id: string }>(
  queue: T[],
  currentIndex: number,
  manualQueueCount: number,
): ClearManualQueueResult<T> {
  const clampedManual = clampManualQueueCount(
    queue.length,
    currentIndex,
    manualQueueCount,
  );
  if (clampedManual === 0) {
    return {
      queue,
      currentIndex,
      manualQueueCount: 0,
      removedCount: 0,
      removedIds: [],
    };
  }
  const manualStart = currentIndex + 1;
  const manualEnd = currentIndex + 1 + clampedManual;
  const removed = queue.slice(manualStart, manualEnd);
  const updated = [...queue.slice(0, manualStart), ...queue.slice(manualEnd)];
  return {
    queue: updated,
    currentIndex,
    manualQueueCount: 0,
    removedCount: removed.length,
    removedIds: removed.map((t) => t.id),
  };
}

export function adjustManualQueueOnIndexChange(
  oldIndex: number,
  newIndex: number,
  manualQueueCount: number,
  queueLength: number,
): number {
  if (
    queueLength <= 0 ||
    oldIndex < 0 ||
    oldIndex >= queueLength ||
    newIndex < 0 ||
    newIndex >= queueLength
  ) {
    return 0;
  }
  const clamped = clampManualQueueCount(queueLength, oldIndex, manualQueueCount);
  if (newIndex === oldIndex) return clamped;
  if (newIndex > oldIndex) {
    return clampManualQueueCount(
      queueLength,
      newIndex,
      Math.max(0, clamped - (newIndex - oldIndex)),
    );
  }
  return 0;
}

export function adjustManualQueueOnRemove(
  currentIndex: number,
  removedIndex: number,
  manualQueueCount: number,
  prevQueueLength: number,
): number {
  const nextLength = Math.max(0, prevQueueLength - 1);
  if (
    nextLength === 0 ||
    currentIndex < 0 ||
    currentIndex >= prevQueueLength ||
    removedIndex < 0 ||
    removedIndex >= prevQueueLength
  ) {
    return 0;
  }
  const clamped = clampManualQueueCount(
    prevQueueLength,
    currentIndex,
    manualQueueCount,
  );
  if (removedIndex > currentIndex && removedIndex <= currentIndex + clamped) {
    return clampManualQueueCount(nextLength, currentIndex, clamped - 1);
  }
  if (removedIndex === currentIndex && clamped > 0) {
    return clampManualQueueCount(
      nextLength,
      Math.min(currentIndex, nextLength - 1),
      clamped - 1,
    );
  }
  const newCurrentIndex =
    removedIndex < currentIndex ? currentIndex - 1 : currentIndex;
  return clampManualQueueCount(nextLength, newCurrentIndex, clamped);
}

export function adjustManualQueueOnMove(
  currentIndex: number,
  newCurrentIndex: number,
  fromIndex: number,
  toIndex: number,
  manualQueueCount: number,
  queueLength: number,
): number {
  if (
    queueLength <= 0 ||
    currentIndex < 0 ||
    currentIndex >= queueLength ||
    newCurrentIndex < 0 ||
    newCurrentIndex >= queueLength
  ) {
    return 0;
  }
  const clamped = clampManualQueueCount(
    queueLength,
    currentIndex,
    manualQueueCount,
  );
  if (fromIndex === toIndex) return clamped;
  const inManualBefore =
    fromIndex > currentIndex && fromIndex <= currentIndex + clamped;
  const manualAfterRemoval = inManualBefore ? Math.max(0, clamped - 1) : clamped;
  const upperBound = inManualBefore ? clamped : manualAfterRemoval;
  const landedInsideManual =
    toIndex > newCurrentIndex && toIndex <= newCurrentIndex + upperBound;
  const nextManual = landedInsideManual
    ? manualAfterRemoval + 1
    : manualAfterRemoval;
  return clampManualQueueCount(queueLength, newCurrentIndex, nextManual);
}
