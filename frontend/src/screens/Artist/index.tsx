import { useContext, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as Ph from "phosphor-react";
import { Album, Artist } from "../Home";
import { Track } from "../Album";
import {
  ArtistRadio,
  followArtist,
  getArtist,
  getArtistAlbums,
  getArtistFavorites,
  getArtistRadio,
  getArtistReleases,
  ReleaseItem,
  syncArtistReleases,
  unfollowArtist,
} from "../../api/client";
import { AlbumCard, Card } from "../../components/Card";
import { PlaylistContext } from "../../context/PlaylistContext";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import "./styles.css";

type ArtistDetailData = {
  artist: Artist | null;
  albums: Album[];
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
      const [artist, albums, favRes, releases, radioRes] = await Promise.all([
        getArtist(artistId!).catch(() => null),
        getArtistAlbums(artistId!).catch(() => []),
        getArtistFavorites(artistId!).catch(() => ({
          artist: null,
          tracks: [],
        })),
        getArtistReleases(artistId!).catch(() => []),
        getArtistRadio(artistId!).catch(() => ({ radio: null, tracks: [] })),
      ]);
      return {
        artist,
        albums,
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
  const likedTracks = detail?.likedTracks ?? [];
  const releases = detail?.releases ?? [];
  const radio = detail?.radio ?? null;

  const [isFollowed, setIsFollowed] = useState(false);
  const [togglingFollow, setTogglingFollow] = useState(false);
  const [syncingReleases, setSyncingReleases] = useState(false);
  const [releaseSyncMessage, setReleaseSyncMessage] = useState("");

  useEffect(() => {
    setIsFollowed(Boolean(artist?.isFollowed));
    setReleaseSyncMessage("");
  }, [artist?.isFollowed, artistId]);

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
        await followArtist(artistId);
      }
      patchQueryData<ArtistDetailData>(queryKey, (current) => ({
        ...current,
        artist: current.artist
          ? { ...current.artist, isFollowed: !prev }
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
          <img
            className="artist-photo"
            src={artist.coverPath || undefined}
            alt={artist.name}
          />
          <span className="artist-follow-badge" aria-hidden="true">
            {isFollowed ? (
              <Ph.Check size={16} weight="bold" color="#fd59ca" />
            ) : (
              <Ph.Plus size={16} weight="bold" color="#ffffff" />
            )}
          </span>
        </button>
        <div className="artist-header-texts">
          <h1>{artist.name}</h1>
          <div className="artist-header-actions">
            <button
              type="button"
              className="artist-sync-releases-btn"
              disabled={syncingReleases}
              onClick={handleSyncReleases}
            >
              <Ph.ArrowsClockwise
                size={16}
                weight="bold"
                color="#ffffff"
                className={syncingReleases ? "spin" : ""}
              />
              <span>
                {syncingReleases ? "Verificando..." : "Verificar lançamentos"}
              </span>
            </button>
            {releaseSyncMessage && (
              <span className="artist-sync-releases-feedback">
                {releaseSyncMessage}
              </span>
            )}
          </div>
        </div>
      </header>
      {likedTracks.length > 0 && (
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
                <Ph.MusicNoteSimple size={20} weight="bold" color="#888888" />
              </div>
            )}
            <span className="artist-liked-badge" aria-hidden="true">
              <Ph.Heart size={11} weight="fill" color="#fd59ca" />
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
            color="#ffffff"
            className="artist-liked-caret"
          />
        </div>
      )}
      <h2>Rádio</h2>
      <div className="content-items">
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
            <Ph.Broadcast size={11} weight="bold" color="#fd59ca" />
            RÁDIO
          </span>
        </div>
      </div>
      {releases.length > 0 && (
        <>
          <h2>Lançamentos</h2>
          <div className="content-items">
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
          </div>
        </>
      )}
      <h2>Álbuns</h2>
      <div className="content-items">
        {albums.map((al) => (
          <AlbumCard
            key={al.id}
            album={al}
            onClick={() => navigate(`/albums/${al.id}`)}
          />
        ))}
      </div>
    </section>
  );
}
