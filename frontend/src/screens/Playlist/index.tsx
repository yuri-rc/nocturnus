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
import {
  CollectionHero,
  IconButton,
  StateView,
  TrackList,
  TrackRow,
} from "../../components/ui";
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
      <CollectionHero>
        {renderPlaylistCover()}

        <CollectionHero.Body>
          <CollectionHero.Eyebrow>Playlist</CollectionHero.Eyebrow>
          <CollectionHero.Title>{playlist.name}</CollectionHero.Title>

          {playlist.description && (
            <p className="playlist-description-text">{playlist.description}</p>
          )}

          <CollectionHero.Meta>
            {tracks.length} músicas •{" "}
            {formatTotalDuration(playlist.totalDurationSeconds)}
            {sharedLabel ? ` • ${sharedLabel}` : ""}
          </CollectionHero.Meta>

          <CollectionHero.Actions>
            <IconButton
              variant="accent"
              size="lg"
              icon={<Ph.Play size={24} weight="fill" />}
              ariaLabel="Tocar playlist"
              title="Tocar playlist"
              disabled={tracks.filter((t) => Boolean(t.filePath)).length === 0}
              onClick={() =>
                playAlbum(
                  tracks.filter((t) => Boolean(t.filePath)),
                  false,
                  { type: "playlist", id: playlistId },
                )
              }
            />
            <IconButton
              variant="surface"
              size="md"
              icon={<Ph.Shuffle size={24} weight="bold" />}
              ariaLabel="Ordem aleatória"
              title="Ordem aleatória"
              disabled={tracks.filter((t) => Boolean(t.filePath)).length === 0}
              onClick={() =>
                playAlbum(
                  tracks.filter((t) => Boolean(t.filePath)),
                  true,
                  { type: "playlist", id: playlistId },
                )
              }
            />

            <DropdownMenu>
              <DropdownMenu.Trigger>
                <IconButton
                  variant="surface"
                  size="md"
                  icon={<Ph.DotsThree size={28} weight="bold" />}
                  ariaLabel="Mais opções"
                  title="Mais opções"
                />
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
          </CollectionHero.Actions>
        </CollectionHero.Body>
      </CollectionHero>

      <hr className="playlist-divider" />

      {tracks.length === 0 ? (
        <StateView
          variant="empty"
          icon={<Ph.Playlist size={40} weight="bold" />}
          title="Esta playlist ainda não tem músicas."
        />
      ) : (
        <TrackList>
          {tracks.map((item, index) => {
            const isPlayable = Boolean(item.filePath);
            const playableTracks = tracks.filter((t) => Boolean(t.filePath));
            const playableIdx = isPlayable
              ? playableTracks.findIndex((t) => t.id === item.id)
              : -1;
            const isCurrentlyPlaying =
              isPlayable &&
              playing?.id === item.id &&
              playbackSource?.type === "playlist" &&
              playbackSource?.id === playlistId;
            const isFav = isFavorite(item.id);

            return (
              <TrackRow
                key={`${item.id}-${index}`}
                active={isCurrentlyPlaying}
                playable={isPlayable}
                onClick={() => {
                  if (isPlayable && playableIdx >= 0) {
                    playTrackInList(playableTracks, playableIdx, {
                      type: "playlist",
                      id: playlistId,
                    });
                  }
                }}
              >
                <TrackRow.Index
                  index={index + 1}
                  active={isCurrentlyPlaying}
                  playable={isPlayable}
                  onPlayClick={() => {
                    if (isPlayable && playableIdx >= 0) {
                      playTrackInList(playableTracks, playableIdx, {
                        type: "playlist",
                        id: playlistId,
                      });
                    }
                  }}
                />
                <TrackRow.Cover
                  src={item.coverPath || item.album?.coverPath}
                  alt={item.title}
                />
                <TrackRow.Main
                  title={item.title}
                  subtitle={item.artist.name?.replace(/\//g, ", ")}
                  active={isCurrentlyPlaying}
                />
                <TrackRow.Actions>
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
                    <Ph.Heart size={20} weight={isFav ? "fill" : "bold"} />
                  </button>
                </TrackRow.Actions>
                <TrackRow.Meta>
                  {formatTrackDuration(item.duration)}
                </TrackRow.Meta>
                <TrackRow.Actions>
                  <DropdownMenu>
                    <DropdownMenu.Trigger>
                      <button className="track-more-btn" title="Mais opções">
                        <Ph.DotsThree size={20} weight="bold" />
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
                      {isPlayable && (
                        <>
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
                        </>
                      )}
                      <DropdownMenu.Item
                        icon={<Ph.Trash size={18} weight="bold" />}
                        onClick={() => handleRemoveTrack(item.id)}
                      >
                        Remover desta playlist
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu>
                </TrackRow.Actions>
              </TrackRow>
            );
          })}
        </TrackList>
      )}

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
