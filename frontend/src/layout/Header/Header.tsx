import "./styles.css";
import logo from "../../assets/nocturnus_logotype.svg";
import * as Ph from "phosphor-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useContext } from "react";
import { SearchContext } from "../../context/SearchContext";

export default function Header() {
  const navigate = useNavigate();
  const location = useLocation();
  const { query, setQuery, externalEnabled, setExternalEnabled } =
    useContext(SearchContext);

  const handleSearchChange = (val: string) => {
    setQuery(val);
    if (location.pathname !== "/search") {
      navigate("/search");
    }
  };

  const handleSearchFocus = () => {
    if (location.pathname !== "/search") {
      navigate("/search");
    }
  };

  return (
    <header className="titlebar">
      {/* Esquerda: Logo + Navegação */}
      <div className="titlebar-navigator-container">
        <div className="titlebar-drag-area">
          <img
            src={logo}
            alt="Nocturnus"
            className="titlebar-logo"
            onClick={() => navigate("/")}
            style={{ cursor: "pointer" }}
          />
        </div>
        <nav className="titlebar-navigator">
          <button
            className="tb-btn"
            title="Ir para trás"
            onClick={() => navigate(-1)}
          >
            <Ph.CaretLeft size={32} weight="bold" />
          </button>
          <button
            className="tb-btn"
            title="Ir para frente"
            onClick={() => navigate(1)}
          >
            <Ph.CaretRight size={32} weight="bold" />
          </button>
          <button
            className="tb-btn"
            title="Recarregar"
            onClick={() => window.location.reload()}
          >
            <Ph.ArrowCounterClockwise size={32} weight="bold" />
          </button>
        </nav>
      </div>

      {/* Centro: Switch Conteúdo externo + Input de Pesquisa (Figma Frame 2) */}
      <div className="titlebar-center-area">
        {/* Switch Conteúdo externo */}
        <div
          className="external-switch-container"
          onClick={() => setExternalEnabled((prev) => !prev)}
        >
          <span className="external-switch-label">Conteúdo externo</span>
          <button
            type="button"
            className={`external-toggle-switch ${externalEnabled ? "on" : "off"}`}
            aria-label="Alternar conteúdo externo"
          >
            <div className="switch-knob">
              {externalEnabled ? (
                <Ph.Check size={10} weight="bold" />
              ) : (
                <Ph.X size={10} weight="bold" />
              )}
            </div>
          </button>
        </div>

        {/* Input de Pesquisa */}
        <div className="titlebar-search-box">
          <Ph.MagnifyingGlass
            size={24}
            weight="bold"
            className="search-box-icon"
          />
          <input
            type="text"
            className="search-box-input"
            placeholder="Pesquisar música/álbum/artista"
            value={query}
            onChange={(e) => handleSearchChange(e.target.value)}
            onFocus={handleSearchFocus}
          />
          {query && (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => setQuery("")}
              title="Limpar pesquisa"
            >
              <Ph.X size={14} weight="bold" />
            </button>
          )}
        </div>
      </div>

      {/* Direita: Controles de Janela */}
      <section className="titlebar-controls">
        <button
          className="tb-btn"
          onClick={() => window.electronAPI?.minimize?.()}
          title="Minimizar"
        >
          <Ph.Minus size={24} />
        </button>
        <button
          className="tb-btn"
          onClick={() => window.electronAPI?.close?.()}
          title="Fechar"
        >
          <Ph.X size={24} />
        </button>
      </section>
    </header>
  );
}
