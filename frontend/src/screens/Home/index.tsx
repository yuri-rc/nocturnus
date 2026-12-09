import { useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as Ph from "phosphor-react";
import {
  getRecentlyPlayed,
  getFrequentlyPlayed,
  getHomeDiscover,
  getAvailableRetrospectives,
  getHomeReleases,
  getDiscoverWeekly,
  markAllReleasesSeen,
  getRetrospective,
  getDebugMockRetrospective,
  markRetrospectiveSeen,
  HomeActivityItem,
  HomeDiscoverData,
  ReleaseItem,
  RetrospectiveHighlight,
  RetrospectivePayload,
  WeeklyDiscovery,
} from "../../api/client";
import { Card } from "../../components/Card";
import { RetrospectiveBanner } from "../../components/Retrospective/RetrospectiveBanner";
import {
  RetrospectiveStories,
  warmUpRetroIntro,
} from "../../components/Retrospective/RetrospectiveStories";
import { ProfileContext } from "../../context/ProfileContext";
import { DEBUG_BANNER_STORAGE_KEY } from "../Retrospectives";
import "./styles.css";

export type Artist = {
  id: string;
  name: string;
  coverPath: string;
  createdAt: string;
};

export type Album = {
  id: string;
  title: string;
  folderPath: string;
  coverPath: string;
  year: number;
  createdAt: string;
  artist: Artist;
};

export function Home() {
  const navigate = useNavigate();
  const { activeProfile, profileVersion } = useContext(ProfileContext);

  const [recentlyPlayed, setRecentlyPlayed] = useState<HomeActivityItem[]>([]);
  const [frequentlyPlayed, setFrequentlyPlayed] = useState<HomeActivityItem[]>(
    [],
  );
  const [discover, setDiscover] = useState<HomeDiscoverData>({
    recentAlbums: [],
    artists: [],
    sharedPlaylists: [],
  });
  const [releases, setReleases] = useState<ReleaseItem[]>([]);
  const [discoverWeekly, setDiscoverWeekly] = useState<WeeklyDiscovery | null>(
    null,
  );
  const [loaded, setLoaded] = useState(false);
  const [retroHighlight, setRetroHighlight] = useState<RetrospectiveHighlight | null>(null);
  const [retroPayload, setRetroPayload] = useState<RetrospectivePayload | null>(null);
  const [isDebugHighlight, setIsDebugHighlight] = useState(false);
  const prefetchedRetroRef = useRef<RetrospectivePayload | null>(null);

  useEffect(() => {
    if (!activeProfile) return;
    let active = true;
    Promise.all([
      getRecentlyPlayed().catch(() => []),
      getFrequentlyPlayed().catch(() => []),
      getHomeDiscover().catch(() => ({
        recentAlbums: [],
        artists: [],
        sharedPlaylists: [],
      })),
      getAvailableRetrospectives().catch(() => ({ available: [], highlight: null })),
      getHomeReleases().catch(() => []),
      getDiscoverWeekly().catch(() => ({ discovery: null, tracks: [] })),
    ]).then(([recent, frequent, disc, retro, rels, weeklyRes]) => {
      if (!active) return;
      setRecentlyPlayed(recent);
      setFrequentlyPlayed(frequent);
      setDiscover(disc);
      setReleases(rels);
      const dw = weeklyRes.discovery;
      setDiscoverWeekly(
        dw && (dw.readyCount > 0 || dw.status === "generating") ? dw : null,
      );

      if (retro.highlight) {
        setRetroHighlight(retro.highlight);
        setIsDebugHighlight(false);
      } else if (import.meta.env.DEV) {
        const sim = localStorage.getItem(DEBUG_BANNER_STORAGE_KEY);
        if (sim === "monthly" || sim === "annual") {
          setRetroHighlight({
            periodType: sim,
            periodKey: "debug",
            periodLabel: sim === "annual" ? "2026" : "Novembro",
            reason: "unseen",
          });
          setIsDebugHighlight(true);
        } else {
          setRetroHighlight(null);
        }
      } else {
        setRetroHighlight(null);
      }

      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [activeProfile?.id, profileVersion]);

  // Prefetch silencioso + Pre-warm da 1ª música da Retrospectiva na Home
  useEffect(() => {
    if (!retroHighlight) {
      prefetchedRetroRef.current = null;
      return;
    }
    let active = true;
    const load = isDebugHighlight
      ? getDebugMockRetrospective(retroHighlight.periodType)
      : getRetrospective(retroHighlight.periodType, retroHighlight.periodKey).then((r) => r.payload);

    load
      .then((pl) => {
        if (!active || !pl) return;
        prefetchedRetroRef.current = pl;
        const firstKey = pl.periodType === "annual" ? "A-01" : "M-01";
        const intro = pl.soundtrack?.chapters?.[firstKey] ?? pl.soundtrack?.intro ?? pl.soundtrack?.topTrack ?? null;
        warmUpRetroIntro(intro);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [retroHighlight, isDebugHighlight]);

  const handleOpenRetrospective = async () => {
    if (!retroHighlight) return;
    try {
      if (prefetchedRetroRef.current) {
        setRetroPayload(prefetchedRetroRef.current);
        if (!isDebugHighlight) {
          markRetrospectiveSeen(retroHighlight.periodType, retroHighlight.periodKey).catch(() => {});
        }
        return;
      }
      if (isDebugHighlight) {
        const mock = await getDebugMockRetrospective(retroHighlight.periodType);
        setRetroPayload(mock);
      } else {
        const { payload } = await getRetrospective(
          retroHighlight.periodType,
          retroHighlight.periodKey,
        );
        setRetroPayload(payload);
        markRetrospectiveSeen(
          retroHighlight.periodType,
          retroHighlight.periodKey,
        ).catch(() => {});
      }
    } catch {
      // ignore
    }
  };

  const handleItemClick = (item: HomeActivityItem) => {
    if (item.type === "album") {
      navigate(`/albums/${item.id}`);
    } else if (item.type === "playlist") {
      navigate(`/playlists/${item.id}`);
    } else if (item.type === "artist") {
      navigate(`/artists/${item.id}`);
    }
  };

  const renderItem = (item: HomeActivityItem) => {
    const isArtist = item.type === "artist";

    return (
      <Card
        key={`${item.type}-${item.id}`}
        onClick={() => handleItemClick(item)}
        ariaLabel={item.title}
      >
        <Card.Cover
          shape={isArtist ? "circle" : "square"}
          src={item.coverPath}
          covers={item.covers}
          alt={item.title}
        />
        <Card.Content align={isArtist ? "center" : "left"}>
          <Card.Title>{item.title}</Card.Title>
          {item.subtitle && !isArtist && (
            <Card.Subtitle>{item.subtitle}</Card.Subtitle>
          )}
        </Card.Content>
      </Card>
    );
  };

  const handleMarkAllReleasesSeen = async () => {
    setReleases([]);
    try {
      await markAllReleasesSeen();
    } catch {
      // ignore
    }
  };

  const formatReleaseSubtitle = (rel: ReleaseItem) => {
    const typeLabel =
      rel.releaseType === "ep"
        ? "EP"
        : rel.releaseType === "single"
          ? "Single"
          : "Álbum";
    return `${rel.artistName} • ${typeLabel}`;
  };

  const hasHistory = recentlyPlayed.length > 0 || frequentlyPlayed.length > 0;
  const hasDiscover =
    discover.recentAlbums.length > 0 ||
    discover.artists.length > 0 ||
    discover.sharedPlaylists.length > 0;

  return (
    <section className="home">
      {retroHighlight && (
        <RetrospectiveBanner
          highlight={retroHighlight}
          onOpen={handleOpenRetrospective}
        />
      )}

      {discoverWeekly && (
        <div
          className="discover-weekly-home-card"
          role="button"
          tabIndex={0}
          onClick={() => navigate("/discover-weekly")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              navigate("/discover-weekly");
            }
          }}
        >
          <div className="discover-weekly-home-thumb-wrap">
            {discoverWeekly.covers.length >= 4 ? (
              <div className="discover-weekly-home-mosaic">
                {discoverWeekly.covers.slice(0, 4).map((src, i) => (
                  <img key={`${src}-${i}`} src={src} alt="" />
                ))}
              </div>
            ) : discoverWeekly.covers[0] ? (
              <img
                className="discover-weekly-home-cover"
                src={discoverWeekly.covers[0]}
                alt="Descobertas da Semana"
              />
            ) : (
              <div className="discover-weekly-home-fallback">
                <Ph.Broadcast size={22} weight="bold" color="#fd59ca" />
              </div>
            )}
            <span className="discover-weekly-home-badge" aria-hidden="true">
              <Ph.Broadcast size={12} weight="bold" color="#fd59ca" />
            </span>
          </div>

          <div className="discover-weekly-home-texts">
            <span className="discover-weekly-home-label">TODA SEGUNDA</span>
            <p className="discover-weekly-home-title">Descobertas da Semana</p>
            <p className="discover-weekly-home-subtitle">
              {discoverWeekly.status === "generating"
                ? `Preparando novidades • ${discoverWeekly.readyCount}/${discoverWeekly.targetCount} prontas`
                : "Sua seleção semanal • Atualizada segunda"}
            </p>
          </div>

          <Ph.CaretRight
            size={18}
            weight="bold"
            color="#888888"
            className="discover-weekly-home-caret"
          />
        </div>
      )}

      {releases.length > 0 && (
        <>
          <div className="home-section-header">
            <h1>Lançamentos</h1>
            <button
              type="button"
              className="home-section-action"
              onClick={handleMarkAllReleasesSeen}
            >
              Marcar tudo como visto
            </button>
          </div>
          <div className="content-items">
            {releases.map((rel) => (
              <div key={rel.id} className="release-card-wrapper">
                <Card
                  onClick={() => navigate(`/releases/${rel.id}`)}
                  ariaLabel={rel.title}
                >
                  <Card.Cover
                    shape="square"
                    src={rel.coverUrl}
                    alt={rel.title}
                  />
                  <Card.Content align="left">
                    <Card.Title>{rel.title}</Card.Title>
                    <Card.Subtitle>{formatReleaseSubtitle(rel)}</Card.Subtitle>
                  </Card.Content>
                </Card>
                <span className="release-card-badge">NOVO</span>
              </div>
            ))}
          </div>
        </>
      )}

      {recentlyPlayed.length > 0 && (
        <>
          <h1>Reproduzidos recentemente</h1>
          <div className="content-items">{recentlyPlayed.map(renderItem)}</div>
        </>
      )}

      {frequentlyPlayed.length > 0 && (
        <>
          <h1>Reproduzidos com frequência</h1>
          <div className="content-items">
            {frequentlyPlayed.map(renderItem)}
          </div>
        </>
      )}

      {!hasHistory && (
        <>
          {discover.recentAlbums.length > 0 && (
            <>
              <h1>Adicionados recentemente</h1>
              <div className="content-items">
                {discover.recentAlbums.map(renderItem)}
              </div>
            </>
          )}
          {discover.artists.length > 0 && (
            <>
              <h1>Artistas</h1>
              <div className="content-items">
                {discover.artists.map(renderItem)}
              </div>
            </>
          )}
          {discover.sharedPlaylists.length > 0 && (
            <>
              <h1>Playlists compartilhadas</h1>
              <div className="content-items">
                {discover.sharedPlaylists.map(renderItem)}
              </div>
            </>
          )}
          {loaded && !hasDiscover && (
            <div style={{ color: "#888888", paddingTop: 24 }}>
              <p>Sua biblioteca ainda está vazia. Use a busca para começar.</p>
            </div>
          )}
        </>
      )}

      {retroPayload && (
        <RetrospectiveStories
          payload={retroPayload}
          onClose={() => setRetroPayload(null)}
        />
      )}
    </section>
  );
}
