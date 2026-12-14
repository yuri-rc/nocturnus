import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../../infrastructure/database/migrations/001_initial_schema.js";
import { migration006 } from "../../infrastructure/database/migrations/006_profiles_and_shared_playlists.js";
import { migration010 } from "../../infrastructure/database/migrations/010_releases.js";
import { migration011 } from "../../infrastructure/database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration013 } from "../../infrastructure/database/migrations/013_tracks_disc_number.js";
import { migration015 } from "../../infrastructure/database/migrations/015_personal_library.js";
import { migration016 } from "../../infrastructure/database/migrations/016_artist_external_ids_last_checked.js";
import { migration017 } from "../../infrastructure/database/migrations/017_persistent_external_catalog.js";
import {
  materializeArtistForAction,
  mergeAlbumTracklist,
  mergeArtistDiscography,
  resolveArtistRef,
} from "./catalogIdentityService.js";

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

test("materializeArtistForAction creates artist and artist_external_ids idempotently", () => {
  const db = createTestDb();

  const firstId = materializeArtistForAction(db, {
    externalId: "td:9991",
    name: "Daft Punk",
  });
  const secondId = materializeArtistForAction(db, {
    externalId: "td:9991",
    name: "Daft Punk",
  });

  assert.equal(firstId, secondId);

  const artistsCount = (
    db.prepare("SELECT COUNT(*) as c FROM artists").get() as { c: number }
  ).c;
  assert.equal(artistsCount, 1);

  const link = db
    .prepare(
      "SELECT artist_id, provider, external_artist_id FROM artist_external_ids WHERE artist_id = ?",
    )
    .get(firstId) as any;
  assert.equal(link.provider, "tidal");
  assert.equal(link.external_artist_id, "9991");

  const resolved = resolveArtistRef(db, "td:9991");
  assert.equal(resolved.localArtistId, firstId);
  db.close();
});

test("mergeArtistDiscography sorts chronologically, preserves Deluxe editions, and classifies availability", () => {
  const merged = mergeArtistDiscography({
    localAlbums: [
      {
        id: "loc-1",
        external_id: "td:alb-1",
        artist_id: "art-1",
        artist_name: "Artist A",
        title: "Random Access Memories",
        year: 2013,
        total_tracks: 13,
        downloaded_tracks: 13,
        unplayable_tracks: 0,
        disc_count: 1,
      },
      {
        id: "loc-2",
        external_id: null,
        artist_id: "art-1",
        artist_name: "Artist A",
        title: "Discovery",
        year: 2001,
        total_tracks: 14,
        downloaded_tracks: 5,
        unplayable_tracks: 0,
        disc_count: 1,
      },
    ],
    catalogAlbums: [
      {
        externalId: "td:alb-1",
        title: "Random Access Memories",
        artist: "Artist A",
        albumType: "album",
        year: 2013,
        releaseDate: "2013-05-17",
        totalTracks: 13,
      },
      {
        externalId: "td:alb-1-deluxe",
        title: "Random Access Memories (10th Anniversary Edition)",
        artist: "Artist A",
        albumType: "album",
        year: 2023,
        releaseDate: "2023-05-12",
        totalTracks: 22,
      },
      {
        externalId: "td:alb-2",
        title: "Discovery",
        artist: "Artist A",
        albumType: "album",
        year: 2001,
        releaseDate: "2001-03-12",
        totalTracks: 14,
      },
      {
        externalId: "td:alb-3",
        title: "Homework",
        artist: "Artist A",
        albumType: "album",
        year: 1997,
        releaseDate: "1997-01-20",
        totalTracks: 16,
      },
    ],
  });

  assert.equal(merged.length, 4);
  assert.equal(merged[0].externalId, "td:alb-1-deluxe");
  assert.equal(merged[0].availability, "remote");
  assert.equal(merged[1].externalId, "td:alb-1");
  assert.equal(merged[1].availability, "full");
  assert.equal(merged[2].externalId, "td:alb-2");
  assert.equal(merged[2].availability, "partial");
  assert.equal(merged[3].externalId, "td:alb-3");
  assert.equal(merged[3].availability, "remote");
});

test("mergeAlbumTracklist preserves local track IDs and marks remote tracks with ext: prefix and file_path null", () => {
  const tracks = mergeAlbumTracklist({
    albumRef: "loc-alb",
    albumTitle: "Discovery",
    artistId: "art-1",
    artistName: "Daft Punk",
    localTracks: [
      {
        id: "trk-local-1",
        album_id: "loc-alb",
        title: "One More Time",
        isrc: "GBDUW0000053",
        track_number: 1,
        disc_number: 1,
        file_path: "/music/one-more-time.flac",
      },
    ],
    catalogTracks: [
      {
        externalId: "td:t1",
        title: "One More Time",
        artist: "Daft Punk",
        isrc: "GBDUW0000053",
        trackNumber: 1,
        discNumber: 1,
      },
      {
        externalId: "td:t2",
        title: "Aerodynamic",
        artist: "Daft Punk",
        isrc: "GBDUW0000057",
        trackNumber: 2,
        discNumber: 1,
      },
    ],
  });

  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].id, "trk-local-1");
  assert.equal(tracks[0].is_downloaded, true);
  assert.equal(tracks[1].id, "ext:td:t2");
  assert.equal(tracks[1].file_path, null);
  assert.equal(tracks[1].is_downloaded, false);
});
