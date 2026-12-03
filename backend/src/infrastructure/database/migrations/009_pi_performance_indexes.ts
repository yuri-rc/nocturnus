export const migration009 = {
  name: "009_pi_performance_indexes",
  up: (db: any) => {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_tracks_artist_name ON tracks(artist_name);
      CREATE INDEX IF NOT EXISTS idx_tracks_album_id ON tracks(album_id);
      CREATE INDEX IF NOT EXISTS idx_albums_artist_id ON albums(artist_id);
      CREATE INDEX IF NOT EXISTS idx_playback_history_user_played ON playback_history(user_id, played_at DESC);
    `);
  },
};
