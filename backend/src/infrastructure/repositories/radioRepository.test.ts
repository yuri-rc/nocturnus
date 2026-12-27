import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../database/migrations/001_initial_schema.js";
import { migration005 } from "../database/migrations/005_add_track_artist_name.js";
import { migration011 } from "../database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration012 } from "../database/migrations/012_weekly_discovery.js";
import { migration013 } from "../database/migrations/013_tracks_disc_number.js";
import { migration015 } from "../database/migrations/015_personal_library.js";
import {
  deleteBlockedArtist,
  getRadioSlotCounts,
  listBlockedArtists,
  markRadioSlotFailed,
  markRadioSlotReady,
  promoteTrackToLibraryInDb,
  removeBlockedArtistFromUserRadios,
  updateRadioCounters,
  upsertBlockedArtist,
} from "./radioRepository.js";
import {
  buildBlockedLookup,
  isArtistBlocked,
  normalizeArtistName,
} from "../../core/services/radioNormalization.js";

function createTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(migration001.up);
  migration005.up(db);
  migration011.up(db);
  db.exec(migration012.up);
  migration013.up(db);
  migration015.up(db);

  const now = 1_700_000_000;
  db.prepare("INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)").run(
    "u1",
    "Yuri",
    now,
  );
  return { db, now };
}

describe("radioRepository (:memory:)", () => {
  it("handles blacklist upsert, lookup, isArtistBlocked and delete", () => {
    const { db, now } = createTestDb();
    const norm = normalizeArtistName("Sigur Rós");
    const row = upsertBlockedArtist(
      "u1",
      norm,
      "Sigur Rós",
      "mbid-1",
      12345,
      now,
      db,
    );
    assert.equal(row.artist_name_norm, norm);
    assert.equal(row.deezer_id, 12345);

    const lookup = buildBlockedLookup(listBlockedArtists("u1", db));
    assert.equal(isArtistBlocked(lookup, "Sigur Ros"), true);
    assert.equal(isArtistBlocked(lookup, "Other", "mbid-1"), true);
    assert.equal(isArtistBlocked(lookup, "Other", null, 12345), true);
    assert.equal(isArtistBlocked(lookup, "Clean Artist"), false);

    assert.equal(deleteBlockedArtist("u1", norm, db), true);
    assert.equal(deleteBlockedArtist("u1", norm, db), false);
    assert.equal(listBlockedArtists("u1", db).length, 0);
  });

  it("promotes radio track, album and artist to library origin", () => {
    const { db, now } = createTestDb();
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES ('a1', 'Artist A', 'radio', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES ('al1', 'a1', 'Album A', '/m/a', 'radio', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, track_number, duration, origin, created_at) VALUES ('t1', 'al1', 'Track 1', '/m/a/1.flac', 1, 200, 'radio', ?)",
    ).run(now);

    promoteTrackToLibraryInDb("t1", db);

    assert.equal(
      (db.prepare("SELECT origin FROM tracks WHERE id = 't1'").get() as any).origin,
      "library",
    );
    assert.equal(
      (db.prepare("SELECT origin FROM albums WHERE id = 'al1'").get() as any).origin,
      "library",
    );
    assert.equal(
      (db.prepare("SELECT origin FROM artists WHERE id = 'a1'").get() as any).origin,
      "library",
    );
  });

  it("tracks radio slot counters and removes blocked artist from user radios", () => {
    const { db, now } = createTestDb();
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES ('seed', 'Seed', 'library', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES ('al1', 'seed', 'Al', '/m/s', 'library', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, track_number, duration, origin, created_at) VALUES ('t1', 'al1', 'T1', '/m/s/1.flac', 1, 180, 'library', ?)",
    ).run(now);
    db.prepare(
      `INSERT INTO artist_radios (id, user_id, artist_id, status, target_count, ready_count, failed_count, generated_at, updated_at)
       VALUES ('r1', 'u1', 'seed', 'generating', 2, 0, 0, ?, ?)`,
    ).run(now, now);
    db.prepare(
      `INSERT INTO artist_radio_tracks (radio_id, position, track_id, job_id, status, artist_name, artist_name_norm, track_title)
       VALUES ('r1', 0, NULL, 'j1', 'pending', 'Band X', 'band x', 'Song 1'),
              ('r1', 1, NULL, 'j2', 'pending', 'Blocked', 'blocked', 'Song 2')`,
    ).run();

    markRadioSlotReady("r1", 0, "t1", db);
    markRadioSlotFailed("r1", 1, db);
    const counts = getRadioSlotCounts("r1", db);
    assert.equal(counts.total, 2);
    assert.equal(counts.ready_cnt, 1);
    assert.equal(counts.failed_cnt, 1);
    assert.equal(counts.pending_cnt, 0);

    updateRadioCounters("r1", 2, 1, 1, "ready", now + 10, db);
    const removed = removeBlockedArtistFromUserRadios("u1", "blocked", db);
    assert.deepEqual(removed.affectedRadioIds, ["r1"]);
    assert.equal(removed.removedCount, 1);
  });
});
