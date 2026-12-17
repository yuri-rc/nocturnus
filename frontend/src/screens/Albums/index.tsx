import { useContext } from "react";
import { useNavigate } from "react-router-dom";
import { Album } from "../Home";
import { getAlbums } from "../../api/client";
import { AlbumCard } from "../../components/Card";
import { HorizontalCarousel } from "../../components/HorizontalCarousel";
import { ProfileContext } from "../../context/ProfileContext";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import "./styles.css";

export function AlbumsComponent() {
  const navigate = useNavigate();
  const { activeProfile } = useContext(ProfileContext);
  const { data: albums } = useCachedQuery<Album[]>({
    key: `albums:${activeProfile?.id ?? "anon"}`,
    domains: ["library"],
    fetcher: getAlbums,
    staleTimeMs: 45_000,
    enabled: Boolean(activeProfile),
  });
  const albumList = albums ?? [];

  return (
    <section className="albums">
      <h1>Álbuns</h1>
      {albums !== undefined && albumList.length === 0 ? (
        <div className="library-empty-state">
          <p className="library-empty-title">Nenhum álbum salvo na sua biblioteca</p>
          <p className="library-empty-subtitle">
            Use a busca para encontrar e salvar álbuns do servidor.
          </p>
        </div>
      ) : (
        <HorizontalCarousel>
          {albumList.map((album) => (
            <AlbumCard
              key={album.id}
              album={album}
              onClick={() => navigate(`/albums/${album.id}`)}
              onArtistClick={() => {
                if (album.artist?.id) navigate(`/artists/${album.artist.id}`);
              }}
            />
          ))}
        </HorizontalCarousel>
      )}
    </section>
  );
}
