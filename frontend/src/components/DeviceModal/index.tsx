import React, { useState } from "react";
import * as Ph from "phosphor-react";
import { useWs, SessionListItem } from "../../context/WsContext";
import { getApiBase } from "../../api/client";
import { Input } from "../Input";
import { ServerConfigModal } from "../ServerConfigModal";
import "./styles.css";

export function DeviceModal() {
  const {
    deviceModalOpen,
    setDeviceModalOpen,
    wsConnected,
    deviceName,
    setDeviceName,
    sessionId,
    role,
    setRole,
    sessions,
    devices,
    startSession,
    joinSession,
    leaveSession,
    refreshSessions,
  } = useWs();

  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState(deviceName);
  const [currentSessionOpen, setCurrentSessionOpen] = useState(false);
  const [availableSessionsOpen, setAvailableSessionsOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const currentServerUrl = getApiBase();

  if (!deviceModalOpen) return null;

  const handleSaveName = () => {
    const trimmed = tempName.trim();
    if (trimmed.length > 0) {
      setDeviceName(trimmed);
    }
    setEditingName(false);
  };

  const handleCancelName = () => {
    setTempName(deviceName);
    setEditingName(false);
  };

  const otherSessions = sessions.filter((s) => s.sessionId !== sessionId);
  const localStatusText = !wsConnected
    ? "Servidor desconectado"
    : sessionId
      ? "Em sessão compartilhada"
      : "Reprodução local";

  return (
    <aside className="device-panel" aria-label="Painel de Dispositivos">
      <header className="device-header">
        <div className="device-header-left">
          <h2 className="device-panel-title">Dispositivos</h2>
          <span
            className={`ws-indicator ${wsConnected ? "connected" : "disconnected"}`}
            title={wsConnected ? "Servidor conectado" : "Servidor desconectado"}
            aria-hidden="true"
          />
        </div>
        <div className="device-header-actions">
          <button
            type="button"
            className="icon-btn"
            title="Atualizar sessões"
            aria-label="Atualizar sessões"
            onClick={refreshSessions}
            disabled={!wsConnected}
          >
            <Ph.ArrowCounterClockwise size={18} weight="bold" />
          </button>
          <button
            type="button"
            className="icon-btn close-btn"
            title="Fechar"
            aria-label="Fechar"
            onClick={() => setDeviceModalOpen(false)}
          >
            <Ph.X size={18} weight="bold" />
          </button>
        </div>
      </header>

      <div className="device-body">
        {/* Seção 1: Este dispositivo */}
        <section className="device-section" aria-label="Este dispositivo">
          <h3 className="device-section-title">Este dispositivo</h3>
          <div className="local-device-card">
            <div
              className={`device-icon-badge ${wsConnected ? "accent" : "muted"}`}
            >
              <Ph.Laptop size={18} weight="bold" />
            </div>
            <div className="local-device-info">
              {editingName ? (
                <div className="edit-name-row">
                  <Input.Root size="sm" className="device-name-input">
                    <Input.Field
                      value={tempName}
                      onChange={(e) => setTempName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleSaveName();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          handleCancelName();
                        }
                      }}
                      maxLength={48}
                      aria-label="Nome do dispositivo"
                      autoFocus
                    />
                  </Input.Root>
                  <button
                    type="button"
                    className="save-name-btn"
                    onClick={handleSaveName}
                  >
                    Salvar
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Cancelar"
                    aria-label="Cancelar edição"
                    onClick={handleCancelName}
                  >
                    <Ph.X size={15} weight="bold" />
                  </button>
                </div>
              ) : (
                <div className="local-name-row">
                  <span className="local-name-text">{deviceName}</span>
                  <button
                    type="button"
                    className="edit-name-btn"
                    title="Editar nome"
                    aria-label="Editar nome do dispositivo"
                    onClick={() => {
                      setTempName(deviceName);
                      setEditingName(true);
                    }}
                  >
                    <Ph.PencilSimple size={15} weight="bold" />
                  </button>
                </div>
              )}
              <p className="local-status-text">{localStatusText}</p>
            </div>
          </div>

          <div
            className="role-segmented"
            role="group"
            aria-label="Papel do dispositivo"
          >
            <button
              type="button"
              className={`role-pill ${role === "player" ? "active" : ""}`}
              onClick={() => setRole("player")}
              aria-pressed={role === "player"}
            >
              <Ph.SpeakerHigh size={15} weight="bold" />
              <span>Player</span>
            </button>
            <button
              type="button"
              className={`role-pill ${role === "controller" ? "active" : ""}`}
              onClick={() => setRole("controller")}
              aria-pressed={role === "controller"}
            >
              <Ph.DeviceMobile size={15} weight="bold" />
              <span>Controle</span>
            </button>
          </div>
        </section>

        {/* Seção 2: Sessão atual */}
        {sessionId ? (
          <>
            <div className="device-divider" />
            <section className="device-section" aria-label="Nesta sessão">
              <button
                type="button"
                className="device-accordion-trigger"
                aria-expanded={currentSessionOpen}
                onClick={() => setCurrentSessionOpen((prev) => !prev)}
              >
                <span className="device-section-title">
                  Nesta sessão
                  <span className="device-section-count">
                    ({devices.length})
                  </span>
                </span>
                <Ph.CaretDown
                  size={16}
                  weight="bold"
                  className={`device-accordion-caret ${currentSessionOpen ? "open" : ""}`}
                />
              </button>

              {currentSessionOpen && (
                <>
                  {devices.length === 0 ? (
                    <p className="device-empty">
                      Nenhum dispositivo sincronizado
                    </p>
                  ) : (
                    <div className="device-list">
                      {devices.map((d) => {
                        const isPlayer = d.role === "player";
                        return (
                          <div className="device-row" key={d.deviceId}>
                            <div className="device-icon-badge">
                              {isPlayer ? (
                                <Ph.SpeakerHigh size={18} weight="bold" />
                              ) : (
                                <Ph.DeviceMobile size={18} weight="bold" />
                              )}
                            </div>
                            <div className="row-meta">
                              <p className="row-title">{d.deviceName}</p>
                              <p className="row-subtitle">
                                {isPlayer ? "Player" : "Controle"}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <button
                    type="button"
                    className="leave-session-btn"
                    onClick={leaveSession}
                  >
                    <Ph.SignOut size={15} weight="bold" />
                    <span>Sair da sessão</span>
                  </button>
                </>
              )}
            </section>
          </>
        ) : (
          <div className="device-section">
            <button
              type="button"
              className="start-session-btn"
              onClick={() => startSession()}
              disabled={!wsConnected}
            >
              <Ph.Broadcast size={16} weight="bold" />
              <span>Iniciar sessão</span>
            </button>
          </div>
        )}

        {/* Seção 3: Sessões disponíveis */}
        <div className="device-divider" />
        <section className="device-section" aria-label="Sessões disponíveis">
          <button
            type="button"
            className="device-accordion-trigger"
            aria-expanded={availableSessionsOpen}
            onClick={() => setAvailableSessionsOpen((prev) => !prev)}
          >
            <span className="device-section-title">
              Sessões disponíveis
              <span className="device-section-count">
                ({wsConnected ? otherSessions.length : 0})
              </span>
            </span>
            <Ph.CaretDown
              size={16}
              weight="bold"
              className={`device-accordion-caret ${availableSessionsOpen ? "open" : ""}`}
            />
          </button>

          {availableSessionsOpen &&
            (!wsConnected ? (
              <p className="device-empty">
                Conecte-se ao servidor para ver sessões
              </p>
            ) : otherSessions.length === 0 ? (
              <p className="device-empty">Nenhuma outra sessão ativa</p>
            ) : (
              <div className="device-list">
                {otherSessions.map((s: SessionListItem) => {
                  const hasTrack = Boolean(s.currentTrack?.title);
                  const trackLabel = hasTrack
                    ? `${s.currentTrack!.title} · ${s.currentTrack!.artist}`
                    : "Nada tocando";
                  const countLabel = `${s.deviceCount} ${
                    s.deviceCount === 1 ? "dispositivo" : "dispositivos"
                  }`;

                  return (
                    <div className="session-row" key={s.sessionId}>
                      <div className="device-icon-badge">
                        <Ph.Broadcast size={18} weight="bold" />
                      </div>
                      <div className="row-meta">
                        <p className="row-title">{s.ownerName}</p>
                        <p className={`row-track ${hasTrack ? "playing" : ""}`}>
                          {trackLabel}
                        </p>
                        <p className="row-count">{countLabel}</p>
                      </div>
                      <button
                        type="button"
                        className="connect-session-btn"
                        onClick={() => joinSession(s.sessionId)}
                      >
                        Conectar
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
        </section>

        <div className="device-divider" />

        <section className="device-section" aria-label="Servidor">
          <div className="local-device-card">
            <div
              className={`device-icon-badge ${wsConnected ? "accent" : "muted"}`}
            >
              <Ph.Link size={18} weight="bold" />
            </div>
            <div className="server-row-meta">
              <p className="server-row-title">Servidor</p>
              <p className="server-row-url" title={currentServerUrl}>
                {currentServerUrl}
              </p>
            </div>
            <button
              type="button"
              className="server-change-btn"
              onClick={() => setServerModalOpen(true)}
            >
              Alterar
            </button>
          </div>
        </section>
      </div>

      <ServerConfigModal
        open={serverModalOpen}
        onClose={() => setServerModalOpen(false)}
        onSaved={(newUrl) => {
          if (newUrl !== currentServerUrl) {
            window.location.reload();
          }
        }}
      />
    </aside>
  );
}
