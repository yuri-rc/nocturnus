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
  getAlbumTrackStats,
  listAlbumTracksWithMeta,
  listSavedAlbums,
} from "./albumRepository.js";
import {
  listArtistFavoriteTracks,
  listArtistLocalAlbums,
  listSavedArtists,
  upsertArtistExternalId,
} from "./artistRepository.js";
import {
  findActiveTrackJobByTargetTrackId,
  listDownloadJobsByStatuses,
} from "./jobRepository.js";
import {
  findLocalDownloadedTracksByIsrcsOrTitles,
  findTracksByIds,
  listDownloadedTracks,
  updateTrackLyrics,
} from "./trackRepository.js";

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

describe("catalog repositories (:memory:)", () => {
  it("artistRepository: listSavedArtists, upsertArtistExternalId, listArtistLocalAlbums, listArtistFavoriteTracks", () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
    ).run();
    db.prepare(
      "INSERT INTO artists (id, name, cover_path, created_at) VALUES ('ar1', 'O Grilo', NULL, 100), ('ar2', 'Maglore', NULL, 100)",
    ).run();
    db.prepare(
      "INSERT INTO user_saved_artists (user_id, artist_id, created_at) VALUES ('u1', 'ar1', 100)",
    ).run();

    const saved = listSavedArtists({ userId: "u1", search: "Grilo", limit: 10, offset: 0 }, db);
    assert.equal(saved.total, 1);
    assert.equal(saved.rows[0].id, "ar1");
    assert.equal(saved.rows[0].is_followed, true);

    upsertArtistExternalId(
      { artistId: "ar1", provider: "tidal", externalArtistId: "123", matchedName: "O Grilo", updatedAt: 10 },
      db,
    );
    upsertArtistExternalId(
      { artistId: "ar1", provider: "tidal", externalArtistId: "456", matchedName: "O Grilo Oficial", updatedAt: 20 },
      db,
    );
    const ext = db
      .prepare("SELECT external_artist_id, matched_name FROM artist_external_ids WHERE artist_id = 'ar1' AND provider = 'tidal'")
      .get() as { external_artist_id: string; matched_name: string };
    assert.equal(ext.external_artist_id, "456");
    assert.equal(ext.matched_name, "O Grilo Oficial");

    db.prepare(
      "INSERT INTO catalog_albums (external_id, artist_external_id, title, title_norm, artist_name, cover_url, fetched_at) VALUES ('td:a1', 'td:ar1', 'Album 1', 'album 1', 'O Grilo', 'https://img/a1.jpg', 100)",
    ).run();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, year, external_id, created_at) VALUES ('al1', 'ar1', 'Album 1', '/f/al1', 2024, 'td:a1', 100), ('al2', 'ar1', 'Album 2', '/f/al2', 2023, NULL, 100)",
    ).run();
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, track_number, disc_number, created_at) VALUES ('t1', 'al1', 'Track 1', '/music/t1.flac', 1, 1, 100), ('t2', 'al2', 'Track 2', NULL, 1, 1, 100)",
    ).run();
    db.prepare(
      "INSERT INTO favorites (user_id, track_id, created_at) VALUES ('u1', 't1', 50)",
    ).run();

    const localAlbums = listArtistLocalAlbums("u1", "ar1", db);
    assert.equal(localAlbums.length, 1);
    assert.equal(localAlbums[0].id, "al1");

    const favs = listArtistFavoriteTracks("u1", "ar1", db);
    assert.equal(favs.length, 1);
    assert.equal(favs[0].cover_path, "https://img/a1.jpg");
    assert.equal(favs[0].album_cover, "https://img/a1.jpg");
  });

  it("albumRepository: listSavedAlbums, getAlbumTrackStats, listAlbumTracksWithMeta", () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
    ).run();
    db.prepare("INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'Artist A', 100)").run();
    db.prepare(
      "INSERT INTO catalog_albums (external_id, artist_external_id, title, title_norm, artist_name, cover_url, fetched_at) VALUES ('td:a1', 'td:ar1', 'Saved Album', 'saved album', 'Artist A', 'https://img/cover.jpg', 100)",
    ).run();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, year, external_id, created_at) VALUES ('al1', 'ar1', 'Saved Album', '/f/al1', 2022, 'td:a1', 100)",
    ).run();
    db.prepare(
      "INSERT INTO user_saved_albums (user_id, album_id, created_at) VALUES ('u1', 'al1', 200)",
    ).run();
    db.prepare(
      `INSERT INTO tracks (id, album_id, title, file_path, track_number, disc_number, created_at) VALUES
       ('t2', 'al1', 'B Track', '/m/b.flac', 2, 1, 100),
       ('t1', 'al1', 'A Track', NULL, 1, 1, 100),
       ('t3', 'al1', 'C Track', '/m/c.flac', 1, 2, 100)`,
    ).run();

    const saved = listSavedAlbums({ userId: "u1", limit: 10, offset: 0 }, db);
    assert.equal(saved.total, 1);
    assert.equal(saved.rows[0].cover_path, "https://img/cover.jpg");

    const stats = getAlbumTrackStats("al1", db);
    assert.deepEqual(stats, {
      total_tracks: 3,
      downloaded_tracks: 2,
      unplayable_tracks: 1,
      disc_count: 2,
    });

    const tracks = listAlbumTracksWithMeta("al1", { ordered: true }, db);
    assert.deepEqual(
      tracks.map((t) => t.id),
      ["t1", "t2", "t3"],
    );
  });

  it("trackRepository & jobRepository queries", () => {
    const db = createTestDb();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
    ).run();
    db.prepare("INSERT INTO artists (id, name, created_at) VALUES ('ar1', 'Artist A', 100)").run();
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, created_at) VALUES ('al1', 'ar1', 'Album A', '/f/al1', 100)",
    ).run();
    db.prepare(
      `INSERT INTO tracks (id, album_id, title, file_path, isrc, created_at) VALUES
       ('t1', 'al1', 'Song One', '/m/1.flac', 'BRABC123', 100),
       ('t2', 'al1', 'Song Two', NULL, 'BRABC999', 100)`,
    ).run();

    const list = listDownloadedTracks({ limit: 10, offset: 0 }, db);
    assert.equal(list.total, 1);
    assert.equal(list.tracks[0].id, "t1");

    const batch = findTracksByIds(["t1", "t2"], db);
    assert.equal(batch.length, 2);

    updateTrackLyrics("t1", "[00:01.00]Hello", true, db);
    const updated = db
      .prepare("SELECT lyrics, lyrics_synced FROM tracks WHERE id = 't1'")
      .get() as { lyrics: string; lyrics_synced: number };
    assert.equal(updated.lyrics, "[00:01.00]Hello");
    assert.equal(updated.lyrics_synced, 1);

    const byIsrc = findLocalDownloadedTracksByIsrcsOrTitles(["brabc123"], [], db);
    assert.equal(byIsrc.length, 1);
    assert.equal(byIsrc[0].id, "t1");

    db.prepare(
      `INSERT INTO jobs (id, user_id, type, payload, status, created_at) VALUES
       ('j1', 'u1', 'download', '{"type":"track","targetTrackId":"t2"}', 'pending', 100),
       ('j2', 'u1', 'download', '{"type":"track","targetTrackId":"t2"}', 'running', 200),
       ('j3', 'u1', 'download', '{"type":"track","targetTrackId":"t3"}', 'completed', 300)`,
    ).run();

    const activeList = listDownloadJobsByStatuses(["pending", "running"], db);
    assert.equal(activeList.length, 2);
    assert.equal(activeList[0].status, "running");

    const activeJob = findActiveTrackJobByTargetTrackId("t2", db);
    assert.equal(activeJob?.id, "j2");
  });
});
