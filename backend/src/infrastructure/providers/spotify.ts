import { config } from "../../config/index.js";

let tokenCache: { access_token: string; expires_at: number } | null = null;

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
  const t = await getToken();
  const res = await fetch(
    `https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=${type}&limit=${limit}`,
    { headers: { Authorization: `Bearer ${t}` } },
  );
  if (!res.ok) throw new Error(`Spotify search (${type}) error: ${res.status}`);
  return res.json();
}

export async function spotifySearchArtist(name: string): Promise<any[]> {
  const data = await spotifySearch("artist", name, 5);
  return data.artists?.items || [];
}

export async function spotifySearchAlbum(
  name: string,
  artist?: string,
): Promise<any[]> {
  const q = artist ? `album:${name} artist:${artist}` : name;
  const data = await spotifySearch("album", q, 10);
  return data.albums?.items || [];
}

export async function spotifySearchTrack(
  title: string,
  artist?: string,
): Promise<any[]> {
  const q = artist ? `track:${title} artist:${artist}` : title;
  const data = await spotifySearch("track", q, 10);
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
  const t = await getToken();
  const res = await fetch(
    `https://api.spotify.com/v1/albums/${albumId}/tracks?limit=50`,
    {
      headers: { Authorization: `Bearer ${t}` },
    },
  );
  if (!res.ok) throw new Error(`Spotify getAlbumTracks error: ${res.status}`);
  const items = ((await res.json()) as any).items || [];
  if (items.length === 0) return [];
  const ids = items
    .map((i: any) => i.id)
    .filter(Boolean)
    .join(",");
  if (!ids) return items;
  const res2 = await fetch(`https://api.spotify.com/v1/tracks?ids=${ids}`, {
    headers: { Authorization: `Bearer ${t}` },
  });
  if (!res2.ok) return items;
  return ((await res2.json()) as any).tracks || items;
}

export async function spotifyGetArtistAlbums(
  artistId: string,
  limit = 15,
): Promise<any[]> {
  const t = await getToken();
  const res = await fetch(
    `https://api.spotify.com/v1/artists/${encodeURIComponent(artistId)}/albums?include_groups=album,single&market=BR&limit=${limit}`,
    { headers: { Authorization: `Bearer ${t}` } },
  );
  if (!res.ok) throw new Error(`Spotify getArtistAlbums error: ${res.status}`);
  return ((await res.json()) as any).items || [];
}
