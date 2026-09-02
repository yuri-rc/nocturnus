import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Album } from "../Home";
import { getAlbums } from "../../api/client";
import { AlbumCard } from "../../components/Card";
import "./styles.css";

export function AlbumsComponent() {
  const navigate = useNavigate();
  const [albums, setAlbums] = useState<Album[]>([]);

  const handleFetchAlbum = async () => {
    const list = await getAlbums();
    setAlbums(list);
  };

  useEffect(() => {
    handleFetchAlbum();
  }, []);

  return (
    <section className="albums">
      <h1>Albuns</h1>
      <div className="content-items">
        {albums.map((album) => (
          <AlbumCard
            key={album.id}
            album={album}
            onClick={() => navigate(`/albums/${album.id}`)}
            onArtistClick={() => {
              if (album.artist?.id) navigate(`/artists/${album.artist.id}`);
            }}
          />
        ))}
      </div>
    </section>
  );
}
