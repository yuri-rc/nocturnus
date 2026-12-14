import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../../infrastructure/database/migrations/001_initial_schema.js";
import { migration017 } from "../../infrastructure/database/migrations/017_persistent_external_catalog.js";
import {
  getPersistentAlbumCatalog,
  getPersistentArtistCatalog,
} from "./persistentCatalogService.js";

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  for (const m of [migration001, migration017]) {
    if (typeof m.up === "function") {
      m.up(db);
    } else {
      db.exec(m.up);
    }
  }
  return db;
}

test("getPersistentArtistCatalog caches in SQLite and avoids calling provider within TTL", async () => {
  const db = createTestDb();
  let calls = 0;

  const mockProvider = async (externalId: string) => {
    calls += 1;
    return {
      artist: { externalId, name: "Daft Punk", image: "https://img/artist.jpg" },
      albums: [
        {
          externalId: "td:alb-1",
          title: "Discovery",
          artist: "Daft Punk",
          albumType: "album" as const,
          year: 2001,
          releaseDate: "2001-03-12",
          totalTracks: 14,
        },
      ],
      nextCursor: null,
      hasMore: false,
    };
  };

  const first = await getPersistentArtistCatalog(db, "td:123", {
    fetchProvider: mockProvider,
    ttlDays: 14,
  });
  const second = await getPersistentArtistCatalog(db, "td:123", {
    fetchProvider: mockProvider,
    ttlDays: 14,
  });

  assert.equal(calls, 1);
  assert.equal(first.albums.length, 1);
  assert.equal(second.albums.length, 1);
  assert.equal(second.artist.name, "Daft Punk");
  db.close();
});

test("getPersistentArtistCatalog triggers background refresh when TTL expired and forceRefresh bypasses cache", async () => {
  const db = createTestDb();
  let calls = 0;

  const mockProvider = async (externalId: string) => {
    calls += 1;
    return {
      artist: { externalId, name: `Artist v${calls}` },
      albums: [
        {
          externalId: `td:alb-${calls}`,
          title: `Album v${calls}`,
          artist: `Artist v${calls}`,
          albumType: "album" as const,
          year: 2024,
        },
      ],
      nextCursor: null,
      hasMore: false,
    };
  };

  await getPersistentArtistCatalog(db, "td:555", {
    fetchProvider: mockProvider,
    ttlDays: 14,
  });
  assert.equal(calls, 1);

  // Backdate fetched_at to 15 days ago
  const fifteenDaysAgo = Math.floor(Date.now() / 1000) - 15 * 86400;
  db.prepare("UPDATE catalog_artists SET fetched_at = ? WHERE external_id = ?").run(
    fifteenDaysAgo,
    "td:555",
  );

  // Should return stale snapshot immediately and revalidate in background
  const staleSnap = await getPersistentArtistCatalog(db, "td:555", {
    fetchProvider: mockProvider,
    ttlDays: 14,
  });
  assert.equal(staleSnap.artist.name, "Artist v1");

  // Wait a tick for background revalidation promise to resolve
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(calls, 2);

  // forceRefresh should bypass SQLite and fetch v3 synchronously
  const forced = await getPersistentArtistCatalog(db, "td:555", {
    fetchProvider: mockProvider,
    forceRefresh: true,
  });
  assert.equal(calls, 3);
  assert.equal(forced.artist.name, "Artist v3");
  db.close();
});

test("getPersistentAlbumCatalog persists tracks permanently until forceRefresh", async () => {
  const db = createTestDb();
  let calls = 0;

  const mockAlbumProvider = async (externalId: string) => {
    calls += 1;
    return {
      album: {
        externalId,
        title: "Homework",
        artist: "Daft Punk",
        artistExternalId: "td:123",
        albumType: "album" as const,
        year: 1997,
        totalTracks: 1,
      },
      tracks: [
        {
          externalId: `td:t-${calls}`,
          title: `Track v${calls}`,
          artist: "Daft Punk",
          trackNumber: 1,
          discNumber: 1,
        },
      ],
    };
  };

  const first = await getPersistentAlbumCatalog(db, "td:alb-hw", {
    fetchProvider: mockAlbumProvider,
  });
  const second = await getPersistentAlbumCatalog(db, "td:alb-hw", {
    fetchProvider: mockAlbumProvider,
  });
  assert.equal(calls, 1);
  assert.equal(first.tracks[0].title, "Track v1");
  assert.equal(second.tracks[0].title, "Track v1");

  const forced = await getPersistentAlbumCatalog(db, "td:alb-hw", {
    fetchProvider: mockAlbumProvider,
    forceRefresh: true,
  });
  assert.equal(calls, 2);
  assert.equal(forced.tracks[0].title, "Track v2");
  db.close();
});
