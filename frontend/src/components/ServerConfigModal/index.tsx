import React, { useEffect, useState } from "react";
import * as Ph from "phosphor-react";
import {
  DEFAULT_API_BASE,
  getApiBase,
  normalizeServerUrl,
  resetApiBase,
  setApiBase,
  testServerConnection,
} from "../../api/client";
import { Input } from "../Input";
import "./styles.css";

interface ServerConfigModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: (newUrl: string) => void;
}

export function ServerConfigModal({
  open,
  onClose,
  onSaved,
}: ServerConfigModalProps) {
  const [inputUrl, setInputUrl] = useState("");
  const [isTesting, setIsTesting] = useState(false);
  const [testStatus, setTestStatus] = useState<"idle" | "ok" | "error">("idle");
  const [feedbackMessage, setFeedbackMessage] = useState("");

  useEffect(() => {
    if (open) {
      setInputUrl(getApiBase());
      setIsTesting(false);
      setTestStatus("idle");
      setFeedbackMessage("");
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const normalizedDraft = normalizeServerUrl(inputUrl);
  const canSubmit = Boolean(normalizedDraft) && !isTesting;
  const showReset =
    (normalizedDraft || inputUrl.trim()) !== DEFAULT_API_BASE;
  const showForceSave = testStatus === "error" && Boolean(normalizedDraft);

  const handleTest = async () => {
    if (isTesting) return;
    setIsTesting(true);
    setTestStatus("idle");
    setFeedbackMessage("");
    const res = await testServerConnection(inputUrl);
    setIsTesting(false);
    if (res.ok && res.normalizedUrl) {
      setInputUrl(res.normalizedUrl);
      setTestStatus("ok");
      setFeedbackMessage("Servidor alcançável");
    } else {
      setTestStatus("error");
      setFeedbackMessage(res.error || "Não foi possível conectar ao servidor.");
    }
  };

  const handleSaveAndConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setIsTesting(true);
    setTestStatus("idle");
    setFeedbackMessage("");
    const res = await testServerConnection(inputUrl);
    setIsTesting(false);
    if (res.ok && res.normalizedUrl) {
      const saved = setApiBase(res.normalizedUrl);
      onSaved?.(saved);
      onClose();
    } else {
      setTestStatus("error");
      setFeedbackMessage(res.error || "Não foi possível conectar ao servidor.");
    }
  };

  const handleForceSave = () => {
    if (!normalizedDraft || isTesting) return;
    const saved = setApiBase(normalizedDraft);
    onSaved?.(saved);
    onClose();
  };

  const handleReset = () => {
    if (isTesting) return;
    const restored = resetApiBase();
    setInputUrl(restored);
    setTestStatus("idle");
    setFeedbackMessage("");
    onSaved?.(restored);
    onClose();
  };

  return (
    <div
      className="server-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Endereço do servidor"
      onClick={onClose}
    >
      <div
        className="server-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="server-modal-header">
          <h2 className="server-modal-title">Endereço do servidor</h2>
          <button
            type="button"
            className="server-modal-close"
            onClick={onClose}
            aria-label="Fechar"
          >
            <Ph.X size={20} weight="bold" />
          </button>
        </div>

        <form className="server-modal-body" onSubmit={handleSaveAndConnect}>
          <div className="server-modal-field">
            <label className="server-modal-label" htmlFor="server-url-input">
              URL do servidor
            </label>
            <Input.Root fullWidth>
              <Input.Icon icon={Ph.Link} size={18} />
              <Input.Field
                id="server-url-input"
                type="url"
                value={inputUrl}
                onChange={(e) => {
                  setInputUrl(e.target.value);
                  if (testStatus !== "idle") {
                    setTestStatus("idle");
                    setFeedbackMessage("");
                  }
                }}
                placeholder="http://localhost:3000"
                autoFocus
              />
            </Input.Root>
            <p className="server-modal-hint">
              Informe o IP ou domínio e a porta do seu servidor Nocturnus (LAN ou
              Tailscale).
            </p>
          </div>

          {(isTesting || testStatus !== "idle") && (
            <div className="server-modal-feedback">
              {isTesting ? (
                <span className="server-feedback-secondary">
                  Testando conexão...
                </span>
              ) : testStatus === "ok" ? (
                <>
                  <Ph.CheckCircle size={16} weight="bold" color="#fd59ca" />
                  <span className="server-feedback-primary">
                    {feedbackMessage}
                  </span>
                </>
              ) : (
                <>
                  <Ph.WarningCircle size={16} weight="bold" color="#888888" />
                  <span className="server-feedback-secondary">
                    {feedbackMessage}
                  </span>
                </>
              )}
            </div>
          )}

          <div className="server-modal-actions">
            <button
              type="button"
              className="server-btn-secondary"
              onClick={handleTest}
              disabled={isTesting || !inputUrl.trim()}
            >
              Testar conexão
            </button>
            <button
              type="submit"
              className="server-btn-primary"
              disabled={!canSubmit}
            >
              Salvar e conectar
            </button>
          </div>

          {(showReset || showForceSave) && (
            <div className="server-modal-footer-links">
              {showReset ? (
                <button
                  type="button"
                  className="server-link-reset"
                  onClick={handleReset}
                  disabled={isTesting}
                >
                  Restaurar padrão
                </button>
              ) : (
                <span />
              )}
              {showForceSave && (
                <button
                  type="button"
                  className="server-link-force"
                  onClick={handleForceSave}
                  disabled={isTesting}
                >
                  Salvar mesmo assim
                </button>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
