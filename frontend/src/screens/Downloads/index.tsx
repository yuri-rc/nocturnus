import { useEffect, useRef, useState } from "react";
import * as Ph from "phosphor-react";
import {
  getDownloadSessions,
  getWorkerStatus,
  retryWithLinks,
  retryJob,
  cancelDownload,
  coverUrl,
  type DownloadSession,
  type DownloadTrackItem,
  type WorkerStatus,
} from "../../api/client";
import "./styles.css";

const STATUS_LABEL: Record<DownloadTrackItem["status"], string> = {
  pending: "Na fila",
  running: "Baixando",
  completed: "Concluído",
  failed: "Falhou",
  cancelled: "Cancelado",
};

const YT_RE = /^https?:\/\/(music\.)?youtube\.com\//i;

export function Downloads() {
  const [sessions, setSessions] = useState<DownloadSession[]>([]);
  const [worker, setWorker] = useState<WorkerStatus>({ running: false });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [linkInputs, setLinkInputs] = useState<Record<string, string>>({});
  const [openInputJobId, setOpenInputJobId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const timer = useRef<number | null>(null);

  const loadData = async () => {
    try {
      const [s, w] = await Promise.all([
        getDownloadSessions(),
        getWorkerStatus(),
      ]);
      setSessions(s);
      setWorker(w);
    } catch (e: any) {
      setMsg(e?.message || "Erro ao carregar downloads");
    }
  };

  useEffect(() => {
    loadData();
    timer.current = window.setInterval(loadData, 3000);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, []);

  const setLink = (jobId: string, v: string) =>
    setLinkInputs((p) => ({ ...p, [jobId]: v }));

  const sendOne = async (track: DownloadTrackItem) => {
    const url = (linkInputs[track.jobId] || "").trim();
    if (!url || !YT_RE.test(url)) {
      setMsg("Cole um link válido do YouTube Music (music.youtube.com/...).");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      await retryWithLinks([
        { jobId: track.jobId, query: track.query, ytMusicUrl: url },
      ]);
      setLinkInputs((p) => ({ ...p, [track.jobId]: "" }));
      setOpenInputJobId(null);
      setMsg("Link enviado. O download foi enfileirado para processamento.");
      await loadData();
    } catch (e: any) {
      setMsg(e?.message || "Falha ao enviar link");
    } finally {
      setBusy(false);
    }
  };

  const handleRetry = async (jobId: string) => {
    setBusy(true);
    setMsg("");
    try {
      await retryJob(jobId);
      setMsg("Download reenviado para a fila.");
      await loadData();
    } catch (e: any) {
      setMsg(e?.message || "Falha ao retentar download");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (jobId: string) => {
    setBusy(true);
    setMsg("");
    try {
      await cancelDownload(jobId);
      setMsg("Download cancelado.");
      await loadData();
    } catch (e: any) {
      setMsg(e?.message || "Falha ao cancelar download");
    } finally {
      setBusy(false);
    }
  };

  const sendAll = async () => {
    const items = sessions
      .flatMap((s) => s.tracks)
      .filter(
        (t) => linkInputs[t.jobId] && YT_RE.test(linkInputs[t.jobId].trim()),
      )
      .map((t) => ({
        jobId: t.jobId,
        query: t.query,
        ytMusicUrl: linkInputs[t.jobId].trim(),
      }));
    if (!items.length) {
      setMsg("Nenhum link preenchido.");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      await retryWithLinks(items);
      setLinkInputs({});
      setOpenInputJobId(null);
      setMsg(
        `Enviados ${items.length} link(s). Os downloads serão processados na fila.`,
      );
      await loadData();
    } catch (e: any) {
      setMsg(e?.message || "Falha ao enviar links");
    } finally {
      setBusy(false);
    }
  };

  const failedCount = sessions.reduce((a, s) => a + s.failed, 0);
  const hasFilledLinks = sessions
    .flatMap((s) => s.tracks)
    .some((t) => linkInputs[t.jobId] && YT_RE.test(linkInputs[t.jobId].trim()));

  return (
    <section className="downloads">
      <div className="dl-header">
        <h1>Downloads</h1>
        <div
          className={
            "dl-worker " +
            (worker.running && worker.currentJobId ? "on" : "off")
          }
        >
          {worker.running && worker.currentJobId ? (
            <>
              <Ph.Spinner size={16} className="spin" weight="bold" />
              <span>Baixando: {worker.currentTitle || "..."}</span>
            </>
          ) : (
            <>
              <Ph.CheckCircle size={16} weight="bold" />
              <span>Fila livre</span>
            </>
          )}
        </div>
      </div>

      {msg && <p className="dl-msg">{msg}</p>}

      {sessions.length === 0 && (
        <p className="dl-hint">Nenhum download iniciado.</p>
      )}

      <div className="dl-sessions">
        {sessions.map((s) => {
          const cover = coverUrl(s.coverPath, {
            albumId: s.albumId || undefined,
          });
          const open = expanded === s.key;
          return (
            <div className="dl-session" key={s.key}>
              <div
                className="dl-session-head"
                onClick={() => setExpanded(open ? null : s.key)}
              >
                {cover ? (
                  <img src={cover} alt="" className="dl-cover" />
                ) : (
                  <div className="dl-cover fallback" />
                )}
                <div className="dl-session-meta">
                  <p className="dl-session-title">{s.title}</p>
                  <p className="dl-session-artist">{s.artist}</p>
                  <div className="dl-badges">
                    {s.failed > 0 && (
                      <span className="badge bad">{s.failed} falha(s)</span>
                    )}
                    {s.running > 0 && (
                      <span className="badge run">{s.running} baixando</span>
                    )}
                    {s.pending > 0 && (
                      <span className="badge pend">{s.pending} na fila</span>
                    )}
                    <span className="badge ok">{s.completed} ok</span>
                  </div>
                </div>
                <Ph.CaretDown
                  size={20}
                  className={"dl-caret " + (open ? "open" : "")}
                />
              </div>

              {open && (
                <div className="dl-tracks">
                  {s.tracks.map((t) => {
                    const isActionable =
                      t.status === "failed" || t.status === "completed";
                    const isProgressing =
                      t.status === "running" || t.status === "pending";

                    return (
                      <div
                        className={"dl-track status-" + t.status}
                        key={t.jobId}
                      >
                        <div className="dl-track-info">
                          <p className="dl-track-title">{t.title}</p>
                          <p className="dl-track-sub">
                            {STATUS_LABEL[t.status]}
                            {t.error ? ` — ${t.error}` : ""}
                          </p>
                        </div>

                        {/* Se o input de link estiver aberto para esta faixa */}
                        {openInputJobId === t.jobId ? (
                          <div className="dl-track-retry">
                            <input
                              type="text"
                              placeholder="Cole o link do YouTube Music"
                              value={linkInputs[t.jobId] || ""}
                              onChange={(e) => setLink(t.jobId, e.target.value)}
                              onKeyDown={(e) => e.key === "Enter" && sendOne(t)}
                              autoFocus
                            />
                            <button
                              type="button"
                              className="primary"
                              disabled={busy}
                              onClick={() => sendOne(t)}
                            >
                              OK
                            </button>
                            <button
                              type="button"
                              className="cancel-btn"
                              onClick={() => setOpenInputJobId(null)}
                              title="Cancelar"
                            >
                              <Ph.X size={16} />
                            </button>
                          </div>
                        ) : (
                          <div className="dl-track-actions">
                            {/* Ações apenas para Faixas Concluídas ou com Falha */}
                            {isActionable && (
                              <>
                                <button
                                  type="button"
                                  className="dl-track-action-btn"
                                  title="Tentar download novamente (Retry)"
                                  disabled={busy}
                                  onClick={() => handleRetry(t.jobId)}
                                >
                                  <Ph.ArrowCounterClockwise
                                    size={18}
                                    weight="bold"
                                  />
                                </button>
                                <button
                                  type="button"
                                  className="dl-track-action-btn"
                                  title="Inserir link manual do YouTube Music"
                                  disabled={busy}
                                  onClick={() => setOpenInputJobId(t.jobId)}
                                >
                                  <Ph.LinkSimple size={18} weight="bold" />
                                </button>
                              </>
                            )}

                            {/* Cancelamento para faixas em andamento ou na fila */}
                            {isProgressing && (
                              <button
                                type="button"
                                className="dl-track-action-btn cancel-action"
                                title="Cancelar download"
                                disabled={busy}
                                onClick={() => handleCancel(t.jobId)}
                              >
                                <Ph.X size={18} weight="bold" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {(failedCount > 0 || hasFilledLinks) && (
        <div className="dl-footer">
          <button
            className="primary"
            disabled={busy || !hasFilledLinks}
            onClick={sendAll}
          >
            <Ph.PaperPlaneTilt size={16} weight="bold" /> Enviar links
            preenchidos
          </button>
        </div>
      )}
    </section>
  );
}
