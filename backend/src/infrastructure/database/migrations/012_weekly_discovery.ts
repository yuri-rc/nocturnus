export const migration012 = {
  name: "012_weekly_discovery",
  up: `
    CREATE TABLE IF NOT EXISTS weekly_discoveries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      week_key TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('generating','ready','failed')),
      target_count INTEGER NOT NULL DEFAULT 30,
      ready_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      seed_artists_json TEXT,
      generated_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_weekly_discoveries_user
      ON weekly_discoveries(user_id);

    CREATE TABLE IF NOT EXISTS weekly_discovery_tracks (
      discovery_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      track_id TEXT,
      job_id TEXT,
      status TEXT NOT NULL CHECK(status IN ('ready','pending','failed')),
      artist_name TEXT NOT NULL,
      artist_name_norm TEXT NOT NULL,
      track_title TEXT NOT NULL,
      PRIMARY KEY(discovery_id, position),
      FOREIGN KEY(discovery_id) REFERENCES weekly_discoveries(id) ON DELETE CASCADE,
      FOREIGN KEY(track_id) REFERENCES tracks(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_weekly_discovery_tracks_track
      ON weekly_discovery_tracks(track_id);
    CREATE INDEX IF NOT EXISTS idx_weekly_discovery_tracks_job
      ON weekly_discovery_tracks(job_id);
    CREATE INDEX IF NOT EXISTS idx_weekly_discovery_tracks_artist_norm
      ON weekly_discovery_tracks(discovery_id, artist_name_norm);
  `,
  down: `
    DROP TABLE IF EXISTS weekly_discovery_tracks;
    DROP TABLE IF EXISTS weekly_discoveries;
  `,
};
