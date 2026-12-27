import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../database/migrations/001_initial_schema.js";
import { migration006 } from "../database/migrations/006_profiles_and_shared_playlists.js";
import { migration010 } from "../database/migrations/010_releases.js";
import { migration011 } from "../database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration013 } from "../database/migrations/013_tracks_disc_number.js";
import { migration015 } from "../database/migrations/015_personal_library.js";
import { migration016 } from "../database/migrations/016_artist_external_ids_last_checked.js";
import { migration017 } from "../database/migrations/017_persistent_external_catalog.js";
import { DomainEventBus } from "../../core/events/eventBus.js";
import { materializeArtistForAction } from "../../core/services/catalogIdentityService.js";
import {
  createLibraryArtistWithOptionalExternalLink,
  findArtistByExternalLink,
  listArtistExternalLinksOrdered,
  upsertArtistExternalLink,
} from "./catalogIdentityRepository.js";
import {
  persistAlbumCatalog,
  persistArtistCatalogPage,
  readAlbumCatalogFromSqlite,
  readArtistCatalogFromSqlite,
} from "./persistentCatalogRepository.js";

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  for (const m of [
    migration001,
    migration006,
    migration010,
    migration011,
    migration013,
    migration015,
    migration016,
    migration017,
  ]) {
    if (typeof m.up === "function") {
      m.up(db);
    } else {
      db.exec(m.up);
    }
  }
  return db;
}

describe("catalogIdentityRepository & persistentCatalogRepository", () => {
  it("creates library artist with external link and prioritizes tidal over deezer", () => {
    const db = createTestDb();
    createLibraryArtistWithOptionalExternalLink(db, {
      artistId: "art-1",
      name: "Radiohead",
      createdAt: 1000,
      externalLink: {
        provider: "deezer",
        externalArtistId: "399",
        matchedName: "Radiohead",
      },
    });
    upsertArtistExternalLink(db, {
      artistId: "art-1",
      provider: "tidal",
      externalArtistId: "3504",
      matchedName: "Radiohead",
      updatedAt: 1001,
    });

    const byTidal = findArtistByExternalLink(db, "tidal", "3504", "td:3504");
    assert.equal(byTidal?.artist_id, "art-1");

    const ordered = listArtistExternalLinksOrdered(db, "art-1");
    assert.deepEqual(
      ordered.map((l) => l.provider),
      ["tidal", "deezer"],
    );
    db.close();
  });

  it("persists artist catalog pages preserving fetched_at on pagination and reads album artistImage", () => {
    const db = createTestDb();

    persistArtistCatalogPage(
      db,
      "td:100",
      "tidal",
      {
        artist: {
          externalId: "td:100",
          name: "Daft Punk",
          image: "https://img/artist.jpg",
        },
        albums: [
          {
            externalId: "td:alb-1",
            title: "Discovery",
            artist: "Daft Punk",
            artistExternalId: "td:100",
            albumType: "album",
            year: 2001,
            totalTracks: 14,
          },
        ],
        nextCursor: "page2",
        hasMore: true,
      },
      true,
      1000,
    );

    persistArtistCatalogPage(
      db,
      "td:100",
      "tidal",
      {
        artist: { externalId: "td:100", name: "Daft Punk" },
        albums: [
          {
            externalId: "td:alb-2",
            title: "Homework",
            artist: "Daft Punk",
            artistExternalId: "td:100",
            albumType: "album",
            year: 1997,
            totalTracks: 16,
          },
        ],
        nextCursor: null,
        hasMore: false,
      },
      false,
      2000,
    );

    const artistSnap = readArtistCatalogFromSqlite(db, "td:100");
    assert.ok(artistSnap);
    assert.equal(artistSnap.fetchedAt, 1000);
    assert.equal(artistSnap.page.albums.length, 2);
    assert.equal(artistSnap.page.hasMore, false);

    persistAlbumCatalog(
      db,
      "td:alb-1",
      {
        album: {
          externalId: "td:alb-1",
          title: "Discovery",
          artist: "Daft Punk",
          artistExternalId: "td:100",
          albumType: "album",
          year: 2001,
          totalTracks: 1,
        },
        tracks: [
          {
            externalId: "td:trk-1",
            title: "One More Time",
            artist: "Daft Punk",
            trackNumber: 1,
            discNumber: 1,
          },
        ],
      },
      2500,
    );

    const albumSnap = readAlbumCatalogFromSqlite(db, "td:alb-1");
    assert.ok(albumSnap);
    assert.equal(albumSnap.album.artistImage, "https://img/artist.jpg");
    assert.equal(albumSnap.tracks.length, 1);
    assert.equal(albumSnap.tracks[0].title, "One More Time");
    db.close();
  });

  it("emits artist:library-ready only when creating a new artist", () => {
    const db = createTestDb();
    const bus = new DomainEventBus();
    const emitted: Array<{ artistId: string; artistName: string }> = [];
    bus.on("artist:library-ready", (payload) => {
      emitted.push(payload);
    });

    const firstId = materializeArtistForAction(
      db,
      { externalId: "td:555", name: "Linkin Park" },
      { eventBus: bus },
    );
    const secondId = materializeArtistForAction(
      db,
      { externalId: "td:555", name: "Linkin Park" },
      { eventBus: bus },
    );

    assert.equal(firstId, secondId);
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].artistId, firstId);
    assert.equal(emitted[0].artistName, "Linkin Park");
    db.close();
  });
});
