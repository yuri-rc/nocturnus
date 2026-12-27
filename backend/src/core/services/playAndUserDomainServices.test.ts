import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import { migration001 } from "../../infrastructure/database/migrations/001_initial_schema.js";
import { migration002 } from "../../infrastructure/database/migrations/002_fix_file_path_nullable.js";
import { migration003 } from "../../infrastructure/database/migrations/003_playlist_details.js";
import { migration004 } from "../../infrastructure/database/migrations/004_playback_history.js";
import { migration005 } from "../../infrastructure/database/migrations/005_add_track_artist_name.js";
import { migration006 } from "../../infrastructure/database/migrations/006_profiles_and_shared_playlists.js";
import { migration007 } from "../../infrastructure/database/migrations/007_plays_telemetry_and_dedup.js";
import { migration008 } from "../../infrastructure/database/migrations/008_retrospective_and_stats.js";
import { migration009 } from "../../infrastructure/database/migrations/009_pi_performance_indexes.js";
import { migration010 } from "../../infrastructure/database/migrations/010_releases.js";
import { migration011 } from "../../infrastructure/database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration012 } from "../../infrastructure/database/migrations/012_weekly_discovery.js";
import { migration013 } from "../../infrastructure/database/migrations/013_tracks_disc_number.js";
import { migration014 } from "../../infrastructure/database/migrations/014_tracks_shared_file_path.js";
import { migration015 } from "../../infrastructure/database/migrations/015_personal_library.js";
import { migration016 } from "../../infrastructure/database/migrations/016_artist_external_ids_last_checked.js";
import { migration017 } from "../../infrastructure/database/migrations/017_persistent_external_catalog.js";
import { migration018 } from "../../infrastructure/database/migrations/018_artist_tags_and_similarity_index.js";
import { ConflictError, ValidationError } from "../errors/domainErrors.js";
import { addFavorite } from "./favoriteService.js";
import {
  getUserPlayStats,
  recordPlay,
  recordPlaysBatch,
} from "./playService.js";
import {
  addTrackToPlaylist,
  buildPlaylistCovers,
  createPlaylist,
  reorderPlaylist,
  updatePlaylist,
} from "./playlistService.js";
import { createUser, PROFILE_COLORS } from "./userService.js";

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

function createSeededDb(): Database.Database {
  const db = new Database(":memory:");
  for (const m of migrations) {
    if (typeof m.up === "function") m.up(db);
    else db.exec(m.up);
  }
  db.prepare(
    "INSERT INTO users (id, name, color, created_at) VALUES ('u1', 'Yuri', ?, 100)",
  ).run(PROFILE_COLORS[0]);
  db.prepare(
    "INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'Artist 1', 100)",
  ).run();
  db.prepare(
    "INSERT INTO albums (id, artist_id, title, folder_path, year, created_at) VALUES ('al1', 'ar1', 'Album 1', '/f/al1', 2025, 100)",
  ).run();
  db.prepare(
    "INSERT INTO tracks (id, album_id, title, duration, created_at) VALUES ('t1', 'al1', 'Track 1', 200, 100), ('t2', 'al1', 'Track 2', 180, 100)",
  ).run();
  return db;
}

