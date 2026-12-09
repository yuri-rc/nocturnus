import { useContext } from "react";
import { useNavigate } from "react-router-dom";
import { Album } from "../Home";
import { getAlbums } from "../../api/client";
import { AlbumCard } from "../../components/Card";
import { ProfileContext } from "../../context/ProfileContext";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import "./styles.css";

export function AlbumsComponent() {
  const navigate = useNavigate();
  const { activeProfile } = useContext(ProfileContext);
  const { data: albums = [] } = useCachedQuery<Album[]>({
    key: `albums:${activeProfile?.id ?? "anon"}`,
    domains: ["library"],
    fetcher: getAlbums,
    staleTimeMs: 45_000,
  });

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
