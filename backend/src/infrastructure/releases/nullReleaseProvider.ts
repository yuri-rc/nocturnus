import type {
  ExternalArtistMatch,
  ExternalRelease,
  ExternalReleaseTrack,
  ReleaseProvider,
} from "../../core/contracts/releaseProvider.js";

export class NullReleaseProvider implements ReleaseProvider {
  readonly name = "none";

  async resolveArtist(_artistName: string): Promise<ExternalArtistMatch | null> {
    return null;
  }

  async getArtistRecentReleases(
    _externalArtistId: string,
    _sinceDateIso: string,
  ): Promise<ExternalRelease[]> {
    return [];
  }

  async getReleaseTracks(
    _externalReleaseId: string,
  ): Promise<ExternalReleaseTrack[]> {
    return [];
  }
}
