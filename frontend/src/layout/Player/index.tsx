import { useContext, useEffect, useMemo, useRef, useState } from "react";
import "./styles.css";
import * as Ph from "phosphor-react";
import { PlaylistContext } from "../../context/PlaylistContext";
import { useWs } from "../../context/WsContext";
import { useNavigate, useLocation } from "react-router-dom";
import { streamUrl, syncPlaybackQueue } from "../../api/client";
import { ProgressBar } from "../../components/ProgressBar";
import { VolumeControl } from "./VolumeControl";

export function Player() {
  const navigate = useNavigate();
  const location = useLocation();
  const isLyrics = location.pathname === "/lyrics";
  const audioRef = useRef<HTMLAudioElement>(null);

  const {
    playing,
    playlist,
    setPlaying,
    currentTime,
    setCurrentTime,
    queueOpen,
    setQueueOpen,
  } = useContext(PlaylistContext);

  const {
    sessionId,
    role,
    remoteState,
    deviceModalOpen,
    setDeviceModalOpen,
    sendCommand,
    sendStateUpdate,
  } = useWs();

  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState<number>(() => {
    const v = localStorage.getItem("volume");
    return v != null && !isNaN(parseFloat(v)) ? parseFloat(v) : 1;
  });
  const [muted, setMuted] = useState<boolean>(
    () => localStorage.getItem("muted") === "1",
  );

  const isController = sessionId !== null && role === "controller";

  const canSkip = playlist.length > 1;
  const currentIndex = playlist.findIndex((t) => t.id === playing?.id);

  function playNext() {
    if (isController) {
      sendCommand("NEXT");
    } else {
      if (!playing || !canSkip) return;
      const next = playlist[currentIndex + 1];
      if (next) setPlaying(next);
    }
  }

  function playPrevious() {
    if (isController) {
      sendCommand("PREV");
    } else {
      if (!playing || !canSkip) return;
      const prev = playlist[currentIndex - 1];
      if (prev) setPlaying(prev);
    }
  }

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  const handleSeekTime = (newTime: number) => {
    if (isController) {
      sendCommand("SEEK", { currentTime: newTime });
    } else {
      setCurrentTime(newTime);
      if (audioRef.current) {
        audioRef.current.currentTime = newTime;
      }
    }
  };

  const togglePlay = () => {
    if (isController) {
      if (effectiveIsPlaying) {
        sendCommand("PAUSE");
      } else {
        sendCommand("PLAY", {
          trackId: remoteState?.currentTrack?.trackId || playing?.id,
          currentTime: effectiveCurrentTime,
        });
      }
    } else {
      if (isPlaying) {
        audioRef.current?.pause();
      } else {
        audioRef.current?.play();
      }
    }
  };

  const toggleMute = () => setMuted((m) => !m);

  const handleVolume = (v: number) => {
    setVolume(v);
    setMuted(v === 0);
  };

  useEffect(() => {
    if (isController && audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute("src");
      audioRef.current.load();
    }
  }, [isController]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
      audioRef.current.muted = muted;
    }
    localStorage.setItem("volume", String(volume));
    localStorage.setItem("muted", muted ? "1" : "0");
  }, [volume, muted]);

  const canNext = useMemo(
    () => currentIndex >= 0 && currentIndex < playlist.length - 1,
    [currentIndex, playlist.length],
  );
  const canPrev = useMemo(
    () => currentIndex > 0 && playlist.length > 0,
    [currentIndex, playlist.length],
  );

  useEffect(() => {
    if (isController || !audioRef.current || !playing) return;
    const url = streamUrl(playing.id);
    audioRef.current.src = url;
    audioRef.current.load();
    audioRef.current.play().catch(() => {});

    setCurrentTime(0);
    audioRef.current.addEventListener("loadedmetadata", () => {
      setDuration(audioRef.current?.duration || 0);
    });
  }, [playing?.id, isController]);

  useEffect(() => {
    if (playlist.length > 0 && currentIndex >= 0) {
      syncPlaybackQueue(
        currentIndex,
        playlist.map((t) => ({ trackId: t.id })),
      );
    }
  }, [playlist, currentIndex]);

  useEffect(() => {
    if (sessionId && role === "player" && playing && isPlaying) {
      sendStateUpdate({
        currentTrack: {
          trackId: playing.id,
          title: playing.title,
          artist: playing.artist?.name || "",
          album: playing.album?.title || "",
          coverUrl: playing.coverPath,
          duration: duration || 0,
        },
        currentTime: Math.floor(currentTime),
        isPlaying: true,
        queue: playlist.map((t) => t.id),
      });
    }
  }, [currentTime, isPlaying, playing?.id, sessionId, role]);

  useEffect(() => {
    let interval: NodeJS.Timeout;

    if (!isController && isPlaying && audioRef.current) {
      interval = setInterval(() => {
        setCurrentTime((prev) => prev + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isPlaying, duration, isController]);

  const displayTrack =
    isController && remoteState?.currentTrack
      ? {
          title: remoteState.currentTrack.title,
          artistName: remoteState.currentTrack.artist,
          coverPath: remoteState.currentTrack.coverUrl || "",
        }
      : playing
        ? {
            title: playing.title,
            artistName: playing.artist?.name?.replace(/\//g, ", ") || "",
            coverPath: playing.coverPath || "",
          }
        : null;

  const effectiveIsPlaying = isController
    ? (remoteState?.isPlaying ?? false)
    : isPlaying;

  const effectiveCurrentTime = isController
    ? (remoteState?.currentTime ?? 0)
    : currentTime;

  const effectiveDuration =
    isController && remoteState?.currentTrack?.duration
      ? remoteState.currentTrack.duration
      : duration;

  return (
    <footer className="main-footer">
      <audio
        ref={audioRef}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={playNext}
      />
      <section style={{ flex: 1, overflow: "hidden" }}>
        {!!displayTrack && (
          <>
            {displayTrack.coverPath ? (
              <img src={displayTrack.coverPath} alt="" />
            ) : (
              <div className="cover-placeholder" />
            )}
            <div>
              <h2>{displayTrack.title}</h2>
              <p>{displayTrack.artistName}</p>
            </div>
          </>
        )}
      </section>
      <section className="player-control">
        <div>
          <Ph.Shuffle size={32} weight="bold" />
          <div>
            <button onClick={playPrevious} disabled={!canPrev && !isController}>
              <Ph.SkipBack size={32} weight="fill" />
            </button>
            <button
              className="play-button-container"
              onClick={togglePlay}
              disabled={!displayTrack}
            >
              {effectiveIsPlaying && <Ph.Pause size={32} weight="fill" />}
              {!effectiveIsPlaying && !!displayTrack && (
                <Ph.Play size={32} weight="fill" />
              )}
              {!effectiveIsPlaying && !displayTrack && (
                <Ph.Square size={32} weight="fill" />
              )}
            </button>
            <button onClick={playNext} disabled={!canNext && !isController}>
              <Ph.SkipForward size={32} weight="fill" />
            </button>
          </div>
          <Ph.Repeat size={32} weight="bold" />
        </div>
        <div className="slider-container">
          <p>{formatTime(effectiveCurrentTime)}</p>
          <ProgressBar
            value={effectiveCurrentTime}
            max={effectiveDuration || 100}
            onChange={handleSeekTime}
            ariaLabel="Progresso da música"
          />
          <p>{formatTime(effectiveDuration)}</p>
        </div>
      </section>
      <section style={{ flex: 1, justifyContent: "flex-end" }}>
        <button className="player-action" aria-label="Favoritar">
          <Ph.Heart size={24} weight="bold" />
        </button>
        <button
          className={`lyrics-button${isLyrics ? " active" : ""}`}
          aria-pressed={isLyrics}
          onClick={() => (isLyrics ? navigate(-1) : navigate("/lyrics"))}
        >
          <Ph.MicrophoneStage size={24} weight="bold" />
        </button>
        <button
          className={`queue-button${queueOpen ? " active" : ""}`}
          aria-pressed={queueOpen}
          aria-label="Fila"
          onClick={() => setQueueOpen(!queueOpen)}
        >
          <Ph.Queue size={24} weight="bold" />
        </button>
        <button
          className={`player-action${sessionId ? " active-session" : ""}`}
          aria-label="Dispositivos"
          title={
            sessionId
              ? `Conectado à sessão (${role === "player" ? "🔊 Player" : "🔇 Controller"})`
              : "Conectar a um dispositivo"
          }
          onClick={() => setDeviceModalOpen(!deviceModalOpen)}
        >
          <Ph.Monitor size={24} weight={sessionId ? "fill" : "bold"} />
        </button>
        <VolumeControl
          volume={volume}
          muted={muted}
          onToggleMute={toggleMute}
          onVolumeChange={handleVolume}
        />
      </section>
    </footer>
  );
}
