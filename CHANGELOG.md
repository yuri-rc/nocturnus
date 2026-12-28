# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning (SemVer)](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.8.0] - 2026-12-28
### Added
- **Desktop & Mobile (`SPEC-59`):** Added priority manual FIFO queue and `Play Next` parity across `queuePlayback.ts` and `QueueWindowSync.kt`, separating manual items (*"A seguir na fila"*) from context items (*"Próximas"*) with a `Clear` action and consistent `manualQueueCount` adjustments on skip, remove, reorder, and shuffle toggle.
- **Backend, Desktop & Mobile (`SPEC-60`):** Added parallel download worker pool (`DOWNLOAD_CONCURRENCY`, default `4`, clamp `1..8`), CPU semaphore (`DOWNLOAD_CPU_CONCURRENCY`, default `2`, clamp `1..4`) wrapping `fpcalc`/`ffmpeg`/`ffprobe`, and MusicBrainz rate limiter (`MUSICBRAINZ_MIN_INTERVAL_MS`, default `1100`) via new `asyncLimiter.ts` (+ unit tests); atomic `claimNextPendingJob`, boot-time `recoverStaleRunningJobs`, and cancellation guards in `jobRepository.ts` and `trackIngestionService.ts`; in-flight deduplication in `albumHydrationService.ts`; transactional artist/album/track resolution during ingestion; multi-job `getWorkerStatus()` (`runningCount`, `concurrency`, `activeJobs`) preserving legacy fields; and multi-job status pills in Desktop `Downloads` and Android `WorkerStatusPill`.
- **Mobile (`SPEC-61`):** Parallelized offline audio downloads with in-memory progress tracking (`OfflineDownloadManager.kt`).
- **Mobile (`PR #62`):** Added 768 KB prefetch of the next two tracks into `MediaCache` with cancellable `CacheWriter` (`invokeOnCompletion`), including transitions via `onMediaItemTransition` and `setRepeatMode`.

### Changed
- **Backend (`SPEC-51`–`SPEC-56`):** Decomposed `jobQueueService` with `JobRepository` and `EventBus`, extracted catalog/user/library/domain repositories and thin routes, introduced catalog provider strategy, and decomposed materialization, audio verification, release sync, streaming, radio, retrospective, and weekly discovery services.
- **Frontend (`SPEC-57`/`SPEC-58`):** Split desktop `Player` into dedicated hooks (`usePlayerAudioEngine`, `usePlayerWsSync`, `useTrackHydration`, `usePlayerTransport`, `usePlayerAutoplay`, `useListeningTelemetry`, `usePlayerMediaSession`) and adopted the Design System v2 UI kit across the remaining desktop screens.
- **Frontend (`frontend/`):** Switched `Albums` and `Artists` screens to a unified responsive vertical CSS grid (`.library-grid`, `repeat(auto-fill, minmax(200px, 1fr))`) reusing `AlbumCard` and `ArtistCard`.

### Fixed
- **Backend (`backend/`):** Fixed `SQLITE_ERROR: no such column: ca.image` across `GET /api/albums`, `GET /api/favorites`, `GET /api/playlists`, `GET /api/playlists/:id`, and `GET /api/artists/:id/favorites` by using the actual `catalog_albums.cover_url` column.
- **Backend, Desktop & Mobile (Listen Together / Jam sync, `PR #62` + `FIX-01`):** Broadcast authoritative `STATE_UPDATE` to all session roles (including other `player` devices, not only `controller`) on `PLAY`/`PAUSE`/`SEEK`/`SET_REPEAT`/`SET_SHUFFLE`/`NEXT`/`PREV` in `handler.ts`; replaced stale `playing?.id` closures with `playingRef.current?.id` and reset `pendingRemoteSeekRef`/`currentTime` on remote `NEXT`/`PREV` in Desktop `Player`; restored `coverUrl` fallback on controller display; preserved remote sync stubs (`isAllowedInQueue` + `__isSyncStub`), removed `remoteQueue.length > 0` gate on `REORDER_QUEUE`, consumed `pendingRemoteTrackIdRef` with `loadedmetadata` cleanup, and removed duplicate queue sync effect in `usePlayerWsSync.ts`; on Android, guarded `JOIN_SESSION` ownership via `lastSessionActionWasStart` and session-scoped `devices.collect`, and handled pause during `STATE_BUFFERING` via `onPlayWhenReadyChanged` and `!ctrl.playWhenReady`.
- **Desktop & Mobile (`SPEC-62`):** Hardened manual queue mutations with synchronous `playlistRef.current` updates in `PlaylistContext.tsx`, isolated offline temp files per `attemptId` with `TrackWaiterRegistry` in `OfflineDownloadManager.kt`, and kept an unconditional `Column` wrapper with `Modifier.animateItem()` gated on `!isDragging` in `QueueSheet.kt` to preserve drag across section headers.
- **Frontend (`PR #60`/`#61`):** Added system tray icon and taskbar `AppUserModelId`, restored horizontal carousel layout, and used `ActionButton` in `QueuePanel`.

<details>
<summary>🇧🇷 Português</summary>

### Adicionado
- **Desktop e Mobile (`SPEC-59`):** Fila manual FIFO prioritária e paridade de *Reproduzir a seguir* em `queuePlayback.ts` e `QueueWindowSync.kt`, separando itens manuais (*"A seguir na fila"*) do contexto (*"Próximas"*) com ação `Limpar` e ajuste consistente de `manualQueueCount` ao avançar, remover, reordenar e alternar aleatório.
- **Backend, Desktop e Mobile (`SPEC-60`):** Pool paralelo de downloads (`DOWNLOAD_CONCURRENCY`, padrão `4`, limite `1..8`), semáforo de CPU (`DOWNLOAD_CPU_CONCURRENCY`, padrão `2`, limite `1..4`) para `fpcalc`/`ffmpeg`/`ffprobe` e rate limiter de MusicBrainz (`MUSICBRAINZ_MIN_INTERVAL_MS`, padrão `1100`) via `asyncLimiter.ts` (+ testes unitários); `claimNextPendingJob` atômico, `recoverStaleRunningJobs` no boot e guardas de cancelamento em `jobRepository.ts` e `trackIngestionService.ts`; deduplicação in-flight em `albumHydrationService.ts`; resolução transacional de artista/álbum/faixa na ingestão; `getWorkerStatus()` multi-job (`runningCount`, `concurrency`, `activeJobs`) preservando campos legados; e pills de status multi-job no Desktop (`Downloads`) e Android (`WorkerStatusPill`).
- **Mobile (`SPEC-61`):** Downloads offline paralelos com rastreamento de progresso em memória (`OfflineDownloadManager.kt`).
- **Mobile (`PR #62`):** Prefetch de 768 KB das próximas duas faixas no `MediaCache` com `CacheWriter` cancelável (`invokeOnCompletion`), incluindo transições via `onMediaItemTransition` e `setRepeatMode`.

### Alterado
- **Backend (`SPEC-51`–`SPEC-56`):** Decomposição de `jobQueueService` com `JobRepository` e `EventBus`, extração de repositórios de catálogo/usuário/biblioteca/domínios e thin routes, strategy de provedores de catálogo e decomposição dos serviços de materialização, verificação de áudio, sync de lançamentos, streaming, rádio, retrospectiva e descobertas semanais.
- **Frontend (`SPEC-57`/`SPEC-58`):** Fatiamento do `Player` desktop em hooks dedicados (`usePlayerAudioEngine`, `usePlayerWsSync`, `useTrackHydration`, `usePlayerTransport`, `usePlayerAutoplay`, `useListeningTelemetry`, `usePlayerMediaSession`) e adoção do kit de UI Design System v2 nas telas restantes do desktop.
- **Frontend (`frontend/`):** Telas `Albums` e `Artists` convertidas para grid vertical responsivo unificado (`.library-grid`, `repeat(auto-fill, minmax(200px, 1fr))`) reutilizando `AlbumCard` e `ArtistCard`.

