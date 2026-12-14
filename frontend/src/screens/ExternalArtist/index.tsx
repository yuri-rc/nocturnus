import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as Ph from "phosphor-react";
import {
  downloadExternalAlbum,
  ExternalArtistDetail,
  ExternalDownloadStatus,
  getExternalArtist,
} from "../../api/client";
import { Card } from "../../components/Card";
import "./styles.css";

type ReleaseFilter = "all" | "album" | "single_ep";

export function ExternalArtistComponent() {
  const { externalId } = useParams();
  const navigate = useNavigate();

  const [data, setData] = useState<ExternalArtistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ReleaseFilter>("all");
  const [submittingIds, setSubmittingIds] = useState<Record<string, boolean>>(
    {},
  );
  const [queuedIds, setQueuedIds] = useState<Record<string, boolean>>({});
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const loadArtist = useCallback(
    async (silent = false) => {
      if (!externalId) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await getExternalArtist(externalId);
        setData((prev) => {
          if (!silent || !prev) return res;
          const byId = new Map(
            res.albums.map((a) => [a.externalId, a] as const),
          );
          const merged = [
            ...res.albums,
            ...prev.albums.filter((a) => !byId.has(a.externalId)),
          ];
          return { ...res, albums: merged };
        });
        if (!silent) {
          setNextCursor(res.nextCursor ?? null);
          setHasMore(Boolean(res.hasMore));
          setQueuedIds({});
        } else {
          const resolvedIds = new Set(
            res.albums
              .filter((a) => Boolean(a.downloadStatus))
              .map((a) => a.externalId),
          );
          setQueuedIds((prev) => {
            const next = { ...prev };
            for (const id of Object.keys(next)) {
              if (resolvedIds.has(id)) delete next[id];
            }
            return next;
          });
        }
      } catch {
        if (!silent) {
          setError("Artista não encontrado no catálogo externo.");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [externalId],
  );

  const loadNextPage = useCallback(async () => {
    if (!externalId || loadingMore || !hasMore || !nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await getExternalArtist(externalId, nextCursor);
      setData((prev) => {
        if (!prev) return res;
        const existingIds = new Set(prev.albums.map((a) => a.externalId));
        const appended = res.albums.filter(
          (a) => !existingIds.has(a.externalId),
        );
        return {
          ...prev,
          albums: [...prev.albums, ...appended],
        };
      });
      setNextCursor(res.nextCursor ?? null);
      setHasMore(Boolean(res.hasMore));
    } catch (err) {
      console.error("Erro ao carregar próxima página do artista:", err);
    } finally {
      setLoadingMore(false);
    }
  }, [externalId, loadingMore, hasMore, nextCursor]);

  useEffect(() => {
    loadArtist(false);
  }, [loadArtist]);

  useEffect(() => {
    if (!hasMore || loadingMore) return;
    const node = sentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadNextPage();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, loadNextPage]);

  const hasActiveDownloads = useMemo(() => {
    if (Object.keys(queuedIds).length > 0) return true;
    return (
      data?.albums.some(
        (a) => a.downloadStatus === "queued" || a.downloadStatus === "downloading",
      ) ?? false
    );
  }, [data, queuedIds]);

  useEffect(() => {
    if (!hasActiveDownloads) return;
    const id = window.setInterval(() => {
      loadArtist(true);
    }, 5000);
    return () => window.clearInterval(id);
  }, [hasActiveDownloads, loadArtist]);

  const filteredAlbums = useMemo(() => {
    const all = data?.albums || [];
    if (filter === "album") {
      return all.filter((a) => a.albumType === "album");
    }
    if (filter === "single_ep") {
      return all.filter((a) => a.albumType === "single" || a.albumType === "ep");
    }
    return all;
  }, [data, filter]);

  const handleDownload = async (
    album: ExternalArtistDetail["albums"][number],
  ) => {
    if (submittingIds[album.externalId]) return;
    setSubmittingIds((prev) => ({ ...prev, [album.externalId]: true }));
    try {
      await downloadExternalAlbum({
        externalId: album.externalId,
        title: album.title,
        artist: album.artist,
      });
      setQueuedIds((prev) => ({ ...prev, [album.externalId]: true }));
      await loadArtist(true);
    } catch (err) {
      console.error("Erro ao enfileirar download do álbum externo:", err);
    } finally {
      setSubmittingIds((prev) => {
        const next = { ...prev };
        delete next[album.externalId];
        return next;
      });
    }
  };

  if (loading) {
    return (
      <section className="external-artist-screen">
        <p className="external-feedback-text">Carregando artista...</p>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="external-artist-screen">
        <p className="external-feedback-text">
          {error || "Artista não encontrado no catálogo externo."}
        </p>
      </section>
    );
  }

  return (
    <section className="external-artist-screen">
      <div className="external-artist-header">
        {data.artist.image ? (
          <img
            src={data.artist.image}
            alt={data.artist.name}
            className="external-artist-photo"
          />
        ) : (
          <div className="external-artist-photo external-artist-photo-fallback">
            <Ph.User size={56} color="#888888" />
          </div>
        )}

        <div className="external-artist-info">
          <p className="external-catalog-badge">CATÁLOGO EXTERNO</p>
          <h1>{data.artist.name}</h1>
        </div>
      </div>

      <div className="external-filter-row">
        <button
          type="button"
          className={`external-filter-pill ${filter === "all" ? "active" : ""}`}
          onClick={() => setFilter("all")}
        >
          Todos
        </button>
        <button
          type="button"
          className={`external-filter-pill ${filter === "album" ? "active" : ""}`}
          onClick={() => setFilter("album")}
        >
          Álbuns
        </button>
        <button
          type="button"
          className={`external-filter-pill ${filter === "single_ep" ? "active" : ""}`}
          onClick={() => setFilter("single_ep")}
        >
          Singles e EPs
        </button>
      </div>

      {filteredAlbums.length === 0 ? (
        <p className="external-feedback-text">
          Nenhum lançamento encontrado neste filtro.
        </p>
      ) : (
        <div className="external-albums-grid">
          {filteredAlbums.map((album) => {
            const isSubmitting = Boolean(submittingIds[album.externalId]);
            const status: ExternalDownloadStatus | undefined =
              queuedIds[album.externalId] ? "queued" : album.downloadStatus;
            const isDisabled =
              isSubmitting ||
              status === "queued" ||
              status === "downloading" ||
              status === "downloaded";

            const typeLabel =
              album.albumType === "ep"
                ? "EP"
                : album.albumType === "single"
                  ? "Single"
                  : "Álbum";
            const subtitle = album.year ? `${typeLabel} • ${album.year}` : typeLabel;

            return (
              <Card
                key={album.externalId}
                asDiv
                ariaLabel={album.title}
                onClick={() =>
                  navigate(
                    `/external/albums/${encodeURIComponent(album.externalId)}`,
                  )
                }
              >
                <div className="external-cover-wrapper">
                  <Card.Cover shape="square" src={album.image} alt={album.title} />
                  <button
                    type="button"
                    className={`external-download-btn ${status || ""} ${isSubmitting ? "submitting" : ""}`.trim()}
                    disabled={isDisabled}
                    aria-label={
                      status === "downloaded"
                        ? "Baixado no servidor"
                        : status === "downloading"
                          ? "Baixando no servidor"
                          : status === "queued"
                            ? "Na fila do servidor"
                            : "Baixar no servidor"
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDownload(album);
                    }}
                  >
                    {isSubmitting ? (
                      <Ph.CircleNotch size={18} weight="bold" className="spin" />
                    ) : status === "downloading" ? (
                      <Ph.Spinner size={18} weight="bold" className="spin" />
                    ) : status === "queued" ? (
                      <Ph.Clock size={18} weight="bold" />
                    ) : status === "downloaded" ? (
                      <Ph.Check size={18} weight="bold" color="#fd59ca" />
                    ) : (
                      <Ph.DownloadSimple size={18} weight="bold" />
                    )}
                  </button>
                </div>
                <Card.Content align="left">
                  <Card.Title>{album.title}</Card.Title>
                  <Card.Subtitle>{subtitle}</Card.Subtitle>
                </Card.Content>
              </Card>
            );
          })}
        </div>
      )}

      {hasMore && (
        <div ref={sentinelRef} className="external-load-more-row">
          <button
            type="button"
            className="external-load-more-btn"
            disabled={loadingMore}
            onClick={() => void loadNextPage()}
          >
            {loadingMore ? "Carregando mais..." : "Carregar mais"}
          </button>
        </div>
      )}
    </section>
  );
}
