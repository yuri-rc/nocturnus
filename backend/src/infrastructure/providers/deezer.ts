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
