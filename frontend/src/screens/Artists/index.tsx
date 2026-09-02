import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Artist } from "../Home";
import { getArtists } from "../../api/client";
import { ArtistCard } from "../../components/Card";
import "./styles.css";

export function ArtistsComponent() {
  const navigate = useNavigate();
  const [artists, setArtists] = useState<Artist[]>([]);

  useEffect(() => {
    getArtists()
      .then(setArtists)
      .catch(() => setArtists([]));
  }, []);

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
