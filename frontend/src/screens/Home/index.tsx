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
import { HorizontalCarousel } from "../../components/HorizontalCarousel";
import { ActionButton, Section, StateView } from "../../components/ui";
import { RetrospectiveBanner } from "../../components/Retrospective/RetrospectiveBanner";
import {
  RetrospectiveStories,
  warmUpRetroIntro,
} from "../../components/Retrospective/RetrospectiveStories";
import { ProfileContext } from "../../context/ProfileContext";
import { patchQueryData } from "../../data/queryCache";
import { useCachedQuery } from "../../hooks/useCachedQuery";
import { DEBUG_BANNER_STORAGE_KEY } from "../Retrospectives";
import "./styles.css";

export type Artist = {
  id: string;
  name: string;
  coverPath: string;
  createdAt: string;
  isFollowed?: boolean;
  followedAt?: number | null;
  externalId?: string | null;
  isLocal?: boolean;
  nextCursor?: string | null;
  hasMore?: boolean;
};

export type Album = {
  id: string;
  title: string;
  folderPath: string;
  coverPath: string;
  year: number;
  createdAt: string;
  artist: Artist;
  isSaved?: boolean;
  savedAt?: number | null;
  externalId?: string | null;
  localAlbumId?: string | null;
  albumType?: "album" | "ep" | "single";
  availability?: "full" | "partial" | "remote";
  downloadStatus?: "downloaded" | "downloading" | "queued";
  missingTracksCount?: number;
  releaseDate?: string | null;
  totalTracks?: number;
  downloadedTracks?: number;
  discCount?: number;
};

type HomeQueryData = {
  recentlyPlayed: HomeActivityItem[];
  frequentlyPlayed: HomeActivityItem[];
  discover: HomeDiscoverData;
  releases: ReleaseItem[];
  discoverWeekly: WeeklyDiscovery | null;
  retroHighlight: RetrospectiveHighlight | null;
  isDebugHighlight: boolean;
};

