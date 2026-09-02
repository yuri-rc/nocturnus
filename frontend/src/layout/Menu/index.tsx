import * as Ph from "phosphor-react";
import "./styles.css";
import { useNavigate, useLocation } from "react-router-dom";

export default function Menu() {
  const navigate = useNavigate();
  const location = useLocation();

  const isActive = (path: string) => {
    if (path === "/") {
      return location.pathname === "/";
    }
    return location.pathname.startsWith(path);
  };

  return (
    <nav className="main-menu">
      <ul>
        <li className={isActive("/") ? "selected" : ""}>
          <button onClick={() => navigate("/")}>
            <Ph.HouseLine size={24} weight="bold" />
            <p>Início</p>
          </button>
        </li>
      </ul>
      <h2>Biblioteca</h2>
      <ul>
        <li>
          <button>
            <Ph.MusicNoteSimple size={24} weight="bold" />
            <p>Músicas</p>
          </button>
        </li>
        <li className={isActive("/artists") ? "selected" : ""}>
          <button onClick={() => navigate("/artists")}>
            <Ph.MicrophoneStage size={24} weight="bold" />
            <p>Artistas</p>
          </button>
        </li>
        <li className={isActive("/albums") ? "selected" : ""}>
          <button onClick={() => navigate("/albums")}>
            <Ph.MusicNotesSimple size={24} weight="bold" />
            <p>Álbuns</p>
          </button>
        </li>
        <li className={isActive("/playlists") ? "selected" : ""}>
          <button onClick={() => navigate("/playlists")}>
            <Ph.Playlist size={24} weight="bold" />
            <p>Playlists</p>
          </button>
        </li>
        <li className={isActive("/downloads") ? "selected" : ""}>
          <button onClick={() => navigate("/downloads")}>
            <Ph.DownloadSimple size={24} weight="bold" />
            <p>Downloads</p>
          </button>
        </li>
      </ul>
      <h2>Playlists e álbuns</h2>
      <ul>
        <li>
          <button>
            <div>
              <Ph.Heart size={24} weight="fill" />
            </div>
            <p>Músicas favoritas</p>
          </button>
        </li>
      </ul>
    </nav>
  );
}
