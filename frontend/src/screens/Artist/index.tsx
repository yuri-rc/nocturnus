import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Album, Artist } from "../Home";
import { getArtist, getArtistAlbums } from "../../api/client";
import { AlbumCard } from "../../components/Card";
import "./styles.css";

export function ArtistComponent() {
  const { artistId } = useParams();
  const navigate = useNavigate();
  const [artist, setArtist] = useState<Artist | null>(null);
  const [albums, setAlbums] = useState<Album[]>([]);

  useEffect(() => {
    if (!artistId) return;
    getArtist(artistId)
      .then(setArtist)
      .catch(() => setArtist(null));
    getArtistAlbums(artistId)
      .then(setAlbums)
      .catch(() => setAlbums([]));
  }, [artistId]);

  if (!artist) return null;

  return (
    <section className="artist-detail">
      <header className="artist-header">
        <img className="artist-photo" src={artist.coverPath || undefined} />
        <h1>{artist.name}</h1>
      </header>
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
