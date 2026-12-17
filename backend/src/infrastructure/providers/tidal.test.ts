import test from "node:test";
import assert from "node:assert/strict";
import {
  collectRelationshipResources,
  extractCursorFromNextLink,
  indexJsonApiIncluded,
  normalizeTidalPopularity,
  parseIsoDurationToSeconds,
  parseRetryAfterSeconds,
  parseTidalSearchPayload,
  pickBestArtworkUrl,
  resetTidalTopHitsSupportForTest,
  sanitizeTidalSearchQuery,
  TidalPriorityQueue,
  tidalSearch,
} from "./tidal.js";
import { config } from "../../config/index.js";

test("parseIsoDurationToSeconds converte ISO-8601 corretamente", () => {
  assert.equal(parseIsoDurationToSeconds("PT3M45S"), 225);
  assert.equal(parseIsoDurationToSeconds("PT1H02M05S"), 3725);
  assert.equal(parseIsoDurationToSeconds("PT45S"), 45);
  assert.equal(parseIsoDurationToSeconds("PT0S"), undefined);
  assert.equal(parseIsoDurationToSeconds(undefined), undefined);
});

test("pickBestArtworkUrl escolhe menor resolução >= 600px ou maior disponível", () => {
  const artworks = [
    {
      type: "artworks",
      id: "art-1",
      attributes: {
        files: [
          { href: "https://img/160.jpg", meta: { width: 160, height: 160 } },
          { href: "https://img/640.jpg", meta: { width: 640, height: 640 } },
          { href: "https://img/1280.jpg", meta: { width: 1280, height: 1280 } },
        ],
      },
    },
  ];
  assert.equal(pickBestArtworkUrl(artworks, 600), "https://img/640.jpg");

  const smallOnly = [
    {
      type: "artworks",
      id: "art-2",
      attributes: {
        files: [
          { href: "https://img/160.jpg", meta: { width: 160, height: 160 } },
          { href: "https://img/320.jpg", meta: { width: 320, height: 320 } },
        ],
      },
    },
  ];
  assert.equal(pickBestArtworkUrl(smallOnly, 600), "https://img/320.jpg");
});

test("sanitizeTidalSearchQuery remove caracteres reservados de path", () => {
  assert.equal(
    sanitizeTidalSearchQuery("  AC/DC? #100% & + \\  "),
    "AC DC 100",
  );
});

test("indexJsonApiIncluded indexa recursos por type:id", () => {
  const map = indexJsonApiIncluded([
    { type: "artists", id: "10", attributes: { name: "Artist" } },
    { type: "albums", id: 20, attributes: { title: "Album" } },
  ]);
  assert.equal(map.get("artists:10")?.attributes?.name, "Artist");
  assert.equal(map.get("albums:20")?.attributes?.title, "Album");
});

test("extractCursorFromNextLink extrai page[cursor]", () => {
  assert.equal(
    extractCursorFromNextLink("/v2/artists/1/relationships/albums?page%5Bcursor%5D=abc123&countryCode=BR"),
    "abc123",
  );
  assert.equal(extractCursorFromNextLink(null), null);
});

test("parseRetryAfterSeconds aceita segundos e data HTTP com teto 3600s", () => {
  assert.equal(parseRetryAfterSeconds("45"), 45);
  assert.equal(parseRetryAfterSeconds("9999"), 3600);
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const future = new Date(now + 120_000).toUTCString();
  assert.equal(parseRetryAfterSeconds(future, now), 120);
  assert.equal(parseRetryAfterSeconds(null), 60);
});

test("TidalPriorityQueue drena interactive antes de background", async () => {
  const queue = new TidalPriorityQueue(0, 0, async () => {});
  const order: string[] = [];

  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((r) => {
    releaseFirst = r;
  });

  const p1 = queue.enqueue("background", async () => {
    await firstGate;
    order.push("bg-1");
  });
  const p2 = queue.enqueue("background", async () => {
    order.push("bg-2");
  });
  const p3 = queue.enqueue("interactive", async () => {
    order.push("int-1");
  });

  releaseFirst();
  await Promise.all([p1, p2, p3]);

  assert.deepEqual(order, ["bg-1", "int-1", "bg-2"]);
});

