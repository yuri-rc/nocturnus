# Nocturnus Music Server

Nocturnus is a self-hosted audio streaming server built with Fastify, TypeScript, and SQLite. It implements a ports and adapters architecture, enabling custom storage and audio acquisition engines to be loaded dynamically without modifying the core codebase.

## Key Features

- **Ports and Adapters Architecture:** Decoupled business domain with contract interfaces for storage and download adapters.
- **Multi-Device Synchronization:** WebSocket-based protocol supporting active player hosts, remote controllers, and shared listening sessions.
- **Embedded Database:** SQLite database with automated migration runner via WAL mode.
- **Sliding Window Stream Cache:** Proactive audio prefetching and dynamic cache management for low-latency streaming.
- **Public Metadata Integration:** Built-in metadata providers for TIDAL v2, MusicBrainz, Last.fm, Deezer, LRCLIB (synced lyrics), and AcoustID.

## Architecture Overview

```
src/
├── core/                        # Core domain models, contracts, and business logic
│   ├── contracts/               # StorageAdapter, DownloadAdapter, MetadataProvider
│   ├── types/                   # Domain entities (Track, Album, Artist, Playlist, Job)
│   └── services/                # Library, Streaming & Job Queue services
│
├── infrastructure/              # Concrete implementations & external drivers
│   ├── storage/                 # LocalStorageAdapter (default filesystem driver)
│   ├── download/                # NullDownloadAdapter (default manual driver)
│   ├── providers/               # Public metadata integrations (TIDAL v2, Deezer, LRCLIB, etc.)
│   └── database/                # SQLite client and migrations
│
└── api/                         # Presentation & transport layer
    ├── routes/                  # Fastify REST endpoints
    └── ws/                      # WebSocket session management and sync protocol
```

## Getting Started

### Prerequisites

- Node.js 22.x or higher
- npm 10.x or higher
- FFmpeg (for metadata extraction and stream transcoding)

### Installation

1. Install dependencies:

   ```bash
   npm install
   ```

2. Configure environment variables:

   ```bash
   cp .env.example .env
   ```

3. Run database migrations:

   ```bash
   npm run migrate
   ```

4. Start the server:
   ```bash
   npm run dev
   ```

The REST API will be available at `http://localhost:3000` and the WebSocket endpoint at `ws://localhost:3000/ws`.

## Environment Variables

| Variable                | Description                                     | Default                      |
| :---------------------- | :---------------------------------------------- | :--------------------------- |
| `PORT`                  | HTTP server port                                | `3000`                       |
| `NODE_ENV`              | Environment mode (`development` / `production`) | `production`                 |
| `DB_PATH`               | SQLite database file path                       | `./data/library.db`          |
| `MUSIC_LIBRARY_PATH`    | Local music library directory                   | `./music/library`            |
| `DOWNLOADS_PATH`        | Temporary download staging directory            | `./music/.downloads`         |
| `STORAGE_ADAPTER_PATH`  | Path to custom `StorageAdapter` module          | _None (LocalStorageAdapter)_ |
| `DOWNLOAD_ADAPTER_PATH` | Path to custom `DownloadAdapter` module         | _None (NullDownloadAdapter)_ |
| `CACHE_ENABLED`         | Enable sliding stream cache                     | `true`                       |
| `CACHE_DIR`             | Cache directory for streaming chunks            | `./music/.cache`             |
| `COVERS_CACHE_DIR`      | Directory for cached cover art                  | `./data/covers`              |
| `TIDAL_CLIENT_ID`       | TIDAL API v2 Client ID (metadata catalog)       | _Optional_                   |
| `TIDAL_CLIENT_SECRET`   | TIDAL API v2 Client Secret                      | _Optional_                   |
| `LASTFM_API_KEY`        | Last.fm API Key (scrobbling and metadata)       | _Optional_                   |
| `ACOUST_ID_API_KEY`     | AcoustID API Key (audio fingerprinting)         | _Optional_                   |

## Custom Adapters

Nocturnus provides abstract contracts for storage and audio acquisition. Custom adapters can be implemented as standalone ES modules and loaded via environment variables.

### StorageAdapter Interface

```typescript
import type {
  StorageAdapter,
  StorageStreamResult,
} from "./core/contracts/storage.js";

export class CustomStorageAdapter implements StorageAdapter {
  readonly name = "CustomStorage";

  async getTrackStream(
    filePath: string,
    range?: { start: number; end?: number },
  ): Promise<StorageStreamResult> {
    // Return readable stream, contentLength, contentType, totalSize
  }

  async getCoverPath(coverKey: string): Promise<string | null> {
    // Return local file path or null
  }

  async saveTrack(
    destinationRelPath: string,
    localSourcePath: string,
  ): Promise<void> {
    // Persist track file to destination
  }

  async deleteTrack(filePath: string): Promise<void> {
    // Remove track file
  }

  async deleteAlbumFolder(albumRelPath: string): Promise<void> {
    // Remove album directory
  }
}
```

Specify the adapter path in your `.env`:

```env
STORAGE_ADAPTER_PATH=/path/to/compiled/storage-adapter.js
```

## Docker Deployment

To deploy using Docker:

```bash
docker compose up -d
```

## License

MIT
