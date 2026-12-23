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
import {
  CollectionHero,
  IconButton,
  StateView,
  TrackList,
  TrackRow,
} from "../../components/ui";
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
      <CollectionHero>
        <CollectionHero.Cover
          covers={hasMosaic ? covers.slice(0, 4) : []}
          src={!hasMosaic ? primaryCover : null}
          alt="Descobertas da Semana"
          fallbackIcon={
            <Ph.Broadcast size={56} weight="bold" style={{ color: "var(--icon-muted)" }} />
          }
        />

        <CollectionHero.Body>
          <CollectionHero.Eyebrow>Playlist</CollectionHero.Eyebrow>
          <CollectionHero.Title>Descobertas da Semana</CollectionHero.Title>
          <CollectionHero.Meta>
            Baseada no que você ouviu recentemente • Atualiza toda segunda
          </CollectionHero.Meta>

          {discovery && (tracks.length > 0 || isGenerating) && (
            <CollectionHero.Actions>
              <IconButton
                variant="accent"
                size="lg"
                icon={<Ph.Play size={24} weight="fill" />}
                ariaLabel="Reproduzir Descobertas da Semana"
                disabled={tracks.length === 0}
                onClick={() => playAlbum(tracks, false)}
                title="Reproduzir Descobertas da Semana"
              />

              <IconButton
                variant="surface"
                size="md"
                icon={<Ph.Shuffle size={24} weight="bold" />}
                ariaLabel="Reproduzir em ordem aleatória"
                disabled={tracks.length === 0}
                onClick={() => playAlbum(tracks, true)}
                title="Reproduzir em ordem aleatória"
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
                    icon={<Ph.Playlist size={18} weight="bold" />}
                    disabled={savingPlaylist || tracks.length === 0}
                    onClick={handleSaveAsPlaylist}
                  >
                    {savingPlaylist ? "Salvando..." : "Salvar como playlist"}
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu>
            </CollectionHero.Actions>
          )}
        </CollectionHero.Body>
      </CollectionHero>

      {isGenerating && discovery && (
        <div className="radio-progress-banner">
          <div className="radio-progress-header">
            <Ph.Broadcast size={18} weight="bold" style={{ color: "var(--icon-active)" }} />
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
        <StateView variant="loading" title="Carregando seleção semanal..." />
      ) : !discovery ? (
        <StateView
          variant="empty"
          icon={<Ph.Broadcast size={40} weight="bold" />}
          title="Nenhuma seleção ainda"
          description="Sua primeira Descobertas da Semana será preparada automaticamente na próxima segunda-feira."
        />
      ) : tracks.length === 0 ? (
        <StateView
          variant={isGenerating ? "loading" : "empty"}
          icon={
            isGenerating ? undefined : <Ph.Broadcast size={40} weight="bold" />
          }
          title={
            isGenerating
              ? "Preparando as primeiras faixas da semana..."
              : "Nenhuma faixa disponível nesta semana."
          }
        />
      ) : (
        <TrackList>
          {tracks.map((track, idx) => {
            const isCurrent = playing?.id === track.id;
            const liked = isFavorite(track.id);
            const trackArtistName = track.artist?.name || "";

            return (
              <TrackRow
                key={`${track.id}-${idx}`}
                active={isCurrent}
                playable
                onClick={() => playTrackInList(tracks, idx)}
              >
                <TrackRow.Index
                  index={idx + 1}
                  active={isCurrent}
                  playable
                  onPlayClick={() => playTrackInList(tracks, idx)}
                />
                <TrackRow.Cover src={track.coverPath} alt={track.title} />
                <TrackRow.Main
                  title={track.title}
                  subtitle={trackArtistName}
                  active={isCurrent}
                />
                <TrackRow.Actions>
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
                      style={{
                        color: liked ? "var(--icon-active)" : "var(--icon-default)",
                      }}
                    />
                  </button>
                </TrackRow.Actions>
                <TrackRow.Meta className="radio-track-duration">
                  {formatTrackDuration(track.duration)}
                </TrackRow.Meta>
                <TrackRow.Actions>
                  <DropdownMenu>
                    <DropdownMenu.Trigger>
                      <button
                        type="button"
                        className="radio-more-btn"
                        title="Mais opções"
                      >
                        <Ph.DotsThree
                          size={20}
                          weight="bold"
                          style={{ color: "var(--icon-default)" }}
                        />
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
                </TrackRow.Actions>
              </TrackRow>
            );
          })}
        </TrackList>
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
