import React, { useState } from "react";
import * as Ph from "phosphor-react";
import {
  getApiBase,
  normalizeServerUrl,
  setApiBase,
  testServerConnection,
} from "../../api/client";
import { Input } from "../../components/Input";
import { ActionButton } from "../../components/ui";

interface SettingsServerSectionProps {
  fromProfile: boolean;
  onBack: () => void;
  onReturnToProfile: () => void;
}

export function SettingsServerSection({
  fromProfile,
  onBack,
  onReturnToProfile,
}: SettingsServerSectionProps) {
  const [serverUrlDraft, setServerUrlDraft] = useState(() => getApiBase());
  const [isTestingServer, setIsTestingServer] = useState(false);
  const [isSavingServer, setIsSavingServer] = useState(false);
  const [serverFeedback, setServerFeedback] = useState("");
  const [serverFeedbackKind, setServerFeedbackKind] = useState<
    "idle" | "ok" | "error"
  >("idle");

  const isServerBusy = isTestingServer || isSavingServer;
  const canSaveServer =
    Boolean(normalizeServerUrl(serverUrlDraft)) && !isServerBusy;
  const getServerInput = () =>
    document.getElementById("settings-server-url") as HTMLInputElement | null;

  const handleTest = async () => {
    if (isServerBusy || !serverUrlDraft.trim()) return;
    getServerInput()?.blur();
    setIsTestingServer(true);
    setServerFeedback("");
    setServerFeedbackKind("idle");
    const res = await testServerConnection(serverUrlDraft);
    setIsTestingServer(false);
    if (res.ok && res.normalizedUrl) {
      setServerUrlDraft(res.normalizedUrl);
      setServerFeedbackKind("ok");
      setServerFeedback("Servidor alcançável.");
    } else {
      setServerFeedbackKind("error");
      setServerFeedback(
        res.error || "Não foi possível conectar ao servidor.",
      );
      getServerInput()?.focus();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSaveServer) return;
    getServerInput()?.blur();
    setIsSavingServer(true);
    setServerFeedback("");
    setServerFeedbackKind("idle");
    const res = await testServerConnection(serverUrlDraft);
    setIsSavingServer(false);
    if (!res.ok || !res.normalizedUrl) {
      setServerFeedbackKind("error");
      setServerFeedback(
        res.error || "Não foi possível conectar ao servidor.",
      );
      getServerInput()?.focus();
      return;
    }
    const previousUrl = getApiBase();
    const saved = setApiBase(res.normalizedUrl);
    setServerUrlDraft(saved);
    if (fromProfile) {
      onReturnToProfile();
      return;
    }
    if (saved !== previousUrl) {
      window.location.reload();
      return;
    }
    setServerFeedbackKind("ok");
    setServerFeedback("Servidor conectado.");
  };

  return (
    <>
      <header className="settings-header">
        <ActionButton
          variant="ghost"
          icon={<Ph.CaretLeft size={18} weight="bold" />}
          onClick={onBack}
        >
          {fromProfile ? "Perfis" : "Configurações"}
        </ActionButton>
        <h1>Servidor</h1>
      </header>

      <div className="settings-section">
        <div className="settings-section-head">
          <h2>Endereço do servidor</h2>
          <p className="settings-section-desc">
            Informe o IP ou domínio e a porta do seu servidor Nocturnus (LAN ou
            Tailscale).
          </p>
        </div>

        <form className="settings-server-card" onSubmit={handleSubmit}>
          <div className="settings-server-field">
            <label
              className="settings-server-label"
              htmlFor="settings-server-url"
            >
              URL do servidor
            </label>
            <Input.Root fullWidth>
              <Input.Icon icon={Ph.Link} size={18} />
              <Input.Field
                id="settings-server-url"
                type="url"
                value={serverUrlDraft}
                onChange={(e) => {
                  setServerUrlDraft(e.target.value);
                  if (serverFeedbackKind !== "idle") {
                    setServerFeedback("");
                    setServerFeedbackKind("idle");
                  }
                }}
                placeholder="http://localhost:3000"
                autoFocus={fromProfile}
              />
            </Input.Root>
            {serverFeedback && (
              <p
                className={`settings-server-feedback ${
                  serverFeedbackKind === "ok" ? "ok" : ""
                }`}
              >
                {serverFeedback}
              </p>
            )}
          </div>

          <div className="settings-server-actions">
            <ActionButton
              variant="surface"
              onClick={handleTest}
              disabled={isServerBusy || !serverUrlDraft.trim()}
            >
              {isTestingServer ? "Testando..." : "Testar conexão"}
            </ActionButton>
            <ActionButton
              type="submit"
              variant="accent"
              disabled={!canSaveServer}
            >
              {isSavingServer ? "Conectando..." : "Salvar e conectar"}
            </ActionButton>
          </div>
        </form>
      </div>
    </>
  );
}
