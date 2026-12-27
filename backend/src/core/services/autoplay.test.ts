import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import Fastify from "fastify";
import { migration001 } from "../../infrastructure/database/migrations/001_initial_schema.js";
import { migration005 } from "../../infrastructure/database/migrations/005_add_track_artist_name.js";
import { migration011 } from "../../infrastructure/database/migrations/011_artist_radio_blacklist_and_gc.js";
import { migration013 } from "../../infrastructure/database/migrations/013_tracks_disc_number.js";
import { migration018 } from "../../infrastructure/database/migrations/018_artist_tags_and_similarity_index.js";

process.env.ACOUST_ID_API_KEY ||= "test";

const { getAutoplayTracks, normalizeArtistName } = await import(
  "./radioService.js"
);
const { radioRoutes } = await import("../../api/routes/radio.js");

function createAutoplayTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(migration001.up);
  migration005.up(db);
  migration011.up(db);
  migration013.up(db);
  migration018.up(db);

  const now = Math.floor(Date.now() / 1000);
  db.prepare("INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)").run(
    "u1",
    "Yuri",
    now,
  );
  return { db, now };
}

function insertArtist(
  db: Database.Database,
  id: string,
  name: string,
  now: number,
) {
  db.prepare(
    "INSERT INTO artists (id, name, origin, created_at) VALUES (?, ?, ?, ?)",
  ).run(id, name, "library", now);
}