describe("play and user domain services (:memory:)", () => {
  it("playService: threshold, dedup (clientEventId/playInstanceId/window), batch limit, stats, scrobble", () => {
    const db = createSeededDb();
    const scrobbled: string[] = [];
    const deps = {
      db,
      now: () => 1_700_000_000,
      scrobble: async (_a: string, title: string) => {
        scrobbled.push(title);
      },
    };

    const skipped = recordPlay(
      "u1",
      { trackId: "t1", listenedSeconds: 10, playedAt: 1_700_000_000 },
      deps,
    );
    assert.equal(skipped.statusCode, 200);
    assert.equal(skipped.body.recorded, false);
    assert.equal(skipped.body.reason, "below_threshold");

    const first = recordPlay(
      "u1",
      {
        trackId: "t1",
        listenedSeconds: 120,
        playedAt: 1_700_000_000,
        clientEventId: "evt-1",
        playInstanceId: "inst-1",
      },
      deps,
    );
    assert.equal(first.statusCode, 201);
    assert.equal(first.body.merged, false);

    const byClient = recordPlay(
      "u1",
      {
        trackId: "t1",
        listenedSeconds: 150,
        playedAt: 1_700_000_000,
        clientEventId: "evt-1",
      },
      deps,
    );
    assert.equal(byClient.body.merged, true);

    const byInstance = recordPlay(
      "u1",
      {
        trackId: "t1",
        listenedSeconds: 180,
        playedAt: 1_700_000_000,
        playInstanceId: "inst-1",
      },
      deps,
    );
    assert.equal(byInstance.body.merged, true);

    const byWindow = recordPlay(
      "u1",
      {
        trackId: "t1",
        listenedSeconds: 100,
        playedAt: 1_699_999_995,
      },
      deps,
    );
    assert.equal(byWindow.body.merged, true);

    assert.throws(
      () => recordPlaysBatch("u1", { plays: new Array(201).fill({}) }, deps),
      ValidationError,
    );

    const batch = recordPlaysBatch(
      "u1",
      {
        plays: [
          { trackId: "t2", listenedSeconds: 100, playedAt: 1_699_990_000, clientEventId: "b1" },
          { trackId: "t2", listenedSeconds: 120, playedAt: 1_699_990_000, clientEventId: "b1" },
          { trackId: "t2", listenedSeconds: 5, playedAt: 1_699_980_000, clientEventId: "b2" },
        ],
      },
      deps,
    );
    assert.equal(batch.processed, 3);
    assert.equal(batch.recorded, 1);
    assert.equal(batch.merged, 1);
    assert.equal(batch.skipped, 1);
    assert.deepEqual(scrobbled, ["Track 1", "Track 2"]);

    const stats = getUserPlayStats("u1", db);
    assert.equal(stats.totalPlays, 2);
    assert.equal(stats.totalTimeSeconds, 300);
  });

  it("favoriteService & playlistService: promoteTrack on 201/409, PUT vs PATCH, reorder validation, covers max 4", () => {
    const db = createSeededDb();
    const promoted: string[] = [];
    const promoteTrack = (id: string) => promoted.push(id);

    const added = addFavorite("u1", "t1", { db, promoteTrack });
    assert.equal(added.trackId, "t1");
    assert.throws(
      () => addFavorite("u1", "t1", { db, promoteTrack }),
      ConflictError,
    );
    assert.deepEqual(promoted, ["t1", "t1"]);

    const pl = createPlaylist("u1", { name: "Mix" }, db);
    assert.throws(
      () => updatePlaylist("u1", pl.id, "PUT", { description: "x" }, db),
      ValidationError,
    );
    const patched = updatePlaylist(
      "u1",
      pl.id,
      "PATCH",
      { description: "Desc", isShared: true },
      db,
    );
    assert.equal(patched.description, "Desc");
    assert.equal(patched.is_shared, 1);

    addTrackToPlaylist("u1", pl.id, { trackId: "t1" }, { db, promoteTrack });
    addTrackToPlaylist("u1", pl.id, { trackId: "t2" }, { db, promoteTrack });
    assert.throws(
      () => reorderPlaylist("u1", pl.id, ["t1"], db),
      ValidationError,
    );
    assert.deepEqual(reorderPlaylist("u1", pl.id, ["t2", "t1"], db), {
      reordered: true,
    });

    const covers = buildPlaylistCovers(null, [
      { album_id: "a1", album_cover: "c1" },
      { album_id: "a1", album_cover: "c1-dup" },
      { album_id: "a2", album_cover: "c2" },
      { album_id: "a3", album_cover: "c3" },
      { album_id: "a4", album_cover: "c4" },
      { album_id: "a5", album_cover: "c5" },
    ]);
    assert.deepEqual(covers, ["c1", "c2", "c3", "c4"]);
  });

  it("userService: picks unused color and enforces 32-char name limit", () => {
    const db = createSeededDb();
    assert.throws(() => createUser({ name: "" }, db), ValidationError);
    assert.throws(
      () => createUser({ name: "a".repeat(33) }, db),
      ValidationError,
    );
    const user = createUser({ name: "Ana" }, db);
    assert.notEqual(user.color, PROFILE_COLORS[0]);
    assert.ok(PROFILE_COLORS.includes(user.color));
  });
});
