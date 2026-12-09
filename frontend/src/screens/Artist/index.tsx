import { useContext, useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as Ph from "phosphor-react";
import { Album, Artist } from "../Home";
import { Track } from "../Album";
import {
  ArtistRadio,
  getArtist,
  getArtistAlbums,
  getArtistFavorites,
  getArtistRadio,
  getArtistReleases,
  ReleaseItem,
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

  if (!artist) return null;

  const radioSubtitle = (() => {
    if (!radio || radio.status === "idle") {
      return "Toque para gerar uma mix de descoberta";
    }
    if (radio.status === "generating") {
      return `Gerando rádio • ${radio.readyCount}/${radio.targetCount} faixas prontas...`;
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
        <img className="artist-photo" src={artist.coverPath || undefined} />
        <h1>{artist.name}</h1>
      </header>
      <div
        className="artist-radio-card"
        role="button"
        tabIndex={0}
        onClick={() => navigate(`/artists/${artistId}/radio`)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            navigate(`/artists/${artistId}/radio`);
          }
        }}
      >
        <div className="artist-radio-avatar-wrap">
          {artist.coverPath ? (
            <img
              className="artist-radio-avatar"
              src={artist.coverPath}
              alt={artist.name}
            />
          ) : (
            <div className="artist-radio-avatar-fallback">
              <Ph.Broadcast size={22} weight="bold" color="#fd59ca" />
            </div>
          )}
          <span className="artist-radio-badge" aria-hidden="true">
            <Ph.Broadcast size={12} weight="bold" color="#fd59ca" />
          </span>
        </div>
        <div className="artist-radio-texts">
          <span className="artist-radio-label">RÁDIO</span>
          <p className="artist-radio-title">Rádio de {artist.name}</p>
          <p className="artist-radio-subtitle">{radioSubtitle}</p>
        </div>
        <Ph.CaretRight
          size={18}
          weight="bold"
          color="#888888"
          className="artist-radio-caret"
        />
      </div>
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
            color="#888888"
            className="artist-liked-caret"
          />
        </div>
      )}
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
