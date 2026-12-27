import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migration001 } from "../../infrastructure/database/migrations/001_initial_schema.js";
import { migration002 } from "../../infrastructure/database/migrations/002_fix_file_path_nullable.js";
import { migration005 } from "../../infrastructure/database/migrations/005_add_track_artist_name.js";
import { migration011 } from "../../infrastructure/database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration013 } from "../../infrastructure/database/migrations/013_tracks_disc_number.js";
import { isCrossScriptArtistMatch } from "./audioVerificationMatcher.js";
import { verifyDownloadedAudio } from "./audioVerificationService.js";
import { runCleanup } from "./libraryCleanupService.js";

function createTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(migration001.up);
  db.exec(migration002.up);
  migration005.up(db);
  migration011.up(db);
  migration013.up(db);
  return db;
}

describe("libraryCleanupService (SPEC-55)", () => {
  it("cleans stale unpinned & radio-only tracks while preserving favorites, user playlists, and recent tracks", () => {
    const db = createTestDb();
    const now = 1_700_000_000;
    const stale = now - 60 * 86400;
    const recent = now - 2 * 86400;

    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'User 1', ?)",
    ).run(stale);
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES ('ar1', 'Artist 1', 'library', ?)",
    ).run(stale);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES ('al1', 'ar1', 'Album 1', '/m/1', 'library', ?)",
    ).run(stale);

    const insertTrack = db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, origin, created_at, last_played_at) VALUES (?, 'al1', ?, ?, 'library', ?, ?)",
    );
    insertTrack.run("t-stale", "Stale Unpinned", "/m/stale.mp3", stale, null);
    insertTrack.run("t-fav", "Stale Favorite", "/m/fav.mp3", stale, stale);
    insertTrack.run("t-pl", "Stale User Playlist", "/m/pl.mp3", stale, stale);
    insertTrack.run("t-radio", "Stale Radio Only", "/m/radio.mp3", stale, stale);
    insertTrack.run("t-recent", "Recent Track", "/m/recent.mp3", stale, recent);

    db.prepare(
      "INSERT INTO favorites (user_id, track_id, created_at) VALUES ('u1', 't-fav', ?)",
    ).run(stale);

    db.prepare(
      "INSERT INTO playlists (id, user_id, name, is_radio, created_at) VALUES ('p-user', 'u1', 'My Mix', 0, ?)",
    ).run(stale);
    db.prepare(
      "INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES ('p-user', 't-pl', 1, ?)",
    ).run(stale);

    db.prepare(
      "INSERT INTO playlists (id, user_id, name, is_radio, created_at) VALUES ('p-radio', 'u1', 'Radio Mix', 1, ?)",
    ).run(stale);
    db.prepare(
      "INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES ('p-radio', 't-radio', 1, ?)",
    ).run(stale);

    const deletedPaths: string[] = [];
    const cleaned = runCleanup({
      db,
      cleanupDays: 30,
      now: () => now,
      fileExists: () => true,
      deleteFile: (p) => {
        deletedPaths.push(p);
      },
    });

    assert.equal(cleaned, 2);
    assert.deepEqual(deletedPaths.sort(), ["/m/radio.mp3", "/m/stale.mp3"]);

    const rows = db
      .prepare("SELECT id, file_path FROM tracks ORDER BY id")
      .all() as Array<{ id: string; file_path: string | null }>;
    assert.deepEqual(rows, [
      { id: "t-fav", file_path: "/m/fav.mp3" },
      { id: "t-pl", file_path: "/m/pl.mp3" },
      { id: "t-radio", file_path: null },
      { id: "t-recent", file_path: "/m/recent.mp3" },
      { id: "t-stale", file_path: null },
    ]);
  });
});

describe("audioVerificationMatcher & recording ID match (SPEC-55)", () => {
  it("isCrossScriptArtistMatch matches CJK/Hangul vs Latin when artist, duration, and score >= 0.9", () => {
    assert.equal(
      isCrossScriptArtistMatch(
        { title: "Spring Day", artist: "BTS", duration: 274 },
        ["Spring Day"],
        { title: "봄날", artists: ["BTS"] },
        275,
        0.95,
      ),
      true,
    );
    assert.equal(
      isCrossScriptArtistMatch(
        { title: "Spring Day", artist: "BTS", duration: 274 },
        ["Spring Day"],
        { title: "봄날", artists: ["BTS"] },
        275,
        0.85,
      ),
      false,
    );
    assert.equal(
      isCrossScriptArtistMatch(
        { title: "Spring Day", artist: "BTS", duration: 274 },
        ["Spring Day"],
        { title: "봄날", artists: ["Other Artist"] },
        275,
        0.95,
      ),
      false,
    );
  });

  it("verifyDownloadedAudio returns musicbrainz_recording_id_match when recording ID matches", async () => {
    const result = await verifyDownloadedAudio(
      "/tmp/fake.m4a",
      {
        title: "Expected Title",
        artist: "Some Artist",
        recordingIds: ["mbid-123"],
      },
      {
        enabled: true,
        apiKey: "test-key",
        minScore: 0.85,
        timeoutMs: 5000,
        extractFingerprint: async () => ({ duration: 200, fingerprint: "fp" }),
        lookupCandidates: async () => [
          {
            score: 0.91,
            recordings: [
              {
                id: "mbid-123",
                title: "Completely Different Label",
                artists: ["Another Credit"],
              },
            ],
          },
        ],
      },
    );

    assert.equal(result.verdict, "verified");
    assert.equal(result.reason, "musicbrainz_recording_id_match");
  });
});