### Corrigido
- **Backend (`backend/`):** Corrigido `SQLITE_ERROR: no such column: ca.image` em `GET /api/albums`, `GET /api/favorites`, `GET /api/playlists`, `GET /api/playlists/:id` e `GET /api/artists/:id/favorites` usando a coluna real `catalog_albums.cover_url`.
- **Backend, Desktop e Mobile (Listen Together / Jam sync, `PR #62` + `FIX-01`):** Broadcast autoritativo de `STATE_UPDATE` para todos os papéis da sessão (incluindo outros `player`, não apenas `controller`) em `PLAY`/`PAUSE`/`SEEK`/`SET_REPEAT`/`SET_SHUFFLE`/`NEXT`/`PREV` em `handler.ts`; substituição de closures antigas `playing?.id` por `playingRef.current?.id` e reset de `pendingRemoteSeekRef`/`currentTime` em `NEXT`/`PREV` remoto no `Player` Desktop; restauração de `coverUrl` no controller; preservação de stubs de sync remoto (`isAllowedInQueue` + `__isSyncStub`), remoção do bloqueio `remoteQueue.length > 0` em `REORDER_QUEUE`, consumo de `pendingRemoteTrackIdRef` com cleanup de `loadedmetadata` e remoção do `useEffect` duplicado em `usePlayerWsSync.ts`; no Android, proteção de propriedade do `JOIN_SESSION` via `lastSessionActionWasStart` e `devices.collect` com escopo de sessão, além de tratamento de pausa durante `STATE_BUFFERING` via `onPlayWhenReadyChanged` e `!ctrl.playWhenReady`.
- **Desktop e Mobile (`SPEC-62`):** Mutações da fila manual protegidas com atualização síncrona de `playlistRef.current` em `PlaylistContext.tsx`, arquivos temporários offline isolados por `attemptId` com `TrackWaiterRegistry` em `OfflineDownloadManager.kt` e wrapper `Column` incondicional com `Modifier.animateItem()` condicionado a `!isDragging` em `QueueSheet.kt` para preservar o arraste entre cabeçalhos de seção.
- **Frontend (`PR #60`/`#61`):** Adicionado ícone na bandeja do sistema e `AppUserModelId` na barra de tarefas, restaurado layout de carrossel horizontal e usado `ActionButton` em `QueuePanel`.

</details>

## [1.7.0] - 2026-12-23
### Added
- **Backend, Desktop & Mobile (`SPEC-49`):** Materialized `artist`, `album` (`origin='library'`, `external_id`), and full tracklist (`file_path = NULL`) immediately on download enqueue (`POST /api/downloads/album`, `POST /api/downloads`, `POST /api/albums/:id/download-missing`) via new `albumMaterializationService.ts` (+ unit tests), without auto-saving into `user_saved_albums`/`user_saved_artists`. Separated interaction (`hasLocalAlbum`/`canInteractTrack`: save album, favorite, add/remove playlist) from playback/offline (`isPlayable`), added non-blocking cover cache warmup and `COALESCE(cover_path, catalog_albums.image)` fallbacks, prioritized `targetAlbumId`/`targetTrackId` reconciliation in `jobQueueService.ts`, and added `AlbumInteractionGuardsTest.kt` on Android.
- **Backend (`backend/`):** Added `Cache-Control` headers to all `/covers/*` image responses in `covers.ts` (`public, max-age=604800` for album/track covers and `public, max-age=86400` without `immutable` for artist photos) so clients cache covers locally instead of re-downloading them on every screen navigation.
- **Frontend (`frontend/`):** Added Design System v2 two-layer token architecture (`src/style/tokens.css`), centralized `@keyframes spin` / `.nocturnus-spin` in `globals.css`, and new composed UI kit in `src/components/ui/` (`IconButton`, `ActionButton`, `CollectionHero`, `TrackList`/`TrackRow`, `Section`, `StateView`, `Modal`).
- **Frontend (`frontend/`):** Added `Card.Badge` and `Card.PlayButton` optional composition slots while preserving full backward compatibility.
- **Frontend (`frontend/`):** Added `useScrollRestoration` hook in `MainContent` to preserve and restore vertical and horizontal carousel scroll position on back/forward navigation (`POP`).

### Changed
- **Frontend (`frontend/`):** Converted `theme.css` into a backward-compatible alias bridge (`--color-secondary-text` aligned to `#888888`), tokenized `globals.css` (removed forced gray on `button:disabled > svg, > p` and set `button`/`svg` `color: inherit`), `Card`, `DropdownMenu` (moved `z-index` from inline JS to CSS token), and `HorizontalCarousel`.
- **Frontend (`frontend/`):** Migrated desktop layout, modals, and screens to semantic tokens from `tokens.css` (zero literal colors, redundant `font-family`, duplicate `@keyframes`, legacy `overflow: scroll`, magic `z-index`, or untransitioned `:hover` outside `Retrospective/`).
- **Frontend (`frontend/`):** Made the sidebar responsive (`--sidebar-width: 268px` on `> 1440px`, `232px` on `<= 1440px`), set section headings to white, kept heart white on pink box, and removed the unused `Músicas` item.
- **Frontend (`frontend/`):** Switched `Search` sections to `HorizontalCarousel`, removed legacy card `.actions` buttons (`▶ Tocar` / `Abrir álbum`), replaced `#ff6b6b` error color and gray `queued` icon, and switched to `CloudArrowDown`.
- **Frontend (`frontend/`):** Removed redundant back buttons from `ArtistFavorites`, `DiscoverWeekly`, and `Radio` (keeping the global `Header` back button and internal `Settings` sub-section navigation), and aligned `DiscoverWeekly`/`Radio` track rows with `Album`.
- **Frontend (`frontend/`):** Migrated collection screens (`DiscoverWeekly`, `Radio`, `Favorites`, `ArtistFavorites`, `Release`, `Playlist`, `Album`, and `Artist` action buttons) to the composed Design System v2 UI kit (`CollectionHero`, `IconButton`, `ActionButton`, `StateView`, `TrackList`, `TrackRow`), removing duplicated manual `hoveredTrackId` state and aligning kit dimensions pixel-for-pixel with `Album/styles.css`.

### Fixed
- **Backend (`backend/`):** Fixed local search (`GET /api/search/local` in `search.ts`) to split multi-word queries into tokens and match across combined artist/album/track fields (e.g., `"o grilo trela"` now matches artist `"O Grilo"` + track `"Trela"`).
- **Backend (`backend/`):** Fixed acoustic verification false positives in `audioVerificationService.ts` by mapping stylized `$` to `s`, matching symbol-only titles (`¿`), tolerating small catalog typos on longer titles (`isTypoCompatible`), and accepting alternate non-version parenthetical subtitles when base title, artist, duration, and high AcoustID score match (`isBaseTitleArtistMatch`).
- **Backend (`backend/`):** Added `extractPrimaryArtist()` (`artistName.ts`) and applied it in `jobQueueService.ts` and `catalogIdentityService.ts` so comma-separated artist credits resolve to the primary artist row (preserving full credits on `tracks.artist_name` and allowlisting known bands containing commas such as `Tyler, The Creator`).
- **Frontend (`frontend/`):** Wired the desktop `Player` favorite button (`Heart`) to `PlaylistContext` (`isFavorite`/`toggleFavorite`) so it toggles favorites, reflects the active/filled state, and disables when no track is loaded.
- **Frontend (`frontend/`):** Aligned desktop `Player` disabled states so the favorite button uses `activeTrackId` (working in controller mode too), the lyrics button disables when `!displayTrack && !isLyrics`, and the queue button disables when `!displayTrack && !queueOpen && playlist.length === 0`.
- **Frontend (`frontend/`):** Generated centered multi-resolution `resources/icon.ico` (16–256px) and `512x512` `resources/icon.png` from the official SVG logomark, configured `packagerConfig.icon`/`extraResource` and Squirrel `setupIcon` in `forge.config.js`, and passed the resolved icon path to `BrowserWindow` in `main.js`.

<details>
<summary>🇧🇷 Português</summary>

### Adicionado
- **Backend, Desktop e Mobile (`SPEC-49`):** Materialização imediata de `artist`, `album` (`origin='library'`, `external_id`) e tracklist completa (`file_path = NULL`) ao enfileirar download (`POST /api/downloads/album`, `POST /api/downloads`, `POST /api/albums/:id/download-missing`) via `albumMaterializationService.ts` (+ testes unitários), sem salvar automaticamente na biblioteca pessoal. Interação (`hasLocalAlbum`/`canInteractTrack`: salvar álbum, curtir, adicionar/remover de playlist) separada de reprodução/offline (`isPlayable`), cache assíncrono não-bloqueante de capa, fallback `COALESCE(cover_path, catalog_albums.image)`, reconciliação prioritária por `targetAlbumId`/`targetTrackId` no worker e `AlbumInteractionGuardsTest.kt` no Android.
- **Backend (`backend/`):** Headers `Cache-Control` em todas as respostas `/covers/*` (`max-age=604800` para capas de álbum/faixa e `max-age=86400` sem `immutable` para fotos de artista), evitando recarregamento progressivo das imagens.
- **Frontend (`frontend/`):** Arquitetura de tokens em duas camadas (`tokens.css`), `@keyframes spin` / `.nocturnus-spin` centralizados em `globals.css` e kit composto em `src/components/ui/` (`IconButton`, `ActionButton`, `CollectionHero`, `TrackList`/`TrackRow`, `Section`, `StateView`, `Modal`).
- **Frontend (`frontend/`):** Slots opcionais `Card.Badge` e `Card.PlayButton`, e hook `useScrollRestoration` no `MainContent` (scroll vertical e horizontal de carrosséis ao voltar/avançar).

