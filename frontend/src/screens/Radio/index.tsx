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
import {
  ActionButton,
  CollectionHero,
  IconButton,
  StateView,
  TrackList,
  TrackRow,
} from "../../components/ui";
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
      <CollectionHero>
        <CollectionHero.Cover
          src={seedCover}
          alt={seedName}
          fallbackIcon={
            <Ph.Broadcast size={56} weight="bold" style={{ color: "var(--icon-active)" }} />
          }
        />

        <CollectionHero.Body>
          <CollectionHero.Eyebrow>RÁDIO DO ARTISTA</CollectionHero.Eyebrow>
          <CollectionHero.Title>Rádio de {seedName}</CollectionHero.Title>
          <CollectionHero.Meta>{featuredSubtitle}</CollectionHero.Meta>

          {radio && (isReady || isGenerating) && (
            <CollectionHero.Actions>
              <IconButton
                variant="accent"
                size="lg"
                icon={<Ph.Play size={22} weight="fill" />}
                ariaLabel="Reproduzir rádio"
                disabled={tracks.length === 0}
                onClick={() => playAlbum(tracks, false)}
                title="Reproduzir rádio"
              />

              <IconButton
                variant="surface"
                size="md"
                icon={<Ph.Shuffle size={20} weight="bold" />}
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
                    icon={<Ph.DotsThree size={20} weight="bold" />}
                    ariaLabel="Mais opções"
                    title="Mais opções"
                  />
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
            </CollectionHero.Actions>
          )}
        </CollectionHero.Body>
      </CollectionHero>

      {isGenerating && radio && (
        <div className="radio-progress-banner">
          <div className="radio-progress-header">
            <Ph.Broadcast size={18} weight="bold" style={{ color: "var(--icon-active)" }} />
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
        <StateView variant="loading" title="Carregando rádio..." />
      ) : isEmptyState ? (
        <StateView
          variant="empty"
          icon={<Ph.Broadcast size={40} weight="bold" />}
          title="Esta rádio ainda não foi gerada"
          action={
            <ActionButton
              variant="accent"
              loading={submitting}
              onClick={handleGenerate}
            >
              {submitting ? "Iniciando..." : "Gerar rádio"}
            </ActionButton>
          }
        />
      ) : tracks.length === 0 ? (
        <StateView
          variant={isGenerating ? "loading" : "empty"}
          icon={
            isGenerating ? undefined : <Ph.Broadcast size={40} weight="bold" />
          }
          title={
            isGenerating
              ? "Preparando as primeiras faixas da rádio..."
              : "Nenhuma faixa disponível nesta rádio."
          }
        />
      ) : (
        <TrackList>
          {tracks.map((track, idx) => {
            const isCurrent = playing?.id === track.id;
            const liked = isFavorite(track.id);
            const trackArtistName = track.artist?.name || "";
            const isSeedTrack =
              !trackArtistName || normalizeName(trackArtistName) === seedNorm;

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
                    title={liked ? "Remover dos favoritos" : "Adicionar aos favoritos"}
                  >
                    <Ph.Heart
                      size={18}
                      weight={liked ? "fill" : "bold"}
                      style={{ color: liked ? "var(--icon-active)" : "var(--icon-default)" }}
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
