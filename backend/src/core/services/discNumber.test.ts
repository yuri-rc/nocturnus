import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseDiscNumber, compareMultiDiscTracks } from "./discNumber.js";

describe("parseDiscNumber", () => {
  it("retorna inteiros positivos válidos diretamente", () => {
    assert.equal(parseDiscNumber(1), 1);
    assert.equal(parseDiscNumber(2), 2);
    assert.equal(parseDiscNumber(10), 10);
    assert.equal(parseDiscNumber(2.9), 2);
  });

  it("extrai o número do disco de strings com barra ou zeros à esquerda", () => {
    assert.equal(parseDiscNumber("2/3"), 2);
    assert.equal(parseDiscNumber("02"), 2);
    assert.equal(parseDiscNumber(" 3 / 4 "), 3);
    assert.equal(parseDiscNumber("1"), 1);
  });

  it("faz fallback para 1 em valores inválidos, nulos ou não positivos", () => {
    assert.equal(parseDiscNumber(0), 1);
    assert.equal(parseDiscNumber(-1), 1);
    assert.equal(parseDiscNumber(null), 1);
    assert.equal(parseDiscNumber(undefined), 1);
    assert.equal(parseDiscNumber(""), 1);
    assert.equal(parseDiscNumber("   "), 1);
    assert.equal(parseDiscNumber("0/2"), 1);
    assert.equal(parseDiscNumber("abc"), 1);
    assert.equal(parseDiscNumber(NaN), 1);
    assert.equal(parseDiscNumber(Infinity), 1);
    assert.equal(parseDiscNumber({}), 1);
  });
});

describe("compareMultiDiscTracks", () => {
  it("ordena estritamente por disc_number ASC, track_number ASC, title ASC", () => {
    const input = [
      { disc_number: 2, track_number: 1, title: "B1" },
      { disc_number: 1, track_number: 2, title: "A2" },
      { disc_number: 1, track_number: 1, title: "A1" },
      { disc_number: 2, track_number: 2, title: "B2" },
    ];
    const sorted = [...input].sort(compareMultiDiscTracks);
    assert.deepEqual(
      sorted.map((t) => `${t.disc_number}-${t.track_number}`),
      ["1-1", "1-2", "2-1", "2-2"],
    );
  });
});