### Alterado
- **Frontend (`frontend/`):** `theme.css` convertido em ponte retrocompatível, migração completa para tokens semânticos fora de `Retrospective/`, menu lateral responsivo (`268px` em `> 1440px`, `232px` em `<= 1440px`) sem o item `Músicas`, `Search` em `HorizontalCarousel` sem `.actions` legadas, remoção de botões "Voltar" redundantes e adoção do kit `components/ui/` em todas as telas de coleção (`DiscoverWeekly`, `Radio`, `Favorites`, `ArtistFavorites`, `Release`, `Playlist`, `Album` e botões do `Artist`).

### Corrigido
- **Backend (`backend/`):** Busca local tokenizada (`"o grilo trela"`), melhorias na verificação acústica (`audioVerificationService.ts`) e extração do artista principal (`extractPrimaryArtist()`).
- **Frontend (`frontend/`):** Botão de curtir no `Player` conectado ao `PlaylistContext`, estados `disabled` alinhados para Favorito (`activeTrackId`), Letra (`!displayTrack && !isLyrics`) e Fila (`!displayTrack && !queueOpen && playlist.length === 0`), e novo ícone centralizado para Windows/Linux (`icon.ico` + `icon.png`).

</details>

## [1.6.0] - 2026-12-17
### Added
- **Desktop (`frontend/`):** Added native Linux MPRIS2 integration (`org.mpris.MediaPlayer2.nocturnus` via `mpris-service` in `main.js`) and full `navigator.mediaSession` metadata, artwork, position state, and media key handlers (`play`, `pause`, `previoustrack`, `nexttrack`, `seekto`, `seekbackward`, `seekforward`) in `Player` for Windows SMTC and cross-platform media controls.
- **Desktop (`frontend/`):** Added reusable `HorizontalCarousel` component with hover-only left/right navigation arrows (`CaretLeft`/`CaretRight`) across `Home`, `Artist`, `Albums`, and `Artists` horizontal rows.

### Changed & Fixed
- **Backend (`backend/` — SPEC-43):** Removed the broken Last.fm discovery/similarity dependency (`403 Pro Required`) by deleting `lastfm.ts`, making `LASTFM_API_KEY` optional in `config/index.ts`, and migrating `searchArtist`, `getRelatedArtists`, `getTopTracks`, `getSimilarArtistsCached`, `generateArtistRadio`, and `weeklyDiscoveryService.ts` to **Deezer**. Added `018_artist_tags_and_similarity_index` (`artist_enrichment_state`, `idx_artist_similarities_target`), background similarity backfill (`scheduleArtistMetadataBackfill` / `enqueueArtistMetadataWarmup`), and evolved `getAutoplayTracks` (`async` with `2500ms` on-demand warmup, bidirectional 1st-degree + 2nd-degree similarity graph, same-artist fallback, and complete removal of the blind global fallback). By product alignment, external genre/tag scraping (MusicBrainz / Deezer album genres) was omitted to avoid `503` instability and broad album-genre false positives.
- **Backend (`backend/` — SPEC-42):** Upgraded search ranking (`searchRanking.ts`, `tidal.ts`, `deezer.ts`, `providers/index.ts`, `routes/search.ts`) to combine textual proximity with normalized provider popularity (`attributes.popularity` on TIDAL v2 `0..1`, `nb_fan`/`rank` on Deezer), `topHits` inclusion with HTTP 400 fallback, `providerRank` decay, edition suffix stripping (`stripEditionSuffixes`), combined `<artist> <title>` matching (`scoreCombinedMatch`), contextual anti-noise penalties (`computeNoisePenalty`), tail noise filtering (`filterBottomNoise`), fame-aware section ordering, and light local affinity (`play_count`, `is_followed`, `is_saved`). Added canonical album deduplication (`albumDedup.ts`) across `searchAlbum`, `deduplicateArtistAlbums`, and `mergeArtistDiscography` (`catalogIdentityService.ts`) to collapse Deluxe/Expanded/Remastered/Clean/Dolby Atmos clones while preserving earliest release years and distinct works (`Live`, `Acoustic`, `Remix`, `Vol. 1/2`, 1-track singles).
- **Backend & Desktop (`backend/`, `frontend/`):** Hardened Deezer artist image lookup (`isDeezerPlaceholderImage` filtering empty hashes and the default Deezer user silhouette hash `8d4a9c65a7893eee1f962491aa762324`, ranking matches by `nb_fan`), kept **Deezer > TIDAL** priority for artist photos with `artistImageUrl` TIDAL fallback in `jobQueueService.ts`, added Nocturnus empty state fallback on Desktop `Artist` header (`Artist/index.tsx`), and changed Desktop Menu `Configurações` button text/icon color to `#ffffff` (`Menu/styles.css`).
- **Backend & Desktop (`backend/`, `frontend/`):** Raised the `/api/albums` and `/api/artists` maximum `limit` from `100` to `1000` and passed `limit: 1000` in Desktop `getAlbums()`, preventing silent truncation of saved albums and followed artists.
- **Mobile (`mobile/`):** Preserved `AutoplayRequest` fields from R8/ProGuard obfuscation in release builds (`mobile/app/proguard-rules.pro`).
- **Desktop (`frontend/`):** Compacted `Header`, `Menu` (`232px` width, `overflow-y: auto`), and bottom `Player` (`92px` height), and updated `MainContent`, `QueuePanel`, `DeviceModal`, and `Playlists` modal bounds so footer buttons, queue close button (`X`), and context menus never overlap the Player or Header drag region.

### Removed
- **Desktop (`frontend/`):** Removed accidental `install` and `npm` runtime dependencies from `frontend/package.json` and regenerated `frontend/package-lock.json`.

<details>
<summary>🇧🇷 Português</summary>

### Adicionado
- **Desktop (`frontend/`):** Adicionada integração nativa MPRIS2 no Linux (`org.mpris.MediaPlayer2.nocturnus` via `mpris-service` no `main.js`) e suporte completo a `navigator.mediaSession` (metadados, capa, posição e atalhos `play`, `pause`, `previoustrack`, `nexttrack`, `seekto`, `seekbackward`, `seekforward`) no `Player` para Windows SMTC e controles de mídia do sistema.
- **Desktop (`frontend/`):** Adicionado componente reutilizável `HorizontalCarousel` com setas de navegação (`CaretLeft`/`CaretRight`) visíveis no hover nas fileiras horizontais de `Home`, `Artist`, `Albums` e `Artists`.

### Alterado e Corrigido
- **Backend (`backend/` — SPEC-43):** Removida a dependência quebrada do Last.fm para descoberta/similaridade (`403 Pro Required`) com a exclusão de `lastfm.ts`, `LASTFM_API_KEY` opcional em `config/index.ts` e migração de `searchArtist`, `getRelatedArtists`, `getTopTracks`, `getSimilarArtistsCached`, `generateArtistRadio` e `weeklyDiscoveryService.ts` para **Deezer**. Adicionada a migration `018_artist_tags_and_similarity_index` (`artist_enrichment_state`, `idx_artist_similarities_target`), backfill de similares em background (`scheduleArtistMetadataBackfill` / `enqueueArtistMetadataWarmup`) e novo `getAutoplayTracks` (`async` com warmup sob demanda de `2500ms`, grafo bidirecional de 1º grau + 2º grau, faixas do mesmo artista e fim do fallback cego global). Por alinhamento de produto, a coleta de tags por MusicBrainz/gêneros de álbum do Deezer foi omitida para evitar instabilidade `503` e falsos positivos de gêneros genéricos.
- **Backend (`backend/` — SPEC-42):** Evoluído o motor de ranqueamento da busca (`searchRanking.ts`, `tidal.ts`, `deezer.ts`, `providers/index.ts`, `routes/search.ts`) para combinar proximidade textual com popularidade normalizada dos provedores (`attributes.popularity` `0..1` na TIDAL API v2, `nb_fan`/`rank` no Deezer), suporte a `topHits` com fallback HTTP 400, decaimento por `providerRank`, limpeza de sufixos de edição (`stripEditionSuffixes`), match combinado `<artista> <título>` (`scoreCombinedMatch`), penalidade contextual anti-ruído (`computeNoisePenalty`), filtro de cauda (`filterBottomNoise`), ordenação de seções por fama e afinidade local leve (`play_count`, `is_followed`, `is_saved`). Adicionada deduplicação canônica de álbuns (`albumDedup.ts`) em `searchAlbum`, `deduplicateArtistAlbums` e `mergeArtistDiscography` (`catalogIdentityService.ts`) para colapsar variantes Deluxe/Expanded/Remastered/Clean/Dolby Atmos preservando o ano original mais antigo e obras distintas (`Live`, `Acoustic`, `Remix`, `Vol. 1/2`, singles de 1 faixa).
- **Backend & Desktop (`backend/`, `frontend/`):** Blindada a busca de foto de artista na Deezer (`isDeezerPlaceholderImage` filtrando URLs sem hash e o hash de silhueta padrão `8d4a9c65a7893eee1f962491aa762324`, com desempate por `nb_fan`), mantida a prioridade **Deezer > TIDAL** para fotos de artista com fallback para `artistImageUrl` do TIDAL no `jobQueueService.ts`, adicionado *empty state* oficial do Nocturnus no header da tela `Artist` no Desktop (`Artist/index.tsx`) e alterada a cor padrão do botão `Configurações` no Menu Desktop para `#ffffff` (`Menu/styles.css`).
- **Backend & Desktop (`backend/`, `frontend/`):** Elevado o teto de `limit` em `/api/albums` e `/api/artists` de `100` para `1000` e adicionado `limit: 1000` em `getAlbums()` no Desktop, evitando corte silencioso de álbuns salvos e artistas seguidos.
- **Mobile (`mobile/`):** Preservados os campos de `AutoplayRequest` contra ofuscação do R8/ProGuard em builds Release (`mobile/app/proguard-rules.pro`).
- **Desktop (`frontend/`):** Compactados `Header`, `Menu` (`232px` de largura e `overflow-y: auto`) e `Player` inferior (`92px` de altura), além de ajustados os limites de `MainContent`, `QueuePanel`, `DeviceModal` e modal de `Playlists` para evitar que botões de rodapé, o botão fechar (`X`) da fila e menus de contexto fiquem bloqueados pelo Player ou pela área de drag do Header.

