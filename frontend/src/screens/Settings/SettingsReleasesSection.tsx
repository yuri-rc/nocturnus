import { useContext, useMemo, useState } from "react";
import * as Ph from "phosphor-react";
import { getArtists, syncArtistReleases } from "../../api/client";
import type { Artist as AppArtist } from "../Home";
import { Input } from "../../components/Input";
import { ActionButton, StateView } from "../../components/ui";
import { ProfileContext } from "../../context/ProfileContext";
import { useCachedQuery } from "../../hooks/useCachedQuery";

interface SettingsReleasesSectionProps {
  onBack: () => void;
}

export function SettingsReleasesSection({
  onBack,
}: SettingsReleasesSectionProps) {
  const { activeProfile } = useContext(ProfileContext);
  const [releaseSearch, setReleaseSearch] = useState("");
  const [selectedArtistId, setSelectedArtistId] = useState("");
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
      enabled: Boolean(activeProfile),
    });

  const filteredArtists = useMemo(() => {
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

  const handleSync = async () => {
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
        setReleaseFeedback(
          `Nenhum lançamento novo encontrado para ${res.artistName}.`,
        );
      }
    } catch (err: any) {
      setReleaseFeedback(
        err?.response?.status === 429
          ? "Limite temporário da API atingido. Tente novamente em instantes."
          : "Não foi possível verificar lançamentos deste artista agora.",
      );
    } finally {
      setSyncingArtistReleases(false);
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
        <h1>Radar de Lançamentos</h1>
      </header>

      <div className="settings-section">
        <div className="settings-section-head">
          <h2>Verificar artista</h2>
          <p className="settings-section-desc">
            Atualização automática diária às 06:30. Selecione um artista da sua
            biblioteca para verificar lançamentos agora.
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
            <StateView variant="loading" title="Carregando artistas..." />
          ) : filteredArtists.length === 0 ? (
            <StateView
              variant="empty"
              title="Nenhum artista encontrado na biblioteca."
            />
          ) : (
            <div className="settings-releases-artist-list">
              {filteredArtists.map((a) => {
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
                      <Ph.Check
                        size={16}
                        weight="bold"
                        style={{ color: "var(--icon-active)" }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="settings-server-actions">
            <ActionButton
              variant="surface"
              disabled={!selectedArtist || syncingArtistReleases}
              onClick={handleSync}
            >
              {syncingArtistReleases
                ? "Verificando..."
                : "Verificar lançamentos"}
            </ActionButton>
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
  );
}
