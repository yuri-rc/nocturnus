import { config } from "../../config/index.js";
import type { DownloadAdapter } from "../../core/contracts/download.js";
import { NullDownloadAdapter } from "./nullDownload.js";

let downloadInstance: DownloadAdapter | null = null;

export async function loadDownloadAdapter(): Promise<DownloadAdapter> {
  if (downloadInstance) return downloadInstance;

  if (config.downloadAdapterPath) {
    try {
      const mod = await import(config.downloadAdapterPath);
      const Cls = mod.default || mod.DownloadAdapter || mod.Adapter || mod;
      const instance = typeof Cls === "function" ? new Cls() : Cls;
      if (!instance.name || typeof instance.download !== "function") {
        throw new Error("Invalid DownloadAdapter plugin");
      }
      downloadInstance = instance as DownloadAdapter;
      console.log(
        `[download] Loaded custom download adapter: ${downloadInstance.name}`,
      );
      return downloadInstance;
    } catch (err: any) {
      console.error(
        `[download] Failed to load custom download adapter:`,
        err.message,
      );
      throw err;
    }
  }

  downloadInstance = new NullDownloadAdapter();
  return downloadInstance;
}

export function getDownloadAdapter(): DownloadAdapter {
  if (!downloadInstance) {
    downloadInstance = new NullDownloadAdapter();
  }
  return downloadInstance;
}