### Removido
- **Desktop (`frontend/`):** Removidas as dependências acidentais `install` e `npm` de `frontend/package.json` com regeneração de `frontend/package-lock.json`.

</details>
## [1.5.0] - 2026-12-14
### Added
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/` — SPEC-41):** Unified internal and external catalogs across search, artist discography, and album screens, backed by persistent SQLite caching (`017_persistent_external_catalog`, `catalog_artists`, `catalog_albums`, `catalog_tracks`, `albums.external_id`, `CATALOG_ARTIST_TTL_DAYS=14`) with stale-while-revalidate artist refresh and explicit `?refresh=true` force refresh. Split search into fast parallel `GET /api/search/local` and `GET /api/search/external`, removed the "Conteúdo externo" toggle and legacy `ExternalArtist`/`ExternalAlbum` screens/routes on Desktop and Android, unified `GET /api/artists/:id`, `GET /api/artists/:id/albums`, `POST /api/artists/:id/follow`, `GET /api/albums/:id`, `GET /api/albums/:id/tracks`, and added `POST /api/albums/:id/download-missing` with clean album headers and per-track `CloudArrowDown` server download actions.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Migrated external catalog search/exploration and Releases Radar to **TIDAL API v2** (`tidal.ts`, `TidalReleaseProvider`, `td:<id>` prefix) with two-priority queue (`interactive > background`), `429`/`Retry-After` handling, automatic fallback to **Deezer**, and **complete removal of Spotify** (`spotify.ts`, `spotifyReleaseProvider.ts`, `SPOTIFY_CLIENT_ID`/`SPOTIFY_CLIENT_SECRET`, and `spotifyId`/`spotifyAlbumId` fields across backend, Desktop, and Android). Added cursor-based pagination (`nextCursor`, `hasMore`) on `GET /api/search/external/artists/:externalId` with infinite scroll in Desktop and Android `ExternalArtist`, daily Releases Radar scheduling at `06:30 BRT` (`America/Sao_Paulo`) with idempotent boot catch-up and incremental `last_checked_at` (`016_artist_external_ids_last_checked`), and manual single-artist release sync (`POST /api/releases/sync/:artistId`) in **Settings → Releases Radar** and the **Artist** screen.

### Changed
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Upgraded continuous Autoplay (`SPEC-40`) to anchor on the full original play context (`POST /api/radio/autoplay` with multi-seed weighted similarity aggregation and up to 5000 `excludeIds`, keeping `GET /api/radio/autoplay` backwards compatible), added cumulative session blacklisting across queue navigation/edits (`autoplaySession.ts` / `AutoplaySessionState.kt`), gapless background prefetching when 2 or fewer tracks remain (`remaining <= 2`), clean exhaustion handling, `playbackSource` cleanup on autoplay tracks, and strict offline termination.

<details>
<summary>🇧🇷 Português</summary>

### Adicionado
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/` — SPEC-41):** Unificados os catálogos interno e externo na busca, discografia do artista e tela de álbum, com cache persistente em SQLite (`017_persistent_external_catalog`, `catalog_artists`, `catalog_albums`, `catalog_tracks`, `albums.external_id`, `CATALOG_ARTIST_TTL_DAYS=14`), revalidação em background após TTL e force refresh explícito via `?refresh=true`. Busca dividida em `GET /api/search/local` e `GET /api/search/external` paralelos, remoção do switch "Conteúdo externo" e das telas/rotas legadas `ExternalArtist`/`ExternalAlbum` no Desktop e Android, unificação de `GET /api/artists/:id`, `GET /api/artists/:id/albums`, `POST /api/artists/:id/follow`, `GET /api/albums/:id`, `GET /api/albums/:id/tracks` e novo `POST /api/albums/:id/download-missing` com header de álbum limpo e botão individual `CloudArrowDown` por faixa faltante.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Migrada a busca/exploração de catálogo externo e o Radar de Lançamentos para a **TIDAL API v2** (`tidal.ts`, `TidalReleaseProvider`, prefixo `td:<id>`) com fila de duas prioridades (`interactive > background`), tratamento de `429`/`Retry-After`, fallback automático para **Deezer** e **remoção completa do Spotify** (`spotify.ts`, `spotifyReleaseProvider.ts`, `SPOTIFY_CLIENT_ID`/`SPOTIFY_CLIENT_SECRET` e campos `spotifyId`/`spotifyAlbumId` no backend, Desktop e Android). Adicionada paginação por cursor (`nextCursor`, `hasMore`) em `GET /api/search/external/artists/:externalId` com scroll infinito em `ExternalArtist` no Desktop e Android, agendamento diário do Radar às `06:30 BRT` (`America/Sao_Paulo`) com catch-up idempotente e varredura incremental por `last_checked_at` (`016_artist_external_ids_last_checked`), além de verificação manual por artista (`POST /api/releases/sync/:artistId`) em **Configurações → Radar de Lançamentos** e na tela do **Artista**.

### Alterado
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Evoluído o Autoplay contínuo (`SPEC-40`) para ancorar no contexto inteiro do play original (`POST /api/radio/autoplay` com agregação ponderada de múltiplas sementes e `excludeIds` até 5000, mantendo `GET /api/radio/autoplay` retrocompatível), adicionada blacklist cumulativa de sessão preservada em navegação/edições da fila (`autoplaySession.ts` / `AutoplaySessionState.kt`), pré-carregamento antecipado em background quando faltarem 2 ou menos faixas (`remaining <= 2`), exaustão limpa, limpeza de `playbackSource` ao entrar em faixas de autoplay e encerramento estrito no modo offline.

</details>

## [1.4.1] - 2026-12-10
### Changed
- **Desktop & Mobile (`frontend/`, `mobile/`):** Moved server URL configuration into the global **Settings → Server** section with a redesigned inline form (**Test connection** and **Save and connect** with equal-height buttons and plain inline feedback without pills), removed the server modal/sheet (`ServerConfigModal` / `ServerConfigSheet`) and the server shortcut from `DeviceModal` / `DeviceSheet`, and restricted `ProfileSelector` to redirecting to Settings → Server only when the server is unreachable.

<details>
<summary>🇧🇷 Português</summary>

### Alterado
- **Desktop & Mobile (`frontend/`, `mobile/`):** Movida a configuração de URL do servidor para a seção global **Configurações → Servidor** com formulário inline redesenhado (**Testar conexão** e **Salvar e conectar** com botões de mesma altura e feedback inline simples), removidos o modal/sheet dedicados (`ServerConfigModal` / `ServerConfigSheet`) e o atalho de servidor em `DeviceModal` / `DeviceSheet`, e restringido o `ProfileSelector` a redirecionar para Configurações → Servidor apenas quando o servidor estiver inacessível.

</details>

