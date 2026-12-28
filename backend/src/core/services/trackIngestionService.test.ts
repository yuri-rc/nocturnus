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
import { DomainEventBus, type DomainEvents } from "../events/eventBus.js";
import type { DownloadAdapter } from "../contracts/download.js";
import type { StorageAdapter } from "../contracts/storage.js";
import type { Job } from "../types/domain.js";
import { processTrackJob, type TrackIngestionDeps } from "./trackIngestionService.js";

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
  db.prepare(
    "INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)",
  ).run("user-a", "Alice", 1000);
  return db;
}

function insertJobRow(db: Database.Database, job: Job): Job {
  db.prepare(
    `INSERT OR REPLACE INTO jobs (id, user_id, type, payload, status, retry_count, error_message, created_at, started_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    job.id,
    job.user_id,
    job.type,
    job.payload,
    job.status,
    job.retry_count,
    job.error_message,
    job.created_at,
    job.started_at,
    job.completed_at,
  );
  return job;
}

function makeJob(
  overrides: Partial<Job> & { payloadObj?: object },
): Job {
  const { payloadObj, ...rest } = overrides;
  return {
    id: rest.id ?? "job-1",
    user_id: rest.user_id ?? "user-a",
    type: rest.type ?? "download",
    payload: rest.payload ?? JSON.stringify(payloadObj ?? {}),
    status: rest.status ?? "running",
    retry_count: rest.retry_count ?? 0,
    error_message: rest.error_message ?? null,
    created_at: rest.created_at ?? 1000,
    started_at: rest.started_at ?? 1000,
    completed_at: rest.completed_at ?? null,
  };
}

function makeBaseDeps(
  db: Database.Database,
  eventBus: DomainEventBus,
  overrides: Partial<TrackIngestionDeps> = {},
) {
  let downloadCalls = 0;
  let saveCalls = 0;

  const downloadAdapter: DownloadAdapter = {
    name: "mock-download",
    async download(req) {
      downloadCalls++;
      return {
        jobId: req.jobId,
        status: "success",
        files: [{ path: "/tmp/mock-file.mp3", format: "mp3" }],
        errors: [],
      };
    },
  };

  const storageAdapter: StorageAdapter = {
    name: "mock-storage",
    async saveTrack() {
      saveCalls++;
    },
    async getTrackStream() {
      throw new Error("not used");
    },
    async getCoverPath() {
      return null;
    },
    async deleteTrack() {},
    async deleteAlbumFolder() {},
  };

  const deps: TrackIngestionDeps = {
    db,
    eventBus,
    downloadAdapter,
    storageAdapter,
    lookupIsrc: async () => ({ recordingIds: [], titles: [] }),
    verifyAudio: async () => ({ verdict: "verified", reason: "ok", score: 0.99 }),
    ensureAlbumCover: async () => "/covers/album__mock.jpg",
    ensureArtistCover: async () => "/covers/artist__mock.jpg",
    hydrateAlbum: async () => ({ inserted: 0, updated: 0 }),
    readDiscNumber: async () => null,
    fetchLyrics: async () => ({ plain: null, synced: null, isSynced: false }),
    fetchAlbumYear: async () => 2024,
    ...overrides,
  };

  return {
    deps,
    getDownloadCalls: () => downloadCalls,
    getSaveCalls: () => saveCalls,
  };
}

describe("trackIngestionService", () => {
  it("reconciles SPEC-49 pre-materialized album and track preserving UUID, favorites, and playlists", async () => {
    const db = createTestDb();
    const bus = new DomainEventBus();
    const ingested: DomainEvents["track:ingested"][] = [];
    bus.on("track:ingested", (p) => {
      ingested.push(p);
    });

    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES (?, ?, ?, ?)",
    ).run("ar-1", "Pre Band", "library", 1000);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run("al-1", "ar-1", "Pre Album", "/music/Pre Band/Pre Album", "library", 1000);
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, track_number, disc_number, origin, created_at) VALUES (?, ?, ?, NULL, 1, 1, 'library', 1000)",
    ).run("tr-1", "al-1", "Pre Song");
    db.prepare(
      "INSERT INTO favorites (user_id, track_id, created_at) VALUES (?, ?, ?)",
    ).run("user-a", "tr-1", 1000);
    db.prepare(
      "INSERT INTO playlists (id, user_id, name, created_at) VALUES (?, ?, ?, ?)",
    ).run("pl-1", "user-a", "Saved List", 1000);
    db.prepare(
      "INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?, ?, ?, ?)",
    ).run("pl-1", "tr-1", 1, 1000);

    const { deps, getSaveCalls } = makeBaseDeps(db, bus);
    const job = makeJob({
      id: "job-spec49",
      type: "download",
      payloadObj: {
        type: "track",
        targetAlbumId: "al-1",
        targetTrackId: "tr-1",
        query: {
          artist: "Pre Band",
          album: "Pre Album",
          title: "Pre Song",
          trackNumber: 1,
          isrc: "US1234567890",
        },
      },
    });

    const result = await processTrackJob(insertJobRow(db, job), deps);
    assert.equal(result.trackId, "tr-1");
    assert.equal(result.albumId, "al-1");
    assert.equal(result.artistId, "ar-1");
    assert.equal(getSaveCalls(), 1);

    const track = db
      .prepare("SELECT id, file_path, isrc FROM tracks WHERE id = ?")
      .get("tr-1") as any;
    assert.ok(track.file_path);
    assert.equal(track.isrc, "US1234567890");
    assert.equal(
      (db.prepare("SELECT COUNT(*) as c FROM tracks").get() as any).c,
      1,
    );
    assert.equal(
      (db.prepare("SELECT track_id FROM favorites WHERE user_id = 'user-a'").get() as any).track_id,
      "tr-1",
    );
    assert.equal(
      (db.prepare("SELECT track_id FROM playlist_tracks WHERE playlist_id = 'pl-1'").get() as any).track_id,
      "tr-1",
    );
    assert.equal(ingested.length, 1);
    assert.equal(ingested[0].trackId, "tr-1");
    assert.equal(ingested[0].isRadioJob, false);
  });

  it("reuses existing audio by ISRC without calling downloadAdapter or storageAdapter", async () => {
    const db = createTestDb();
    const bus = new DomainEventBus();

    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES (?, ?, ?, ?)",
    ).run("ar-1", "Artist X", "library", 1000);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run("al-1", "ar-1", "Album One", "/music/Artist X/Album One", "library", 1000);
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, isrc, origin, created_at) VALUES (?, ?, ?, ?, ?, 'library', 1000)",
    ).run("tr-existing", "al-1", "Hit Song", "/music/Artist X/Album One/hit.mp3", "ISRC-SHARED");

    const { deps, getDownloadCalls, getSaveCalls } = makeBaseDeps(db, bus);
    const job = makeJob({
      id: "job-reuse",
      type: "download",
      payloadObj: {
        type: "track",
        query: {
          artist: "Artist X",
          album: "Greatest Hits",
          title: "Hit Song",
          isrc: "ISRC-SHARED",
        },
      },
    });

    const result = await processTrackJob(insertJobRow(db, job), deps);
    assert.equal(getDownloadCalls(), 0);
    assert.equal(getSaveCalls(), 0);

    const newTrack = db
      .prepare("SELECT file_path FROM tracks WHERE id = ?")
      .get(result.trackId) as any;
    assert.equal(newTrack.file_path, "/music/Artist X/Album One/hit.mp3");
  });

  it("rejects on acoustic mismatch without persisting track or emitting track:ingested", async () => {
    const db = createTestDb();
    const bus = new DomainEventBus();
    const ingested: DomainEvents["track:ingested"][] = [];
    bus.on("track:ingested", (p) => {
      ingested.push(p);
    });

    const { deps, getSaveCalls } = makeBaseDeps(db, bus, {
      verifyAudio: async () => ({
        verdict: "mismatch",
        reason: "wrong track",
        detectedTitle: "Wrong Song",
        detectedArtist: "Wrong Artist",
        score: 0.12,
      }),
    });

    const job = makeJob({
      id: "job-mismatch",
      type: "download",
      payloadObj: {
        type: "track",
        query: {
          artist: "Real Artist",
          album: "Real Album",
          title: "Real Song",
        },
      },
    });

    await assert.rejects(() => processTrackJob(insertJobRow(db, job), deps), /Audio mismatch detected/);
    assert.equal(getSaveCalls(), 0);
    assert.equal((db.prepare("SELECT COUNT(*) as c FROM tracks").get() as any).c, 0);
    assert.equal(ingested.length, 0);
  });

  it("keeps radio origin isolated and promotes artist/album when downloaded for library", async () => {
    const db = createTestDb();
    const bus = new DomainEventBus();
    const libraryReady: DomainEvents["artist:library-ready"][] = [];
    const ingested: DomainEvents["track:ingested"][] = [];
    bus.on("artist:library-ready", (p) => {
      libraryReady.push(p);
    });
    bus.on("track:ingested", (p) => {
      ingested.push(p);
    });

    const { deps } = makeBaseDeps(db, bus);

    // 1. Radio job
    const radioJob = makeJob({
      id: "job-radio",
      type: "radio",
      payloadObj: {
        type: "track",
        origin: "radio",
        query: {
          artist: "Radio Artist",
          album: "Radio Album",
          title: "Radio Song",
          trackNumber: 1,
        },
      },
    });
    const radioRes = await processTrackJob(insertJobRow(db, radioJob), deps);

    assert.equal(
      (db.prepare("SELECT origin FROM artists WHERE id = ?").get(radioRes.artistId) as any).origin,
      "radio",
    );
    assert.equal(
      (db.prepare("SELECT origin FROM albums WHERE id = ?").get(radioRes.albumId) as any).origin,
      "radio",
    );
    assert.equal(
      (db.prepare("SELECT origin FROM tracks WHERE id = ?").get(radioRes.trackId) as any).origin,
      "radio",
    );
    assert.equal(libraryReady.length, 0);
    assert.equal(ingested.length, 1);
    assert.equal(ingested[0].isRadioJob, true);

    // 2. Subsequent library download for the same track
    const libJob = makeJob({
      id: "job-lib",
      type: "download",
      payloadObj: {
        type: "track",
        query: {
          artist: "Radio Artist",
          album: "Radio Album",
          title: "Radio Song",
          trackNumber: 1,
        },
      },
    });
    const libRes = await processTrackJob(insertJobRow(db, libJob), deps);
    assert.equal(libRes.trackId, radioRes.trackId);

    assert.equal(
      (db.prepare("SELECT origin FROM artists WHERE id = ?").get(radioRes.artistId) as any).origin,
      "library",
    );
    assert.equal(
      (db.prepare("SELECT origin FROM albums WHERE id = ?").get(radioRes.albumId) as any).origin,
      "library",
    );
    assert.equal(libraryReady.length, 1);
    assert.equal(libraryReady[0].artistId, radioRes.artistId);
    assert.equal(ingested.length, 2);
    assert.equal(ingested[1].isRadioJob, false);
    assert.equal(ingested[1].existingTrackOrigin, "radio");
  });
});
