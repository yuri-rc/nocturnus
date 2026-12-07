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
