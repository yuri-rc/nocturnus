import { useContext } from "react";
import { useNavigate } from "react-router-dom";
import * as Ph from "phosphor-react";
import { PlaylistContext } from "../../context/PlaylistContext";
import { SearchContext } from "../../context/SearchContext";
import {
  getTrack,
  downloadAlbum,
  downloadTrack,
  type SearchItem,
} from "../../api/client";
import { Card } from "../../components/Card";
import "./styles.css";

export function Search() {
  const navigate = useNavigate();
  const { setPlaying, setPlaybackSource } = useContext(PlaylistContext);
  const {
    query,
    externalEnabled,
    setExternalEnabled,
    localResults,
    externalResults,
    loading,
    error,
  } = useContext(SearchContext);

  const items = externalEnabled ? externalResults : localResults;
  const albums = items.filter((i) => i.kind === "album");
  const tracks = items.filter((i) => i.kind === "track");
  const artists = !externalEnabled
    ? items.filter((i) => i.kind === "artist")
    : [];

  const playTrack = async (id?: string) => {
    if (!id) return;
    const t = await getTrack(id);
    setPlaying(t);
    setPlaybackSource({ type: "search" });
  };

  const downloadExternalAlbum = async (
    spotifyId: string | undefined,
    btn: HTMLButtonElement,
  ) => {
    if (!spotifyId) return;
    await downloadAlbum(spotifyId);
    btn.textContent = "✅ Na fila";
    btn.disabled = true;
  };

  const downloadExternalTrack = async (
    item: SearchItem,
    btn: HTMLButtonElement,
  ) => {
    if (item.kind !== "track") return;
    await downloadTrack({
      artist: item.artist,
      title: item.title,
      album: item.album,
      isrc: item.isrc,
      duration: item.duration,
    });
    btn.textContent = "✅ Na fila";
    btn.disabled = true;
  };

  const renderCard = (item: SearchItem, key: number) => {
    const cover = item.kind === "artist" ? item.image : item.cover;
    const label = item.kind === "artist" ? item.name : item.title;
    const sub = item.kind === "artist" ? "Artista" : item.artist;
    const isArtist = item.kind === "artist";

    return (
      <Card key={key} asDiv ariaLabel={label}>
        <Card.Cover
          shape={isArtist ? "circle" : "square"}
          src={cover}
          alt={label}
        />
        <Card.Content align={isArtist ? "center" : "left"}>
          <Card.Title>{label}</Card.Title>
          <Card.Subtitle>{sub}</Card.Subtitle>
          <Card.Extra>
            <div className="actions">
              {item.kind === "track" && item.local && (
                <button onClick={() => playTrack(item.id)}>▶ Tocar</button>
              )}
              {item.kind === "album" && item.local && item.id && (
                <button onClick={() => navigate(`/albums/${item.id}`)}>
                  Abrir álbum
                </button>
              )}
              {item.kind === "track" && item.local && item.albumId && (
                <button onClick={() => navigate(`/albums/${item.albumId}`)}>
                  Abrir álbum
                </button>
              )}
              {item.kind === "album" && !item.local && (
                <button
                  disabled={!item.spotifyId}
                  onClick={(e) =>
                    downloadExternalAlbum(item.spotifyId, e.currentTarget)
                  }
                >
                  ⬇ Baixar álbum
                </button>
              )}
              {item.kind === "track" && !item.local && (
                <button
                  onClick={(e) => downloadExternalTrack(item, e.currentTarget)}
                >
                  ⬇ Baixar faixa
                </button>
              )}
            </div>
          </Card.Extra>
        </Card.Content>
      </Card>
    );
  };

  return (
    <section className="search">
      {!query.trim() && (
        <p className="search-hint">
          Digite no campo de pesquisa acima para buscar músicas, álbuns e
          artistas.
        </p>
      )}

      {error && <p className="search-error">{error}</p>}
      {loading && <p className="search-hint">Buscando...</p>}
      {!loading && !error && query.trim() && items.length === 0 && (
        <p className="search-hint">
          Nenhum resultado encontrado para "{query}".
        </p>
      )}

      {!loading && albums.length > 0 && (
        <div className="search-section">
          <h1>Álbuns</h1>
          <div className="content-items">{albums.map(renderCard)}</div>
        </div>
      )}
      {!loading && tracks.length > 0 && (
        <div className="search-section">
          <h1>Músicas</h1>
          <div className="content-items">{tracks.map(renderCard)}</div>
        </div>
      )}
      {!loading && artists.length > 0 && (
        <div className="search-section">
          <h1>Artistas</h1>
          <div className="content-items">{artists.map(renderCard)}</div>
        </div>
      )}
    </section>
  );
}
