import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as Ph from "phosphor-react";
import { Album, Artist } from "../Home";
import { Track } from "../Album";
import {
  ArtistRadio,
  followArtist,
  getArtist,
  getArtistAlbumsPage,
  getArtistFavorites,
  getArtistRadio,
  getArtistReleases,
  ReleaseItem,
  syncArtistReleases,
  unfollowArtist,
} from "../../api/client";
import { AlbumCard, Card } from "../../components/Card";
import logomark from "../../assets/nocturnos_logomark.svg";
import { HorizontalCarousel } from "../../components/HorizontalCarousel";
import { PlaylistContext } from "../../context/PlaylistContext";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import "./styles.css";

type ArtistDetailData = {
  artist: Artist | null;
  albums: Album[];
  nextCursor: string | null;
  hasMore: boolean;
  likedTracks: Track[];
  releases: ReleaseItem[];
  radio: ArtistRadio | null;
};

export function ArtistComponent() {
  const { artistId } = useParams();
  const navigate = useNavigate();
  const { activeProfile } = useContext(ProfileContext);
  const { favoriteIds } = useContext(PlaylistContext);
  const prevFavoriteIdsRef = useRef<Set<string> | null>(null);

  const queryKey = `artist:${activeProfile?.id ?? "anon"}:${artistId ?? ""}`;
  const { data: detail, refetch } = useCachedQuery<ArtistDetailData>({
    key: queryKey,
    domains: ["library", "favorites", "radio", "releases"],
    staleTimeMs: 45_000,
    enabled: Boolean(artistId && activeProfile),
    fetcher: async () => {
      const artist = await getArtist(artistId!).catch(() => null);
      const isLocal = artist ? artist.isLocal !== false : !artistId!.startsWith("td:") && !artistId!.startsWith("dz:");
      const [albumsPage, favRes, releases, radioRes] = await Promise.all([
        getArtistAlbumsPage(artistId!).catch(() => ({
          albums: [],
          nextCursor: null,
          hasMore: false,
        })),
        isLocal
          ? getArtistFavorites(artistId!).catch(() => ({
              artist: null,
              tracks: [],
            }))
          : Promise.resolve({ artist: null, tracks: [] }),
        isLocal ? getArtistReleases(artistId!).catch(() => []) : Promise.resolve([]),
        isLocal
          ? getArtistRadio(artistId!).catch(() => ({ radio: null, tracks: [] }))
          : Promise.resolve({ radio: null, tracks: [] }),
      ]);
      return {
        artist,
        albums: albumsPage.albums,
        nextCursor: albumsPage.nextCursor,
        hasMore: albumsPage.hasMore,
        likedTracks: favRes.tracks,
        releases,
        radio: radioRes.radio,
      };
    },
  });

  useEffect(() => {
    prevFavoriteIdsRef.current = null;
  }, [queryKey]);

  useEffect(() => {
    const prev = prevFavoriteIdsRef.current;
    prevFavoriteIdsRef.current = favoriteIds;
    if (!prev) return;

    patchQueryData<ArtistDetailData>(queryKey, (current) => ({
      ...current,
      likedTracks: current.likedTracks.filter((t) => favoriteIds.has(t.id)),
    }));

    let hasAdded = false;
    favoriteIds.forEach((id) => {
      if (!prev.has(id)) hasAdded = true;
    });
    if (hasAdded) {
      void refetch({ force: true });
    }
  }, [favoriteIds, queryKey, refetch]);

  const artist = detail?.artist ?? null;
  const albums = detail?.albums ?? [];
  const nextCursor = detail?.nextCursor ?? null;
  const hasMore = Boolean(detail?.hasMore);
  const likedTracks = detail?.likedTracks ?? [];
  const releases = detail?.releases ?? [];
  const radio = detail?.radio ?? null;
  const isLocalArtist = artist ? artist.isLocal !== false : false;

  const [isFollowed, setIsFollowed] = useState(false);
  const [togglingFollow, setTogglingFollow] = useState(false);
  const [syncingReleases, setSyncingReleases] = useState(false);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [releaseSyncMessage, setReleaseSyncMessage] = useState("");
  const [photoError, setPhotoError] = useState(false);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setIsFollowed(Boolean(artist?.isFollowed));
    setReleaseSyncMessage("");
    setPhotoError(false);
  }, [artist?.isFollowed, artist?.coverPath, artistId]);

  const handleLoadMore = useCallback(async () => {
    if (!artistId || !hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await getArtistAlbumsPage(artistId, { cursor: nextCursor });
      patchQueryData<ArtistDetailData>(queryKey, (current) => {
        const seen = new Set(current.albums.map((a) => a.id));
        const appended = page.albums.filter((a) => !seen.has(a.id));
        return {
          ...current,
          albums: [...current.albums, ...appended],
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
        };
      });
    } catch {
      // ignore pagination error
    } finally {
      setLoadingMore(false);
    }
  }, [artistId, hasMore, nextCursor, loadingMore, queryKey]);

  useEffect(() => {
    const el = loadMoreSentinelRef.current;
    if (!el || !hasMore || loadingMore) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void handleLoadMore();
        }
      },
      { rootMargin: "300px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loadingMore, handleLoadMore]);

  const handleRefreshCatalog = async () => {
    if (!artistId || refreshingCatalog) return;
    setRefreshingCatalog(true);
    try {
      const [freshArtist, freshAlbums] = await Promise.all([
        getArtist(artistId, { refresh: true }),
        getArtistAlbumsPage(artistId, { refresh: true }),
      ]);
      patchQueryData<ArtistDetailData>(queryKey, (current) => ({
        ...current,
        artist: freshArtist,
        albums: freshAlbums.albums,
        nextCursor: freshAlbums.nextCursor,
        hasMore: freshAlbums.hasMore,
      }));
    } catch {
      // ignore transient error
    } finally {
      setRefreshingCatalog(false);
    }
  };

  const handleSyncReleases = async () => {
    if (!artistId || syncingReleases) return;
    setSyncingReleases(true);
    setReleaseSyncMessage("");
    try {
      const res = await syncArtistReleases(artistId);
      await refetch({ force: true });
      setReleaseSyncMessage(
        res.insertedReleases > 0
          ? `${res.insertedReleases} novo(s) lançamento(s) encontrado(s).`
          : "Nenhum lançamento novo encontrado.",
      );
    } catch (err: any) {
      setReleaseSyncMessage(
        err?.response?.status === 429
          ? "Limite temporário da API atingido. Tente novamente em instantes."
          : "Não foi possível verificar lançamentos agora.",
      );
    } finally {
      setSyncingReleases(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!artistId || togglingFollow) return;
    const prev = isFollowed;
    setIsFollowed(!prev);
    setTogglingFollow(true);
    try {
      if (prev) {
        await unfollowArtist(artistId);
      } else {
        const res = await followArtist(artistId, {
          name: artist?.name,
          image: artist?.coverPath,
        });
        if (res?.artistId && res.artistId !== artistId) {
          navigate(`/artists/${encodeURIComponent(res.artistId)}`, {
            replace: true,
          });
        }
      }
      patchQueryData<ArtistDetailData>(queryKey, (current) => ({
        ...current,
        artist: current.artist
          ? { ...current.artist, isFollowed: !prev, isLocal: true }
          : current.artist,
      }));
    } catch {
      setIsFollowed(prev);
    } finally {
      setTogglingFollow(false);
    }
  };

  if (!artist) return null;

  const radioSubtitle = (() => {
    if (!radio || radio.status === "idle") {
      return "Toque para gerar";
    }
    if (radio.status === "generating") {
      return `Gerando • ${radio.readyCount}/${radio.targetCount}`;
    }
    if (radio.featuredArtists.length >= 2) {
      return `Com ${radio.featuredArtists[0]}, ${radio.featuredArtists[1]} e mais`;
    }
    if (radio.featuredArtists.length === 1) {
      return `Com ${radio.featuredArtists[0]} e mais`;
    }
    return `${radio.readyCount} ${radio.readyCount === 1 ? "música" : "músicas"}`;
  })();

  return (
    <section className="artist-detail">
      <header className="artist-header">
        <button
          type="button"
          className={`artist-photo-follow ${isFollowed ? "following" : ""}`}
          disabled={togglingFollow}
          onClick={handleToggleFollow}
          title={isFollowed ? "Deixar de seguir" : "Seguir"}
          aria-label={isFollowed ? "Deixar de seguir" : "Seguir"}
        >
          {artist.coverPath && !photoError ? (
            <img
              className="artist-photo"
              src={artist.coverPath}
              alt={artist.name}
              onError={() => setPhotoError(true)}
            />
          ) : (
            <div className="artist-photo artist-photo--empty">
              <img
                src={logomark}
                alt="Nocturnus"
                className="artist-photo-logomark"
              />
            </div>
          )}
          <span className="artist-follow-badge" aria-hidden="true">
            {isFollowed ? (
              <Ph.Check size={16} weight="bold" style={{ color: "var(--icon-active)" }} />
            ) : (
              <Ph.Plus size={16} weight="bold" style={{ color: "var(--icon-default)" }} />
            )}
          </span>
        </button>
        <div className="artist-header-texts">
          <h1>{artist.name}</h1>
          <div className="artist-header-actions">
            {isLocalArtist && (
              <button
                type="button"
                className="artist-sync-releases-btn"
                disabled={syncingReleases}
                onClick={handleSyncReleases}
              >
                <Ph.ArrowsClockwise
                  size={16}
                  weight="bold"
                  style={{ color: "var(--icon-default)" }}
                  className={syncingReleases ? "spin" : ""}
                />
                <span>
                  {syncingReleases ? "Verificando..." : "Verificar lançamentos"}
                </span>
              </button>
            )}
            {artist.externalId && (
              <button
                type="button"
                className="artist-sync-releases-btn"
                disabled={refreshingCatalog}
                onClick={handleRefreshCatalog}
              >
                <Ph.ArrowsClockwise
                  size={16}
                  weight="bold"
                  style={{ color: "var(--icon-default)" }}
                  className={refreshingCatalog ? "spin" : ""}
                />
                <span>
                  {refreshingCatalog ? "Atualizando..." : "Atualizar catálogo"}
                </span>
              </button>
            )}
            {releaseSyncMessage && (
              <span className="artist-sync-releases-feedback">
                {releaseSyncMessage}
              </span>
            )}
          </div>
        </div>
      </header>
      {isLocalArtist && likedTracks.length > 0 && (
        <div
          className="artist-liked-banner"
          role="button"
          tabIndex={0}
          onClick={() => navigate(`/artists/${artistId}/favorites`)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              navigate(`/artists/${artistId}/favorites`);
            }
          }}
        >
          <div className="artist-liked-avatar-wrap">
            {artist.coverPath ? (
              <img
                className="artist-liked-avatar"
                src={artist.coverPath}
                alt={artist.name}
              />
            ) : (
              <div className="artist-liked-avatar-fallback">
                <Ph.MusicNoteSimple size={20} weight="bold" style={{ color: "var(--icon-muted)" }} />
              </div>
            )}
            <span className="artist-liked-badge" aria-hidden="true">
              <Ph.Heart size={11} weight="fill" style={{ color: "var(--icon-active)" }} />
            </span>
          </div>
          <div className="artist-liked-texts">
            <p className="artist-liked-title">Músicas curtidas</p>
            <p className="artist-liked-subtitle">
              Você curtiu {likedTracks.length}{" "}
              {likedTracks.length === 1 ? "música" : "músicas"} de {artist.name}
            </p>
          </div>
          <Ph.CaretRight
            size={20}
            weight="bold"
            style={{ color: "var(--icon-default)" }}
            className="artist-liked-caret"
          />
        </div>
      )}
      {isLocalArtist && (
        <>
          <h2>Rádio</h2>
          <HorizontalCarousel>
            <div className="artist-release-wrapper">
              <Card
                onClick={() => navigate(`/artists/${artistId}/radio`)}
                ariaLabel={`Rádio de ${artist.name}`}
              >
                <Card.Cover
                  shape="square"
                  src={artist.coverPath || undefined}
                  alt={`Rádio de ${artist.name}`}
                />
                <Card.Content align="left">
                  <Card.Title>Rádio de {artist.name}</Card.Title>
                  <Card.Subtitle>{radioSubtitle}</Card.Subtitle>
                </Card.Content>
              </Card>
              <span className="artist-release-badge artist-radio-pill">
                <Ph.Broadcast size={11} weight="bold" style={{ color: "var(--icon-active)" }} />
                RÁDIO
              </span>
            </div>
          </HorizontalCarousel>
        </>
      )}
      {releases.length > 0 && (
        <>
          <h2>Lançamentos</h2>
          <HorizontalCarousel>
            {releases.map((rel) => (
              <div key={rel.id} className="artist-release-wrapper">
                <Card
                  onClick={() => navigate(`/releases/${rel.id}`)}
                  ariaLabel={rel.title}
                >
                  <Card.Cover
                    shape="square"
                    src={rel.coverUrl}
                    alt={rel.title}
                  />
                  <Card.Content align="left">
                    <Card.Title>{rel.title}</Card.Title>
                    <Card.Subtitle>
                      {rel.releaseType === "ep"
                        ? "EP"
                        : rel.releaseType === "single"
                          ? "Single"
                          : "Álbum"}
                    </Card.Subtitle>
                  </Card.Content>
                </Card>
                <span className="artist-release-badge">
                  {rel.isSeen ? "LANÇAMENTO" : "NOVO"}
                </span>
              </div>
            ))}
          </HorizontalCarousel>
        </>
      )}
      {(() => {
        const fullAlbums = albums.filter(
          (a) => !a.albumType || a.albumType === "album",
        );
        const singlesAndEps = albums.filter(
          (a) => a.albumType === "single" || a.albumType === "ep",
        );
        const renderAlbumCards = (list: Album[]) =>
          list.map((al) => {
            const isRemote = al.availability === "remote";
            const targetId = al.localAlbumId || al.externalId || al.id;
            return (
              <div
                key={al.id}
                className={isRemote ? "artist-album-remote" : undefined}
              >
                <AlbumCard
                  album={al}
                  onClick={() =>
                    navigate(`/albums/${encodeURIComponent(targetId)}`)
                  }
                />
              </div>
            );
          });
        return (
          <>
            {(fullAlbums.length > 0 || singlesAndEps.length === 0) && (
              <>
                <h2>Álbuns</h2>
                <HorizontalCarousel>{renderAlbumCards(fullAlbums)}</HorizontalCarousel>
              </>
            )}
            {singlesAndEps.length > 0 && (
              <>
                <h2>Singles e EPs</h2>
                <HorizontalCarousel>
                  {renderAlbumCards(singlesAndEps)}
                </HorizontalCarousel>
              </>
            )}
          </>
        );
      })()}
      {hasMore && (
        <div ref={loadMoreSentinelRef} className="artist-load-more-sentinel">
          {loadingMore ? "Carregando mais..." : ""}
        </div>
      )}
    </section>
  );
}
