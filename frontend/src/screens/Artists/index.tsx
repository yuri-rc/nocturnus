import { useContext } from "react";
import { useNavigate } from "react-router-dom";
import { Artist } from "../Home";
import { getArtists } from "../../api/client";
import { ArtistCard } from "../../components/Card";
import { ProfileContext } from "../../context/ProfileContext";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import "./styles.css";

export function ArtistsComponent() {
  const navigate = useNavigate();
  const { activeProfile } = useContext(ProfileContext);
  const { data: artists = [] } = useCachedQuery<Artist[]>({
    key: `artists:${activeProfile?.id ?? "anon"}`,
    domains: ["library"],
    fetcher: getArtists,
    staleTimeMs: 45_000,
  });

  return (
    <section className="artists">
      <h1>Artistas</h1>
      <div className="content-items">
        {artists.map((a) => (
          <ArtistCard
            key={a.id}
            artist={a}
            onClick={() => navigate(`/artists/${a.id}`)}
          />
        ))}
      </div>
    </section>
  );
}
