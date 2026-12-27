import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type {
  ExternalAlbumCatalog,
  ExternalArtistCatalogPage,
  ExternalCatalogProvider,
} from "../../core/contracts/catalogProvider.js";
import { CatalogProviderChain } from "./catalogProviderRegistry.js";

function makeStubProvider(
  overrides: Partial<ExternalCatalogProvider> & {
    name: "tidal" | "deezer";
    prefix: "td:" | "dz:";
  },
): ExternalCatalogProvider {
  const defaultArtistPage: ExternalArtistCatalogPage = {
    artist: { externalId: `${overrides.prefix}1`, name: "Artist" },
    albums: [],
    nextCursor: null,
    hasMore: false,
  };
  const defaultAlbum: ExternalAlbumCatalog = {
    album: {
      externalId: `${overrides.prefix}10`,
      title: "Album",
      artist: "Artist",
      albumType: "album",
    },
    tracks: [],
  };
  return {
    isAvailable: () => true,
    searchArtists: async () => [],
    searchAlbums: async () => [],
    searchTracks: async () => [],
    getArtistCatalog: async () => defaultArtistPage,
    getAlbumCatalog: async () => defaultAlbum,
    ...overrides,
  };
}

describe("CatalogProviderChain", () => {
  it("uses primary strategy when available and does not call secondary", async () => {
    let secondaryCalled = false;
    const primary = makeStubProvider({
      name: "tidal",
      prefix: "td:",
      searchArtists: async () => [{ name: "Daft Punk", externalId: "td:1" }],
      searchAlbums: async () => [
        { title: "Discovery", artist: "Daft Punk", externalId: "td:10" },
      ],
      searchTracks: async () => [
        { title: "One More Time", artist: "Daft Punk", externalId: "td:100" },
      ],
    });
    const secondary = makeStubProvider({
      name: "deezer",
      prefix: "dz:",
      searchArtists: async () => {
        secondaryCalled = true;
        return [{ name: "Fallback", externalId: "dz:2" }];
      },
      searchAlbums: async () => {
        secondaryCalled = true;
        return [];
      },
      searchTracks: async () => {
        secondaryCalled = true;
        return [];
      },
    });

    const chain = new CatalogProviderChain([primary, secondary]);
    const artists = await chain.searchArtists("daft");
    const albums = await chain.searchAlbums("discovery");
    const tracks = await chain.searchTracks("one more time");

    assert.equal(artists[0].externalId, "td:1");
    assert.equal(albums[0].externalId, "td:10");
    assert.equal(tracks[0].externalId, "td:100");
    assert.equal(secondaryCalled, false);
  });

  it("falls back to secondary when primary is unavailable or throws", async () => {
    const unavailablePrimary = makeStubProvider({
      name: "tidal",
      prefix: "td:",
      isAvailable: () => false,
      searchArtists: async () => {
        throw new Error("should not be called");
      },
    });
    const secondary = makeStubProvider({
      name: "deezer",
      prefix: "dz:",
      searchArtists: async () => [{ name: "Muse", externalId: "dz:55" }],
      searchAlbums: async () => [
        { title: "Absolution", artist: "Muse", externalId: "dz:550" },
      ],
      searchTracks: async () => [
        { title: "Hysteria", artist: "Muse", externalId: "dz:5500" },
      ],
    });

    const chain1 = new CatalogProviderChain([unavailablePrimary, secondary]);
    assert.equal((await chain1.searchArtists("muse"))[0].externalId, "dz:55");

    const failingPrimary = makeStubProvider({
      name: "tidal",
      prefix: "td:",
      searchAlbums: async () => {
        throw new Error("429 rate limited");
      },
      searchTracks: async () => {
        throw new Error("timeout");
      },
    });
    const chain2 = new CatalogProviderChain([failingPrimary, secondary]);
    assert.equal(
      (await chain2.searchAlbums("absolution"))[0].externalId,
      "dz:550",
    );
    assert.equal(
      (await chain2.searchTracks("hysteria"))[0].externalId,
      "dz:5500",
    );
  });

  it("routes getExternalArtistCatalog by externalId prefix", async () => {
    const seen: string[] = [];
    const tidal = makeStubProvider({
      name: "tidal",
      prefix: "td:",
      getArtistCatalog: async (rawId) => {
        seen.push(`tidal:${rawId}`);
        return {
          artist: { externalId: `td:${rawId}`, name: "Tidal Artist" },
          albums: [],
          nextCursor: null,
          hasMore: false,
        };
      },
    });
    const deezer = makeStubProvider({
      name: "deezer",
      prefix: "dz:",
      getArtistCatalog: async (rawId) => {
        seen.push(`deezer:${rawId}`);
        return {
          artist: { externalId: `dz:${rawId}`, name: "Deezer Artist" },
          albums: [],
          nextCursor: null,
          hasMore: false,
        };
      },
    });

    const chain = new CatalogProviderChain([tidal, deezer]);
    const a1 = await chain.getExternalArtistCatalog("td:123");
    const a2 = await chain.getExternalArtistCatalog("dz:456");

    assert.equal(a1.artist.name, "Tidal Artist");
    assert.equal(a2.artist.name, "Deezer Artist");
    assert.deepEqual(seen, ["tidal:123", "deezer:456"]);
  });

  it("falls back in getExternalAlbumCatalog and getAlbumTracks using hints", async () => {
    let fallbackQuery = "";
    const tidal = makeStubProvider({
      name: "tidal",
      prefix: "td:",
      getAlbumCatalog: async () => {
        throw new Error("tidal down");
      },
    });
    const deezer = makeStubProvider({
      name: "deezer",
      prefix: "dz:",
      findAlbumIdByQuery: async (query) => {
        fallbackQuery = query;
        return "777";
      },
      getAlbumCatalog: async (rawId) => ({
        album: {
          externalId: `dz:${rawId}`,
          title: "Homework",
          artist: "Daft Punk",
          albumType: "album",
        },
        tracks: [
          {
            externalId: "dz:t1",
            title: "Daftendirekt",
            artist: "Daft Punk",
            trackNumber: 1,
            discNumber: 1,
          },
        ],
      }),
    });

    const chain = new CatalogProviderChain([tidal, deezer]);
    const tracks = await chain.getAlbumTracks("td:999", {
      title: "Homework",
      artist: "Daft Punk",
    });

    assert.equal(fallbackQuery, "Homework Daft Punk");
    assert.equal(tracks.length, 1);
    assert.equal(tracks[0].externalId, "dz:t1");
  });

  it("caches responses in memory and respects bypassMemoryCache", async () => {
    let calls = 0;
    const tidal = makeStubProvider({
      name: "tidal",
      prefix: "td:",
      getAlbumCatalog: async (rawId) => {
        calls += 1;
        return {
          album: {
            externalId: `td:${rawId}`,
            title: `Album v${calls}`,
            artist: "Artist",
            albumType: "album",
          },
          tracks: [],
        };
      },
    });

    const chain = new CatalogProviderChain([tidal]);
    const first = await chain.getExternalAlbumCatalog("td:42");
    const cached = await chain.getExternalAlbumCatalog("td:42");
    const bypassed = await chain.getExternalAlbumCatalog("td:42", {
      bypassMemoryCache: true,
    });

    assert.equal(calls, 2);
    assert.equal(first.album.title, "Album v1");
    assert.equal(cached.album.title, "Album v1");
    assert.equal(bypassed.album.title, "Album v2");
  });
});
