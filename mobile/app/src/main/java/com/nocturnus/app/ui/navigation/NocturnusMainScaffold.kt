package com.nocturnus.app.ui.navigation

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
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
import com.nocturnus.app.data.offline.OfflineCollectionMeta
import com.nocturnus.app.data.offline.OfflineTargetState
import com.nocturnus.app.data.offline.OfflineTargetType
import com.nocturnus.app.player.PlaybackManager
import com.nocturnus.app.ui.AppDependencies
import com.nocturnus.app.ui.components.AddToPlaylistSheet
import com.nocturnus.app.ui.components.ConfirmDeleteDialog
import com.nocturnus.app.ui.components.ContextMenuSheet
import com.nocturnus.app.ui.components.ContextMenuTarget
import com.nocturnus.app.ui.components.CreatePlaylistSheet
import com.nocturnus.app.ui.components.offline.MobileDataDownloadDialog
import com.nocturnus.app.ui.devices.DeviceSheet
import com.nocturnus.app.ui.player.FullPlayerOverlay
import com.nocturnus.app.ui.player.LyricsOverlay
import com.nocturnus.app.ui.player.MiniPlayer
import com.nocturnus.app.ui.player.QueueSheet
import com.nocturnus.app.ui.retrospective.RetrospectiveHistoryScreen
import com.nocturnus.app.ui.retrospective.RetrospectiveStoriesOverlay
import com.nocturnus.app.ui.screens.album.AlbumDetailScreen
import com.nocturnus.app.ui.screens.artists.ArtistDetailScreen
import com.nocturnus.app.ui.screens.artists.ArtistFavoritesScreen
import com.nocturnus.app.ui.screens.downloads.DownloadSessionDetailScreen
import com.nocturnus.app.ui.screens.downloads.DownloadsScreen
import com.nocturnus.app.ui.screens.downloads.DownloadsViewModel
import com.nocturnus.app.ui.screens.favorites.FavoritesScreen
import com.nocturnus.app.ui.screens.home.HomeScreen
import com.nocturnus.app.ui.screens.library.LibraryScreen
import com.nocturnus.app.ui.screens.playlists.PlaylistDetailScreen
import com.nocturnus.app.ui.screens.profiles.ProfileSelectorScreen
import com.nocturnus.app.ui.screens.radio.ArtistRadioScreen
import com.nocturnus.app.ui.screens.radio.DiscoverWeeklyScreen
import com.nocturnus.app.ui.screens.release.ReleaseDetailScreen
import com.nocturnus.app.ui.screens.search.SearchScreen
import com.nocturnus.app.ui.screens.external.ExternalArtistScreen
import com.nocturnus.app.ui.screens.external.ExternalAlbumScreen
import com.nocturnus.app.ui.screens.settings.SettingsScreen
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
    val showBottomBar = NocturnusRoutes.shouldShowBottomBar(currentRoute)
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

    val isServerReachable by if (AppDependencies.isOfflineInitialized) {
        AppDependencies.reachabilityMonitor.isServerReachable.collectAsStateWithLifecycle()
    } else {
        remember { mutableStateOf(true) }
    }
    var pendingOfflineDownloadTarget by remember { mutableStateOf<ContextMenuTarget?>(null) }
    var pendingOfflineRemoveTarget by remember { mutableStateOf<Pair<OfflineTargetType, String>?>(null) }

    var pendingDeleteAlbum by remember { mutableStateOf<Album?>(null) }
    var pendingDeletePlaylist by remember { mutableStateOf<Playlist?>(null) }
    var albumFilterTrigger by remember { mutableIntStateOf(0) }
    var playlistFilterTrigger by remember { mutableIntStateOf(0) }
    var favoritesFilterTrigger by remember { mutableIntStateOf(0) }
    var artistFavoritesFilterTrigger by remember { mutableIntStateOf(0) }
    var blockedArtistRemovedSignal by remember { mutableStateOf(0 to "") }
    var lastBlockedWeeklyArtist by remember { mutableStateOf<String?>(null) }

    val activeProfile by ApiClient.activeProfile.collectAsStateWithLifecycle()
    var isProfileSelectorOpen by remember { mutableStateOf(false) }
    var isServerSettingsFromProfileOpen by remember { mutableStateOf(false) }
    var activeRetrospectivePayload by remember { mutableStateOf<RetrospectivePayload?>(null) }

    fun showFeedback(message: String) {
        scope.launch {
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(message)
        }
    }

    fun applyServerUrlChange() {
        repository.clearInMemoryCaches()
        if (AppDependencies.isOfflineInitialized) {
            scope.launch {
                AppDependencies.reachabilityMonitor.checkNow(force = true)
            }
        }
        if (playbackManager.wsClient.wsEnabled.value) {
            playbackManager.wsClient.disableAndDisconnect()
            playbackManager.wsClient.enableAndConnect()
        }
        AppDependencies.dataInvalidationBus.invalidateAll()
        playbackManager.refreshLikedTracks()
        showFeedback("Servidor atualizado")
    }

    LaunchedEffect(Unit) {
        AppDependencies.offlineFeedbackEvents.collect { msg ->
            showFeedback(msg)
        }
    }

    var wasOfflineForPlayback by remember { mutableStateOf(!isServerReachable) }
    LaunchedEffect(isServerReachable) {
        if (wasOfflineForPlayback && isServerReachable) {
            playbackManager.refreshLikedTracks()
        }
        wasOfflineForPlayback = !isServerReachable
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
        if (isServerSettingsFromProfileOpen) {
            SettingsScreen(
                onBack = { isServerSettingsFromProfileOpen = false },
                openServerSectionDirectly = true,
                onServerUrlChanged = {
                    applyServerUrlChange()
                    isServerSettingsFromProfileOpen = false
                },
                modifier = modifier,
            )
        } else {
            ProfileSelectorScreen(
                activeProfileId = null,
                onSelectProfile = { profile ->
                    ApiClient.setActiveProfile(profile)
                    repository.clearInMemoryCaches()
                    AppDependencies.dataInvalidationBus.invalidateAll()
                    isProfileSelectorOpen = false
                    isServerSettingsFromProfileOpen = false
                    playbackManager.refreshLikedTracks()
                },
                onDismiss = null,
                onOpenServerSettings = { isServerSettingsFromProfileOpen = true },
                modifier = modifier,
            )
        }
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
                val activeTrack = currentTrack

                if (activeTrack != null || showBottomBar) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(BackgroundBase)
                            .navigationBarsPadding(),
                    ) {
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
                        if (showBottomBar) {
                            NocturnusBottomBar(
                                navController = navController,
                                currentRoute = currentRoute,
                            )
                        }
                    }
                }
            },
        ) { innerPadding ->
            NavHost(
                navController = navController,
                startDestination = NocturnusRoutes.HOME,
                modifier = Modifier.padding(innerPadding),
                enterTransition = { EnterTransition.None },
                exitTransition = { ExitTransition.None },
                popEnterTransition = { EnterTransition.None },
                popExitTransition = { ExitTransition.None },
            ) {
                composable(NocturnusRoutes.HOME) { entry ->
                    HomeScreen(
                        onItemClick = { item ->
                            when (item.type) {
                                "album" -> navController.safeNavigate(entry, NocturnusRoutes.albumDetail(item.id))
                                "playlist" -> navController.safeNavigate(entry, NocturnusRoutes.playlistDetail(item.id))
                                "artist" -> navController.safeNavigate(entry, NocturnusRoutes.artistDetail(item.id))
                                "favorites" -> navController.safeNavigate(entry, NocturnusRoutes.FAVORITES)
                                "track" -> {
                                    if (!item.albumId.isNullOrBlank()) {
                                        navController.safeNavigate(entry, NocturnusRoutes.albumDetail(item.albumId))
                                    }
                                }
                            }
                        },
                        onReleaseClick = { releaseId ->
                            navController.safeNavigate(entry, NocturnusRoutes.releaseDetail(releaseId))
                        },
                        onDiscoverWeeklyClick = {
                            navController.safeNavigate(entry, NocturnusRoutes.DISCOVER_WEEKLY)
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
                        onOpenSettings = { navController.safeNavigate(entry, NocturnusRoutes.SETTINGS) },
                        activeProfile = activeProfile,
                        onOpenProfileSelector = { isProfileSelectorOpen = true },
                    )
                }

                composable(NocturnusRoutes.SEARCH) { entry ->
                    SearchScreen(
                        playbackManager = playbackManager,
                        onAlbumClick = { albumId ->
                            navController.safeNavigate(entry, NocturnusRoutes.albumDetail(albumId))
                        },
                        onArtistClick = { artistId ->
                            navController.safeNavigate(entry, NocturnusRoutes.artistDetail(artistId))
                        },
                        onExternalArtistClick = { externalId ->
                            navController.safeNavigate(entry, NocturnusRoutes.externalArtist(externalId))
                        },
                        onExternalAlbumClick = { externalId ->
                            navController.safeNavigate(entry, NocturnusRoutes.externalAlbum(externalId))
                        },
                        onTrackMoreClick = { track ->
                            contextMenuTarget = ContextMenuTarget.TrackTarget(track = track)
                        },
                        onOpenDownloads = { navController.safeNavigate(entry, NocturnusRoutes.DOWNLOADS) },
                    )
                }

                composable(NocturnusRoutes.LIBRARY) { entry ->
                    LibraryScreen(
                        onCreatePlaylistClick = {
                            pendingTracksForNewPlaylist = null
                            isCreatePlaylistOpen = true
                        },
                        onRetrospectivesClick = { navController.safeNavigate(entry, NocturnusRoutes.RETROSPECTIVES) },
                        onFavoritesClick = { navController.safeNavigate(entry, NocturnusRoutes.FAVORITES) },
                        onPlaylistClick = { playlistId ->
                            navController.safeNavigate(entry, NocturnusRoutes.playlistDetail(playlistId))
                        },
                        onPlaylistMoreClick = { playlist ->
                            contextMenuTarget = ContextMenuTarget.PlaylistTarget(playlist = playlist)
                        },
                        onAlbumClick = { albumId ->
                            navController.safeNavigate(entry, NocturnusRoutes.albumDetail(albumId))
                        },
                        onArtistClick = { artistId ->
                            navController.safeNavigate(entry, NocturnusRoutes.artistDetail(artistId))
                        },
                    )
                }

                composable(NocturnusRoutes.FAVORITES) { entry ->
                    FavoritesScreen(
                        playbackManager = playbackManager,
                        filterTrigger = favoritesFilterTrigger,
                        onFilterConsumed = { favoritesFilterTrigger = 0 },
                        onBack = { navController.safePopBackStack(entry) },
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
                        filterTrigger = albumFilterTrigger,
                        onFilterConsumed = { albumFilterTrigger = 0 },
                        onBack = { navController.safePopBackStack(entry) },
                        onArtistClick = { artistId ->
                            navController.safeNavigate(entry, NocturnusRoutes.artistDetail(artistId))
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
                        playbackManager = playbackManager,
                        filterTrigger = playlistFilterTrigger,
                        onFilterConsumed = { playlistFilterTrigger = 0 },
                        onBack = { navController.safePopBackStack(entry) },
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
                        onBack = { navController.safePopBackStack(entry) },
                        onAlbumClick = { albumId ->
                            navController.safeNavigate(entry, NocturnusRoutes.albumDetail(albumId))
                        },
                        likedTrackIds = likedTrackIds,
                        onArtistFavoritesClick = { id ->
                            navController.safeNavigate(entry, NocturnusRoutes.artistFavorites(id))
                        },
                        onArtistRadioClick = { id ->
                            navController.safeNavigate(entry, NocturnusRoutes.artistRadio(id))
                        },
                        onReleaseClick = { releaseId ->
                            navController.safeNavigate(entry, NocturnusRoutes.releaseDetail(releaseId))
                        },
                        onShowFeedback = { msg -> showFeedback(msg) },
                    )
                }

                composable(
                    route = NocturnusRoutes.ARTIST_FAVORITES,
                    arguments = listOf(navArgument("artistId") { type = NavType.StringType }),
                ) { entry ->
                    val artistId = entry.arguments?.getString("artistId").orEmpty()
                    ArtistFavoritesScreen(
                        artistId = artistId,
                        playbackManager = playbackManager,
                        filterTrigger = artistFavoritesFilterTrigger,
                        onFilterConsumed = { artistFavoritesFilterTrigger = 0 },
                        onBack = { navController.safePopBackStack(entry) },
                        onArtistClick = { id ->
                            navController.safeNavigate(entry, NocturnusRoutes.artistDetail(id))
                        },
                        onOpenHeaderMenu = { artist, tracks ->
                            contextMenuTarget = ContextMenuTarget.ArtistFavoritesTarget(
                                artist = artist,
                                tracks = tracks,
                            )
                        },
                        onOpenTrackMenu = { track ->
                            contextMenuTarget = ContextMenuTarget.TrackTarget(track = track)
                        },
                    )
                }

                composable(
                    route = NocturnusRoutes.ARTIST_RADIO,
                    arguments = listOf(navArgument("artistId") { type = NavType.StringType }),
                ) { entry ->
                    val artistId = entry.arguments?.getString("artistId").orEmpty()
                    ArtistRadioScreen(
                        artistId = artistId,
                        playbackManager = playbackManager,
                        onBack = { navController.safePopBackStack(entry) },
                        onOpenHeaderMenu = { target ->
                            contextMenuTarget = target
                        },
                        onOpenTrackMenu = { track, seedArtistName ->
                            contextMenuTarget = ContextMenuTarget.TrackTarget(
                                track = track,
                                radioSeedArtistName = seedArtistName,
                            )
                        },
                        onShowMessage = { msg -> showFeedback(msg) },
                        blockedArtistRemovedSignal = blockedArtistRemovedSignal,
                    )
                }

                composable(NocturnusRoutes.SETTINGS) { entry ->
                    SettingsScreen(
                        onBack = { navController.safePopBackStack(entry) },
                        onServerUrlChanged = { applyServerUrlChange() },
                    )
                }

                composable(
                    route = NocturnusRoutes.EXTERNAL_ARTIST,
                    arguments = listOf(navArgument("externalId") { type = NavType.StringType }),
                ) { entry ->
                    val externalId = android.net.Uri.decode(entry.arguments?.getString("externalId").orEmpty())
                    ExternalArtistScreen(
                        externalId = externalId,
                        onBack = { navController.safePopBackStack(entry) },
                        onAlbumClick = { albumExternalId ->
                            navController.safeNavigate(entry, NocturnusRoutes.externalAlbum(albumExternalId))
                        },
                    )
                }

                composable(
                    route = NocturnusRoutes.EXTERNAL_ALBUM,
                    arguments = listOf(navArgument("externalId") { type = NavType.StringType }),
                ) { entry ->
                    val externalId = android.net.Uri.decode(entry.arguments?.getString("externalId").orEmpty())
                    ExternalAlbumScreen(
                        externalId = externalId,
                        onBack = { navController.safePopBackStack(entry) },
                        onArtistClick = { artistExternalId ->
                            navController.safeNavigate(entry, NocturnusRoutes.externalArtist(artistExternalId))
                        },
                    )
                }

                composable(
                    route = NocturnusRoutes.RELEASE_DETAIL,
                    arguments = listOf(navArgument("releaseId") { type = NavType.StringType }),
                ) { entry ->
                    val releaseId = entry.arguments?.getString("releaseId").orEmpty()
                    ReleaseDetailScreen(
                        releaseId = releaseId,
                        onBack = { navController.safePopBackStack(entry) },
                        onArtistClick = { artistId ->
                            navController.safeNavigate(entry, NocturnusRoutes.artistDetail(artistId))
                        },
                        onOpenDownloads = {
                            navController.safeNavigate(entry, NocturnusRoutes.DOWNLOADS)
                        },
                        onOpenAlbum = { albumId ->
                            navController.safeNavigate(entry, NocturnusRoutes.albumDetail(albumId))
                        },
                        onMarkedSeen = {},
                        onDismissed = {
                            navController.safePopBackStack(entry)
                        },
                        onFeedback = { msg -> showFeedback(msg) },
                    )
                }

                composable(NocturnusRoutes.DOWNLOADS) { entry ->
                    DownloadsScreen(
                        viewModel = downloadsViewModel,
                        onBack = { navController.safePopBackStack(entry) },
                        onSessionClick = { sessionId ->
                            navController.safeNavigate(entry, NocturnusRoutes.downloadSessionDetail(sessionId))
                        },
                    )
                }

                composable(NocturnusRoutes.RETROSPECTIVES) { entry ->
                    RetrospectiveHistoryScreen(
                        onBackClick = { navController.safePopBackStack(entry) },
                        onOpenRetrospective = { payload, _ ->
                            activeRetrospectivePayload = payload
                        },
                    )
                }

                composable(NocturnusRoutes.DISCOVER_WEEKLY) { entry ->
                    DiscoverWeeklyScreen(
                        playbackManager = playbackManager,
                        onBack = { navController.safePopBackStack(entry) },
                        onOpenTrackMenu = { track ->
                            contextMenuTarget = ContextMenuTarget.TrackTarget(
                                track = track,
                                canBlockArtist = true,
                            )
                        },
                        onOpenHeaderMenu = { target ->
                            contextMenuTarget = target
                        },
                        onFeedback = { msg -> showFeedback(msg) },
                        lastBlockedArtist = lastBlockedWeeklyArtist,
                        onBlockedArtistConsumed = { lastBlockedWeeklyArtist = null },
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
                        onBack = { navController.safePopBackStack(entry) },
                    )
                }
            }
        }

        val activeTarget = contextMenuTarget
        if (activeTarget != null) {
            val isLiked = activeTarget is ContextMenuTarget.TrackTarget &&
                likedTrackIds.contains(activeTarget.track.id)
            val currentUserId = activeProfile?.id ?: ApiClient.userId
            val offlineTargetKey: Pair<OfflineTargetType, String> = when (activeTarget) {
                is ContextMenuTarget.TrackTarget -> OfflineTargetType.TRACK to activeTarget.track.id
                is ContextMenuTarget.AlbumTarget -> OfflineTargetType.ALBUM to activeTarget.album.id
                is ContextMenuTarget.PlaylistTarget -> OfflineTargetType.PLAYLIST to activeTarget.playlist.id
                is ContextMenuTarget.FavoritesTarget -> OfflineTargetType.FAVORITES to "favorites"
                is ContextMenuTarget.ArtistFavoritesTarget -> OfflineTargetType.ARTIST_FAVORITES to activeTarget.artist.id
                is ContextMenuTarget.RadioTarget -> OfflineTargetType.RADIO to "radio"
            }
            val offlineState by if (AppDependencies.isOfflineInitialized) {
                remember(currentUserId, offlineTargetKey) {
                    AppDependencies.offlineDownloadManager.observeTargetState(
                        userId = currentUserId,
                        targetType = offlineTargetKey.first,
                        targetId = offlineTargetKey.second,
                    )
                }.collectAsStateWithLifecycle(initialValue = OfflineTargetState.NotDownloaded)
            } else {
                remember { mutableStateOf<OfflineTargetState>(OfflineTargetState.NotDownloaded) }
            }
            val isOfflineActiveOrDone = offlineState is OfflineTargetState.Downloaded ||
                offlineState is OfflineTargetState.Queued ||
                offlineState is OfflineTargetState.Downloading

            fun enqueueOfflineTarget(target: ContextMenuTarget) {
                if (!AppDependencies.isOfflineInitialized) return
                val dm = AppDependencies.offlineDownloadManager
                when (target) {
                    is ContextMenuTarget.TrackTarget -> {
                        scope.launch {
                            val albumId = target.track.album?.id?.takeIf { it.isNotBlank() }
                            val albumTracks = if (albumId != null) {
                                repository.getAlbumWithTracks(albumId)?.second
                            } else null
                            dm.downloadSingleTrack(currentUserId, target.track, albumTracks)
                            showFeedback("Baixando \"${target.track.title}\"")
                        }
                    }
                    is ContextMenuTarget.AlbumTarget -> {
                        dm.downloadCollection(
                            userId = currentUserId,
                            targetType = OfflineTargetType.ALBUM,
                            targetId = target.album.id,
                            collectionMeta = OfflineCollectionMeta(
                                title = target.album.title,
                                subtitle = target.album.artist?.name,
                                artistId = target.album.artist?.id,
                                artistName = target.album.artist?.name,
                                artistCoverUrl = target.album.artist?.coverPath,
                                year = target.album.year,
                                remoteCoverUrl = ApiClient.coverUrl(target.album.coverPath, albumId = target.album.id),
                            ),
                            tracks = target.tracks,
                        )
                        showFeedback("Baixando álbum \"${target.album.title}\"")
                    }
                    is ContextMenuTarget.FavoritesTarget -> {
                        dm.downloadCollection(
                            userId = currentUserId,
                            targetType = OfflineTargetType.FAVORITES,
                            targetId = "favorites",
                            collectionMeta = OfflineCollectionMeta(
                                title = "Músicas curtidas",
                                subtitle = "${target.tracks.size} músicas",
                            ),
                            tracks = target.tracks,
                        )
                        showFeedback("Baixando Músicas curtidas")
                    }
                    is ContextMenuTarget.ArtistFavoritesTarget -> {
                        dm.downloadCollection(
                            userId = currentUserId,
                            targetType = OfflineTargetType.ARTIST_FAVORITES,
                            targetId = target.artist.id,
                            collectionMeta = OfflineCollectionMeta(
                                title = "Curtidas de ${target.artist.name}",
                                subtitle = target.artist.name,
                                artistId = target.artist.id,
                                artistName = target.artist.name,
                                artistCoverUrl = target.artist.coverPath,
                                remoteCoverUrl = target.artist.coverPath,
                            ),
                            tracks = target.tracks,
                        )
                        showFeedback("Baixando curtidas de \"${target.artist.name}\"")
                    }
                    is ContextMenuTarget.PlaylistTarget -> {
                        scope.launch {
                            val tracksToDownload = target.tracks.ifEmpty {
                                repository.getPlaylist(target.playlist.id)?.tracks.orEmpty()
                            }
                            if (tracksToDownload.isEmpty()) {
                                showFeedback("Nenhuma música disponível para baixar")
                            } else {
                                dm.downloadCollection(
                                    userId = currentUserId,
                                    targetType = OfflineTargetType.PLAYLIST,
                                    targetId = target.playlist.id,
                                    collectionMeta = OfflineCollectionMeta(
                                        title = target.playlist.name,
                                        subtitle = "${tracksToDownload.size} músicas",
                                        description = target.playlist.description,
                                        ownerUserId = target.playlist.userId,
                                        isShared = target.playlist.isShared,
                                        remoteCoverUrl = ApiClient.coverUrl(target.playlist.coverPath),
                                    ),
                                    tracks = tracksToDownload,
                                )
                                showFeedback("Baixando playlist \"${target.playlist.name}\"")
                            }
                        }
                    }
                    is ContextMenuTarget.RadioTarget -> Unit
                }
            }

            ContextMenuSheet(
                target = activeTarget,
                isTrackLiked = isLiked,
                activeUserId = activeProfile?.id,
                isServerReachable = isServerReachable,
                isOfflineDownloaded = isOfflineActiveOrDone,
                onDismiss = { contextMenuTarget = null },
                onAddToPlaylist = { tracks -> openAddToPlaylist(tracks) },
                onToggleLike = { track -> playbackManager.toggleLike(track) },
                onPlayNext = { tracks ->
                    fun handlePlayNext(items: List<Track>) {
                        val inserted = playbackManager.playNext(items)
                        when {
                            inserted == 1 -> showFeedback("Tocará a seguir")
                            inserted > 1 -> showFeedback("$inserted músicas tocarão a seguir")
                            !isServerReachable -> showFeedback("Música indisponível no modo offline")
                            items.size == 1 && items.first().id == currentTrack?.id ->
                                showFeedback("Esta música já está tocando agora")
                            else -> showFeedback("Nenhuma música disponível para reproduzir")
                        }
                    }
                    if (tracks.isNotEmpty()) {
                        handlePlayNext(tracks)
                    } else if (activeTarget is ContextMenuTarget.PlaylistTarget) {
                        scope.launch {
                            val loaded = repository.getPlaylist(activeTarget.playlist.id)
                            val playlistTracks = loaded?.tracks.orEmpty()
                            if (playlistTracks.isNotEmpty()) {
                                handlePlayNext(playlistTracks)
                            } else {
                                showFeedback("Esta playlist está vazia")
                            }
                        }
                    }
                },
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
                onToggleOfflineDownload = { target ->
                    if (!AppDependencies.isOfflineInitialized) return@ContextMenuSheet
                    if (isOfflineActiveOrDone) {
                        pendingOfflineRemoveTarget = offlineTargetKey
                    } else if (!AppDependencies.reachabilityMonitor.isServerReachable.value) {
                        showFeedback("Conecte-se ao servidor para baixar")
                    } else if (AppDependencies.reachabilityMonitor.isOnMeteredCellular.value) {
                        pendingOfflineDownloadTarget = target
                    } else {
                        enqueueOfflineTarget(target)
                    }
                },
                onToggleSaveAlbum = { album ->
                    scope.launch {
                        val nextSaved = !album.isSaved
                        val ok = if (nextSaved) {
                            repository.saveAlbum(album.id)
                        } else {
                            repository.unsaveAlbum(album.id)
                        }
                        if (ok) {
                            showFeedback(
                                if (nextSaved) "Álbum salvo na biblioteca" else "Álbum removido da biblioteca",
                            )
                        } else {
                            showFeedback("Não foi possível atualizar a biblioteca")
                        }
                    }
                },
                onFilterTracks = when (activeTarget) {
                    is ContextMenuTarget.AlbumTarget -> ({ albumFilterTrigger++ })
                    is ContextMenuTarget.PlaylistTarget -> ({ playlistFilterTrigger++ })
                    is ContextMenuTarget.FavoritesTarget -> ({ favoritesFilterTrigger++ })
                    is ContextMenuTarget.ArtistFavoritesTarget -> ({ artistFavoritesFilterTrigger++ })
                    is ContextMenuTarget.TrackTarget, is ContextMenuTarget.RadioTarget -> null
                },
                onRemoveFromPlaylist = { playlistId, trackId ->
                    scope.launch {
                        val removed = repository.removeTrackFromPlaylist(playlistId, trackId)
                        if (removed) {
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
                            showFeedback(
                                if (nextShared) "Playlist compartilhada com todos" else "Playlist tornada privada",
                            )
                        }
                    }
                },
                onBlockArtist = { artistName ->
                    scope.launch {
                        val ok = repository.blockArtist(artistName)
                        if (ok) {
                            blockedArtistRemovedSignal = (blockedArtistRemovedSignal.first + 1) to artistName
                            lastBlockedWeeklyArtist = artistName
                            showFeedback("$artistName não será mais recomendado")
                        } else {
                            showFeedback("Não foi possível ocultar este artista")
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
                            if (navController.previousBackStackEntry != null) {
                                navController.popBackStack()
                            }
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
                            showFeedback("Playlist excluída")
                            if (currentRoute == NocturnusRoutes.PLAYLIST_DETAIL && navController.previousBackStackEntry != null) {
                                navController.popBackStack()
                            }
                        }
                    }
                },
            )
        }

        val mobileDataTarget = pendingOfflineDownloadTarget
        if (mobileDataTarget != null) {
            MobileDataDownloadDialog(
                onDismiss = { pendingOfflineDownloadTarget = null },
                onConfirm = {
                    val target = mobileDataTarget
                    pendingOfflineDownloadTarget = null
                    if (AppDependencies.isOfflineInitialized) {
                        val currentUserId = activeProfile?.id ?: ApiClient.userId
                        val dm = AppDependencies.offlineDownloadManager
                        when (target) {
                            is ContextMenuTarget.TrackTarget -> {
                                scope.launch {
                                    val albumId = target.track.album?.id?.takeIf { it.isNotBlank() }
                                    val albumTracks = if (albumId != null) {
                                        repository.getAlbumWithTracks(albumId)?.second
                                    } else null
                                    dm.downloadSingleTrack(currentUserId, target.track, albumTracks)
                                    showFeedback("Baixando \"${target.track.title}\"")
                                }
                            }
                            is ContextMenuTarget.AlbumTarget -> {
                                dm.downloadCollection(
                                    userId = currentUserId,
                                    targetType = OfflineTargetType.ALBUM,
                                    targetId = target.album.id,
                                    collectionMeta = OfflineCollectionMeta(
                                        title = target.album.title,
                                        subtitle = target.album.artist?.name,
                                        artistId = target.album.artist?.id,
                                        artistName = target.album.artist?.name,
                                        artistCoverUrl = target.album.artist?.coverPath,
                                        year = target.album.year,
                                        remoteCoverUrl = ApiClient.coverUrl(target.album.coverPath, albumId = target.album.id),
                                    ),
                                    tracks = target.tracks,
                                )
                                showFeedback("Baixando álbum \"${target.album.title}\"")
                            }
                            is ContextMenuTarget.FavoritesTarget -> {
                                dm.downloadCollection(
                                    userId = currentUserId,
                                    targetType = OfflineTargetType.FAVORITES,
                                    targetId = "favorites",
                                    collectionMeta = OfflineCollectionMeta(
                                        title = "Músicas curtidas",
                                        subtitle = "${target.tracks.size} músicas",
                                    ),
                                    tracks = target.tracks,
                                )
                                showFeedback("Baixando Músicas curtidas")
                            }
                            is ContextMenuTarget.ArtistFavoritesTarget -> {
                                dm.downloadCollection(
                                    userId = currentUserId,
                                    targetType = OfflineTargetType.ARTIST_FAVORITES,
                                    targetId = target.artist.id,
                                    collectionMeta = OfflineCollectionMeta(
                                        title = "Curtidas de ${target.artist.name}",
                                        subtitle = target.artist.name,
                                        artistId = target.artist.id,
                                        artistName = target.artist.name,
                                        artistCoverUrl = target.artist.coverPath,
                                        remoteCoverUrl = target.artist.coverPath,
                                    ),
                                    tracks = target.tracks,
                                )
                                showFeedback("Baixando curtidas de \"${target.artist.name}\"")
                            }
                            is ContextMenuTarget.PlaylistTarget -> {
                                scope.launch {
                                    val tracksToDownload = target.tracks.ifEmpty {
                                        repository.getPlaylist(target.playlist.id)?.tracks.orEmpty()
                                    }
                                    if (tracksToDownload.isEmpty()) {
                                        showFeedback("Nenhuma música disponível para baixar")
                                    } else {
                                        dm.downloadCollection(
                                            userId = currentUserId,
                                            targetType = OfflineTargetType.PLAYLIST,
                                            targetId = target.playlist.id,
                                            collectionMeta = OfflineCollectionMeta(
                                                title = target.playlist.name,
                                                subtitle = "${tracksToDownload.size} músicas",
                                                description = target.playlist.description,
                                                ownerUserId = target.playlist.userId,
                                                isShared = target.playlist.isShared,
                                                remoteCoverUrl = ApiClient.coverUrl(target.playlist.coverPath),
                                            ),
                                            tracks = tracksToDownload,
                                        )
                                        showFeedback("Baixando playlist \"${target.playlist.name}\"")
                                    }
                                }
                            }
                            is ContextMenuTarget.RadioTarget -> Unit
                        }
                    }
                },
            )
        }

        val removeOfflineKey = pendingOfflineRemoveTarget
        if (removeOfflineKey != null) {
            ConfirmDeleteDialog(
                title = "Remover download?",
                message = "As músicas serão removidas apenas deste dispositivo.",
                confirmLabel = "Remover",
                onDismiss = { pendingOfflineRemoveTarget = null },
                onConfirm = {
                    val key = removeOfflineKey
                    pendingOfflineRemoveTarget = null
                    if (AppDependencies.isOfflineInitialized) {
                        val currentUserId = activeProfile?.id ?: ApiClient.userId
                        if (key.first == OfflineTargetType.TRACK) {
                            AppDependencies.offlineDownloadManager.removeSingleTrackDownload(currentUserId, key.second)
                        } else {
                            AppDependencies.offlineDownloadManager.removeDownload(currentUserId, key.first, key.second)
                        }
                        showFeedback("Download removido deste dispositivo")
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
            )
        }

        if (isProfileSelectorOpen) {
            if (isServerSettingsFromProfileOpen) {
                SettingsScreen(
                    onBack = { isServerSettingsFromProfileOpen = false },
                    openServerSectionDirectly = true,
                    onServerUrlChanged = {
                        applyServerUrlChange()
                        isServerSettingsFromProfileOpen = false
                    },
                )
            } else {
                ProfileSelectorScreen(
                    activeProfileId = activeProfile?.id,
                    onSelectProfile = { profile ->
                        ApiClient.setActiveProfile(profile)
                        repository.clearInMemoryCaches()
                        AppDependencies.dataInvalidationBus.invalidateAll()
                        isProfileSelectorOpen = false
                        isServerSettingsFromProfileOpen = false
                        playbackManager.refreshLikedTracks()
                    },
                    onDismiss = { isProfileSelectorOpen = false },
                    onOpenServerSettings = { isServerSettingsFromProfileOpen = true },
                )
            }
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
