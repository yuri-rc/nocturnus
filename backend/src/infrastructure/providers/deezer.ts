const BASE = "https://api.deezer.com";
const ARTIST_IMAGE_CACHE_TTL_MS = 30 * 60 * 1000;
const artistImageCache = new Map<
  string,
  { expiresAt: number; url: string | undefined }
>();

function normalizeArtistNameForImage(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const DEEZER_PLACEHOLDER_HASHES = new Set<string>([
  // Ícone padrão de usuário da Deezer (silhueta branca/cinza)
  "8d4a9c65a7893eee1f962491aa762324",
]);

export function isDeezerPlaceholderImage(url?: string | null): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  // URLs sem hash MD5 no caminho (ex.: /images/artist//500x500-...)
  if (/\/images\/(?:artist|cover)\/\//.test(trimmed)) return true;
  const match = trimmed.match(/\/images\/(?:artist|cover)\/([a-f0-9]+)\//i);
  if (match && DEEZER_PLACEHOLDER_HASHES.has(match[1].toLowerCase())) {
    return true;
  }
  return false;
}

export async function deezerGetArtistImage(
  name: string,
): Promise<string | undefined> {
  const normTarget = normalizeArtistNameForImage(name);
  if (!normTarget) return undefined;

  const hit = artistImageCache.get(normTarget);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.url;
  }

  const res = await fetch(
    `${BASE}/search/artist?q=${encodeURIComponent(name)}&limit=10&order=RANKING`,
  );
  if (!res.ok) return undefined;
  const data = (await res.json()) as any;
  const candidates: any[] = Array.isArray(data?.data) ? data.data : [];
  const matched = candidates
    .filter(
      (c) => normalizeArtistNameForImage(String(c?.name || "")) === normTarget,
    )
    .sort((a, b) => Number(b?.nb_fan || 0) - Number(a?.nb_fan || 0));

  let url: string | undefined;
  for (const c of matched) {
    const candidateUrl =
      c?.picture_big || c?.picture_medium || c?.picture || undefined;
    if (!isDeezerPlaceholderImage(candidateUrl)) {
      url = candidateUrl;
      break;
    }
  }

  if (artistImageCache.size >= 500) {
    const first = artistImageCache.keys().next().value;
    if (first) artistImageCache.delete(first);
  }
  artistImageCache.set(normTarget, {
    expiresAt: Date.now() + ARTIST_IMAGE_CACHE_TTL_MS,
    url,
  });
  return url;
}

async function deezerFetchJson(url: string): Promise<any> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Deezer HTTP ${res.status}`);
  const data = (await res.json()) as any;
  if (data?.error?.code === 4) {
    await new Promise((r) => setTimeout(r, 1500));
    const retry = await fetch(url);
    if (!retry.ok) throw new Error(`Deezer retry HTTP ${retry.status}`);
    const retryData = (await retry.json()) as any;
    if (retryData?.error) {
      throw new Error(`Deezer error ${retryData.error.code}: ${retryData.error.message}`);
    }
    return retryData;
  }
  if (data?.error) {
    throw new Error(`Deezer error ${data.error.code}: ${data.error.message}`);
  }
  return data;
}

export async function deezerSearchArtists(
  name: string,
  limit = 15,
): Promise<any[]> {
  const data = await deezerFetchJson(
    `${BASE}/search/artist?q=${encodeURIComponent(name)}&limit=${limit}&order=RANKING`,
  );
  return Array.isArray(data?.data) ? data.data : [];
}

export async function deezerSearchAlbums(
  query: string,
  limit = 15,
): Promise<any[]> {
  const data = await deezerFetchJson(
    `${BASE}/search/album?q=${encodeURIComponent(query)}&limit=${limit}&order=RANKING`,
  );
  return Array.isArray(data?.data) ? data.data : [];
}

export async function deezerSearchTracks(
  query: string,
  limit = 15,
): Promise<any[]> {
  const data = await deezerFetchJson(
    `${BASE}/search/track?q=${encodeURIComponent(query)}&limit=${limit}&order=RANKING`,
  );
  return Array.isArray(data?.data) ? data.data : [];
}

export async function deezerGetArtistDetail(artistId: string): Promise<any> {
  return deezerFetchJson(`${BASE}/artist/${encodeURIComponent(artistId)}`);
}

export async function deezerGetArtistAlbums(
  artistId: string,
  limit = 25,
): Promise<any[]> {
  const data = await deezerFetchJson(
    `${BASE}/artist/${encodeURIComponent(artistId)}/albums?limit=${limit}`,
  );
  return Array.isArray(data?.data) ? data.data : [];
}

export async function deezerGetAlbumDetail(albumId: string): Promise<any> {
  return deezerFetchJson(`${BASE}/album/${encodeURIComponent(albumId)}`);
}

export async function deezerGetTrack(trackId: string): Promise<any> {
  return deezerFetchJson(`${BASE}/track/${encodeURIComponent(trackId)}`);
}

export async function deezerGetRelatedArtists(
  deezerArtistId: number,
  limit = 30,
): Promise<Array<{ id: number; name: string }>> {
  const data = await deezerFetchJson(
    `${BASE}/artist/${encodeURIComponent(String(deezerArtistId))}/related?limit=${limit}`,
  );
  const list = Array.isArray(data?.data) ? data.data : [];
  return list
    .filter((a: any) => a?.id && a?.name)
    .map((a: any) => ({
      id: Number(a.id),
      name: String(a.name),
    }));
}

export async function deezerGetArtistTopTracks(
  deezerArtistId: number,
  limit = 15,
): Promise<
  Array<{
    title: string;
    artist: string;
    album: string;
    duration: number;
    albumImage: string;
    deezerId: number;
  }>
> {
  const data = await deezerFetchJson(
    `${BASE}/artist/${encodeURIComponent(String(deezerArtistId))}/top?limit=${limit}`,
  );
  const list = Array.isArray(data?.data) ? data.data : [];
  return list
    .filter((t: any) => t?.title)
    .map((t: any) => ({
      title: String(t.title),
      artist: String(t.artist?.name || ""),
      album: String(t.album?.title || "Single"),
      duration: Number(t.duration) || 0,
      albumImage: String(
        t.album?.cover_xl || t.album?.cover_big || t.album?.cover_medium || "",
      ),
      deezerId: Number(t.id) || 0,
    }));
}
