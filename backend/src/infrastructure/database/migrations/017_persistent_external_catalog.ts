import type Database from "better-sqlite3";

export const migration017 = {
  name: "017_persistent_external_catalog",
  up(db: Database.Database): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS catalog_artists (
        external_id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        name TEXT NOT NULL,
        name_norm TEXT NOT NULL,
        image_url TEXT,
        next_cursor TEXT,
        has_more INTEGER NOT NULL DEFAULT 0,
        fetched_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_catalog_artists_name_norm
        ON catalog_artists(name_norm);

      CREATE TABLE IF NOT EXISTS catalog_albums (
        external_id TEXT PRIMARY KEY,
        artist_external_id TEXT NOT NULL,
        artist_name TEXT NOT NULL,
        title TEXT NOT NULL,
        title_norm TEXT NOT NULL,
        album_type TEXT NOT NULL DEFAULT 'album',
        year INTEGER,
        release_date TEXT,
        cover_url TEXT,
        total_tracks INTEGER,
        fetched_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_catalog_albums_artist_release
        ON catalog_albums(artist_external_id, release_date DESC);

      CREATE TABLE IF NOT EXISTS catalog_tracks (
        id TEXT PRIMARY KEY,
        album_external_id TEXT NOT NULL,
        external_track_id TEXT,
        title TEXT NOT NULL,
        artist_name TEXT NOT NULL,
        duration INTEGER,
        isrc TEXT,
        track_number INTEGER NOT NULL DEFAULT 1,
        disc_number INTEGER NOT NULL DEFAULT 1,
        fetched_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_catalog_tracks_album_order
        ON catalog_tracks(album_external_id, disc_number, track_number);
    `);

    const albumCols = db
      .prepare("PRAGMA table_info(albums)")
      .all() as Array<{ name: string }>;
    if (!albumCols.some((c) => c.name === "external_id")) {
      db.exec("ALTER TABLE albums ADD COLUMN external_id TEXT");
    }

    db.exec(
      "CREATE INDEX IF NOT EXISTS idx_albums_external_id ON albums(external_id)",
    );
  },
};
