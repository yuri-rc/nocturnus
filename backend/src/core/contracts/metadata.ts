export interface MetadataTrack {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  isrc?: string;
  trackNumber?: number;
}

export interface MetadataAlbum {
  title: string;
  artist: string;
  spotifyId?: string;
  releaseDate?: string;
  year?: number;
  coverUrl?: string;
  tracks: MetadataTrack[];
}

export interface LyricsResult {
  lyrics: string;
  lyricsSynced: boolean;
}
