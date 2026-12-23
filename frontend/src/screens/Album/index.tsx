import { useContext, useEffect, useMemo, useState } from "react";
import { Album, Artist } from "../Home";
import "./styles.css";
import * as Ph from "phosphor-react";
import { useParams, useNavigate } from "react-router-dom";
import { PlaylistContext } from "../../context/PlaylistContext";
import {
  deleteAlbum,
  downloadAlbum,
  downloadMissingAlbumTracks,
  downloadTrack,
  getAlbum,
  getAlbumTracks,
  saveAlbum,
  unsaveAlbum,
} from "../../api/client";
import { DropdownMenu } from "../../components/DropdownMenu";
import { AddToPlaylistModal } from "../../components/AddToPlaylistModal";
import {
  CollectionHero,
  TrackList,
  TrackRow,
} from "../../components/ui";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";

export type TrackDownloadStatus =
  | "none"
  | "queued"
  | "downloading"
  | "failed"
  | "completed";

export type Track = {
  id: string;
  title: string;
  filePath: string | null;
  discNumber?: number;
  isDownloaded?: boolean;
  downloadStatus?: TrackDownloadStatus;
  trackNumber: number;
  duration: number;
  fileSize: number | null;
  bitrate: number | null;
  deezerId: string | null;
  isrc: string | null;
  popularity: number | null;
  previewUrl: string | null;
  createdAt: string;
  formattedDuration: string;
  coverPath: string;
  album: Album;
  artist: Artist;
  lyrics: string | null;
};

