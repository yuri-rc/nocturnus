import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as Ph from "phosphor-react";
import { getArtistFavorites } from "../../api/client";
import { PlaylistContext } from "../../context/PlaylistContext";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import { Track } from "../Album";
import { Artist } from "../Home";
import { DropdownMenu } from "../../components/DropdownMenu";
import { AddToPlaylistModal } from "../../components/AddToPlaylistModal";
import { TrackFilterInput } from "../../components/TrackFilterInput";
import "../Favorites/styles.css";
import "./styles.css";

function formatTotalDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainderSeconds = Math.floor(seconds % 60);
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

export function ArtistFavorites() {
  const { artistId } = useParams();
  const navigate = useNavigate();

  const {
    playAlbum,
    playTrackInList,
    addToQueue,
    playNext,
    playing,
    playbackSource,
    toggleFavorite,
    favoriteIds,
  } = useContext(PlaylistContext);

  const { activeProfile } = useContext(ProfileContext);

  const [filter, setFilter] = useState("");
  const [hoveredTrackId, setHoveredTrackId] = useState<string | null>(null);

  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [tracksForModal, setTracksForModal] = useState<Track[]>([]);

  const prevFavoriteIdsRef = useRef<Set<string> | null>(null);

  const queryKey = `artist-favorites:${activeProfile?.id ?? "anon"}:${artistId ?? ""}`;
  const {
    data: artistFavData,
    isInitialLoading: loading,
    error: queryError,
    refetch,
  } = useCachedQuery<{ artist: Artist; tracks: Track[] }>({
    key: queryKey,
    domains: ["favorites", "library"],
    fetcher: () => getArtistFavorites(artistId!),
    staleTimeMs: 45_000,
    enabled: Boolean(artistId && activeProfile),
  });

  const artist = artistFavData?.artist ?? null;
  const tracks = artistFavData?.tracks ?? [];
  const error = queryError ? "Artista não encontrado." : null;

  useEffect(() => {
    prevFavoriteIdsRef.current = null;
  }, [queryKey]);

  // Mantém a lista sincronizada se o usuário curtir/descurtir externamente (ex.: Player/Fila)
  useEffect(() => {
    if (loading) return;
    const prev = prevFavoriteIdsRef.current;
    prevFavoriteIdsRef.current = favoriteIds;
    if (!prev) return;

    patchQueryData<{ artist: Artist; tracks: Track[] }>(queryKey, (current) => ({
      ...current,
      tracks: current.tracks.filter((t) => favoriteIds.has(t.id)),
    }));

    let hasNewFavorite = false;
    favoriteIds.forEach((id) => {
      if (!prev.has(id)) hasNewFavorite = true;
    });
    if (hasNewFavorite) {
      void refetch({ force: true });
    }
  }, [favoriteIds, loading, queryKey, refetch]);

  const filteredTracks = useMemo(() => {
    const term = filter.trim().toLowerCase();
    if (!term) return tracks;
    return tracks.filter((t) => {
      const title = t.title?.toLowerCase() ?? "";
      const album = t.album?.title?.toLowerCase() ?? "";
      return title.includes(term) || album.includes(term);
    });
  }, [tracks, filter]);

  const totalDurationSeconds = useMemo(
    () => tracks.reduce((sum, t) => sum + (t.duration || 0), 0),
    [tracks],
  );

  const handleUnfavorite = async (trackId: string) => {
    patchQueryData<{ artist: Artist; tracks: Track[] }>(queryKey, (prev) => ({
      ...prev,
      tracks: prev.tracks.filter((t) => t.id !== trackId),
    }));
    await toggleFavorite(trackId);
  };

  const handleOpenPlaylistModal = (items: Track[]) => {
    setTracksForModal(items);
    setPlaylistModalOpen(true);
  };

  if (loading) {
    return (
      <section className="playlist-component artist-favorites-screen">
        <div className="playlist-empty-tracks">
          <p>Carregando músicas curtidas...</p>
        </div>
      </section>
    );
  }

  if (error || !artist) {
    return (
      <section className="playlist-component artist-favorites-screen">
        <div className="playlist-empty-tracks">
          <p>{error || "Artista não encontrado."}</p>
          {artistId && (
            <button
              type="button"
              className="artist-favorites-back-btn"
              onClick={() => navigate(`/artists/${artistId}`)}
            >
              Voltar ao artista
            </button>
          )}
        </div>
      </section>
    );
  }

  const playbackSrc = { type: "artist" as const, id: artist.id };

  return (
    <section className="playlist-component artist-favorites-screen">
      {/* Header das Curtidas do Artista */}
      <div className="playlist-header-area">
        <div className="artist-favorites-cover-wrap">
          {artist.coverPath ? (
            <>
              <img
                src={artist.coverPath}
                alt={artist.name}
                className="artist-favorites-cover-img"
              />
              <span className="artist-favorites-heart-badge" aria-hidden="true">
                <Ph.Heart size={18} weight="fill" color="#fd59ca" />
              </span>
            </>
          ) : (
            <div className="artist-favorites-cover-fallback">
              <Ph.Heart size={84} weight="fill" color="#fd59ca" />
            </div>
          )}
        </div>

        <div className="playlist-header-info">
          <p className="playlist-type-badge">Músicas curtidas</p>
          <h1
            className="playlist-title artist-favorites-artist-link"
            onClick={() => navigate(`/artists/${artist.id}`)}
            title={`Ir para ${artist.name}`}
          >
            {artist.name}
          </h1>

          <div className="playlist-meta-row">
            <p>
              {tracks.length} {tracks.length === 1 ? "música" : "músicas"} •{" "}
              {formatTotalDuration(totalDurationSeconds)}
            </p>
          </div>

          <div className="playlist-actions-row favorites-actions-row">
            <div className="favorites-actions-left">
              <button
                className="play-playlist-button"
                title={`Tocar músicas curtidas de ${artist.name}`}
                disabled={filteredTracks.length === 0}
                onClick={() => playAlbum(filteredTracks, false, playbackSrc)}
              >
                <Ph.Play size={24} weight="fill" />
              </button>
              <button
                className="playlist-icon-button"
                title="Ordem aleatória"
                disabled={filteredTracks.length === 0}
                onClick={() => playAlbum(filteredTracks, true, playbackSrc)}
              >
                <Ph.Shuffle size={24} weight="bold" />
              </button>

              <DropdownMenu>
                <DropdownMenu.Trigger>
                  <button className="playlist-icon-button" title="Mais opções">
                    <Ph.DotsThree size={28} weight="bold" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="left">
                  <DropdownMenu.Item
                    icon={<Ph.SkipForward size={18} weight="fill" />}
                    onClick={() => playNext(filteredTracks)}
                    disabled={filteredTracks.length === 0}
                  >
                    Reproduzir a seguir
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    icon={<Ph.Queue size={18} weight="bold" />}
                    onClick={() => addToQueue(filteredTracks)}
                    disabled={filteredTracks.length === 0}
                  >
                    Adicionar à fila
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    icon={<Ph.Plus size={18} weight="bold" />}
                    onClick={() => handleOpenPlaylistModal(filteredTracks)}
                    disabled={filteredTracks.length === 0}
                  >
                    Adicionar à playlist
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu>
            </div>

            <TrackFilterInput
              value={filter}
              onChange={setFilter}
              placeholder="Filtrar músicas..."
            />
          </div>
        </div>
      </div>

      <hr className="playlist-divider" />

      {/* Lista de Faixas Ordenada por Álbum */}
      <div className="playlist-tracklist">
        {tracks.length === 0 ? (
          <div className="playlist-empty-tracks">
            <p>Você não tem músicas curtidas de {artist.name}.</p>
            <button
              type="button"
              className="artist-favorites-back-btn"
              onClick={() => navigate(`/artists/${artist.id}`)}
            >
              Voltar ao artista
            </button>
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="playlist-empty-tracks">
            <p>Nenhuma música encontrada para "{filter}".</p>
          </div>
        ) : (
          filteredTracks.map((item, index) => {
            const prevItem = index > 0 ? filteredTracks[index - 1] : null;
            const currentAlbumKey = item.album?.id || item.album?.title || "";
            const prevAlbumKey = prevItem
              ? prevItem.album?.id || prevItem.album?.title || ""
              : null;
            const showAlbumHeader = index === 0 || currentAlbumKey !== prevAlbumKey;
            const albumYear = item.album?.year && item.album.year > 0 ? item.album.year : null;
            const albumSubtitle = albumYear
              ? `${item.album?.title || "Álbum"} • ${albumYear}`
              : item.album?.title || "Álbum";

            const isCurrentlyPlaying =
              playing?.id === item.id &&
              playbackSource?.type === "artist" &&
              playbackSource?.id === artist.id;
            const isHovered = hoveredTrackId === item.id;

            return (
              <div key={item.id}>
                {showAlbumHeader && (
                  <div className="artist-favorites-album-divider">
                    <span>{albumSubtitle}</span>
                  </div>
                )}

                <div
                  className={`track-row ${isCurrentlyPlaying ? "active" : ""}`}
                  onMouseEnter={() => setHoveredTrackId(item.id)}
                  onMouseLeave={() => setHoveredTrackId(null)}
                  onClick={() => playTrackInList(filteredTracks, index, playbackSrc)}
                >
                  {/* Número / Play Icon */}
                  <div className="track-number-col">
                    {isHovered || isCurrentlyPlaying ? (
                      <button
                        className="track-play-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          playTrackInList(filteredTracks, index, playbackSrc);
                        }}
                      >
                        <Ph.Play size={16} weight="fill" />
                      </button>
                    ) : (
                      <span className="track-index">{index + 1}</span>
                    )}
                  </div>

                  {/* Capa miniatura do álbum */}
                  <img
                    src={item.album?.coverPath || item.coverPath}
                    alt=""
                    className="track-thumbnail"
                  />

                  {/* Título e Álbum */}
                  <div className="track-main-info">
                    <p
                      className={`track-title ${isCurrentlyPlaying ? "highlight" : ""}`}
                    >
                      {item.title}
                    </p>
                    <p className="track-artist">{albumSubtitle}</p>
                  </div>

                  {/* Ações da Faixa */}
                  <div className="track-side-actions">
                    <span className="track-duration">
                      {formatTrackDuration(item.duration)}
                    </span>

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
                          onClick={() => handleUnfavorite(item.id)}
                        >
                          Remover das músicas favoritas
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
                      </DropdownMenu.Content>
                    </DropdownMenu>

                    <button
                      className="track-fav-btn favorited"
                      title="Remover dos favoritos"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleUnfavorite(item.id);
                      }}
                    >
                      <Ph.Heart size={24} weight="fill" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modal Adicionar à Playlist */}
      <AddToPlaylistModal
        isOpen={playlistModalOpen}
        onClose={() => setPlaylistModalOpen(false)}
        tracksToAdd={tracksForModal}
      />
    </section>
  );
}
