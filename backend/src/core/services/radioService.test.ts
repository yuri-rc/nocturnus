import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CandidateTrack } from "./radioService.js";

process.env.SPOTIFY_CLIENT_ID ||= "test";
process.env.SPOTIFY_CLIENT_SECRET ||= "test";
process.env.LASTFM_API_KEY ||= "test";
process.env.ACOUST_ID_API_KEY ||= "test";

const { interleaveByArtist, selectRadioCandidates } = await import(
  "./radioService.js"
);

function makeCandidate(
  source: CandidateTrack["source"],
  artist: string,
  index: number,
  options?: { trackId?: string; score?: number },
): CandidateTrack {
  const norm = artist.toLowerCase();
  return {
    source,
    trackId: options?.trackId ?? (source === "discovery" ? undefined : `${norm}-${index}`),
    artistName: artist,
    artistNameNorm: norm,
    title: `${artist} Track ${index}`,
    score: options?.score ?? 1 - index * 0.01,
    trackKey: `${norm}::${norm} track ${index}`,
  };
}

describe("radioService mix & ordering", () => {
  it("interleaveByArtist distribui proporcionalmente sem adjacência nem blocos contíguos", () => {
    const items: CandidateTrack[] = [];
    for (let i = 0; i < 12; i++) {
      items.push(makeCandidate("seed", "Bring Me The Horizon", i));
    }
    for (let a = 0; a < 6; a++) {
      for (let i = 0; i < 3; i++) {
        items.push(makeCandidate("local_similar", `Local Artist ${a}`, i));
      }
    }
    for (let a = 0; a < 7; a++) {
      const count = a < 6 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        items.push(makeCandidate("discovery", `Discovery Artist ${a}`, i));
      }
    }

    assert.equal(items.length, 50);

    const ordered = interleaveByArtist(items);

    assert.equal(ordered.length, 50);
    assert.deepEqual(
      new Set(ordered.map((x) => x.trackKey)),
      new Set(items.map((x) => x.trackKey)),
    );

    for (let i = 1; i < ordered.length; i++) {
      assert.notEqual(
        ordered[i].artistNameNorm,
        ordered[i - 1].artistNameNorm,
        `Artistas adjacentes repetidos na posição ${i}: ${ordered[i].artistName}`,
      );
    }

    const firstHalfSources = new Set(ordered.slice(0, 25).map((x) => x.source));
    const secondHalfSources = new Set(ordered.slice(25).map((x) => x.source));
    for (const src of ["seed", "local_similar", "discovery"] as const) {
      assert.ok(firstHalfSources.has(src), `Primeira metade deve conter ${src}`);
      assert.ok(secondHalfSources.has(src), `Segunda metade deve conter ${src}`);
    }
  });

  it("selectRadioCandidates compõe os 3 buckets respeitando teto de novos downloads", () => {
    const seed = Array.from({ length: 30 }, (_, i) =>
      makeCandidate("seed", "Bring Me The Horizon", i),
    );
    const local = Array.from({ length: 6 }, (_, a) =>
      Array.from({ length: 5 }, (_, i) =>
        makeCandidate("local_similar", `Local ${a}`, i),
      ),
    ).flat();
    const discovery = Array.from({ length: 10 }, (_, a) =>
      Array.from({ length: 4 }, (_, i) =>
        makeCandidate("discovery", `Discovery ${a}`, i),
      ),
    ).flat();

    const selected = selectRadioCandidates(seed, local, discovery, "bring me the horizon");

    assert.equal(selected.length, 50);
    const seedCount = selected.filter((c) => c.source === "seed").length;
    const localCount = selected.filter((c) => c.source === "local_similar").length;
    const discoveryCount = selected.filter((c) => c.source === "discovery").length;
    const newDownloads = selected.filter((c) => !c.trackId).length;

    assert.equal(seedCount, 12);
    assert.equal(localCount, 18);
    assert.equal(discoveryCount, 20);
    assert.ok(newDownloads <= 20);
  });

  it("selectRadioCandidates amplia similares locais até 6/artista e limita semente a 16 quando discovery está vazio", () => {
    const seed = Array.from({ length: 40 }, (_, i) =>
      makeCandidate("seed", "Bring Me The Horizon", i),
    );
    const local = Array.from({ length: 5 }, (_, a) =>
      Array.from({ length: 8 }, (_, i) =>
        makeCandidate("local_similar", `Local ${a}`, i),
      ),
    ).flat();

    const selected = selectRadioCandidates(seed, local, [], "bring me the horizon");

    assert.equal(selected.length, 46); // 5*6 locais (30) + 16 semente
    const seedCount = selected.filter((c) => c.source === "seed").length;
    assert.equal(seedCount, 16);

    const perLocal = new Map<string, number>();
    for (const c of selected) {
      if (c.source === "local_similar") {
        perLocal.set(c.artistNameNorm, (perLocal.get(c.artistNameNorm) || 0) + 1);
      }
    }
    for (const [artist, cnt] of perLocal.entries()) {
      assert.equal(cnt, 6, `${artist} deveria expandir para 6 faixas na compensação`);
    }
  });

  it("selectRadioCandidates usa faixas da semente normalmente se não houver nenhum similar", () => {
    const seed = Array.from({ length: 30 }, (_, i) =>
      makeCandidate("seed", "Solo Artist", i),
    );

    const selected = selectRadioCandidates(seed, [], [], "solo artist");
    assert.equal(selected.length, 30);
  });
});
