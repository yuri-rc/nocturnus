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
  createDevice,
  deleteUserDevice,
  findUserDeviceById,
  listUserDevices,
  updateDevice,
} from "./deviceRepository.js";
import {
  deleteFavorite,
  insertFavorite,
  listUserFavorites,
} from "./favoriteRepository.js";
import {
  addTrackToPlaylist,
  createPlaylist,
  listPlaylistTracks,
  listVisiblePlaylists,
  reorderPlaylistTracks,
} from "./playlistRepository.js";
import {
  createUser,
  deleteUser,
  findUserById,
  listUsers,
  updateUser,
} from "./userRepository.js";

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

describe("user library repositories (:memory:)", () => {
  it("favoriteRepository: uses catalog_albums.cover_url fallback, enforces UNIQUE, and deletes", () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
    ).run();
    db.prepare(
      "INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'Artist 1', 100)",
    ).run();
    db.prepare(
      `INSERT INTO catalog_albums
       (external_id, artist_external_id, artist_name, title, title_norm, cover_url, fetched_at)
       VALUES ('ext-al-1', 'ext-ar-1', 'Artist 1', 'Album 1', 'album 1', 'https://cdn/cover.jpg', 100)`,
    ).run();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, external_id, cover_path, created_at) VALUES ('al1', 'ar1', 'Album 1', '/f/al1', 'ext-al-1', NULL, 100)",
    ).run();
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, duration, file_path, created_at) VALUES ('t1', 'al1', 'Track 1', 180, NULL, 100)",
    ).run();

    insertFavorite("u1", "t1", 200, db);
    const favs = listUserFavorites("u1", db);
    assert.equal(favs.length, 1);
    assert.equal(favs[0].cover_path, "https://cdn/cover.jpg");
    assert.equal(favs[0].album_cover, "https://cdn/cover.jpg");

    assert.throws(() => insertFavorite("u1", "t1", 201, db), /UNIQUE/);
    assert.equal(deleteFavorite("u1", "t1", db), true);
    assert.equal(deleteFavorite("u1", "t1", db), false);
  });

  it("playlistRepository: visibility, catalog_albums.cover_url, and atomic reorder", () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100), ('u2', 'Ana', 101)",
    ).run();
    db.prepare(
      "INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'Artist 1', 100)",
    ).run();
    db.prepare(
      `INSERT INTO catalog_albums
       (external_id, artist_external_id, artist_name, title, title_norm, cover_url, fetched_at)
       VALUES ('ext-al-1', 'ext-ar-1', 'Artist 1', 'Album 1', 'album 1', 'https://cdn/pl-cover.jpg', 100)`,
    ).run();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, external_id, cover_path, created_at) VALUES ('al1', 'ar1', 'Album 1', '/f/al1', 'ext-al-1', NULL, 100)",
    ).run();
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, duration, created_at) VALUES ('t1', 'al1', 'One', 100, 100), ('t2', 'al1', 'Two', 200, 100)",
    ).run();

    createPlaylist(
      { id: "p1", userId: "u1", name: "Mine", description: null, coverPath: null, createdAt: 10 },
      db,
    );
    db.prepare(
      "INSERT INTO playlists (id, user_id, name, is_shared, is_radio, created_at) VALUES ('p2', 'u2', 'Shared', 1, 0, 20)",
    ).run();
    db.prepare(
      "INSERT INTO playlists (id, user_id, name, is_shared, is_radio, created_at) VALUES ('p3', 'u1', 'Radio', 0, 1, 30)",
    ).run();
    db.prepare(
      "INSERT INTO playlists (id, user_id, name, is_shared, is_radio, created_at) VALUES ('p4', 'u2', 'Private', 0, 0, 40)",
    ).run();

    const visible = listVisiblePlaylists("u1", db);
    assert.deepEqual(
      visible.map((p) => p.id),
      ["p2", "p1"],
    );

    addTrackToPlaylist("p1", "t1", 0, 100, db);
    addTrackToPlaylist("p1", "t2", 1, 101, db);
    reorderPlaylistTracks("p1", ["t2", "t1"], db);

    const tracks = listPlaylistTracks("p1", db);
    assert.deepEqual(
      tracks.map((t) => t.id),
      ["t2", "t1"],
    );
    assert.equal(tracks[0].cover_path, "https://cdn/pl-cover.jpg");
  });

  it("userRepository & deviceRepository: CRUD and user_id isolation", () => {
    const db = createTestDb();
    createUser(
      { id: "u1", name: "Yuri", avatarUrl: null, color: "#521A41", createdAt: 100 },
      db,
    );
    createUser(
      { id: "u2", name: "Ana", avatarUrl: null, color: "#2B4C7E", createdAt: 101 },
      db,
    );
    assert.ok(listUsers(db).length >= 2);
    assert.ok(listUsers(db).some((u) => u.id === "u1"));
    assert.ok(listUsers(db).some((u) => u.id === "u2"));
    assert.equal(updateUser("u1", { name: "Yuri RC" }, db).name, "Yuri RC");
    assert.equal(findUserById("u1", db).name, "Yuri RC");

    createDevice(
      { id: "d1", userId: "u1", name: "Desktop", type: "desktop", lastSeenAt: 100, isActive: 1 },
      db,
    );
    assert.equal(findUserDeviceById("d1", "u2", db), null);
    assert.equal(listUserDevices("u1", db).length, 1);
    assert.equal(listUserDevices("u2", db).length, 0);
    assert.equal(
      updateDevice("d1", { isActive: 0, lastSeenAt: 200 }, db).is_active,
      0,
    );
    assert.equal(deleteUserDevice("d1", "u2", db), false);
    assert.equal(deleteUserDevice("d1", "u1", db), true);
    assert.equal(deleteUser("u2", db), true);
  });
});
