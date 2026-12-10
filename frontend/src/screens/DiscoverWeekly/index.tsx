import { useCallback, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as Ph from "phosphor-react";
import {
  blockArtist,
  getDiscoverWeekly,
  saveDiscoverWeeklyAsPlaylist,
  WeeklyDiscoveryResponse,
} from "../../api/client";
import { Track } from "../Album";
import { PlaylistContext } from "../../context/PlaylistContext";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import { DropdownMenu } from "../../components/DropdownMenu";
import { AddToPlaylistModal } from "../../components/AddToPlaylistModal";
import "../Playlist/styles.css";
import "../Radio/styles.css";
import "./styles.css";

function normalizeName(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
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

export function DiscoverWeeklyComponent() {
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

  const queryKey = `discover-weekly:${activeProfile?.id ?? "anon"}`;
  const {
    data: weeklyData,
    isInitialLoading: loading,
    refetch,
  } = useCachedQuery<WeeklyDiscoveryResponse>({
    key: queryKey,
    domains: ["discover_weekly", "blocked_artists"],
    fetcher: getDiscoverWeekly,
    staleTimeMs: 60_000,
    enabled: Boolean(activeProfile),
  });

  const discovery = weeklyData?.discovery ?? null;
  const tracks = weeklyData?.tracks ?? [];

  // Polling a cada 3000ms enquanto status === "generating"
  useEffect(() => {
    if (discovery?.status !== "generating") return;
    const timer = window.setInterval(() => {
      void refetch({ force: true });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [discovery?.status, refetch]);

  const handleSaveAsPlaylist = async () => {
    if (savingPlaylist || tracks.length === 0) return;
    setSavingPlaylist(true);
    try {
      const created = await saveDiscoverWeeklyAsPlaylist();
      showToast(`Playlist "${created.name}" salva na biblioteca`);
    } catch {
      showToast("Não foi possível salvar como playlist.");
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
      patchQueryData<WeeklyDiscoveryResponse>(queryKey, (prev) => ({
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

  const isGenerating = discovery?.status === "generating";
  const covers = discovery?.covers || [];
  const hasMosaic = covers.length >= 4;
  const primaryCover = covers[0] || tracks[0]?.coverPath || "";

  const progressPercent =
    discovery && discovery.targetCount > 0
      ? Math.min(
          100,
          Math.round(
            ((discovery.readyCount + discovery.failedCount) /
              discovery.targetCount) *
              100,
          ),
        )
      : 0;

  return (
    <section className="playlist-component radio-screen discover-weekly-screen">
      <div className="radio-top-nav">
        <button
          type="button"
          className="radio-back-btn"
          onClick={() => navigate("/")}
        >
          <Ph.CaretLeft size={18} weight="bold" />
          <span>Início</span>
        </button>
      </div>

      <header className="playlist-header-area">
        <div className="discover-weekly-header-art">
          {hasMosaic ? (
            <div className="discover-weekly-mosaic">
              {covers.slice(0, 4).map((src, i) => (
                <img
                  key={`${src}-${i}`}
                  src={src}
                  alt=""
                  className="discover-weekly-mosaic-img"
                />
              ))}
            </div>
          ) : primaryCover ? (
            <img
              src={primaryCover}
              alt="Descobertas da Semana"
              className="radio-header-art-img"
            />
          ) : (
            <div className="radio-header-art-fallback">
              <Ph.Broadcast size={56} weight="bold" color="#888888" />
            </div>
          )}
        </div>

        <div className="playlist-header-info">
          <p className="playlist-type-badge">Playlist</p>
          <h1 className="playlist-title">Descobertas da Semana</h1>
          <p className="playlist-description-text">
            Baseada no que você ouviu recentemente • Atualiza toda segunda
          </p>

          {discovery && (tracks.length > 0 || isGenerating) && (
            <div className="playlist-actions-row">
              <button
                type="button"
                className="play-playlist-button"
                disabled={tracks.length === 0}
                onClick={() => playAlbum(tracks, false)}
                title="Reproduzir Descobertas da Semana"
              >
                <Ph.Play size={24} weight="fill" />
              </button>

              <button
                type="button"
                className="playlist-icon-button"
                disabled={tracks.length === 0}
                onClick={() => playAlbum(tracks, true)}
                title="Reproduzir em ordem aleatória"
              >
                <Ph.Shuffle size={24} weight="bold" />
              </button>

              <DropdownMenu>
                <DropdownMenu.Trigger>
                  <button
                    type="button"
                    className="playlist-icon-button"
                    title="Mais opções"
                  >
                    <Ph.DotsThree size={28} weight="bold" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="left">
                  <DropdownMenu.Item
                    icon={<Ph.Playlist size={18} weight="bold" />}
                    disabled={savingPlaylist || tracks.length === 0}
                    onClick={handleSaveAsPlaylist}
                  >
                    {savingPlaylist ? "Salvando..." : "Salvar como playlist"}
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu>
            </div>
          )}
        </div>
      </header>

      {isGenerating && discovery && (
        <div className="radio-progress-banner">
          <div className="radio-progress-header">
            <Ph.Broadcast size={18} weight="bold" color="#fd59ca" />
            <span>
              Preparando novidades • {discovery.readyCount}/
              {discovery.targetCount} prontas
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
          <p className="radio-empty-text">Carregando seleção semanal...</p>
        </div>
      ) : !discovery ? (
        <div className="radio-empty-box">
          <Ph.Broadcast size={40} weight="bold" color="#888888" />
          <p className="radio-empty-text">
            Sua primeira Descobertas da Semana será preparada automaticamente na
            próxima segunda-feira.
          </p>
        </div>
      ) : tracks.length === 0 ? (
        <div className="radio-empty-box">
          <Ph.Broadcast size={40} weight="bold" color="#888888" />
          <p className="radio-empty-text">
            {isGenerating
              ? "Preparando as primeiras faixas da semana..."
              : "Nenhuma faixa disponível nesta semana."}
          </p>
        </div>
      ) : (
        <div className="playlist-tracklist">
          {tracks.map((track, idx) => {
            const isCurrent = playing?.id === track.id;
            const liked = isFavorite(track.id);
            const trackArtistName = track.artist?.name || "";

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
                    <Ph.Play
                      size={16}
                      weight="fill"
                      color={isCurrent ? "#fd59ca" : "#ffffff"}
                    />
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
                  title={
                    liked ? "Remover dos favoritos" : "Adicionar aos favoritos"
                  }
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
                      icon={
                        <Ph.Heart
                          size={16}
                          weight={liked ? "fill" : "bold"}
                        />
                      }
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
                    {trackArtistName && (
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
