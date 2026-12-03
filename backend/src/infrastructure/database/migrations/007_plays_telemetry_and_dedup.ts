export const migration007 = {
  name: "007_plays_telemetry_and_dedup",
  up: (db: any) => {
    db.exec(`
      DROP TABLE IF EXISTS plays;
      CREATE TABLE plays_new (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        track_id TEXT,
        device_id TEXT,
        started_at INTEGER NOT NULL,
        played_at INTEGER NOT NULL,
        duration INTEGER NOT NULL DEFAULT 0,
        listened_seconds INTEGER NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        source_type TEXT,
        play_instance_id TEXT,
        client_event_id TEXT,
        track_title TEXT NOT NULL,
        artist_name TEXT NOT NULL,
        album_title TEXT NOT NULL,
        album_year INTEGER,
        album_id TEXT,
        artist_id TEXT,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY(track_id) REFERENCES tracks(id) ON DELETE SET NULL
      );
      ALTER TABLE plays_new RENAME TO plays;
      CREATE INDEX idx_plays_user_played_at ON plays(user_id, played_at);
      CREATE INDEX idx_plays_user_track_played ON plays(user_id, track_id, played_at);
      CREATE UNIQUE INDEX idx_plays_user_instance ON plays(user_id, play_instance_id) WHERE play_instance_id IS NOT NULL;
      CREATE UNIQUE INDEX idx_plays_user_client_event ON plays(user_id, client_event_id) WHERE client_event_id IS NOT NULL;
    `);
  },
  down: `
    DROP TABLE IF EXISTS plays;
  `,
};
