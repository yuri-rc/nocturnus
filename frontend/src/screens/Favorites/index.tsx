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
import {
  CollectionHero,
  IconButton,
  StateView,
  TrackList,
  TrackRow,
} from "../../components/ui";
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
      <CollectionHero>
        <CollectionHero.Cover
          fallbackIcon={<Ph.Heart size={96} weight="fill" />}
          className="favorites-header-cover"
        />

        <CollectionHero.Body>
          <CollectionHero.Eyebrow>Biblioteca</CollectionHero.Eyebrow>
          <CollectionHero.Title>Músicas favoritas</CollectionHero.Title>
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
                ariaLabel="Tocar músicas favoritas"
                title="Tocar músicas favoritas"
                disabled={filteredTracks.filter((t) => Boolean(t.filePath)).length === 0}
                onClick={() =>
                  playAlbum(
                    filteredTracks.filter((t) => Boolean(t.filePath)),
                    false,
                    { type: "favorites" },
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
                    { type: "favorites" },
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
                </DropdownMenu.Content>
              </DropdownMenu>
            </div>

            <TrackFilterInput
              value={filter}
              onChange={setFilter}
              placeholder="Filtrar favoritas..."
            />
          </CollectionHero.Actions>
        </CollectionHero.Body>
      </CollectionHero>

      <hr className="playlist-divider" />

      {loading ? (
        <StateView variant="loading" title="Carregando músicas favoritas..." />
      ) : tracks.length === 0 ? (
        <StateView
          variant="empty"
          icon={<Ph.Heart size={40} weight="bold" />}
          title="Você ainda não favoritou nenhuma música."
        />
      ) : filteredTracks.length === 0 ? (
        <StateView
          variant="empty"
          title={`Nenhuma música encontrada para "${filter}".`}
        />
      ) : (
        <TrackList>
          {filteredTracks.map((item, index) => {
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
              playbackSource?.type === "favorites";

            return (
              <TrackRow
                key={item.id}
                active={isCurrentlyPlaying}
                playable={isPlayable}
                onClick={() => {
                  if (isPlayable && playableIdx >= 0) {
                    playTrackInList(playableFiltered, playableIdx, {
                      type: "favorites",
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
                      playTrackInList(playableFiltered, playableIdx, {
                        type: "favorites",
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
