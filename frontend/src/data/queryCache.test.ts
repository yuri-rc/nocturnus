import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

const qc = (await import(
  new URL("./queryCache.ts", import.meta.url).href
)) as typeof import("./queryCache");

const {
  clearQueryCache,
  fetchCachedQuery,
  getCachedQueryData,
  invalidateDomains,
  isQueryFresh,
  patchQueryData,
  subscribeQuery,
} = qc;

describe("queryCache", () => {
  beforeEach(() => {
    clearQueryCache();
  });

  it("returns fresh cached data without calling fetcher again", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { items: [1, 2, 3] };
    };

    const first = await fetchCachedQuery("albums:u1", ["library"], fetcher, {
      staleTimeMs: 45_000,
    });
    const second = await fetchCachedQuery("albums:u1", ["library"], fetcher, {
      staleTimeMs: 45_000,
    });

    assert.equal(calls, 1);
    assert.deepEqual(first, { items: [1, 2, 3] });
    assert.deepEqual(second, { items: [1, 2, 3] });
    assert.equal(isQueryFresh("albums:u1", 45_000), true);
  });

  it("coalesces concurrent in-flight requests for the same key", async () => {
    let calls = 0;
    let resolveFetch!: (value: string) => void;
    const fetcher = () => {
      calls += 1;
      return new Promise<string>((resolve) => {
        resolveFetch = resolve;
      });
    };

    const p1 = fetchCachedQuery("home:u1", ["home"], fetcher);
    const p2 = fetchCachedQuery("home:u1", ["home"], fetcher);

    assert.equal(calls, 1);
    assert.equal(p1, p2);

    resolveFetch("ok");
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1, "ok");
    assert.equal(r2, "ok");
  });

  it("invalidates only matching domains and notifies mounted subscribers", async () => {
    await fetchCachedQuery("playlists:u1", ["playlists"], async () => ["p1"]);
    await fetchCachedQuery("settings:u1", ["blocked_artists"], async () => ["b1"]);

    let playlistInvalidated = 0;
    let settingsInvalidated = 0;
    const unsub1 = subscribeQuery(
      "playlists:u1",
      ["playlists"],
      () => {},
      () => {
        playlistInvalidated += 1;
      },
    );
    const unsub2 = subscribeQuery(
      "settings:u1",
      ["blocked_artists"],
      () => {},
      () => {
        settingsInvalidated += 1;
      },
    );

    invalidateDomains("playlists");

    assert.equal(isQueryFresh("playlists:u1", 45_000), false);
    assert.equal(isQueryFresh("settings:u1", 45_000), true);
    assert.equal(playlistInvalidated, 1);
    assert.equal(settingsInvalidated, 0);

    unsub1();
    unsub2();
  });

  it("discards stale in-flight response when clearQueryCache increments epoch", async () => {
    let resolveOld!: (value: string) => void;
    const oldPromise = fetchCachedQuery("artists:u1", ["library"], () => {
      return new Promise<string>((resolve) => {
        resolveOld = resolve;
      });
    });

    clearQueryCache();
    resolveOld("old-profile-data");
    await oldPromise;

    assert.equal(getCachedQueryData("artists:u1"), undefined);
  });

  it("marks entry invalidated if domain changed while request was in-flight", async () => {
    let resolveFetch!: (value: string[]) => void;
    const p = fetchCachedQuery("favorites:u1", ["favorites"], () => {
      return new Promise<string[]>((resolve) => {
        resolveFetch = resolve;
      });
    });

    // Mutation happens before GET resolves
    invalidateDomains("favorites");
    resolveFetch(["t1"]);
    await p;

    assert.deepEqual(getCachedQueryData("favorites:u1"), ["t1"]);
    assert.equal(isQueryFresh("favorites:u1", 45_000), false);
  });

  it("supports patchQueryData for optimistic updates and respects staleTimeMs", async () => {
    await fetchCachedQuery("favorites:u1", ["favorites"], async () => ["a", "b"]);
    let updatedCount = 0;
    const unsub = subscribeQuery(
      "favorites:u1",
      ["favorites"],
      () => {
        updatedCount += 1;
      },
      () => {},
    );

    patchQueryData<string[]>("favorites:u1", (prev) => prev.filter((x) => x !== "a"));
    assert.deepEqual(getCachedQueryData<string[]>("favorites:u1"), ["b"]);
    assert.equal(updatedCount, 1);

    const future = Date.now() + 50_000;
    assert.equal(isQueryFresh("favorites:u1", 45_000, future), false);
    unsub();
  });
});