## [1.4.0] - 2026-12-10
### Added
- **Desktop & Mobile (`frontend/`, `mobile/`):** Added "Reproduzir a seguir" (Play Next) queue action above "Adicionar à fila" across track and collection context menus (`queuePlayback.ts`, `PlaylistContext.tsx`, `Album`, `Playlist`, `Favorites`, `ArtistFavorites`, `Radio`, `DiscoverWeekly`, `QueueWindowSync.kt`, `PlaybackManager.kt`, `ContextMenuSheet.kt`, `NocturnusMainScaffold.kt`), inserting tracks at `currentIndex + 1` without interrupting active playback, preserving order, supporting empty queue startup, deterministic Shuffle + snapshot consistency, SPEC-33/SPEC-12B playability/offline guards, WebSocket Jam sync (`player` and `controller`), and subtle toast/Snackbar feedback.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Added per-profile personal library (`015_personal_library`: `user_saved_albums` and `user_saved_artists`, zero backfill) decoupling the shared server catalog from each user's library, with explicit Save Album (`POST`/`DELETE /api/albums/:id/save`) and Follow Artist (`POST`/`DELETE /api/artists/:id/follow`) actions without cross-collection side effects, full-server local search with saved/followed badges, GC protection in `radioGcService`, Releases Radar scoped to followed artists, and Android offline cache (`OfflineDatabase` v4) + outbox coalescing (`PersonalLibraryOutboxCoalescer`).

### Fixed
- **Mobile (`mobile/`):** Disabled the default 700ms `NavHost` crossfade (`EnterTransition.None` / `ExitTransition.None`) and added `NavBackStackGuard` (`safePopBackStack` / `safeNavigate`) with unit tests (`NavBackStackGuardTest`) to eliminate ghost clicks on back navigation and prevent duplicate back pops or duplicate route pushes.
- **Backend (`backend/`):** Increased `MIN_SPOTIFY_INTERVAL_MS` to `800ms` in `providers/spotify.ts`, paced background `releaseSyncService.ts` checks (`2.5s` between artists, `1.2s` between sub-requests, early break on `429`), and raised `deezerReleaseProvider.ts` artist album fetch limit to `100`.
- **Desktop & Mobile (`frontend/`, `mobile/`):** Restored white (`#ffffff` / `TextPrimary`) contrast on action icons (`Shuffle`, `Repeat`, `CaretRight`, `MicrophoneStage`/`Lyrics`, `Queue`) and on the `DiscoverWeekly` Home card subtitle/caret over gradient backgrounds, and removed the non-standard circular background/border from the `AlbumDetailScreen` back button.
- **Backend (`backend/`):** Added cross-script + artist + duration verification in `audioVerificationService.ts` for high-confidence AcoustID matches when MusicBrainz lacks ISRC aliases (e.g. English vs. Korean titles), and added `artist + title` fallback deduplication in `downloads.ts` `findActiveTrackJob`.
- **Backend (`backend/`):** Added `deezerGetTrack` and `enrichDeezerTracksIsrc` in `providers/deezer.ts` and `providers/index.ts` so `getDeezerAlbumCatalog` populates track `isrc` (matching `spotifyGetAlbumTracks`), enabling MusicBrainz ISRC alias lookup (`mbLookupIsrcMetadata`) and ISRC deduplication on Deezer/fallback album downloads.
- **Backend (`backend/`):** Added migration `014_tracks_shared_file_path` removing the `UNIQUE` constraint from `tracks.file_path` so cross-album audio linking works cleanly without duplicating files.
- **Backend (`backend/`):** Added Deezer fallback for album year and cover lookup in `jobQueueService.ts`, populated missing `albums.year` during `hydrateAlbumTracklist` and `backfill_disc_number_v3`, matched external album tracks strictly by album title in `search.ts`, and reused existing audio `file_path` across albums with refcount-safe storage deletion in `libraryService.ts` and `radioGcService.ts`.

<details>
<summary>🇧🇷 Português</summary>

### Adicionado
- **Desktop & Mobile (`frontend/`, `mobile/`):** Adicionada a ação "Reproduzir a seguir" (Play Next) logo acima de "Adicionar à fila" nos menus de contexto de faixas e coleções (`queuePlayback.ts`, `PlaylistContext.tsx`, `Album`, `Playlist`, `Favorites`, `ArtistFavorites`, `Radio`, `DiscoverWeekly`, `QueueWindowSync.kt`, `PlaybackManager.kt`, `ContextMenuSheet.kt`, `NocturnusMainScaffold.kt`), inserindo faixas em `currentIndex + 1` sem interromper a reprodução atual, preservando ordem interna, iniciando fila quando vazia, mantendo compatibilidade com Shuffle determinístico e restauração de snapshot, travas SPEC-33/SPEC-12B (offline), sincronia WebSocket Jam (`player` e `controller`) e feedback discreto via toast/Snackbar.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Adicionada Biblioteca Pessoal por Perfil (`015_personal_library`: `user_saved_albums` e `user_saved_artists`), desacoplando o catálogo compartilhado do servidor da biblioteca individual de cada perfil, com ações explícitas de Salvar Álbum e Seguir Artista, busca local com badges, proteção no GC (`radioGcService`), Radar de Lançamentos por artistas seguidos e cache offline Android (`OfflineDatabase` v4 + `PersonalLibraryOutboxCoalescer`).

### Corrigido
- **Mobile (`mobile/`):** Desativado o crossfade padrão de 700ms do `NavHost` (`EnterTransition.None` / `ExitTransition.None`) e adicionado `NavBackStackGuard` (`safePopBackStack` / `safeNavigate`) com testes unitários (`NavBackStackGuardTest`) para eliminar ghost clicks ao voltar de tela e impedir pop duplo ou empilhamento duplicado de rotas.
- **Backend (`backend/`):** Aumentado `MIN_SPOTIFY_INTERVAL_MS` para `800ms` em `providers/spotify.ts`, espaçadas as verificações em background de `releaseSyncService.ts` (`2.5s` entre artistas, `1.2s` entre sub-requisições, parada imediata em `429`) e elevado o limite de álbuns em `deezerReleaseProvider.ts` para `100`.
- **Desktop & Mobile (`frontend/`, `mobile/`):** Restaurado o contraste branco (`#ffffff` / `TextPrimary`) em ícones de ação e subtítulos sobre gradientes, e removido o fundo circular não-padrão do botão voltar em `AlbumDetailScreen`.
- **Backend (`backend/`):** Adicionada verificação cross-script + artista + duração em `audioVerificationService.ts` para matches AcoustID de alta confiança sem aliases ISRC no MusicBrainz, deduplicação fallback `artist + title` em `findActiveTrackJob`, enriquecimento de `isrc` em `getDeezerAlbumCatalog`, migração `014_tracks_shared_file_path` e reutilização segura de áudio entre álbuns.

</details>

