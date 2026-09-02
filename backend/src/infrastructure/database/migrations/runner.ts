import { getDb } from "../client.js";
import { migration001 } from "./001_initial_schema.js";
import { migration002 } from "./002_fix_file_path_nullable.js";
import { migration003 } from "./003_playlist_details.js";
import { migration004 } from "./004_playback_history.js";

const migrations = [migration001, migration002, migration003, migration004];

export function runMigrations(): void {
  const db = getDb();
  db.exec(
    `CREATE TABLE IF NOT EXISTS __migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, applied_at INTEGER NOT NULL);`,
  );

  const applied = new Set(
    (db.prepare("SELECT name FROM __migrations").all() as any[]).map(
      (r) => r.name,
    ),
  );

  for (const m of migrations) {
    if (!applied.has(m.name)) {
      console.log(`[db] Applying migration: ${m.name}`);
      db.exec(m.up);
      db.prepare(
        'INSERT INTO __migrations (name, applied_at) VALUES (?, strftime("%s","now"))',
      ).run(m.name);
    }
  }
}

if (
  process.argv[1]?.endsWith("runner.ts") ||
  process.argv[1]?.endsWith("runner.js")
) {
  runMigrations();
  console.log("[db] Migrations up to date.");
}
