import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as Ph from "phosphor-react";
import { Album, Artist } from "../Home";
import { Track } from "../Album";
import { getArtist, getArtistAlbums, getArtistFavorites } from "../../api/client";
import { AlbumCard } from "../../components/Card";
import { PlaylistContext } from "../../context/PlaylistContext";
import { ProfileContext } from "../../context/ProfileContext";
import "./styles.css";

export function ArtistComponent() {
  const { artistId } = useParams();
  const navigate = useNavigate();
  const { activeProfile, profileVersion } = useContext(ProfileContext);
  const { favoriteIds } = useContext(PlaylistContext);
  const [artist, setArtist] = useState<Artist | null>(null);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const prevFavoriteIdsRef = useRef<Set<string> | null>(null);

  const loadLikedTracks = useCallback(() => {
    if (!artistId || !activeProfile) {
      setLikedTracks([]);
      return;
    }
    getArtistFavorites(artistId)
      .then((res) => setLikedTracks(res.tracks))
      .catch(() => setLikedTracks([]));
  }, [artistId, activeProfile?.id, profileVersion]);

  useEffect(() => {
    if (!artistId) return;
    getArtist(artistId)
      .then(setArtist)
      .catch(() => setArtist(null));
    getArtistAlbums(artistId)
      .then(setAlbums)
      .catch(() => setAlbums([]));
  }, [artistId]);

  useEffect(() => {
    prevFavoriteIdsRef.current = null;
    loadLikedTracks();
  }, [loadLikedTracks]);

  useEffect(() => {
    const prev = prevFavoriteIdsRef.current;
    prevFavoriteIdsRef.current = favoriteIds;
    if (!prev) return;

    setLikedTracks((current) => current.filter((t) => favoriteIds.has(t.id)));

    let hasAdded = false;
    favoriteIds.forEach((id) => {
      if (!prev.has(id)) hasAdded = true;
    });
    if (hasAdded) {
      loadLikedTracks();
    }
  }, [favoriteIds, loadLikedTracks]);

  if (!artist) return null;

  return (
    <section className="artist-detail">
      <header className="artist-header">
        <img className="artist-photo" src={artist.coverPath || undefined} />
        <h1>{artist.name}</h1>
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
            color="#888888"
            className="artist-liked-caret"
          />
        </div>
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
