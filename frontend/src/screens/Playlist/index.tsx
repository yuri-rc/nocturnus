import { useContext, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as Ph from "phosphor-react";
import {
  AppPlaylistDetails,
  deletePlaylist,
  getPlaylist,
  removeTrackFromPlaylist,
  updatePlaylistSharing,
} from "../../api/client";
import { PlaylistContext } from "../../context/PlaylistContext";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import { Track } from "../Album";
import { DropdownMenu } from "../../components/DropdownMenu";
import { AddToPlaylistModal } from "../../components/AddToPlaylistModal";
import logomark from "../../assets/nocturnos_logomark.svg";
import "./styles.css";

export function PlaylistComponent() {
  const { playlistId } = useParams();
  const navigate = useNavigate();
  const {
    playAlbum,
    playTrackInList,
    addToQueue,
    playNext,
    playing,
    playbackSource,
    toggleFavorite,
    isFavorite,
  } = useContext(PlaylistContext);
  const { activeProfile } = useContext(ProfileContext);

  const [hoveredTrackId, setHoveredTrackId] = useState<string | null>(null);

  // Modal para adicionar faixa a outra playlist
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [tracksForModal, setTracksForModal] = useState<Track[]>([]);

  const queryKey = `playlist:${activeProfile?.id ?? "anon"}:${playlistId ?? ""}`;
  const { data: playlist = null, refetch } =
    useCachedQuery<AppPlaylistDetails | null>({
    key: queryKey,
    domains: ["playlists"],
    fetcher: () => getPlaylist(playlistId!),
    staleTimeMs: 60_000,
    enabled: Boolean(playlistId && activeProfile),
  });

  function formatTotalDuration(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainderSeconds = seconds % 60;
    const pad = (n: number) => n.toString().padStart(2, "0");

    if (hours > 0) {
      return `${hours}h ${pad(minutes)}min`;
    }
    return `${minutes}min ${pad(remainderSeconds)}s`;
  }

  function formatTrackDuration(sec: number): string {
    if (!sec || sec <= 0) return "0:00";
    const mins = Math.floor(sec / 60);
    const remainder = Math.floor(sec % 60);
    return `${mins}:${remainder.toString().padStart(2, "0")}`;
  }

  const handleOpenPlaylistModal = (items: Track[]) => {
    setTracksForModal(items);
    setPlaylistModalOpen(true);
  };

  const handleRemoveTrack = async (trackId: string) => {
    if (!playlistId) return;
    try {
      await removeTrackFromPlaylist(playlistId, trackId);
      patchQueryData<AppPlaylistDetails | null>(queryKey, (prev) => {
        if (!prev) return prev;
        const updatedTracks = prev.tracks.filter((t) => t.id !== trackId);
        return {
          ...prev,
          tracks: updatedTracks,
          trackCount: updatedTracks.length,
          totalDurationSeconds: updatedTracks.reduce(
            (sum, t) => sum + (t.duration || 0),
            0,
          ),
        };
      });
    } catch (err) {
      console.error("Erro ao remover faixa da playlist:", err);
    }
  };

  const handleDeletePlaylist = async () => {
    if (!playlistId) return;
    if (window.confirm("Tem certeza que deseja excluir esta playlist?")) {
      try {
        await deletePlaylist(playlistId);
        navigate("/playlists");
      } catch (err) {
        console.error("Erro ao excluir playlist:", err);
      }
    }
  };

  const handleToggleSharing = async () => {
    if (!playlistId || !playlist) return;
    try {
      const res = await updatePlaylistSharing(playlistId, !playlist.isShared);
      patchQueryData<AppPlaylistDetails | null>(queryKey, (prev) =>
        prev ? { ...prev, isShared: res.isShared } : prev,
      );
    } catch (err) {
      console.error("Erro ao alterar compartilhamento da playlist:", err);
    }
  };

  if (!playlist) return null;

  const isOwner = Boolean(
    activeProfile && playlist.userId && playlist.userId === activeProfile.id,
  );
  const sharedLabel = playlist.isShared
    ? isOwner || !playlist.ownerName
      ? "Compartilhada"
      : `Compartilhada por ${playlist.ownerName}`
    : null;

  const tracks = (playlist.tracks || []) as Track[];

  function renderPlaylistCover() {
    if (!playlist) return null;

    // 1. Capa customizada enviada pelo usuário
    if (playlist.coverPath) {
      return (
        <img
          src={playlist.coverPath}
          alt={playlist.name}
          className="playlist-header-cover"
        />
      );
    }

    const covers = playlist.covers || [];

    // 2. Mosaico 2x2 com 4 capas
    if (covers.length >= 4) {
      return (
        <div className="playlist-header-mosaic">
          {covers.slice(0, 4).map((c, i) => (
            <img
              key={i}
              src={c}
              alt=""
              className="playlist-header-mosaic-img"
            />
          ))}
        </div>
      );
    }

    // 3. Capa única da primeira faixa (1 a 3 capas)
    if (covers.length >= 1) {
      return (
        <img
          src={covers[0]}
          alt={playlist.name}
          className="playlist-header-cover"
        />
      );
    }

    // 4. Empty State
    return (
      <div className="playlist-header-empty">
        <img
          src={logomark}
          alt="Nocturnus"
          className="playlist-header-empty-logomark"
        />
      </div>
    );
  }

  return (
    <section className="playlist-component">
      {/* Header da Playlist */}
      <div className="playlist-header-area">
        {renderPlaylistCover()}

        <div className="playlist-header-info">
          <p className="playlist-type-badge">Playlist</p>
          <h1 className="playlist-title">{playlist.name}</h1>

          {playlist.description && (
            <p className="playlist-description-text">{playlist.description}</p>
          )}

          <div className="playlist-meta-row">
            <p>
              {tracks.length} músicas •{" "}
              {formatTotalDuration(playlist.totalDurationSeconds)}
              {sharedLabel ? ` • ${sharedLabel}` : ""}
            </p>
          </div>

          <div className="playlist-actions-row">
            <button
              className="play-playlist-button"
              title="Tocar playlist"
              disabled={tracks.length === 0}
              onClick={() =>
                playAlbum(tracks, false, { type: "playlist", id: playlistId })
              }
            >
              <Ph.Play size={24} weight="fill" />
            </button>
            <button
              className="playlist-icon-button"
              title="Ordem aleatória"
              disabled={tracks.length === 0}
              onClick={() =>
                playAlbum(tracks, true, { type: "playlist", id: playlistId })
              }
            >
              <Ph.Shuffle size={24} weight="bold" />
            </button>

            {/* 3 Pontos da Playlist */}
            <DropdownMenu>
              <DropdownMenu.Trigger>
                <button className="playlist-icon-button" title="Mais opções">
                  <Ph.DotsThree size={28} weight="bold" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content align="left">
                <DropdownMenu.Item
                  icon={<Ph.SkipForward size={18} weight="fill" />}
                  onClick={() => playNext(tracks)}
                  disabled={tracks.length === 0}
                >
                  Reproduzir a seguir
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  icon={<Ph.Queue size={18} weight="bold" />}
                  onClick={() => addToQueue(tracks)}
                  disabled={tracks.length === 0}
                >
                  Adicionar à fila
                </DropdownMenu.Item>
                {isOwner && (
                  <DropdownMenu.Item
                    icon={<Ph.Users size={18} weight="bold" />}
                    onClick={handleToggleSharing}
                  >
                    {playlist.isShared
                      ? "Tornar privada"
                      : "Compartilhar com todos"}
                  </DropdownMenu.Item>
                )}
                {isOwner && (
                  <DropdownMenu.Item
                    icon={<Ph.Trash size={18} weight="bold" />}
                    onClick={handleDeletePlaylist}
                  >
                    Excluir playlist
                  </DropdownMenu.Item>
                )}
              </DropdownMenu.Content>
            </DropdownMenu>
          </div>
        </div>
      </div>

      <hr className="playlist-divider" />

      {/* Lista de Faixas */}
      <div className="playlist-tracklist">
        {tracks.length === 0 ? (
          <div className="playlist-empty-tracks">
            <p>Esta playlist ainda não tem músicas.</p>
          </div>
        ) : (
          tracks.map((item, index) => {
            const isCurrentlyPlaying =
              playing?.id === item.id &&
              playbackSource?.type === "playlist" &&
              playbackSource?.id === playlistId;
            const isHovered = hoveredTrackId === item.id;
            const isFav = isFavorite(item.id);

            return (
              <div
                key={`${item.id}-${index}`}
                className={`track-row ${isCurrentlyPlaying ? "active" : ""}`}
                onMouseEnter={() => setHoveredTrackId(item.id)}
                onMouseLeave={() => setHoveredTrackId(null)}
                onClick={() =>
                  playTrackInList(tracks, index, {
                    type: "playlist",
                    id: playlistId,
                  })
                }
              >
                {/* Número / Play Icon */}
                <div className="track-number-col">
                  {isHovered || isCurrentlyPlaying ? (
                    <button
                      className="track-play-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        playTrackInList(tracks, index, {
                          type: "playlist",
                          id: playlistId,
                        });
                      }}
                    >
                      <Ph.Play size={16} weight="fill" />
                    </button>
                  ) : (
                    <span className="track-index">{index + 1}</span>
                  )}
                </div>

                {/* Capa miniatura da faixa */}
                <img
                  src={item.coverPath || item.album?.coverPath}
                  alt=""
                  className="track-thumbnail"
                />

                {/* Título e Artista */}
                <div className="track-main-info">
                  <p
                    className={`track-title ${isCurrentlyPlaying ? "highlight" : ""}`}
                  >
                    {item.title}
                  </p>
                  <p className="track-artist">
                    {item.artist.name?.replace(/\//g, ", ")}
                  </p>
                </div>

                {/* Ações da Faixa: Duração (MM:SS), 3 Pontos (...), Coração (<3) */}
                <div className="track-side-actions">
                  {/* Tempo MM:SS */}
                  <span className="track-duration">
                    {formatTrackDuration(item.duration)}
                  </span>

                  {/* 3 Pontos da Faixa */}
                  <DropdownMenu>
                    <DropdownMenu.Trigger>
                      <button className="track-more-btn" title="Mais opções">
                        <Ph.DotsThree size={24} weight="bold" />
                      </button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Content align="right">
                      <DropdownMenu.Item
                        icon={<Ph.Plus size={18} weight="bold" />}
                        onClick={() => handleOpenPlaylistModal([item])}
                      >
                        Adicionar à playlist
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        icon={<Ph.Heart size={18} weight="bold" />}
                        onClick={() => toggleFavorite(item.id)}
                      >
                        {isFav
                          ? "Remover das músicas favoritas"
                          : "Adicionar às músicas favoritas"}
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        icon={<Ph.SkipForward size={18} weight="fill" />}
                        onClick={() => playNext(item)}
                      >
                        Reproduzir a seguir
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        icon={<Ph.Queue size={18} weight="bold" />}
                        onClick={() => addToQueue(item)}
                      >
                        Adicionar à fila
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        icon={<Ph.Trash size={18} weight="bold" />}
                        onClick={() => handleRemoveTrack(item.id)}
                      >
                        Remover desta playlist
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu>

                  {/* Botão de Favorito (Coração) */}
                  <button
                    className={`track-fav-btn ${isFav ? "favorited" : ""}`}
                    title={
                      isFav ? "Remover dos favoritos" : "Salvar nos favoritos"
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(item.id);
                    }}
                  >
                    <Ph.Heart size={24} weight={isFav ? "fill" : "bold"} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modal Adicionar à Playlist */}
      <AddToPlaylistModal
        isOpen={playlistModalOpen}
        onClose={() => {
          setPlaylistModalOpen(false);
          void refetch({ force: true });
        }}
        tracksToAdd={tracksForModal}
      />
    </section>
  );
}
