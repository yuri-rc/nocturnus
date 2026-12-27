import { useContext, useState } from "react";
import * as Ph from "phosphor-react";
import {
  BlockedArtist,
  getBlockedArtists,
  unblockArtist,
} from "../../api/client";
import { ActionButton, StateView } from "../../components/ui";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";

interface SettingsRadioSectionProps {
  onBack: () => void;
}

export function SettingsRadioSection({ onBack }: SettingsRadioSectionProps) {
  const { activeProfile } = useContext(ProfileContext);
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
    <>
      <header className="settings-header">
        <ActionButton
          variant="ghost"
          icon={<Ph.CaretLeft size={18} weight="bold" />}
          onClick={onBack}
        >
          Configurações
        </ActionButton>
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
          <StateView variant="loading" title="Carregando..." />
        ) : blockedArtists.length === 0 ? (
          <StateView variant="empty" title="Nenhum artista bloqueado." />
        ) : (
          <div className="settings-blocked-list">
            {blockedArtists.map((item) => (
              <div key={item.artistNameNorm} className="settings-blocked-row">
                <span className="settings-blocked-name">{item.artistName}</span>
                <ActionButton
                  variant="surface"
                  disabled={unblockingNorm === item.artistNameNorm}
                  onClick={() => handleUnblock(item)}
                >
                  {unblockingNorm === item.artistNameNorm
                    ? "Desbloqueando..."
                    : "Desbloquear"}
                </ActionButton>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
