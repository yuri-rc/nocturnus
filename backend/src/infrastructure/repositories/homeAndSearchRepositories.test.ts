import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import { migration001 } from "../database/migrations/001_initial_schema.js";
import { migration002 } from "../database/migrations/002_fix_file_path_nullable.js";
import { migration003 } from "../database/migrations/003_playlist_details.js";
import { migration004 } from "../database/migrations/004_playback_history.js";
import { migration005 } from "../database/migrations/005_add_track_artist_name.js";
import { migration006 } from "../database/migrations/006_profiles_and_shared_playlists.js";
import { migration007 } from "../database/migrations/007_plays_telemetry_and_dedup.js";
import { migration008 } from "../database/migrations/008_retrospective_and_stats.js";
import { migration009 } from "../database/migrations/009_pi_performance_indexes.js";
import { migration010 } from "../database/migrations/010_releases.js";
import { migration011 } from "../database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration012 } from "../database/migrations/012_weekly_discovery.js";
import { migration013 } from "../database/migrations/013_tracks_disc_number.js";
import { migration014 } from "../database/migrations/014_tracks_shared_file_path.js";
import { migration015 } from "../database/migrations/015_personal_library.js";
import { migration016 } from "../database/migrations/016_artist_external_ids_last_checked.js";
import { migration017 } from "../database/migrations/017_persistent_external_catalog.js";
import { migration018 } from "../database/migrations/018_artist_tags_and_similarity_index.js";
import {
  listFrequentlyPlayedGroups,
  listRecentlyPlayedGroups,
  recordPlaybackHistory,
  recordPlaybackHistoryBatch,
} from "./homeRepository.js";
import {
  searchLocalAlbums,
  searchLocalArtists,
  searchLocalTracks,
} from "./searchRepository.js";

const migrations = [
  migration001,
  migration002,
  migration003,
  migration004,
  migration005,
  migration006,
  migration007,
  migration008,
  migration009,
  migration010,
  migration011,
  migration012,
  migration013,
  migration014,
  migration015,
  migration016,
  migration017,
  migration018,
];

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  for (const m of migrations) {
    if (typeof m.up === "function") m.up(db);
    else db.exec(m.up);
  }
  return db;
}

describe("homeRepository & searchRepository (:memory:)", () => {
  it("homeRepository records single and batch plays and aggregates recency/frequency", () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
    ).run();
    db.prepare("INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'Artist A', 100)").run();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, created_at) VALUES ('al1', 'ar1', 'Album 1', '/f/al1', 100), ('al2', 'ar1', 'Album 2', '/f/al2', 100)",
    ).run();
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, created_at) VALUES ('t1', 'al1', 'T1', '/m/1.flac', 100), ('t2', 'al2', 'T2', '/m/2.flac', 100)",
    ).run();

    recordPlaybackHistory(
      { id: "h1", userId: "u1", itemType: "album", itemId: "al1", trackId: "t1", playedAt: 100 },
      db,
    );
    const inserted = recordPlaybackHistoryBatch(
      "u1",
      [
        { id: "h2", itemType: "album", itemId: "al1", trackId: "t1", playedAt: 150 },
        { id: "h3", itemType: "album", itemId: "al2", trackId: "t2", playedAt: 200 },
      ],
      db,
    );
    assert.equal(inserted, 2);

    const t1 = db
      .prepare("SELECT play_count, last_played_at FROM tracks WHERE id = 't1'")
      .get() as { play_count: number; last_played_at: number };
    assert.equal(t1.play_count, 2);
    assert.equal(t1.last_played_at, 150);

    const recent = listRecentlyPlayedGroups("u1", 10, db);
    assert.equal(recent[0].item_id, "al2");

    const freq = listFrequentlyPlayedGroups("u1", 10, db);
    assert.equal(freq[0].item_id, "al1");
    assert.equal(freq[0].play_count, 2);
  });

  it("searchRepository handles multi-word tokens, priority, and excludes undownloaded tracks", () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
    ).run();
    db.prepare(
      "INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'O Grilo', 100), ('ar2', 'Trela Band', 100)",
    ).run();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, year, created_at) VALUES ('al1', 'ar1', 'Voce Nao Sabe de Nada', '/f/al1', 2021, 100), ('al2', 'ar2', 'Trela', '/f/al2', 2022, 100)",
    ).run();
    db.prepare(
      `INSERT INTO tracks (id, album_id, title, file_path, created_at) VALUES
       ('t1', 'al1', 'Trela', '/m/trela.flac', 100),
       ('t2', 'al1', 'Trela Acoustic', NULL, 100)`,
    ).run();

    const artists = searchLocalArtists("u1", "O Grilo", ["O", "Grilo"], 10, db);
    assert.equal(artists[0].id, "ar1");
    assert.equal(artists[0].priority, 0);

    const albums = searchLocalAlbums("u1", "Trela", ["Trela"], 10, db);
    assert.equal(albums.length, 1);
    assert.equal(albums[0].id, "al1");

    const tracks = searchLocalTracks("o grilo trela", ["o", "grilo", "trela"], 10, db);
    assert.equal(tracks.length, 1);
    assert.equal(tracks[0].id, "t1");
  });
});
