import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../../infrastructure/database/migrations/001_initial_schema.js";
import { migration002 } from "../../infrastructure/database/migrations/002_fix_file_path_nullable.js";
import { migration005 } from "../../infrastructure/database/migrations/005_add_track_artist_name.js";
import { migration010 } from "../../infrastructure/database/migrations/010_releases.js";
import { migration011 } from "../../infrastructure/database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration013 } from "../../infrastructure/database/migrations/013_tracks_disc_number.js";
import { migration015 } from "../../infrastructure/database/migrations/015_personal_library.js";
import { migration016 } from "../../infrastructure/database/migrations/016_artist_external_ids_last_checked.js";
import { migration017 } from "../../infrastructure/database/migrations/017_persistent_external_catalog.js";
import { insertReleaseWithTracks } from "../../infrastructure/repositories/releaseSyncRepository.js";
import type { ReleaseProvider } from "../contracts/releaseProvider.js";
import {
  isoDateDaysAgo,
  normalizeReleaseTitle,
  purgeExpiredReleases,
  reconcileReleaseAfterTrackDownload,
  reconcileReleasesWithLibrary,
  syncSingleArtistReleases,
} from "./releaseSyncService.js";

function createTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(migration001.up);
  db.exec(migration002.up);
  migration005.up(db);
  db.exec(migration010.up);
  migration011.up(db);
  migration013.up(db);
  migration015.up(db);
  migration016.up(db);
  migration017.up(db);
  return db;
}

