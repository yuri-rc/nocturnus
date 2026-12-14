import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../../infrastructure/database/migrations/001_initial_schema.js";
import { migration011 } from "../../infrastructure/database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration015 } from "../../infrastructure/database/migrations/015_personal_library.js";
import {
  saveAlbumForUser,
  unsaveAlbumForUser,
  isAlbumSaved,
  followArtistForUser,
  unfollowArtistForUser,
  isArtistFollowed,
  getSavedAlbumIdsForUser,
  getFollowedArtistIdsForUser,
} from "./personalLibraryService.js";

function createTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(migration001.up);
  migration011.up(db);
  migration015.up(db);

  const now = Math.floor(Date.now() / 1000);
  db.prepare("INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)").run("user-a", "Alice", now);
  db.prepare("INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)").run("user-b", "Bob", now);

  db.prepare("INSERT INTO artists (id, name, origin, created_at) VALUES (?, ?, ?, ?)").run("ar-1", "Artist One", "library", now);
  db.prepare("INSERT INTO artists (id, name, origin, created_at) VALUES (?, ?, ?, ?)").run("ar-radio", "Radio Artist", "radio", now);

  db.prepare(
    "INSERT INTO albums (id, artist_id, title, folder_path, year, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run("al-1", "ar-1", "Album One", "/music/ar-1/al-1", 2024, "library", now);
  db.prepare(
    "INSERT INTO albums (id, artist_id, title, folder_path, year, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run("al-radio", "ar-radio", "Radio Album", "/music/ar-radio/al-radio", 2025, "radio", now);

  db.prepare(
    "INSERT INTO tracks (id, album_id, title, file_path, track_number, duration, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run("tr-radio", "al-radio", "Radio Song", "/music/ar-radio/al-radio/01.flac", 1, 200, "radio", now);

  return db;
}

describe("personalLibraryService (SPEC-37)", () => {
  it("starts completely empty after migration (zero backfill)", () => {
    const db = createTestDb();
    assert.equal(getSavedAlbumIdsForUser("user-a", db).size, 0);
    assert.equal(getFollowedArtistIdsForUser("user-a", db).size, 0);
  });

  it("isolates saved albums and followed artists strictly per profile", () => {
    const db = createTestDb();
    assert.ok(saveAlbumForUser("user-a", "al-1", db));
    assert.ok(followArtistForUser("user-a", "ar-1", db));

    assert.equal(isAlbumSaved("user-a", "al-1", db), true);
    assert.equal(isAlbumSaved("user-b", "al-1", db), false);
    assert.equal(isArtistFollowed("user-a", "ar-1", db), true);
    assert.equal(isArtistFollowed("user-b", "ar-1", db), false);
  });

  it("enforces zero side effects between collections (personal library model)", () => {
    const db = createTestDb();
    saveAlbumForUser("user-a", "al-1", db);
    assert.equal(isArtistFollowed("user-a", "ar-1", db), false);

    followArtistForUser("user-b", "ar-1", db);
    assert.equal(isAlbumSaved("user-b", "al-1", db), false);

    unfollowArtistForUser("user-a", "ar-1", db);
    assert.equal(isAlbumSaved("user-a", "al-1", db), true);
  });

  it("is idempotent on repeated save/unsave and follow/unfollow and handles missing entities", () => {
    const db = createTestDb();
    assert.equal(saveAlbumForUser("user-a", "non-existent", db), null);
    assert.equal(followArtistForUser("user-a", "non-existent", db), null);

    const first = saveAlbumForUser("user-a", "al-1", db);
    const second = saveAlbumForUser("user-a", "al-1", db);
    assert.equal(first?.is_saved, true);
    assert.equal(second?.is_saved, true);

    const rem1 = unsaveAlbumForUser("user-a", "al-1", db);
    const rem2 = unsaveAlbumForUser("user-a", "al-1", db);
    assert.equal(rem1.removed, true);
    assert.equal(rem2.removed, false);
  });

  it("protects radio tracks/albums/artists from GC orphan selection when saved/followed by any user", () => {
    const db = createTestDb();

    const findOrphanRadioTracks = () =>
      db
        .prepare(
          `SELECT t.id
           FROM tracks t
           LEFT JOIN albums al ON al.id = t.album_id
           WHERE t.origin = 'radio'
             AND t.id NOT IN (SELECT track_id FROM artist_radio_tracks WHERE track_id IS NOT NULL)
             AND t.id NOT IN (SELECT track_id FROM favorites)
             AND t.id NOT IN (SELECT track_id FROM playlist_tracks)
             AND (t.album_id IS NULL OR t.album_id NOT IN (SELECT album_id FROM user_saved_albums))
             AND (al.artist_id IS NULL OR al.artist_id NOT IN (SELECT artist_id FROM user_saved_artists))`,
        )
        .all() as Array<{ id: string }>;

    assert.equal(findOrphanRadioTracks().length, 1);

    saveAlbumForUser("user-b", "al-radio", db);
    assert.equal(findOrphanRadioTracks().length, 0);

    unsaveAlbumForUser("user-b", "al-radio", db);
    assert.equal(findOrphanRadioTracks().length, 1);

    followArtistForUser("user-a", "ar-radio", db);
    assert.equal(findOrphanRadioTracks().length, 0);
  });
});
