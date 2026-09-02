export const migration002 = {
  name: "002_fix_file_path_nullable",
  up: `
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
      FOREIGN KEY(album_id) REFERENCES albums(id) ON DELETE CASCADE
    );

    INSERT INTO tracks_new SELECT * FROM tracks;
    DROP TABLE tracks;
    ALTER TABLE tracks_new RENAME TO tracks;

    CREATE INDEX idx_tracks_album_id ON tracks(album_id);
    CREATE INDEX idx_tracks_file_path ON tracks(file_path);
    CREATE INDEX idx_tracks_spotify_id ON tracks(spotify_id);
    CREATE INDEX idx_tracks_deezer_id ON tracks(deezer_id);
    CREATE INDEX idx_tracks_isrc ON tracks(isrc);
  `,
  down: `SELECT 1;`,
};
