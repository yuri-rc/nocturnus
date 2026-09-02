export interface User {
  id: string;
  name: string;
  avatar_url?: string | null;
  created_at: number;
}

export interface Device {
  id: string;
  user_id: string;
  name: string;
  type?: "tv" | "phone" | "web" | "desktop";
  last_seen_at: number;
  is_active: number;
}

export interface Artist {
  id: string;
  name: string;
  cover_path?: string | null;
  created_at: number;
}

export interface Album {
  id: string;
  artist_id: string;
  title: string;
  folder_path: string;
  year?: number | null;
  cover_path?: string | null;
  created_at: number;
}

export interface Track {
  id: string;
  album_id: string;
  title: string;
  file_path?: string | null;
  file_hash?: string | null;
  track_number?: number | null;
  duration?: number | null;
  file_size?: number | null;
  bitrate?: number | null;
  spotify_id?: string | null;
  deezer_id?: number | null;
  isrc?: string | null;
  popularity?: number | null;
  preview_url?: string | null;
  cover_path?: string | null;
  lyrics?: string | null;
  lyrics_synced?: number;
  acoustid_fingerprint?: string | null;
  play_count?: number;
  last_played_at?: number | null;
  created_at: number;
}

export interface Favorite {
  user_id: string;
  track_id: string;
  created_at: number;
}

export interface Playlist {
  id: string;
  user_id: string;
  name: string;
  description?: string | null;
  cover_path?: string | null;
  is_radio?: number;
  created_at: number;
}

export interface PlaylistTrack {
  playlist_id: string;
  track_id: string;
  position: number;
  added_at: number;
}

export interface Play {
  id: string;
  user_id: string;
  track_id: string;
  device_id?: string | null;
  played_at: number;
  duration: number;
}

export interface Job {
  id: string;
  user_id: string;
  type: "download" | "radio";
  payload: string;
  status: "pending" | "running" | "completed" | "failed" | "cancelled";
  retry_count: number;
  error_message?: string | null;
  created_at: number;
  started_at?: number | null;
  completed_at?: number | null;
}

export type HomeItemType = "album" | "playlist" | "artist";

export interface HomeActivityItem {
  id: string;
  type: HomeItemType;
  title: string;
  subtitle: string;
  coverPath?: string | null;
  covers?: string[];
  artistId?: string;
  artistName?: string;
  albumId?: string;
  trackCount?: number;
  playCount: number;
  lastPlayedAt: number;
}
