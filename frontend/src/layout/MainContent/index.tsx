import { Route, Routes } from "react-router-dom";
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
import { ExternalArtistComponent } from "../../screens/ExternalArtist";
import { ExternalAlbumComponent } from "../../screens/ExternalAlbum";
import Menu from "../Menu";
import "./styles.css";

export function MainContent() {
  return (
    <div className="main-content">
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
        <Route
          path="/external/artists/:externalId"
          element={<ExternalArtistComponent />}
        />
        <Route
          path="/external/albums/:externalId"
          element={<ExternalAlbumComponent />}
        />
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
