export type DataDomain =
  | "home"
  | "library"
  | "playlists"
  | "favorites"
  | "radio"
  | "discover_weekly"
  | "releases"
  | "blocked_artists"
  | "retrospectives";

interface CacheEntry<T> {
  data: T;
  updatedAt: number;
  domains: DataDomain[];
  invalidated: boolean;
  epoch: number;
}

interface QuerySubscriber {
  key: string;
  domains: DataDomain[];
  onUpdate: () => void;
  onInvalidate: () => void;
}

const cache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();
const subscribers = new Set<QuerySubscriber>();
const domainVersions = new Map<DataDomain, number>();

let globalEpoch = 0;

function domainVersionSnapshot(domains: DataDomain[]): Map<DataDomain, number> {
  const snap = new Map<DataDomain, number>();
  for (const domain of domains) {
    snap.set(domain, domainVersions.get(domain) ?? 0);
  }
  return snap;
}

function hasDomainChangedSince(
  domains: DataDomain[],
  snapshot: Map<DataDomain, number>,
): boolean {
  for (const domain of domains) {
    if ((domainVersions.get(domain) ?? 0) !== (snapshot.get(domain) ?? 0)) {
      return true;
    }
  }
  return false;
}

function notifyKeyUpdated(key: string): void {
  for (const sub of subscribers) {
    if (sub.key === key) {
      sub.onUpdate();
    }
  }
}

export function getQueryEpoch(): number {
  return globalEpoch;
}

export function getCachedQueryData<T>(key: string): T | undefined {
  const entry = cache.get(key);
  if (!entry || entry.epoch !== globalEpoch) return undefined;
  return entry.data as T;
}

export function isQueryFresh(
  key: string,
  staleTimeMs: number,
  now: number = Date.now(),
): boolean {
  const entry = cache.get(key);
  if (!entry || entry.epoch !== globalEpoch) return false;
  if (entry.invalidated) return false;
  return now - entry.updatedAt < staleTimeMs;
}

export function fetchCachedQuery<T>(
  key: string,
  domains: DataDomain[],
  fetcher: () => Promise<T>,
  options?: { staleTimeMs?: number; force?: boolean },
): Promise<T> {
  const staleTimeMs = options?.staleTimeMs ?? 45_000;
  const force = options?.force ?? false;

  if (!force && isQueryFresh(key, staleTimeMs)) {
    return Promise.resolve(cache.get(key)!.data as T);
  }

  const existing = inFlight.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const requestEpoch = globalEpoch;
  const requestVersions = domainVersionSnapshot(domains);

  const promise = fetcher()
    .then((data) => {
      if (requestEpoch === globalEpoch) {
        const raced = hasDomainChangedSince(domains, requestVersions);
        cache.set(key, {
          data,
          updatedAt: Date.now(),
          domains: [...domains],
          invalidated: raced,
          epoch: requestEpoch,
        });
        notifyKeyUpdated(key);
      }
      return data;
    })
    .finally(() => {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    });

  inFlight.set(key, promise);
  return promise;
}

export function invalidateDomains(...domains: DataDomain[]): void {
  if (domains.length === 0) return;
  const domainSet = new Set<DataDomain>(domains);

  for (const domain of domainSet) {
    domainVersions.set(domain, (domainVersions.get(domain) ?? 0) + 1);
  }

  for (const entry of cache.values()) {
    if (entry.epoch === globalEpoch && entry.domains.some((d) => domainSet.has(d))) {
      entry.invalidated = true;
    }
  }

  for (const sub of [...subscribers]) {
    if (sub.domains.some((d) => domainSet.has(d))) {
      sub.onInvalidate();
    }
  }
}

export function patchQueryData<T>(key: string, updater: (prev: T) => T): void {
  const entry = cache.get(key);
  if (!entry || entry.epoch !== globalEpoch) return;
  entry.data = updater(entry.data as T);
  notifyKeyUpdated(key);
}

export function clearQueryCache(): void {
  globalEpoch += 1;
  cache.clear();
  inFlight.clear();
  for (const sub of [...subscribers]) {
    sub.onInvalidate();
  }
}

export function subscribeQuery(
  key: string,
  domains: DataDomain[],
  onUpdate: () => void,
  onInvalidate: () => void,
): () => void {
  const sub: QuerySubscriber = {
    key,
    domains: [...domains],
    onUpdate,
    onInvalidate,
  };
  subscribers.add(sub);
  return () => {
    subscribers.delete(sub);
  };
}
