import React, { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as Ph from "phosphor-react";
import logomark from "../../assets/nocturnos_logomark.svg";
import { AppPlaylist, createPlaylist, getPlaylists } from "../../api/client";
import { Input } from "../../components/Input";
import { ActionButton, IconButton } from "../../components/ui";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import "./styles.css";

export function Playlists() {
  const navigate = useNavigate();
  const { activeProfile } = useContext(ProfileContext);
  const [search, setSearch] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");

  const queryKey = `playlists:${activeProfile?.id ?? "anon"}`;
  const { data: playlists = [] } = useCachedQuery<AppPlaylist[]>({
    key: queryKey,
    domains: ["playlists"],
    fetcher: async () => (await getPlaylists()) || [],
    staleTimeMs: 45_000,
    enabled: Boolean(activeProfile),
  });

  const filtered = playlists.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.description &&
        p.description.toLowerCase().includes(search.toLowerCase())),
  );

  function formatDuration(sec: number): string {
    if (sec <= 0) return "0h 0min";
    const hours = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    if (hours === 0) return `${mins}min`;
    return `${hours}h ${mins}min`;
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const created = await createPlaylist(
        newName.trim(),
        newDesc.trim() || undefined,
      );
      patchQueryData<AppPlaylist[]>(queryKey, (prev) => [created, ...prev]);
    } catch {
      const fallback: AppPlaylist = {
        id: `pl-${Date.now()}`,
        name: newName.trim(),
        description: newDesc.trim() || null,
        covers: [],
        trackCount: 0,
        totalDurationSeconds: 0,
        createdAt: new Date().toISOString(),
      };
      patchQueryData<AppPlaylist[]>(queryKey, (prev) => [fallback, ...prev]);
    }
    setNewName("");
    setNewDesc("");
    setIsModalOpen(false);
  }

  function renderCover(item: AppPlaylist) {
    if (item.coverPath) {
      return (
        <div className="playlist-cover-wrapper">
          <img
            src={item.coverPath}
            alt={item.name}
            className="playlist-cover"
          />
        </div>
      );
    }

    const covers = item.covers || [];

    if (covers.length >= 4) {
      return (
        <div className="playlist-cover-mosaic">
          {covers.slice(0, 4).map((c, i) => (
            <img key={i} src={c} alt="" className="mosaic-img" />
          ))}
        </div>
      );
    }

    if (covers.length >= 1) {
      return (
        <div className="playlist-cover-wrapper">
          <img src={covers[0]} alt={item.name} className="playlist-cover" />
        </div>
      );
    }

    return (
      <div className="playlist-cover-wrapper empty">
        <div className="empty-placeholder">
          <img src={logomark} alt="Nocturnus" className="empty-logomark" />
        </div>
      </div>
    );
  }

  return (
    <section className="playlists-page">
      {/* Header */}
      <div className="playlists-header">
        <div className="playlists-title-area">
          <h1>Playlists ({filtered.length})</h1>
          <IconButton
            variant="accent"
            size="md"
            ariaLabel="Criar playlist"
            title="Criar playlist"
            icon={<Ph.Plus size={20} weight="bold" />}
            onClick={() => setIsModalOpen(true)}
          />
        </div>

        <Input.Root size="md" className="playlists-search">
          <Input.Icon icon={Ph.MagnifyingGlass} size={22} />
          <Input.Field
            placeholder="Pesquisar playlist"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <Input.Clear
              onClick={() => setSearch("")}
              title="Limpar pesquisa"
            />
          )}
        </Input.Root>
      </div>

      {/* Grid de Playlists */}
      <div className="playlists-grid">
        {filtered.map((item) => (
          <div
            key={item.id}
            className="playlist-card"
            onClick={() => navigate(`/playlists/${item.id}`)}
          >
            {/* Capa com suporte a Capa Única, Mosaico 4 capas ou Empty State */}
            {renderCover(item)}

            {/* Conteúdo do Card */}
            <div className="playlist-info">
              <div className="playlist-card-top">
                <h2 title={item.name}>{item.name}</h2>
                <IconButton
                  variant="ghost"
                  size="sm"
                  ariaLabel="Opções da playlist"
                  icon={<Ph.DotsThree size={24} weight="bold" />}
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                />
              </div>

              {item.description ? (
                <p className="playlist-desc">{item.description}</p>
              ) : null}

              {item.isShared ? (
                <p className="playlist-desc" style={{ color: "var(--text-secondary)" }}>
                  {item.userId === activeProfile?.id || !item.ownerName
                    ? "Compartilhada"
                    : `Compartilhada por ${item.ownerName}`}
                </p>
              ) : null}

              <div className="playlist-stats">
                <span className="track-count">{item.trackCount} músicas</span>
                <div className="duration-stat">
                  <Ph.Clock size={18} weight="bold" />
                  <span>{formatDuration(item.totalDurationSeconds)}</span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Modal Nova Playlist (Figma Node 131:882 / Group 49) */}
      {isModalOpen && (
        <div className="modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div className="create-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Nova playlist</h2>
              <IconButton
                variant="ghost"
                size="sm"
                ariaLabel="Fechar"
                title="Fechar"
                icon={<Ph.X size={20} weight="bold" />}
                onClick={() => setIsModalOpen(false)}
              />
            </div>

            <form onSubmit={handleCreate} className="modal-form">
              <div className="modal-body">
                {/* Capa / Placeholder com botão de Câmera */}
                <div className="modal-cover-box">
                  <img
                    src={logomark}
                    alt="Nocturnus"
                    className="modal-logomark"
                  />
                  <button
                    type="button"
                    className="modal-camera-btn"
                    title="Adicionar imagem"
                    onClick={() => {}}
                  >
                    <Ph.Camera size={24} weight="bold" />
                  </button>
                </div>

                {/* Campos de Input */}
                <div className="modal-fields">
                  <Input.Root size="md" className="modal-input">
                    <Input.Field
                      autoFocus
                      placeholder="Nome da playlist"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      required
                    />
                  </Input.Root>
                  <Input.Root multiline className="modal-textarea">
                    <Input.Textarea
                      placeholder="Descrição da playlist"
                      value={newDesc}
                      onChange={(e) => setNewDesc(e.target.value)}
                    />
                  </Input.Root>
                </div>
              </div>

              <div className="modal-footer">
                <ActionButton
                  type="submit"
                  variant="accent"
                  disabled={!newName.trim()}
                >
                  Confirmar
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
