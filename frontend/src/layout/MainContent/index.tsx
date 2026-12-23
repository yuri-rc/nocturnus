import { useRef } from "react";
import { Route, Routes } from "react-router-dom";
import { useScrollRestoration } from "../../hooks/useScrollRestoration";
import { Home } from "../../screens/Home";
import { AlbumsComponent } from "../../screens/Albums";
import { AlbumComponent } from "../../screens/Album";
import { ArtistsComponent } from "../../screens/Artists";
import { ArtistComponent } from "../../screens/Artist";
import { ArtistFavorites } from "../../screens/ArtistFavorites";
import { Lyrics } from "../../screens/Lyrics";
import { Search } from "../../screens/Search";
import { Downloads } from "../../screens/Downloads";
import { Playlists } from "../../screens/Playlists";
import { PlaylistComponent } from "../../screens/Playlist";
import { Favorites } from "../../screens/Favorites";
import { Retrospectives } from "../../screens/Retrospectives";
import { ReleaseComponent } from "../../screens/Release";
import { RadioComponent } from "../../screens/Radio";
import { SettingsComponent } from "../../screens/Settings";
import { DiscoverWeeklyComponent } from "../../screens/DiscoverWeekly";
import Menu from "../Menu";
import "./styles.css";

export function MainContent() {
  const contentRef = useRef<HTMLDivElement>(null);
  useScrollRestoration(contentRef);

  return (
    <div ref={contentRef} className="main-content">
      <Menu />
      <Routes>
        <Route index element={<Home />} />
        <Route path="/albums" element={<AlbumsComponent />} />
        <Route path="/albums/:albumId" element={<AlbumComponent />} />
        <Route path="/artists" element={<ArtistsComponent />} />
        <Route path="/artists/:artistId" element={<ArtistComponent />} />
        <Route
          path="/artists/:artistId/favorites"
          element={<ArtistFavorites />}
        />
        <Route
          path="/artists/:artistId/radio"
          element={<RadioComponent />}
        />
        <Route path="/playlists" element={<Playlists />} />
        <Route path="/playlists/:playlistId" element={<PlaylistComponent />} />
        <Route path="/search" element={<Search />} />
        <Route path="/downloads" element={<Downloads />} />
        <Route path="/favorites" element={<Favorites />} />
        <Route path="/retrospectives" element={<Retrospectives />} />
        <Route path="/releases/:releaseId" element={<ReleaseComponent />} />
        <Route path="/discover-weekly" element={<DiscoverWeeklyComponent />} />
        <Route path="/settings" element={<SettingsComponent />} />
        <Route path="/lyrics" element={<Lyrics />} />
      </Routes>
    </div>
  );
}
