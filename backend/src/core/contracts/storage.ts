import type { Readable } from "stream";

export interface StorageStreamResult {
  stream: Readable;
  contentLength: number;
  contentType: string;
  totalSize: number;
}

export interface StorageAdapter {
  readonly name: string;
  getTrackStream(
    filePath: string,
    range?: { start: number; end?: number },
  ): Promise<StorageStreamResult>;
  getCoverPath(coverKey: string): Promise<string | null>;
  saveTrack(destinationRelPath: string, localSourcePath: string): Promise<void>;
  deleteTrack(filePath: string): Promise<void>;
  deleteAlbumFolder(albumRelPath: string): Promise<void>;
}
