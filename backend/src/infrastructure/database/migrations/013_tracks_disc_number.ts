export const migration013 = {
  name: "013_tracks_disc_number",
  up: (db: any) => {
    const cols = db.pragma("table_info(tracks)") as Array<{ name: string }>;
    const hasDiscNumber = cols.some((c) => c.name === "disc_number");
    if (!hasDiscNumber) {
      db.exec(
        "ALTER TABLE tracks ADD COLUMN disc_number INTEGER NOT NULL DEFAULT 1;",
      );
    }

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_tracks_album_disc_track
        ON tracks (album_id, disc_number, track_number, title);
    `);
  },
  down: `
    DROP INDEX IF EXISTS idx_tracks_album_disc_track;
  `,
};
