import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeSectionOrder,
  normalizeSearchText,
  rankSearchGroup,
  scoreIndirectMatch,
  scoreSearchMatch,
} from "./searchRanking.js";

describe("searchRanking", () => {
  it("normalizes accents, case and punctuation", () => {
    assert.equal(
      normalizeSearchText("  Caetano   Veloso — Tropicália! "),
      "caetano veloso tropicalia",
    );
  });

  it("scores exact, prefix, all-words, substring and fuzzy in descending order", () => {
    const exact = scoreSearchMatch("nirvana", "Nirvana");
    const prefix = scoreSearchMatch("nirv", "Nirvana");
    const allWords = scoreSearchMatch("veloso caetano", "Caetano Veloso");
    const substring = scoreSearchMatch("vana", "Nirvana");
    const fuzzy = scoreSearchMatch("nirvna", "Nirvana");

    assert.equal(exact, 100);
    assert.ok(prefix >= 82 && prefix <= 95, `prefix=${prefix}`);
    assert.ok(allWords >= 68 && allWords <= 79, `allWords=${allWords}`);
    assert.ok(substring >= 50 && substring <= 64, `substring=${substring}`);
    assert.ok(fuzzy >= 22 && fuzzy <= 44, `fuzzy=${fuzzy}`);
    assert.ok(exact > prefix && prefix > allWords && allWords > substring && substring > fuzzy);
  });

  it("caps indirect match <= 18 so albums/tracks do not steal artist top spot", () => {
    const indirect = scoreIndirectMatch("Radiohead", "Radiohead");
    assert.ok(indirect > 0 && indirect <= 18, `indirect=${indirect}`);
  });

  it("orders sections with artists first when searching an artist", () => {
    const ranked = rankSearchGroup("Radiohead", {
      artists: [{ name: "Radiohead" }],
      albums: [{ title: "OK Computer", artist: "Radiohead" }],
      tracks: [{ title: "Creep", artist: "Radiohead", album: "Pablo Honey" }],
    });
    assert.deepEqual(ranked.sectionOrder, ["artists", "albums", "tracks"]);
  });

  it("orders sections with albums first when searching an album", () => {
    const ranked = rankSearchGroup("In Rainbows", {
      artists: [{ name: "Radiohead" }],
      albums: [{ title: "In Rainbows", artist: "Radiohead" }],
      tracks: [{ title: "15 Step", artist: "Radiohead", album: "In Rainbows" }],
    });
    assert.deepEqual(ranked.sectionOrder, ["albums", "tracks", "artists"]);
  });

  it("orders sections with tracks first when searching a track", () => {
    const ranked = rankSearchGroup("Paranoid Android", {
      artists: [{ name: "Radiohead" }],
      albums: [{ title: "OK Computer", artist: "Radiohead" }],
      tracks: [{ title: "Paranoid Android", artist: "Radiohead", album: "OK Computer" }],
    });
    assert.deepEqual(ranked.sectionOrder, ["tracks", "artists", "albums"]);
  });

  it("handles accents and light typos in section ranking", () => {
    const ranked = rankSearchGroup("tropicália", {
      artists: [{ name: "Caetano Veloso" }],
      albums: [{ title: "Tropicalia ou Panis et Circencis", artist: "Caetano Veloso" }],
      tracks: [{ title: "Baby", artist: "Gal Costa" }],
    });
    assert.equal(ranked.sectionOrder[0], "albums");
  });

  it("uses deterministic tie-breaker artists -> albums -> tracks when difference <= 3", () => {
    assert.deepEqual(
      computeSectionOrder({ artists: 92, albums: 95, tracks: 60 }),
      ["artists", "albums", "tracks"],
    );
    assert.deepEqual(
      computeSectionOrder({ artists: 18, albums: 92, tracks: 95 }),
      ["albums", "tracks", "artists"],
    );
  });

  it("ranks famous prefix artist above obscure exact homonym", () => {
    const ranked = rankSearchGroup("bring me", {
      artists: [
        { name: "Bring Me", popularity: 0.02, providerRank: 8 },
        { name: "Bring Me The Horizon", popularity: 0.82, isTopHit: true, providerRank: 0 },
      ],
      albums: [],
      tracks: [],
    });
    assert.equal(ranked.artists[0].name, "Bring Me The Horizon");
  });

  it("protects exact niche band name over huge partial match", () => {
    const ranked = rankSearchGroup("InChaos", {
      artists: [
        { name: "Chaos", popularity: 0.85, providerRank: 3 },
        { name: "InChaos", popularity: 0.2, providerRank: 0 },
      ],
      albums: [],
      tracks: [],
    });
    assert.equal(ranked.artists[0].name, "InChaos");
  });

  it("strips edition suffixes so famous remaster beats obscure cover", () => {
    const ranked = rankSearchGroup("Numb", {
      artists: [],
      albums: [],
      tracks: [
        { title: "Numb", artist: "Unknown Cover", popularity: 0.05, providerRank: 6 },
        { title: "Numb (2023 Remaster)", artist: "Linkin Park", popularity: 0.85, providerRank: 1 },
      ],
    });
    assert.equal(ranked.tracks[0].artist, "Linkin Park");
  });

  it("applies contextual noise penalty unless query explicitly requests derivative", () => {
    const normal = rankSearchGroup("Numb", {
      artists: [],
      albums: [],
      tracks: [
        { title: "Numb (Karaoke Version)", artist: "Karaoke Stars", popularity: 0.2 },
        { title: "Numb (Sped Up)", artist: "Nightcore", popularity: 0.3 },
        { title: "Numb", artist: "Linkin Park", popularity: 0.9 },
      ],
    });
    assert.equal(normal.tracks[0].artist, "Linkin Park");

    const explicitAcoustic = rankSearchGroup("numb acoustic", {
      artists: [],
      albums: [],
      tracks: [
        { title: "Numb", artist: "Someone", popularity: 0.2 },
        { title: "Numb (Acoustic)", artist: "Someone Acoustic", popularity: 0.2 },
      ],
    });
    assert.equal(explicitAcoustic.tracks[0].title, "Numb (Acoustic)");
  });

  it("orders artist albums and tracks by popularity when searching artist name", () => {
    const ranked = rankSearchGroup("Bring Me The Horizon", {
      artists: [{ name: "Bring Me The Horizon", popularity: 0.82, isTopHit: true }],
      albums: [
        { title: "Obscure Demo", artist: "Bring Me The Horizon", popularity: 0.1 },
        { title: "Sempiternal", artist: "Bring Me The Horizon", popularity: 0.88 },
      ],
      tracks: [
        { title: "Interlude (Live at Club)", artist: "Bring Me The Horizon", popularity: 0.12 },
        { title: "Can You Feel My Heart", artist: "Bring Me The Horizon", popularity: 0.88 },
      ],
    });
    assert.equal(ranked.albums[0].title, "Sempiternal");
    assert.equal(ranked.tracks[0].title, "Can You Feel My Heart");
  });

  it("scores combined artist + track and artist + album above partial matches", () => {
    const ranked = rankSearchGroup("linkin park numb", {
      artists: [],
      albums: [
        { title: "Park Numb", artist: "Random", popularity: 0.03 },
        { title: "Meteora", artist: "Linkin Park", popularity: 0.85 },
      ],
      tracks: [
        { title: "Park Numb", artist: "Random", popularity: 0.03, providerRank: 4 },
        { title: "Numb", artist: "Linkin Park", popularity: 0.92, providerRank: 0 },
      ],
    });
    assert.equal(ranked.tracks[0].artist, "Linkin Park");
  });

  it("promotes famous track section above obscure homonym artist", () => {
    const ranked = rankSearchGroup("Numb", {
      artists: [{ name: "Numb", popularity: 0.01, providerRank: 4 }],
      albums: [],
      tracks: [{ title: "Numb", artist: "Linkin Park", popularity: 0.92, isTopHit: true, providerRank: 0 }],
    });
    assert.equal(ranked.sectionOrder[0], "tracks");
  });

  it("filters bottom noise without removing alias/acronym topHits like bmth", () => {
    const ranked = rankSearchGroup("bmth", {
      artists: [
        { name: "Bring Me The Horizon", popularity: 0.82, isTopHit: true, providerRank: 0 },
        { name: "Random Obscure", popularity: 0.05, isTopHit: false, providerRank: 8 },
      ],
      albums: [],
      tracks: [],
    });
    assert.equal(ranked.artists.length, 1);
    assert.equal(ranked.artists[0].name, "Bring Me The Horizon");
  });

  it("uses local affinity signals (play_count, is_followed, is_saved) as light tie-breaker", () => {
    const ranked = rankSearchGroup("Echo", {
      artists: [
        { name: "Echo", is_followed: false },
        { name: "Echo", is_followed: true },
      ],
      albums: [
        { title: "Echo", artist: "A", is_saved: false },
        { title: "Echo", artist: "B", is_saved: true },
      ],
      tracks: [
        { title: "Echo", artist: "A", play_count: 0 },
        { title: "Echo", artist: "B", play_count: 50 },
      ],
    });
    assert.equal(ranked.artists[0].is_followed, true);
    assert.equal(ranked.albums[0].is_saved, true);
    assert.equal(ranked.tracks[0].play_count, 50);
  });
});
