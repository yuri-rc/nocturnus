import "./styles.css";
import logo from "../../assets/nocturnus_logotype.svg";
import * as Ph from "phosphor-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useContext } from "react";
import { SearchContext } from "../../context/SearchContext";
import { Input } from "../../components/Input";
import { IconButton } from "../../components/ui/IconButton";

export default function Header() {
  const navigate = useNavigate();
  const location = useLocation();
  const { query, setQuery } = useContext(SearchContext);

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
          <IconButton
            variant="ghost"
            size="sm"
            className="tb-btn"
            ariaLabel="Ir para trás"
            title="Ir para trás"
            onClick={() => navigate(-1)}
            icon={<Ph.CaretLeft size={22} weight="bold" />}
          />
          <IconButton
            variant="ghost"
            size="sm"
            className="tb-btn"
            ariaLabel="Ir para frente"
            title="Ir para frente"
            onClick={() => navigate(1)}
            icon={<Ph.CaretRight size={22} weight="bold" />}
          />
          <IconButton
            variant="ghost"
            size="sm"
            className="tb-btn"
            ariaLabel="Recarregar"
            title="Recarregar"
            onClick={() => window.location.reload()}
            icon={<Ph.ArrowCounterClockwise size={22} weight="bold" />}
          />
        </nav>
      </div>

      {/* Centro: Input de Pesquisa (Figma Frame 2) */}
      <div className="titlebar-center-area">
        {/* Input de Pesquisa */}
        <Input.Root size="md" className="titlebar-search-box">
          <Input.Icon icon={Ph.MagnifyingGlass} size={20} />
          <Input.Field
            placeholder="Pesquisar música/álbum/artista"
            value={query}
            onChange={(e) => handleSearchChange(e.target.value)}
            onFocus={handleSearchFocus}
          />
          {query && (
            <Input.Clear
              onClick={() => setQuery("")}
              title="Limpar pesquisa"
            />
          )}
        </Input.Root>
      </div>

      {/* Direita: Controles de Janela */}
      <section className="titlebar-controls">
        <IconButton
          variant="ghost"
          size="sm"
          className="tb-btn"
          ariaLabel="Minimizar"
          onClick={() => window.electronAPI?.minimize?.()}
          title="Minimizar"
          icon={<Ph.Minus size={20} />}
        />
        <IconButton
          variant="ghost"
          size="sm"
          className="tb-btn"
          ariaLabel="Fechar"
          onClick={() => window.electronAPI?.close?.()}
          title="Fechar"
          icon={<Ph.X size={20} />}
        />
      </section>
    </header>
  );
}
