import { useContext } from "react";
import { useNavigate } from "react-router-dom";
import { Artist } from "../Home";
import { getArtists } from "../../api/client";
import { ArtistCard } from "../../components/Card";
import { HorizontalCarousel } from "../../components/HorizontalCarousel";
import { StateView } from "../../components/ui";
import { ProfileContext } from "../../context/ProfileContext";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import "./styles.css";

export function ArtistsComponent() {
  const navigate = useNavigate();
  const { activeProfile } = useContext(ProfileContext);
  const { data: artists } = useCachedQuery<Artist[]>({
    key: `artists:${activeProfile?.id ?? "anon"}`,
    domains: ["library"],
    fetcher: getArtists,
    staleTimeMs: 45_000,
    enabled: Boolean(activeProfile),
  });
  const artistList = artists ?? [];

  return (
    <section className="artists">
      <h1>Artistas</h1>
      {artists !== undefined && artistList.length === 0 ? (
        <StateView
          variant="empty"
          title="Nenhum artista seguido ainda"
          description="Use a busca para encontrar e seguir artistas do servidor."
        />
      ) : (
        <HorizontalCarousel>
          {artistList.map((a) => (
            <ArtistCard
              key={a.id}
              artist={a}
              onClick={() => navigate(`/artists/${a.id}`)}
            />
          ))}
        </HorizontalCarousel>
      )}
    </section>
  );
}
