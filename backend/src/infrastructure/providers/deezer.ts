const BASE = "https://api.deezer.com";

export async function deezerGetArtistImage(
  name: string,
): Promise<string | undefined> {
  const res = await fetch(
    `${BASE}/search/artist?q=${encodeURIComponent(name)}&limit=1`,
  );
  if (!res.ok) return undefined;
  const data = (await res.json()) as any;
  const artist = data.data?.[0];
  return (
    artist?.picture_big ||
    artist?.picture_medium ||
    artist?.picture ||
    undefined
  );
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
  limit = 5,
): Promise<any[]> {
  const data = await deezerFetchJson(
    `${BASE}/search/artist?q=${encodeURIComponent(name)}&limit=${limit}`,
  );
  return Array.isArray(data?.data) ? data.data : [];
}

export async function deezerSearchAlbums(
  query: string,
  limit = 10,
): Promise<any[]> {
  const data = await deezerFetchJson(
    `${BASE}/search/album?q=${encodeURIComponent(query)}&limit=${limit}`,
  );
  return Array.isArray(data?.data) ? data.data : [];
}

export async function deezerSearchTracks(
  query: string,
  limit = 10,
): Promise<any[]> {
  const data = await deezerFetchJson(
    `${BASE}/search/track?q=${encodeURIComponent(query)}&limit=${limit}`,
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
