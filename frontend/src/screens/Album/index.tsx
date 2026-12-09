import { useContext, useEffect, useMemo, useState } from "react";
import { Album, Artist } from "../Home";
import "./styles.css";
import * as Ph from "phosphor-react";
import { useParams, useNavigate } from "react-router-dom";
import { PlaylistContext } from "../../context/PlaylistContext";
import {
  deleteAlbum,
  downloadLibraryTrack,
  getAlbum,
  getAlbumTracks,
} from "../../api/client";
import { DropdownMenu } from "../../components/DropdownMenu";
import { AddToPlaylistModal } from "../../components/AddToPlaylistModal";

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
  spotifyId: string | null;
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
    playing,
    playbackSource,
    toggleFavorite,
    isFavorite,
  } = useContext(PlaylistContext);

  const [album, setAlbum] = useState<Album>();
  const [tracks, setTracks] = useState<Track[]>([]);
  const [hoveredTrackId, setHoveredTrackId] = useState<string | null>(null);
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [tracksForModal, setTracksForModal] = useState<Track[]>([]);
  const [submittingTrackIds, setSubmittingTrackIds] = useState<
    Record<string, boolean>
  >({});

  const playableTracks = useMemo(
    () => tracks.filter((t) => Boolean(t.filePath)),
    [tracks],
  );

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

  const hasActiveDownloads = useMemo(
    () =>
      tracks.some(
        (t) =>
          !t.filePath &&
          (Boolean(submittingTrackIds[t.id]) ||
            t.downloadStatus === "queued" ||
            t.downloadStatus === "downloading"),
      ),
    [tracks, submittingTrackIds],
  );

  const handleFetchAlbum = async () => {
    const album = await getAlbum(albumId as string);
    setAlbum(album);
  };

  const handleFetchItems = async () => {
    const tracks = await getAlbumTracks(albumId as string);
    setTracks(tracks);
  };

  const handleDownloadTrack = async (track: Track) => {
    if (track.filePath || submittingTrackIds[track.id]) return;
    setSubmittingTrackIds((prev) => ({ ...prev, [track.id]: true }));
    try {
      await downloadLibraryTrack(track.id);
      await handleFetchItems();
    } catch (err) {
      console.error("Erro ao enfileirar download da faixa:", err);
    } finally {
      setSubmittingTrackIds((prev) => ({ ...prev, [track.id]: false }));
    }
  };

  const handleDeleteAlbum = async () => {
    if (!albumId) return;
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

  useEffect(() => {
    handleFetchAlbum();
    handleFetchItems();
  }, [albumId]);

  useEffect(() => {
    if (!hasActiveDownloads || !albumId) return;
    const timer = setInterval(() => {
      handleFetchItems().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [hasActiveDownloads, albumId]);

  if (!album) return null;

  return (
    <section className="album-component">
      {/* Header do Álbum */}
      <div className="album-header">
        <img
          src={album.coverPath}
          alt={album.title}
          className="album-cover-img"
        />
        <div className="album-header-info">
          <p className="album-type-badge">Álbum</p>
          <h1 className="album-title">{album.title}</h1>

          <div className="album-artist-row">
            {album.artist.coverPath ? (
              <img
                src={album.artist.coverPath}
                alt={album.artist.name}
                className="album-artist-photo"
              />
            ) : (
              <div className="album-artist-placeholder">
                <Ph.User size={20} color="#888" />
              </div>
            )}
            <h2>{album.artist.name}</h2>
          </div>

          <div className="album-meta-row">
            {album.year > 0 && (
              <>
                <p>{album.year}</p>
                <div className="album-dot" />
              </>
            )}
            <p>
              {tracks.length} músicas • {formatTotalDuration(tracks)}
            </p>
          </div>

          <div className="album-actions-row">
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

            {/* 3 Pontos do Álbum */}
            <DropdownMenu>
              <DropdownMenu.Trigger>
                <button className="album-icon-button" title="Mais opções">
                  <Ph.DotsThree size={28} weight="bold" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content align="left">
                {playableTracks.length > 0 && (
                  <>
                    <DropdownMenu.Item
                      icon={<Ph.Plus size={18} weight="bold" />}
                      onClick={() => handleOpenPlaylistModal(playableTracks)}
                    >
                      Adicionar à playlist
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      icon={<Ph.Queue size={18} weight="bold" />}
                      onClick={() => addToQueue(playableTracks)}
                    >
                      Adicionar à fila
                    </DropdownMenu.Item>
                  </>
                )}
                <DropdownMenu.Item
                  icon={<Ph.Trash size={18} weight="bold" />}
                  onClick={handleDeleteAlbum}
                >
                  Remover do servidor
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu>
          </div>
        </div>
      </div>

      <hr className="album-divider" />

      {/* Lista de Faixas */}
      <div className="album-tracklist">
        {discGroups.map((group) => (
          <div key={group.discNumber} className="album-disc-group">
            {hasMultipleDiscs && (
              <div className="album-disc-header">
                <Ph.Disc size={16} weight="bold" />
                <span>Disco {group.discNumber}</span>
              </div>
            )}
            {group.tracks.map((item, index) => {
              const isPlayable = Boolean(item.filePath);
              const effectiveStatus = submittingTrackIds[item.id]
                ? "queued"
                : item.downloadStatus || (isPlayable ? "completed" : "none");
              const isBusy =
                effectiveStatus === "queued" ||
                effectiveStatus === "downloading";
              const isFailed = effectiveStatus === "failed";
              const isCurrentlyPlaying =
                isPlayable &&
                playing?.id === item.id &&
                playbackSource?.type === "album" &&
                playbackSource?.id === albumId;
              const isHovered = isPlayable && hoveredTrackId === item.id;
              const isFav = isFavorite(item.id);
              const playableIdx = isPlayable
                ? playableTracks.findIndex((t) => t.id === item.id)
                : -1;

              return (
                <div
                  key={item.id}
                  className={`track-row ${isCurrentlyPlaying ? "active" : ""} ${!isPlayable ? "track-row-unplayable" : ""}`}
                  onMouseEnter={() => {
                    if (isPlayable) setHoveredTrackId(item.id);
                  }}
                  onMouseLeave={() => setHoveredTrackId(null)}
                  onClick={() => {
                    if (isPlayable && playableIdx >= 0) {
                      playTrackInList(playableTracks, playableIdx, {
                        type: "album",
                        id: albumId,
                      });
                    }
                  }}
                >
                  {/* Número / Play Icon */}
                  <div
                    className={`track-number-col ${!isPlayable ? "track-muted" : ""}`}
                  >
                    {isPlayable && (isHovered || isCurrentlyPlaying) ? (
                      <button
                        className="track-play-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (playableIdx >= 0) {
                            playTrackInList(playableTracks, playableIdx, {
                              type: "album",
                              id: albumId,
                            });
                          }
                        }}
                      >
                        <Ph.Play size={16} weight="fill" />
                      </button>
                    ) : (
                      <span className="track-index">
                        {item.trackNumber || index + 1}
                      </span>
                    )}
                  </div>

                  {/* Título e Artista */}
                  <div
                    className={`track-main-info ${!isPlayable ? "track-muted" : ""}`}
                  >
                    <p
                      className={`track-title ${isCurrentlyPlaying ? "highlight" : ""}`}
                    >
                      {item.title}
                    </p>
                    <p className="track-artist">
                      {item.artist.name?.replace(/\//g, ", ")}
                    </p>
                  </div>

                  {/* Ações da Faixa */}
                  <div className="track-side-actions">
                    <span
                      className={`track-duration ${!isPlayable ? "track-muted" : ""}`}
                    >
                      {formatTrackDuration(item.duration)}
                    </span>

                    {!isPlayable ? (
                      <>
                        <button
                          className="track-server-download-btn"
                          disabled={isBusy}
                          title={
                            isBusy
                              ? "Baixando no servidor..."
                              : isFailed
                                ? "Tentar baixar novamente"
                                : "Baixar no servidor"
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownloadTrack(item);
                          }}
                        >
                          {isBusy ? (
                            <Ph.Clock size={20} weight="bold" color="#888888" />
                          ) : isFailed ? (
                            <Ph.WarningCircle
                              size={20}
                              weight="bold"
                              color="#888888"
                            />
                          ) : (
                            <Ph.DownloadSimple size={20} weight="bold" />
                          )}
                        </button>

                        <DropdownMenu>
                          <DropdownMenu.Trigger>
                            <button
                              className="track-more-btn"
                              title="Mais opções"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Ph.DotsThree size={24} weight="bold" />
                            </button>
                          </DropdownMenu.Trigger>
                          <DropdownMenu.Content align="right">
                            <DropdownMenu.Item
                              icon={<Ph.DownloadSimple size={18} weight="bold" />}
                              disabled={isBusy}
                              onClick={() => handleDownloadTrack(item)}
                            >
                              {isBusy
                                ? "Baixando..."
                                : isFailed
                                  ? "Tentar baixar novamente"
                                  : "Baixar no servidor"}
                            </DropdownMenu.Item>
                          </DropdownMenu.Content>
                        </DropdownMenu>
                      </>
                    ) : (
                      <>
                        {/* 3 Pontos da Faixa */}
                        <DropdownMenu>
                          <DropdownMenu.Trigger>
                            <button
                              className="track-more-btn"
                              title="Mais opções"
                            >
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
                              icon={<Ph.Queue size={18} weight="bold" />}
                              onClick={() => addToQueue(item)}
                            >
                              Adicionar à fila
                            </DropdownMenu.Item>
                          </DropdownMenu.Content>
                        </DropdownMenu>

                        {/* Botão de Favorito (Coração) */}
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
                            size={24}
                            weight={isFav ? "fill" : "bold"}
                          />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Modal Adicionar à Playlist (Figma Node 190:663 / Group 69) */}
      <AddToPlaylistModal
        isOpen={playlistModalOpen}
        onClose={() => setPlaylistModalOpen(false)}
        tracksToAdd={tracksForModal}
      />
    </section>
  );
}
