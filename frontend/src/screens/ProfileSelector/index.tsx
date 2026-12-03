import React, { useContext, useEffect, useState } from "react";
import * as Ph from "phosphor-react";
import logotype from "../../assets/nocturnus_logotype.svg";
import {
  createUser,
  deleteUser,
  getApiBase,
  getUsers,
  UserProfile,
} from "../../api/client";
import { ProfileContext } from "../../context/ProfileContext";
import { ProfileAvatar } from "../../components/ProfileAvatar";
import { Input } from "../../components/Input";
import { ServerConfigModal } from "../../components/ServerConfigModal";
import "./styles.css";

export function ProfileSelector() {
  const {
    activeProfile,
    isSelectorOpen,
    selectProfile,
    clearActiveProfile,
    closeProfileSelector,
  } = useContext(ProfileContext);

  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [isManaging, setIsManaging] = useState(false);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [validationError, setValidationError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);

  const loadProfiles = async () => {
    if (profiles.length === 0) {
      setLoading(true);
    }
    setError(false);
    try {
      const list = await getUsers();
      setProfiles(list);
    } catch {
      if (profiles.length === 0) {
        setError(true);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isSelectorOpen) {
      loadProfiles();
    } else {
      setIsCreateOpen(false);
      setIsManaging(false);
      setNewName("");
      setValidationError("");
    }
  }, [isSelectorOpen]);

  useEffect(() => {
    if (!isSelectorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isCreateOpen) {
          setIsCreateOpen(false);
          setValidationError("");
        } else if (isManaging) {
          setIsManaging(false);
        } else if (activeProfile) {
          closeProfileSelector();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSelectorOpen, isCreateOpen, isManaging, activeProfile, closeProfileSelector]);

  if (!isSelectorOpen) return null;

  const openCreateModal = () => {
    setNewName("");
    setValidationError("");
    setIsCreateOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setValidationError("Informe um nome para o perfil.");
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    setValidationError("");
    try {
      const created = await createUser(trimmed);
      setProfiles((prev) => [...prev, created]);
      setIsCreateOpen(false);
      setIsManaging(false);
      setNewName("");
      selectProfile(created);
    } catch {
      setValidationError("Não foi possível criar o perfil.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProfile = async (profile: UserProfile) => {
    if (
      !window.confirm(
        `Tem certeza que deseja remover o perfil "${profile.name}"?`,
      )
    ) {
      return;
    }
    try {
      await deleteUser(profile.id);
      setProfiles((prev) => prev.filter((p) => p.id !== profile.id));
      if (activeProfile?.id === profile.id) {
        clearActiveProfile();
      }
    } catch {
      // ignore
    }
  };

  const isEmpty = !loading && !error && profiles.length === 0;

  return (
    <div className="profile-selector-overlay" role="dialog" aria-modal="true">
      <div className="profile-selector-container">
        <img
          src={logotype}
          alt="Nocturnus"
          className="profile-selector-logotype"
        />

        {isEmpty ? (
          <>
            <h1 className="profile-selector-title">Crie seu primeiro perfil</h1>
            <p className="profile-selector-subtitle">
              Separe seus favoritos, playlists e histórico.
            </p>
          </>
        ) : (
          <h1 className="profile-selector-title">
            {isManaging ? "Gerenciar perfis" : "Quem está ouvindo?"}
          </h1>
        )}

        {loading && profiles.length === 0 ? (
          <div className="profile-selector-grid">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="profile-tile-skeleton">
                <div className="profile-tile-skeleton-box" />
                <div className="profile-tile-skeleton-label" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="profile-selector-error">
            <p>Não foi possível carregar os perfis.</p>
            <p className="profile-error-server">
              Servidor atual: {getApiBase()}
            </p>
            <div className="profile-error-actions">
              <button
                type="button"
                className="profile-server-primary-btn"
                onClick={() => setIsServerModalOpen(true)}
              >
                Configurar servidor
              </button>
              <button
                type="button"
                className="profile-retry-btn"
                onClick={loadProfiles}
              >
                Tentar novamente
              </button>
            </div>
          </div>
        ) : (
          <div className="profile-selector-grid">
            {profiles.map((p) => (
              <div key={p.id} className="profile-tile-wrapper">
                <button
                  type="button"
                  className="profile-tile"
                  onClick={() =>
                    isManaging ? handleDeleteProfile(p) : selectProfile(p)
                  }
                >
                  <div className="profile-avatar-box">
                    <ProfileAvatar
                      name={p.name}
                      color={p.color}
                      size="lg"
                      isActive={!isManaging && activeProfile?.id === p.id}
                    />
                    {isManaging && (
                      <div className="profile-delete-overlay">
                        <Ph.Trash size={28} weight="bold" color="#ffffff" />
                      </div>
                    )}
                  </div>
                  <span className="profile-tile-name" title={p.name}>
                    {p.name}
                  </span>
                </button>
              </div>
            ))}

            {!isManaging && (
              <button
                type="button"
                className="profile-tile profile-tile--new"
                onClick={openCreateModal}
              >
                <div className="profile-new-box">
                  <Ph.Plus size={36} weight="bold" />
                </div>
                <span className="profile-tile-name">Novo perfil</span>
              </button>
            )}
          </div>
        )}

        <div className="profile-selector-footer-actions">
          {!isManaging && (
            <button
              type="button"
              className="profile-selector-secondary-btn profile-selector-server-btn"
              title={getApiBase()}
              onClick={() => setIsServerModalOpen(true)}
            >
              <Ph.Link size={15} weight="bold" />
              <span>Servidor</span>
            </button>
          )}
          {!loading && !error && profiles.length > 0 && (
            <button
              type="button"
              className="profile-selector-secondary-btn"
              onClick={() => setIsManaging((prev) => !prev)}
            >
              {isManaging ? "Concluir" : "Gerenciar perfis"}
            </button>
          )}
          {activeProfile && !loading && !isManaging && (
            <button
              type="button"
              className="profile-selector-cancel"
              onClick={closeProfileSelector}
            >
              Cancelar
            </button>
          )}
        </div>
      </div>

      {isCreateOpen && (
        <div
          className="profile-modal-backdrop"
          onClick={() => {
            setIsCreateOpen(false);
            setValidationError("");
          }}
        >
          <div
            className="profile-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="profile-modal-header">
              <h2>Novo perfil</h2>
              <button
                type="button"
                className="profile-modal-close"
                aria-label="Fechar"
                onClick={() => {
                  setIsCreateOpen(false);
                  setValidationError("");
                }}
              >
                <Ph.X size={20} weight="bold" color="#ffffff" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="profile-modal-form">
              <div className="profile-modal-preview">
                <ProfileAvatar name={newName} color="#521A41" size="modal" />
                <p className="profile-modal-hint">
                  A cor do perfil é escolhida automaticamente.
                </p>
              </div>

              <div className="profile-modal-field">
                <Input.Root size="md" fullWidth>
                  <Input.Field
                    autoFocus
                    placeholder="Nome do perfil"
                    maxLength={32}
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value);
                      if (validationError) setValidationError("");
                    }}
                  />
                  <span className="profile-modal-counter">
                    {newName.length}/32
                  </span>
                </Input.Root>
                {validationError && (
                  <p className="profile-modal-error">{validationError}</p>
                )}
              </div>

              <div className="profile-modal-footer">
                <button
                  type="submit"
                  className="profile-modal-confirm-btn"
                  disabled={!newName.trim() || submitting}
                >
                  Criar perfil
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ServerConfigModal
        open={isServerModalOpen}
        onClose={() => setIsServerModalOpen(false)}
        onSaved={() => {
          loadProfiles();
        }}
      />
    </div>
  );
}
