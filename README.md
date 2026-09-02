# Nocturnus

Nocturnus is a modern, self-hosted personal music streaming ecosystem built for homelab environments. It comprises a lightweight Fastify audio server and a desktop client powered by Electron and React.

## Monorepo Structure

```
nocturnus/
├── backend/          # Fastify audio streaming server (Ports & Adapters)
├── frontend/         # Desktop application (Electron, React, TypeScript)
└── .gitignore        # Monorepo exclusions and secret protection
```

## Key Capabilities

- **Ports & Adapters Core:** Completely decoupled audio acquisition and storage engines via typed interfaces (`StorageAdapter`, `DownloadAdapter`).
- **Sliding Stream Cache:** Dynamic audio chunk caching and stream prefetching for minimal playback latency.
- **Multi-Device Synchronization:** Real-time WebSocket protocol supporting dedicated player hosts, remote controllers, and collaborative sessions.
- **Embedded Database:** SQLite database with automated migration runner.
- **Synced Lyrics:** Automatic synchronized and plain lyric resolution via LRCLIB.
- **Public Metadata:** Built-in metadata integration with Spotify, MusicBrainz, Last.fm, Deezer, and AcoustID fingerprinting.

## Quick Start

### 1. Backend Server

```bash
cd backend
npm install
cp .env.example .env
npm run migrate
npm run dev
```

The REST API will listen on `http://localhost:3000` and the WebSocket service on `ws://localhost:3000/ws`.

### 2. Desktop Frontend

```bash
cd frontend
npm install
npm start
```

## Documentation

For technical details regarding backend architecture and custom adapter development, refer to [backend/README.md](backend/README.md).

## License

MIT
