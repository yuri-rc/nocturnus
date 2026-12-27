import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../database/migrations/001_initial_schema.js";
import { migration005 } from "../database/migrations/005_add_track_artist_name.js";
import { migration007 } from "../database/migrations/007_plays_telemetry_and_dedup.js";
import { migration011 } from "../database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration012 } from "../database/migrations/012_weekly_discovery.js";
import { migration013 } from "../database/migrations/013_tracks_disc_number.js";
import { migration015 } from "../database/migrations/015_personal_library.js";
import {
  countFavoriteArtists,
  countPersonalLibraryArtists,
  countRecentPlays,
  deleteBlockedArtistFromWeeklyDiscoveryInDb,
  getWeeklySlotCounts,
  markWeeklySlotFailed,
  markWeeklySlotReady,
  saveWeeklyDiscoveryAndSlots,
  setWeeklySlotJobId,
  updateWeeklyCounters,
} from "./weeklyDiscoveryRepository.js";
import { getCurrentIsoWeekKeyBRT } from "../../core/services/weeklyDiscoveryHelpers.js";

function createTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(migration001.up);
  migration005.up(db);
  migration007.up(db);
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

describe("weeklyDiscoveryRepository & BRT week key (:memory:)", () => {
  it("computes ISO week key strictly in America/Sao_Paulo", () => {
    // Domingo 23:30 BRT = Segunda 02:30 UTC (ainda semana anterior em BRT)
    assert.equal(
      getCurrentIsoWeekKeyBRT(new Date("2026-01-05T02:30:00Z")),
      "2026-W01",
    );
    // Segunda 00:00 BRT = Segunda 03:00 UTC (vira semana em BRT)
    assert.equal(
      getCurrentIsoWeekKeyBRT(new Date("2026-01-05T03:00:00Z")),
      "2026-W02",
    );
  });

  it("counts minimum activity signals (plays, favorites, saved library)", () => {
    const { db, now } = createTestDb();
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES ('a1', 'A1', 'library', ?), ('a2', 'A2', 'library', ?)",
    ).run(now, now);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES ('al1', 'a1', 'Al1', '/m/1', 'library', ?), ('al2', 'a2', 'Al2', '/m/2', 'library', ?)",
    ).run(now, now);
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, track_number, duration, origin, created_at) VALUES ('t1', 'al1', 'T1', '/m/1/1.flac', 1, 200, 'library', ?), ('t2', 'al2', 'T2', '/m/2/1.flac', 1, 200, 'library', ?)",
    ).run(now, now);

    db.prepare(
      "INSERT INTO plays (id, user_id, track_id, track_title, artist_name, album_title, started_at, played_at) VALUES ('p1', 'u1', 't1', 'T1', 'A1', 'Al1', ?, ?)",
    ).run(now - 200, now - 10);
    db.prepare(
      "INSERT INTO favorites (user_id, track_id, created_at) VALUES ('u1', 't1', ?), ('u1', 't2', ?)",
    ).run(now, now);
    db.prepare(
      "INSERT INTO user_saved_artists (user_id, artist_id, created_at) VALUES ('u1', 'a1', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO user_saved_albums (user_id, album_id, created_at) VALUES ('u1', 'al2', ?)",
    ).run(now);

    assert.equal(countRecentPlays("u1", now - 60, db), 1);
    assert.equal(countFavoriteArtists("u1", db), 2);
    assert.equal(countPersonalLibraryArtists("u1", db), 2);
  });

  it("saves slots, updates counters, and removes blocked artist cancelling pending job", () => {
    const { db, now } = createTestDb();
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES ('a1', 'A1', 'library', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES ('al1', 'a1', 'Al1', '/m/1', 'library', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, track_number, duration, origin, created_at) VALUES ('t1', 'al1', 'T1', '/m/1/1.flac', 1, 200, 'library', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO jobs (id, user_id, type, status, payload, created_at) VALUES ('j-blk', 'u1', 'radio', 'pending', '{}', ?)",
    ).run(now);

    const { pendingSlots } = saveWeeklyDiscoveryAndSlots(
      {
        discoveryId: "wd1",
        existing: false,
        userId: "u1",
        weekKey: "2026-W02",
        contextKey: "discover_weekly",
        seedNamesJson: '["Seed"]',
        ordered: [
          {
            trackId: "t1",
            artistName: "A1",
            artistNameNorm: "a1",
            title: "T1",
            trackKey: "a1::t1",
          },
          {
            artistName: "Blocked",
            artistNameNorm: "blocked",
            title: "B1",
            trackKey: "blocked::b1",
          },
          {
            artistName: "Other",
            artistNameNorm: "other",
            title: "O1",
            trackKey: "other::o1",
          },
        ],
        now,
      },
      db,
    );
    assert.equal(pendingSlots.length, 2);
    setWeeklySlotJobId("wd1", 1, "j-blk", db);
    markWeeklySlotFailed("wd1", 2, db);
    markWeeklySlotReady("wd1", 0, "t1", db);

    const removed = deleteBlockedArtistFromWeeklyDiscoveryInDb(
      "u1",
      "blocked",
      now + 5,
      db,
    );
    assert.equal(removed.discoveryId, "wd1");
    assert.equal(removed.removedCount, 1);

    const jobRow = db
      .prepare("SELECT status, error_message FROM jobs WHERE id = 'j-blk'")
      .get() as { status: string; error_message: string };
    assert.equal(jobRow.status, "failed");
    assert.equal(jobRow.error_message, "Artist blocked by user");

    const counts = getWeeklySlotCounts("wd1", db);
    assert.equal(counts.total, 2);
    assert.equal(counts.ready_cnt, 1);
    assert.equal(counts.failed_cnt, 1);
    updateWeeklyCounters("wd1", 2, 1, 1, "ready", now + 10, db);
  });
});
