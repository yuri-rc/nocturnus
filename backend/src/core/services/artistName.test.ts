import assert from "node:assert/strict";
import test from "node:test";
import { extractPrimaryArtist } from "./artistName.js";

test("extractPrimaryArtist splits comma-joined credits to primary artist", () => {
  assert.equal(extractPrimaryArtist("FBC, Go Dassisti"), "FBC");
  assert.equal(extractPrimaryArtist("$uicideboy$, Pouya"), "$uicideboy$");
  assert.equal(
    extractPrimaryArtist("2xKo, Spiritbox, Courtney LaPlante, Joe Ford"),
    "2xKo",
  );
  assert.equal(
    extractPrimaryArtist("twenty one pilots, Arcane, League of Legends"),
    "twenty one pilots",
  );
  assert.equal(extractPrimaryArtist("Spiritbox"), "Spiritbox");
  assert.equal(extractPrimaryArtist(""), "");
});

test("extractPrimaryArtist preserves known band names containing commas", () => {
  assert.equal(extractPrimaryArtist("Tyler, The Creator"), "Tyler, The Creator");
  assert.equal(
    extractPrimaryArtist("Tyler, The Creator, Kali Uchis"),
    "Tyler, The Creator",
  );
  assert.equal(extractPrimaryArtist("Earth, Wind & Fire"), "Earth, Wind & Fire");
});
