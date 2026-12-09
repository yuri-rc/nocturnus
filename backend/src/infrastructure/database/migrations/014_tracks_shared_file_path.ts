export const migration014 = {
  name: "014_tracks_shared_file_path",
  up: (db: any) => {
    db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(`
          CREATE TABLE tracks_new (
            id TEXT PRIMARY KEY,
            album_id TEXT NOT NULL,
            title TEXT NOT NULL,
            file_path TEXT,
            file_hash TEXT,
            track_number INTEGER,
            duration INTEGER,
            file_size INTEGER,
            bitrate INTEGER,
            spotify_id TEXT UNIQUE,
            deezer_id INTEGER UNIQUE,
            isrc TEXT,
            popularity INTEGER,
            preview_url TEXT,
            cover_path TEXT,
            lyrics TEXT,
            lyrics_synced INTEGER NOT NULL DEFAULT 0,
            acoustid_fingerprint TEXT,
            play_count INTEGER NOT NULL DEFAULT 0,
            last_played_at INTEGER,
            created_at INTEGER NOT NULL,
            artist_name TEXT,
            origin TEXT NOT NULL DEFAULT 'library',
            disc_number INTEGER NOT NULL DEFAULT 1,
            FOREIGN KEY(album_id) REFERENCES albums(id) ON DELETE CASCADE
          );

          INSERT INTO tracks_new (
            id, album_id, title, file_path, file_hash, track_number, duration,
            file_size, bitrate, spotify_id, deezer_id, isrc, popularity,
            preview_url, cover_path, lyrics, lyrics_synced, acoustid_fingerprint,
            play_count, last_played_at, created_at, artist_name, origin, disc_number
          )
          SELECT
            id, album_id, title, file_path, file_hash, track_number, duration,
            file_size, bitrate, spotify_id, deezer_id, isrc, popularity,
            preview_url, cover_path, lyrics, lyrics_synced, acoustid_fingerprint,
            play_count, last_played_at, created_at, artist_name, origin, disc_number
          FROM tracks;

          DROP TABLE tracks;
          ALTER TABLE tracks_new RENAME TO tracks;

          CREATE INDEX IF NOT EXISTS idx_tracks_album_id ON tracks(album_id);
          CREATE INDEX IF NOT EXISTS idx_tracks_file_path ON tracks(file_path);
          CREATE INDEX IF NOT EXISTS idx_tracks_spotify_id ON tracks(spotify_id);
          CREATE INDEX IF NOT EXISTS idx_tracks_deezer_id ON tracks(deezer_id);
          CREATE INDEX IF NOT EXISTS idx_tracks_isrc ON tracks(isrc);
          CREATE INDEX IF NOT EXISTS idx_tracks_artist_name ON tracks(artist_name);
          CREATE INDEX IF NOT EXISTS idx_tracks_origin ON tracks(origin);
          CREATE INDEX IF NOT EXISTS idx_tracks_album_disc_track ON tracks(album_id, disc_number, track_number, title);
        `);
      })();
    } finally {
      db.pragma("foreign_keys = ON");
    }
  },
  down: `SELECT 1;`,
};
