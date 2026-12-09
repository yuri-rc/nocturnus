export interface SearchQuery {
  artist: string;
  title?: string;
  album?: string;
  isrc?: string;
  duration?: number;
  alternateTitles?: string[];
}

export interface SearchCandidate {
  id: string;
  source: string;
  title: string;
  duration: number;
  url?: string;
  thumbnail?: string;
}

export interface DownloadRequest {
  jobId: string;
  type: "track" | "album" | "artist" | "playlist";
  query: SearchQuery;
  outputDir: string;
  format: "mp3" | "flac";
  bitrate?: string;
  candidateId?: string;
  sourceUrl?: string;
}

export interface DownloadProgress {
  jobId: string;
  status: "searching" | "downloading" | "converting" | "completed" | "error";
  percent: number;
  message?: string;
}

export interface DownloadedFile {
  path: string;
  format: string;
  bitrate?: number;
}

export interface DownloadResult {
  jobId: string;
  status: "success" | "partial" | "failed";
  files: DownloadedFile[];
  errors: string[];
}

export interface DownloadAdapter {
  readonly name: string;
  search?(query: SearchQuery): Promise<SearchCandidate[]>;
  download(
    request: DownloadRequest,
    onProgress: (p: DownloadProgress) => void,
  ): Promise<DownloadResult>;
  cancel?(jobId: string): Promise<void>;
}
