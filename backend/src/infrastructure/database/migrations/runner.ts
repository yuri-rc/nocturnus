import { getDb } from "../client.js";
import { migration001 } from "./001_initial_schema.js";
import { migration002 } from "./002_fix_file_path_nullable.js";
import { migration003 } from "./003_playlist_details.js";
import { migration004 } from "./004_playback_history.js";
import { migration005 } from "./005_add_track_artist_name.js";
import { migration006 } from "./006_profiles_and_shared_playlists.js";
import { migration007 } from "./007_plays_telemetry_and_dedup.js";
import { migration008 } from "./008_retrospective_and_stats.js";
import { migration009 } from "./009_pi_performance_indexes.js";
import { migration010 } from "./010_releases.js";
import { migration011 } from "./011_artist_radio_blacklist_and_gc.js";
import { migration012 } from "./012_weekly_discovery.js";
import { migration013 } from "./013_tracks_disc_number.js";
import { migration014 } from "./014_tracks_shared_file_path.js";
import { migration015 } from "./015_personal_library.js";
import { migration016 } from "./016_artist_external_ids_last_checked.js";
import { migration017 } from "./017_persistent_external_catalog.js";
import { migration018 } from "./018_artist_tags_and_similarity_index.js";

const migrations = [
  migration001,
  migration002,
  migration003,
  migration004,
  migration005,
  migration006,
  migration007,
  migration008,
  migration009,
  migration010,
  migration011,
  migration012,
  migration013,
  migration014,
  migration015,
  migration016,
  migration017,
  migration018,
];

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
      if (typeof m.up === "function") {
        m.up(db);
      } else {
        db.exec(m.up);
      }
      db.prepare(
        "INSERT INTO __migrations (name, applied_at) VALUES (?, strftime('%s','now'))",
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
