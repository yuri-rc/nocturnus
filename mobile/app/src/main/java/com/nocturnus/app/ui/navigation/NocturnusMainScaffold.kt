package com.nocturnus.app.ui.navigation

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.nocturnus.app.data.api.ApiClient
import com.nocturnus.app.data.model.Album
import com.nocturnus.app.data.model.Playlist
import com.nocturnus.app.data.model.RetrospectivePayload
import com.nocturnus.app.data.model.Track
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.AddToPlaylistSheet
import com.nocturnus.app.ui.components.ConfirmDeleteDialog
import com.nocturnus.app.ui.components.ContextMenuSheet
import com.nocturnus.app.ui.components.ContextMenuTarget
import com.nocturnus.app.ui.components.CreatePlaylistSheet
import com.nocturnus.app.ui.devices.DeviceSheet
import com.nocturnus.app.ui.player.FullPlayerOverlay
import com.nocturnus.app.ui.player.LyricsOverlay
import com.nocturnus.app.ui.player.MiniPlayer
import com.nocturnus.app.ui.player.QueueSheet
import com.nocturnus.app.ui.retrospective.RetrospectiveHistoryScreen
import com.nocturnus.app.ui.retrospective.RetrospectiveStoriesOverlay
import com.nocturnus.app.ui.screens.album.AlbumDetailScreen
import com.nocturnus.app.ui.screens.artists.ArtistDetailScreen
import com.nocturnus.app.ui.screens.downloads.DownloadSessionDetailScreen
import com.nocturnus.app.ui.screens.downloads.DownloadsScreen
import com.nocturnus.app.ui.screens.downloads.DownloadsViewModel
import com.nocturnus.app.ui.screens.favorites.FavoritesScreen
import com.nocturnus.app.ui.screens.home.HomeScreen
import com.nocturnus.app.ui.screens.library.LibraryScreen
import com.nocturnus.app.ui.screens.playlists.PlaylistDetailScreen
import com.nocturnus.app.ui.screens.profiles.ProfileSelectorScreen
import com.nocturnus.app.ui.screens.search.SearchScreen
import com.nocturnus.app.ui.theme.BackgroundBase
import com.nocturnus.app.ui.theme.SurfaceElevated
import com.nocturnus.app.ui.theme.TextPrimary
import kotlinx.coroutines.launch

