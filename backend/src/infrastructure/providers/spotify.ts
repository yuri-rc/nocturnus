import { config } from "../../config/index.js";

let tokenCache: { access_token: string; expires_at: number } | null = null;
let spotifyCooldownUntil = 0;

export function isSpotifyRateLimited(): boolean {
  return Date.now() < spotifyCooldownUntil;
}

async function spotifyFetch(url: string, label: string): Promise<Response> {
  if (Date.now() < spotifyCooldownUntil) {
    throw new Error(`Spotify ${label} error: 429 (cooldown)`);
  }
  const t = await getToken();
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${t}` },
  });
  if (res.status === 429) {
    const retryAfterSec = parseInt(res.headers.get("retry-after") || "60", 10);
    const waitMs =
      (Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(retryAfterSec, 300)
        : 60) * 1000;
    spotifyCooldownUntil = Math.max(spotifyCooldownUntil, Date.now() + waitMs);
  }
  return res;
}

async function getToken(): Promise<string> {
  if (tokenCache && tokenCache.expires_at > Date.now() + 60000) {
    return tokenCache.access_token;
  }
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization:
        "Basic " +
        Buffer.from(
          `${config.spotifyClientId}:${config.spotifyClientSecret}`,
        ).toString("base64"),
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new Error(`Spotify auth error: ${res.status}`);
  const data = (await res.json()) as any;
  tokenCache = {
    access_token: data.access_token,
    expires_at: Date.now() + data.expires_in * 1000,
  };
  return data.access_token;
}

async function spotifySearch(
  type: "artist" | "album" | "track",
  q: string,
  limit = 10,
): Promise<any> {
  const res = await spotifyFetch(
    `https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=${type}&limit=${limit}`,
    `search (${type})`,
  );
  if (!res.ok) throw new Error(`Spotify search (${type}) error: ${res.status}`);
  return res.json();
}

export async function spotifySearchArtist(
  name: string,
  limit = 10,
): Promise<any[]> {
  const data = await spotifySearch("artist", name, limit);
  return data.artists?.items || [];
}

export async function spotifySearchAlbum(
  name: string,
  artist?: string,
  limit = 10,
): Promise<any[]> {
  const q = artist ? `album:${name} artist:${artist}` : name;
  const data = await spotifySearch("album", q, limit);
  return data.albums?.items || [];
}

export async function spotifySearchTrack(
  title: string,
  artist?: string,
  limit = 10,
): Promise<any[]> {
  const q = artist ? `track:${title} artist:${artist}` : title;
  const data = await spotifySearch("track", q, limit);
  return data.tracks?.items || [];
}

export async function spotifyGetArtistTopTracks(id: string): Promise<any[]> {
  const t = await getToken();
  const res = await fetch(
    `https://api.spotify.com/v1/artists/${id}/top-tracks?market=BR`,
    {
      headers: { Authorization: `Bearer ${t}` },
    },
  );
  return ((await res.json()) as any).tracks || [];
}

export async function spotifyGetRelatedArtists(id: string): Promise<any[]> {
  const t = await getToken();
  const res = await fetch(
    `https://api.spotify.com/v1/artists/${id}/related-artists`,
    {
      headers: { Authorization: `Bearer ${t}` },
    },
  );
  return ((await res.json()) as any).artists || [];
}

export async function spotifyGetAlbum(albumId: string): Promise<any> {
  const t = await getToken();
  const res = await fetch(`https://api.spotify.com/v1/albums/${albumId}`, {
    headers: { Authorization: `Bearer ${t}` },
  });
  if (!res.ok) throw new Error(`Spotify getAlbum error: ${res.status}`);
  return res.json();
}

export async function spotifyGetArtist(artistId: string): Promise<any> {
  const t = await getToken();
  const res = await fetch(`https://api.spotify.com/v1/artists/${artistId}`, {
    headers: { Authorization: `Bearer ${t}` },
  });
  if (!res.ok) throw new Error(`Spotify getArtist error: ${res.status}`);
  return res.json();
}

export async function spotifyGetAlbumTracks(albumId: string): Promise<any[]> {
  const items: any[] = [];
  let nextUrl: string | null =
    `https://api.spotify.com/v1/albums/${encodeURIComponent(albumId)}/tracks?limit=50`;

  while (nextUrl && items.length < 500) {
    const res = await spotifyFetch(nextUrl, "getAlbumTracks");
    if (!res.ok) throw new Error(`Spotify getAlbumTracks error: ${res.status}`);
    const page = (await res.json()) as any;
    const pageItems = Array.isArray(page?.items) ? page.items : [];
    items.push(...pageItems);
    nextUrl = typeof page?.next === "string" && page.next ? page.next : null;
  }

  if (items.length === 0) return [];

  const enrichedById = new Map<string, any>();
  const allIds = items.map((i: any) => i.id).filter(Boolean) as string[];
  for (let i = 0; i < allIds.length; i += 50) {
    const batch = allIds.slice(i, i + 50);
    const res2 = await spotifyFetch(
      `https://api.spotify.com/v1/tracks?ids=${batch.join(",")}`,
      "getTracks",
    );
    if (!res2.ok) continue;
    const tracksData = ((await res2.json()) as any).tracks || [];
    for (const tr of tracksData) {
      if (tr?.id) enrichedById.set(tr.id, tr);
    }
  }

  return items.map((item: any) => enrichedById.get(item.id) || item);
}

export async function spotifyGetArtistAlbums(
  artistId: string,
  limit = 10,
): Promise<any[]> {
  const res = await spotifyFetch(
    `https://api.spotify.com/v1/artists/${encodeURIComponent(artistId)}/albums?include_groups=album,single&market=BR&limit=${limit}`,
    "getArtistAlbums",
  );
  if (!res.ok) throw new Error(`Spotify getArtistAlbums error: ${res.status}`);
  return ((await res.json()) as any).items || [];
}

export async function spotifyGetAllArtistAlbums(
  artistId: string,
  maxItems = 200,
): Promise<any[]> {
  const t = await getToken();
  const items: any[] = [];
  let nextUrl: string | null =
    `https://api.spotify.com/v1/artists/${encodeURIComponent(artistId)}/albums?include_groups=album,single&market=BR&limit=50`;

  while (nextUrl && items.length < maxItems) {
    const res = await fetch(nextUrl, {
      headers: { Authorization: `Bearer ${t}` },
    });
    if (!res.ok) {
      throw new Error(`Spotify getAllArtistAlbums error: ${res.status}`);
    }
    const page = (await res.json()) as any;
    const pageItems = Array.isArray(page?.items) ? page.items : [];
    for (const item of pageItems) {
      items.push(item);
      if (items.length >= maxItems) break;
    }
    nextUrl = typeof page?.next === "string" && page.next ? page.next : null;
  }

  return items;
}
