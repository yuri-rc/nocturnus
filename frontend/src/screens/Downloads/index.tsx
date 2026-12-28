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
import { Card } from "../../components/Card";
import { ManualLinkModal } from "../../components/ManualLinkModal";
import { IconButton, StateView } from "../../components/ui";
import { invalidateDomains } from "../../data/queryCache";
import "./styles.css";

const STATUS_LABEL: Record<DownloadTrackItem["status"], string> = {
  pending: "Na fila",
  running: "Baixando",
  completed: "Concluído",
  failed: "Falhou",
  cancelled: "Cancelado",
};

function renderStatusIcon(status: DownloadTrackItem["status"]) {
  switch (status) {
    case "failed":
      return <Ph.WarningCircle size={18} weight="bold" style={{ color: "var(--icon-default)" }} />;
    case "running":
      return (
        <Ph.Spinner
          size={18}
          weight="bold"
          style={{ color: "var(--icon-active)" }}
          className="nocturnus-spin"
        />
      );
    case "pending":
      return <Ph.Clock size={18} weight="bold" style={{ color: "var(--icon-muted)" }} />;
    case "completed":
      return <Ph.Check size={18} weight="bold" style={{ color: "var(--icon-default)" }} />;
    case "cancelled":
      return <Ph.Prohibit size={18} weight="bold" style={{ color: "var(--icon-muted)" }} />;
  }
}

