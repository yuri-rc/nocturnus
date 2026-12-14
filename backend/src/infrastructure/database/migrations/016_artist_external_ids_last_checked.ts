import type Database from "better-sqlite3";

export const migration016 = {
  name: "016_artist_external_ids_last_checked",
  up(db: Database.Database) {
    const cols = db
      .prepare(`PRAGMA table_info(artist_external_ids)`)
      .all() as Array<{ name: string }>;
    const hasLastChecked = cols.some((c) => c.name === "last_checked_at");

    if (!hasLastChecked) {
      db.exec(
        `ALTER TABLE artist_external_ids ADD COLUMN last_checked_at INTEGER;`,
      );
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS scheduler_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  },
};
