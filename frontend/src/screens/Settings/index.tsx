import { useContext, useState } from "react";
import * as Ph from "phosphor-react";
import {
  BlockedArtist,
  getBlockedArtists,
  unblockArtist,
} from "../../api/client";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import "./styles.css";

type SettingsSection = "hub" | "radio";

export function SettingsComponent() {
  const { activeProfile } = useContext(ProfileContext);
  const [section, setSection] = useState<SettingsSection>("hub");
  const [unblockingNorm, setUnblockingNorm] = useState<string | null>(null);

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
                  <Ph.Broadcast size={22} weight="bold" color="#fd59ca" />
                </span>
                <span className="settings-hub-texts">
                  <span className="settings-hub-title">
                    Rádio e recomendações
                  </span>
                  <span className="settings-hub-subtitle">
                    Artistas ocultos e preferências de mix
                  </span>
                </span>
                <Ph.CaretRight size={18} weight="bold" color="#888888" />
              </button>
            </div>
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
