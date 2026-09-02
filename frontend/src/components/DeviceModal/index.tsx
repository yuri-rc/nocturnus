import React, { useState } from "react";
import * as Ph from "phosphor-react";
import { useWs, SessionListItem } from "../../context/WsContext";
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

  if (!deviceModalOpen) return null;

  const handleSaveName = () => {
    if (tempName.trim()) {
      setDeviceName(tempName.trim());
    }
    setEditingName(false);
  };

  const otherSessions = sessions.filter((s) => s.sessionId !== sessionId);

  return (
    <div
      className="device-modal-overlay"
      onClick={() => setDeviceModalOpen(false)}
    >
      <div className="device-modal" onClick={(e) => e.stopPropagation()}>
        <div className="device-modal-header">
          <div className="title-with-status">
            <h2>Dispositivos e Sessões</h2>
            <span
              className={`ws-indicator ${wsConnected ? "connected" : "disconnected"}`}
              title={wsConnected ? "Servidor conectado" : "Desconectado"}
            />
          </div>
          <div className="header-actions">
            <button
              className="icon-btn"
              title="Atualizar lista"
              onClick={refreshSessions}
            >
              <Ph.ArrowCounterClockwise size={18} weight="bold" />
            </button>
            <button
              className="icon-btn close-btn"
              title="Fechar"
              onClick={() => setDeviceModalOpen(false)}
            >
              <Ph.X size={20} weight="bold" />
            </button>
          </div>
        </div>

        <div className="device-modal-body">
          {/* Seção 1: Este Dispositivo */}
          <div className="device-section">
            <span className="section-title">ESTE DISPOSITIVO</span>
            <div className="this-device-card">
              <div className="device-info-row">
                <div className="device-icon">
                  <Ph.Laptop size={24} weight="bold" />
                </div>
                <div className="device-meta">
                  {editingName ? (
                    <div className="edit-name-group">
                      <input
                        type="text"
                        value={tempName}
                        onChange={(e) => setTempName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && handleSaveName()}
                        autoFocus
                      />
                      <button
                        className="primary-btn sm"
                        onClick={handleSaveName}
                      >
                        Salvar
                      </button>
                    </div>
                  ) : (
                    <div className="name-display">
                      <p className="device-name">{deviceName}</p>
                      <button
                        className="edit-name-btn"
                        onClick={() => {
                          setTempName(deviceName);
                          setEditingName(true);
                        }}
                        title="Editar nome"
                      >
                        <Ph.PencilSimple size={14} />
                      </button>
                    </div>
                  )}
                  <p className="device-status">
                    {sessionId
                      ? `Conectado à sessão (${role === "player" ? "🔊 Reproduzindo" : "🔇 Controle"})`
                      : "Reprodução local individual"}
                  </p>
                </div>
              </div>

              {/* Seletor de Papel */}
              <div className="role-selector">
                <button
                  type="button"
                  className={`role-btn ${role === "player" ? "active" : ""}`}
                  onClick={() => setRole("player")}
                >
                  <Ph.SpeakerHigh size={18} weight="bold" />
                  <span>🔊 Tocar áudio (Player)</span>
                </button>
                <button
                  type="button"
                  className={`role-btn ${role === "controller" ? "active" : ""}`}
                  onClick={() => setRole("controller")}
                >
                  <Ph.DeviceMobile size={18} weight="bold" />
                  <span>🔇 Apenas controle (Mudo)</span>
                </button>
              </div>
            </div>
          </div>

          {/* Seção 2: Sessão Atual e Dispositivos Conectados */}
          {sessionId ? (
            <div className="device-section">
              <span className="section-title">
                DISPOSITIVOS NA SESSÃO ATUAL
              </span>
              <div className="session-devices-list">
                {devices.map((d) => (
                  <div className="device-item" key={d.deviceId}>
                    <div className="device-item-meta">
                      <p className="device-item-name">
                        {d.deviceName}{" "}
                        {d.isLeader && (
                          <span className="leader-tag">Líder</span>
                        )}
                      </p>
                      <p className="device-item-sub">
                        {d.role === "player"
                          ? "🔊 Reprodutor de áudio"
                          : "📱 Controle remoto"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="leave-session-btn"
                onClick={leaveSession}
              >
                <Ph.SignOut size={16} weight="bold" /> Desconectar da Sessão
              </button>
            </div>
          ) : (
            <div className="device-section">
              <div className="start-session-prompt">
                <button
                  type="button"
                  className="primary-btn block"
                  onClick={() => startSession()}
                >
                  <Ph.Broadcast size={18} weight="bold" /> Iniciar Nova Sessão
                  Compartilhada
                </button>
              </div>
            </div>
          )}

          {/* Seção 3: Outras Sessões Disponíveis */}
          <div className="device-section">
            <span className="section-title">SESSÕES DISPONÍVEIS NA REDE</span>
            {otherSessions.length === 0 ? (
              <p className="empty-sessions">
                Nenhuma outra sessão ativa encontrada.
              </p>
            ) : (
              <div className="sessions-list">
                {otherSessions.map((s: SessionListItem) => (
                  <div className="session-card" key={s.sessionId}>
                    <div className="session-card-info">
                      <p className="session-card-title">{s.ownerName}</p>
                      <p className="session-card-track">
                        {s.currentTrack
                          ? `🎵 ${s.currentTrack.title} — ${s.currentTrack.artist}`
                          : "Nenhuma música tocando"}
                      </p>
                      <p className="session-card-devices">
                        {s.deviceCount} dispositivo(s) conectado(s)
                      </p>
                    </div>
                    <button
                      type="button"
                      className="connect-session-btn"
                      onClick={() => joinSession(s.sessionId)}
                    >
                      Conectar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
