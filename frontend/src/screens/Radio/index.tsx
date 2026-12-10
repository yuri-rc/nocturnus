import { useCallback, useContext, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as Ph from "phosphor-react";
import {
  ArtistRadio,
  blockArtist,
  generateArtistRadio,
  getArtist,
  getArtistRadio,
  saveRadioAsPlaylist,
} from "../../api/client";
import { Artist } from "../Home";
import { Track } from "../Album";
import { PlaylistContext } from "../../context/PlaylistContext";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import { DropdownMenu } from "../../components/DropdownMenu";
import { AddToPlaylistModal } from "../../components/AddToPlaylistModal";
import "../Playlist/styles.css";
import "./styles.css";

function normalizeName(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatTrackDuration(sec: number): string {
  if (!sec || sec <= 0) return "0:00";
  const mins = Math.floor(sec / 60);
  const remainder = Math.floor(sec % 60);
  return `${mins}:${remainder.toString().padStart(2, "0")}`;
}

type RadioQueryData = {
  artist: Artist | null;
  radio: ArtistRadio | null;
  tracks: Track[];
};

export function RadioComponent() {
  const { artistId } = useParams();
  const navigate = useNavigate();
  const {
    playAlbum,
    playTrackInList,
    addToQueue,
    playNext,
    playing,
    toggleFavorite,
    isFavorite,
  } = useContext(PlaylistContext);
  const { activeProfile } = useContext(ProfileContext);

  const [submitting, setSubmitting] = useState(false);
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [hoveredTrackId, setHoveredTrackId] = useState<string | null>(null);
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [tracksForModal, setTracksForModal] = useState<Track[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const queryKey = `radio:${activeProfile?.id ?? "anon"}:${artistId ?? ""}`;
  const {
    data: radioData,
    isInitialLoading: loading,
    refetch,
  } = useCachedQuery<RadioQueryData>({
    key: queryKey,
    domains: ["radio", "blocked_artists"],
    staleTimeMs: 30_000,
    enabled: Boolean(artistId && activeProfile),
    fetcher: async () => {
      const [artistData, res] = await Promise.all([
        getArtist(artistId!).catch(() => null),
        getArtistRadio(artistId!),
      ]);
      return {
        artist: artistData,
        radio: res.radio,
        tracks: res.tracks,
      };
    },
  });

  const artist = radioData?.artist ?? null;
  const radio = radioData?.radio ?? null;
  const tracks = radioData?.tracks ?? [];

  // Polling a cada 3000ms enquanto status === "generating"
  useEffect(() => {
    if (radio?.status !== "generating") return;
    const timer = window.setInterval(() => {
      void refetch({ force: true });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [radio?.status, refetch]);

  const handleGenerate = async () => {
    if (!artistId || submitting) return;
    setSubmitting(true);
    try {
      const res = await generateArtistRadio(artistId);
      patchQueryData<RadioQueryData>(queryKey, (prev) => ({
        ...prev,
        radio: res.radio,
        tracks: res.tracks,
      }));
    } catch (err: any) {
      if (err?.response?.status === 409) {
        showToast("A rádio já está sendo gerada.");
        void refetch({ force: true });
      } else {
        showToast("Não foi possível gerar a rádio agora.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveAsPlaylist = async () => {
    if (!artistId || savingPlaylist || tracks.length === 0) return;
    setSavingPlaylist(true);
    try {
      const created = await saveRadioAsPlaylist(artistId);
      showToast(`Playlist "${created.name}" salva na biblioteca`);
    } catch {
      showToast("Não foi possível salvar a rádio como playlist.");
    } finally {
      setSavingPlaylist(false);
    }
  };

  const handleBlockArtist = async (targetArtistName: string) => {
    const clean = targetArtistName.trim();
    if (!clean) return;
    const targetNorm = normalizeName(clean);
    try {
      await blockArtist(clean);
      patchQueryData<RadioQueryData>(queryKey, (prev) => ({
        ...prev,
        tracks: prev.tracks.filter(
          (t) => normalizeName(t.artist?.name || "") !== targetNorm,
        ),
      }));
      showToast(`${clean} não será mais recomendado`);
    } catch {
      showToast("Não foi possível ocultar este artista.");
    }
  };

  const seedName = artist?.name || radio?.artistName || "Artista";
  const seedCover = artist?.coverPath || radio?.artistCover || "";
  const seedNorm = normalizeName(seedName);
  const isGenerating = radio?.status === "generating";
  const isReady = radio?.status === "ready";
  const isEmptyState = !loading && (!radio || radio.status === "idle");

  const featuredSubtitle = (() => {
    const featured = radio?.featuredArtists || [];
    if (featured.length >= 2) {
      return `Com ${featured[0]}, ${featured[1]} e mais`;
    }
    if (featured.length === 1) {
      return `Com ${featured[0]} e mais`;
    }
    if (tracks.length > 0) {
      return `${tracks.length} ${tracks.length === 1 ? "música" : "músicas"}`;
    }
    return "Mix de descoberta baseado neste artista";
  })();

  const progressPercent =
    radio && radio.targetCount > 0
      ? Math.min(
          100,
          Math.round(
            ((radio.readyCount + radio.failedCount) / radio.targetCount) * 100,
          ),
        )
      : 0;

  return (
    <section className="playlist-component radio-screen">
      <div className="radio-top-nav">
        <button
          type="button"
          className="radio-back-btn"
          onClick={() => navigate(`/artists/${artistId}`)}
        >
          <Ph.CaretLeft size={18} weight="bold" />
          <span>{seedName}</span>
        </button>
      </div>

      <header className="playlist-header-area">
        <div className="radio-header-art">
          {seedCover ? (
            <img src={seedCover} alt={seedName} className="radio-header-art-img" />
          ) : (
            <div className="radio-header-art-fallback">
              <Ph.Broadcast size={56} weight="bold" color="#fd59ca" />
            </div>
          )}
          <span className="radio-art-stamp">
            <Ph.Broadcast size={14} weight="bold" color="#fd59ca" />
            RÁDIO
          </span>
        </div>

        <div className="playlist-header-info">
          <p className="radio-type-badge">RÁDIO DO ARTISTA</p>
          <h1 className="playlist-title">Rádio de {seedName}</h1>
          <p className="playlist-description-text">{featuredSubtitle}</p>

          {radio && (isReady || isGenerating) && (
            <div className="playlist-actions-row radio-actions-row">
              <button
                type="button"
                className="play-playlist-button"
                disabled={tracks.length === 0}
                onClick={() => playAlbum(tracks, false)}
                title="Reproduzir rádio"
              >
                <Ph.Play size={22} weight="fill" />
              </button>

              <button
                type="button"
                className="playlist-icon-button"
                disabled={tracks.length === 0}
                onClick={() => playAlbum(tracks, true)}
                title="Reproduzir em ordem aleatória"
              >
                <Ph.Shuffle size={20} weight="bold" />
              </button>

              <DropdownMenu>
                <DropdownMenu.Trigger>
                  <button
                    type="button"
                    className="playlist-icon-button"
                    title="Mais opções"
                  >
                    <Ph.DotsThree size={20} weight="bold" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="left">
                  <DropdownMenu.Item
                    icon={<Ph.ArrowCounterClockwise size={16} weight="bold" />}
                    disabled={isGenerating || submitting}
                    onClick={handleGenerate}
                  >
                    Atualizar rádio
                  </DropdownMenu.Item>
                  {isReady && (
                    <DropdownMenu.Item
                      icon={<Ph.Playlist size={16} weight="bold" />}
                      disabled={savingPlaylist || tracks.length === 0}
                      onClick={handleSaveAsPlaylist}
                    >
                      {savingPlaylist ? "Salvando..." : "Salvar como playlist"}
                    </DropdownMenu.Item>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu>
            </div>
          )}
        </div>
      </header>

      {isGenerating && radio && (
        <div className="radio-progress-banner">
          <div className="radio-progress-header">
            <Ph.Broadcast size={18} weight="bold" color="#fd59ca" />
            <span>
              Gerando rádio • {radio.readyCount} de {radio.targetCount} faixas prontas
            </span>
          </div>
          <div className="radio-progress-track">
            <div
              className="radio-progress-fill"
              style={{ width: `${Math.max(4, progressPercent)}%` }}
            />
          </div>
        </div>
      )}

      <hr className="playlist-divider" />

      {loading ? (
        <div className="radio-empty-box">
          <p className="radio-empty-text">Carregando rádio...</p>
        </div>
      ) : isEmptyState ? (
        <div className="radio-empty-box">
          <Ph.Broadcast size={40} weight="bold" color="#888888" />
          <p className="radio-empty-text">Esta rádio ainda não foi gerada</p>
          <button
            type="button"
            className="radio-generate-btn"
            disabled={submitting}
            onClick={handleGenerate}
          >
            {submitting ? "Iniciando..." : "Gerar rádio"}
          </button>
        </div>
      ) : tracks.length === 0 ? (
        <div className="radio-empty-box">
          <Ph.Broadcast size={40} weight="bold" color="#888888" />
          <p className="radio-empty-text">
            {isGenerating
              ? "Preparando as primeiras faixas da rádio..."
              : "Nenhuma faixa disponível nesta rádio."}
          </p>
        </div>
      ) : (
        <div className="playlist-tracklist">
          {tracks.map((track, idx) => {
            const isCurrent = playing?.id === track.id;
            const liked = isFavorite(track.id);
            const trackArtistName = track.artist?.name || "";
            const isSeedTrack =
              !trackArtistName || normalizeName(trackArtistName) === seedNorm;

            return (
              <div
                key={`${track.id}-${idx}`}
                className={`radio-track-row ${isCurrent ? "active" : ""}`}
                onMouseEnter={() => setHoveredTrackId(track.id)}
                onMouseLeave={() => setHoveredTrackId(null)}
                onClick={() => playTrackInList(tracks, idx)}
              >
                <div className="radio-track-index">
                  {hoveredTrackId === track.id || isCurrent ? (
                    <Ph.Play size={16} weight="fill" color={isCurrent ? "#fd59ca" : "#ffffff"} />
                  ) : (
                    <span>{idx + 1}</span>
                  )}
                </div>

                <img
                  src={track.coverPath || undefined}
                  alt={track.title}
                  className="track-thumbnail"
                />

                <div className="radio-track-meta">
                  <p className={`radio-track-title ${isCurrent ? "active" : ""}`}>
                    {track.title}
                  </p>
                  <p className="radio-track-artist">{trackArtistName}</p>
                </div>

                <span className="radio-track-duration">
                  {formatTrackDuration(track.duration)}
                </span>

                <button
                  type="button"
                  className={`radio-like-btn ${liked ? "liked" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFavorite(track.id);
                  }}
                  title={liked ? "Remover dos favoritos" : "Adicionar aos favoritos"}
                >
                  <Ph.Heart
                    size={18}
                    weight={liked ? "fill" : "bold"}
                    color={liked ? "#fd59ca" : "#888888"}
                  />
                </button>

                <DropdownMenu>
                  <DropdownMenu.Trigger>
                    <button
                      type="button"
                      className="radio-more-btn"
                      title="Mais opções"
                    >
                      <Ph.DotsThree size={20} weight="bold" color="#ffffff" />
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Content align="right">
                    <DropdownMenu.Item
                      icon={<Ph.Plus size={16} weight="bold" />}
                      onClick={() => {
                        setTracksForModal([track]);
                        setPlaylistModalOpen(true);
                      }}
                    >
                      Adicionar à playlist
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      icon={<Ph.Heart size={16} weight={liked ? "fill" : "bold"} />}
                      onClick={() => toggleFavorite(track.id)}
                    >
                      {liked
                        ? "Remover dos favoritos"
                        : "Adicionar aos favoritos"}
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      icon={<Ph.SkipForward size={16} weight="fill" />}
                      onClick={() => playNext([track])}
                    >
                      Reproduzir a seguir
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      icon={<Ph.Queue size={16} weight="bold" />}
                      onClick={() => addToQueue([track])}
                    >
                      Adicionar à fila
                    </DropdownMenu.Item>
                    {!isSeedTrack && (
                      <DropdownMenu.Item
                        icon={<Ph.Prohibit size={16} weight="bold" />}
                        onClick={() => handleBlockArtist(trackArtistName)}
                      >
                        Não recomendar este artista
                      </DropdownMenu.Item>
                    )}
                  </DropdownMenu.Content>
                </DropdownMenu>
              </div>
            );
          })}
        </div>
      )}

      <AddToPlaylistModal
        isOpen={playlistModalOpen}
        tracksToAdd={tracksForModal}
        onClose={() => setPlaylistModalOpen(false)}
      />

      {toastMessage && <div className="radio-toast">{toastMessage}</div>}
    </section>
  );
}
