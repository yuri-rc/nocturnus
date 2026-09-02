export const migration004 = {
  name: "004_playback_history",
  up: `
    CREATE TABLE IF NOT EXISTS playback_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      item_type TEXT NOT NULL CHECK(item_type IN ('playlist', 'album', 'artist')),
      item_id TEXT NOT NULL,
      track_id TEXT NOT NULL,
      played_at INTEGER NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(track_id) REFERENCES tracks(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_playback_history_user_played_at ON playback_history(user_id, played_at);
    CREATE INDEX IF NOT EXISTS idx_playback_history_item ON playback_history(user_id, item_type, item_id);
    CREATE INDEX IF NOT EXISTS idx_playback_history_track ON playback_history(track_id);
  `,
  down: `
    DROP TABLE IF EXISTS playback_history;
  `,
};