## [1.3.0] - 2026-12-09
### Added
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Added textual proximity ranking (`searchRanking.ts`, `SearchRanking.kt`) with dynamic `sectionOrder` (`artists` / `albums` / `tracks`) for both local and external search results, expanded external search limits and full artist discography pagination (`spotifyGetAllArtistAlbums`, `getExternalArtistCatalog`, `getExternalAlbumCatalog` with provider fallback, deduplication and 5-min memory cache), and isolated external catalog exploration screens on Desktop (`/external/artists/:externalId`, `/external/albums/:externalId`) and Android (`ExternalArtistScreen`, `ExternalAlbumScreen`) with real-time server download status and zero internal library crossover.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Added multi-disc track ordering (`013_tracks_disc_number`, `parseDiscNumber`, background two-layer `disc_number` backfill, `ORDER BY disc_number ASC, track_number ASC, title ASC`), full-album tracklist hydration (`file_path = NULL` for undownloaded tracks), gray non-playable track rendering with on-demand individual server download (`POST /api/tracks/:id/download`) and strict playback/queue guards across backend, Desktop (`Album/index.tsx`, `PlaylistContext.tsx`), and Android (`OfflineDatabase.kt` v3, `AlbumDetailScreen.kt`, `PlaybackManager.kt`).
- **Backend (`backend/`):** Unified `origin = 'radio'` artists and albums into library endpoints (`/api/artists`, `/api/albums`, `/api/artists/:id/albums`, `/api/search`) with deduplication and Radio GC preservation of tracklist metadata (`file_path = NULL` on expired unlinked radio audio).
- **Backend (`backend/`):** Added ingestion hardening pipeline (`audioVerificationService.ts`, `mbLookupIsrcMetadata` in `musicbrainz.ts`, `lookupAcoustIdCandidates` in `acoustid.ts`, `alternateTitles` and `sourceUrl` on `DownloadRequest`/`SearchQuery`, and `AUDIO_VERIFY_*` config flags) with non-blocking ISRC enrichment, Unicode-safe title compatibility checks, and `fpcalc` + AcoustID high-confidence contradiction veto.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Added continuous Autoplay at the end of the queue (`GET /api/radio/autoplay`, `getAutoplayTracks` in `radioService.ts`, Desktop `Player/index.tsx` and Android `PlaybackManager.kt`) using 3-tier local library selection (cached `artist_similarities` with async background warmup on miss → same artist different album → random library fallback), strictly respecting `origin = 'library'`, `user_blocked_artists`, `exclude` history, `repeatMode === "off"`, `player`-only WS session role, and offline silent fallback without any UI toggle or automatic downloads.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Added Artist Radio (`011_artist_radio_blacklist_and_gc`, `radioService`, `radioGcService`, `/api/radio/*`) with 30-day Last.fm/Deezer similarity caching, balanced ~50-track mix with anti-repetition penalty (`radio_history`), asynchronous `type = 'radio'` download prioritization behind manual downloads, strict `'library'` vs `'radio'` isolation with automatic promotion on like/playlist save, multi-user Garbage Collector via `StorageAdapter.deleteTrack`, per-user artist blacklist (`user_blocked_artists`), Artist Radio screens on Desktop (`/artists/:artistId/radio`) and Android (`ArtistRadioScreen` with `OfflineTargetType.RADIO`), and global Settings screen (`/settings`, `SettingsScreen`) for managing hidden artists.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Added automatic weekly "Discover Weekly" playlist (`012_weekly_discovery`, `weeklyDiscoveryService`, Monday 00:00 `America/Sao_Paulo` scheduler with idempotent boot catch-up, 30-track selection with 8-week anti-repetition via `radio_history`, hard cap of 20 new `type = 'radio'` downloads per user/week, GC integration, `GET /api/radio/discover-weekly`, `save-playlist` with library promotion, dev-only `debug-generate`, dedicated Home card, `/discover-weekly` Desktop screen, and Android `DiscoverWeeklyScreen` with offline device download via `OfflineTargetType.RADIO`).
- **Desktop & Mobile (`frontend/`, `mobile/`):** Added domain-based invalidation bus and silent Stale-While-Revalidate (SWR) auto-refetch (`queryCache.ts` + `useCachedQuery.ts` on Desktop; `DataInvalidationBus`, `RevalidationPolicy`, `RefreshTracker`, and `ObserveScreenRevalidation` on Android), centralizing automatic invalidations across `api/client.ts` and `NocturnusRepository.kt`, eliminating skeleton flashes on background revalidation, isolating profile/server epochs, and detecting completed downloads during polling.

### Changed
- **Mobile (`mobile/`):** Restricted `NocturnusBottomBar` visibility strictly to the 3 top-level tabs (`HOME`, `SEARCH`, `LIBRARY`) via `NocturnusRoutes.shouldShowBottomBar` allowlist, centralized `navigationBarsPadding()` in `NocturnusMainScaffold` `bottomBar` slot so `MiniPlayer` stays anchored above system insets in secondary screens, and added `BottomBarVisibilityTest`.
- **Desktop & Mobile (`frontend/`, `mobile/`):** Refined `Artist`, `Home`, `Settings`, `DiscoverWeekly`, and Artist Radio (`Radio/index.tsx`, `ArtistRadioScreen.kt`) layouts, restoring standard `TextPrimary` contrast on the Radio Shuffle button and moving secondary Radio actions (`Refresh` and `Save as playlist`) into an overflow menu.

### Fixed
- **Backend (`backend/`):** Fixed Artist Radio mix generation, discovery fallback, and organic ordering in `radioService.ts` (sending local similar artists with 0 tracks on disk to discovery, isolating Deezer → Last.fm fallback with `target_deezer_id` caching and burst delay, removing the `.slice(0, 14)` cutoff, expanding similar-artist compensation up to `6/artist` before capping seed tracks at `MAX_SEED_TRACKS = 16`, and replacing greedy interleaving with proportional spaced distribution in `interleaveByArtist`).
- **Backend (`backend/`):** Enforced `try ... finally` cleanup of temporary download staging directories and updated `file_path` on `existingTrack` re-downloads in `jobQueueService.ts`, while keeping manual `sourceUrl` downloads bypassed from automatic search and acoustic veto.
- **Mobile (`mobile/`):** Fixed `"Artista não encontrado"` when opening Liked Songs of an artist with no downloaded tracks offline or when `GET /api/artists/:id/favorites` fails (`ArtistFavoritesFallbackResolver`, in-memory `artistMap`/`artistCoverMap` population in `NocturnusRepository`, and fallback guard in `ArtistFavoritesViewModel`).
- **Desktop & Mobile (`frontend/`, `mobile/`):** Fixed missing cross-screen refreshes after saving Artist Radio/Discover Weekly as playlists, deleting albums, unliking tracks in Artist Detail, switching profiles or server URLs on Desktop `Albums`/`Artists`/`Artist`, and returning to Home/Favorites/Settings/Retrospectives.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Added serialized provider request throttling and full `Retry-After` cooldown coordination with automatic Deezer fallback (including artist/album hint lookup, artist detail fetch, and `POST /api/downloads/album` support), prevented false `downloaded` checkmarks on partially downloaded albums, animated the external downloading spinner, and aligned unselected external filter chip contrast.

<details>
<summary>🇧🇷 Português</summary>

### Adicionado
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Adicionado ranking por proximidade textual (`searchRanking.ts`, `SearchRanking.kt`) com ordenação dinâmica de seções (`sectionOrder`: `artists` / `albums` / `tracks`) na busca local e externa, ampliação dos limites externos e paginação completa da discografia (`spotifyGetAllArtistAlbums`, `getExternalArtistCatalog`, `getExternalAlbumCatalog` com fallback entre provedores, deduplicação e cache em memória de 5 min), além de telas isoladas de exploração do catálogo externo no Desktop (`/external/artists/:externalId`, `/external/albums/:externalId`) e Android (`ExternalArtistScreen`, `ExternalAlbumScreen`) com status de download no servidor em tempo real.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Adicionada ordenação multi-disco (`013_tracks_disc_number`, `parseDiscNumber`, backfill em duas camadas em segundo plano, `ORDER BY disc_number ASC, track_number ASC, title ASC`), hidratação completa de tracklist de álbuns (`file_path = NULL` para faixas não baixadas), exibição em cinza não reproduzível com download individual sob demanda no servidor (`POST /api/tracks/:id/download`) e guardas estritas de fila/reprodução no backend, Desktop (`Album/index.tsx`, `PlaylistContext.tsx`) e Android (`OfflineDatabase.kt` v3, `AlbumDetailScreen.kt`, `PlaybackManager.kt`).
- **Backend (`backend/`):** Unificada a exibição de artistas e álbuns da Rádio (`origin = 'radio'`) na biblioteca (`/api/artists`, `/api/albums`, `/api/artists/:id/albums`, `/api/search`) com deduplicação e preservação da tracklist no GC da Rádio (`file_path = NULL` em áudios órfãos expirados).
- **Backend (`backend/`):** Adicionada blindagem no pipeline de ingestão (`audioVerificationService.ts`, `mbLookupIsrcMetadata` em `musicbrainz.ts`, `lookupAcoustIdCandidates` em `acoustid.ts`, `alternateTitles` e `sourceUrl` em `DownloadRequest`/`SearchQuery`, e variáveis `AUDIO_VERIFY_*` na configuração) com enriquecimento não-bloqueante por ISRC, comparação de títulos preservando alfabetos não-latinos e veto por contradição de alta confiança via `fpcalc` + AcoustID.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Adicionado Autoplay contínuo ao fim da fila (`GET /api/radio/autoplay`, `getAutoplayTracks` em `radioService.ts`, Desktop `Player/index.tsx` e Android `PlaybackManager.kt`) com seleção local em 3 níveis (cache `artist_similarities` com aquecimento assíncrono em miss → mesmo artista de outro álbum → fallback aleatório da biblioteca), respeitando estritamente `origin = 'library'`, `user_blocked_artists`, histórico `exclude`, `repeatMode === "off"`, papel `player` em sessão WS e fallback silencioso offline, sem toggle na UI nem downloads automáticos.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Adicionada a Rádio do Artista (`011_artist_radio_blacklist_and_gc`, `radioService`, `radioGcService`, `/api/radio/*`) com cache de similaridade de 30 dias (Last.fm/Deezer), seleção balanceada de ~50 faixas com penalidade anti-repetição (`radio_history`), priorização de downloads manuais sobre jobs `type = 'radio'`, isolamento estrito `'library'` vs `'radio'` com promoção automática ao curtir/salvar em playlist, Lixeiro automático (GC) multiusuário via `StorageAdapter.deleteTrack`, blacklist de artistas por usuário (`user_blocked_artists`), telas da Rádio no Desktop (`/artists/:artistId/radio`) e Android (`ArtistRadioScreen` com `OfflineTargetType.RADIO`), e tela global de Configurações (`/settings`, `SettingsScreen`) para gerenciar artistas ocultos.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Adicionada playlist automática semanal "Descobertas da Semana" (`012_weekly_discovery`, `weeklyDiscoveryService`, scheduler segunda 00:00 `America/Sao_Paulo` com catch-up idempotente no boot, seleção de ~30 faixas com anti-repetição de 8 semanas via `radio_history`, teto rígido de 20 novos downloads `type = 'radio'` por usuário/semana, proteção no GC, `GET /api/radio/discover-weekly`, `save-playlist` com promoção para biblioteca, `debug-generate` bloqueado em produção, card dedicado na Home, tela Desktop `/discover-weekly` e tela Android `DiscoverWeeklyScreen` com download offline via `OfflineTargetType.RADIO`).
- **Desktop & Mobile (`frontend/`, `mobile/`):** Adicionado barramento de invalidação por domínio e auto-refetch silencioso em padrão Stale-While-Revalidate (`queryCache.ts` + `useCachedQuery.ts` no Desktop; `DataInvalidationBus`, `RevalidationPolicy`, `RefreshTracker` e `ObserveScreenRevalidation` no Android), centralizando invalidações automáticas em `api/client.ts` e `NocturnusRepository.kt`, eliminando piscadas de skeleton, isolando épocas por perfil/servidor e detectando downloads concluídos no polling.

