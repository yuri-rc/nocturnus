import { useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as Ph from "phosphor-react";
import { PlaylistContext } from "../../context/PlaylistContext";
import { SearchContext } from "../../context/SearchContext";
import {
  getTrack,
  searchExternal,
  getDownloadSessions,
  downloadAlbum,
  downloadTrack,
  type SearchItem,
  type SearchSectionKey,
  type ExternalDownloadStatus,
  type DownloadSession,
} from "../../api/client";
import { Card } from "../../components/Card";
import "./styles.css";

const norm = (s?: string | null) =>
  String(s || "")
    .trim()
    .toLowerCase();

export function Search() {
  const navigate = useNavigate();
  const { setPlaying, setPlaybackSource } = useContext(PlaylistContext);
  const {
    query,
    localResults,
    externalResults,
    localSectionOrder,
    externalSectionOrder,
    loading,
    loadingExternal,
    error,
  } = useContext(SearchContext);

  const [submittingKeys, setSubmittingKeys] = useState<Record<string, boolean>>({});
  const [queuedKeys, setQueuedKeys] = useState<Record<string, boolean>>({});
  const [refreshedExternal, setRefreshedExternal] = useState<SearchItem[] | null>(
    null,
  );
  const [sessions, setSessions] = useState<DownloadSession[]>([]);

  useEffect(() => {
    setRefreshedExternal(null);
    setQueuedKeys({});
  }, [externalResults, query]);

  const effectiveExternal = refreshedExternal ?? externalResults;

  const { artists, albums, tracks, activeSectionOrder } = useMemo(() => {
    const localArtists = localResults.filter((i) => i.kind === "artist");
    const localAlbums = localResults.filter((i) => i.kind === "album");
    const localTracks = localResults.filter((i) => i.kind === "track");

    const localArtistIds = new Set(localArtists.map((a) => a.id).filter(Boolean));
    const localArtistNames = new Set(localArtists.map((a) => norm(a.name)));
    const localAlbumIds = new Set(localAlbums.map((a) => a.id).filter(Boolean));
    const localAlbumKeys = new Set(
      localAlbums.map((a) => `${norm(a.artist)}::${norm(a.title)}`),
    );
    const localTrackIds = new Set(localTracks.map((t) => t.id).filter(Boolean));
    const localTrackIsrcs = new Set(
      localTracks.map((t) => (t.kind === "track" ? norm(t.isrc) : "")).filter(Boolean),
    );
    const localTrackKeys = new Set(
      localTracks.map((t) => `${norm(t.artist)}::${norm(t.title)}`),
    );

    const dedupedExtArtists = effectiveExternal.filter((i) => {
      if (i.kind !== "artist") return false;
      if (localArtistNames.has(norm(i.name))) return false;
      return !(i as any).localArtistId || !localArtistIds.has((i as any).localArtistId);
    });

    const dedupedExtAlbums = effectiveExternal.filter((i) => {
      if (i.kind !== "album") return false;
      if (i.localAlbumId && localAlbumIds.has(i.localAlbumId)) return false;
      if (localAlbumKeys.has(`${norm(i.artist)}::${norm(i.title)}`)) return false;
      return true;
    });

    const dedupedExtTracks = effectiveExternal.filter((i) => {
      if (i.kind !== "track") return false;
      if (i.localTrackId && localTrackIds.has(i.localTrackId)) return false;
      if (i.isrc && localTrackIsrcs.has(norm(i.isrc))) return false;
      if (localTrackKeys.has(`${norm(i.artist)}::${norm(i.title)}`)) return false;
      return true;
    });

    return {
      artists: [...localArtists, ...dedupedExtArtists],
      albums: [...localAlbums, ...dedupedExtAlbums],
      tracks: [...localTracks, ...dedupedExtTracks],
      activeSectionOrder:
        localResults.length > 0 ? localSectionOrder : externalSectionOrder,
    };
  }, [localResults, effectiveExternal, localSectionOrder, externalSectionOrder]);

  const itemsCount = artists.length + albums.length + tracks.length;

  const playTrack = async (id?: string) => {
    if (!id) return;
    const t = await getTrack(id);
    setPlaying(t);
    setPlaybackSource({ type: "search" });
  };

  const getExternalItemKey = (item: SearchItem, fallbackIndex: number) => {
    if (item.kind === "album") {
      return `album:${item.externalId ?? `${item.artist}-${item.title}-${fallbackIndex}`}`;
    }
    if (item.kind === "track") {
      return `track:${item.isrc ?? item.externalId ?? `${item.artist}-${item.title}-${fallbackIndex}`}`;
    }
    return `artist:${item.name}-${fallbackIndex}`;
  };

  const hasActiveDownloads = useMemo(() => {
    if (Object.keys(queuedKeys).length > 0) return true;
    return effectiveExternal.some(
      (i) =>
        i.kind !== "artist" &&
        (i.downloadStatus === "queued" || i.downloadStatus === "downloading"),
    );
  }, [queuedKeys, effectiveExternal]);

  useEffect(() => {
    if (!query.trim() || !hasActiveDownloads) return;

    let cancelled = false;
    const poll = async () => {
      try {
        const activeSessions = await getDownloadSessions();
        if (cancelled) return;
        setSessions(activeSessions);

        const stillActive = activeSessions.some(
          (s) => s.pending > 0 || s.running > 0,
        );
        if (!stillActive) {
          const fresh = await searchExternal(query.trim());
          if (!cancelled) {
            setRefreshedExternal(fresh.external);
            setQueuedKeys({});
          }
        }
      } catch {
        // Ignore transient polling errors
      }
    };

    poll();
    const id = window.setInterval(poll, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [query, hasActiveDownloads]);

  const sessionStatusByKey = useMemo(() => {
    const map = new Map<string, ExternalDownloadStatus>();
    for (const s of sessions) {
      if (s.running === 0 && s.pending === 0) continue;
      const albumStatus: ExternalDownloadStatus =
        s.running > 0 ? "downloading" : "queued";
      if (s.artist && s.title) {
        map.set(`album:${norm(s.artist)}::${norm(s.title)}`, albumStatus);
      }
      for (const t of s.tracks) {
        if (t.status !== "running" && t.status !== "pending") continue;
        const trackStatus: ExternalDownloadStatus =
          t.status === "running" ? "downloading" : "queued";
        if (t.isrc) {
          map.set(`isrc:${norm(t.isrc)}`, trackStatus);
        }
        if (t.artist && t.title) {
          map.set(`track:${norm(t.artist)}::${norm(t.title)}`, trackStatus);
        }
      }
    }
    return map;
  }, [sessions]);

  const resolveExternalStatus = (
    item: SearchItem,
    itemKey: string,
  ): ExternalDownloadStatus | undefined => {
    if (item.local || item.kind === "artist") return undefined;

    if (item.kind === "album") {
      const live = sessionStatusByKey.get(
        `album:${norm(item.artist)}::${norm(item.title)}`,
      );
      if (live) return live;
    } else {
      const liveIsrc = item.isrc
        ? sessionStatusByKey.get(`isrc:${norm(item.isrc)}`)
        : undefined;
      const liveKey = sessionStatusByKey.get(
        `track:${norm(item.artist)}::${norm(item.title)}`,
      );
      if (liveIsrc || liveKey) return liveIsrc || liveKey;
    }

    if (queuedKeys[itemKey]) return "queued";
    return item.downloadStatus;
  };

  const handleExternalDownload = async (item: SearchItem, itemKey: string) => {
    if (item.local || submittingKeys[itemKey]) return;
    if (item.kind === "album" && !item.externalId) return;

    setSubmittingKeys((prev) => ({ ...prev, [itemKey]: true }));
    try {
      if (item.kind === "album" && item.externalId) {
        await downloadAlbum(item.externalId);
      } else if (item.kind === "track") {
        await downloadTrack({
          artist: item.artist,
          title: item.title,
          album: item.album,
          isrc: item.isrc,
          duration: item.duration,
          albumCoverUrl: item.cover,
        } as any);
      }
      setQueuedKeys((prev) => ({ ...prev, [itemKey]: true }));
    } finally {
      setSubmittingKeys((prev) => {
        const next = { ...prev };
        delete next[itemKey];
        return next;
      });
    }
  };

  const renderCard = (item: SearchItem, key: number) => {
    const cover = item.kind === "artist" ? item.image : item.cover;
    const label = item.kind === "artist" ? item.name : item.title;
    const sub =
      item.kind === "artist"
        ? item.local && item.isFollowed
          ? "Artista • Seguindo"
          : "Artista"
        : item.artist;
    const isArtist = item.kind === "artist";
    const isExternalDownloadable =
      !item.local && (item.kind === "album" || item.kind === "track");
    const itemKey = getExternalItemKey(item, key);
    const isSubmitting = !!submittingKeys[itemKey];
    const status = resolveExternalStatus(item, itemKey);

    const externalTargetId =
      !item.local && (item.kind === "artist" || item.kind === "album")
        ? item.externalId
        : undefined;

    const handleCardClick = () => {
      if (!item.local) {
        if (item.kind === "artist" && externalTargetId) {
          navigate(`/artists/${encodeURIComponent(externalTargetId)}`);
        } else if (item.kind === "album" && externalTargetId) {
          navigate(`/albums/${encodeURIComponent(externalTargetId)}`);
        }
        return;
      }
      if (item.kind === "album" && item.id) {
        navigate(`/albums/${item.id}`);
      } else if (item.kind === "artist" && item.id) {
        navigate(`/artists/${item.id}`);
      }
    };

    const isCardClickable =
      (!item.local && Boolean(externalTargetId)) ||
      (item.local &&
        (item.kind === "album" || item.kind === "artist") &&
        Boolean(item.id));

    const isDownloadDisabled =
      isSubmitting ||
      status === "queued" ||
      status === "downloading" ||
      status === "downloaded" ||
      (!status && item.kind === "album" && !item.externalId);

    const downloadLabel = isSubmitting
      ? "Adicionando à fila..."
      : status === "downloading"
        ? "Baixando..."
        : status === "queued"
          ? "Na fila de download"
          : status === "downloaded"
            ? "Já no servidor"
            : item.kind === "album"
              ? "Baixar álbum"
              : "Baixar faixa";

    const hasLocalActions =
      item.local &&
      (item.kind === "track" || (item.kind === "album" && item.id));

    return (
      <div
        key={key}
        className={!item.local ? "search-item-external" : undefined}
      >
        <Card
          asDiv
          ariaLabel={label}
          onClick={isCardClickable ? handleCardClick : undefined}
        >
        <div className="search-cover-wrapper">
          <Card.Cover
            shape={isArtist ? "circle" : "square"}
            src={cover}
            alt={label}
          />
          {isExternalDownloadable && (
            <button
              type="button"
              className={`external-download-btn ${status || ""} ${isSubmitting ? "submitting" : ""}`.trim()}
              disabled={isDownloadDisabled}
              aria-label={downloadLabel}
              title={downloadLabel}
              onClick={(e) => {
                e.stopPropagation();
                handleExternalDownload(item, itemKey);
              }}
            >
              {isSubmitting ? (
                <Ph.CircleNotch size={18} weight="bold" className="spin" />
              ) : status === "downloading" ? (
                <Ph.Spinner size={18} weight="bold" className="spin" />
              ) : status === "queued" ? (
                <Ph.Clock size={18} weight="bold" />
              ) : status === "downloaded" ? (
                <Ph.Check size={18} weight="bold" />
              ) : (
                <Ph.DownloadSimple size={18} weight="bold" />
              )}
            </button>
          )}
        </div>
        <Card.Content align={isArtist ? "center" : "left"}>
          <Card.Title>{label}</Card.Title>
          <Card.Subtitle>{sub}</Card.Subtitle>
          {hasLocalActions && (
            <Card.Extra>
              <div className="actions">
                {item.kind === "track" && item.local && (
                  <button onClick={() => playTrack(item.id)}>▶ Tocar</button>
                )}
                {item.kind === "album" && item.local && item.id && (
                  <button onClick={() => navigate(`/albums/${item.id}`)}>
                    Abrir álbum
                  </button>
                )}
                {item.kind === "track" && item.local && item.albumId && (
                  <button onClick={() => navigate(`/albums/${item.albumId}`)}>
                    Abrir álbum
                  </button>
                )}
              </div>
            </Card.Extra>
          )}
        </Card.Content>
        </Card>
      </div>
    );
  };

  return (
    <section className="search">
      {!query.trim() && (
        <p className="search-hint">
          Digite no campo de pesquisa acima para buscar músicas, álbuns e
          artistas.
        </p>
      )}

      {error && <p className="search-error">{error}</p>}
      {loading && <p className="search-hint">Buscando...</p>}
      {!loading && !loadingExternal && !error && query.trim() && itemsCount === 0 && (
        <p className="search-hint">
          Nenhum resultado encontrado para "{query}".
        </p>
      )}

      {!loading &&
        activeSectionOrder.map((sectionKey) => {
          if (sectionKey === "artists" && artists.length > 0) {
            return (
              <div key="artists" className="search-section">
                <h1>Artistas</h1>
                <div className="content-items">{artists.map(renderCard)}</div>
              </div>
            );
          }
          if (sectionKey === "albums" && albums.length > 0) {
            return (
              <div key="albums" className="search-section">
                <h1>Álbuns</h1>
                <div className="content-items">{albums.map(renderCard)}</div>
              </div>
            );
          }
          if (sectionKey === "tracks" && tracks.length > 0) {
            return (
              <div key="tracks" className="search-section">
                <h1>Músicas</h1>
                <div className="content-items">{tracks.map(renderCard)}</div>
              </div>
            );
          }
          return null;
        })}
    </section>
  );
}
