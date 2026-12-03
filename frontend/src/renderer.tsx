import { createRoot } from "react-dom/client";
import Header from "./layout/Header/Header";
import "./style/globals.css";
import { HashRouter } from "react-router-dom";
import { Player } from "./layout/Player";
import { MainContent } from "./layout/MainContent";
import { PlaylistProvider } from "./context/PlaylistContext";
import { QueuePanel } from "./components/QueuePanel";

import { SearchProvider } from "./context/SearchContext";
import { WsProvider } from "./context/WsContext";
import { ProfileProvider } from "./context/ProfileContext";
import { DeviceModal } from "./components/DeviceModal";
import { ProfileSelector } from "./screens/ProfileSelector";

const Renderer = () => {
  return (
    <main>
      <HashRouter>
        <WsProvider>
          <ProfileProvider>
            <PlaylistProvider>
              <SearchProvider>
                <Header />
                <MainContent />
                <Player />
                <QueuePanel />
                <DeviceModal />
                <ProfileSelector />
              </SearchProvider>
            </PlaylistProvider>
          </ProfileProvider>
        </WsProvider>
      </HashRouter>
    </main>
  );
};

const container = document.getElementById("root");
const root = createRoot(container!);
root.render(<Renderer />);
