import test from "node:test";
import assert from "node:assert/strict";
import {
  extractCursorFromNextLink,
  indexJsonApiIncluded,
  parseIsoDurationToSeconds,
  parseRetryAfterSeconds,
  pickBestArtworkUrl,
  sanitizeTidalSearchQuery,
  TidalPriorityQueue,
} from "./tidal.js";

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
