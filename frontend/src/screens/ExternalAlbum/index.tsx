import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as Ph from "phosphor-react";
import {
  downloadExternalAlbum,
  downloadTrack,
  ExternalAlbumDetail,
  ExternalAlbumTrack,
  ExternalDownloadStatus,
  getExternalAlbum,
} from "../../api/client";
import "../Album/styles.css";
import "./styles.css";

function formatAlbumTypeLabel(type: string): string {
  if (type === "ep") return "EP";
  if (type === "single") return "SINGLE";
  return "ÁLBUM";
}

function formatReleaseDate(iso?: string, year?: number): string {
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  }
  if (iso) return iso;
  if (year) return String(year);
  return "";
}

function formatTotalDuration(tracks: ExternalAlbumTrack[]): string {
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

function formatTrackDuration(sec?: number): string {
  if (!sec || sec <= 0) return "0:00";
  const mins = Math.floor(sec / 60);
  const remainder = Math.floor(sec % 60);
  return `${mins}:${remainder.toString().padStart(2, "0")}`;
}

export function ExternalAlbumComponent() {
  const { externalId } = useParams();
  const navigate = useNavigate();

  const [data, setData] = useState<ExternalAlbumDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submittingAlbum, setSubmittingAlbum] = useState(false);
  const [albumQueued, setAlbumQueued] = useState(false);
  const [submittingTrackIds, setSubmittingTrackIds] = useState<
    Record<string, boolean>
  >({});
  const [queuedTrackIds, setQueuedTrackIds] = useState<Record<string, boolean>>(
    {},
  );

  const loadAlbum = useCallback(
    async (silent = false) => {
      if (!externalId) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await getExternalAlbum(externalId);
        setData(res);
        setAlbumQueued(false);
        setQueuedTrackIds({});
      } catch {
        if (!silent) {
          setError("Álbum não encontrado no catálogo externo.");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [externalId],
  );

  useEffect(() => {
    loadAlbum(false);
  }, [loadAlbum]);

  const shouldPoll = useMemo(() => {
    if (albumQueued || Object.keys(queuedTrackIds).length > 0) return true;
    if (!data) return false;
    const alStatus = data.album.downloadStatus;
    if (alStatus === "queued" || alStatus === "downloading") return true;
    return data.tracks.some(
      (t) => t.downloadStatus === "queued" || t.downloadStatus === "downloading",
    );
  }, [data, albumQueued, queuedTrackIds]);

  useEffect(() => {
    if (!shouldPoll) return;
    const timer = window.setInterval(() => {
      loadAlbum(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [shouldPoll, loadAlbum]);

  const handleDownloadAlbum = async () => {
    if (!data || submittingAlbum) return;
    setSubmittingAlbum(true);
    try {
      await downloadExternalAlbum({
        externalId: data.album.externalId,
        title: data.album.title,
        artist: data.album.artist,
      });
      setAlbumQueued(true);
      await loadAlbum(true);
    } catch (err) {
      console.error("Erro ao enfileirar download do álbum:", err);
    } finally {
      setSubmittingAlbum(false);
    }
  };

  const handleDownloadTrack = async (track: ExternalAlbumTrack) => {
    if (!data || submittingTrackIds[track.externalId]) return;
    setSubmittingTrackIds((prev) => ({ ...prev, [track.externalId]: true }));
    try {
      await downloadTrack({
        artist: track.artist || data.album.artist,
        title: track.title,
        album: data.album.title,
        isrc: track.isrc,
        duration: track.duration,
        albumCoverUrl: data.album.image,
      } as any);
      setQueuedTrackIds((prev) => ({ ...prev, [track.externalId]: true }));
      await loadAlbum(true);
    } catch (err) {
      console.error("Erro ao enfileirar download da faixa:", err);
    } finally {
      setSubmittingTrackIds((prev) => ({
        ...prev,
        [track.externalId]: false,
      }));
    }
  };

  if (loading) {
    return (
      <section className="album-component external-album-screen">
        <p className="external-album-feedback">Carregando álbum...</p>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="album-component external-album-screen">
        <p className="external-album-feedback">
          {error || "Álbum não encontrado no catálogo externo."}
        </p>
      </section>
    );
  }

  const { album, tracks } = data;
  const albumStatus: ExternalDownloadStatus | undefined = albumQueued
    ? "queued"
    : album.downloadStatus;
  const dateLabel = formatReleaseDate(album.releaseDate, album.year);
  const albumActionDisabled =
    submittingAlbum ||
    albumStatus === "queued" ||
    albumStatus === "downloading" ||
    albumStatus === "downloaded";

  return (
    <section className="album-component external-album-screen">
      <div className="album-header">
        {album.image ? (
          <img
            src={album.image}
            alt={album.title}
            className="album-cover-img"
          />
        ) : (
          <div className="album-cover-img external-cover-fallback">
            <Ph.MusicNotesSimple size={48} color="#888888" />
          </div>
        )}

        <div className="album-header-info">
          <p className="album-type-badge external-type-badge">
            CATÁLOGO EXTERNO • {formatAlbumTypeLabel(album.albumType)}
          </p>
          <h1 className="album-title">{album.title}</h1>

          <div
            className={`album-artist-row ${album.artistExternalId ? "external-artist-clickable" : ""}`}
            onClick={
              album.artistExternalId
                ? () =>
                    navigate(
                      `/external/artists/${encodeURIComponent(album.artistExternalId!)}`,
                    )
                : undefined
            }
          >
            {album.artistImage ? (
              <img
                src={album.artistImage}
                alt={album.artist}
                className="album-artist-photo"
              />
            ) : (
              <div className="album-artist-placeholder">
                <Ph.User size={20} color="#888" />
              </div>
            )}
            <h2>{album.artist}</h2>
          </div>

          <div className="album-meta-row">
            {dateLabel && (
              <>
                <p>{dateLabel}</p>
                <div className="album-dot" />
              </>
            )}
            <p>
              {tracks.length} {tracks.length === 1 ? "música" : "músicas"} •{" "}
              {formatTotalDuration(tracks)}
            </p>
          </div>

          <div className="album-actions-row">
            <button
              type="button"
              className="external-primary-btn"
              disabled={albumActionDisabled}
              onClick={handleDownloadAlbum}
            >
              {albumStatus === "downloaded" ? (
                <>
                  <Ph.Check size={20} weight="bold" color="#fd59ca" />
                  <span>Baixado no servidor</span>
                </>
              ) : albumStatus === "downloading" ? (
                <>
                  <Ph.Spinner size={20} weight="bold" className="spin" />
                  <span>Baixando no servidor...</span>
                </>
              ) : albumStatus === "queued" ? (
                <>
                  <Ph.Clock size={20} weight="bold" />
                  <span>Na fila do servidor</span>
                </>
              ) : (
                <>
                  <Ph.DownloadSimple size={20} weight="bold" />
                  <span>
                    {submittingAlbum ? "Enfileirando..." : "Baixar no servidor"}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <hr className="album-divider" />

      <div className="album-tracklist">
        {tracks.map((item, index) => {
          const isSubmitting = Boolean(submittingTrackIds[item.externalId]);
          const status: ExternalDownloadStatus | undefined = queuedTrackIds[
            item.externalId
          ]
            ? "queued"
            : item.downloadStatus;
          const isBusy =
            isSubmitting || status === "queued" || status === "downloading";
          const isDone = status === "downloaded";

          return (
            <div key={item.externalId} className="track-row external-track-row">
              <div className="track-number-col external-track-muted">
                <span className="track-index">
                  {item.trackNumber || index + 1}
                </span>
              </div>

              <div className="track-main-info external-track-muted">
                <p className="track-title">{item.title}</p>
                <p className="track-artist">{item.artist}</p>
              </div>

              <div className="track-side-actions">
                <span className="track-duration external-track-muted">
                  {formatTrackDuration(item.duration)}
                </span>

                <button
                  type="button"
                  className="external-track-download-btn"
                  disabled={isBusy || isDone}
                  title={
                    isDone
                      ? "Baixada no servidor"
                      : status === "downloading"
                        ? "Baixando no servidor"
                        : isBusy
                          ? "Na fila do servidor"
                          : "Baixar faixa no servidor"
                  }
                  onClick={() => handleDownloadTrack(item)}
                >
                  {isDone ? (
                    <Ph.Check size={20} weight="bold" color="#fd59ca" />
                  ) : status === "downloading" || isSubmitting ? (
                    <Ph.Spinner size={20} weight="bold" className="spin" color="#fd59ca" />
                  ) : status === "queued" ? (
                    <Ph.Clock size={20} weight="bold" color="#888888" />
                  ) : (
                    <Ph.DownloadSimple size={20} weight="bold" />
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
