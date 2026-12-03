const BASE = "https://lrclib.net/api";

function cleanString(str: string): string {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stripFeat(title: string): string {
  return title
    .replace(/\s*[\(\[\{](feat|ft|with|part)[\.\s][^\)\]\}]+[\)\]\}]/gi, "")
    .replace(/\s*-\s*(feat|ft|with|part)[\.\s].+$/gi, "")
    .trim();
}

export async function lrclibGetLyrics(
  track: string,
  artist: string,
  album?: string,
  duration?: number,
): Promise<{ plain: string | null; synced: string | null; isSynced: boolean }> {
  const headers = {
    "Lrclib-Client": "Nocturnus/1.0 (https://github.com/yr/nocturnus)",
  };

  // 1. Tentativa Estrita (/api/get)
  try {
    const params = new URLSearchParams({
      track_name: track,
      artist_name: artist,
    });
    if (album) params.set("album_name", album);
    if (duration) params.set("duration", String(duration));

    const res = await fetch(`${BASE}/get?${params}`, { headers });
    if (res.ok) {
      const data = (await res.json()) as any;
      if (data.plainLyrics || data.syncedLyrics) {
        return {
          plain: data.plainLyrics || null,
          synced: data.syncedLyrics || null,
          isSynced: !!data.syncedLyrics,
        };
      }
    }
  } catch {}

  // 2. Tentativa Relaxada (/api/get só com track e artista primário)
  const primaryArtist = artist
    .split(/[,&/]/)[0]
    .replace(/\s*(feat|ft)\..*$/i, "")
    .trim();
  const cleanTrackTitle = stripFeat(track);

  try {
    const params = new URLSearchParams({
      track_name: cleanTrackTitle,
      artist_name: primaryArtist,
    });
    const res = await fetch(`${BASE}/get?${params}`, { headers });
    if (res.ok) {
      const data = (await res.json()) as any;
      if (data.plainLyrics || data.syncedLyrics) {
        return {
          plain: data.plainLyrics || null,
          synced: data.syncedLyrics || null,
          isSynced: !!data.syncedLyrics,
        };
      }
    }
  } catch {}

  // 3. Busca Aberta (/api/search?q=...) com tolerância a múltiplos artistas e produtores
  const queries = [
    `${primaryArtist} ${cleanTrackTitle}`.trim(),
    `${artist} ${track}`.trim(),
    cleanTrackTitle,
  ];

  for (const q of queries) {
    if (!q) continue;
    try {
      const res = await fetch(`${BASE}/search?q=${encodeURIComponent(q)}`, {
        headers,
      });
      if (!res.ok) continue;
      const results = (await res.json()) as any[];
      if (!Array.isArray(results) || results.length === 0) continue;

      const normTrack = cleanString(cleanTrackTitle);
      const normArtist = cleanString(primaryArtist);

      const candidates = results.filter((it) => {
        if (!it.plainLyrics && !it.syncedLyrics) return false;
        const resTrack = cleanString(stripFeat(it.trackName || ""));
        const resArtist = cleanString(it.artistName || "");

        const trackMatches =
          resTrack === normTrack ||
          resTrack.includes(normTrack) ||
          normTrack.includes(resTrack);
        if (!trackMatches) return false;

        const artistMatches =
          !normArtist ||
          resArtist.includes(normArtist) ||
          normArtist.includes(resArtist);
        return artistMatches;
      });

      if (candidates.length > 0) {
        // Prioriza faixas com letra sincronizada
        candidates.sort((a, b) => {
          if (a.syncedLyrics && !b.syncedLyrics) return -1;
          if (!a.syncedLyrics && b.syncedLyrics) return 1;
          return 0;
        });

        const best = candidates[0];
        return {
          plain: best.plainLyrics || null,
          synced: best.syncedLyrics || null,
          isSynced: !!best.syncedLyrics,
        };
      }
    } catch {}
  }

  return { plain: null, synced: null, isSynced: false };
}
