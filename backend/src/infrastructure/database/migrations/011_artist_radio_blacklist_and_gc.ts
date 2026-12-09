export const migration011 = {
  name: "011_artist_radio_blacklist_and_gc",
  up: (db: any) => {
    const addColumnIfMissing = (table: string, col: string, ddl: string) => {
      const cols = db.pragma(`table_info(${table})`) as Array<{ name: string }>;
      if (!cols.some((c) => c.name === col)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl};`);
      }
    };

    // Colunas de origem ('library' | 'radio') e IDs externos em artists
    addColumnIfMissing("artists", "origin", "origin TEXT NOT NULL DEFAULT 'library'");
    addColumnIfMissing("artists", "mbid", "mbid TEXT");
    addColumnIfMissing("artists", "deezer_id", "deezer_id INTEGER");
    addColumnIfMissing("artists", "spotify_id", "spotify_id TEXT");

    addColumnIfMissing("albums", "origin", "origin TEXT NOT NULL DEFAULT 'library'");
    addColumnIfMissing("tracks", "origin", "origin TEXT NOT NULL DEFAULT 'library'");

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_artists_origin ON artists(origin);
      CREATE INDEX IF NOT EXISTS idx_albums_origin ON albums(origin);
      CREATE INDEX IF NOT EXISTS idx_tracks_origin ON tracks(origin);

      CREATE TABLE IF NOT EXISTS artist_similarities (
        source_artist_norm TEXT NOT NULL,
        target_artist_norm TEXT NOT NULL,
        target_name TEXT NOT NULL,
        target_mbid TEXT,
        target_deezer_id INTEGER,
        match_score REAL NOT NULL,
        provider TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        PRIMARY KEY(source_artist_norm, target_artist_norm)
      );

      CREATE INDEX IF NOT EXISTS idx_artist_similarities_source
        ON artist_similarities(source_artist_norm, match_score DESC);

      CREATE TABLE IF NOT EXISTS user_blocked_artists (
        user_id TEXT NOT NULL,
        artist_name_norm TEXT NOT NULL,
        artist_name TEXT NOT NULL,
        mbid TEXT,
        deezer_id INTEGER,
        created_at INTEGER NOT NULL,
        PRIMARY KEY(user_id, artist_name_norm),
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_user_blocked_artists_user
        ON user_blocked_artists(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS artist_radios (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        artist_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('idle','generating','ready','failed')),
        target_count INTEGER NOT NULL DEFAULT 50,
        ready_count INTEGER NOT NULL DEFAULT 0,
        failed_count INTEGER NOT NULL DEFAULT 0,
        featured_artists_json TEXT,
        generated_at INTEGER,
        updated_at INTEGER NOT NULL,
        UNIQUE(user_id, artist_id),
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY(artist_id) REFERENCES artists(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_artist_radios_user_artist
        ON artist_radios(user_id, artist_id);

      CREATE TABLE IF NOT EXISTS artist_radio_tracks (
        radio_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        track_id TEXT,
        job_id TEXT,
        status TEXT NOT NULL CHECK(status IN ('ready','pending','failed')),
        artist_name TEXT NOT NULL,
        artist_name_norm TEXT NOT NULL,
        track_title TEXT NOT NULL,
        PRIMARY KEY(radio_id, position),
        FOREIGN KEY(radio_id) REFERENCES artist_radios(id) ON DELETE CASCADE,
        FOREIGN KEY(track_id) REFERENCES tracks(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_artist_radio_tracks_track
        ON artist_radio_tracks(track_id);
      CREATE INDEX IF NOT EXISTS idx_artist_radio_tracks_job
        ON artist_radio_tracks(job_id);
      CREATE INDEX IF NOT EXISTS idx_artist_radio_tracks_artist_norm
        ON artist_radio_tracks(radio_id, artist_name_norm);

      CREATE TABLE IF NOT EXISTS radio_history (
        user_id TEXT NOT NULL,
        context_key TEXT NOT NULL,
        track_key TEXT NOT NULL,
        artist_name_norm TEXT NOT NULL,
        used_at INTEGER NOT NULL,
        PRIMARY KEY(user_id, context_key, track_key),
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_radio_history_lookup
        ON radio_history(user_id, context_key, used_at DESC);
    `);
  },
  down: `
    DROP TABLE IF EXISTS radio_history;
    DROP TABLE IF EXISTS artist_radio_tracks;
    DROP TABLE IF EXISTS artist_radios;
    DROP TABLE IF EXISTS user_blocked_artists;
    DROP TABLE IF EXISTS artist_similarities;
  `,
};
