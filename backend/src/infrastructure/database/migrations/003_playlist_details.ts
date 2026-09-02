export const migration003 = {
  name: "003_playlist_details",
  up: `
    ALTER TABLE playlists ADD COLUMN track_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE playlists ADD COLUMN total_duration INTEGER NOT NULL DEFAULT 0;
  `,
  down: `
    SELECT 1;
  `,
};
