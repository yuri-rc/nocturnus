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
import {
  CollectionHero,
  IconButton,
  StateView,
  TrackList,
  TrackRow,
} from "../../components/ui";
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
        <StateView variant="loading" title="Carregando músicas curtidas..." />
      </section>
    );
  }

  if (error || !artist) {
    return (
      <section className="playlist-component artist-favorites-screen">
        <StateView variant="error" title={error || "Artista não encontrado."} />
      </section>
    );
  }

  const playbackSrc = { type: "artist" as const, id: artist.id };

  return (
    <section className="playlist-component artist-favorites-screen">
      <CollectionHero>
        <CollectionHero.Cover
          src={artist.coverPath}
          alt={artist.name}
          fallbackIcon={
            <Ph.Heart size={84} weight="fill" style={{ color: "var(--icon-active)" }} />
          }
        />

        <CollectionHero.Body>
          <CollectionHero.Eyebrow>Músicas curtidas</CollectionHero.Eyebrow>
          <CollectionHero.Title>
            <span
              className="artist-favorites-artist-link"
              onClick={() => navigate(`/artists/${artist.id}`)}
              title={`Ir para ${artist.name}`}
            >
              {artist.name}
            </span>
          </CollectionHero.Title>
          <CollectionHero.Meta>
            {tracks.length} {tracks.length === 1 ? "música" : "músicas"} •{" "}
            {formatTotalDuration(totalDurationSeconds)}
          </CollectionHero.Meta>

          <CollectionHero.Actions className="favorites-actions-row">
            <div className="favorites-actions-left">
              <IconButton
                variant="accent"
                size="lg"
                icon={<Ph.Play size={24} weight="fill" />}
                ariaLabel={`Tocar músicas curtidas de ${artist.name}`}
                title={`Tocar músicas curtidas de ${artist.name}`}
                disabled={filteredTracks.filter((t) => Boolean(t.filePath)).length === 0}
                onClick={() =>
                  playAlbum(
                    filteredTracks.filter((t) => Boolean(t.filePath)),
                    false,
                    playbackSrc,
                  )
                }
              />
              <IconButton
                variant="surface"
                size="md"
                icon={<Ph.Shuffle size={24} weight="bold" />}
                ariaLabel="Ordem aleatória"
                title="Ordem aleatória"
                disabled={filteredTracks.filter((t) => Boolean(t.filePath)).length === 0}
                onClick={() =>
                  playAlbum(
                    filteredTracks.filter((t) => Boolean(t.filePath)),
                    true,
                    playbackSrc,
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
          </CollectionHero.Actions>
        </CollectionHero.Body>
      </CollectionHero>

      <hr className="playlist-divider" />

      {tracks.length === 0 ? (
        <StateView
          variant="empty"
          icon={<Ph.Heart size={40} weight="bold" />}
          title={`Você não tem músicas curtidas de ${artist.name}.`}
        />
      ) : filteredTracks.length === 0 ? (
        <StateView
          variant="empty"
          title={`Nenhuma música encontrada para "${filter}".`}
        />
      ) : (
        <TrackList>
          {filteredTracks.map((item, index) => {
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

            const isPlayable = Boolean(item.filePath);
            const playableFiltered = filteredTracks.filter((t) =>
              Boolean(t.filePath),
            );
            const playableIdx = isPlayable
              ? playableFiltered.findIndex((t) => t.id === item.id)
              : -1;
            const isCurrentlyPlaying =
              isPlayable &&
              playing?.id === item.id &&
              playbackSource?.type === "artist" &&
              playbackSource?.id === artist.id;

            return (
              <div key={item.id}>
                {showAlbumHeader && (
                  <TrackList.DiscHeader>{albumSubtitle}</TrackList.DiscHeader>
                )}

                <TrackRow
                  active={isCurrentlyPlaying}
                  playable={isPlayable}
                  onClick={() => {
                    if (isPlayable && playableIdx >= 0) {
                      playTrackInList(playableFiltered, playableIdx, playbackSrc);
                    }
                  }}
                >
                  <TrackRow.Index
                    index={index + 1}
                    active={isCurrentlyPlaying}
                    playable={isPlayable}
                    onPlayClick={() => {
                      if (isPlayable && playableIdx >= 0) {
                        playTrackInList(
                          playableFiltered,
                          playableIdx,
                          playbackSrc,
                        );
                      }
                    }}
                  />
                  <TrackRow.Cover
                    src={item.album?.coverPath || item.coverPath}
                    alt={item.title}
                  />
                  <TrackRow.Main
                    title={item.title}
                    subtitle={albumSubtitle}
                    active={isCurrentlyPlaying}
                  />
                  <TrackRow.Actions>
                    <button
                      className="track-fav-btn favorited"
                      title="Remover dos favoritos"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleUnfavorite(item.id);
                      }}
                    >
                      <Ph.Heart size={20} weight="fill" />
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
                          onClick={() => handleUnfavorite(item.id)}
                        >
                          Remover das músicas favoritas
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
                      </DropdownMenu.Content>
                    </DropdownMenu>
                  </TrackRow.Actions>
                </TrackRow>
              </div>
            );
          })}
        </TrackList>
      )}

      {/* Modal Adicionar à Playlist */}
      <AddToPlaylistModal
        isOpen={playlistModalOpen}
        onClose={() => setPlaylistModalOpen(false)}
        tracksToAdd={tracksForModal}
      />
    </section>
  );
}
