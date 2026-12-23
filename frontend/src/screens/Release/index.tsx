import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as Ph from "phosphor-react";
import {
  dismissRelease,
  downloadRelease,
  downloadReleaseTrack,
  getRelease,
  markReleaseSeen,
  ReleaseDetail,
  ReleaseTrackItem,
} from "../../api/client";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import {
  ActionButton,
  CollectionHero,
  StateView,
  TrackList,
  TrackRow,
} from "../../components/ui";
import "../Album/styles.css";
import "./styles.css";

function formatReleaseTypeLabel(type: string): string {
  if (type === "ep") return "EP";
  if (type === "single") return "SINGLE";
  return "ÁLBUM";
}

function formatReleaseDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function formatTotalDuration(tracks: ReleaseTrackItem[]): string {
  const totalSeconds = Math.floor(
    tracks.reduce((sum, t) => sum + (t.duration || 0), 0),
  );
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${minutes}:${pad(seconds)}`;
}

function formatTrackDuration(sec: number): string {
  if (!sec || sec <= 0) return "0:00";
  const mins = Math.floor(sec / 60);
  const remainder = Math.floor(sec % 60);
  return `${mins}:${remainder.toString().padStart(2, "0")}`;
}

export function ReleaseComponent() {
  const { releaseId } = useParams();
  const navigate = useNavigate();

  const [submittingAlbum, setSubmittingAlbum] = useState(false);
  const [submittingTrackIds, setSubmittingTrackIds] = useState<Record<string, boolean>>({});
  const [dismissing, setDismissing] = useState(false);
  const seenSentRef = useRef<string | null>(null);

  const {
    data: release = null,
    isInitialLoading: loading,
    error: queryError,
    refetch,
  } = useCachedQuery<ReleaseDetail>({
    key: `release:${releaseId ?? ""}`,
    domains: ["releases", "library"],
    fetcher: () => getRelease(releaseId!),
    staleTimeMs: 30_000,
    enabled: Boolean(releaseId),
  });

  const error = queryError ? "Lançamento não encontrado." : null;

  useEffect(() => {
    seenSentRef.current = null;
  }, [releaseId]);

  useEffect(() => {
    if (release && !release.isSeen && seenSentRef.current !== release.id) {
      seenSentRef.current = release.id;
      markReleaseSeen(release.id).catch(() => {});
    }
  }, [release]);

  const shouldPoll = useMemo(() => {
    if (!release) return false;
    if (release.status === "downloading") return true;
    return release.tracks.some(
      (t) => t.downloadStatus === "pending" || t.downloadStatus === "running",
    );
  }, [release]);

  useEffect(() => {
    if (!shouldPoll) return;
    const timer = window.setInterval(() => {
      void refetch({ force: true });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [shouldPoll, refetch]);

  const handleDownloadAlbum = async () => {
    if (!release || submittingAlbum) return;
    setSubmittingAlbum(true);
    try {
      await downloadRelease(release.id);
      await refetch({ force: true });
    } catch (err) {
      console.error("Erro ao enfileirar download do lançamento:", err);
    } finally {
      setSubmittingAlbum(false);
    }
  };

  const handleDownloadTrack = async (track: ReleaseTrackItem) => {
    if (!release || submittingTrackIds[track.id]) return;
    setSubmittingTrackIds((prev) => ({ ...prev, [track.id]: true }));
    try {
      await downloadReleaseTrack(release.id, track.id);
      await refetch({ force: true });
    } catch (err) {
      console.error("Erro ao enfileirar download da faixa:", err);
    } finally {
      setSubmittingTrackIds((prev) => ({ ...prev, [track.id]: false }));
    }
  };

  const handleDismiss = async () => {
    if (!release || dismissing) return;
    setDismissing(true);
    try {
      await dismissRelease(release.id);
      navigate(-1);
    } catch (err) {
      console.error("Erro ao dispensar lançamento:", err);
      setDismissing(false);
    }
  };

  if (loading) {
    return (
      <section className="album-component release-screen">
        <StateView variant="loading" title="Carregando lançamento..." />
      </section>
    );
  }

  if (error || !release) {
    return (
      <section className="album-component release-screen">
        <StateView variant="error" title={error || "Lançamento não encontrado."} />
      </section>
    );
  }

  const tracks = release.tracks || [];

  return (
    <section className="album-component release-screen">
      <CollectionHero>
        <CollectionHero.Cover
          src={release.coverUrl}
          alt={release.title}
          fallbackIcon={
            <Ph.MusicNotesSimple size={48} style={{ color: "var(--icon-muted)" }} />
          }
        />

        <CollectionHero.Body>
          <CollectionHero.Eyebrow>
            LANÇAMENTO • {formatReleaseTypeLabel(release.releaseType)}
          </CollectionHero.Eyebrow>
          <CollectionHero.Title>{release.title}</CollectionHero.Title>

          <div
            className="album-artist-row release-artist-clickable"
            onClick={() => navigate(`/artists/${release.artistId}`)}
          >
            {release.artistCover ? (
              <img
                src={release.artistCover}
                alt={release.artistName}
                className="album-artist-photo"
              />
            ) : (
              <div className="album-artist-placeholder">
                <Ph.User size={20} style={{ color: "var(--icon-muted)" }} />
              </div>
            )}
            <h2>{release.artistName}</h2>
          </div>

          <CollectionHero.Meta>
            <span>{formatReleaseDate(release.releaseDate)}</span>
            <span>•</span>
            <span>
              {tracks.length} {tracks.length === 1 ? "música" : "músicas"} •{" "}
              {formatTotalDuration(tracks)}
            </span>
          </CollectionHero.Meta>

          <CollectionHero.Actions>
            {release.status === "downloaded" && release.downloadedAlbumId ? (
              <ActionButton
                variant="accent"
                icon={<Ph.CheckCircle size={20} weight="bold" />}
                onClick={() => navigate(`/albums/${release.downloadedAlbumId}`)}
              >
                Abrir álbum na biblioteca
              </ActionButton>
            ) : release.status === "downloading" ? (
              <>
                <ActionButton
                  variant="accent"
                  disabled
                  icon={<Ph.Clock size={20} weight="bold" />}
                >
                  Baixando no servidor...
                </ActionButton>
                <ActionButton
                  variant="surface"
                  onClick={() => navigate("/downloads")}
                >
                  Ver downloads
                </ActionButton>
              </>
            ) : (
              <ActionButton
                variant="accent"
                loading={submittingAlbum}
                icon={<Ph.CloudArrowDown size={20} weight="bold" />}
                onClick={handleDownloadAlbum}
              >
                {submittingAlbum ? "Enfileirando..." : "Baixar no servidor"}
              </ActionButton>
            )}

            {release.status !== "downloaded" && (
              <ActionButton
                variant="surface"
                disabled={dismissing}
                icon={<Ph.X size={18} weight="bold" />}
                onClick={handleDismiss}
              >
                Dispensar
              </ActionButton>
            )}
          </CollectionHero.Actions>
        </CollectionHero.Body>
      </CollectionHero>

      <hr className="album-divider" />

      <TrackList>
        {tracks.map((item, index) => {
          const isBusy =
            Boolean(submittingTrackIds[item.id]) ||
            item.downloadStatus === "pending" ||
            item.downloadStatus === "running";
          const isDone = item.downloadStatus === "completed";

          return (
            <TrackRow key={item.id} playable={false}>
              <TrackRow.Index index={item.trackNumber || index + 1} playable={false} />
              <TrackRow.Main title={item.title} subtitle={item.artistName} />
              <TrackRow.Meta>{formatTrackDuration(item.duration)}</TrackRow.Meta>
              <TrackRow.Actions>
                <button
                  className="release-track-download-btn"
                  disabled={isBusy || isDone}
                  title={
                    isDone
                      ? "Baixada no servidor"
                      : isBusy
                        ? "Na fila do servidor"
                        : "Baixar faixa no servidor"
                  }
                  onClick={() => handleDownloadTrack(item)}
                >
                  {isDone ? (
                    <Ph.CheckCircle size={20} weight="bold" style={{ color: "var(--icon-active)" }} />
                  ) : isBusy ? (
                    <Ph.Clock size={20} weight="bold" style={{ color: "var(--icon-muted)" }} />
                  ) : item.downloadStatus === "failed" ? (
                    <Ph.WarningCircle size={20} weight="bold" style={{ color: "var(--icon-muted)" }} />
                  ) : (
                    <Ph.CloudArrowDown size={20} weight="bold" />
                  )}
                </button>
              </TrackRow.Actions>
            </TrackRow>
          );
        })}
      </TrackList>
    </section>
  );
}
