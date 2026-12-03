export const migration008 = {
  name: "008_retrospective_and_stats",
  up: (db: any) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS retrospective_snapshots (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        period_type TEXT NOT NULL CHECK(period_type IN ('monthly', 'annual')),
        period_key TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        generated_at INTEGER NOT NULL,
        seen_at INTEGER,
        UNIQUE(user_id, period_type, period_key),
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_retro_user_gen ON retrospective_snapshots(user_id, generated_at DESC);

      CREATE TABLE IF NOT EXISTS play_stats_monthly (
        user_id TEXT NOT NULL,
        year_month TEXT NOT NULL,
        track_key TEXT NOT NULL,
        track_id TEXT,
        track_title TEXT NOT NULL,
        artist_name TEXT NOT NULL,
        album_title TEXT NOT NULL,
        album_year INTEGER,
        play_count INTEGER NOT NULL,
        total_seconds INTEGER NOT NULL,
        completed_count INTEGER NOT NULL,
        PRIMARY KEY(user_id, year_month, track_key),
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_play_stats_user_month ON play_stats_monthly(user_id, year_month);
    `);
  },
  down: `
    DROP TABLE IF EXISTS play_stats_monthly;
    DROP TABLE IF EXISTS retrospective_snapshots;
  `,
};
