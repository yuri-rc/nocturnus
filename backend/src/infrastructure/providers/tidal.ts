import { config } from "../../config/index.js";

export type TidalPriority = "interactive" | "background";

const TIDAL_AUTH_URL = "https://auth.tidal.com/v1/oauth2/token";
const TIDAL_API_BASE = "https://openapi.tidal.com/v2";
const MIN_INTERVAL_INTERACTIVE_MS = 350;
const MIN_INTERVAL_BACKGROUND_MS = 1200;
const TOKEN_REFRESH_MARGIN_MS = 120_000;
const MAX_ALBUM_TRACKS = 200;

export class TidalRateLimitError extends Error {
  readonly retryAfterSec: number;
  constructor(retryAfterSec: number, label: string) {
    super(`TIDAL ${label} rate limited (429, retryAfter=${retryAfterSec}s)`);
    this.name = "TidalRateLimitError";
    this.retryAfterSec = retryAfterSec;
  }
}

export function isTidalConfigured(): boolean {
  return Boolean(
    config.tidalClientId?.trim() && config.tidalClientSecret?.trim(),
  );
}

let tidalCooldownUntil = 0;

export function isTidalRateLimited(): boolean {
  return Date.now() < tidalCooldownUntil;
}

export function getTidalCooldownRemainingSec(): number {
  const diff = tidalCooldownUntil - Date.now();
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

export function resetTidalCooldownForTest(): void {
  tidalCooldownUntil = 0;
}

export function parseRetryAfterSeconds(
  raw: string | null | undefined,
  nowMs = Date.now(),
): number {
  if (!raw) return 60;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const n = parseInt(trimmed, 10);
    return Math.min(3600, Math.max(1, Number.isFinite(n) ? n : 60));
  }
  const ts = Date.parse(trimmed);
  if (Number.isFinite(ts)) {
    const diffSec = Math.ceil((ts - nowMs) / 1000);
    return Math.min(3600, Math.max(1, diffSec));
  }
  return 60;
}

export function parseIsoDurationToSeconds(raw?: string | null): number | undefined {
  if (!raw) return undefined;
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(
    String(raw).trim(),
  );
  if (!m) return undefined;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  const secs = Number(m[4] || 0);
  const total = Math.round(days * 86400 + hours * 3600 + mins * 60 + secs);
  return total > 0 ? total : undefined;
}

export function normalizeTidalPopularity(raw?: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
    return undefined;
  }
  if (raw <= 1) return raw;
  return Math.min(1, raw / 100);
}

