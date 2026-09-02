import type {
  DownloadAdapter,
  DownloadRequest,
  DownloadProgress,
  DownloadResult,
  SearchQuery,
  SearchCandidate,
} from "../../core/contracts/download.js";

export class NullDownloadAdapter implements DownloadAdapter {
  readonly name = "NullDownloadAdapter";

  async search(_query: SearchQuery): Promise<SearchCandidate[]> {
    return [];
  }

  async download(
    request: DownloadRequest,
    onProgress: (p: DownloadProgress) => void,
  ): Promise<DownloadResult> {
    onProgress({
      jobId: request.jobId,
      status: "error",
      percent: 0,
      message:
        "No download adapter configured. Please drop files manually or configure DOWNLOAD_ADAPTER_PATH.",
    });
    return {
      jobId: request.jobId,
      status: "failed",
      files: [],
      errors: ["No download adapter configured"],
    };
  }

  async cancel(_jobId: string): Promise<void> {}
}
