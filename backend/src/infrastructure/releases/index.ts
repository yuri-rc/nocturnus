import { config } from "../../config/index.js";
import type { ReleaseProvider } from "../../core/contracts/releaseProvider.js";
import { isTidalConfigured } from "../providers/tidal.js";
import { DeezerReleaseProvider } from "./deezerReleaseProvider.js";
import { TidalReleaseProvider } from "./tidalReleaseProvider.js";
import { NullReleaseProvider } from "./nullReleaseProvider.js";

let providerInstance: ReleaseProvider | null = null;

export function getReleaseProvider(): ReleaseProvider {
  if (providerInstance) return providerInstance;

  if (!config.releasesEnabled || config.releaseProvider === "none") {
    providerInstance = new NullReleaseProvider();
    return providerInstance;
  }

  if (config.releaseProvider === "tidal") {
    if (isTidalConfigured()) {
      providerInstance = new TidalReleaseProvider("background");
      return providerInstance;
    }
    console.warn(
      "[releases] RELEASE_PROVIDER=tidal sem credenciais configuradas; usando Deezer como fallback.",
    );
  }

  providerInstance = new DeezerReleaseProvider();
  return providerInstance;
}
