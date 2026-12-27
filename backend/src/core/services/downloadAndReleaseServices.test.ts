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
import { insertJob } from "../../infrastructure/repositories/jobRepository.js";
import {
  listDownloadSessions,
  retryJobsWithLink,
} from "./downloadService.js";
import {
  downloadRelease,
  downloadReleaseTrack,
  getReleaseDetail,
  listReleases,
  markAllReleasesSeen,
} from "./releaseService.js";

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
    "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
  ).run();
  db.prepare(
    "INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'Artist 1', 100)",
  ).run();
  db.prepare(
    "INSERT INTO user_saved_artists (user_id, artist_id, created_at) VALUES ('u1', 'ar1', 100)",
  ).run();
  db.prepare(
    "INSERT INTO albums (id, artist_id, title, folder_path, cover_path, created_at) VALUES ('al1', 'ar1', 'Album 1', '/f/al1', '/covers/al1.jpg', 100)",
  ).run();
  db.prepare(
    "INSERT INTO tracks (id, album_id, title, isrc, file_path, created_at) VALUES ('t1', 'al1', 'Song A', 'ISRC-A', '/music/a.flac', 100)",
  ).run();
  return db;
}

describe("download and release services (:memory:)", () => {
  it("downloadService: groups sessions with status counts and retries jobs with valid URL only", () => {
    const db = createSeededDb();
    const j1 = insertJob(
      "u1",
      "download",
      {
        type: "track",
        query: { artist: "Artist 1", title: "Song A", album: "Album 1" },
      },
      db,
    );
    const j2 = insertJob(
      "u1",
      "download",
      {
        type: "track",
        query: { artist: "Artist 1", title: "Song B", album: "Album 1" },
      },
      db,
    );
    db.prepare("UPDATE jobs SET status = 'failed' WHERE id = ?").run(j2.id);

    const { sessions } = listDownloadSessions(db);
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].albumId, "al1");
    assert.equal(sessions[0].coverPath, "/covers/al1.jpg");
    assert.equal(sessions[0].total, 2);
    assert.equal(sessions[0].pending, 1);
    assert.equal(sessions[0].failed, 1);
    assert.equal(sessions[0].running, 0);
    assert.equal(sessions[0].completed, 0);

    const retried = retryJobsWithLink(
      "u1",
      {
        items: [
          {
            jobId: j2.id,
            sourceUrl: "https://example.com/song-b",
            query: { artist: "Artist 1", title: "Song B", album: "Album 1" },
          },
          {
            sourceUrl: "not-a-url",
            query: { artist: "Artist 1", title: "Ignored" },
          },
        ],
      },
      db,
    );
    assert.equal(retried.jobs.length, 1);
    assert.equal(retried.jobs[0].id, j2.id);
    assert.equal(retried.jobs[0].status, "pending");
    assert.equal(retried.jobs[0].retry_count, 1);
    assert.equal(
      JSON.parse(retried.jobs[0].payload).sourceUrl,
      "https://example.com/song-b",
    );
  });

  it("releaseService: listReleases, markAllReleasesSeen, detail status map, downloadRelease & downloadReleaseTrack", () => {
    const db = createSeededDb();
    const today = new Date().toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO releases
       (id, artist_id, external_id, provider, title, normalized_title, release_type, release_date, track_count, status, detected_at, updated_at)
       VALUES ('rel1', 'ar1', 'ext-r1', 'tidal', 'Album 1', 'album 1', 'album', ?, 2, 'new', 100, 100)`,
    ).run(today);
    db.prepare(
      `INSERT INTO release_tracks
       (id, release_id, track_number, title, artist_name, duration, isrc)
       VALUES ('rt1', 'rel1', 1, 'Song A', 'Artist 1', 180, 'ISRC-A'),
              ('rt2', 'rel1', 2, 'Song B', 'Artist 1', 200, 'ISRC-B')`,
    ).run();

    const list1 = listReleases("u1", { scope: "home" }, db);
    assert.equal(list1.releases.length, 1);
    assert.equal(list1.unseenCount, 1);

    const seenRes = markAllReleasesSeen("u1", db);
    assert.equal(seenRes.updatedCount, 1);
    const list2 = listReleases("u1", { scope: "home" }, db);
    assert.equal(list2.releases.length, 0);
    assert.equal(list2.unseenCount, 0);

    const listWithSeen = listReleases(
      "u1",
      { scope: "home", includeSeen: "true" },
      db,
    );
    assert.equal(listWithSeen.releases.length, 1);

    const detailBefore = getReleaseDetail("u1", "rel1", db);
    assert.equal(detailBefore.tracks[0].downloadStatus, "completed");
    assert.equal(detailBefore.tracks[1].downloadStatus, "idle");

    const dlRelease = downloadRelease("u1", "rel1", db);
    assert.equal(dlRelease.totalTracks, 2);
    assert.equal(dlRelease.skipped, 1);
    assert.equal(dlRelease.jobsCreated, 1);
    assert.equal(dlRelease.status, "downloading");

    const detailAfter = getReleaseDetail("u1", "rel1", db);
    assert.equal(detailAfter.tracks[1].downloadStatus, "pending");

    const dlTrack = downloadReleaseTrack("u1", "rel1", "rt2", db);
    assert.equal(dlTrack.releaseId, "rel1");
    assert.equal(dlTrack.trackId, "rt2");
    assert.equal(dlTrack.status, "pending");
  });
});