describe("releaseSyncService (SPEC-55)", () => {
  it("normalizeReleaseTitle strips editions, brackets, diacritics, and punctuation", () => {
    assert.equal(
      normalizeReleaseTitle("Álbum Épico (Deluxe Edition)"),
      "album epico",
    );
    assert.equal(
      normalizeReleaseTitle("Dark Side [Remastered 2024]"),
      "dark side",
    );
    assert.equal(
      normalizeReleaseTitle("Live at Rome: Part I (Bonus Track)"),
      "live at rome part i",
    );
  });

  it("purgeExpiredReleases deletes old non-downloading releases and keeps downloading or recent ones", () => {
    const db = createTestDb();
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES ('ar-1', 'Artist 1', 'library', ?)",
    ).run(now);

    const oldDate = isoDateDaysAgo(400);
    const recentDate = isoDateDaysAgo(5);

    db.prepare(
      `INSERT INTO releases (id, artist_id, provider, external_id, title, normalized_title, release_type, release_date, track_count, status, detected_at, updated_at)
       VALUES
         ('rel-old-new', 'ar-1', 'deezer', 'e1', 'Old New', 'old new', 'album', ?, 1, 'new', ?, ?),
         ('rel-old-dl', 'ar-1', 'deezer', 'e2', 'Old Downloading', 'old downloading', 'album', ?, 1, 'downloading', ?, ?),
         ('rel-recent', 'ar-1', 'deezer', 'e3', 'Recent', 'recent', 'album', ?, 1, 'new', ?, ?)`,
    ).run(oldDate, now, now, oldDate, now, now, recentDate, now, now);

    const purged = purgeExpiredReleases(db, 30);
    assert.equal(purged, 1);

    const remaining = db
      .prepare("SELECT id FROM releases ORDER BY id")
      .all() as Array<{ id: string }>;
    assert.deepEqual(
      remaining.map((r) => r.id),
      ["rel-old-dl", "rel-recent"],
    );
  });

  it("reconcileReleasesWithLibrary skips releases with active jobs and marks matching downloaded albums", () => {
    const db = createTestDb();
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES ('ar-1', 'Band A', 'library', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES ('al-1', 'ar-1', 'Echoes (Deluxe)', '/m/a', 'library', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, origin, created_at) VALUES ('tr-1', 'al-1', 'Intro', '/m/a/1.mp3', 'library', ?)",
    ).run(now);

    const today = isoDateDaysAgo(0);
    db.prepare(
      `INSERT INTO releases (id, artist_id, provider, external_id, title, normalized_title, release_type, release_date, track_count, status, detected_at, updated_at)
       VALUES
         ('rel-active', 'ar-1', 'deezer', 'e1', 'Echoes', 'echoes', 'album', ?, 1, 'downloading', ?, ?),
         ('rel-ready', 'ar-1', 'deezer', 'e2', 'Echoes', 'echoes', 'album', ?, 1, 'new', ?, ?)`,
    ).run(today, now, now, today, now, now);

    db.prepare(
      `INSERT INTO jobs (id, user_id, type, status, payload, created_at)
       VALUES ('job-1', 'IIOBkClq89zH', 'download', 'running', ?, ?)`,
    ).run(JSON.stringify({ releaseId: "rel-active" }), now);

    const reconciled = reconcileReleasesWithLibrary(db);
    assert.equal(reconciled, 1);

    const rActive = db
      .prepare("SELECT status, downloaded_album_id FROM releases WHERE id = 'rel-active'")
      .get() as any;
    const rReady = db
      .prepare("SELECT status, downloaded_album_id FROM releases WHERE id = 'rel-ready'")
      .get() as any;

    assert.equal(rActive.status, "downloading");
    assert.equal(rActive.downloaded_album_id, null);
    assert.equal(rReady.status, "downloaded");
    assert.equal(rReady.downloaded_album_id, "al-1");
  });

  it("reconcileReleaseAfterTrackDownload waits for sibling jobs and marks downloaded once complete", () => {
    const db = createTestDb();
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES ('ar-1', 'Band B', 'library', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES ('al-1', 'ar-1', 'Signal', '/m/b', 'library', ?)",
    ).run(now);
    db.prepare(
      `INSERT INTO tracks (id, album_id, title, file_path, origin, created_at)
       VALUES
         ('tr-1', 'al-1', 'One', '/m/b/1.mp3', 'library', ?),
         ('tr-2', 'al-1', 'Two', '/m/b/2.mp3', 'library', ?)`,
    ).run(now, now);

    const today = isoDateDaysAgo(0);
    db.prepare(
      `INSERT INTO releases (id, artist_id, provider, external_id, title, normalized_title, release_type, release_date, track_count, status, detected_at, updated_at)
       VALUES ('rel-1', 'ar-1', 'deezer', 'e1', 'Signal', 'signal', 'ep', ?, 2, 'downloading', ?, ?)`,
    ).run(today, now, now);

    db.prepare(
      `INSERT INTO jobs (id, user_id, type, status, payload, created_at)
       VALUES
         ('job-1', 'IIOBkClq89zH', 'download', 'running', ?, ?),
         ('job-2', 'IIOBkClq89zH', 'download', 'pending', ?, ?)`,
    ).run(
      JSON.stringify({ releaseId: "rel-1" }),
      now,
      JSON.stringify({ releaseId: "rel-1" }),
      now,
    );

    // Still has job-2 pending
    reconcileReleaseAfterTrackDownload(db, "rel-1", "al-1", "job-1");
    assert.equal(
      (db.prepare("SELECT status FROM releases WHERE id = 'rel-1'").get() as any).status,
      "downloading",
    );

    // Complete job-2 and reconcile
    db.prepare("UPDATE jobs SET status = 'completed' WHERE id = 'job-2'").run();
    reconcileReleaseAfterTrackDownload(db, "rel-1", "al-1", "job-1");
    const rel = db
      .prepare("SELECT status, downloaded_album_id FROM releases WHERE id = 'rel-1'")
      .get() as any;
    assert.equal(rel.status, "downloaded");
    assert.equal(rel.downloaded_album_id, "al-1");
  });

  it("insertReleaseWithTracks and syncSingleArtistReleases persist atomically, deduplicate, and skip owned albums", async () => {
    const db = createTestDb();
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES ('ar-1', 'Synth Band', 'library', ?)",
    ).run(now);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES ('al-owned', 'ar-1', 'Already Owned (Deluxe)', '/m/s', 'library', ?)",
    ).run(now);

    const today = isoDateDaysAgo(1);
    // Pre-insert one existing release so it gets deduplicated
    insertReleaseWithTracks(db, {
      artistId: "ar-1",
      provider: "mock",
      release: {
        externalId: "rel-dup",
        title: "Existing Release",
        normalizedTitle: "existing release",
        releaseType: "single",
        releaseDate: today,
      },
      tracks: [{ trackNumber: 1, title: "Dup Track" }],
    });

    const mockProvider: ReleaseProvider = {
      name: "mock",
      resolveArtist: async () => ({
        externalId: "ext-ar-1",
        name: "Synth Band",
      }),
      getArtistRecentReleases: async () => [
        {
          externalId: "rel-dup",
          title: "Existing Release",
          releaseType: "single",
          releaseDate: today,
          trackCount: 1,
        },
        {
          externalId: "rel-owned",
          title: "Already Owned",
          releaseType: "album",
          releaseDate: today,
          trackCount: 1,
        },
        {
          externalId: "rel-new",
          title: "Brand New EP",
          releaseType: "ep",
          releaseDate: today,
          trackCount: 2,
        },
      ],
      getReleaseTracks: async (id) => {
        if (id === "rel-new") {
          return [
            { trackNumber: 1, title: "Track A", duration: 180 },
            { trackNumber: 2, title: "Track B", duration: 200 },
          ];
        }
        return [];
      },
    };

    const result = await syncSingleArtistReleases(db, "ar-1", {
      provider: mockProvider,
      sleep: async () => {},
      windowCutoffIso: isoDateDaysAgo(30),
    });

    assert.equal(result.provider, "mock");
    assert.equal(result.insertedReleases, 1);

    const releases = db
      .prepare("SELECT external_id, track_count FROM releases ORDER BY external_id")
      .all() as Array<{ external_id: string; track_count: number }>;
    assert.deepEqual(releases, [
      { external_id: "rel-dup", track_count: 1 },
      { external_id: "rel-new", track_count: 2 },
    ]);

    const newTracksCount = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM release_tracks rt
           JOIN releases r ON r.id = rt.release_id
           WHERE r.external_id = 'rel-new'`,
        )
        .get() as { cnt: number }
    ).cnt;
    assert.equal(newTracksCount, 2);
  });
});