function insertAlbum(
  db: Database.Database,
  id: string,
  artistId: string,
  title: string,
  now: number,
) {
  db.prepare(
    "INSERT INTO albums (id, artist_id, title, folder_path, year, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(id, artistId, title, `/music/${artistId}/${id}`, 2024, "library", now);
}

function insertTrack(
  db: Database.Database,
  id: string,
  albumId: string,
  title: string,
  artistName: string,
  now: number,
  options?: { filePath?: string | null; origin?: string; trackNumber?: number },
) {
  const filePath =
    options && "filePath" in options
      ? options.filePath
      : `/music/${albumId}/${id}.flac`;
  const origin = options?.origin ?? "library";
  const trackNumber = options?.trackNumber ?? 1;
  db.prepare(
    "INSERT INTO tracks (id, album_id, title, artist_name, file_path, track_number, duration, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(id, albumId, title, artistName, filePath, trackNumber, 200, origin, now);
}

function insertSimilarity(
  db: Database.Database,
  sourceName: string,
  targetName: string,
  score: number,
  now: number,
) {
  db.prepare(
    `INSERT INTO artist_similarities
      (source_artist_norm, target_artist_norm, target_name, match_score, provider, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    normalizeArtistName(sourceName),
    normalizeArtistName(targetName),
    targetName,
    score,
    "deezer",
    now,
  );
}

describe("SPEC-43 getAutoplayTracks & /api/radio/autoplay", () => {
  it("1. Contexto de álbum/faixa única: prioriza similares, depois outros álbuns do mesmo artista, sem fallback cego", async () => {
    const { db, now } = createAutoplayTestDb();

    insertArtist(db, "ar-a", "Artist Alpha", now);
    insertArtist(db, "ar-b", "Artist Beta", now);
    insertArtist(db, "ar-c", "Artist Gamma", now);

    insertAlbum(db, "al-a1", "ar-a", "Alpha Seed Album", now);
    insertAlbum(db, "al-a2", "ar-a", "Alpha Other Album", now);
    insertAlbum(db, "al-b1", "ar-b", "Beta Album", now);
    insertAlbum(db, "al-c1", "ar-c", "Gamma Album", now);

    insertTrack(db, "tr-a1", "al-a1", "Alpha One", "Artist Alpha", now);
    insertTrack(db, "tr-a2", "al-a2", "Alpha Deep Cut", "Artist Alpha", now);
    insertTrack(db, "tr-b1", "al-b1", "Beta Song", "Artist Beta", now);
    insertTrack(db, "tr-c1", "al-c1", "Gamma Song", "Artist Gamma", now);

    insertSimilarity(db, "Artist Alpha", "Artist Beta", 0.9, now);

    const tracks = await getAutoplayTracks("u1", ["tr-a1"], ["tr-a1"], 10, db);
    const ids = tracks.map((t) => t.id);

    assert.equal(ids.includes("tr-a1"), false);
    assert.equal(ids.includes("tr-c1"), false);
    assert.deepEqual([...ids].sort(), ["tr-a2", "tr-b1"]);
  });

  it("2. Playlist diversa (3+ artistas): agrega similares ponderados e prioriza interseção", async () => {
    const { db, now } = createAutoplayTestDb();

    insertArtist(db, "ar-1", "Seed One", now);
    insertArtist(db, "ar-2", "Seed Two", now);
    insertArtist(db, "ar-3", "Seed Three", now);
    insertArtist(db, "ar-shared", "Shared Bridge", now);
    insertArtist(db, "ar-solo", "Solo Neighbor", now);

    insertAlbum(db, "al-1", "ar-1", "A1", now);
    insertAlbum(db, "al-2", "ar-2", "A2", now);
    insertAlbum(db, "al-3", "ar-3", "A3", now);
    insertAlbum(db, "al-shared", "ar-shared", "AS", now);
    insertAlbum(db, "al-solo", "ar-solo", "AL", now);

    insertTrack(db, "tr-s1", "al-1", "S1", "Seed One", now);
    insertTrack(db, "tr-s2", "al-2", "S2", "Seed Two", now);
    insertTrack(db, "tr-s3", "al-3", "S3", "Seed Three", now);
    insertTrack(db, "tr-shared-1", "al-shared", "Bridge 1", "Shared Bridge", now);
    insertTrack(db, "tr-solo-1", "al-solo", "Solo 1", "Solo Neighbor", now);

    insertSimilarity(db, "Seed One", "Shared Bridge", 0.7, now);
    insertSimilarity(db, "Seed Two", "Shared Bridge", 0.7, now);
    insertSimilarity(db, "Seed Three", "Shared Bridge", 0.7, now);
    insertSimilarity(db, "Seed One", "Solo Neighbor", 0.5, now);

    const tracks = await getAutoplayTracks(
      "u1",
      ["tr-s1", "tr-s2", "tr-s3"],
      [],
      1,
      db,
    );
    assert.equal(tracks.length, 1);
    assert.equal(tracks[0].id, "tr-shared-1");
  });

  it("3. Blacklist extensa (> 50 IDs): respeita mais de 120 IDs em excludeIds", async () => {
    const { db, now } = createAutoplayTestDb();
    insertArtist(db, "ar-1", "Artist One", now);
    insertAlbum(db, "al-1", "ar-1", "Big Album", now);

    const excludeIds: string[] = [];
    for (let i = 1; i <= 125; i++) {
      const id = `tr-${i}`;
      insertTrack(db, id, "al-1", `Track ${i}`, "Artist One", now, {
        trackNumber: i,
      });
      if (i <= 120) excludeIds.push(id);
    }

    const tracks = await getAutoplayTracks("u1", ["tr-1"], excludeIds, 10, db);
    const ids = tracks.map((t) => t.id);

    assert.equal(ids.length, 5);
    for (const id of ids) {
      assert.equal(excludeIds.includes(id), false);
    }
    assert.deepEqual(
      new Set(ids),
      new Set(["tr-121", "tr-122", "tr-123", "tr-124", "tr-125"]),
    );
  });

  it("4. Deduplicação por normalizeTrackKey: bloqueia versão deluxe/duplicada", async () => {
    const { db, now } = createAutoplayTestDb();
    insertArtist(db, "ar-1", "Band X", now);
    insertAlbum(db, "al-std", "ar-1", "Standard", now);
    insertAlbum(db, "al-dlx", "ar-1", "Deluxe", now);

    insertTrack(db, "tr-std", "al-std", "Hit Song", "Band X", now);
    insertTrack(
      db,
      "tr-dlx",
      "al-dlx",
      "Hit Song (Deluxe Edition)",
      "Band X",
      now,
    );
    insertTrack(db, "tr-other", "al-dlx", "Another Song", "Band X", now);

    const tracks = await getAutoplayTracks("u1", ["tr-std"], ["tr-std"], 10, db);
    const ids = tracks.map((t) => t.id);

    assert.equal(ids.includes("tr-dlx"), false);
    assert.deepEqual(ids, ["tr-other"]);
  });

  it("5. Exaustão total: retorna [] quando todas as faixas elegíveis estão excluídas", async () => {
    const { db, now } = createAutoplayTestDb();
    insertArtist(db, "ar-1", "Artist One", now);
    insertAlbum(db, "al-1", "ar-1", "Album One", now);
    insertTrack(db, "tr-1", "al-1", "Song 1", "Artist One", now);
    insertTrack(db, "tr-2", "al-1", "Song 2", "Artist One", now);

    const tracks = await getAutoplayTracks(
      "u1",
      ["tr-1"],
      ["tr-1", "tr-2"],
      10,
      db,
    );
    assert.deepEqual(tracks, []);
  });

  it("6. Zero faixas sem arquivo em disco (file_path IS NULL) e respeito a user_blocked_artists", async () => {
    const { db, now } = createAutoplayTestDb();
    insertArtist(db, "ar-1", "Seed Artist", now);
    insertArtist(db, "ar-blocked", "Blocked Artist", now);
    insertArtist(db, "ar-ok", "Clean Artist", now);

    insertAlbum(db, "al-1", "ar-1", "Al 1", now);
    insertAlbum(db, "al-b", "ar-blocked", "Al B", now);
    insertAlbum(db, "al-ok", "ar-ok", "Al OK", now);

    insertTrack(db, "tr-seed", "al-1", "Seed", "Seed Artist", now);
    insertTrack(
      db,
      "tr-nodisk",
      "al-ok",
      "No Disk",
      "Clean Artist",
      now,
      { filePath: null },
    );
    insertTrack(
      db,
      "tr-blocked",
      "al-b",
      "Blocked Song",
      "Blocked Artist",
      now,
    );
    insertTrack(db, "tr-ok", "al-ok", "Clean Song", "Clean Artist", now);

    insertSimilarity(db, "Seed Artist", "Blocked Artist", 0.9, now);
    insertSimilarity(db, "Seed Artist", "Clean Artist", 0.8, now);

    db.prepare(
      "INSERT INTO user_blocked_artists (user_id, artist_name_norm, artist_name, created_at) VALUES (?, ?, ?, ?)",
    ).run("u1", normalizeArtistName("Blocked Artist"), "Blocked Artist", now);

    const tracks = await getAutoplayTracks("u1", ["tr-seed"], [], 10, db);
    assert.deepEqual(
      tracks.map((t) => t.id),
      ["tr-ok"],
    );
  });

  it("7. Retrocompatibilidade: aceita string única e rotas GET/POST /autoplay validam entrada", async () => {
    const { db, now } = createAutoplayTestDb();
    insertArtist(db, "ar-1", "Solo Artist", now);
    insertAlbum(db, "al-1", "ar-1", "Album", now);
    insertTrack(db, "tr-1", "al-1", "Track 1", "Solo Artist", now);
    insertTrack(db, "tr-2", "al-1", "Track 2", "Solo Artist", now);

    const tracks = await getAutoplayTracks("u1", "tr-1", [], 10, db);
    assert.deepEqual(
      tracks.map((t) => t.id),
      ["tr-2"],
    );

    const app = Fastify();
    app.decorateRequest("userId", "u1");
    await app.register(radioRoutes, { prefix: "/api/radio" });

    const badPost = await app.inject({
      method: "POST",
      url: "/api/radio/autoplay",
      payload: { seedTrackIds: [] },
    });
    assert.equal(badPost.statusCode, 400);

    const badGet = await app.inject({
      method: "GET",
      url: "/api/radio/autoplay",
    });
    assert.equal(badGet.statusCode, 400);

    await app.close();
  });

  it("8. 1º grau reverso (B -> A): SOAD aponta para Linkin Park, semente LP recomenda SOAD", async () => {
    const { db, now } = createAutoplayTestDb();
    insertArtist(db, "ar-lp", "Linkin Park", now);
    insertArtist(db, "ar-soad", "System of a Down", now);
    insertAlbum(db, "al-lp", "ar-lp", "Meteora", now);
    insertAlbum(db, "al-soad", "ar-soad", "Toxicity", now);
    insertTrack(db, "tr-lp", "al-lp", "Numb", "Linkin Park", now);
    insertTrack(db, "tr-soad", "al-soad", "Chop Suey", "System of a Down", now);

    // Apenas SOAD -> Linkin Park existe no grafo
    insertSimilarity(db, "System of a Down", "Linkin Park", 0.85, now);

    const tracks = await getAutoplayTracks("u1", ["tr-lp"], ["tr-lp"], 10, db);
    assert.deepEqual(
      tracks.map((t) => t.id),
      ["tr-soad"],
    );
  });

  it("9. 2º grau (A -> X <- B): LP e BMTH compartilham vizinho X fora da biblioteca; semente LP recomenda BMTH", async () => {
    const { db, now } = createAutoplayTestDb();
    insertArtist(db, "ar-lp", "Linkin Park", now);
    insertArtist(db, "ar-bmth", "Bring Me the Horizon", now);
    insertAlbum(db, "al-lp", "ar-lp", "Hybrid Theory", now);
    insertAlbum(db, "al-bmth", "ar-bmth", "Sempiternal", now);
    insertTrack(db, "tr-lp", "al-lp", "In the End", "Linkin Park", now);
    insertTrack(db, "tr-bmth", "al-bmth", "Can You Feel My Heart", "Bring Me the Horizon", now);

    // Papa Roach (X) não está na biblioteca local, mas conecta LP e BMTH
    insertSimilarity(db, "Linkin Park", "Papa Roach", 0.85, now);
    insertSimilarity(db, "Bring Me the Horizon", "Papa Roach", 0.80, now);

    const tracks = await getAutoplayTracks("u1", ["tr-lp"], ["tr-lp"], 10, db);
    assert.deepEqual(
      tracks.map((t) => t.id),
      ["tr-bmth"],
    );
  });

  it("10. Fim do fallback cego: biblioteca sem relação no grafo e sem faixas do mesmo artista retorna []", async () => {
    const { db, now } = createAutoplayTestDb();
    insertArtist(db, "ar-seed", "Bring Me The Horizon", now);
    insertArtist(db, "ar-rap", "FBC", now);
    insertArtist(db, "ar-pop", "BTS", now);

    insertAlbum(db, "al-seed", "ar-seed", "Sempiternal", now);
    insertAlbum(db, "al-rap", "ar-rap", "FBC Al", now);
    insertAlbum(db, "al-pop", "ar-pop", "BTS Al", now);

    insertTrack(db, "tr-seed", "al-seed", "Seed", "Bring Me The Horizon", now);
    insertTrack(db, "tr-rap", "al-rap", "Rap Track", "FBC", now);
    insertTrack(db, "tr-pop", "al-pop", "Pop Track", "BTS", now);

    const tracks = await getAutoplayTracks("u1", ["tr-seed"], ["tr-seed"], 10, db);
    assert.deepEqual(tracks, []);
  });
});
