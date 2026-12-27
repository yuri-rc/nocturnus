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
import {
  materializeAlbumForDownload,
  materializeSingleTrackForDownload,
} from "./albumMaterializationService.js";
import { DomainEventBus } from "../events/eventBus.js";
import { saveAlbumForUser } from "./personalLibraryService.js";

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

  const now = Math.floor(Date.now() / 1000);
  db.prepare(
    "INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)",
  ).run("user-a", "Alice", now);
  return db;
}

describe("albumMaterializationService (SPEC-49)", () => {
  it("materializes artist, album, and full tracklist with origin='library' and file_path=NULL without saving to user_saved_albums", () => {
    const db = createTestDb();
    const res = materializeAlbumForDownload(db, {
      externalAlbumId: "td:999001",
      artistName: "The Test Band",
      artistExternalId: "td:555001",
      albumTitle: "First Record",
      year: 2025,
      tracks: [
        {
          title: "Opening",
          duration: 180,
          isrc: "USAAA2500001",
          externalId: "td:t1",
          trackNumber: 1,
          discNumber: 1,
        },
        {
          title: "Second",
          duration: 210,
          isrc: "USAAA2500002",
          externalId: "td:t2",
          trackNumber: 2,
          discNumber: 1,
        },
      ],
    });

    const artist = db
      .prepare("SELECT id, name, origin FROM artists WHERE id = ?")
      .get(res.artistId) as any;
    assert.equal(artist.name, "The Test Band");
    assert.equal(artist.origin, "library");

    const album = db
      .prepare("SELECT id, external_id, origin, year FROM albums WHERE id = ?")
      .get(res.albumId) as any;
    assert.equal(album.external_id, "td:999001");
    assert.equal(album.origin, "library");
    assert.equal(album.year, 2025);

    const tracks = db
      .prepare(
        "SELECT id, title, file_path, origin, track_number, disc_number FROM tracks WHERE album_id = ? ORDER BY track_number",
      )
      .all(res.albumId) as any[];
    assert.equal(tracks.length, 2);
    assert.equal(tracks[0].file_path, null);
    assert.equal(tracks[0].origin, "library");
    assert.equal(tracks[1].file_path, null);
    assert.equal(tracks[1].origin, "library");

    const savedCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM user_saved_albums WHERE album_id = ?")
        .get(res.albumId) as any
    ).c;
    assert.equal(savedCount, 0);
  });

  it("is idempotent across repeated calls", () => {
    const db = createTestDb();
    const input = {
      externalAlbumId: "td:999002",
      artistName: "Idem Artist",
      artistExternalId: "td:555002",
      albumTitle: "Idem Album",
      year: 2024,
      tracks: [
        { title: "One", isrc: "ISRC1", trackNumber: 1, discNumber: 1 },
        { title: "Two", isrc: "ISRC2", trackNumber: 2, discNumber: 1 },
      ],
    };

    const first = materializeAlbumForDownload(db, input);
    const second = materializeAlbumForDownload(db, input);

    assert.equal(first.artistId, second.artistId);
    assert.equal(first.albumId, second.albumId);
    assert.deepEqual(
      first.tracks.map((t) => t.localTrackId),
      second.tracks.map((t) => t.localTrackId),
    );
    assert.equal((db.prepare("SELECT COUNT(*) as c FROM albums").get() as any).c, 1);
    assert.equal((db.prepare("SELECT COUNT(*) as c FROM tracks").get() as any).c, 2);
  });

  it("allows immediate save, favorite, and playlist insertion and preserves UUID after file_path reconciliation", () => {
    const db = createTestDb();
    const now = Math.floor(Date.now() / 1000);
    const res = materializeAlbumForDownload(db, {
      externalAlbumId: "td:999003",
      artistName: "Instant Artist",
      albumTitle: "Instant Album",
      tracks: [{ title: "Track A", isrc: "ISRCA", trackNumber: 1, discNumber: 1 }],
    });
    const trackId = res.tracks[0].localTrackId;

    const saved = saveAlbumForUser("user-a", res.albumId, db);
    assert.equal(saved?.is_saved, true);

    db.prepare(
      "INSERT INTO favorites (user_id, track_id, created_at) VALUES (?, ?, ?)",
    ).run("user-a", trackId, now);

    db.prepare(
      "INSERT INTO playlists (id, user_id, name, created_at) VALUES (?, ?, ?, ?)",
    ).run("pl-1", "user-a", "My List", now);
    db.prepare(
      "INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?, ?, ?, ?)",
    ).run("pl-1", trackId, 1, now);

    // Reconcile completed download by targetTrackId
    db.prepare("UPDATE tracks SET file_path = ? WHERE id = ?").run(
      "/music/Instant Artist/Instant Album/01.mp3",
      trackId,
    );

    const fav = db
      .prepare("SELECT track_id FROM favorites WHERE user_id = ?")
      .get("user-a") as any;
    const plTrack = db
      .prepare("SELECT track_id FROM playlist_tracks WHERE playlist_id = ?")
      .get("pl-1") as any;
    const updatedTrack = db
      .prepare("SELECT id, file_path FROM tracks WHERE id = ?")
      .get(trackId) as any;

    assert.equal(fav.track_id, trackId);
    assert.equal(plTrack.track_id, trackId);
    assert.equal(updatedTrack.file_path, "/music/Instant Artist/Instant Album/01.mp3");
  });

  it("materializeSingleTrackForDownload is idempotent and promotes radio origin to library", async () => {
    const db = createTestDb();
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES (?, ?, ?, ?)",
    ).run("ar-r", "Radio Band", "radio", now);
    db.prepare(
      "INSERT INTO albums (id, artist_id, title, folder_path, origin, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run("al-r", "ar-r", "Radio LP", "/music/Radio Band/Radio LP", "radio", now);
    db.prepare(
      "INSERT INTO tracks (id, album_id, title, file_path, track_number, origin, created_at) VALUES (?, ?, ?, NULL, 1, 'radio', ?)",
    ).run("tr-r", "al-r", "Radio Hit", now);

    const first = await materializeSingleTrackForDownload(db, {
      artist: "Radio Band",
      title: "Radio Hit",
      album: "Radio LP",
      trackNumber: 1,
    });
    const second = await materializeSingleTrackForDownload(db, {
      artist: "Radio Band",
      title: "Radio Hit",
      album: "Radio LP",
      trackNumber: 1,
    });

    assert.equal(first.albumId, "al-r");
    assert.equal(first.localTrackId, "tr-r");
    assert.equal(second.localTrackId, "tr-r");

    const artistOrigin = (
      db.prepare("SELECT origin FROM artists WHERE id = ?").get("ar-r") as any
    ).origin;
    const albumOrigin = (
      db.prepare("SELECT origin FROM albums WHERE id = ?").get("al-r") as any
    ).origin;
    const trackOrigin = (
      db.prepare("SELECT origin FROM tracks WHERE id = ?").get("tr-r") as any
    ).origin;
    assert.equal(artistOrigin, "library");
    assert.equal(albumOrigin, "library");
    assert.equal(trackOrigin, "library");
  });

  it("emits artist:library-ready on new artist creation and radio promotion, but not on idempotent repeat", () => {
    const db = createTestDb();
    const bus = new DomainEventBus();
    const emitted: Array<{ artistId: string; artistName: string }> = [];
    bus.on("artist:library-ready", (payload) => {
      emitted.push(payload);
    });

    // 1. New artist created -> emits once
    const first = materializeAlbumForDownload(
      db,
      {
        artistName: "Event Bus Band",
        albumTitle: "Debut LP",
        tracks: [{ title: "Track 1", trackNumber: 1, discNumber: 1 }],
      },
      { eventBus: bus },
    );
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].artistId, first.artistId);
    assert.equal(emitted[0].artistName, "Event Bus Band");

    // 2. Idempotent repeat -> does not emit again
    materializeAlbumForDownload(
      db,
      {
        artistName: "Event Bus Band",
        albumTitle: "Debut LP",
        tracks: [{ title: "Track 1", trackNumber: 1, discNumber: 1 }],
      },
      { eventBus: bus },
    );
    assert.equal(emitted.length, 1);

    // 3. Promoting existing radio artist -> emits
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      "INSERT INTO artists (id, name, origin, created_at) VALUES (?, ?, 'radio', ?)",
    ).run("ar-promo", "Radio Promo Artist", now);

    materializeAlbumForDownload(
      db,
      {
        artistName: "Radio Promo Artist",
        albumTitle: "Library LP",
        tracks: [{ title: "Track 1", trackNumber: 1, discNumber: 1 }],
      },
      { eventBus: bus },
    );
    assert.equal(emitted.length, 2);
    assert.equal(emitted[1].artistId, "ar-promo");
    assert.equal(emitted[1].artistName, "Radio Promo Artist");
  });
});