@Composable
fun NocturnusMainScaffold(
    playbackManager: PlaybackManager,
    modifier: Modifier = Modifier,
) {
    val navController = rememberNavController()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route
    val repository = AppDependencies.repository
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val downloadsViewModel: DownloadsViewModel = viewModel()

    val currentTrack by playbackManager.currentTrack.collectAsStateWithLifecycle()
    val isPlaying by playbackManager.isPlaying.collectAsStateWithLifecycle()
    val playbackPositionMs by playbackManager.playbackPosition.collectAsStateWithLifecycle()
    val durationMs by playbackManager.duration.collectAsStateWithLifecycle()
    val likedTrackIds by playbackManager.likedTrackIds.collectAsStateWithLifecycle()

    var isFullPlayerOpen by remember { mutableStateOf(false) }
    var isDeviceSheetOpen by remember { mutableStateOf(false) }
    var isLyricsOpen by remember { mutableStateOf(false) }
    var isQueueSheetOpen by remember { mutableStateOf(false) }

    var contextMenuTarget by remember { mutableStateOf<ContextMenuTarget?>(null) }
    var addToPlaylistTracks by remember { mutableStateOf<List<Track>?>(null) }
    var playlistsForSheet by remember { mutableStateOf<List<Playlist>>(emptyList()) }
    var isLoadingPlaylists by remember { mutableStateOf(false) }

    var isCreatePlaylistOpen by remember { mutableStateOf(false) }
    var pendingTracksForNewPlaylist by remember { mutableStateOf<List<Track>?>(null) }
    var isCreatingPlaylist by remember { mutableStateOf(false) }

    var pendingDeleteAlbum by remember { mutableStateOf<Album?>(null) }
    var pendingDeletePlaylist by remember { mutableStateOf<Playlist?>(null) }
    var libraryRefreshSignal by remember { mutableIntStateOf(0) }
    var homeRefreshSignal by remember { mutableIntStateOf(0) }

    val activeProfile by ApiClient.activeProfile.collectAsStateWithLifecycle()
    var isProfileSelectorOpen by remember { mutableStateOf(false) }
    var activeRetrospectivePayload by remember { mutableStateOf<RetrospectivePayload?>(null) }

    fun showFeedback(message: String) {
        scope.launch {
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(message)
        }
    }

    fun applyServerUrlChange() {
        repository.clearInMemoryCaches()
        playbackManager.wsClient.disconnect()
        playbackManager.wsClient.connect()
        homeRefreshSignal++
        libraryRefreshSignal++
        playbackManager.refreshLikedTracks()
        showFeedback("Servidor atualizado")
    }

    fun openAddToPlaylist(tracks: List<Track>) {
        if (tracks.isEmpty()) return
        addToPlaylistTracks = tracks
        isLoadingPlaylists = true
        scope.launch {
            playlistsForSheet = repository.getPlaylists()
            isLoadingPlaylists = false
        }
    }

    LaunchedEffect(currentTrack) {
        if (currentTrack == null) {
            isFullPlayerOpen = false
            isLyricsOpen = false
            isQueueSheetOpen = false
        }
    }

    if (activeProfile == null) {
        ProfileSelectorScreen(
            activeProfileId = null,
            onSelectProfile = { profile ->
                ApiClient.setActiveProfile(profile)
                isProfileSelectorOpen = false
                homeRefreshSignal++
                libraryRefreshSignal++
                playbackManager.refreshLikedTracks()
            },
            onDismiss = null,
            onServerUrlChanged = { applyServerUrlChange() },
            modifier = modifier,
        )
        return
    }

    Box(modifier = modifier.fillMaxSize()) {
        Scaffold(
            containerColor = BackgroundBase,
            snackbarHost = {
                SnackbarHost(hostState = snackbarHostState) { data ->
                    Snackbar(
                        snackbarData = data,
                        containerColor = SurfaceElevated,
                        contentColor = TextPrimary,
                    )
                }
            },
            bottomBar = {
                Column {
                    val activeTrack = currentTrack
                    if (activeTrack != null) {
                        val effectiveDurMs = if (durationMs > 0L) {
                            durationMs
                        } else {
                            ((activeTrack.duration ?: 0.0) * 1000.0).toLong()
                        }
                        val progress = if (effectiveDurMs > 0L) {
                            (playbackPositionMs.toFloat() / effectiveDurMs.toFloat()).coerceIn(0f, 1f)
                        } else {
                            0f
                        }
                        MiniPlayer(
                            track = activeTrack,
                            isPlaying = isPlaying,
                            progress = progress,
                            isDeviceModalOpen = isDeviceSheetOpen,
                            onTogglePlayPause = { playbackManager.togglePlayPause() },
                            onOpenDevices = { isDeviceSheetOpen = true },
                            onExpand = { isFullPlayerOpen = true },
                        )
                    }
                    NocturnusBottomBar(
                        navController = navController,
                        currentRoute = currentRoute,
                    )
                }
            },
        ) { innerPadding ->
            NavHost(
                navController = navController,
                startDestination = NocturnusRoutes.HOME,
                modifier = Modifier.padding(innerPadding),
            ) {
                composable(NocturnusRoutes.HOME) {
                    HomeScreen(
                        onItemClick = { item ->
                            when (item.type) {
                                "album" -> navController.navigate(NocturnusRoutes.albumDetail(item.id))
                                "playlist" -> navController.navigate(NocturnusRoutes.playlistDetail(item.id))
                                "artist" -> navController.navigate(NocturnusRoutes.artistDetail(item.id))
                                "track" -> {
                                    if (!item.albumId.isNullOrBlank()) {
                                        navController.navigate(NocturnusRoutes.albumDetail(item.albumId))
                                    }
                                }
                            }
                        },
                        onOpenRetrospective = { highlight ->
                            scope.launch {
                                val payload = repository.getRetrospective(
                                    highlight.periodType,
                                    highlight.periodKey,
                                )
                                if (payload != null) {
                                    activeRetrospectivePayload = payload
                                    repository.markRetrospectiveSeen(
                                        highlight.periodType,
                                        highlight.periodKey,
                                    )
                                }
                            }
                        },
                        isDeviceModalOpen = isDeviceSheetOpen,
                        onOpenDevices = { isDeviceSheetOpen = true },
                        activeProfile = activeProfile,
                        onOpenProfileSelector = { isProfileSelectorOpen = true },
                        refreshSignal = homeRefreshSignal,
                    )
                }

                composable(NocturnusRoutes.SEARCH) {
                    SearchScreen(
                        playbackManager = playbackManager,
                        onAlbumClick = { albumId ->
                            navController.navigate(NocturnusRoutes.albumDetail(albumId))
                        },
                        onArtistClick = { artistId ->
                            navController.navigate(NocturnusRoutes.artistDetail(artistId))
                        },
                        onTrackMoreClick = { track ->
                            contextMenuTarget = ContextMenuTarget.TrackTarget(track = track)
                        },
                        onOpenDownloads = { navController.navigate(NocturnusRoutes.DOWNLOADS) },
                    )
                }

                composable(NocturnusRoutes.LIBRARY) {
                    LibraryScreen(
                        refreshSignal = libraryRefreshSignal,
                        onCreatePlaylistClick = {
                            pendingTracksForNewPlaylist = null
                            isCreatePlaylistOpen = true
                        },
                        onRetrospectivesClick = { navController.navigate(NocturnusRoutes.RETROSPECTIVES) },
                        onFavoritesClick = { navController.navigate(NocturnusRoutes.FAVORITES) },
                        onPlaylistClick = { playlistId ->
                            navController.navigate(NocturnusRoutes.playlistDetail(playlistId))
                        },
                        onPlaylistMoreClick = { playlist ->
                            contextMenuTarget = ContextMenuTarget.PlaylistTarget(playlist = playlist)
                        },
                        onAlbumClick = { albumId ->
                            navController.navigate(NocturnusRoutes.albumDetail(albumId))
                        },
                        onArtistClick = { artistId ->
                            navController.navigate(NocturnusRoutes.artistDetail(artistId))
                        },
                    )
                }

                composable(NocturnusRoutes.FAVORITES) {
                    FavoritesScreen(
                        playbackManager = playbackManager,
                        onBack = { navController.popBackStack() },
                        onOpenHeaderMenu = { tracks ->
                            contextMenuTarget = ContextMenuTarget.FavoritesTarget(tracks = tracks)
                        },
                        onOpenTrackMenu = { track ->
                            contextMenuTarget = ContextMenuTarget.TrackTarget(track = track)
                        },
                    )
                }

                composable(
                    route = NocturnusRoutes.ALBUM_DETAIL,
                    arguments = listOf(navArgument("albumId") { type = NavType.StringType }),
                ) { entry ->
                    val albumId = entry.arguments?.getString("albumId").orEmpty()
                    AlbumDetailScreen(
                        albumId = albumId,
                        playbackManager = playbackManager,
                        onBack = { navController.popBackStack() },
                        onArtistClick = { artistId ->
                            navController.navigate(NocturnusRoutes.artistDetail(artistId))
                        },
                        onOpenAlbumMenu = { album, tracks ->
                            contextMenuTarget = ContextMenuTarget.AlbumTarget(album = album, tracks = tracks)
                        },
                        onOpenTrackMenu = { track ->
                            contextMenuTarget = ContextMenuTarget.TrackTarget(track = track)
                        },
                    )
                }

                composable(
                    route = NocturnusRoutes.PLAYLIST_DETAIL,
                    arguments = listOf(navArgument("playlistId") { type = NavType.StringType }),
                ) { entry ->
                    val playlistId = entry.arguments?.getString("playlistId").orEmpty()
                    PlaylistDetailScreen(
                        playlistId = playlistId,
                        refreshSignal = libraryRefreshSignal,
                        playbackManager = playbackManager,
                        onBack = { navController.popBackStack() },
                        onOpenHeaderMenu = { playlist, tracks ->
                            contextMenuTarget = ContextMenuTarget.PlaylistTarget(
                                playlist = playlist,
                                tracks = tracks,
                            )
                        },
                        onOpenTrackMenu = { track, pId ->
                            contextMenuTarget = ContextMenuTarget.TrackTarget(
                                track = track,
                                playlistId = pId,
                            )
                        },
                    )
                }

                composable(
                    route = NocturnusRoutes.ARTIST_DETAIL,
                    arguments = listOf(navArgument("artistId") { type = NavType.StringType }),
                ) { entry ->
                    val artistId = entry.arguments?.getString("artistId").orEmpty()
                    ArtistDetailScreen(
                        artistId = artistId,
                        onBack = { navController.popBackStack() },
                        onAlbumClick = { albumId ->
                            navController.navigate(NocturnusRoutes.albumDetail(albumId))
                        },
                    )
                }

                composable(NocturnusRoutes.DOWNLOADS) {
                    DownloadsScreen(
                        viewModel = downloadsViewModel,
                        onBack = { navController.popBackStack() },
                        onSessionClick = { sessionId ->
                            navController.navigate(NocturnusRoutes.downloadSessionDetail(sessionId))
                        },
                    )
                }

                composable(NocturnusRoutes.RETROSPECTIVES) {
                    RetrospectiveHistoryScreen(
                        onBackClick = { navController.popBackStack() },
                        onOpenRetrospective = { payload, _ ->
                            activeRetrospectivePayload = payload
                        },
                    )
                }

                composable(
                    route = NocturnusRoutes.DOWNLOAD_SESSION_DETAIL,
                    arguments = listOf(navArgument("sessionId") { type = NavType.StringType }),
                ) { entry ->
                    val sessionId = entry.arguments?.getString("sessionId").orEmpty()
                    DownloadSessionDetailScreen(
                        sessionId = sessionId,
                        viewModel = downloadsViewModel,
                        onBack = { navController.popBackStack() },
                    )
                }
            }
        }

        val activeTarget = contextMenuTarget
        if (activeTarget != null) {
            val isLiked = activeTarget is ContextMenuTarget.TrackTarget &&
                likedTrackIds.contains(activeTarget.track.id)

            ContextMenuSheet(
                target = activeTarget,
                isTrackLiked = isLiked,
                activeUserId = activeProfile?.id,
                onDismiss = { contextMenuTarget = null },
                onAddToPlaylist = { tracks -> openAddToPlaylist(tracks) },
                onToggleLike = { track -> playbackManager.toggleLike(track) },
                onAddToQueue = { tracks ->
                    if (tracks.isNotEmpty()) {
                        playbackManager.addAllToQueue(tracks)
                        showFeedback(
                            if (tracks.size == 1) "Adicionada à fila" else "${tracks.size} músicas adicionadas à fila",
                        )
                    } else if (activeTarget is ContextMenuTarget.PlaylistTarget) {
                        scope.launch {
                            val loaded = repository.getPlaylist(activeTarget.playlist.id)
                            val playlistTracks = loaded?.tracks.orEmpty()
                            if (playlistTracks.isNotEmpty()) {
                                playbackManager.addAllToQueue(playlistTracks)
                                showFeedback("${playlistTracks.size} músicas adicionadas à fila")
                            }
                        }
                    }
                },
                onRemoveFromPlaylist = { playlistId, trackId ->
                    scope.launch {
                        val removed = repository.removeTrackFromPlaylist(playlistId, trackId)
                        if (removed) {
                            libraryRefreshSignal++
                            showFeedback("Removida da playlist")
                        }
                    }
                },
                onRequestDeleteAlbum = { album -> pendingDeleteAlbum = album },
                onRequestDeletePlaylist = { playlist -> pendingDeletePlaylist = playlist },
                onTogglePlaylistSharing = { playlist ->
                    scope.launch {
                        val nextShared = !playlist.isShared
                        val updated = repository.updatePlaylistSharing(playlist.id, nextShared)
                        if (updated) {
                            libraryRefreshSignal++
                            showFeedback(
                                if (nextShared) "Playlist compartilhada com todos" else "Playlist tornada privada",
                            )
                        }
                    }
                },
            )
        }

        val tracksForPlaylist = addToPlaylistTracks
        if (tracksForPlaylist != null) {
            AddToPlaylistSheet(
                playlists = playlistsForSheet,
                isLoading = isLoadingPlaylists,
                onDismiss = { addToPlaylistTracks = null },
                onCreateNewPlaylist = {
                    val captured = tracksForPlaylist
                    addToPlaylistTracks = null
                    pendingTracksForNewPlaylist = captured
                    isCreatePlaylistOpen = true
                },
                onSelectPlaylist = { playlist ->
                    val captured = tracksForPlaylist
                    addToPlaylistTracks = null
                    scope.launch {
                        var addedCount = 0
                        for (track in captured) {
                            if (repository.addTrackToPlaylist(playlist.id, track.id)) {
                                addedCount++
                            }
                        }
                        if (addedCount > 0) {
                            libraryRefreshSignal++
                            showFeedback("Adicionada à playlist \"${playlist.name}\"")
                        }
                    }
                },
            )
        }

        if (isCreatePlaylistOpen) {
            CreatePlaylistSheet(
                isCreating = isCreatingPlaylist,
                onDismiss = {
                    if (!isCreatingPlaylist) {
                        isCreatePlaylistOpen = false
                        pendingTracksForNewPlaylist = null
                    }
                },
                onCreate = { name, description ->
                    isCreatingPlaylist = true
                    val capturedTracks = pendingTracksForNewPlaylist
                    scope.launch {
                        val created = repository.createPlaylist(name, description)
                        if (created != null && !capturedTracks.isNullOrEmpty()) {
                            for (track in capturedTracks) {
                                repository.addTrackToPlaylist(created.id, track.id)
                            }
                        }
                        isCreatingPlaylist = false
                        isCreatePlaylistOpen = false
                        pendingTracksForNewPlaylist = null
                        if (created != null) {
                            libraryRefreshSignal++
                            showFeedback("Playlist \"${created.name}\" criada")
                        }
                    }
                },
            )
        }

        val albumToDelete = pendingDeleteAlbum
        if (albumToDelete != null) {
            ConfirmDeleteDialog(
                title = "Remover álbum",
                message = "Tem certeza que deseja remover \"${albumToDelete.title}\" do servidor?",
                confirmLabel = "Excluir",
                onDismiss = { pendingDeleteAlbum = null },
                onConfirm = {
                    pendingDeleteAlbum = null
                    scope.launch {
                        val deleted = repository.deleteAlbum(albumToDelete.id)
                        if (deleted) {
                            showFeedback("Álbum removido do servidor")
                            navController.popBackStack()
                        }
                    }
                },
            )
        }

        val playlistToDelete = pendingDeletePlaylist
        if (playlistToDelete != null) {
            ConfirmDeleteDialog(
                title = "Excluir playlist",
                message = "Tem certeza que deseja excluir a playlist \"${playlistToDelete.name}\"?",
                confirmLabel = "Excluir",
                onDismiss = { pendingDeletePlaylist = null },
                onConfirm = {
                    pendingDeletePlaylist = null
                    scope.launch {
                        val deleted = repository.deletePlaylist(playlistToDelete.id)
                        if (deleted) {
                            libraryRefreshSignal++
                            showFeedback("Playlist excluída")
                            if (currentRoute == NocturnusRoutes.PLAYLIST_DETAIL) {
                                navController.popBackStack()
                            }
                        }
                    }
                },
            )
        }

        FullPlayerOverlay(
            visible = isFullPlayerOpen,
            playbackManager = playbackManager,
            isDeviceModalOpen = isDeviceSheetOpen,
            isLyricsOpen = isLyricsOpen,
            isQueueOpen = isQueueSheetOpen,
            onDismiss = { isFullPlayerOpen = false },
            onOpenDevices = { isDeviceSheetOpen = true },
            onOpenLyrics = { isLyricsOpen = true },
            onOpenQueue = { isQueueSheetOpen = true },
        )

        LyricsOverlay(
            visible = isLyricsOpen,
            playbackManager = playbackManager,
            onDismiss = { isLyricsOpen = false },
        )

        if (isQueueSheetOpen) {
            QueueSheet(
                playbackManager = playbackManager,
                onDismiss = { isQueueSheetOpen = false },
                onAddToPlaylist = { track -> openAddToPlaylist(listOf(track)) },
            )
        }

        if (isDeviceSheetOpen) {
            DeviceSheet(
                wsClient = playbackManager.wsClient,
                onDismiss = { isDeviceSheetOpen = false },
                onServerUrlChanged = { applyServerUrlChange() },
            )
        }

        if (isProfileSelectorOpen) {
            ProfileSelectorScreen(
                activeProfileId = activeProfile?.id,
                onSelectProfile = { profile ->
                    ApiClient.setActiveProfile(profile)
                    isProfileSelectorOpen = false
                    homeRefreshSignal++
                    libraryRefreshSignal++
                    playbackManager.refreshLikedTracks()
                },
                onDismiss = { isProfileSelectorOpen = false },
                onServerUrlChanged = { applyServerUrlChange() },
            )
        }

        val retroPayload = activeRetrospectivePayload
        if (retroPayload != null) {
            RetrospectiveStoriesOverlay(
                payload = retroPayload,
                playbackManager = playbackManager,
                onFeedback = { msg -> showFeedback(msg) },
                onDismiss = { activeRetrospectivePayload = null },
            )
        }
    }
}
