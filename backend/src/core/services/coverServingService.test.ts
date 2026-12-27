import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import { migration001 } from "../../infrastructure/database/migrations/001_initial_schema.js";
import { migration002 } from "../../infrastructure/database/migrations/002_fix_file_path_nullable.js";
import { migration005 } from "../../infrastructure/database/migrations/005_add_track_artist_name.js";
import { ForbiddenError, NotFoundError } from "../errors/domainErrors.js";
import {
  detectImageContentType,
  getAlbumCover,
  getArtistCover,
  getStaticCoverByRelativePath,
  getTrackCover,
} from "./coverServingService.js";

function createMinimalDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(migration001.up);
  db.exec(migration002.up);
  migration005.up(db);
  return db;
}

describe("coverServingService", () => {
  it("detectImageContentType identifies PNG, JPEG, WEBP and GIF", () => {
    assert.equal(
      detectImageContentType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])),
      "image/png",
    );
    assert.equal(
      detectImageContentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])),
      "image/jpeg",
    );
    assert.equal(
      detectImageContentType(Buffer.from("RIFF0000WEBPVP8 ", "ascii")),
      "image/webp",
    );
    assert.equal(
      detectImageContentType(Buffer.from("GIF89a", "ascii")),
      "image/gif",
    );
  });

  it("serves static covers from tmpdir and blocks path traversal with ForbiddenError", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "nocturnus-covers-"));
    const cacheDir = path.join(tmpRoot, "cache");
    const libDir = path.join(tmpRoot, "lib");
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.mkdirSync(libDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, "ok.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    try {
      const ok = getStaticCoverByRelativePath("ok.png", {
        coversCacheDir: cacheDir,
        musicLibraryPath: libDir,
      });
      assert.equal(ok.contentType, "image/png");
      if ("destroy" in ok.body) {
        const stream = ok.body;
        await new Promise<void>((resolve) => {
          stream.once("close", () => resolve());
          stream.destroy();
        });
      }

      assert.throws(
        () =>
          getStaticCoverByRelativePath("../secret.png", {
            coversCacheDir: cacheDir,
            musicLibraryPath: libDir,
          }),
        ForbiddenError,
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("throws NotFoundError for missing track, album, or artist covers", async () => {
    const db = createMinimalDb();
    await assert.rejects(() => getTrackCover("missing", db), NotFoundError);
    await assert.rejects(() => getAlbumCover("missing", db), NotFoundError);
    await assert.rejects(() => getArtistCover("missing", db), NotFoundError);
  });
});
