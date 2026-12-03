# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning (SemVer)](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-03
### Added
- **Backend (`backend/`):** Fastify + SQLite + WebSocket server with session/device synchronization, decoupled media streaming (`StorageAdapter`), agnostic ingestion (`DownloadAdapter`/`sourceUrl`), shared profiles, accurate play history tracking, and retrospective engine/scheduler.
- **Desktop (`frontend/`):** Electron + React client with synchronized player, session and queue management, search, albums, artists, shared playlists, favorites, and Stories retrospective.
- **Mobile (`mobile/`):** Android app in Kotlin/Jetpack Compose/Media3 with playback parity, search, library, lyrics, queue, downloads, profiles, and retrospective sharing.

<details>
<summary>🇧🇷 Português</summary>

### Adicionado
- **Backend (`backend/`):** Servidor Fastify + SQLite + WebSocket com sincronização de sessões/dispositivos, streaming desacoplado (`StorageAdapter`), ingestão agnóstica (`DownloadAdapter`/`sourceUrl`), perfis compartilhados, coleta fiel de escutas e motor/scheduler de retrospectiva.
- **Desktop (`frontend/`):** Cliente Electron + React com player sincronizado, gerenciamento de sessões e fila, busca, álbuns, artistas, playlists compartilhadas, favoritos e retrospectiva em formato Stories.
- **Mobile (`mobile/`):** App Android em Kotlin/Jetpack Compose/Media3 com paridade de reprodução, busca, biblioteca, letras, fila, downloads, perfis e retrospectiva com compartilhamento.

</details>
