import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getRecentlyPlayed,
  getFrequentlyPlayed,
  HomeActivityItem,
} from "../../api/client";
import { Card } from "../../components/Card";
import "./styles.css";

export type Artist = {
  id: string;
  name: string;
  coverPath: string;
  createdAt: string;
};

export type Album = {
  id: string;
  title: string;
  folderPath: string;
  coverPath: string;
  year: number;
  createdAt: string;
  artist: Artist;
};

export function Home() {
  const navigate = useNavigate();

  const [recentlyPlayed, setRecentlyPlayed] = useState<HomeActivityItem[]>([]);
  const [frequentlyPlayed, setFrequentlyPlayed] = useState<HomeActivityItem[]>(
    [],
  );

  useEffect(() => {
    getRecentlyPlayed()
      .then(setRecentlyPlayed)
      .catch(() => {});
    getFrequentlyPlayed()
      .then(setFrequentlyPlayed)
      .catch(() => {});
  }, []);

  const handleItemClick = (item: HomeActivityItem) => {
    if (item.type === "album") {
      navigate(`/albums/${item.id}`);
    } else if (item.type === "playlist") {
      navigate(`/playlists/${item.id}`);
    } else if (item.type === "artist") {
      navigate(`/artists/${item.id}`);
    }
  };

  const renderItem = (item: HomeActivityItem) => {
    const isArtist = item.type === "artist";

    return (
      <Card
        key={`${item.type}-${item.id}`}
        onClick={() => handleItemClick(item)}
        ariaLabel={item.title}
      >
        <Card.Cover
          shape={isArtist ? "circle" : "square"}
          src={item.coverPath}
          covers={item.covers}
          alt={item.title}
        />
        <Card.Content align={isArtist ? "center" : "left"}>
          <Card.Title>{item.title}</Card.Title>
          {item.subtitle && !isArtist && (
            <Card.Subtitle>{item.subtitle}</Card.Subtitle>
          )}
        </Card.Content>
      </Card>
    );
  };

  return (
    <section className="home">
      <h1>Reproduzidos recentemente</h1>
      <div className="content-items">{recentlyPlayed.map(renderItem)}</div>

      <h1>Reproduzidos com frequência</h1>
      <div className="content-items">{frequentlyPlayed.map(renderItem)}</div>
    </section>
  );
}
