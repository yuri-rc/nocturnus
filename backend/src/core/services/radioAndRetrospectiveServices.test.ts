import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import { migration001 } from "../../infrastructure/database/migrations/001_initial_schema.js";
import { migration002 } from "../../infrastructure/database/migrations/002_fix_file_path_nullable.js";
import { migration003 } from "../../infrastructure/database/migrations/003_playlist_details.js";
import { migration004 } from "../../infrastructure/database/migrations/004_playback_history.js";
import { migration005 } from "../../infrastructure/database/migrations/005_add_track_artist_name.js";
import { migration006 } from "../../infrastructure/database/migrations/006_profiles_and_shared_playlists.js";
import { migration007 } from "../../infrastructure/database/migrations/007_plays_telemetry_and_dedup.js";
import { migration008 } from "../../infrastructure/database/migrations/008_retrospective_and_stats.js";
import { migration009 } from "../../infrastructure/database/migrations/009_pi_performance_indexes.js";
import { migration010 } from "../../infrastructure/database/migrations/010_releases.js";
import { migration011 } from "../../infrastructure/database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration012 } from "../../infrastructure/database/migrations/012_weekly_discovery.js";
import { migration013 } from "../../infrastructure/database/migrations/013_tracks_disc_number.js";
import { migration014 } from "../../infrastructure/database/migrations/014_tracks_shared_file_path.js";
import { migration015 } from "../../infrastructure/database/migrations/015_personal_library.js";
import { migration016 } from "../../infrastructure/database/migrations/016_artist_external_ids_last_checked.js";
import { migration017 } from "../../infrastructure/database/migrations/017_persistent_external_catalog.js";
import { migration018 } from "../../infrastructure/database/migrations/018_artist_tags_and_similarity_index.js";
import {
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "../errors/domainErrors.js";
import {
  debugGenerateDiscoverWeekly,
  getAutoplayFromBody,
  getAutoplayFromQuery,
} from "./radioFacadeService.js";
import {
  getRetrospectiveSnapshot,
  listAvailableRetrospectives,
  markRetrospectiveSeen,
  pickRetrospectiveHighlight,
} from "./retrospectiveQueryService.js";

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

function createSeededDb(): Database.Database {
  const db = new Database(":memory:");
  for (const m of migrations) {
    if (typeof m.up === "function") m.up(db);
    else db.exec(m.up);
  }
  db.prepare(
    "INSERT INTO users (id, name, created_at) VALUES ('u1', 'Yuri', 100)",
  ).run();
  return db;
}

describe("radio facade and retrospective query services (:memory:)", () => {
  it("radioFacadeService: validates empty seeds and blocks debugGenerateDiscoverWeekly in production", async () => {
    await assert.rejects(
      () => getAutoplayFromQuery("u1", { seedTrackId: "   " }),
      ValidationError,
    );
    await assert.rejects(
      () => getAutoplayFromBody("u1", { seedTrackIds: [] }),
      ValidationError,
    );
    await assert.rejects(
      () => debugGenerateDiscoverWeekly("u1", {}, "production"),
      NotFoundError,
    );
  });

  it("retrospectiveQueryService: enforces auth, highlight priority in Dec BRT, 404, and idempotent seen_at", () => {
    const db = createSeededDb();
    assert.throws(
      () => listAvailableRetrospectives(undefined, { db }),
      UnauthorizedError,
    );
    assert.throws(
      () => getRetrospectiveSnapshot("u1", "monthly", "2026-11", db),
      NotFoundError,
    );

    const decNow = new Date("2026-12-15T15:00:00Z");
    const dayMs = 1000 * 3600 * 24;
    const rows = [
      {
        period_type: "monthly",
        period_key: "2026-11",
        payload_json: JSON.stringify({ periodLabel: "Nov 2026" }),
        generated_at: decNow.getTime() - dayMs,
        seen_at: null,
      },
      {
        period_type: "annual",
        period_key: "2026",
        payload_json: JSON.stringify({ periodLabel: "2026" }),
        generated_at: decNow.getTime() - 2 * dayMs,
        seen_at: null,
      },
    ];

    const decHighlight = pickRetrospectiveHighlight(rows, decNow);
    assert.equal(decHighlight?.periodType, "annual");
    assert.equal(decHighlight?.reason, "unseen");

    const seenRows = rows.map((r) => ({
      ...r,
      seen_at: decNow.getTime() - 1000,
    }));
    const recentHighlight = pickRetrospectiveHighlight(seenRows, decNow);
    assert.equal(recentHighlight?.periodType, "monthly");
    assert.equal(recentHighlight?.reason, "recent");

    const oldSeenRows = rows.map((r) => ({
      ...r,
      generated_at: decNow.getTime() - 40 * dayMs,
      seen_at: decNow.getTime() - 35 * dayMs,
    }));
    assert.equal(pickRetrospectiveHighlight(oldSeenRows, decNow), null);

    db.prepare(
      `INSERT INTO retrospective_snapshots
       (id, user_id, period_type, period_key, payload_json, generated_at, seen_at)
       VALUES ('rs1', 'u1', 'monthly', '2026-11', ?, ?, NULL)`,
    ).run(JSON.stringify({ periodLabel: "Nov 2026" }), decNow.getTime());

    const avail = listAvailableRetrospectives("u1", { db, now: decNow });
    assert.equal(avail.available.length, 1);
    assert.equal(avail.highlight?.periodKey, "2026-11");

    const firstSeen = markRetrospectiveSeen("u1", "monthly", "2026-11", db);
    assert.equal(firstSeen.ok, true);
    markRetrospectiveSeen("u1", "monthly", "2026-11", db);

    const snap = getRetrospectiveSnapshot("u1", "monthly", "2026-11", db);
    assert.equal(snap.seenAt, firstSeen.seenAt);
  });
});
