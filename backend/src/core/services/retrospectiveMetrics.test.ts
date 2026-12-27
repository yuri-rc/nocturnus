import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildArtistSprintFromMonthlyPlays,
  calculateHonorableMentions,
  calculateListeningAge,
  calculateRhythm,
  calculateTopAlbums,
  calculateTopArtists,
  calculateTopTracks,
  calculateTotals,
  checkEligibility,
  determineArchetype,
  formatPeriodLabel,
  getPreviousPeriodKey,
  resolveTimeRange,
} from "./retrospectiveMetrics.js";
import {
  interleaveByArtist,
  normalizeArtistName,
  normalizeTrackKey,
} from "./radioNormalization.js";

describe("retrospectiveMetrics (pure logic)", () => {
  it("formats period labels, previous keys, and time ranges", () => {
    assert.equal(formatPeriodLabel("annual", "2026"), "2026");
    assert.equal(formatPeriodLabel("monthly", "2026-01"), "Janeiro 2026");
    assert.equal(getPreviousPeriodKey("monthly", "2026-01"), "2025-12");
    assert.equal(getPreviousPeriodKey("annual", "2026"), "2025");
    assert.equal(resolveTimeRange("monthly", "bad-key"), null);
    const range = resolveTimeRange("monthly", "2026-11");
    assert.ok(range && range.endEpoch > range.startEpoch);
  });

  it("checks eligibility thresholds and calculates totals, rankings, rhythm, age, mentions and archetype", () => {
    const baseEpoch = Math.floor(Date.UTC(2026, 10, 10, 4, 0, 0) / 1000); // 01:00 BRT (madrugada)
    const plays = Array.from({ length: 12 }, (_, i) => ({
      track_id: i < 5 ? "t1" : `t${i}`,
      track_title: i < 5 ? "Track One" : `Track ${i}`,
      artist_id: i < 8 ? "a1" : "a2",
      artist_name: i < 8 ? "Artist One" : "Artist Two",
      album_id: "al1",
      album_title: "Album One",
      album_year: 2010,
      listened_seconds: 200,
      duration: 210,
      completed: 1,
      played_at: baseEpoch + (i % 3) * 86400 + i * 300,
      cover_path: "/tmp/cover.jpg",
      artist_cover_path: "/tmp/artist.jpg",
      album_cover_path: "/tmp/album.jpg",
    }));

    assert.equal(checkEligibility("monthly", plays), true);
    assert.equal(checkEligibility("annual", plays), false);

    const totals = calculateTotals(plays, 2000);
    assert.equal(totals.totalSeconds, 2400);
    assert.equal(totals.deltaVsPreviousPercent, 20);
    assert.equal(totals.activeDays, 3);

    const topTracks = calculateTopTracks(plays);
    assert.equal(topTracks[0].trackId, "t1");
    assert.equal(topTracks[0].plays, 5);

    const topArtists = calculateTopArtists(plays, totals.totalSeconds);
    assert.equal(topArtists[0].name, "Artist One");

    const topAlbums = calculateTopAlbums(plays, new Map([["al1", 10]]));
    assert.equal(topAlbums[0].albumId, "al1");

    const sprint = buildArtistSprintFromMonthlyPlays(topArtists, [
      { month: "01", plays: [{ artist_name: "Artist One", listened_seconds: 300 }] },
      { month: "02", plays: [{ artist_name: "Artist Two", listened_seconds: 500 }] },
    ]);
    assert.equal(sprint[0].history[0].rank, 1);
    assert.equal(sprint[1].history[1].rank, 1);

    const age = calculateListeningAge(plays);
    assert.equal(age?.averageYear, 2010);

    const rhythm = calculateRhythm(plays);
    assert.equal(rhythm.peakPeriod.period, "madrugada");
    assert.equal(rhythm.longestStreakDays, 3);

    const mentions = calculateHonorableMentions(plays, topArtists, topTracks);
    assert.equal(mentions.noSkipTrack?.trackId, "t1");

    const archetype = determineArchetype(totals, topArtists, topAlbums, rhythm);
    assert.equal(archetype.id, "night_owl");
  });
});

describe("radioNormalization (pure logic)", () => {
  it("normalizes artist names and track keys stripping accents and edition tags", () => {
    assert.equal(normalizeArtistName("Sigur Rós!!"), "sigur ros");
    assert.equal(
      normalizeTrackKey("Linkin Park", "Numb (Remastered 2023)"),
      "linkin park::numb",
    );
    assert.equal(
      normalizeTrackKey("Band X", "Song [Live at Arena]"),
      "band x::song",
    );
  });

  it("interleaveByArtist avoids adjacent duplicates", () => {
    const ordered = interleaveByArtist([
      { artistNameNorm: "a", id: 1 },
      { artistNameNorm: "a", id: 2 },
      { artistNameNorm: "b", id: 3 },
      { artistNameNorm: "b", id: 4 },
      { artistNameNorm: "c", id: 5 },
    ]);
    assert.equal(ordered.length, 5);
    for (let i = 1; i < ordered.length; i++) {
      assert.notEqual(ordered[i].artistNameNorm, ordered[i - 1].artistNameNorm);
    }
  });
});
