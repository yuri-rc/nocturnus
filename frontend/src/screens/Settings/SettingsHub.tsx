import * as Ph from "phosphor-react";

interface SettingsHubProps {
  currentServerUrl: string;
  onSelectRadio: () => void;
  onSelectReleases: () => void;
  onSelectServer: () => void;
}

export function SettingsHub({
  currentServerUrl,
  onSelectRadio,
  onSelectReleases,
  onSelectServer,
}: SettingsHubProps) {
  return (
    <>
      <header className="settings-header">
        <h1>Configurações</h1>
      </header>

      <div className="settings-section">
        <div className="settings-hub-list">
          <button
            type="button"
            className="settings-hub-row"
            onClick={onSelectRadio}
          >
            <span className="settings-hub-icon">
              <Ph.Broadcast
                size={22}
                weight="bold"
                style={{ color: "var(--icon-active)" }}
              />
            </span>
            <span className="settings-hub-texts">
              <span className="settings-hub-title">
                Rádio e recomendações
              </span>
              <span className="settings-hub-subtitle">
                Artistas ocultos e preferências de mix
              </span>
            </span>
            <Ph.CaretRight
              size={18}
              weight="bold"
              style={{ color: "var(--icon-default)" }}
            />
          </button>

          <button
            type="button"
            className="settings-hub-row"
            onClick={onSelectReleases}
          >
            <span className="settings-hub-icon">
              <Ph.Sparkle
                size={22}
                weight="bold"
                style={{ color: "var(--icon-active)" }}
              />
            </span>
            <span className="settings-hub-texts">
              <span className="settings-hub-title">Radar de Lançamentos</span>
              <span className="settings-hub-subtitle">
                Atualização automática diária às 06:30
              </span>
            </span>
            <Ph.CaretRight
              size={18}
              weight="bold"
              style={{ color: "var(--icon-default)" }}
            />
          </button>

          <button
            type="button"
            className="settings-hub-row"
            onClick={onSelectServer}
          >
            <span className="settings-hub-icon">
              <Ph.Link
                size={22}
                weight="bold"
                style={{ color: "var(--icon-active)" }}
              />
            </span>
            <span className="settings-hub-texts">
              <span className="settings-hub-title">Servidor</span>
              <span className="settings-hub-subtitle">{currentServerUrl}</span>
            </span>
            <Ph.CaretRight
              size={18}
              weight="bold"
              style={{ color: "var(--icon-default)" }}
            />
          </button>
        </div>
      </div>
    </>
  );
}