export function Home() {
  const navigate = useNavigate();
  const { activeProfile } = useContext(ProfileContext);

  const [retroPayload, setRetroPayload] = useState<RetrospectivePayload | null>(null);
  const prefetchedRetroRef = useRef<RetrospectivePayload | null>(null);

  const queryKey = `home:${activeProfile?.id ?? "anon"}`;
  const { data: homeData } = useCachedQuery<HomeQueryData>({
    key: queryKey,
    domains: [
      "home",
      "releases",
      "discover_weekly",
      "retrospectives",
      "playlists",
      "library",
    ],
    staleTimeMs: 45_000,
    enabled: Boolean(activeProfile),
    fetcher: async () => {
      const [recent, frequent, disc, retro, rels, weeklyRes] = await Promise.all([
        getRecentlyPlayed().catch(() => []),
        getFrequentlyPlayed().catch(() => []),
        getHomeDiscover().catch(() => ({
          recentAlbums: [],
          artists: [],
          sharedPlaylists: [],
        })),
        getAvailableRetrospectives().catch(() => ({
          available: [],
          highlight: null,
        })),
        getHomeReleases().catch(() => []),
        getDiscoverWeekly().catch(() => ({ discovery: null, tracks: [] })),
      ]);

      const dw = weeklyRes.discovery;
      const discoverWeekly =
        dw && (dw.readyCount > 0 || dw.status === "generating") ? dw : null;

      let retroHighlight: RetrospectiveHighlight | null = null;
      let isDebugHighlight = false;
      if (retro.highlight) {
        retroHighlight = retro.highlight;
      } else if (import.meta.env.DEV) {
        const sim = localStorage.getItem(DEBUG_BANNER_STORAGE_KEY);
        if (sim === "monthly" || sim === "annual") {
          retroHighlight = {
            periodType: sim,
            periodKey: "debug",
            periodLabel: sim === "annual" ? "2026" : "Novembro",
            reason: "unseen",
          };
          isDebugHighlight = true;
        }
      }

      return {
        recentlyPlayed: recent,
        frequentlyPlayed: frequent,
        discover: disc,
        releases: rels,
        discoverWeekly,
        retroHighlight,
        isDebugHighlight,
      };
    },
  });

  const recentlyPlayed = homeData?.recentlyPlayed ?? [];
  const frequentlyPlayed = homeData?.frequentlyPlayed ?? [];
  const discover = homeData?.discover ?? {
    recentAlbums: [],
    artists: [],
    sharedPlaylists: [],
  };
  const releases = homeData?.releases ?? [];
  const discoverWeekly = homeData?.discoverWeekly ?? null;
  const retroHighlight = homeData?.retroHighlight ?? null;
  const isDebugHighlight = homeData?.isDebugHighlight ?? false;
  const loaded = homeData !== undefined;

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
    patchQueryData<HomeQueryData>(queryKey, (prev) => ({
      ...prev,
      releases: [],
    }));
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
                <Ph.Broadcast size={22} weight="bold" style={{ color: "var(--icon-active)" }} />
              </div>
            )}
            <span className="discover-weekly-home-badge" aria-hidden="true">
              <Ph.Broadcast size={12} weight="bold" style={{ color: "var(--icon-active)" }} />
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
            style={{ color: "var(--icon-default)" }}
            className="discover-weekly-home-caret"
          />
        </div>
      )}

      {releases.length > 0 && (
        <Section>
          <Section.Header>
            <Section.Title>Lançamentos</Section.Title>
            <Section.Action>
              <ActionButton variant="ghost" onClick={handleMarkAllReleasesSeen}>
                Marcar tudo como visto
              </ActionButton>
            </Section.Action>
          </Section.Header>
          <Section.Content>
            <HorizontalCarousel>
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
            </HorizontalCarousel>
          </Section.Content>
        </Section>
      )}

      {recentlyPlayed.length > 0 && (
        <Section>
          <Section.Header>
            <Section.Title>Reproduzidos recentemente</Section.Title>
          </Section.Header>
          <Section.Content>
            <HorizontalCarousel>{recentlyPlayed.map(renderItem)}</HorizontalCarousel>
          </Section.Content>
        </Section>
      )}

      {frequentlyPlayed.length > 0 && (
        <Section>
          <Section.Header>
            <Section.Title>Reproduzidos com frequência</Section.Title>
          </Section.Header>
          <Section.Content>
            <HorizontalCarousel>
              {frequentlyPlayed.map(renderItem)}
            </HorizontalCarousel>
          </Section.Content>
        </Section>
      )}

      {!hasHistory && (
        <>
          {discover.recentAlbums.length > 0 && (
            <Section>
              <Section.Header>
                <Section.Title>Adicionados recentemente</Section.Title>
              </Section.Header>
              <Section.Content>
                <HorizontalCarousel>
                  {discover.recentAlbums.map(renderItem)}
                </HorizontalCarousel>
              </Section.Content>
            </Section>
          )}
          {discover.artists.length > 0 && (
            <Section>
              <Section.Header>
                <Section.Title>Artistas</Section.Title>
              </Section.Header>
              <Section.Content>
                <HorizontalCarousel>
                  {discover.artists.map(renderItem)}
                </HorizontalCarousel>
              </Section.Content>
            </Section>
          )}
          {discover.sharedPlaylists.length > 0 && (
            <Section>
              <Section.Header>
                <Section.Title>Playlists compartilhadas</Section.Title>
              </Section.Header>
              <Section.Content>
                <HorizontalCarousel>
                  {discover.sharedPlaylists.map(renderItem)}
                </HorizontalCarousel>
              </Section.Content>
            </Section>
          )}
          {loaded && !hasDiscover && (
            <StateView
              variant="empty"
              title="Sua biblioteca ainda está vazia"
              description="Use a busca para começar."
            />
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