export function sanitizeTidalSearchQuery(q: string): string {
  return String(q || "")
    .replace(/[/?#%&+\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function indexJsonApiIncluded(included?: any[]): Map<string, any> {
  const map = new Map<string, any>();
  if (!Array.isArray(included)) return map;
  for (const item of included) {
    if (item && item.type && item.id !== undefined) {
      map.set(`${item.type}:${String(item.id)}`, item);
    }
  }
  return map;
}

export function pickBestArtworkUrl(
  artworks: any[],
  preferredMinSize = 600,
): string | undefined {
  if (!Array.isArray(artworks) || artworks.length === 0) return undefined;
  const candidates: Array<{ href: string; size: number }> = [];

  for (const art of artworks) {
    const files = art?.attributes?.files;
    if (Array.isArray(files)) {
      for (const f of files) {
        if (!f?.href) continue;
        const w = Number(f?.meta?.width || 0);
        const h = Number(f?.meta?.height || 0);
        candidates.push({ href: String(f.href), size: Math.max(w, h) });
      }
    }
    const imageLinks = art?.attributes?.imageLinks;
    if (Array.isArray(imageLinks)) {
      for (const l of imageLinks) {
        if (!l?.href) continue;
        const w = Number(l?.meta?.width || 0);
        const h = Number(l?.meta?.height || 0);
        candidates.push({ href: String(l.href), size: Math.max(w, h) });
      }
    }
  }

  if (candidates.length === 0) return undefined;
  const meetingMin = candidates
    .filter((c) => c.size >= preferredMinSize)
    .sort((a, b) => a.size - b.size);
  if (meetingMin.length > 0) return meetingMin[0].href;

  return candidates.sort((a, b) => b.size - a.size)[0].href;
}

export function extractCursorFromNextLink(nextLink?: string | null): string | null {
  if (!nextLink) return null;
  try {
    const url = nextLink.startsWith("http")
      ? new URL(nextLink)
      : new URL(nextLink, TIDAL_API_BASE);
    return url.searchParams.get("page[cursor]") || null;
  } catch {
    const m = /[?&]page(?:\[|%5B)cursor(?:\]|%5D)=([^&]+)/i.exec(nextLink);
    return m ? decodeURIComponent(m[1]) : null;
  }
}

export interface PriorityQueueItem<T> {
  priority: TidalPriority;
  run: () => Promise<T>;
  resolve: (v: T) => void;
  reject: (err: unknown) => void;
}

export class TidalPriorityQueue {
  private interactiveQueue: PriorityQueueItem<any>[] = [];
  private backgroundQueue: PriorityQueueItem<any>[] = [];
  private draining = false;
  private lastRequestAt = 0;

  constructor(
    private readonly minInteractiveMs = MIN_INTERVAL_INTERACTIVE_MS,
    private readonly minBackgroundMs = MIN_INTERVAL_BACKGROUND_MS,
    private readonly sleepFn: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

  enqueue<T>(priority: TidalPriority, run: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const item: PriorityQueueItem<T> = { priority, run, resolve, reject };
      if (priority === "interactive") {
        this.interactiveQueue.push(item);
      } else {
        this.backgroundQueue.push(item);
      }
      void this.drain();
    });
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (
        this.interactiveQueue.length > 0 ||
        this.backgroundQueue.length > 0
      ) {
        const next =
          this.interactiveQueue.length > 0
            ? this.interactiveQueue.shift()!
            : this.backgroundQueue.shift()!;

        const minGap =
          next.priority === "interactive"
            ? this.minInteractiveMs
            : this.minBackgroundMs;
        const elapsed = this.nowFn() - this.lastRequestAt;
        if (this.lastRequestAt > 0 && elapsed < minGap) {
          await this.sleepFn(minGap - elapsed);
        }
        this.lastRequestAt = this.nowFn();

        try {
          const result = await next.run();
          next.resolve(result);
        } catch (err) {
          next.reject(err);
        }
      }
    } finally {
      this.draining = false;
    }
  }
}

const requestQueue = new TidalPriorityQueue();

let tokenCache: { access_token: string; expires_at: number } | null = null;
let inflightTokenPromise: Promise<string> | null = null;

async function getAccessToken(forceRefresh = false): Promise<string> {
  if (!isTidalConfigured()) {
    throw new Error("TIDAL not configured");
  }
  if (
    !forceRefresh &&
    tokenCache &&
    tokenCache.expires_at > Date.now() + TOKEN_REFRESH_MARGIN_MS
  ) {
    return tokenCache.access_token;
  }
  if (!forceRefresh && inflightTokenPromise) {
    return inflightTokenPromise;
  }

  inflightTokenPromise = (async () => {
    const creds = Buffer.from(
      `${config.tidalClientId}:${config.tidalClientSecret}`,
    ).toString("base64");
    const res = await fetch(TIDAL_AUTH_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${creds}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errBody = await res.text();
        if (errBody) detail = `${detail}: ${errBody.slice(0, 200)}`;
      } catch {}
      throw new Error(`TIDAL auth error: ${detail}`);
    }

    const data = (await res.json()) as {
      access_token: string;
      expires_in?: number;
    };
    if (!data?.access_token) {
      throw new Error("TIDAL auth error: missing access_token");
    }
    const expiresInSec = Number(data.expires_in || 86400);
    tokenCache = {
      access_token: data.access_token,
      expires_at: Date.now() + expiresInSec * 1000,
    };
    return data.access_token;
  })();

  try {
    return await inflightTokenPromise;
  } finally {
    inflightTokenPromise = null;
  }
}

