import type { Track } from "../../screens/Album";

export interface RemoteTrackSummary {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  coverUrl?: string;
  duration: number;
}

export function formatPlayerTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

export function buildTrackPayload(
  t: Track,
  fallbackDuration = 0,
): RemoteTrackSummary {
  return {
    trackId: t.id,
    title: t.title,
    artist: t.artist?.name || "",
    album: t.album?.title || "",
    coverUrl: t.coverPath
      ? t.coverPath.replace(/^http:\/\/(localhost|127\.0\.0\.1):3000/, "")
      : undefined,
    duration: t.duration || fallbackDuration || 0,
  };
}
