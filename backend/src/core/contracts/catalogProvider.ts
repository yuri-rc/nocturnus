export type ExternalProviderName = "tidal" | "deezer";
export type ExternalProviderPrefix = "td:" | "dz:";
export type ExternalAlbumType = "album" | "ep" | "single";

export interface UnifiedArtist {
  name: string;
  externalId?: string;
  lastfmName?: string;
  image?: string;
  popularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
}

export interface UnifiedTrack {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  isrc?: string;
  externalId?: string;
  previewUrl?: string;
  popularity?: number;
  artistPopularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  trackNumber?: number;
  discNumber?: number;
  albumImage?: string;
}

export interface UnifiedAlbum {
  title: string;
  artist: string;
  externalId?: string;
  year?: number;
  releaseDate?: string;
  image?: string;
  trackCount?: number;
  totalTracks?: number;
  albumType?: ExternalAlbumType;
  popularity?: number;
  artistPopularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  explicit?: boolean;
  mediaTags?: string[];
}

export interface ExternalArtistInfo {
  externalId: string;
  name: string;
  image?: string;
  genres?: string[];
}

export interface ExternalArtistAlbumItem {
  externalId: string;
  title: string;
  artist: string;
  artistExternalId?: string;
  albumType: ExternalAlbumType;
  year?: number;
  releaseDate?: string;
  image?: string;
  totalTracks?: number;
}

export interface ExternalArtistCatalog {
  artist: ExternalArtistInfo;
  albums: ExternalArtistAlbumItem[];
}

export interface ExternalArtistCatalogPage extends ExternalArtistCatalog {
  nextCursor?: string | null;
  hasMore: boolean;
}

export interface ExternalAlbumInfo {
  externalId: string;
  title: string;
  artist: string;
  artistExternalId?: string;
  artistImage?: string;
  albumType: ExternalAlbumType;
  year?: number;
  releaseDate?: string;
  image?: string;
  totalTracks?: number;
}

export interface ExternalAlbumTrackItem {
  externalId: string;
  title: string;
  artist: string;
  duration?: number;
  isrc?: string;
  trackNumber?: number;
  discNumber?: number;
}

export interface ExternalAlbumCatalog {
  album: ExternalAlbumInfo;
  tracks: ExternalAlbumTrackItem[];
}

export interface ExternalCatalogProvider {
  readonly name: ExternalProviderName;
  readonly prefix: ExternalProviderPrefix;
  isAvailable(): boolean;
  searchArtists(query: string): Promise<UnifiedArtist[]>;
  searchAlbums(query: string, artist?: string): Promise<UnifiedAlbum[]>;
  searchTracks(query: string, artist?: string): Promise<UnifiedTrack[]>;
  getArtistCatalog(
    rawExternalId: string,
    options?: { cursor?: string },
  ): Promise<ExternalArtistCatalogPage>;
  getArtistFallbackName?(rawExternalId: string): string | undefined;
  findArtistIdByName?(name: string): Promise<string | undefined>;
  getAlbumCatalog(rawExternalId: string): Promise<ExternalAlbumCatalog>;
  getAlbumHint?(
    rawExternalId: string,
  ): { title: string; artist: string } | undefined;
  findAlbumIdByQuery?(query: string): Promise<string | undefined>;
}
