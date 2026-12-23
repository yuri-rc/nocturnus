import React, { useContext, useEffect, useMemo, useState } from "react";
import * as Ph from "phosphor-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  BlockedArtist,
  getApiBase,
  getArtists,
  getBlockedArtists,
  normalizeServerUrl,
  setApiBase,
  syncArtistReleases,
  testServerConnection,
  unblockArtist,
} from "../../api/client";
import type { Artist as AppArtist } from "../Home";
import { Input } from "../../components/Input";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import "./styles.css";

type SettingsSection = "hub" | "radio" | "releases" | "server";

export function SettingsComponent() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeProfile, returnFromServerSettings } = useContext(ProfileContext);
  const fromProfile = searchParams.get("from") === "profile";
  const requestedSection = searchParams.get("section");

  const [section, setSection] = useState<SettingsSection>(() =>
    requestedSection === "server" ? "server" : "hub",
  );
  const [unblockingNorm, setUnblockingNorm] = useState<string | null>(null);

  const [serverUrlDraft, setServerUrlDraft] = useState(() => getApiBase());
  const [isTestingServer, setIsTestingServer] = useState(false);
  const [isSavingServer, setIsSavingServer] = useState(false);
  const [serverFeedback, setServerFeedback] = useState("");
  const [serverFeedbackKind, setServerFeedbackKind] = useState<
    "idle" | "ok" | "error"
  >("idle");

  const [releaseSearch, setReleaseSearch] = useState("");
  const [selectedArtistId, setSelectedArtistId] = useState<string>("");
  const [syncingArtistReleases, setSyncingArtistReleases] = useState(false);
  const [releaseFeedback, setReleaseFeedback] = useState("");
  const [releaseFeedbackOk, setReleaseFeedbackOk] = useState(false);

  const artistsQueryKey = `settings-artists:${activeProfile?.id ?? "anon"}`;
  const { data: libraryArtists = [], isInitialLoading: loadingArtists } =
    useCachedQuery<AppArtist[]>({
      key: artistsQueryKey,
      domains: ["library"],
      fetcher: getArtists,
      staleTimeMs: 60_000,
      enabled: Boolean(activeProfile) && section === "releases",
    });

  const filteredLibraryArtists = useMemo(() => {
    const q = releaseSearch.trim().toLowerCase();
    const list = q
      ? libraryArtists.filter((a) => a.name.toLowerCase().includes(q))
      : libraryArtists;
    return list.slice(0, 50);
  }, [libraryArtists, releaseSearch]);

  const selectedArtist = useMemo(
    () => libraryArtists.find((a) => a.id === selectedArtistId) ?? null,
    [libraryArtists, selectedArtistId],
  );

  const handleSyncSelectedArtist = async () => {
    if (!selectedArtist || syncingArtistReleases) return;
    setSyncingArtistReleases(true);
    setReleaseFeedback("");
    setReleaseFeedbackOk(false);
    try {
      const res = await syncArtistReleases(selectedArtist.id);
      if (res.insertedReleases > 0) {
        setReleaseFeedbackOk(true);
        setReleaseFeedback(
          `${res.insertedReleases} novo(s) lançamento(s) encontrado(s) para ${res.artistName}.`,
        );
      } else {
        setReleaseFeedbackOk(false);
        setReleaseFeedback(
          `Nenhum lançamento novo encontrado para ${res.artistName}.`,
        );
      }
    } catch (err: any) {
      setReleaseFeedbackOk(false);
      const status = err?.response?.status;
      if (status === 429) {
        setReleaseFeedback(
          "Limite temporário da API atingido. Tente novamente em instantes.",
        );
      } else {
        setReleaseFeedback(
          "Não foi possível verificar lançamentos deste artista agora.",
        );
      }
    } finally {
      setSyncingArtistReleases(false);
    }
  };

  useEffect(() => {
    if (requestedSection === "server") {
      setSection("server");
      setServerUrlDraft(getApiBase());
      setServerFeedback("");
      setServerFeedbackKind("idle");
    }
  }, [requestedSection]);

  const queryKey = `blocked-artists:${activeProfile?.id ?? "anon"}`;
  const { data: blockedArtists = [], isInitialLoading: loading } =
    useCachedQuery<BlockedArtist[]>({
      key: queryKey,
      domains: ["blocked_artists"],
      fetcher: getBlockedArtists,
      staleTimeMs: 30_000,
      enabled: Boolean(activeProfile),
    });

  const handleUnblock = async (item: BlockedArtist) => {
    if (unblockingNorm) return;
    setUnblockingNorm(item.artistNameNorm);
    try {
      await unblockArtist(item.artistNameNorm);
      patchQueryData<BlockedArtist[]>(queryKey, (prev) =>
        prev.filter((a) => a.artistNameNorm !== item.artistNameNorm),
      );
    } catch (err) {
      console.error("Erro ao desbloquear artista:", err);
    } finally {
      setUnblockingNorm(null);
    }
  };

  const currentServerUrl = getApiBase();
  const normalizedDraft = normalizeServerUrl(serverUrlDraft);
  const isServerBusy = isTestingServer || isSavingServer;
  const canSaveServer = Boolean(normalizedDraft) && !isServerBusy;

  const handleBackFromServer = () => {
    if (fromProfile) {
      setSearchParams({}, { replace: true });
      returnFromServerSettings();
      navigate("/");
    } else {
      setSection("hub");
    }
  };

  const getServerInput = () =>
    document.getElementById("settings-server-url") as HTMLInputElement | null;

  const handleTestServer = async () => {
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

  const handleSaveServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSaveServer) return;
    getServerInput()?.blur();
    setIsSavingServer(true);
    setServerFeedback("");
    setServerFeedbackKind("idle");
    const res = await testServerConnection(serverUrlDraft);
    setIsSavingServer(false);
    if (res.ok && res.normalizedUrl) {
      const previousUrl = getApiBase();
      const saved = setApiBase(res.normalizedUrl);
      setServerUrlDraft(saved);
      if (fromProfile) {
        setSearchParams({}, { replace: true });
        returnFromServerSettings();
        navigate("/");
        return;
      }
      if (saved !== previousUrl) {
        window.location.reload();
        return;
      }
      setServerFeedbackKind("ok");
      setServerFeedback("Servidor conectado.");
    } else {
      setServerFeedbackKind("error");
      setServerFeedback(
        res.error || "Não foi possível conectar ao servidor.",
      );
      getServerInput()?.focus();
    }
  };

  return (
    <section className="settings-screen">
      {section === "hub" ? (
        <>
          <header className="settings-header">
            <h1>Configurações</h1>
          </header>

          <div className="settings-section">
            <div className="settings-hub-list">
              <button
                type="button"
                className="settings-hub-row"
                onClick={() => setSection("radio")}
              >
                <span className="settings-hub-icon">
                  <Ph.Broadcast size={22} weight="bold" style={{ color: "var(--icon-active)" }} />
                </span>
                <span className="settings-hub-texts">
                  <span className="settings-hub-title">
                    Rádio e recomendações
                  </span>
                  <span className="settings-hub-subtitle">
                    Artistas ocultos e preferências de mix
                  </span>
                </span>
                <Ph.CaretRight size={18} weight="bold" style={{ color: "var(--icon-default)" }} />
              </button>

              <button
                type="button"
                className="settings-hub-row"
                onClick={() => {
                  setReleaseFeedback("");
                  setReleaseFeedbackOk(false);
                  setSection("releases");
                }}
              >
                <span className="settings-hub-icon">
                  <Ph.Sparkle size={22} weight="bold" style={{ color: "var(--icon-active)" }} />
                </span>
                <span className="settings-hub-texts">
                  <span className="settings-hub-title">Radar de Lançamentos</span>
                  <span className="settings-hub-subtitle">
                    Atualização automática diária às 06:30
                  </span>
                </span>
                <Ph.CaretRight size={18} weight="bold" style={{ color: "var(--icon-default)" }} />
              </button>

              <button
                type="button"
                className="settings-hub-row"
                onClick={() => {
                  setServerUrlDraft(getApiBase());
                  setServerFeedback("");
                  setServerFeedbackKind("idle");
                  setSection("server");
                }}
              >
                <span className="settings-hub-icon">
                  <Ph.Link size={22} weight="bold" style={{ color: "var(--icon-active)" }} />
                </span>
                <span className="settings-hub-texts">
                  <span className="settings-hub-title">Servidor</span>
                  <span className="settings-hub-subtitle">
                    {currentServerUrl}
                  </span>
                </span>
                <Ph.CaretRight size={18} weight="bold" style={{ color: "var(--icon-default)" }} />
              </button>
            </div>
          </div>
        </>
      ) : section === "releases" ? (
        <>
          <header className="settings-header">
            <button
              type="button"
              className="settings-back-btn"
              onClick={() => setSection("hub")}
            >
              <Ph.CaretLeft size={18} weight="bold" />
              <span>Configurações</span>
            </button>
            <h1>Radar de Lançamentos</h1>
          </header>

          <div className="settings-section">
            <div className="settings-section-head">
              <h2>Verificar artista</h2>
              <p className="settings-section-desc">
                Atualização automática diária às 06:30. Selecione um artista da
                sua biblioteca para verificar lançamentos agora.
              </p>
            </div>

            <div className="settings-server-card">
              <div className="settings-server-field">
                <label
                  className="settings-server-label"
                  htmlFor="settings-release-artist-search"
                >
                  Filtrar artista
                </label>
                <Input.Root fullWidth>
                  <Input.Icon icon={Ph.MagnifyingGlass} size={18} />
                  <Input.Field
                    id="settings-release-artist-search"
                    type="text"
                    value={releaseSearch}
                    onChange={(e) => setReleaseSearch(e.target.value)}
                    placeholder="Buscar artista na biblioteca..."
                  />
                </Input.Root>
              </div>

              {loadingArtists ? (
                <p className="settings-empty-state">Carregando artistas...</p>
              ) : filteredLibraryArtists.length === 0 ? (
                <p className="settings-empty-state">
                  Nenhum artista encontrado na biblioteca.
                </p>
              ) : (
                <div className="settings-releases-artist-list">
                  {filteredLibraryArtists.map((a) => {
                    const isSelected = a.id === selectedArtistId;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        className={`settings-releases-artist-row ${isSelected ? "selected" : ""}`}
                        onClick={() => {
                          setSelectedArtistId(a.id);
                          setReleaseFeedback("");
                          setReleaseFeedbackOk(false);
                        }}
                      >
                        <span className="settings-blocked-name">{a.name}</span>
                        {isSelected && (
                          <Ph.Check size={16} weight="bold" style={{ color: "var(--icon-active)" }} />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="settings-server-actions">
                <button
                  type="button"
                  className="settings-server-secondary-btn"
                  disabled={!selectedArtist || syncingArtistReleases}
                  onClick={handleSyncSelectedArtist}
                >
                  {syncingArtistReleases
                    ? "Verificando..."
                    : "Verificar lançamentos"}
                </button>
              </div>

              {releaseFeedback && (
                <p
                  className={`settings-server-feedback ${
                    releaseFeedbackOk ? "ok" : ""
                  }`}
                >
                  {releaseFeedback}
                </p>
              )}
            </div>
          </div>
        </>
      ) : section === "server" ? (
        <>
          <header className="settings-header">
            <button
              type="button"
              className="settings-back-btn"
              onClick={handleBackFromServer}
            >
              <Ph.CaretLeft size={18} weight="bold" />
              <span>{fromProfile ? "Perfis" : "Configurações"}</span>
            </button>
            <h1>Servidor</h1>
          </header>

          <div className="settings-section">
            <div className="settings-section-head">
              <h2>Endereço do servidor</h2>
              <p className="settings-section-desc">
                Informe o IP ou domínio e a porta do seu servidor Nocturnus
                (LAN ou Tailscale).
              </p>
            </div>

            <form className="settings-server-card" onSubmit={handleSaveServer}>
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
                <button
                  type="button"
                  className="settings-server-secondary-btn"
                  onClick={handleTestServer}
                  disabled={isServerBusy || !serverUrlDraft.trim()}
                >
                  {isTestingServer ? "Testando..." : "Testar conexão"}
                </button>
                <button
                  type="submit"
                  className="settings-server-primary-btn"
                  disabled={!canSaveServer}
                >
                  {isSavingServer ? "Conectando..." : "Salvar e conectar"}
                </button>
              </div>
            </form>
          </div>
        </>
      ) : (
        <>
          <header className="settings-header">
            <button
              type="button"
              className="settings-back-btn"
              onClick={() => setSection("hub")}
            >
              <Ph.CaretLeft size={18} weight="bold" />
              <span>Configurações</span>
            </button>
            <h1>Rádio e recomendações</h1>
          </header>

          <div className="settings-section">
            <div className="settings-section-head">
              <h2>Artistas ocultos</h2>
              <p className="settings-section-desc">
                Estes artistas não aparecerão nas suas rádios nem na reprodução
                automática.
              </p>
            </div>

            {loading ? (
              <p className="settings-empty-state">Carregando...</p>
            ) : blockedArtists.length === 0 ? (
              <p className="settings-empty-state">Nenhum artista bloqueado.</p>
            ) : (
              <div className="settings-blocked-list">
                {blockedArtists.map((item) => (
                  <div
                    key={item.artistNameNorm}
                    className="settings-blocked-row"
                  >
                    <span className="settings-blocked-name">
                      {item.artistName}
                    </span>
                    <button
                      type="button"
                      className="settings-unblock-btn"
                      disabled={unblockingNorm === item.artistNameNorm}
                      onClick={() => handleUnblock(item)}
                    >
                      {unblockingNorm === item.artistNameNorm
                        ? "Desbloqueando..."
                        : "Desbloquear"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
