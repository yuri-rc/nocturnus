import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalAlbumKey,
  deduplicateCanonicalAlbums,
  stripAlbumEditionSuffixes,
} from "./albumDedup.js";
import { mergeArtistDiscography } from "./catalogIdentityService.js";

test("stripAlbumEditionSuffixes remove edições mantendo obras distintas", () => {
  assert.equal(stripAlbumEditionSuffixes("Sempiternal (Expanded Edition)"), "Sempiternal");
  assert.equal(stripAlbumEditionSuffixes("Sempiternal (Deluxe)"), "Sempiternal");
  assert.equal(stripAlbumEditionSuffixes("Meteora (20th Anniversary Edition)"), "Meteora");
  assert.equal(stripAlbumEditionSuffixes("Numb (2023 Remaster)"), "Numb");
  assert.equal(stripAlbumEditionSuffixes("Live at Wembley"), "Live at Wembley");
  assert.equal(stripAlbumEditionSuffixes("Sempiternal (Live)"), "Sempiternal (Live)");
  assert.equal(stripAlbumEditionSuffixes("Post Human (Acoustic)"), "Post Human (Acoustic)");
});

test("deduplicateCanonicalAlbums colapsa variantes preservando ano original, explicit e lossless", () => {
  const result = deduplicateCanonicalAlbums([
    {
      title: "Sempiternal (Clean)",
      artist: "Bring Me The Horizon",
      albumType: "album",
      year: 2013,
      totalTracks: 11,
      explicit: false,
      mediaTags: ["LOSSLESS"],
      popularity: 0.7,
    },
    {
      title: "Sempiternal (Dolby Atmos)",
      artist: "Bring Me The Horizon",
      albumType: "album",
      year: 2021,
      totalTracks: 11,
      explicit: true,
      mediaTags: ["DOLBY_ATMOS"],
      popularity: 0.7,
    },
    {
      title: "Sempiternal (Expanded Edition)",
      artist: "Bring Me The Horizon",
      albumType: "album",
      year: 2014,
      totalTracks: 13,
      explicit: true,
      mediaTags: ["LOSSLESS"],
      popularity: 0.72,
    },
    {
      title: "Sempiternal",
      artist: "Bring Me The Horizon",
      albumType: "album",
      year: 2013,
      totalTracks: 11,
      explicit: true,
      mediaTags: ["LOSSLESS"],
      popularity: 0.71,
    },
  ]);

  assert.equal(result.length, 1);
  assert.equal(result[0].title, "Sempiternal (Expanded Edition)");
  assert.equal(result[0].year, 2013);
  assert.equal(result[0].explicit, true);
});

test("deduplicateCanonicalAlbums preserva obras distintas (Live, Acoustic, Remix, Vol. 1/2, Single 1-track)", () => {
  const result = deduplicateCanonicalAlbums([
    { title: "Sempiternal", artist: "BMTH", albumType: "album", totalTracks: 11 },
    { title: "Sempiternal (Live)", artist: "BMTH", albumType: "album", totalTracks: 11 },
    { title: "Sempiternal (Acoustic)", artist: "BMTH", albumType: "album", totalTracks: 11 },
    { title: "Sempiternal (Remixes)", artist: "BMTH", albumType: "album", totalTracks: 8 },
    { title: "Sempiternal Vol. 1", artist: "BMTH", albumType: "album", totalTracks: 6 },
    { title: "Sempiternal Vol. 2", artist: "BMTH", albumType: "album", totalTracks: 6 },
    { title: "Sempiternal", artist: "BMTH", albumType: "single", totalTracks: 1 },
  ]);

  assert.equal(result.length, 7);
  assert.notEqual(
    canonicalAlbumKey("BMTH", "Sempiternal", "album", 11),
    canonicalAlbumKey("BMTH", "Sempiternal", "single", 1),
  );
});

test("mergeArtistDiscography preserva álbum local baixado ao mesclar variante externa (SPEC-41)", () => {
  const merged = mergeArtistDiscography({
    localAlbums: [
      {
        id: "local-1",
        external_id: null,
        title: "Sempiternal",
        artist_id: "ar-1",
        artist_name: "Bring Me The Horizon",
        year: 2013,
        total_tracks: 11,
        downloaded_tracks: 11,
        disc_count: 1,
      },
    ],
    catalogAlbums: [
      {
        externalId: "td:19291979",
        title: "Sempiternal (Expanded Edition)",
        artist: "Bring Me The Horizon",
        albumType: "album",
        year: 2014,
        totalTracks: 13,
      },
      {
        externalId: "dz:99999",
        title: "Sempiternal (Deluxe)",
        artist: "Bring Me The Horizon",
        albumType: "album",
        year: 2013,
        totalTracks: 13,
      },
    ],
  });

  assert.equal(merged.length, 1);
  assert.equal(merged[0].localAlbumId, "local-1");
  assert.equal(merged[0].downloaded_tracks, 11);
});