test("normalizeTidalPopularity aceita escalas 0..1, 0..100 e valores inválidos", () => {
  assert.equal(normalizeTidalPopularity(0), 0);
  assert.equal(normalizeTidalPopularity(0.85), 0.85);
  assert.equal(normalizeTidalPopularity(75), 0.75);
  assert.equal(normalizeTidalPopularity(150), 1);
  assert.equal(normalizeTidalPopularity(-5), undefined);
  assert.equal(normalizeTidalPopularity(NaN), undefined);
  assert.equal(normalizeTidalPopularity("0.5"), undefined);
});

test("collectRelationshipResources não vaza artistas incidentais quando rels.artists.data é []", () => {
  const included = [
    { type: "artists", id: "99", attributes: { name: "Incidental Artist" } },
    { type: "tracks", id: "1", attributes: { title: "Track" } },
  ];
  const map = indexJsonApiIncluded(included);
  assert.deepEqual(collectRelationshipResources([], "artists", map, included, true), []);
  assert.equal(collectRelationshipResources(undefined, "artists", map, included, false).length, 1);
});

test("parseTidalSearchPayload extrai popularity, artistPopularity, isTopHit e providerRank", () => {
  const payload = {
    data: {
      type: "searchResults",
      id: "numb",
      relationships: {
        topHits: { data: [{ type: "tracks", id: "t1" }] },
        artists: { data: [{ type: "artists", id: "a1" }] },
        albums: { data: [{ type: "albums", id: "al1" }] },
        tracks: { data: [{ type: "tracks", id: "t1" }] },
      },
    },
    included: [
      { type: "artists", id: "a1", attributes: { name: "Linkin Park", popularity: 0.91 } },
      {
        type: "albums",
        id: "al1",
        attributes: { title: "Meteora", popularity: 0.88, explicit: true, mediaTags: ["LOSSLESS"] },
        relationships: { artists: { data: [{ type: "artists", id: "a1" }] } },
      },
      {
        type: "tracks",
        id: "t1",
        attributes: { title: "Numb", popularity: 0.95 },
        relationships: {
          artists: { data: [{ type: "artists", id: "a1" }] },
          albums: { data: [{ type: "albums", id: "al1" }] },
        },
      },
    ],
  };

  const parsed = parseTidalSearchPayload(payload);
  assert.equal(parsed.artists[0].popularity, 0.91);
  assert.equal(parsed.artists[0].providerRank, 0);
  assert.equal(parsed.artists[0].isTopHit, false);

  assert.equal(parsed.albums[0].popularity, 0.88);
  assert.equal(parsed.albums[0].artistPopularity, 0.91);
  assert.equal(parsed.albums[0].explicit, true);
  assert.deepEqual(parsed.albums[0].mediaTags, ["LOSSLESS"]);

  assert.equal(parsed.tracks[0].popularity, 0.95);
  assert.equal(parsed.tracks[0].artistPopularity, 0.91);
  assert.equal(parsed.tracks[0].isTopHit, true);
  assert.equal(parsed.tracks[0].providerRank, 0);
});

test("tidalSearch faz fallback automático sem topHits quando TIDAL responde HTTP 400", async () => {
  resetTidalTopHitsSupportForTest();
  const prevId = config.tidalClientId;
  const prevSecret = config.tidalClientSecret;
  const origFetch = globalThis.fetch;
  config.tidalClientId = "test-id";
  config.tidalClientSecret = "test-secret";

  const requestedUrls: string[] = [];
  globalThis.fetch = (async (url: string | URL) => {
    const s = String(url);
    requestedUrls.push(s);
    if (s.includes("auth.tidal.com")) {
      return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
    }
    if (s.includes("topHits")) {
      return new Response(JSON.stringify({ errors: [{ code: "400", detail: "Invalid include parameter topHits" }] }), { status: 400 });
    }
    return new Response(JSON.stringify({ data: { relationships: { artists: { data: [] }, albums: { data: [] }, tracks: { data: [] } } }, included: [] }), { status: 200 });
  }) as typeof fetch;

  try {
    const res = await tidalSearch("test");
    assert.deepEqual(res, { artists: [], albums: [], tracks: [] });
    assert.ok(requestedUrls.some((u) => u.includes("topHits")));
    assert.ok(requestedUrls.some((u) => !u.includes("topHits") && u.includes("/searchResults")));
  } finally {
    globalThis.fetch = origFetch;
    config.tidalClientId = prevId;
    config.tidalClientSecret = prevSecret;
    resetTidalTopHitsSupportForTest();
  }
});
