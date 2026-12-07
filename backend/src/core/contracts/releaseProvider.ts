export interface ExternalArtistMatch {
  externalId: string;
  name: string;
}

export interface ExternalReleaseTrack {
  trackNumber: number;
  title: string;
  artistName?: string;
  duration?: number;
  isrc?: string;
  externalTrackId?: string;
}

export interface ExternalRelease {
  externalId: string;
  title: string;
  releaseType: "album" | "ep" | "single";
  releaseDate: string; // YYYY-MM-DD
  coverUrl?: string;
  trackCount?: number;
}

export interface ReleaseProvider {
  readonly name: string;
  resolveArtist(artistName: string): Promise<ExternalArtistMatch | null>;
  getArtistRecentReleases(
    externalArtistId: string,
    sinceDateIso: string,
  ): Promise<ExternalRelease[]>;
  getReleaseTracks(externalReleaseId: string): Promise<ExternalReleaseTrack[]>;
}
