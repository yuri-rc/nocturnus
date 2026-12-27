import { useEffect, useState, type FormEvent } from "react";
import * as Ph from "phosphor-react";
import type { DownloadTrackItem } from "../../api/client";
import { Input } from "../Input";
import { Modal } from "../ui/Modal";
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

  const handleSafeClose = () => {
    if (!busy) onClose();
  };

  return (
    <Modal
      isOpen={Boolean(track)}
      onClose={handleSafeClose}
      size="md"
      className="manual-link-modal"
    >
      <form className="manual-link-form" onSubmit={handleSubmit}>
        <Modal.Header
          title="Inserir link da fonte"
          onClose={handleSafeClose}
          closeDisabled={busy}
        />

        <Modal.Body className="manual-link-body">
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
        </Modal.Body>

        <Modal.Footer>
          <button
            type="button"
            className="manual-link-btn-cancel"
            onClick={handleSafeClose}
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
        </Modal.Footer>
      </form>
    </Modal>
  );
}