export function AlbumComponent() {
  const { albumId } = useParams();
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

  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [tracksForModal, setTracksForModal] = useState<Track[]>([]);
  const [isSaved, setIsSaved] = useState(false);
  const [togglingSave, setTogglingSave] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [downloadingAlbum, setDownloadingAlbum] = useState(false);
  const [downloadingTracks, setDownloadingTracks] = useState<Record<string, boolean>>({});
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);

  const queryKey = `album:${albumId ?? ""}`;
  const { data: albumData, refetch } = useCachedQuery<{ album: Album; tracks: Track[] }>({
    key: queryKey,
    domains: ["library"],
    fetcher: async () => {
      const [album, tracks] = await Promise.all([
        getAlbum(albumId!),
        getAlbumTracks(albumId!),
      ]);
      return { album, tracks };
    },
    staleTimeMs: 60_000,
    enabled: Boolean(albumId),
  });

  const album = albumData?.album;
  const tracks = albumData?.tracks ?? [];

  useEffect(() => {
    setIsSaved(Boolean(album?.isSaved));
  }, [album?.isSaved, albumId]);

  const playableTracks = useMemo(
    () => tracks.filter((t) => Boolean(t.filePath)),
    [tracks],
  );

  const availability = useMemo(() => {
    if (album?.availability) return album.availability;
    if (playableTracks.length === 0) return "remote";
    if (playableTracks.length < tracks.length) return "partial";
    return "full";
  }, [album?.availability, playableTracks.length, tracks.length]);

  const hasActiveDownloads = useMemo(
    () =>
      downloadingAlbum ||
      Object.keys(downloadingTracks).length > 0 ||
      tracks.some(
        (t) =>
          t.downloadStatus === "queued" || t.downloadStatus === "downloading",
      ),
    [downloadingAlbum, downloadingTracks, tracks],
  );

  useEffect(() => {
    if (!albumId || !hasActiveDownloads) return;
    const id = window.setInterval(() => {
      void refetch({ force: true }).finally(() => {
        setDownloadingAlbum(false);
      });
    }, 4000);
    return () => window.clearInterval(id);
  }, [albumId, hasActiveDownloads, refetch]);

  const handleDownloadWholeAlbum = async () => {
    if (!albumId || !album || downloadingAlbum) return;
    const targetExtId = album.externalId || album.id;
    setDownloadingAlbum(true);
    try {
      await downloadAlbum(targetExtId);
      await refetch({ force: true });
    } catch {
      // ignore error
    } finally {
      setDownloadingAlbum(false);
    }
  };

  const handleDownloadMissing = async () => {
    if (!albumId || downloadingAlbum) return;
    setDownloadingAlbum(true);
    try {
      await downloadMissingAlbumTracks(albumId);
      await refetch({ force: true });
    } catch {
      // ignore error
    } finally {
      setDownloadingAlbum(false);
    }
  };

  const handleDownloadSingleTrack = async (item: Track) => {
    if (!album || downloadingTracks[item.id]) return;
    setDownloadingTracks((prev) => ({ ...prev, [item.id]: true }));
    try {
      const isExtTrack = item.id.startsWith("ext:");
      await downloadTrack({
        artist: album.artist.name,
        title: item.title,
        album: album.title,
        isrc: item.isrc || undefined,
        duration: item.duration || undefined,
        externalAlbumId: album.externalId || undefined,
        externalId: isExtTrack ? item.id.slice(4) : undefined,
        trackNumber: item.trackNumber || undefined,
        discNumber: item.discNumber || 1,
        year: album.year > 0 ? album.year : undefined,
        albumCoverUrl: album.coverPath || undefined,
      });
      await refetch({ force: true });
    } catch {
      // ignore error
    } finally {
      setDownloadingTracks((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const handleRefreshCatalog = async () => {
    if (!albumId || refreshingCatalog) return;
    setRefreshingCatalog(true);
    try {
      const [freshAlbum, freshTracks] = await Promise.all([
        getAlbum(albumId, { refresh: true }),
        getAlbumTracks(albumId, { refresh: true }),
      ]);
      patchQueryData<{ album: Album; tracks: Track[] }>(queryKey, () => ({
        album: freshAlbum,
        tracks: freshTracks,
      }));
    } catch {
      // ignore error
    } finally {
      setRefreshingCatalog(false);
    }
  };

  const discGroups = useMemo(() => {
    const map = new Map<number, Track[]>();
    for (const t of tracks) {
      const disc = t.discNumber && t.discNumber >= 1 ? t.discNumber : 1;
      const arr = map.get(disc);
      if (arr) arr.push(t);
      else map.set(disc, [t]);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([discNumber, items]) => ({ discNumber, tracks: items }));
  }, [tracks]);

  const hasMultipleDiscs = discGroups.length > 1;

  const handleToggleSaveAlbum = async () => {
    if (!albumId || togglingSave) return;
    const prev = isSaved;
    setIsSaved(!prev);
    setTogglingSave(true);
    setSaveError(null);
    try {
      if (prev) {
        await unsaveAlbum(albumId);
      } else {
        await saveAlbum(albumId);
      }
    } catch {
      setIsSaved(prev);
      setSaveError("Não foi possível atualizar a biblioteca.");
    } finally {
      setTogglingSave(false);
    }
  };

  const handleDeleteAlbum = async () => {
    if (!albumId) return;
    const confirmed = window.confirm(
      "Excluir este álbum fisicamente do servidor? Ele será removido para todos os perfis.",
    );
    if (!confirmed) return;
    try {
      await deleteAlbum(albumId);
      navigate("/albums");
    } catch (err) {
      console.error("Erro ao remover álbum do servidor:", err);
    }
  };

  function formatTotalDuration(tracks: Track[]): string {
    const totalSeconds = Math.floor(
      tracks.reduce((sum, t) => sum + (t.duration || 0), 0),
    );

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const pad = (n: number) => n.toString().padStart(2, "0");

    if (hours > 0) {
      return `${hours}:${pad(minutes)}:${pad(seconds)}`;
    }

    return `${minutes}:${pad(seconds)}`;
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

  if (!album) return null;

  const hasLocalAlbum =
    Boolean(album.localAlbumId) ||
    (Boolean(album.id) &&
      !album.id.startsWith("td:") &&
      !album.id.startsWith("dz:"));
  const canInteractTrack = (t: Track) =>
    Boolean(t.id) && !t.id.startsWith("ext:");
  const isPlayableTrack = (t: Track) => Boolean(t.filePath);
  const localTracks = tracks.filter(canInteractTrack);

  return (
    <section className="album-component">
      <CollectionHero>
        <CollectionHero.Cover src={album.coverPath} alt={album.title} />
        <CollectionHero.Body>
          <CollectionHero.Eyebrow>Álbum</CollectionHero.Eyebrow>
          <CollectionHero.Title>{album.title}</CollectionHero.Title>

          <div
            className={`album-artist-row ${album.artist.id ? "clickable" : ""}`}
            onClick={() => {
              if (album.artist.id) {
                navigate(`/artists/${encodeURIComponent(album.artist.id)}`);
              }
            }}
          >
            {album.artist.coverPath ? (
              <img
                src={album.artist.coverPath}
                alt={album.artist.name}
                className="album-artist-photo"
              />
            ) : (
              <div className="album-artist-placeholder">
                <Ph.User size={20} style={{ color: "var(--icon-muted)" }} />
              </div>
            )}
            <h2>{album.artist.name}</h2>
          </div>

          <CollectionHero.Meta>
            {album.year > 0 && (
              <>
                <span>{album.year}</span>
                <span>•</span>
              </>
            )}
            <span>
              {tracks.length} músicas • {formatTotalDuration(tracks)}
            </span>
          </CollectionHero.Meta>

          <CollectionHero.Actions>
            {availability === "remote" ? (
              <>
                <button
                  type="button"
                  className={`play-album-button ${hasActiveDownloads ? "is-busy" : ""}`.trim()}
                  title={
                    tracks.some((t) => t.downloadStatus === "downloading")
                      ? "Baixando..."
                      : hasActiveDownloads
                        ? "Na fila"
                        : "Baixar no servidor"
                  }
                  disabled={hasActiveDownloads}
                  onClick={handleDownloadWholeAlbum}
                >
                  {tracks.some((t) => t.downloadStatus === "downloading") ? (
                    <Ph.Spinner size={24} weight="bold" className="spin" />
                  ) : hasActiveDownloads ? (
                    <Ph.Clock size={24} weight="bold" />
                  ) : (
                    <Ph.CloudArrowDown size={24} weight="bold" />
                  )}
                </button>
                {hasLocalAlbum && (
                  <button
                    type="button"
                    className={`album-icon-button ${isSaved ? "saved" : ""}`}
                    title={isSaved ? "Remover da biblioteca" : "Salvar na biblioteca"}
                    aria-label={isSaved ? "Remover da biblioteca" : "Salvar na biblioteca"}
                    disabled={togglingSave}
                    onClick={handleToggleSaveAlbum}
                  >
                    {isSaved ? (
                      <Ph.Check size={22} weight="bold" style={{ color: "var(--icon-active)" }} />
                    ) : (
                      <Ph.Plus size={22} weight="bold" style={{ color: "var(--icon-default)" }} />
                    )}
                  </button>
                )}
                {(album.externalId || hasLocalAlbum) && (
                  <DropdownMenu>
                    <DropdownMenu.Trigger>
                      <button className="album-icon-button" title="Mais opções">
                        <Ph.DotsThree size={28} weight="bold" />
                      </button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Content align="left">
                      {hasLocalAlbum && (
                        <DropdownMenu.Item
                          icon={
                            isSaved ? (
                              <Ph.CheckCircle size={18} weight="fill" style={{ color: "var(--icon-active)" }} />
                            ) : (
                              <Ph.PlusCircle size={18} weight="bold" />
                            )
                          }
                          onClick={handleToggleSaveAlbum}
                        >
                          {isSaved ? "Remover da biblioteca" : "Salvar na biblioteca"}
                        </DropdownMenu.Item>
                      )}
                      {localTracks.length > 0 && (
                        <DropdownMenu.Item
                          icon={<Ph.Plus size={18} weight="bold" />}
                          onClick={() => handleOpenPlaylistModal(localTracks)}
                        >
                          Adicionar à playlist
                        </DropdownMenu.Item>
                      )}
                      {album.externalId && (
                        <DropdownMenu.Item
                          icon={<Ph.ArrowsClockwise size={18} weight="bold" />}
                          onClick={handleRefreshCatalog}
                        >
                          {refreshingCatalog ? "Atualizando..." : "Atualizar catálogo"}
                        </DropdownMenu.Item>
                      )}
                      {hasLocalAlbum && (
                        <DropdownMenu.Item
                          icon={<Ph.Trash size={18} weight="bold" />}
                          onClick={handleDeleteAlbum}
                        >
                          Remover do servidor
                        </DropdownMenu.Item>
                      )}
                    </DropdownMenu.Content>
                  </DropdownMenu>
                )}
              </>
            ) : (
              <>
                <button
                  className="play-album-button"
                  title="Tocar álbum"
                  disabled={playableTracks.length === 0}
                  onClick={() =>
                    playAlbum(playableTracks, false, { type: "album", id: albumId })
                  }
                >
                  <Ph.Play size={24} weight="fill" />
                </button>
                <button
                  className="album-icon-button"
                  title="Ordem aleatória"
                  disabled={playableTracks.length === 0}
                  onClick={() =>
                    playAlbum(playableTracks, true, { type: "album", id: albumId })
                  }
                >
                  <Ph.Shuffle size={24} weight="bold" />
                </button>
                <button
                  type="button"
                  className={`album-icon-button ${isSaved ? "saved" : ""}`}
                  title={isSaved ? "Remover da biblioteca" : "Salvar na biblioteca"}
                  aria-label={isSaved ? "Remover da biblioteca" : "Salvar na biblioteca"}
                  disabled={togglingSave}
                  onClick={handleToggleSaveAlbum}
                >
                  {isSaved ? (
                    <Ph.Check size={22} weight="bold" style={{ color: "var(--icon-active)" }} />
                  ) : (
                    <Ph.Plus size={22} weight="bold" style={{ color: "var(--icon-default)" }} />
                  )}
                </button>

                {/* 3 Pontos do Álbum */}
                <DropdownMenu>
                  <DropdownMenu.Trigger>
                    <button className="album-icon-button" title="Mais opções">
                      <Ph.DotsThree size={28} weight="bold" />
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Content align="left">
                    {availability === "partial" && (
                      <DropdownMenu.Item
                        icon={<Ph.CloudArrowDown size={18} weight="bold" />}
                        onClick={handleDownloadMissing}
                      >
                        Baixar músicas restantes no servidor
                      </DropdownMenu.Item>
                    )}
                    <DropdownMenu.Item
                      icon={
                        isSaved ? (
                          <Ph.CheckCircle size={18} weight="fill" style={{ color: "var(--icon-active)" }} />
                        ) : (
                          <Ph.PlusCircle size={18} weight="bold" />
                        )
                      }
                      onClick={handleToggleSaveAlbum}
                    >
                      {isSaved ? "Remover da biblioteca" : "Salvar na biblioteca"}
                    </DropdownMenu.Item>
                    {localTracks.length > 0 && (
                      <DropdownMenu.Item
                        icon={<Ph.Plus size={18} weight="bold" />}
                        onClick={() => handleOpenPlaylistModal(localTracks)}
                      >
                        Adicionar à playlist
                      </DropdownMenu.Item>
                    )}
                    {playableTracks.length > 0 && (
                      <>
                        <DropdownMenu.Item
                          icon={<Ph.SkipForward size={18} weight="fill" />}
                          onClick={() => playNext(playableTracks)}
                        >
                          Reproduzir a seguir
                        </DropdownMenu.Item>
                        <DropdownMenu.Item
                          icon={<Ph.Queue size={18} weight="bold" />}
                          onClick={() => addToQueue(playableTracks)}
                        >
                          Adicionar à fila
                        </DropdownMenu.Item>
                      </>
                    )}
                    {album.externalId && (
                      <DropdownMenu.Item
                        icon={<Ph.ArrowsClockwise size={18} weight="bold" />}
                        onClick={handleRefreshCatalog}
                      >
                        {refreshingCatalog ? "Atualizando..." : "Atualizar catálogo"}
                      </DropdownMenu.Item>
                    )}
                    <DropdownMenu.Item
                      icon={<Ph.Trash size={18} weight="bold" />}
                      onClick={handleDeleteAlbum}
                    >
                      Remover do servidor
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu>
              </>
            )}
          </CollectionHero.Actions>
          {saveError && <p className="album-save-error">{saveError}</p>}
        </CollectionHero.Body>
      </CollectionHero>

      <hr className="album-divider" />

      <TrackList>
        {discGroups.map((group) => (
          <div key={group.discNumber} className="album-disc-group">
            {hasMultipleDiscs && (
              <TrackList.DiscHeader>
                <Ph.Disc size={16} weight="bold" />
                <span>Disco {group.discNumber}</span>
              </TrackList.DiscHeader>
            )}
            {group.tracks.map((item, index) => {
              const isPlayable = isPlayableTrack(item);
              const canInteract = canInteractTrack(item);
              const isCurrentlyPlaying =
                isPlayable &&
                playing?.id === item.id &&
                playbackSource?.type === "album" &&
                playbackSource?.id === albumId;
              const isFav = canInteract && isFavorite(item.id);
              const playableIdx = isPlayable
                ? playableTracks.findIndex((t) => t.id === item.id)
                : -1;

              return (
                <TrackRow
                  key={item.id}
                  active={isCurrentlyPlaying}
                  playable={isPlayable}
                  onClick={() => {
                    if (isPlayable && playableIdx >= 0) {
                      playTrackInList(playableTracks, playableIdx, {
                        type: "album",
                        id: albumId,
                      });
                    }
                  }}
                >
                  <TrackRow.Index
                    index={item.trackNumber || index + 1}
                    active={isCurrentlyPlaying}
                    playable={isPlayable}
                    onPlayClick={() => {
                      if (playableIdx >= 0) {
                        playTrackInList(playableTracks, playableIdx, {
                          type: "album",
                          id: albumId,
                        });
                      }
                    }}
                  />
                  <TrackRow.Main
                    title={item.title}
                    subtitle={item.artist.name?.replace(/\//g, ", ")}
                    active={isCurrentlyPlaying}
                  />
                  <TrackRow.Actions>
                    {canInteract ? (
                      <button
                        className={`track-fav-btn ${isFav ? "favorited" : ""}`}
                        title={
                          isFav
                            ? "Remover dos favoritos"
                            : "Salvar nos favoritos"
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(item.id);
                        }}
                      >
                        <Ph.Heart
                          size={20}
                          weight={isFav ? "fill" : "bold"}
                        />
                      </button>
                    ) : null}
                  </TrackRow.Actions>
                  <TrackRow.Meta>
                    {formatTrackDuration(item.duration)}
                  </TrackRow.Meta>
                  <TrackRow.Actions>
                    {!isPlayable && (
                      <button
                        type="button"
                        className="track-server-download-btn"
                        disabled={
                          Boolean(downloadingTracks[item.id]) ||
                          item.downloadStatus === "queued" ||
                          item.downloadStatus === "downloading"
                        }
                        title={
                          item.downloadStatus === "downloading"
                            ? "Baixando no servidor..."
                            : item.downloadStatus === "queued"
                              ? "Na fila de download"
                              : "Baixar no servidor"
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDownloadSingleTrack(item);
                        }}
                      >
                        {downloadingTracks[item.id] ? (
                          <Ph.CircleNotch
                            size={18}
                            weight="bold"
                            className="nocturnus-spin"
                          />
                        ) : item.downloadStatus === "downloading" ? (
                          <Ph.Spinner
                            size={18}
                            weight="bold"
                            className="nocturnus-spin"
                          />
                        ) : item.downloadStatus === "queued" ? (
                          <Ph.Clock size={18} weight="bold" />
                        ) : (
                          <Ph.CloudArrowDown size={18} weight="bold" />
                        )}
                      </button>
                    )}
                    {canInteract && (
                      <DropdownMenu>
                        <DropdownMenu.Trigger>
                          <button
                            className="track-more-btn"
                            title="Mais opções"
                          >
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
                        </DropdownMenu.Content>
                      </DropdownMenu>
                    )}
                  </TrackRow.Actions>
                </TrackRow>
              );
            })}
          </div>
        ))}
      </TrackList>

      {/* Modal Adicionar à Playlist (Figma Node 190:663 / Group 69) */}
      <AddToPlaylistModal
        isOpen={playlistModalOpen}
        onClose={() => setPlaylistModalOpen(false)}
        tracksToAdd={tracksForModal}
      />
    </section>
  );
}
