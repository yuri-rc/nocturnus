import React from "react";
import { Card } from "./Card";
import { AppPlaylist } from "../../api/client";

export interface PlaylistCardProps {
  playlist:
    | AppPlaylist
    | {
        id: string;
        name: string;
        coverPath?: string | null;
        trackCount?: number;
      };
  onClick?: () => void;
  className?: string;
  size?: number;
}

export function PlaylistCard({
  playlist,
  onClick,
  className = "",
  size,
}: PlaylistCardProps) {
  return (
    <Card onClick={onClick} className={className} ariaLabel={playlist.name}>
      <Card.Cover
        shape="square"
        src={playlist.coverPath}
        covers={"covers" in playlist ? playlist.covers : undefined}
        alt={playlist.name}
        size={size}
      />
      <Card.Content align="left">
        <Card.Title>{playlist.name}</Card.Title>
        {typeof playlist.trackCount === "number" && (
          <Card.Subtitle>{playlist.trackCount} músicas</Card.Subtitle>
        )}
      </Card.Content>
    </Card>
  );
}
