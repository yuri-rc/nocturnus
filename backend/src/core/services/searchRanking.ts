import {
  clamp01,
  computeCandidateFinalScore,
  computeNoisePenalty,
  computeSectionOrder,
  filterBottomNoise,
  type ScoredCandidate,
  type SearchSectionKey,
} from "./searchNoiseAndOrder.js";
import {
  scoreCombinedMatch,
  scoreIndirectMatch,
  scoreSearchMatch,
  scoreTitleMatch,
} from "./searchTextScoring.js";

export * from "./searchTextScoring.js";
export * from "./searchNoiseAndOrder.js";

export interface SearchRankableArtist {
  name?: string | null;
  popularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  is_followed?: boolean;
  isFollowed?: boolean;
}

export interface SearchRankableAlbum {
  title?: string | null;
  artist?: string | null;
  artist_name?: string | null;
  popularity?: number;
  artistPopularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  is_saved?: boolean;
  isSaved?: boolean;
}

export interface SearchRankableTrack {
  title?: string | null;
  artist?: string | null;
  artist_name?: string | null;
  album?: string | null;
  album_title?: string | null;
  popularity?: number;
  artistPopularity?: number;
  isTopHit?: boolean;
  providerRank?: number;
  play_count?: number;
}

function sortCandidates<T>(candidates: Array<ScoredCandidate<T>>): void {
  candidates.sort(
    (a, b) =>
      b.finalScore - a.finalScore ||
      b.effectivePop - a.effectivePop ||
      a.idx - b.idx,
  );
}

export function rankSearchGroup<
  TArtist extends SearchRankableArtist,
  TAlbum extends SearchRankableAlbum,
  TTrack extends SearchRankableTrack,
>(
  query: string,
  group: {
    artists: TArtist[];
    albums: TAlbum[];
    tracks: TTrack[];
  },
): {
  artists: TArtist[];
  albums: TAlbum[];
  tracks: TTrack[];
  sectionOrder: SearchSectionKey[];
} {
  const scoredArtists: Array<ScoredCandidate<TArtist>> = group.artists.map(
    (a, idx) => {
      const textScore = scoreSearchMatch(query, a.name);
      const effectivePop = clamp01(a.popularity);
      const isTopHit = Boolean(a.isTopHit);
      const finalScore = computeCandidateFinalScore({
        textScore,
        effectivePop,
        isTopHit,
        isExactArtistIndirect: false,
        providerRank: a.providerRank,
        localAffinityBoost: a.is_followed || a.isFollowed ? 6 : 0,
        noisePenalty: computeNoisePenalty(query, a.name, undefined),
      });
      return {
        item: a,
        idx,
        textScore,
        effectivePop,
        finalScore,
        isTopHit,
        providerRank: a.providerRank,
      };
    },
  );
  sortCandidates(scoredArtists);
  const filteredArtists = filterBottomNoise(scoredArtists);

  const scoredAlbums: Array<ScoredCandidate<TAlbum>> = group.albums.map(
    (al, idx) => {
      const artistName = al.artist_name || al.artist;
      const textScore = Math.max(
        scoreTitleMatch(query, al.title),
        scoreCombinedMatch(query, artistName, al.title),
        scoreIndirectMatch(query, artistName),
      );
      const hasAlbumPop = typeof al.popularity === "number";
      const hasArtistPop = typeof al.artistPopularity === "number";
      const effectivePop =
        hasAlbumPop && hasArtistPop
          ? 0.7 * clamp01(al.popularity) + 0.3 * clamp01(al.artistPopularity)
          : hasAlbumPop
            ? clamp01(al.popularity)
            : hasArtistPop
              ? clamp01(al.artistPopularity) * 0.75
              : 0;
      const isTopHit = Boolean(al.isTopHit);
      const finalScore = computeCandidateFinalScore({
        textScore,
        effectivePop,
        isTopHit,
        isExactArtistIndirect: scoreSearchMatch(query, artistName) >= 80,
        providerRank: al.providerRank,
        localAffinityBoost: al.is_saved || al.isSaved ? 6 : 0,
        noisePenalty: computeNoisePenalty(query, al.title, artistName),
      });
      return {
        item: al,
        idx,
        textScore,
        effectivePop,
        finalScore,
        isTopHit,
        providerRank: al.providerRank,
      };
    },
  );
  sortCandidates(scoredAlbums);
  const filteredAlbums = filterBottomNoise(scoredAlbums);

  const scoredTracks: Array<ScoredCandidate<TTrack>> = group.tracks.map(
    (t, idx) => {
      const artistName = t.artist_name || t.artist;
      const albumTitle = t.album_title || t.album;
      const textScore = Math.max(
        scoreTitleMatch(query, t.title),
        scoreCombinedMatch(query, artistName, t.title),
        scoreCombinedMatch(query, albumTitle, t.title),
        scoreIndirectMatch(query, artistName, albumTitle),
      );
      const hasTrackPop = typeof t.popularity === "number";
      const hasArtistPop = typeof t.artistPopularity === "number";
      const effectivePop =
        hasTrackPop && hasArtistPop
          ? 0.8 * clamp01(t.popularity) + 0.2 * clamp01(t.artistPopularity)
          : hasTrackPop
            ? clamp01(t.popularity)
            : hasArtistPop
              ? clamp01(t.artistPopularity) * 0.7
              : 0;
      const playCount = Number(t.play_count) || 0;
      const isTopHit = Boolean(t.isTopHit);
      const finalScore = computeCandidateFinalScore({
        textScore,
        effectivePop,
        isTopHit,
        isExactArtistIndirect: scoreSearchMatch(query, artistName) >= 80,
        providerRank: t.providerRank,
        localAffinityBoost:
          playCount > 0 ? Math.min(8, Math.log10(playCount + 1) * 4) : 0,
        noisePenalty: computeNoisePenalty(query, t.title, artistName),
      });
      return {
        item: t,
        idx,
        textScore,
        effectivePop,
        finalScore,
        isTopHit,
        providerRank: t.providerRank,
      };
    },
  );
  sortCandidates(scoredTracks);
  const filteredTracks = filterBottomNoise(scoredTracks);

  const sectionOrder = computeSectionOrder({
    artists: filteredArtists.length > 0 ? filteredArtists[0].finalScore : 0,
    albums: filteredAlbums.length > 0 ? filteredAlbums[0].finalScore : 0,
    tracks: filteredTracks.length > 0 ? filteredTracks[0].finalScore : 0,
  });

  return {
    artists: filteredArtists.map((s) => s.item),
    albums: filteredAlbums.map((s) => s.item),
    tracks: filteredTracks.map((s) => s.item),
    sectionOrder,
  };
}
