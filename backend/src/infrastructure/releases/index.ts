import { config } from "../../config/index.js";
import type { ReleaseProvider } from "../../core/contracts/releaseProvider.js";
import { DeezerReleaseProvider } from "./deezerReleaseProvider.js";
import { SpotifyReleaseProvider } from "./spotifyReleaseProvider.js";
import { NullReleaseProvider } from "./nullReleaseProvider.js";

let providerInstance: ReleaseProvider | null = null;

export function getReleaseProvider(): ReleaseProvider {
  if (providerInstance) return providerInstance;

  if (!config.releasesEnabled || config.releaseProvider === "none") {
    providerInstance = new NullReleaseProvider();
    return providerInstance;
  }

  if (config.releaseProvider === "spotify") {
    if (config.spotifyClientId && config.spotifyClientSecret) {
      providerInstance = new SpotifyReleaseProvider();
      return providerInstance;
    }
    console.warn(
      "[releases] RELEASE_PROVIDER=spotify sem credenciais configuradas; usando Deezer como fallback.",
    );
  }

  providerInstance = new DeezerReleaseProvider();
  return providerInstance;
}
