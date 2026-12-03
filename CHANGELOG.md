# Changelog

Todas as alterações notáveis deste projeto serão documentadas neste arquivo.

O formato é baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/),
e este projeto adere ao [Versionamento Semântico (SemVer)](https://semver.org/lang/pt-BR/).

## [Unreleased]

## [1.0.0] - 2026-12-03
### Adicionado
- **Backend (`backend/`):** Servidor Fastify + SQLite + WebSocket com sincronização de sessões/dispositivos, streaming desacoplado (`StorageAdapter`), ingestão agnóstica (`DownloadAdapter`/`sourceUrl`), perfis compartilhados, coleta fiel de escutas e motor/scheduler de retrospectiva.
- **Desktop (`frontend/`):** Cliente Electron + React com player sincronizado, gerenciamento de sessões e fila, busca, álbuns, artistas, playlists compartilhadas, favoritos e retrospectiva em formato Stories.
- **Mobile (`mobile/`):** App Android em Kotlin/Jetpack Compose/Media3 com paridade de reprodução, busca, biblioteca, letras, fila, downloads, perfis e retrospectiva com compartilhamento.