async function formatTidalErrorDetail(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return `HTTP ${res.status}`;
    try {
      const json = JSON.parse(text);
      const first = Array.isArray(json?.errors) ? json.errors[0] : null;
      if (first) {
        return [first.code, first.detail || first.title]
          .filter(Boolean)
          .join(" - ")
          .slice(0, 240);
      }
    } catch {}
    return text.slice(0, 240);
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function tidalFetchJson<T = any>(
  pathWithQuery: string,
  label: string,
  priority: TidalPriority = "interactive",
): Promise<T> {
  if (!isTidalConfigured()) {
    throw new Error("TIDAL not configured");
  }
  if (isTidalRateLimited()) {
    throw new TidalRateLimitError(getTidalCooldownRemainingSec(), label);
  }

  return requestQueue.enqueue(priority, async () => {
    if (isTidalRateLimited()) {
      throw new TidalRateLimitError(getTidalCooldownRemainingSec(), label);
    }

    const url = pathWithQuery.startsWith("http")
      ? pathWithQuery
      : `${TIDAL_API_BASE}${pathWithQuery}`;

    let token = await getAccessToken(false);
    let res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.api+json",
      },
    });

    if (res.status === 401) {
      tokenCache = null;
      token = await getAccessToken(true);
      res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.api+json",
        },
      });
    }

    if (res.status === 429) {
      const retryAfterSec = parseRetryAfterSeconds(res.headers.get("retry-after"));
      tidalCooldownUntil = Math.max(
        tidalCooldownUntil,
        Date.now() + retryAfterSec * 1000,
      );
      console.warn(
        `[tidal] HTTP 429 em ${label} (cooldown ${retryAfterSec}s).`,
      );
      throw new TidalRateLimitError(retryAfterSec, label);
    }

    if (!res.ok) {
      const detail = await formatTidalErrorDetail(res);
      console.warn(`[tidal] HTTP ${res.status} em ${label}: ${detail}`);
      throw new Error(`TIDAL ${label} error (${res.status}): ${detail}`);
    }

    return (await res.json()) as T;
  });
}

function resolveIncludedArtworks(
  resource: any,
  includedMap: Map<string, any>,
): any[] {
  const rels =
    resource?.relationships?.coverArt?.data ||
    resource?.relationships?.profileArt?.data ||
    resource?.relationships?.artworks?.data;
  if (!Array.isArray(rels)) return [];
  const arts: any[] = [];
  for (const r of rels) {
    if (!r?.type || r?.id === undefined) continue;
    const found = includedMap.get(`${r.type}:${String(r.id)}`);
    if (found) arts.push(found);
  }
  return arts;
}

function resolveArtistNamesFromResource(
  resource: any,
  includedMap: Map<string, any>,
): {
  names: string[];
  firstArtistId?: string;
  firstArtistImage?: string;
  maxArtistPopularity?: number;
} {
  const rels = resource?.relationships?.artists?.data;
  if (!Array.isArray(rels)) return { names: [] };
  const names: string[] = [];
  let firstArtistId: string | undefined;
  let firstArtistImage: string | undefined;
  let maxArtistPopularity: number | undefined;

  for (const r of rels) {
    if (r?.id === undefined) continue;
    const artistRes = includedMap.get(`${r.type || "artists"}:${String(r.id)}`);
    if (!firstArtistId) {
      firstArtistId = String(r.id);
      if (artistRes) {
        firstArtistImage = pickBestArtworkUrl(
          resolveIncludedArtworks(artistRes, includedMap),
          320,
        );
      }
    }
    const artistPop = normalizeTidalPopularity(artistRes?.attributes?.popularity);
    if (
      artistPop !== undefined &&
      (maxArtistPopularity === undefined || artistPop > maxArtistPopularity)
    ) {
      maxArtistPopularity = artistPop;
    }
    const name = artistRes?.attributes?.name;
    if (name) names.push(String(name));
  }

  return { names, firstArtistId, firstArtistImage, maxArtistPopularity };
}

