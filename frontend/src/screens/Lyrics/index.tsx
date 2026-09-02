import { useContext, useEffect, useMemo, useRef, useState } from "react";
import "./styles.css";
import { PlaylistContext } from "../../context/PlaylistContext";
import { fetchTrackLyrics, getTrack } from "../../api/client";

interface ParsedLyric {
  time: number;
  text: string;
}

function parseLyrics(lyrics: string): ParsedLyric[] {
  const regex = /\[(\d{2}):(\d{2})\.(\d{2,3})\](.*)/g;
  const parsed: ParsedLyric[] = [];
  let match;

  while ((match = regex.exec(lyrics)) !== null) {
    const minutes = parseInt(match[1], 10);
    const seconds = parseInt(match[2], 10);
    const milliseconds = parseInt(match[3].padEnd(3, "0"), 10);
    const time = minutes * 60 + seconds + milliseconds / 1000;
    const text = match[4].trim();

    parsed.push({ time, text });
  }

  return parsed;
}

export function Lyrics() {
  const { playing, currentTime, updateTrackLyrics } =
    useContext(PlaylistContext);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const lyrics = playing?.lyrics || null;

  const parsedLyrics = useMemo(() => {
    if (!lyrics) return [];
    return parseLyrics(lyrics);
  }, [lyrics]);

  const activeIndex = useMemo(() => {
    if (parsedLyrics.length === 0) return -1;

    for (let i = parsedLyrics.length - 1; i >= 0; i--) {
      if (currentTime >= parsedLyrics[i].time) {
        return i;
      }
    }
    return -1;
  }, [currentTime, parsedLyrics]);

  useEffect(() => {
    if (activeRef.current && containerRef.current) {
      activeRef.current.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [activeIndex]);

  const fetchLyrics = async () => {
    if (!playing?.id) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetchTrackLyrics(playing.id);
      updateTrackLyrics(playing.id, r.lyrics);
    } catch (e: any) {
      setErr(e?.response?.data?.error || e?.message || "Letra não encontrada");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!playing || playing.lyrics) return;
    let cancelled = false;
    getTrack(playing.id)
      .then((t) => {
        if (!cancelled && t.lyrics) updateTrackLyrics(playing.id, t.lyrics);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [playing?.id]);

  if (!playing) {
    return (
      <div className="lyrics-container">
        <p className="lyrics-empty">Nenhuma música tocando</p>
      </div>
    );
  }

  if (!lyrics) {
    return (
      <div className="lyrics-container">
        <p className="lyrics-empty">Esta música não possui letra</p>
        <button className="lyrics-fetch" onClick={fetchLyrics} disabled={busy}>
          {busy ? "Buscando..." : "Buscar letra"}
        </button>
        {err && <p className="lyrics-empty">{err}</p>}
      </div>
    );
  }

  const showPlain = parsedLyrics.length === 0;

  return (
    <div className="lyrics-container" ref={containerRef}>
      <div className="lyrics-content">
        {showPlain
          ? lyrics.split("\n").map((line, i) => (
              <div key={i} className="lyric-line">
                {line}
              </div>
            ))
          : parsedLyrics.map((line, index) => (
              <div
                key={index}
                ref={index === activeIndex ? activeRef : null}
                className={`lyric-line ${index === activeIndex ? "active" : ""} ${
                  index < activeIndex ? "passed" : ""
                }`}
              >
                {line.text}
              </div>
            ))}
      </div>
    </div>
  );
}
