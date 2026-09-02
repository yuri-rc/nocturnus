import React from "react";
import { Card } from "./Card";
import { Album } from "../../screens/Home";

export interface AlbumCardProps {
  album:
    | Album
    | {
        id: string;
        title: string;
        coverPath?: string | null;
        artist?: { id?: string; name: string } | null;
        year?: number;
      };
  onClick?: () => void;
  onArtistClick?: (e: React.MouseEvent) => void;
  className?: string;
  size?: number;
}

export function AlbumCard({
  album,
  onClick,
  onArtistClick,
  className = "",
  size,
}: AlbumCardProps) {
  const artistName = album.artist?.name || "";

  return (
    <Card onClick={onClick} className={className} ariaLabel={album.title}>
      <Card.Cover
        shape="square"
        src={album.coverPath}
        alt={album.title}
        size={size}
      />
      <Card.Content align="left">
        <Card.Title>{album.title}</Card.Title>
        {artistName && (
          <Card.Subtitle onClickSecondary={onArtistClick}>
            {artistName}
          </Card.Subtitle>
        )}
      </Card.Content>
    </Card>
  );
}