export interface TidalParsedArtist {
  id: string;
  name: string;
  image?: string;
  popularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
}

export interface TidalParsedAlbum {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  artistImage?: string;
  albumType?: string;
  releaseDate?: string;
  totalTracks?: number;
  image?: string;
  popularity?: number;
  artistPopularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  explicit?: boolean;
  mediaTags?: string[];
}

export interface TidalParsedTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  albumImage?: string;
  duration?: number;
  isrc?: string;
  trackNumber?: number;
  discNumber?: number;
  popularity?: number;
  artistPopularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
}

export interface TidalSearchResult {
  artists: TidalParsedArtist[];
  albums: TidalParsedAlbum[];
  tracks: TidalParsedTrack[];
}

function parseTidalArtistResource(
  res: any,
  includedMap: Map<string, any>,
): TidalParsedArtist | null {
  if (!res?.id || !res?.attributes?.name) return null;
  const image = pickBestArtworkUrl(
    resolveIncludedArtworks(res, includedMap),
    320,
  );
  return {
    id: String(res.id),
    name: String(res.attributes.name),
    image,
    popularity: normalizeTidalPopularity(res?.attributes?.popularity),
  };
}

function formatTidalTitle(rawTitle: unknown, rawVersion: unknown): string {
  const base = String(rawTitle || "").trim();
  const version = String(rawVersion || "").trim();
  if (!version) return base;
  if (base.toLowerCase().includes(version.toLowerCase())) {
    return base;
  }
  return `${base} (${version})`;
}

function parseTidalAlbumResource(
  res: any,
  includedMap: Map<string, any>,
  fallbackArtistName = "",
  fallbackArtistId?: string,
): TidalParsedAlbum | null {
  if (!res?.id || !res?.attributes?.title) return null;
  const attrs = res.attributes;
  const { names, firstArtistId, firstArtistImage, maxArtistPopularity } =
    resolveArtistNamesFromResource(res, includedMap);
  const image = pickBestArtworkUrl(
    resolveIncludedArtworks(res, includedMap),
    600,
  );
  const title = formatTidalTitle(attrs.title, attrs.version);
  const totalTracks =
    typeof attrs.numberOfItems === "number"
      ? attrs.numberOfItems
      : typeof attrs.numberOfTracks === "number"
        ? attrs.numberOfTracks
        : undefined;

  return {
    id: String(res.id),
    title,
    artist: names.join(", ") || fallbackArtistName,
    artistId: firstArtistId || fallbackArtistId,
    artistImage: firstArtistImage,
    albumType: attrs.albumType || attrs.type || undefined,
    releaseDate: attrs.releaseDate ? String(attrs.releaseDate).slice(0, 10) : undefined,
    totalTracks,
    image,
    popularity: normalizeTidalPopularity(attrs.popularity),
    artistPopularity: maxArtistPopularity,
    explicit: typeof attrs.explicit === "boolean" ? attrs.explicit : undefined,
    mediaTags: Array.isArray(attrs.mediaTags)
      ? attrs.mediaTags.map(String)
      : undefined,
  };
}

