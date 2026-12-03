import { useEffect, useState, type FormEvent } from "react";
import * as Ph from "phosphor-react";
import type { DownloadTrackItem } from "../../api/client";
import { Input } from "../Input";
import "./styles.css";

const URL_RE = /^https?:\/\/.+/i;

interface ManualLinkModalProps {
  track: DownloadTrackItem | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (track: DownloadTrackItem, sourceUrl: string) => Promise<void>;
}

export function ManualLinkModal({
  track,
  busy,
  onClose,
  onSubmit,
}: ManualLinkModalProps) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (track) {
      setUrl(track.sourceUrl || "");
      setError("");
    }
  }, [track]);

  useEffect(() => {
    if (!track) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [track, busy, onClose]);

  if (!track) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed || !URL_RE.test(trimmed)) {
      setError("Cole uma URL válida (https://...).");
      return;
    }
    setError("");
    await onSubmit(track, trimmed);
  };

  const handleBackdropClick = () => {
    if (!busy) onClose();
  };

  return (
    <div className="manual-link-backdrop" onClick={handleBackdropClick}>
      <form
        className="manual-link-modal-box"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className="manual-link-header">
          <h2>Inserir link da fonte</h2>
          <button
            type="button"
            className="manual-link-close-btn"
            onClick={handleBackdropClick}
            disabled={busy}
            title="Fechar"
          >
            <Ph.X size={20} weight="bold" />
          </button>
        </div>

        <div className="manual-link-track-context">
          <p className="manual-link-track-title" title={track.title}>
            {track.title}
          </p>
          <p className="manual-link-track-artist" title={track.artist}>
            {track.artist}
          </p>
        </div>

        <div className="manual-link-field">
          <Input.Root size="md" fullWidth disabled={busy}>
            <Input.Field
              placeholder="https://..."
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError("");
              }}
              disabled={busy}
              autoFocus
            />
          </Input.Root>
          {error && (
            <p className="manual-link-error">
              <Ph.WarningCircle size={16} weight="bold" />
              <span>{error}</span>
            </p>
          )}
        </div>

        <div className="manual-link-footer">
          <button
            type="button"
            className="manual-link-btn-cancel"
            onClick={handleBackdropClick}
            disabled={busy}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="manual-link-btn-submit"
            disabled={busy}
          >
            Enviar link
          </button>
        </div>
      </form>
    </div>
  );
}