export function Downloads() {
  const [sessions, setSessions] = useState<DownloadSession[]>([]);
  const [worker, setWorker] = useState<WorkerStatus>({ running: false });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [modalTrack, setModalTrack] = useState<DownloadTrackItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const timer = useRef<number | null>(null);
  const lastCompletedRef = useRef<Map<string, number> | null>(null);

  const loadData = async () => {
    try {
      const [s, w] = await Promise.all([
        getDownloadSessions(),
        getWorkerStatus(),
      ]);
      const currentCompleted = new Map<string, number>();
      for (const session of s) {
        currentCompleted.set(session.key, session.completed);
      }
      const prevCompleted = lastCompletedRef.current;
      if (prevCompleted !== null) {
        let hasNewCompletion = false;
        for (const [key, count] of currentCompleted.entries()) {
          if (count > (prevCompleted.get(key) ?? 0)) {
            hasNewCompletion = true;
            break;
          }
        }
        if (hasNewCompletion) {
          invalidateDomains("library", "home", "releases");
        }
      }
      lastCompletedRef.current = currentCompleted;

      setSessions(s);
      setWorker(w);
      setSelectedKey((prev) => {
        if (s.length === 0) return null;
        if (prev === null || !s.some((item) => item.key === prev)) {
          return s[0].key;
        }
        return prev;
      });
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

  const handleManualLinkSubmit = async (
    track: DownloadTrackItem,
    sourceUrl: string,
  ) => {
    setBusy(true);
    setMsg("");
    try {
      await retryWithLinks([
        { jobId: track.jobId, query: track.query, sourceUrl },
      ]);
      setModalTrack(null);
      setMsg("Link enviado. O download foi enfileirado para processamento.");
      await loadData();
    } catch (e: any) {
      setMsg(e?.message || "Falha ao enviar link");
    } finally {
      setBusy(false);
    }
  };

  const activeSession =
    sessions.find((s) => s.key === selectedKey) ?? null;
  const activeJobs = worker.activeJobs ?? [];
  const activeCount =
    worker.runningCount ??
    (activeJobs.length > 0
      ? activeJobs.length
      : worker.running && worker.currentJobId
        ? 1
        : 0);
  const singleActiveTitle = activeJobs[0]
    ? activeJobs[0].artist && activeJobs[0].title
      ? `${activeJobs[0].artist} - ${activeJobs[0].title}`
      : activeJobs[0].title || activeJobs[0].artist || worker.currentTitle || "..."
    : worker.currentTitle || "...";
  const activeTitlesTooltip =
    activeJobs.length > 0
      ? activeJobs
          .map((j) => (j.artist ? `${j.artist} - ${j.title}` : j.title))
          .join("\n")
      : worker.currentTitle || undefined;

  return (
    <section className="downloads">
      <div className="dl-header">
        <h1>Downloads</h1>
        <div
          className={"dl-worker " + (activeCount > 0 ? "on" : "off")}
          title={activeCount > 1 ? activeTitlesTooltip : undefined}
        >
          {activeCount > 1 ? (
            <>
              <Ph.Spinner
                size={16}
                className="nocturnus-spin"
                weight="bold"
                style={{ color: "var(--icon-active)" }}
              />
              <span>Baixando {activeCount} faixas simultâneas</span>
            </>
          ) : activeCount === 1 ? (
            <>
              <Ph.Spinner
                size={16}
                className="nocturnus-spin"
                weight="bold"
                style={{ color: "var(--icon-active)" }}
              />
              <span>Baixando: {singleActiveTitle}</span>
            </>
          ) : (
            <>
              <Ph.CheckCircle size={16} weight="bold" />
              <span>Fila livre</span>
            </>
          )}
        </div>
      </div>

      {msg && (
        <div className="dl-msg">
          <span>{msg}</span>
          <IconButton
            variant="ghost"
            size="sm"
            ariaLabel="Fechar mensagem"
            title="Fechar mensagem"
            icon={<Ph.X size={16} weight="bold" />}
            onClick={() => setMsg("")}
          />
        </div>
      )}

      {sessions.length === 0 ? (
        <StateView
          variant="empty"
          title="Nenhum download iniciado."
          className="dl-empty"
        />
      ) : (
        <div className="dl-layout">
          <aside className="dl-master">
            {sessions.map((s) => {
              const cover = coverUrl(s.coverPath, {
                albumId: s.albumId || undefined,
              });
              const isActive = s.key === selectedKey;
              const progressPct =
                s.total > 0 ? Math.round((s.completed / s.total) * 100) : 0;

              return (
                <button
                  type="button"
                  key={s.key}
                  className={"dl-session-item" + (isActive ? " active" : "")}
                  onClick={() => setSelectedKey(s.key)}
                >
                  <Card.Cover
                    src={cover}
                    size={48}
                    alt={s.title}
                    className="dl-master-cover"
                  />
                  <div className="dl-session-meta">
                    <p className="dl-session-title" title={s.title}>
                      {s.title}
                    </p>
                    <p className="dl-session-artist" title={s.artist}>
                      {s.artist}
                    </p>
                    <div className="dl-session-summary">
                      <div className="dl-progress-track">
                        <div
                          className="dl-progress-fill"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <p className="dl-session-counts">
                        <span>
                          {s.completed}/{s.total} concluídas
                        </span>
                        {s.running > 0 && (
                          <span className="dl-count-running">
                            {" "}
                            • {s.running} baixando
                          </span>
                        )}
                        {s.failed > 0 && (
                          <span className="dl-count-failed">
                            {" "}
                            • {s.failed} falha(s)
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </aside>

          {activeSession && (
            <div className="dl-detail">
              <div className="dl-detail-header">
                <Card.Cover
                  src={coverUrl(activeSession.coverPath, {
                    albumId: activeSession.albumId || undefined,
                  })}
                  size={64}
                  alt={activeSession.title}
                  className="dl-detail-cover"
                />
                <div className="dl-detail-info">
                  <h2 className="dl-detail-title">{activeSession.title}</h2>
                  <p className="dl-detail-artist">{activeSession.artist}</p>
                </div>
                <div className="dl-detail-badges">
                  <span className="dl-detail-badge">
                    {activeSession.completed}/{activeSession.total} concluídas
                  </span>
                  {activeSession.running > 0 && (
                    <span className="dl-detail-badge running">
                      {activeSession.running} baixando
                    </span>
                  )}
                  {activeSession.pending > 0 && (
                    <span className="dl-detail-badge">
                      {activeSession.pending} na fila
                    </span>
                  )}
                  {activeSession.failed > 0 && (
                    <span className="dl-detail-badge failed">
                      {activeSession.failed} falha(s)
                    </span>
                  )}
                </div>
              </div>

              <div className="dl-detail-tracks">
                {activeSession.tracks.map((t) => {
                  const isActionable =
                    t.status === "failed" || t.status === "completed";
                  const isProgressing =
                    t.status === "running" || t.status === "pending";

                  return (
                    <div
                      className={"dl-track status-" + t.status}
                      key={t.jobId}
                    >
                      <div className="dl-track-status-icon">
                        {renderStatusIcon(t.status)}
                      </div>

                      <div className="dl-track-info">
                        <p className="dl-track-title" title={t.title}>
                          {t.title}
                        </p>
                        <p className="dl-track-sub">
                          <span className="dl-track-status-label">
                            {STATUS_LABEL[t.status]}
                          </span>
                          {t.error ? (
                            <span className="dl-track-error">
                              {" "}
                              — {t.error}
                            </span>
                          ) : null}
                        </p>
                      </div>

                      <div className="dl-track-actions">
                        {isActionable && (
                          <>
                            <IconButton
                              variant="ghost"
                              size="sm"
                              ariaLabel="Tentar download novamente"
                              title="Tentar download novamente"
                              disabled={busy}
                              icon={<Ph.DownloadSimple size={18} weight="bold" />}
                              onClick={() => handleRetry(t.jobId)}
                            />
                            <IconButton
                              variant="ghost"
                              size="sm"
                              ariaLabel="Inserir link manual"
                              title="Inserir link manual"
                              disabled={busy}
                              icon={<Ph.Link size={18} weight="bold" />}
                              onClick={() => setModalTrack(t)}
                            />
                          </>
                        )}

                        {isProgressing && (
                          <IconButton
                            variant="ghost"
                            size="sm"
                            ariaLabel="Cancelar download"
                            title="Cancelar download"
                            disabled={busy}
                            icon={<Ph.X size={18} weight="bold" />}
                            onClick={() => handleCancel(t.jobId)}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <ManualLinkModal
        track={modalTrack}
        busy={busy}
        onClose={() => setModalTrack(null)}
        onSubmit={handleManualLinkSubmit}
      />
    </section>
  );
}
