export const migration010 = {
  name: "010_releases",
  up: `
CREATE TABLE IF NOT EXISTS artist_external_ids (
  artist_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  external_artist_id TEXT NOT NULL,
  matched_name TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (artist_id, provider),
  FOREIGN KEY (artist_id) REFERENCES artists(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS releases (
  id TEXT PRIMARY KEY,
  artist_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  normalized_title TEXT NOT NULL,
  release_type TEXT NOT NULL DEFAULT 'album' CHECK (release_type IN ('album', 'ep', 'single')),
  release_date TEXT NOT NULL,
  cover_url TEXT,
  track_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'downloading', 'downloaded')),
  downloaded_album_id TEXT,
  detected_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (provider, external_id),
  FOREIGN KEY (artist_id) REFERENCES artists(id) ON DELETE CASCADE,
  FOREIGN KEY (downloaded_album_id) REFERENCES albums(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_releases_artist_id ON releases(artist_id);
CREATE INDEX IF NOT EXISTS idx_releases_date_status ON releases(release_date DESC, status);

CREATE TABLE IF NOT EXISTS release_tracks (
  id TEXT PRIMARY KEY,
  release_id TEXT NOT NULL,
  track_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  artist_name TEXT,
  duration INTEGER,
  isrc TEXT,
  external_track_id TEXT,
  FOREIGN KEY (release_id) REFERENCES releases(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_release_tracks_release_id ON release_tracks(release_id, track_number);

CREATE TABLE IF NOT EXISTS user_release_states (
  user_id TEXT NOT NULL,
  release_id TEXT NOT NULL,
  seen_at INTEGER,
  dismissed_at INTEGER,
  PRIMARY KEY (user_id, release_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (release_id) REFERENCES releases(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_release_states_user ON user_release_states(user_id, dismissed_at, seen_at);
`,
  down: `
DROP TABLE IF EXISTS user_release_states;
DROP TABLE IF EXISTS release_tracks;
DROP TABLE IF EXISTS releases;
DROP TABLE IF EXISTS artist_external_ids;
`,
};
