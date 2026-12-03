import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Ph from "phosphor-react";
import {
  addTrackToPlaylist,
  coverUrl,
  createPlaylist,
  RetrospectivePayload,
  SoundtrackItem,
  streamUrl,
} from "../../api/client";
import {
  exportRetrospectiveSummaryPng,
  RetrospectiveSummaryCard,
} from "./RetrospectiveSummaryCard";
import "./styles.css";

interface RetrospectiveStoriesProps {
  payload: RetrospectivePayload;
  onClose: () => void;
}

const SLIDE_DURATION_MS = 7000;
const BUILDUP_DURATION_MS = 1800;

let prewarmedAudioEl: HTMLAudioElement | null = null;
let prewarmedTrackId: string | null = null;
let prewarmedReady = false;

export function warmUpRetroIntro(item: SoundtrackItem | null): void {
  if (!item?.trackId) return;
  if (prewarmedTrackId === item.trackId && prewarmedAudioEl) return;
  if (prewarmedAudioEl) {
    prewarmedAudioEl.pause();
    prewarmedAudioEl.removeAttribute("src");
    prewarmedAudioEl.load();
    prewarmedAudioEl = null;
  }
  const el = new Audio();
  el.preload = "auto";
  el.volume = 0;
  prewarmedTrackId = item.trackId;
  prewarmedReady = false;
  el.src = streamUrl(item.trackId);
  el.addEventListener(
    "loadedmetadata",
    () => {
      if (prewarmedTrackId !== item.trackId) return;
      const seekTarget = Math.max(0, Math.min(item.startSeconds || 0, Math.max(0, (el.duration || 0) - 5)));
      if (Number.isFinite(seekTarget) && seekTarget > 0) {
        el.addEventListener(
          "seeked",
          () => {
            if (prewarmedTrackId === item.trackId) prewarmedReady = true;
          },
          { once: true },
        );
        el.currentTime = seekTarget;
      } else {
        el.addEventListener(
          "canplay",
          () => {
            if (prewarmedTrackId === item.trackId) prewarmedReady = true;
          },
          { once: true },
        );
      }
    },
    { once: true },
  );
  el.load();
  prewarmedAudioEl = el;
}

function useAnimatedNumber(target: number, active: boolean, durationMs = 1100): number {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!active) {
      setValue(0);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, active, durationMs]);

  return value;
}

function periodLabelPt(period: string): string {
  switch (period) {
    case "madrugada":
      return "na madrugada";
    case "manha":
      return "pela manhã";
    case "tarde":
      return "à tarde";
    default:
      return "à noite";
  }
}