function parseTidalTrackResource(
  res: any,
  includedMap: Map<string, any>,
  relMeta?: any,
  fallbackArtist = "",
): TidalParsedTrack | null {
  if (!res?.id || !res?.attributes?.title) return null;
  const attrs = res.attributes;
  const { names, maxArtistPopularity } = resolveArtistNamesFromResource(
    res,
    includedMap,
  );
  const albumRef = res?.relationships?.albums?.data?.[0];
  const albumRes =
    albumRef?.id !== undefined
      ? includedMap.get(`${albumRef.type || "albums"}:${String(albumRef.id)}`)
      : undefined;
  const albumImage = albumRes
    ? pickBestArtworkUrl(resolveIncludedArtworks(albumRes, includedMap), 320)
    : undefined;

  const title = formatTidalTitle(attrs.title, attrs.version);

  return {
    id: String(res.id),
    title,
    artist: names.join(", ") || fallbackArtist,
    album: albumRes?.attributes?.title
      ? String(albumRes.attributes.title)
      : undefined,
    albumImage,
    duration: parseIsoDurationToSeconds(attrs.duration),
    isrc: attrs.isrc ? String(attrs.isrc) : undefined,
    trackNumber:
      Number(relMeta?.trackNumber ?? attrs.trackNumber) || undefined,
    discNumber:
      Number(relMeta?.volumeNumber ?? attrs.volumeNumber) || 1,
    popularity: normalizeTidalPopularity(attrs.popularity),
    artistPopularity: maxArtistPopularity,
  };
}

export function collectRelationshipResources(
  relData: any,
  type: string,
  includedMap: Map<string, any>,
  fallbackIncluded: any[],
  hasRelationshipKey: boolean,
): any[] {
  if (hasRelationshipKey) {
    if (!Array.isArray(relData) || relData.length === 0) return [];
    const items: any[] = [];
    for (const ref of relData) {
      const found = includedMap.get(`${ref.type || type}:${String(ref.id)}`);
      if (found) items.push(found);
    }
    return items;
  }
  return fallbackIncluded.filter((item) => item?.type === type);
}

let tidalTopHitsSupported = true;

export function resetTidalTopHitsSupportForTest(): void {
  tidalTopHitsSupported = true;
}

export function parseTidalSearchPayload(payload: any): TidalSearchResult {
  const included: any[] = Array.isArray(payload?.included) ? payload.included : [];
  const includedMap = indexJsonApiIncluded(included);
  const rootData = Array.isArray(payload?.data) ? payload.data[0] : payload?.data;
  const hasRootRels = Boolean(rootData?.relationships);
  const rels = rootData?.relationships || {};

  const topHitKeys = new Set<string>();
  const topHitRefs: Array<{ type?: string; id?: string | number }> = Array.isArray(
    rels.topHits?.data,
  )
    ? rels.topHits.data
    : [];
  for (const ref of topHitRefs) {
    if (ref?.type && ref?.id !== undefined) {
      topHitKeys.add(`${ref.type}:${String(ref.id)}`);
    }
  }

  const artistResources = collectRelationshipResources(
    rels.artists?.data,
    "artists",
    includedMap,
    included,
    hasRootRels && rels.artists !== undefined,
  );
  const albumResources = collectRelationshipResources(
    rels.albums?.data,
    "albums",
    includedMap,
    included,
    hasRootRels && rels.albums !== undefined,
  );
  const trackResources = collectRelationshipResources(
    rels.tracks?.data,
    "tracks",
    includedMap,
    included,
    hasRootRels && rels.tracks !== undefined,
  );

  // Inject topHits items into their corresponding section if missing
  for (const ref of [...topHitRefs].reverse()) {
    if (!ref?.type || ref?.id === undefined) continue;
    const key = `${ref.type}:${String(ref.id)}`;
    const res = includedMap.get(key);
    if (!res) continue;
    if (ref.type === "artists" && !artistResources.some((r) => String(r.id) === String(res.id))) {
      artistResources.unshift(res);
    } else if (ref.type === "albums" && !albumResources.some((r) => String(r.id) === String(res.id))) {
      albumResources.unshift(res);
    } else if (ref.type === "tracks" && !trackResources.some((r) => String(r.id) === String(res.id))) {
      trackResources.unshift(res);
    }
  }

  const artists = artistResources
    .map((r) => parseTidalArtistResource(r, includedMap))
    .filter((x): x is TidalParsedArtist => x !== null)
    .map((item, idx) => ({
      ...item,
      providerRank: idx,
      isTopHit: topHitKeys.has(`artists:${item.id}`),
    }));

  const albums = albumResources
    .map((r) => parseTidalAlbumResource(r, includedMap))
    .filter((x): x is TidalParsedAlbum => x !== null)
    .map((item, idx) => ({
      ...item,
      providerRank: idx,
      isTopHit: topHitKeys.has(`albums:${item.id}`),
    }));

  const tracks = trackResources
    .map((r) => parseTidalTrackResource(r, includedMap))
    .filter((x): x is TidalParsedTrack => x !== null)
    .map((item, idx) => ({
      ...item,
      providerRank: idx,
      isTopHit: topHitKeys.has(`tracks:${item.id}`),
    }));

  return { artists, albums, tracks };
}

