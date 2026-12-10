import { useContext, useEffect, useMemo, useState } from "react";
import * as Ph from "phosphor-react";
import { getFavorites } from "../../api/client";
import { PlaylistContext } from "../../context/PlaylistContext";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import { Track } from "../Album";
import { DropdownMenu } from "../../components/DropdownMenu";
import { AddToPlaylistModal } from "../../components/AddToPlaylistModal";
import { TrackFilterInput } from "../../components/TrackFilterInput";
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

export function Favorites() {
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

  const queryKey = `favorites:${activeProfile?.id ?? "anon"}`;
  const { data: tracks = [], isInitialLoading: loading } = useCachedQuery<
    Track[]
  >({
    key: queryKey,
    domains: ["favorites", "library"],
    fetcher: getFavorites,
    staleTimeMs: 45_000,
    enabled: Boolean(activeProfile),
  });

  // Mantém a lista sincronizada se o usuário desfavoritar externamente (ex.: Player/Fila)
  useEffect(() => {
    if (loading) return;
    patchQueryData<Track[]>(queryKey, (prev) => {
      const next = prev.filter((t) => favoriteIds.has(t.id));
      return next.length === prev.length ? prev : next;
    });
  }, [favoriteIds, loading, queryKey]);

  const filteredTracks = useMemo(() => {
    const term = filter.trim().toLowerCase();
    if (!term) return tracks;
    return tracks.filter((t) => {
      const title = t.title?.toLowerCase() ?? "";
      const artist = t.artist?.name?.toLowerCase() ?? "";
      const album = t.album?.title?.toLowerCase() ?? "";
      return (
        title.includes(term) || artist.includes(term) || album.includes(term)
      );
    });
  }, [tracks, filter]);

  const totalDurationSeconds = useMemo(
    () => tracks.reduce((sum, t) => sum + (t.duration || 0), 0),
    [tracks],
  );

  const handleUnfavorite = async (trackId: string) => {
    patchQueryData<Track[]>(queryKey, (prev) =>
      prev.filter((t) => t.id !== trackId),
    );
    await toggleFavorite(trackId);
  };

  const handleOpenPlaylistModal = (items: Track[]) => {
    setTracksForModal(items);
    setPlaylistModalOpen(true);
  };

  return (
    <section className="playlist-component">
      {/* Header das Favoritas */}
      <div className="playlist-header-area">
        <div className="favorites-header-cover">
          <Ph.Heart size={96} weight="fill" />
        </div>

        <div className="playlist-header-info">
          <p className="playlist-type-badge">Biblioteca</p>
          <h1 className="playlist-title">Músicas favoritas</h1>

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
                title="Tocar músicas favoritas"
                disabled={filteredTracks.length === 0}
                onClick={() =>
                  playAlbum(filteredTracks, false, { type: "favorites" })
                }
              >
                <Ph.Play size={24} weight="fill" />
              </button>
              <button
                className="playlist-icon-button"
                title="Ordem aleatória"
                disabled={filteredTracks.length === 0}
                onClick={() =>
                  playAlbum(filteredTracks, true, { type: "favorites" })
                }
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
                </DropdownMenu.Content>
              </DropdownMenu>
            </div>

            <TrackFilterInput
              value={filter}
              onChange={setFilter}
              placeholder="Filtrar favoritas..."
            />
          </div>
        </div>
      </div>

      <hr className="playlist-divider" />

      {/* Lista de Faixas */}
      <div className="playlist-tracklist">
        {loading ? (
          <div className="playlist-empty-tracks">
            <p>Carregando músicas favoritas...</p>
          </div>
        ) : tracks.length === 0 ? (
          <div className="playlist-empty-tracks">
            <p>Você ainda não favoritou nenhuma música.</p>
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="playlist-empty-tracks">
            <p>Nenhuma música encontrada para "{filter}".</p>
          </div>
        ) : (
          filteredTracks.map((item, index) => {
            const isCurrentlyPlaying =
              playing?.id === item.id &&
              playbackSource?.type === "favorites";
            const isHovered = hoveredTrackId === item.id;

            return (
              <div
                key={item.id}
                className={`track-row ${isCurrentlyPlaying ? "active" : ""}`}
                onMouseEnter={() => setHoveredTrackId(item.id)}
                onMouseLeave={() => setHoveredTrackId(null)}
                onClick={() =>
                  playTrackInList(filteredTracks, index, { type: "favorites" })
                }
              >
                {/* Número / Play Icon */}
                <div className="track-number-col">
                  {isHovered || isCurrentlyPlaying ? (
                    <button
                      className="track-play-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        playTrackInList(filteredTracks, index, {
                          type: "favorites",
                        });
                      }}
                    >
                      <Ph.Play size={16} weight="fill" />
                    </button>
                  ) : (
                    <span className="track-index">{index + 1}</span>
                  )}
                </div>

                {/* Capa miniatura do álbum/faixa */}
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
