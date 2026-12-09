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
});