export async function tidalSearch(
  q: string,
  priority: TidalPriority = "interactive",
): Promise<TidalSearchResult> {
  const sanitized = sanitizeTidalSearchQuery(q);
  if (!sanitized) {
    return { artists: [], albums: [], tracks: [] };
  }
  const country = config.tidalCountryCode || "BR";
  const baseInclude =
    "artists,albums,tracks,artists.profileArt,albums.coverArt,albums.artists,tracks.artists,tracks.albums";
  const buildPath = (withTopHits: boolean) =>
    `/searchResults` +
    `?filter[query]=${encodeURIComponent(sanitized)}` +
    `&countryCode=${encodeURIComponent(country)}` +
    `&include=${withTopHits ? `topHits,${baseInclude}` : baseInclude}`;

  let payload: any;
  if (tidalTopHitsSupported) {
    try {
      payload = await tidalFetchJson<any>(
        buildPath(true),
        "searchResults",
        priority,
      );
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (msg.includes("(400)") && /topHits|include|parameter/i.test(msg)) {
        tidalTopHitsSupported = false;
        console.warn(
          "[tidal] topHits não suportado em searchResults (HTTP 400); desabilitando para próximas buscas.",
        );
        payload = await tidalFetchJson<any>(
          buildPath(false),
          "searchResults",
          priority,
        );
      } else {
        throw err;
      }
    }
  } else {
    payload = await tidalFetchJson<any>(
      buildPath(false),
      "searchResults",
      priority,
    );
  }

  return parseTidalSearchPayload(payload);
}

export async function tidalGetArtist(
  id: string,
  priority: TidalPriority = "interactive",
): Promise<TidalParsedArtist> {
  const country = config.tidalCountryCode || "BR";
  const path =
    `/artists/${encodeURIComponent(id)}` +
    `?countryCode=${encodeURIComponent(country)}` +
    `&include=profileArt`;

  const payload = await tidalFetchJson<any>(path, "getArtist", priority);
  const includedMap = indexJsonApiIncluded(payload?.included);
  const parsed = parseTidalArtistResource(payload?.data, includedMap);
  if (!parsed) {
    throw new Error(`TIDAL artist ${id} not found`);
  }
  return parsed;
}

export interface TidalArtistAlbumsPage {
  albums: TidalParsedAlbum[];
  nextCursor: string | null;
  hasMore: boolean;
}

