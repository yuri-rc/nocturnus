import assert from "node:assert/strict";
import test from "node:test";
import {
  isTitleCompatible,
  normalizeTrackText,
  verifyDownloadedAudio,
} from "./audioVerificationService.js";

test("normalizeTrackText maps stylized $ to s", () => {
  assert.equal(normalizeTrackText("$outh $ide $uicide"), "south side suicide");
  assert.equal(normalizeTrackText("South Side $uicide"), "south side suicide");
  assert.equal(normalizeTrackText("Maple $yrup"), "maple syrup");
  assert.equal(normalizeTrackText("Limp Wri$t"), "limp wrist");
  assert.equal(normalizeTrackText("Lemon $lime"), "lemon slime");
});

test("isTitleCompatible accepts stylized $, 1-char typo, and symbol-only titles", () => {
  assert.equal(isTitleCompatible(["$outh $ide $uicide"], "South Side $uicide"), true);
  assert.equal(isTitleCompatible(["Maple Syrup"], "Maple $yrup"), true);
  assert.equal(isTitleCompatible(["Limp Wrist"], "Limp Wri$t"), true);
  assert.equal(isTitleCompatible(["Lemon Slime"], "Lemon $lime"), true);
  assert.equal(isTitleCompatible(["Phanton Menace"], "Phantom Menace"), true);
  assert.equal(isTitleCompatible(["¿ (feat. Halsey)"], "¿"), true);
});

test("isTitleCompatible still rejects genuinely different or numbered titles", () => {
  assert.equal(isTitleCompatible(["Maple Syrup"], "Completely Different Song"), false);
  assert.equal(isTitleCompatible(["Interlude 12"], "Interlude 13"), false);
  assert.equal(isTitleCompatible(["Chapter 12"], "Chapter 13"), false);
  assert.equal(isTitleCompatible(["¿ (feat. Halsey)"], "?"), false);
});

test("verifyDownloadedAudio accepts alternate catalog subtitle when base title, artist, and duration match", async () => {
  const result = await verifyDownloadedAudio(
    "/tmp/fake.m4a",
    {
      title: "Evolution (Pretty Good Movie / Pretty Good Theory)",
      artist: "$uicideboy$",
      duration: 130,
    },
    {
      enabled: true,
      apiKey: "test-key",
      minScore: 0.85,
      timeoutMs: 5000,
      extractFingerprint: async () => ({ duration: 130, fingerprint: "fp" }),
      lookupCandidates: async () => [
        {
          score: 0.99,
          recordings: [
            {
              id: "rec-1",
              title: "Evolution (I Love That Movie)",
              artists: ["$uicideboy$"],
            },
          ],
        },
      ],
    },
  );
  assert.equal(result.verdict, "verified");
  assert.equal(result.reason, "base_title_artist_match");
});

test("verifyDownloadedAudio rejects version-qualifier conflict on parentheticals", async () => {
  const result = await verifyDownloadedAudio(
    "/tmp/fake.m4a",
    {
      title: "Evolution (Acoustic)",
      artist: "$uicideboy$",
      duration: 130,
    },
    {
      enabled: true,
      apiKey: "test-key",
      minScore: 0.85,
      timeoutMs: 5000,
      extractFingerprint: async () => ({ duration: 130, fingerprint: "fp" }),
      lookupCandidates: async () => [
        {
          score: 0.99,
          recordings: [
            {
              id: "rec-2",
              title: "Evolution (Remix)",
              artists: ["$uicideboy$"],
            },
          ],
        },
      ],
    },
  );
  assert.equal(result.verdict, "mismatch");
});