### Alterado
- **Mobile (`mobile/`):** Restrita a visibilidade da `NocturnusBottomBar` exclusivamente às 3 abas raiz (`HOME`, `SEARCH`, `LIBRARY`) via allowlist `NocturnusRoutes.shouldShowBottomBar`, centralizado `navigationBarsPadding()` no slot `bottomBar` de `NocturnusMainScaffold` para manter o `MiniPlayer` acima dos insets do sistema em telas secundárias, e adicionada a suíte `BottomBarVisibilityTest`.
- **Desktop & Mobile (`frontend/`, `mobile/`):** Refinado o layout das telas `Artist`, `Home`, `Settings`, `DiscoverWeekly` e Rádio do Artista (`Radio/index.tsx`, `ArtistRadioScreen.kt`), restaurando o contraste padrão (`TextPrimary`) no botão Shuffle da Rádio e movendo ações secundárias (`Atualizar rádio` e `Salvar como playlist`) para o menu `...`.

### Corrigido
- **Backend (`backend/`):** Corrigida a geração do mix, fallback de descoberta e ordenação orgânica da Rádio do Artista em `radioService.ts` (enviando artistas similares locais sem faixas em disco para descoberta, isolando fallback Deezer → Last.fm com cache de `target_deezer_id` e espaçamento entre chamadas, removendo o corte `.slice(0, 14)`, ampliando a compensação de similares até `6/artista` antes de limitar a semente em `MAX_SEED_TRACKS = 16`, e substituindo a intercalação gulosa por distribuição espaçada proporcional em `interleaveByArtist`).
- **Backend (`backend/`):** Garantida a limpeza de diretórios temporários de download em `try ... finally` e atualização de `file_path` em re-downloads de `existingTrack` no `jobQueueService.ts`, preservando bypass completo para links manuais via `sourceUrl`.
- **Mobile (`mobile/`):** Corrigido o erro `"Artista não encontrado"` ao abrir Músicas Curtidas de um artista sem faixas baixadas offline ou quando `GET /api/artists/:id/favorites` falha (`ArtistFavoritesFallbackResolver`, preenchimento de `artistMap`/`artistCoverMap` em `NocturnusRepository` e guarda de fallback em `ArtistFavoritesViewModel`).
- **Desktop & Mobile (`frontend/`, `mobile/`):** Corrigidas lacunas de atualização entre telas ao salvar Rádio/Descobertas como playlist, excluir álbuns, descurtir músicas no Detalhe do Artista, trocar perfil/servidor em `Albums`/`Artists`/`Artist` no Desktop e retornar para Início/Favoritas/Configurações/Retrospectivas.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Adicionada fila serializada com respeito integral ao `Retry-After` e fallback automático para catálogo alternativo (com busca por hint, detalhe completo de artista e suporte em `POST /api/downloads/album`), corrigido o check falso em álbuns parcialmente baixados, restaurada a animação de download e ajustado o contraste dos filtros externos.

</details>

## [1.2.0] - 2026-12-07
### Added
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Added functional Shuffle and Repeat (`off` / `all` / `one`) player controls on Desktop (`utils/queuePlayback.ts`, `PlaylistContext.tsx`, `Player/index.tsx`) and backward-compatible `repeatMode` / `shuffleEnabled` synchronization (`SET_REPEAT`, `SET_SHUFFLE`, `STATE_SYNC`, `STATE_UPDATE`) across WebSocket sessions.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Added passive Releases Radar (`010_releases`, agnostic `ReleaseProvider` with public Deezer default and optional Spotify provider, periodic sync scheduler with 30-day discovery window and 60-day automatic cleanup, per-profile `seen`/`dismissed` state, Home & Artist release feeds, and Release Detail screen with disabled tracks and on-demand server download per album or track).
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Added dynamic per-artist Liked Songs view ordered by album (`GET /api/artists/:id/favorites`, `album_year` on `GET /api/favorites`, conditional Artist screen banner, dedicated `/artists/:artistId/favorites` screen with album grouping, Play/Shuffle/queue/filter, and Android offline device download via `OfflineTargetType.ARTIST_FAVORITES` with partial parent-album metadata hydration and refcount GC).

### Changed
- **Mobile (`mobile/`):** Restricted `NocturnusBottomBar` visibility strictly to the 3 top-level tabs (`HOME`, `SEARCH`, `LIBRARY`) via `NocturnusRoutes.shouldShowBottomBar` allowlist, centralized `navigationBarsPadding()` in `NocturnusMainScaffold` `bottomBar` slot so `MiniPlayer` stays anchored above system insets in secondary screens, and added `BottomBarVisibilityTest`.

### Fixed
- **Desktop & Mobile (`frontend/`, `mobile/`):** Prevented unintended circular wrap in Android `next()`/`previous()` when Repeat is disabled, aligned `canPrev` across `player` and `controller` modes, preserved single-track shuffle snapshot on Android, and fixed stale closure when removing the active track in Desktop `PlaylistContext.tsx`.
- **Mobile (`mobile/`):** Synchronized ExoPlayer's internal playlist window with `PlaybackManager._queue` as the single source of truth across all queue mutations (`removeFromQueue`, `moveQueueItem`, `addToQueue`, `addAllToQueue`, `reorderQueueByIds`, `hydrateQueueBatch`, `toggleShuffle`, `toggleRepeat`) without interrupting active playback, hardened `onMediaItemTransition` against phantom tracks and duplicate IDs, restored full queue window when leaving WS controller mode, and aligned `PlaybackService` notification `ACTION_NEXT`/`ACTION_PREV` controls.
- **Backend (`backend/`):** Capped `spotifyGetArtistAlbums` limit to `10` in `SpotifyReleaseProvider` to comply with Spotify Web API `limit` constraints, and added `env_file: .env` to local `backend/docker-compose.yml`.

<details>
<summary>🇧🇷 Português</summary>

### Adicionado
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Controles funcionais de Shuffle determinístico e Repetir (`off` / `all` / `one`) no player Desktop (`utils/queuePlayback.ts`, `PlaylistContext.tsx`, `Player/index.tsx`) e sincronização retrocompatível de `repeatMode` e `shuffleEnabled` (`SET_REPEAT`, `SET_SHUFFLE`, `STATE_SYNC`, `STATE_UPDATE`) nas sessões WebSocket.
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Radar de Lançamentos passivo (`010_releases`, `ReleaseProvider` agnóstico com Deezer público padrão e provedor Spotify opcional, agendador periódico com janela de 30 dias e limpeza automática em 60 dias, estado `seen`/`dismissed` por perfil, feeds na Home e Artista e tela de Detalhe do Lançamento com faixas indisponíveis e download sob demanda no servidor por álbum ou faixa).
- **Backend, Desktop & Mobile (`backend/`, `frontend/`, `mobile/`):** Visão dinâmica de Músicas Curtidas por artista ordenadas por álbum (`GET /api/artists/:id/favorites`, `album_year` em `GET /api/favorites`, banner condicional na tela de Artista, tela dedicada `/artists/:artistId/favorites` agrupada por álbum com Play/Shuffle/fila/filtro, e download offline no Android via `OfflineTargetType.ARTIST_FAVORITES` com hidratação parcial de álbuns-pai e GC por refcount).

