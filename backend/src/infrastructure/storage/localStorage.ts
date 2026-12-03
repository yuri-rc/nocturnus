import fs from "fs";
import path from "path";
import { config } from "../../config/index.js";
import type {
  StorageAdapter,
  StorageStreamResult,
} from "../../core/contracts/storage.js";

function getAudioMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".flac") return "audio/flac";
  if (ext === ".m4a") return "audio/mp4";
  if (ext === ".ogg" || ext === ".opus") return "audio/ogg";
  return "audio/mpeg";
}

export class LocalStorageAdapter implements StorageAdapter {
  readonly name: string = "LocalStorageAdapter";

  protected resolvePath(filePath: string): string {
    if (path.isAbsolute(filePath)) return filePath;
    return path.join(config.musicLibraryPath, filePath);
  }

  async getTrackStream(
    filePath: string,
    range?: { start: number; end?: number },
  ): Promise<StorageStreamResult> {
    const fullPath = this.resolvePath(filePath);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    const stat = fs.statSync(fullPath);
    const totalSize = stat.size;
    const contentType = getAudioMimeType(fullPath);

    let start = 0;
    let end = totalSize - 1;

    if (range) {
      start = range.start;
      if (range.end !== undefined && range.end <= totalSize - 1) {
        end = range.end;
      }
    }

    const contentLength = end - start + 1;
    const stream = fs.createReadStream(fullPath, { start, end });

    return {
      stream,
      contentLength,
      contentType,
      totalSize,
    };
  }

  async getCoverPath(coverKey: string): Promise<string | null> {
    if (path.isAbsolute(coverKey) && fs.existsSync(coverKey)) {
      return coverKey;
    }
    const inLibrary = path.join(config.musicLibraryPath, coverKey);
    if (fs.existsSync(inLibrary)) {
      return inLibrary;
    }
    const safeName = coverKey.replace(/[/\\]/g, "__");
    const inCoversCache = path.join(config.coversCacheDir, safeName);
    if (fs.existsSync(inCoversCache)) {
      return inCoversCache;
    }
    return null;
  }

  async saveTrack(
    destinationRelPath: string,
    localSourcePath: string,
  ): Promise<void> {
    const dest = this.resolvePath(destinationRelPath);
    const dir = path.dirname(dest);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.copyFileSync(localSourcePath, dest);
  }

  async deleteTrack(filePath: string): Promise<void> {
    const fullPath = this.resolvePath(filePath);
    if (fs.existsSync(fullPath)) {
      fs.rmSync(fullPath, { force: true });
    }
  }

  async deleteAlbumFolder(albumRelPath: string): Promise<void> {
    const fullPath = this.resolvePath(albumRelPath);
    if (fs.existsSync(fullPath)) {
      fs.rmSync(fullPath, { recursive: true, force: true });
    }
  }
}
