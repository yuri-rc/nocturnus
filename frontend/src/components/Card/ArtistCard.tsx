import React from "react";
import { Card } from "./Card";
import { Artist } from "../../screens/Home";

export interface ArtistCardProps {
  artist:
    | Artist
    | {
        id: string;
        name: string;
        coverPath?: string | null;
      };
  onClick?: () => void;
  className?: string;
  size?: number;
}

export function ArtistCard({
  artist,
  onClick,
  className = "",
  size,
}: ArtistCardProps) {
  return (
    <Card onClick={onClick} className={className} ariaLabel={artist.name}>
      <Card.Cover
        shape="circle"
        src={artist.coverPath}
        alt={artist.name}
        size={size}
      />
      <Card.Content align="center">
        <Card.Title>{artist.name}</Card.Title>
      </Card.Content>
    </Card>
  );
}
