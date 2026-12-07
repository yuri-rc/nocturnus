import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Album, Artist } from "../Home";
import {
  getArtist,
  getArtistAlbums,
  getArtistReleases,
  ReleaseItem,
} from "../../api/client";
import { AlbumCard, Card } from "../../components/Card";
import "./styles.css";

export function ArtistComponent() {
  const { artistId } = useParams();
  const navigate = useNavigate();
  const [artist, setArtist] = useState<Artist | null>(null);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [releases, setReleases] = useState<ReleaseItem[]>([]);

  useEffect(() => {
    if (!artistId) return;
    getArtist(artistId)
      .then(setArtist)
      .catch(() => setArtist(null));
    getArtistAlbums(artistId)
      .then(setAlbums)
      .catch(() => setAlbums([]));
    getArtistReleases(artistId)
      .then(setReleases)
      .catch(() => setReleases([]));
  }, [artistId]);

  if (!artist) return null;

  return (
    <section className="artist-detail">
      <header className="artist-header">
        <img className="artist-photo" src={artist.coverPath || undefined} />
        <h1>{artist.name}</h1>
      </header>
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
