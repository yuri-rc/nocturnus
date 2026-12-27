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
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../errors/domainErrors.js";
import {
  enrichHistoryItems,
  recordPlay,
  recordPlayBatch,
  resolvePlayedAt,
} from "./homeService.js";
import { enrichExternalResults } from "./searchEnrichmentService.js";
import { upsertTrackJob } from "./trackDownloadEnqueueService.js";
import { enqueueTrackDownload, prepareTrackStream } from "./trackService.js";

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

describe("homeService, trackService & searchEnrichmentService", () => {
  it("homeService validates itemType, batch limit, resolvePlayedAt and enriches cards", () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
    ).run();
    db.prepare("INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'Artist A', 100)").run();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, created_at) VALUES ('al1', 'ar1', 'A1', '/f/al1', 100), ('al2', 'ar1', 'A2', '/f/al2', 100)",
    ).run();
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, created_at) VALUES ('t1', 'al1', 'T1', '/m/1.flac', 100), ('t2', 'al2', 'T2', '/m/2.flac', 100)",
    ).run();
    db.prepare(
      "INSERT INTO playlists (id, name, user_id, created_at) VALUES ('p1', 'Mix', 'u1', 100)",
    ).run();
    db.prepare(
      "INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES ('p1', 't1', 0, 100), ('p1', 't2', 1, 100)",
    ).run();

    assert.throws(
      () => recordPlay("u1", { itemType: "invalid", itemId: "x", trackId: "t1" }, db),
      ValidationError,
    );
    assert.throws(
      () => recordPlayBatch("u1", { records: new Array(201).fill({}) }, db),
      ValidationError,
    );

    const now = Math.floor(Date.now() / 1000);
    assert.equal(resolvePlayedAt(12345.6), 12346);
    assert.ok(resolvePlayedAt(now + 999999) <= now + 5);

    const cards = enrichHistoryItems(db, [
      { item_type: "album", item_id: "al1", play_count: 3, last_played_at: 10 },
      { item_type: "playlist", item_id: "p1", play_count: 2, last_played_at: 20 },
      { item_type: "artist", item_id: "ar1", play_count: 1, last_played_at: 30 },
    ]);
    assert.equal(cards.length, 3);
    assert.equal(cards[0].coverPath, "/covers/album/al1");
    assert.deepEqual(cards[1].covers, ["/covers/album/al1", "/covers/album/al2"]);
    assert.equal(cards[2].type, "artist");
  });

  it("trackService handles alreadyDownloaded, deduplicated, TRACK_NOT_FOUND and TRACK_NOT_DOWNLOADED", async () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
    ).run();
    db.prepare("INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'Artist A', 100)").run();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, created_at) VALUES ('al1', 'ar1', 'Album A', '/f/al1', 100)",
    ).run();
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, created_at) VALUES ('t1', 'al1', 'Done', '/m/1.flac', 100), ('t2', 'al1', 'Pending', NULL, 100), ('t3', 'al1', 'To Queue', NULL, 100)",
    ).run();
    db.prepare(
      `INSERT INTO jobs (id, user_id, type, payload, status, created_at) VALUES
       ('j1', 'u1', 'download', '{"type":"track","targetTrackId":"t2"}', 'running', 100)`,
    ).run();

    const already = enqueueTrackDownload("u1", "t1", db);
    assert.equal(already.statusCode, 200);
    assert.equal(already.body.alreadyDownloaded, true);

    const dedup = enqueueTrackDownload("u1", "t2", db);
    assert.equal(dedup.statusCode, 200);
    assert.equal(dedup.body.deduplicated, true);
    assert.equal(dedup.body.status, "downloading");

    const queued = enqueueTrackDownload("u1", "t3", db);
    assert.equal(queued.statusCode, 201);
    assert.equal(queued.body.status, "queued");
    assert.ok(queued.body.job?.id);
    const persistedJob = db
      .prepare("SELECT * FROM jobs WHERE id = ?")
      .get(queued.body.job.id) as { id: string; status: string; payload: string } | undefined;
    assert.ok(persistedJob);
    assert.equal(persistedJob.status, "pending");
    assert.equal(JSON.parse(persistedJob.payload).targetTrackId, "t3");

    await assert.rejects(
      () => prepareTrackStream("missing", undefined, db),
      (err: unknown) =>
        err instanceof NotFoundError && err.payload?.error === "TRACK_NOT_FOUND",
    );
    await assert.rejects(
      () => prepareTrackStream("t2", undefined, db),
      (err: unknown) =>
        err instanceof ConflictError &&
        err.payload?.error === "TRACK_NOT_DOWNLOADED",
    );
  });

  it("upsertTrackJob creates, deduplicates active jobs, and reactivates failed jobs in injected db", () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
    ).run();

    const created = upsertTrackJob(
      "u1",
      { artist: "Artist A", title: "Track X", isrc: "ISRC-X" },
      { targetTrackId: "tx", targetAlbumId: "ax" },
      db,
    );
    assert.ok(created?.id);
    assert.equal(created.status, "pending");
    assert.equal(created.retry_count, 0);

    const deduped = upsertTrackJob(
      "u1",
      { artist: "Artist A", title: "Track X", isrc: "ISRC-X" },
      { targetTrackId: "tx", targetAlbumId: "ax" },
      db,
    );
    assert.equal(deduped.id, created.id);
    const totalAfterDedup = (
      db.prepare("SELECT COUNT(*) AS c FROM jobs").get() as { c: number }
    ).c;
    assert.equal(totalAfterDedup, 1);

    db.prepare(
      "UPDATE jobs SET status = 'failed', error_message = 'boom' WHERE id = ?",
    ).run(created.id);

    const reactivated = upsertTrackJob(
      "u1",
      { artist: "Artist A", title: "Track X", isrc: "ISRC-X" },
      { targetTrackId: "tx", sourceUrl: "https://example.invalid/x" },
      db,
    );
    assert.equal(reactivated.id, created.id);
    assert.equal(reactivated.status, "pending");
    assert.equal(reactivated.retry_count, 1);
    assert.equal(reactivated.error_message, null);
    const mergedPayload = JSON.parse(reactivated.payload);
    assert.equal(mergedPayload.targetAlbumId, "ax");
    assert.equal(mergedPayload.sourceUrl, "https://example.invalid/x");
  });

  it("searchEnrichmentService prioritizes downloading > queued > downloaded", () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
    ).run();
    db.prepare("INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'Artist A', 100)").run();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, created_at) VALUES ('al1', 'ar1', 'Album A', '/f/al1', 100)",
    ).run();
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, isrc, created_at) VALUES ('t1', 'al1', 'Track 1', '/m/1.flac', 'ISRC1', 100)",
    ).run();
    db.prepare(
      `INSERT INTO jobs (id, user_id, type, payload, status, created_at) VALUES
       ('j1', 'u1', 'download', '{"query":{"artist":"Artist A","title":"Track 1","isrc":"ISRC1"}}', 'pending', 100),
       ('j2', 'u1', 'download', '{"query":{"artist":"Artist A","title":"Track 1","isrc":"ISRC1"}}', 'running', 200),
       ('j3', 'u1', 'download', '{"query":{"artist":"Artist B","title":"Track 2"}}', 'pending', 300)`,
    ).run();

    const result = enrichExternalResults(
      db,
      [{ artist: "Artist A", title: "Album A", totalTracks: 1 }],
      [
        { artist: "Artist A", title: "Track 1", isrc: "ISRC1" },
        { artist: "Artist B", title: "Track 2" },
      ],
    );

    assert.equal(result.albums[0].downloadStatus, "downloaded");
    assert.equal(result.tracks[0].downloadStatus, "downloading");
    assert.equal(result.tracks[1].downloadStatus, "queued");
  });
});