### Alterado
- **Mobile (`mobile/`):** Restrita a visibilidade da `NocturnusBottomBar` exclusivamente às 3 abas raiz (`HOME`, `SEARCH`, `LIBRARY`) via allowlist `NocturnusRoutes.shouldShowBottomBar`, centralizado `navigationBarsPadding()` no slot `bottomBar` de `NocturnusMainScaffold` para manter o `MiniPlayer` acima dos insets do sistema em telas secundárias, e adicionada a suíte `BottomBarVisibilityTest`.

### Corrigido
- **Desktop & Mobile (`frontend/`, `mobile/`):** Impedido o wrap circular indevido em `next()`/`previous()` no Android quando o Repetir está desligado, alinhado `canPrev` entre modos `player` e `controller`, preservado snapshot de shuffle com 1 faixa no Android e corrigido fechamento obsoleto ao remover a faixa ativa no `PlaylistContext.tsx` do Desktop.
- **Mobile (`mobile/`):** Sincronizada a janela interna de playlist do ExoPlayer com `PlaybackManager._queue` como fonte única da verdade em todas as mutações da fila sem interromper a reprodução ativa, blindado `onMediaItemTransition` contra faixas fantasmas e IDs duplicados, restaurada a fila completa ao sair do modo `controller` WS e alinhados os controles `ACTION_NEXT`/`ACTION_PREV` da notificação do `PlaybackService`.
- **Backend (`backend/`):** Limitado `spotifyGetArtistAlbums` a `10` itens em `SpotifyReleaseProvider` para respeitar as restrições da API Web do Spotify e adicionado `env_file: .env` no `backend/docker-compose.yml` local.

</details>

## [1.1.0] - 2026-12-03
### Added
- **Backend & Mobile (`backend/`, `mobile/`):** Added full offline mode (`OfflineDatabase`, `OfflineDownloadManager`, `OfflineOutboxManager`, `ServerReachabilityMonitor`, `Baixado` tab, offline playback/queue/search) with batch play & home history sync endpoints (`POST /api/plays/batch`, `POST /api/home/record/batch`).

### Changed
- **Mobile (`mobile/`):** Restricted `NocturnusBottomBar` visibility strictly to the 3 top-level tabs (`HOME`, `SEARCH`, `LIBRARY`) via `NocturnusRoutes.shouldShowBottomBar` allowlist, centralized `navigationBarsPadding()` in `NocturnusMainScaffold` `bottomBar` slot so `MiniPlayer` stays anchored above system insets in secondary screens, and added `BottomBarVisibilityTest`.

### Fixed
- **Backend (`backend/`):** Added `artist_id` to `GET /api/albums/:id/tracks`, fixed `GET /covers/artist/:id` to support external URLs (with local cache), `coversCacheDir`, and `musicLibraryPath` fallback, and made `GET /api/search` local results relational (artists, albums, tracks).
- **Mobile (`mobile/`):** Fixed offline artists filtering, artist cover download/backfill/GC protection (`offline_artists` v2 schema), orphan album cleanup on single-track removal, online/offline reload in `LibraryViewModel`/`ArtistDetailViewModel`, favorites visibility/metadata retention in `Baixado`/offline mode, and relational offline search in `searchOffline`.

<details>
<summary>🇧🇷 Português</summary>

### Adicionado
- **Backend & Mobile (`backend/`, `mobile/`):** Modo offline completo no Android (`OfflineDatabase`, `OfflineDownloadManager`, `OfflineOutboxManager`, `ServerReachabilityMonitor`, aba `Baixado`, reprodução/fila/busca offline) com endpoints de sincronização em lote no backend (`POST /api/plays/batch`, `POST /api/home/record/batch`).

### Alterado
- **Mobile (`mobile/`):** Restrita a visibilidade da `NocturnusBottomBar` exclusivamente às 3 abas raiz (`HOME`, `SEARCH`, `LIBRARY`) via allowlist `NocturnusRoutes.shouldShowBottomBar`, centralizado `navigationBarsPadding()` no slot `bottomBar` de `NocturnusMainScaffold` para manter o `MiniPlayer` acima dos insets do sistema em telas secundárias, e adicionada a suíte `BottomBarVisibilityTest`.

### Corrigido
- **Backend (`backend/`):** Adicionado `artist_id` em `GET /api/albums/:id/tracks`, corrigido `GET /covers/artist/:id` com suporte a URL externa (com cache local), `coversCacheDir` e fallback de `musicLibraryPath`, e resultados locais relacionais em `GET /api/search`.
- **Mobile (`mobile/`):** Corrigidos filtro de artistas offline, download/backfill/proteção de GC para capas de artistas (`offline_artists` schema v2), remoção de álbuns órfãos ao excluir faixa única, recarga online/offline em `LibraryViewModel`/`ArtistDetailViewModel`, visibilidade/metadados de favoritos no modo offline/`Baixado` e busca relacional offline em `searchOffline`.

</details>

## [1.0.2] - 2026-12-03
### Changed
- **Mobile (`mobile/`):** Restricted `NocturnusBottomBar` visibility strictly to the 3 top-level tabs (`HOME`, `SEARCH`, `LIBRARY`) via `NocturnusRoutes.shouldShowBottomBar` allowlist, centralized `navigationBarsPadding()` in `NocturnusMainScaffold` `bottomBar` slot so `MiniPlayer` stays anchored above system insets in secondary screens, and added `BottomBarVisibilityTest`.

### Fixed
- **CI/CD (`.github/workflows/release.yml`):** Disabled Docker provenance/SBOM attestations on `build-push-action` so GHCR package pruning does not remove child ARM64 image manifests.

<details>
<summary>🇧🇷 Português</summary>

### Alterado
- **Mobile (`mobile/`):** Restrita a visibilidade da `NocturnusBottomBar` exclusivamente às 3 abas raiz (`HOME`, `SEARCH`, `LIBRARY`) via allowlist `NocturnusRoutes.shouldShowBottomBar`, centralizado `navigationBarsPadding()` no slot `bottomBar` de `NocturnusMainScaffold` para manter o `MiniPlayer` acima dos insets do sistema em telas secundárias, e adicionada a suíte `BottomBarVisibilityTest`.

### Corrigido
- **CI/CD (`.github/workflows/release.yml`):** Desabilitadas as attestations de provenance/SBOM no `build-push-action` para evitar que a limpeza automática no GHCR remova manifestos filhos da imagem ARM64.

</details>

## [1.0.1] - 2026-12-03
### Added
- **Desktop & Mobile (`frontend/`, `mobile/`):** Added runtime server URL configuration (`localStorage` / `SharedPreferences`) with `/health` connectivity test, accessible from the Profile Selector (including connection error state) and Devices panel/sheet, replacing static/hardcoded server addresses with `http://localhost:3000` default.
- **Backend & CI/CD (`backend/`, `.github/workflows/release.yml`):** Refactored `backend/Dockerfile` to multi-stage build with `HEALTHCHECK`, added `backend/docker-compose.prod.yml` for GHCR production deploys on Raspberry Pi (with log rotation, tag rollback, and opt-in Watchtower profile), added native `ubuntu-24.04-arm` GHCR build/prune job to `release.yml`, added SQLite SD card tuning (`synchronous = NORMAL`, `busy_timeout = 5000`) and performance indexes (`009_pi_performance_indexes`), and enabled selective HTTP gzip/deflate compression via `@fastify/compress` (JSON/text only, excluding audio streams and covers).

<details>
<summary>🇧🇷 Português</summary>

### Adicionado
- **Desktop & Mobile (`frontend/`, `mobile/`):** Configuração em runtime da URL do servidor (`localStorage` / `SharedPreferences`) com teste de conectividade em `/health`, acessível pelo Seletor de Perfis (incluindo estado de erro de conexão) e pelo painel/sheet de Dispositivos, substituindo endereços estáticos/hardcoded pelo padrão `http://localhost:3000`.
- **Backend & CI/CD (`backend/`, `.github/workflows/release.yml`):** Refatoração do `backend/Dockerfile` para build multi-stage com `HEALTHCHECK`, criação do `backend/docker-compose.prod.yml` para deploy em produção no Raspberry Pi via GHCR (com rotação de logs, rollback por tag e perfil opcional do Watchtower), adição do job nativo `ubuntu-24.04-arm` no `release.yml` com limpeza automática no GHCR, tuning SQLite para cartão SD (`synchronous = NORMAL`, `busy_timeout = 5000`), índices de performance (`009_pi_performance_indexes`) e compressão HTTP seletiva gzip/deflate via `@fastify/compress` (apenas JSON/texto, preservando streams de áudio e capas).

</details>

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