export function RetrospectiveStories({ payload, onClose }: RetrospectiveStoriesProps) {
  const isAnnual = payload.periodType === "annual";
  const totalSlides = isAnnual ? 10 : 6;
  const lastSlideIndex = totalSlides - 1;

  const [slideIndex, setSlideIndex] = useState(0);
  const [progress, setProgress] = useState(0); // 0..1
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [buildupRevealed, setBuildupRevealed] = useState(false);
  const [sprintStep, setSprintStep] = useState(0);
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [playlistSaved, setPlaylistSaved] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [previewTrack, setPreviewTrack] = useState<SoundtrackItem | null>(null);

  useEffect(() => {
    setPreviewTrack(null);
  }, [slideIndex]);

  interface WebDeckState {
    el: HTMLAudioElement | null;
    trackId: string | null;
    isReady: boolean;
    fadeRaf: number | null;
    onReady: (() => void) | null;
  }

  const deckARef = useRef<HTMLAudioElement | null>(null);
  const deckBRef = useRef<HTMLAudioElement | null>(null);
  const decksRef = useRef<{ active: WebDeckState; standby: WebDeckState }>({
    active: { el: null, trackId: null, isReady: false, fadeRaf: null, onReady: null },
    standby: { el: null, trackId: null, isReady: false, fadeRaf: null, onReady: null },
  });
  const isPausedRef = useRef(false);
  const isMutedRef = useRef(false);
  const holdStartRef = useRef<number>(0);
  const isHoldingRef = useRef(false);

  // Pausa áudio local principal sem enviar PAUSE no WebSocket
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("nocturnus:pause-local-audio"));
  }, []);

  const chapterTrackFor = useCallback(
    (idx: number): SoundtrackItem | null => {
      if (idx < 0 || idx >= totalSlides) return null;
      const key = isAnnual
        ? `A-${String(idx + 1).padStart(2, "0")}`
        : `M-${String(idx + 1).padStart(2, "0")}`;
      const st = payload.soundtrack;
      const fromMap = st.chapters?.[key];
      if (fromMap) return fromMap;
      if (!isAnnual) {
        switch (idx) {
          case 0:
            return st.intro || st.topTrack;
          case 1:
            return st.topTrack;
          case 2:
            return st.topTrack || st.intro;
          case 3:
          case 4:
            return st.topArtist || st.topTrack;
          default:
            return st.summary || st.topTrack;
        }
      } else {
        switch (idx) {
          case 0:
            return st.intro || st.topTrack;
          case 1:
            return st.topTrack;
          case 2:
            return st.topTrack || st.intro;
          case 3:
            return st.topAlbum || st.topTrack;
          case 4:
          case 5:
          case 6:
          case 7:
          case 8:
            return st.topArtist || st.topTrack;
          default:
            return st.summary || st.topTrack;
        }
      }
    },
    [isAnnual, totalSlides, payload.soundtrack],
  );

  // Decide qual trilha toca em cada slide (com preview interativo)
  const desiredSoundtrack: SoundtrackItem | null = useMemo(() => {
    if (previewTrack) return previewTrack;
    if (slideIndex === 1 && !buildupRevealed) return null;
    return chapterTrackFor(slideIndex);
  }, [previewTrack, slideIndex, buildupRevealed, chapterTrackFor]);

  const nextPreloadSoundtrack: SoundtrackItem | null = useMemo(() => {
    if (slideIndex === 1 && !buildupRevealed) return chapterTrackFor(1);
    return chapterTrackFor(slideIndex + 1);
  }, [slideIndex, buildupRevealed, chapterTrackFor]);

  const fadeDeckVolume = useCallback((deck: WebDeckState, targetVol: number, durationMs = 550) => {
    if (deck.fadeRaf) cancelAnimationFrame(deck.fadeRaf);
    const audio = deck.el;
    if (!audio) return;
    const startVol = audio.volume;
    const startTime = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      audio.volume = Math.max(0, Math.min(1, startVol + (targetVol - startVol) * t));
      if (t < 1) {
        deck.fadeRaf = requestAnimationFrame(step);
      } else {
        deck.fadeRaf = null;
        if (targetVol === 0) audio.pause();
      }
    };
    deck.fadeRaf = requestAnimationFrame(step);
  }, []);

  const prepareWebDeck = useCallback((deck: WebDeckState, trackId: string, startSeconds: number) => {
    const audio = deck.el;
    if (!audio) return;
    if (deck.fadeRaf) cancelAnimationFrame(deck.fadeRaf);
    deck.onReady = null;
    deck.isReady = false;
    deck.trackId = trackId;

    audio.pause();
    audio.volume = 0;
    audio.muted = isMutedRef.current;
    audio.src = streamUrl(trackId);

    const markReady = () => {
      if (deck.trackId !== trackId || deck.isReady) return;
      deck.isReady = true;
      const cb = deck.onReady;
      deck.onReady = null;
      cb?.();
    };

    const onMeta = () => {
      if (deck.trackId !== trackId) return;
      const seekTarget = Math.max(
        0,
        Math.min(startSeconds || 0, Math.max(0, (audio.duration || 0) - 5)),
      );
      if (Number.isFinite(seekTarget) && seekTarget > 0) {
        audio.addEventListener("seeked", markReady, { once: true });
        audio.currentTime = seekTarget;
      } else {
        audio.addEventListener("canplay", markReady, { once: true });
      }
    };

    audio.addEventListener("loadedmetadata", onMeta, { once: true });
    audio.load();
  }, []);

  useEffect(() => {
    const firstTrack = chapterTrackFor(0);
    if (firstTrack && prewarmedAudioEl && prewarmedTrackId === firstTrack.trackId) {
      decksRef.current.active.el = prewarmedAudioEl;
      decksRef.current.active.trackId = firstTrack.trackId;
      decksRef.current.active.isReady = prewarmedReady || prewarmedAudioEl.readyState >= 3;
      if (!decksRef.current.active.isReady) {
        const adoptedEl = prewarmedAudioEl;
        const onReadyAdopted = () => {
          if (decksRef.current.active.trackId === firstTrack.trackId) {
            decksRef.current.active.isReady = true;
            const cb = decksRef.current.active.onReady;
            decksRef.current.active.onReady = null;
            cb?.();
          }
        };
        adoptedEl.addEventListener("canplay", onReadyAdopted, { once: true });
        adoptedEl.addEventListener("seeked", onReadyAdopted, { once: true });
      }
      prewarmedAudioEl = null;
      prewarmedTrackId = null;
      prewarmedReady = false;
    } else {
      decksRef.current.active.el = deckARef.current;
    }
    decksRef.current.standby.el = deckBRef.current;
  }, [chapterTrackFor]);

  // Gerencia Dual-Deck isolado (playOrCrossfade / fadeOutAndPause)
  useEffect(() => {
    isMutedRef.current = isMuted;
    isPausedRef.current = isPaused;
    const { active, standby } = decksRef.current;
    if (active.el) active.el.muted = isMuted;
    if (standby.el) standby.el.muted = isMuted;

    if (!desiredSoundtrack) {
      active.onReady = null;
      if (active.el && !active.el.paused) {
        fadeDeckVolume(active, 0, 450);
      }
      return;
    }

    const startWhenReady = (deck: WebDeckState, fadeInMs: number) => {
      const trigger = () => {
        if (!isPausedRef.current && deck.el) {
          deck.el.volume = 0;
          deck.el.play().catch(() => {});
          fadeDeckVolume(deck, 0.85, fadeInMs);
        }
      };
      if (deck.isReady) {
        trigger();
      } else {
        deck.onReady = trigger;
      }
    };

    if (active.trackId === desiredSoundtrack.trackId) {
      if (!isPaused && active.el && active.el.paused) {
        startWhenReady(active, 200);
      }
      return;
    }

    const outgoing = active;
    const incoming = standby;
    if (outgoing.el && !outgoing.el.paused) {
      fadeDeckVolume(outgoing, 0, 450);
    }
    decksRef.current.active = incoming;
    decksRef.current.standby = outgoing;

    if (incoming.trackId !== desiredSoundtrack.trackId) {
      prepareWebDeck(incoming, desiredSoundtrack.trackId, desiredSoundtrack.startSeconds);
    }
    const fadeInMs = slideIndex === 1 && buildupRevealed ? 180 : 550;
    startWhenReady(incoming, fadeInMs);
  }, [desiredSoundtrack, isMuted, isPaused, slideIndex, buildupRevealed, fadeDeckVolume, prepareWebDeck]);

  // Lookahead preload da próxima faixa no deck standby
  useEffect(() => {
    if (!nextPreloadSoundtrack) return;
    const { active, standby } = decksRef.current;
    if (
      active.trackId === nextPreloadSoundtrack.trackId ||
      standby.trackId === nextPreloadSoundtrack.trackId
    ) {
      return;
    }
    prepareWebDeck(standby, nextPreloadSoundtrack.trackId, nextPreloadSoundtrack.startSeconds);
  }, [nextPreloadSoundtrack, prepareWebDeck]);

  // Sincroniza pause/resume sem perder seek nem cancelar preload do standby
  useEffect(() => {
    isPausedRef.current = isPaused;
    const { active } = decksRef.current;
    const audio = active.el;
    if (!audio || !active.trackId) return;
    if (isPaused) {
      if (active.fadeRaf) cancelAnimationFrame(active.fadeRaf);
      audio.pause();
    } else if (active.isReady) {
      audio.play().catch(() => {});
      if (audio.volume < 0.2) {
        fadeDeckVolume(active, 0.85, 200);
      }
    }
  }, [isPaused, fadeDeckVolume]);

  // Cleanup ao fechar
  useEffect(() => {
    return () => {
      const { active, standby } = decksRef.current;
      [active, standby].forEach((d) => {
        if (d.fadeRaf) cancelAnimationFrame(d.fadeRaf);
        if (d.el) {
          d.el.pause();
          d.el.removeAttribute("src");
          d.el.load();
        }
      });
    };
  }, []);

  // Build-up de suspense no slide 2 com grace window para drop sincronizado
  useEffect(() => {
    if (slideIndex !== 1) {
      setBuildupRevealed(true);
      return;
    }
    setBuildupRevealed(false);
    const topTrackId = payload.soundtrack.topTrack?.trackId;
    let pollTimer: number | null = null;
    const startAt = performance.now();

    const checkDrop = () => {
      const elapsed = performance.now() - startAt;
      const { active, standby } = decksRef.current;
      const preloadedReady =
        !!topTrackId &&
        ((active.trackId === topTrackId && active.isReady) ||
          (standby.trackId === topTrackId && standby.isReady));

      if (elapsed >= BUILDUP_DURATION_MS && (preloadedReady || elapsed >= BUILDUP_DURATION_MS + 1500)) {
        setBuildupRevealed(true);
        return;
      }
      pollTimer = window.setTimeout(checkDrop, 50);
    };

    pollTimer = window.setTimeout(checkDrop, BUILDUP_DURATION_MS);
    return () => {
      if (pollTimer) window.clearTimeout(pollTimer);
    };
  }, [slideIndex, payload.soundtrack.topTrack?.trackId]);

  // Corrida de artistas (Anual slide índice 4)
  useEffect(() => {
    if (!isAnnual || slideIndex !== 4) {
      setSprintStep(0);
      return;
    }
    setSprintStep(0);
    const interval = window.setInterval(() => {
      setSprintStep((prev) => (prev < 10 ? prev + 1 : prev));
    }, 380);
    return () => window.clearInterval(interval);
  }, [isAnnual, slideIndex]);

  const goNext = useCallback(() => {
    if (slideIndex < lastSlideIndex) {
      setSlideIndex((i) => i + 1);
      setProgress(0);
    }
  }, [slideIndex, lastSlideIndex]);

  const goPrev = useCallback(() => {
    if (slideIndex > 0) {
      setSlideIndex((i) => i - 1);
      setProgress(0);
    } else {
      setProgress(0);
    }
  }, [slideIndex]);

  // Timer da barra de progresso (último slide fica parado em 100%)
  useEffect(() => {
    if (slideIndex === lastSlideIndex) {
      setProgress(1);
      return;
    }
    if (isPaused) return;

    let lastTick = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const dt = now - lastTick;
      lastTick = now;
      setProgress((prev) => {
        const next = prev + dt / SLIDE_DURATION_MS;
        if (next >= 1) {
          goNext();
          return 0;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [slideIndex, lastSlideIndex, isPaused, goNext]);

  // Atalhos de teclado
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight") {
        goNext();
      } else if (e.key === "ArrowLeft") {
        goPrev();
      } else if (e.key === " ") {
        e.preventDefault();
        setIsPaused((p) => !p);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, goNext, goPrev]);

  const handlePointerDown = () => {
    holdStartRef.current = performance.now();
    isHoldingRef.current = true;
    setIsPaused(true);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isHoldingRef.current) return;
    isHoldingRef.current = false;
    const heldMs = performance.now() - holdStartRef.current;
    setIsPaused(false);

    // Se foi toque rápido (< 220ms), navega esquerda (1/3) ou direita (2/3)
    if (heldMs < 220) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      if (relX < 0.33) {
        goPrev();
      } else {
        goNext();
      }
    }
  };

  const handleSavePlaylist = async () => {
    if (savingPlaylist || playlistSaved || payload.topPlaylistTrackIds.length === 0) return;
    setSavingPlaylist(true);
    try {
      const title =
        payload.periodType === "annual"
          ? `Retrospectiva ${payload.periodLabel}`
          : `Retrospectiva ${payload.periodLabel}`;
      const created = await createPlaylist(
        title,
        `Suas faixas mais ouvidas em ${payload.periodLabel}`,
      );
      for (const trackId of payload.topPlaylistTrackIds) {
        await addTrackToPlaylist(created.id, trackId).catch(() => {});
      }
      setPlaylistSaved(true);
    } finally {
      setSavingPlaylist(false);
    }
  };

  const handleDownloadPng = async () => {
    if (exportingPng) return;
    setExportingPng(true);
    try {
      await exportRetrospectiveSummaryPng(payload);
    } finally {
      setExportingPng(false);
    }
  };

  const animatedMinutes = useAnimatedNumber(payload.totals.totalMinutes, slideIndex === 0);
  const animatedHours = useAnimatedNumber(payload.totals.totalHours, slideIndex === 0);

  const topTrack = payload.topTracks[0];
  const topArtist = payload.topArtists[0];
  const topAlbum = payload.topAlbums[0];
  const maxTrackPlays = Math.max(1, ...payload.topTracks.slice(0, 5).map((t) => t.plays));

  const renderSlideContent = () => {
    // Slide 0: Abertura & Tempo
    if (slideIndex === 0) {
      return (
        <div className="retro-slide retro-slide-intro">
          <span className="retro-tag">
            {isAnnual ? `RETROSPECTIVA ${payload.periodLabel}` : `SEU MÊS EM MÚSICA`}
          </span>
          <h2 className="retro-big-stat">{animatedMinutes.toLocaleString("pt-BR")}</h2>
          <p className="retro-big-label">minutos ouvindo no Nocturnus</p>

          <div className="retro-stat-pills">
            <div className="retro-pill">
              <strong>{animatedHours}h</strong>
              <span>no total</span>
            </div>
            <div className="retro-pill">
              <strong>{payload.totals.activeDays}</strong>
              <span>dias ativos</span>
            </div>
            {isAnnual ? (
              <div className="retro-pill">
                <strong>{payload.totals.uniqueArtists}</strong>
                <span>artistas</span>
              </div>
            ) : (
              payload.totals.deltaVsPreviousPercent !== null && (
                <div className="retro-pill">
                  <strong>
                    {payload.totals.deltaVsPreviousPercent >= 0 ? "+" : ""}
                    {payload.totals.deltaVsPreviousPercent}%
                  </strong>
                  <span>vs. mês anterior</span>
                </div>
              )
            )}
          </div>
        </div>
      );
    }

    // Slide 1: Suspense + Música #1
    if (slideIndex === 1) {
      if (!buildupRevealed) {
        return (
          <div className="retro-slide retro-slide-buildup">
            <p className="retro-buildup-text">
              {isAnnual
                ? "Uma música definiu o seu ano..."
                : "Uma música não saiu do seu fone..."}
            </p>
          </div>
        );
      }

      const trackCover = topTrack?.coverUrl
        ? coverUrl(topTrack.coverUrl, { trackId: topTrack.trackId })
        : "";
      return (
        <div className="retro-slide retro-slide-reveal">
          <span className="retro-tag">SUA MÚSICA #1</span>
          {trackCover && (
            <img src={trackCover} alt={topTrack?.title || ""} className="retro-hero-cover" />
          )}
          <h2 className="retro-reveal-title">{topTrack?.title || "—"}</h2>
          <p className="retro-reveal-sub">{topTrack?.artistName}</p>
          {topTrack && (
            <div className="retro-stat-pills">
              <div className="retro-pill">
                <strong>{topTrack.plays}</strong>
                <span>reproduções</span>
              </div>
              <div className="retro-pill">
                <strong>{Math.round(topTrack.totalSeconds / 60)} min</strong>
                <span>ouvidos</span>
              </div>
            </div>
          )}
        </div>
      );
    }

    // Slide 2: Top 5 Músicas
    if (slideIndex === 2) {
      return (
        <div className="retro-slide retro-slide-list">
          <span className="retro-tag">
            {isAnnual ? "TOP 5 MÚSICAS DO ANO" : "TOP 5 MÚSICAS DO MÊS"}
          </span>
          <div className="retro-top-list">
            {payload.topTracks.slice(0, 5).map((t, idx) => {
              const c = t.coverUrl ? coverUrl(t.coverUrl, { trackId: t.trackId }) : "";
              const pct = Math.max(12, Math.round((t.plays / maxTrackPlays) * 100));
              return (
                <div
                  key={t.trackId}
                  className="retro-top-row"
                  style={{
                    animationDelay: `${idx * 100}ms`,
                    cursor: "pointer",
                    outline: previewTrack?.trackId === t.trackId ? "2px solid #FD59CA" : "none",
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPreviewTrack({
                      trackId: t.trackId,
                      title: t.title,
                      artistName: t.artistName,
                      startSeconds: Math.floor((t.duration || 180) * 0.28),
                    });
                  }}
                >
                  <span className="retro-rank">{t.rank}</span>
                  {c ? (
                    <img src={c} alt={t.title} className="retro-row-cover" />
                  ) : (
                    <div className="retro-row-cover placeholder" />
                  )}
                  <div className="retro-row-info">
                    <div className="retro-row-head">
                      <strong>{t.title}</strong>
                      <span>{t.plays}x</span>
                    </div>
                    <small>{t.artistName}</small>
                    <div className="retro-bar-track">
                      <div className="retro-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    // Mensal Slide 3: Top 5 Artistas | Anual Slide 3: Top 5 Álbuns
    if (!isAnnual && slideIndex === 3) {
      const artistCover = topArtist?.coverUrl ? coverUrl(topArtist.coverUrl) : "";
      return (
        <div className="retro-slide retro-slide-artists">
          <span className="retro-tag">TOP 5 ARTISTAS</span>
          {topArtist && (
            <div className="retro-artist-hero">
              {artistCover ? (
                <img src={artistCover} alt={topArtist.name} className="retro-artist-avatar" />
              ) : (
                <div className="retro-artist-avatar placeholder" />
              )}
              <h2>#1 {topArtist.name}</h2>
              <p>{topArtist.sharePercent}% do seu tempo de escuta</p>
            </div>
          )}
          <div className="retro-compact-list">
            {payload.topArtists.slice(1, 5).map((a, idx) => (
              <div
                key={`${a.rank}-${a.name}`}
                className="retro-compact-row"
                style={{
                  animationDelay: `${idx * 90}ms`,
                  cursor: a.topTrackId ? "pointer" : "default",
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (a.topTrackId) {
                    setPreviewTrack({
                      trackId: a.topTrackId,
                      title: a.topTrackTitle || a.name,
                      artistName: a.name,
                      startSeconds: 30,
                    });
                  }
                }}
              >
                <span>#{a.rank}</span>
                <strong>{a.name}</strong>
                <small>{a.sharePercent}%</small>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (isAnnual && slideIndex === 3) {
      const albumCover = topAlbum?.coverUrl
        ? coverUrl(topAlbum.coverUrl, { albumId: topAlbum.albumId || undefined })
        : "";
      return (
        <div className="retro-slide retro-slide-reveal">
          <span className="retro-tag">TOP ÁLBUNS DO ANO</span>
          {albumCover && (
            <img src={albumCover} alt={topAlbum?.title || ""} className="retro-hero-cover" />
          )}
          <h2 className="retro-reveal-title">{topAlbum?.title || "—"}</h2>
          <p className="retro-reveal-sub">{topAlbum?.artistName}</p>
          {topAlbum && (
            <p className="retro-muted-note">
              {topAlbum.distinctTracksHeard}/{topAlbum.totalAlbumTracks} faixas ouvidas ·{" "}
              {topAlbum.plays} reproduções
            </p>
          )}
          <div className="retro-compact-list">
            {payload.topAlbums.slice(1, 5).map((al, idx) => (
              <div
                key={`${al.rank}-${al.title}`}
                className="retro-compact-row"
                style={{ animationDelay: `${idx * 90}ms` }}
              >
                <span>#{al.rank}</span>
                <strong>{al.title}</strong>
                <small>{al.plays}x</small>
              </div>
            ))}
          </div>
        </div>
      );
    }

    // Mensal Slide 4: Ritmo & Menções Honrosas
    if (!isAnnual && slideIndex === 4) {
      const { peakPeriod, recordDay } = payload.rhythm;
      const nearMiss = payload.honorableMentions.nearMissTrack;
      const replay = payload.honorableMentions.infiniteReplay;
      return (
        <div className="retro-slide retro-slide-cards">
          <span className="retro-tag">RITMO & MENÇÕES HONROSAS</span>
          <div className="retro-highlight-card">
            <small>SEU HORÁRIO</small>
            <h3>
              Você viveu {peakPeriod.sharePercent}% das suas músicas {periodLabelPt(peakPeriod.period)}
            </h3>
          </div>
          {recordDay && (
            <div className="retro-highlight-card">
              <small>DIA RECORDE · {recordDay.date}</small>
              <h3>
                {recordDay.totalMinutes} min ({recordDay.totalPlays} plays)
              </h3>
            </div>
          )}
          {(replay || nearMiss) && (
            <div className="retro-highlight-card">
              <small>{replay ? "REPLAY INFINITO" : "NA TRAVE (#6)"}</small>
              <h3>{replay ? `${replay.title} — ${replay.playsInDay}x em 1 dia` : nearMiss?.name}</h3>
            </div>
          )}
        </div>
      );
    }

    // Anual Slide 4: Corrida de Artistas (Jan–Nov) + Top 5 Artistas
    if (isAnnual && slideIndex === 4) {
      const entries = payload.artistSprint.slice(0, 5);
      const maxCum = Math.max(
        1,
        ...entries.flatMap((e) => e.history.map((h) => h.cumulativeSeconds)),
      );
      return (
        <div className="retro-slide retro-slide-list">
          <span className="retro-tag">CORRIDA DE ARTISTAS (JAN–NOV)</span>
          <h3 className="retro-sprint-month">
            Mês {String(Math.min(11, sprintStep + 1)).padStart(2, "0")}
          </h3>
          <div className="retro-top-list">
            {entries.map((entry, idx) => {
              const point = entry.history[Math.min(sprintStep, Math.max(0, entry.history.length - 1))];
              const secs = point?.cumulativeSeconds || 0;
              const pct = Math.max(8, Math.round((secs / maxCum) * 100));
              return (
                <div key={entry.artistName} className="retro-sprint-row">
                  <div className="retro-row-head">
                    <strong>
                      #{idx + 1} {entry.artistName}
                    </strong>
                    <span>{Math.round(secs / 60)} min</span>
                  </div>
                  <div className="retro-bar-track">
                    <div className="retro-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    // Anual Slide 5: Era Musical & Horário de Pico
    if (isAnnual && slideIndex === 5) {
      return (
        <div className="retro-slide retro-slide-cards">
          <span className="retro-tag">ERA MUSICAL & HORÁRIO</span>
          {payload.listeningAge && (
            <div className="retro-highlight-card">
              <small>SUA ERA MUSICAL</small>
              <h2 className="retro-era-year">{payload.listeningAge.dominantDecadeLabel}</h2>
              <p>{payload.listeningAge.tagline}</p>
            </div>
          )}
          <div className="retro-highlight-card">
            <small>HORÁRIO DE PICO</small>
            <h3>
              {payload.rhythm.peakPeriod.sharePercent}% {periodLabelPt(payload.rhythm.peakPeriod.period)}
            </h3>
          </div>
        </div>
      );
    }

    // Anual Slide 6: Streak & Dia Recorde
    if (isAnnual && slideIndex === 6) {
      const rd = payload.rhythm.recordDay;
      return (
        <div className="retro-slide retro-slide-cards">
          <span className="retro-tag">CONSTÂNCIA & RECORDE</span>
          <div className="retro-highlight-card">
            <small>MAIOR SEQUÊNCIA</small>
            <h2 className="retro-era-year">{payload.rhythm.longestStreakDays} dias</h2>
            <p>seguidos ouvindo música</p>
          </div>
          {rd && (
            <div className="retro-highlight-card">
              <small>DIA RECORDE · {rd.date}</small>
              <h3>
                {rd.totalMinutes} min · {rd.totalPlays} reproduções
              </h3>
              {rd.signatureTrack && (
                <p>Faixa símbolo: {rd.signatureTrack.title}</p>
              )}
            </div>
          )}
        </div>
      );
    }

    // Anual Slide 7: Menções Honrosas
    if (isAnnual && slideIndex === 7) {
      const hm = payload.honorableMentions;
      return (
        <div className="retro-slide retro-slide-cards">
          <span className="retro-tag">MENÇÕES HONROSAS</span>
          {hm.nearMissTrack && (
            <div className="retro-highlight-card">
              <small>NA TRAVE (#6)</small>
              <h3>{hm.nearMissTrack.name}</h3>
              <p>{hm.nearMissTrack.plays} reproduções</p>
            </div>
          )}
          {hm.infiniteReplay && (
            <div className="retro-highlight-card">
              <small>REPLAY INFINITO</small>
              <h3>{hm.infiniteReplay.title}</h3>
              <p>
                {hm.infiniteReplay.playsInDay}x em {hm.infiniteReplay.date}
              </p>
            </div>
          )}
          {hm.noSkipTrack && (
            <div className="retro-highlight-card">
              <small>SEM PULAR</small>
              <h3>{hm.noSkipTrack.title}</h3>
              <p>
                {Math.round(hm.noSkipTrack.completionRate * 100)}% de conclusão em{" "}
                {hm.noSkipTrack.totalPlays} plays
              </p>
            </div>
          )}
        </div>
      );
    }

    // Anual Slide 8: Arquétipo Musical
    if (isAnnual && slideIndex === 8) {
      return (
        <div className="retro-slide retro-slide-intro">
          <span className="retro-tag">SEU ARQUÉTIPO MUSICAL</span>
          <h2 className="retro-archetype-title">{payload.archetype.title}</h2>
          <p className="retro-archetype-sub">{payload.archetype.subtitle}</p>
          <div className="retro-pill">
            <strong>{payload.archetype.highlightStat}</strong>
          </div>
        </div>
      );
    }

    // Slide Final (6º no Mensal / 10º no Anual): Card Resumo Final 9:16
    return (
      <div className="retro-slide retro-slide-final">
        <RetrospectiveSummaryCard payload={payload} />
        <div
          className="retro-final-actions"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="retro-btn-primary"
            onClick={handleDownloadPng}
            disabled={exportingPng}
          >
            <Ph.DownloadSimple size={18} weight="bold" />
            <span>{exportingPng ? "Gerando PNG..." : "Baixar imagem (PNG)"}</span>
          </button>
          {payload.topPlaylistTrackIds.length > 0 && (
            <button
              type="button"
              className="retro-btn-secondary"
              onClick={handleSavePlaylist}
              disabled={savingPlaylist || playlistSaved}
            >
              <Ph.Playlist size={18} weight="bold" />
              <span>
                {playlistSaved
                  ? "Playlist salva!"
                  : savingPlaylist
                    ? "Salvando..."
                    : isAnnual
                      ? "Salvar playlist do ano"
                      : "Salvar playlist"}
              </span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="retro-overlay" role="dialog" aria-modal="true">
      <audio ref={deckARef} preload="auto" style={{ display: "none" }} />
      <audio ref={deckBRef} preload="auto" style={{ display: "none" }} />

      <div
        className={`retro-stage ${isPaused ? "paused" : ""}`}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
      >
        <div className="retro-ambient-bg" />

        {/* Barras de progresso segmentadas */}
        <div
          className="retro-progress-bars"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
        >
          {Array.from({ length: totalSlides }).map((_, idx) => {
            const fill = idx < slideIndex ? 1 : idx === slideIndex ? progress : 0;
            return (
              <div key={idx} className="retro-progress-segment">
                <div
                  className="retro-progress-fill"
                  style={{ width: `${Math.min(100, Math.max(0, fill * 100))}%` }}
                />
              </div>
            );
          })}
        </div>

        {/* Controles no canto superior direito */}
        <div
          className="retro-top-controls"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
        >
          <span className="retro-period-chip">{payload.periodLabel}</span>
          <div className="retro-top-buttons">
            <button
              type="button"
              className="retro-icon-btn"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? "Ativar som" : "Silenciar"}
            >
              {isMuted ? (
                <Ph.SpeakerSlash size={20} weight="bold" />
              ) : (
                <Ph.SpeakerHigh size={20} weight="bold" />
              )}
            </button>
            <button
              type="button"
              className="retro-icon-btn"
              onClick={onClose}
              aria-label="Fechar retrospectiva"
            >
              <Ph.X size={20} weight="bold" />
            </button>
          </div>
        </div>

        {renderSlideContent()}
      </div>
    </div>
  );
}
