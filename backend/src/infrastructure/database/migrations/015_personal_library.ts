export const migration015 = {
  name: "015_personal_library",
  up: (db: any) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS user_saved_albums (
        user_id TEXT NOT NULL,
        album_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, album_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_user_saved_albums_user_created
        ON user_saved_albums(user_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_user_saved_albums_album
        ON user_saved_albums(album_id);

      CREATE TABLE IF NOT EXISTS user_saved_artists (
        user_id TEXT NOT NULL,
        artist_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, artist_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (artist_id) REFERENCES artists(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_user_saved_artists_user_created
        ON user_saved_artists(user_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_user_saved_artists_artist
        ON user_saved_artists(artist_id);
    `);
  },
  down: `
    DROP TABLE IF EXISTS user_saved_artists;
    DROP TABLE IF EXISTS user_saved_albums;
  `,
};
