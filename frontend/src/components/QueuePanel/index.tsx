import { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./styles.css";
import * as Ph from "phosphor-react";
import { PlaylistContext } from "../../context/PlaylistContext";
import { addToFavorites, coverUrl } from "../../api/client";
import { ActionButton } from "../ui/ActionButton";
import { IconButton } from "../ui/IconButton";
import { clampManualQueueCount } from "../../utils/queuePlayback";

interface MenuState {
  id: string;
  x: number;
  y: number;
  queue: boolean;
}

export function QueuePanel() {
  const {
    playlist,
    playing,
    setPlaying,
    queueOpen,
    setQueueOpen,
    removeFromPlaylist,
    reorderPlaylist,
    recentlyPlayed,
    manualQueueCount,
    clearManualQueue,
  } = useContext(PlaylistContext);
  const [tab, setTab] = useState<"fila" | "recentes">("fila");
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (menuRef.current?.contains(target)) return;
      if (target.closest(".queue-more")) return;
      setMenu(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menu]);

  if (!queueOpen) return null;

  const currentIndex = playing
    ? playlist.findIndex((t) => t.id === playing.id)
    : -1;
  const safeManual =
    currentIndex >= 0
      ? clampManualQueueCount(playlist.length, currentIndex, manualQueueCount)
      : 0;
  const manualQueue =
    currentIndex >= 0
      ? playlist.slice(currentIndex + 1, currentIndex + 1 + safeManual)
      : [];
  const contextUpNext =
    currentIndex >= 0
      ? playlist.slice(currentIndex + 1 + safeManual)
      : playlist;

  const openMenu = (e: React.MouseEvent, id: string, queue: boolean) => {
    const r = e.currentTarget.getBoundingClientRect();
    const clampedY = Math.max(16, Math.min(r.bottom, window.innerHeight - 160));
    const clampedX = Math.max(256, Math.min(r.right, window.innerWidth - 16));
    setMenu((cur) =>
      cur?.id === id ? null : { id, x: clampedX, y: clampedY, queue },
    );
  };

  const renderTrack = (
    t: (typeof playlist)[number],
    isCurrent: boolean,
    inQueue: boolean,
  ) => (
    <div
      key={t.id}
      className={`queue-row${isCurrent ? " current" : ""}${dragId === t.id ? " dragging" : ""}`}
      role="button"
      draggable={inQueue}
      onClick={() => setPlaying(t)}
      onDragStart={(e) => {
        if (!inQueue) return;
        setDragId(t.id);
        e.dataTransfer.effectAllowed = "move";
        const rect = e.currentTarget.getBoundingClientRect();
        e.dataTransfer.setDragImage(
          e.currentTarget,
          e.clientX - rect.left,
          e.clientY - rect.top,
        );
      }}
      onDragEnd={() => setDragId(null)}
      onDragOver={inQueue ? (e) => e.preventDefault() : undefined}
      onDrop={
        inQueue
          ? (e) => {
              e.preventDefault();
              if (dragId && dragId !== t.id) reorderPlaylist(dragId, t.id);
              setDragId(null);
            }
          : undefined
      }
    >
      {inQueue && (
        <button
          className="queue-drag"
          aria-label="Reorganizar"
          onClick={(e) => e.stopPropagation()}
        >
          <Ph.DotsSixVertical size={18} weight="bold" />
        </button>
      )}
      <img
        className="queue-cover"
        src={coverUrl(t.coverPath, { trackId: t.id })}
        alt=""
      />
      <div className="queue-meta">
        <p className="queue-title">{t.title || "Faixa"}</p>
        <p className="queue-artist">
          {typeof t.artist === "object"
            ? t.artist?.name?.replace(/\//g, ", ") || ""
            : String(t.artist || "")}
        </p>
      </div>
      <IconButton
        variant="ghost"
        size="sm"
        className="queue-more"
        ariaLabel="Mais opções"
        onClick={(e) => {
          e.stopPropagation();
          openMenu(e, t.id, inQueue);
        }}
        icon={<Ph.DotsThreeVertical size={20} weight="bold" />}
      />
    </div>
  );

  return (
    <div className="queue-panel">
      <div className="queue-header">
        <div className="queue-tabs">
          <button
            className={`queue-pill${tab === "fila" ? " active" : ""}`}
            onClick={() => setTab("fila")}
          >
            Fila
          </button>
          <button
            className={`queue-pill${tab === "recentes" ? " active" : ""}`}
            onClick={() => setTab("recentes")}
          >
            Tocadas recentemente
          </button>
        </div>
        <IconButton
          variant="ghost"
          size="sm"
          className="queue-close"
          onClick={() => setQueueOpen(false)}
          ariaLabel="Fechar fila"
          icon={<Ph.X size={20} weight="bold" />}
        />
      </div>

      <div className="queue-list">
        {tab === "fila" ? (
          <>
            <p className="queue-section-title">Tocando agora</p>
            {playing ? (
              renderTrack(playing, true, true)
            ) : (
              <p className="queue-empty">Nada tocando</p>
            )}
            {manualQueue.length > 0 && (
              <>
                <div className="queue-section-header">
                  <p className="queue-section-title">A seguir na fila</p>
                  <ActionButton
                    variant="ghost"
                    onClick={clearManualQueue}
                  >
                    Limpar
                  </ActionButton>
                </div>
                {manualQueue.map((t) => renderTrack(t, false, true))}
              </>
            )}
            {manualQueue.length === 0 && contextUpNext.length === 0 ? (
              <>
                <p className="queue-section-title">Próximas</p>
                <p className="queue-empty">Fila vazia</p>
              </>
            ) : (
              contextUpNext.length > 0 && (
                <>
                  <p className="queue-section-title">Próximas</p>
                  {contextUpNext.map((t) => renderTrack(t, false, true))}
                </>
              )
            )}
          </>
        ) : recentlyPlayed.length === 0 ? (
          <p className="queue-empty">Nenhuma tocada recentemente</p>
        ) : (
          recentlyPlayed.map((t) => renderTrack(t, false, false))
        )}
      </div>

      {menu &&
        createPortal(
          <div
            className="queue-menu"
            ref={menuRef}
            style={{
              position: "fixed",
              top: menu.y,
              right: window.innerWidth - menu.x,
            }}
          >
            <button className="queue-menu-item disabled" disabled>
              <Ph.Plus size={18} weight="bold" />
              Adicionar à playlist
            </button>
            <button
              className="queue-menu-item"
              onClick={() => {
                addToFavorites(menu.id);
                setMenu(null);
              }}
            >
              <Ph.Heart size={18} weight="bold" />
              Adicionar a músicas favoritas
            </button>
            <button
              className="queue-menu-item"
              onClick={() => {
                removeFromPlaylist(menu.id);
                setMenu(null);
              }}
            >
              <Ph.Queue size={18} weight="bold" />
              Remover da fila
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
