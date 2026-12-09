import { useContext } from "react";
import * as Ph from "phosphor-react";
import "./styles.css";
import { useNavigate, useLocation } from "react-router-dom";
import { ProfileContext } from "../../context/ProfileContext";
import { ProfileAvatar } from "../../components/ProfileAvatar";

export default function Menu() {
  const navigate = useNavigate();
  const location = useLocation();
  const { activeProfile, openProfileSelector } = useContext(ProfileContext);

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
        <li className={isActive("/retrospectives") ? "selected" : ""}>
          <button onClick={() => navigate("/retrospectives")}>
            <Ph.Clock size={24} weight="bold" />
            <p>Retrospectivas</p>
          </button>
        </li>
      </ul>
      <h2>Playlists e álbuns</h2>
      <ul>
        <li className={isActive("/favorites") ? "selected" : ""}>
          <button onClick={() => navigate("/favorites")}>
            <div>
              <Ph.Heart size={24} weight="fill" />
            </div>
            <p>Músicas favoritas</p>
          </button>
        </li>
      </ul>
      <div className="menu-profile-footer">
        <button
          type="button"
          className={`menu-settings-btn ${isActive("/settings") ? "selected" : ""}`}
          onClick={() => navigate("/settings")}
        >
          <Ph.GearSix size={20} weight="bold" />
          <span>Configurações</span>
        </button>
        {activeProfile && (
          <button
            type="button"
            className="menu-profile-btn"
            onClick={openProfileSelector}
          >
            <ProfileAvatar
              name={activeProfile.name}
              color={activeProfile.color}
              size="sm"
            />
            <div className="menu-profile-info">
              <span className="menu-profile-name" title={activeProfile.name}>
                {activeProfile.name}
              </span>
              <span className="menu-profile-action">Trocar perfil</span>
            </div>
          </button>
        )}
      </div>
    </nav>
  );
}
