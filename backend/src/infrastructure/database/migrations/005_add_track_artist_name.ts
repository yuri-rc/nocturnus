export const migration005 = {
  name: "005_add_track_artist_name",
  up: (db: any) => {
    const cols = db.pragma("table_info(tracks)") as any[];
    const hasCol = cols.some((c: any) => c.name === "artist_name");
    if (!hasCol) {
      db.exec("ALTER TABLE tracks ADD COLUMN artist_name TEXT;");
    }
    db.exec(`
      UPDATE tracks SET artist_name = (
        SELECT ar.name
        FROM albums al
        JOIN artists ar ON ar.id = al.artist_id
        WHERE al.id = tracks.album_id
      ) WHERE artist_name IS NULL;
    `);
  },
  down: `
    SELECT 1;
  `,
};
