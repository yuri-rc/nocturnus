import { config } from "../../config/index.js";
import type { StorageAdapter } from "../../core/contracts/storage.js";
import { LocalStorageAdapter } from "./localStorage.js";

let storageInstance: StorageAdapter | null = null;

export async function loadStorageAdapter(): Promise<StorageAdapter> {
  if (storageInstance) return storageInstance;

  const adapterPath =
    (config as any).storageAdapterPath || process.env.STORAGE_ADAPTER_PATH;
  if (adapterPath) {
    try {
      const mod = await import(adapterPath);
      const Cls = mod.default || mod.StorageAdapter || mod;
      const instance = typeof Cls === "function" ? new Cls() : Cls;
      if (typeof instance.getTrackStream !== "function") {
        throw new Error("Invalid StorageAdapter plugin");
      }
      storageInstance = instance as StorageAdapter;
      console.log(
        `[storage] Loaded custom storage adapter: ${storageInstance.name}`,
      );
      return storageInstance;
    } catch (err: any) {
      console.error(
        `[storage] Failed to load custom storage adapter:`,
        err.message,
      );
      throw err;
    }
  }

  storageInstance = new LocalStorageAdapter();
  return storageInstance;
}

export function getStorageAdapter(): StorageAdapter {
  if (!storageInstance) {
    storageInstance = new LocalStorageAdapter();
  }
  return storageInstance;
}