export async function tidalGetArtistAlbumsPage(
  id: string,
  cursor?: string,
  priority: TidalPriority = "interactive",
  fallbackArtistName = "",
): Promise<TidalArtistAlbumsPage> {
  const country = config.tidalCountryCode || "BR";
  const cursorParam = cursor
    ? `&page[cursor]=${encodeURIComponent(cursor)}`
    : "";
  const path =
    `/artists/${encodeURIComponent(id)}/relationships/albums` +
    `?countryCode=${encodeURIComponent(country)}` +
    `&include=albums,albums.coverArt,albums.artists` +
    cursorParam;

  const payload = await tidalFetchJson<any>(
    path,
    "getArtistAlbumsPage",
    priority,
  );
  const included: any[] = Array.isArray(payload?.included) ? payload.included : [];
  const includedMap = indexJsonApiIncluded(included);

  const dataRefs: any[] = Array.isArray(payload?.data) ? payload.data : [];
  const albumResources =
    dataRefs.length > 0
      ? dataRefs
          .map((ref) => includedMap.get(`${ref.type || "albums"}:${String(ref.id)}`))
          .filter(Boolean)
      : included.filter((item) => item?.type === "albums");

  const albums = albumResources
    .map((res) =>
      parseTidalAlbumResource(res, includedMap, fallbackArtistName, id),
    )
    .filter((x): x is TidalParsedAlbum => x !== null);

  const nextCursor =
    extractCursorFromNextLink(payload?.links?.next) ||
    (typeof payload?.meta?.nextCursor === "string"
      ? payload.meta.nextCursor
      : null);

  return {
    albums,
    nextCursor,
    hasMore: Boolean(nextCursor),
  };
}

export async function tidalGetAlbumWithTracks(
  id: string,
  priority: TidalPriority = "interactive",
): Promise<{ album: TidalParsedAlbum; tracks: TidalParsedTrack[] }> {
  const country = config.tidalCountryCode || "BR";
  const path =
    `/albums/${encodeURIComponent(id)}` +
    `?countryCode=${encodeURIComponent(country)}` +
    `&include=artists,artists.profileArt,coverArt,items,items.artists`;

  const payload = await tidalFetchJson<any>(
    path,
    "getAlbumWithTracks",
    priority,
  );
  const includedMap = indexJsonApiIncluded(payload?.included);
  const album = parseTidalAlbumResource(payload?.data, includedMap);
  if (!album) {
    throw new Error(`TIDAL album ${id} not found`);
  }

  const tracks: TidalParsedTrack[] = [];
  const appendItems = (
    refs: any[],
    pageIncludedMap: Map<string, any>,
  ) => {
    for (const ref of refs) {
      if (tracks.length >= MAX_ALBUM_TRACKS) break;
      const trackRes = pageIncludedMap.get(
        `${ref.type || "tracks"}:${String(ref.id)}`,
      );
      if (!trackRes || trackRes.type !== "tracks") continue;
      const parsed = parseTidalTrackResource(
        trackRes,
        pageIncludedMap,
        ref.meta,
        album.artist,
      );
      if (parsed) {
        if (!parsed.trackNumber) parsed.trackNumber = tracks.length + 1;
        tracks.push(parsed);
      }
    }
  };

  const initialItemsRel = payload?.data?.relationships?.items;
  const initialRefs: any[] = Array.isArray(initialItemsRel?.data)
    ? initialItemsRel.data
    : [];
  appendItems(initialRefs, includedMap);

  let nextCursor =
    extractCursorFromNextLink(initialItemsRel?.links?.next) || null;

  const expectedTotal = album.totalTracks ?? 0;
  let pages = 0;
  while (
    nextCursor &&
    tracks.length < MAX_ALBUM_TRACKS &&
    (expectedTotal === 0 || tracks.length < expectedTotal) &&
    pages < 10
  ) {
    pages++;
    const itemsPath =
      `/albums/${encodeURIComponent(id)}/relationships/items` +
      `?countryCode=${encodeURIComponent(country)}` +
      `&include=items,items.artists` +
      `&page[cursor]=${encodeURIComponent(nextCursor)}`;
    const pagePayload = await tidalFetchJson<any>(
      itemsPath,
      "getAlbumItemsPage",
      priority,
    );
    const pageIncludedMap = indexJsonApiIncluded(pagePayload?.included);
    const pageRefs: any[] = Array.isArray(pagePayload?.data)
      ? pagePayload.data
      : [];
    appendItems(pageRefs, pageIncludedMap);
    nextCursor =
      extractCursorFromNextLink(pagePayload?.links?.next) ||
      (typeof pagePayload?.meta?.nextCursor === "string"
        ? pagePayload.meta.nextCursor
        : null);
  }

  return { album, tracks };
}
