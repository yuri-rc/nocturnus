import React, { useEffect, useState } from "react";
import * as Ph from "phosphor-react";
import {
  AppPlaylist,
  addTrackToPlaylist,
  getPlaylist,
  getPlaylists,
  removeTrackFromPlaylist,
} from "../../api/client";
import { Track } from "../../screens/Album";
import logomark from "../../assets/nocturnos_logomark.svg";
import { IconButton } from "../ui/IconButton";
import { Modal } from "../ui/Modal";
import "./styles.css";

interface AddToPlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  tracksToAdd: Track[];
}

export function AddToPlaylistModal({
  isOpen,
  onClose,
  tracksToAdd,
}: AddToPlaylistModalProps) {
  const [playlists, setPlaylists] = useState<AppPlaylist[]>([]);
  const [playlistTrackSets, setPlaylistTrackSets] = useState<
    Record<string, Set<string>>
  >({});
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    getPlaylists()
      .then(async (list) => {
        if (!isMounted) return;
        setPlaylists(list || []);

        // Busca faixas de cada playlist para checar presença
        const sets: Record<string, Set<string>> = {};
        await Promise.all(
          (list || []).map(async (p) => {
            try {
              const details = await getPlaylist(p.id);
              sets[p.id] = new Set((details.tracks || []).map((t) => t.id));
            } catch {
              sets[p.id] = new Set();
            }
          }),
        );
        if (isMounted) {
          setPlaylistTrackSets(sets);
        }
      })
      .catch(() => {
        if (isMounted) setPlaylists([]);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isTrackInPlaylist = (playlistId: string): boolean => {
    const trackSet = playlistTrackSets[playlistId];
    if (!trackSet) return false;
    // Se estiver adicionando 1 faixa, checa se a faixa está na playlist
    if (tracksToAdd.length === 1) {
      return trackSet.has(tracksToAdd[0].id);
    }
    // Se for album (múltiplas faixas), checa se todas já estão na playlist
    return (
      tracksToAdd.length > 0 && tracksToAdd.every((t) => trackSet.has(t.id))
    );
  };

  const handleTogglePlaylist = async (playlist: AppPlaylist) => {
    const inPlaylist = isTrackInPlaylist(playlist.id);
    setLoadingMap((prev) => ({ ...prev, [playlist.id]: true }));

    try {
      if (inPlaylist) {
        // Remove da playlist (minus)
        for (const t of tracksToAdd) {
          try {
            await removeTrackFromPlaylist(playlist.id, t.id);
          } catch {}
        }
        setPlaylistTrackSets((prev) => {
          const updated = new Set(prev[playlist.id] || []);
          tracksToAdd.forEach((t) => updated.delete(t.id));
          return { ...prev, [playlist.id]: updated };
        });
      } else {
        // Adiciona à playlist (plus)
        for (const t of tracksToAdd) {
          try {
            await addTrackToPlaylist(playlist.id, t.id);
          } catch {}
        }
        setPlaylistTrackSets((prev) => {
          const updated = new Set(prev[playlist.id] || []);
          tracksToAdd.forEach((t) => updated.add(t.id));
          return { ...prev, [playlist.id]: updated };
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingMap((prev) => ({ ...prev, [playlist.id]: false }));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      className="add-playlist-modal"
    >
      <Modal.Header title="Adicionar à playlist" onClose={onClose} />

      <Modal.Body className="add-playlist-body">
        <div className="add-playlist-list">
          {playlists.length === 0 ? (
            <p className="add-playlist-empty">Nenhuma playlist encontrada</p>
          ) : (
            playlists.map((playlist) => {
              const inPlaylist = isTrackInPlaylist(playlist.id);
              const isLoading = !!loadingMap[playlist.id];

              return (
                <div key={playlist.id} className="add-playlist-row">
                  {/* Capa 32x32 */}
                  <div className="add-playlist-cover">
                    {playlist.coverPath ? (
                      <img src={playlist.coverPath} alt={playlist.name} />
                    ) : playlist.covers && playlist.covers.length > 0 ? (
                      <img src={playlist.covers[0]} alt={playlist.name} />
                    ) : (
                      <div className="add-playlist-fallback-cover">
                        <img src={logomark} alt="" />
                      </div>
                    )}
                  </div>

                  {/* Nome da Playlist */}
                  <span className="add-playlist-name" title={playlist.name}>
                    {playlist.name}
                  </span>

                  {/* Botão Redondo 32x32 com Plus ou Minus (Figma Group 69) */}
                  <IconButton
                    size="sm"
                    variant="surface"
                    className="add-playlist-toggle-btn"
                    ariaLabel={
                      inPlaylist
                        ? "Remover desta playlist"
                        : "Adicionar a esta playlist"
                    }
                    title={
                      inPlaylist
                        ? "Remover desta playlist"
                        : "Adicionar a esta playlist"
                    }
                    onClick={() => handleTogglePlaylist(playlist)}
                    disabled={isLoading}
                    icon={
                      inPlaylist ? (
                        <Ph.Minus size={18} weight="bold" />
                      ) : (
                        <Ph.Plus size={18} weight="bold" />
                      )
                    }
                  />
                </div>
              );
            })
          )}
        </div>
      </Modal.Body>
    </Modal>
  );
}
