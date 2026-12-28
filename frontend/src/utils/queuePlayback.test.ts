import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  insertAddToQueue,
  insertPlayNext,
  clearManualQueueItems,
  adjustManualQueueOnIndexChange,
  adjustManualQueueOnRemove,
  adjustManualQueueOnMove,
  buildShuffledQueue,
  restoreUnshuffledQueue,
  clampManualQueueCount,
} from "./queuePlayback";

const t = (id: string) => ({ id });
const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe("queuePlayback manual priority queue", () => {
  it("starts queue at index 0 with manualQueueCount 0 when empty", () => {
    const res = insertAddToQueue([], -1, 0, [t("x1"), t("x2")]);
    assert.deepEqual(ids(res.queue), ["x1", "x2"]);
    assert.equal(res.currentIndex, 0);
    assert.equal(res.manualQueueCount, 0);
    assert.equal(res.insertedCount, 2);

    const resPlayNext = insertPlayNext([], 0, [t("p1"), t("p2")]);
    assert.deepEqual(ids(resPlayNext.queue), ["p1", "p2"]);
    assert.equal(resPlayNext.currentIndex, 0);
    assert.equal(resPlayNext.manualQueueCount, 0);
    assert.equal(resPlayNext.insertedCount, 2);
  });

  it("enqueues consecutive addToQueue calls in FIFO order before context", () => {
    const base = [t("A"), t("B"), t("C")];
    const r1 = insertAddToQueue(base, 0, 0, [t("X1")]);
    assert.deepEqual(ids(r1.queue), ["A", "X1", "B", "C"]);
    assert.equal(r1.manualQueueCount, 1);

    const r2 = insertAddToQueue(r1.queue, r1.currentIndex, r1.manualQueueCount, [
      t("X2"),
    ]);
    assert.deepEqual(ids(r2.queue), ["A", "X1", "X2", "B", "C"]);
    assert.equal(r2.manualQueueCount, 2);
  });

  it("inserts consecutive playNext calls in LIFO order at head of manual zone", () => {
    const base = [t("A"), t("B"), t("C")];
    const r1 = insertPlayNext(base, 0, [t("X1")], 0);
    assert.deepEqual(ids(r1.queue), ["A", "X1", "B", "C"]);
    assert.equal(r1.manualQueueCount, 1);

    const r2 = insertPlayNext(r1.queue, r1.currentIndex, [t("X2")], r1.manualQueueCount);
    assert.deepEqual(ids(r2.queue), ["A", "X2", "X1", "B", "C"]);
    assert.equal(r2.manualQueueCount, 2);
  });

  it("handles combined addToQueue and playNext scenario deterministically", () => {
    const base = [t("current"), t("album2"), t("album3")];
    let r = insertAddToQueue(base, 0, 0, [t("X1")]);
    r = insertAddToQueue(r.queue, r.currentIndex, r.manualQueueCount, [t("X2")]);
    r = insertPlayNext(r.queue, r.currentIndex, [t("U1")], r.manualQueueCount);
    r = insertAddToQueue(r.queue, r.currentIndex, r.manualQueueCount, [t("X3")]);
    r = insertPlayNext(r.queue, r.currentIndex, [t("U2")], r.manualQueueCount);

    assert.deepEqual(ids(r.queue), [
      "current",
      "U2",
      "U1",
      "X1",
      "X2",
      "X3",
      "album2",
      "album3",
    ]);
    assert.equal(r.currentIndex, 0);
    assert.equal(r.manualQueueCount, 5);
  });

  it("preserves internal order and deduplicates incoming blocks", () => {
    const base = [t("A"), t("B")];
    const r1 = insertAddToQueue(base, 0, 0, [t("X1"), t("X2"), t("X1")]);
    assert.deepEqual(ids(r1.queue), ["A", "X1", "X2", "B"]);
    assert.equal(r1.manualQueueCount, 2);
    assert.equal(r1.insertedCount, 2);

    const r2 = insertPlayNext(
      r1.queue,
      r1.currentIndex,
      [t("P1"), t("P2"), t("P2")],
      r1.manualQueueCount,
    );
    assert.deepEqual(ids(r2.queue), ["A", "P1", "P2", "X1", "X2", "B"]);
    assert.equal(r2.manualQueueCount, 4);
    assert.equal(r2.insertedCount, 2);
  });

  it("moves existing context or manual tracks without duplicating or corrupting currentIndex", () => {
    const base = [t("A"), t("X1"), t("X2"), t("B"), t("C")];
    const pulled = insertAddToQueue(base, 0, 2, [t("C")]);
    assert.deepEqual(ids(pulled.queue), ["A", "X1", "X2", "C", "B"]);
    assert.equal(pulled.currentIndex, 0);
    assert.equal(pulled.manualQueueCount, 3);

    const rotated = insertAddToQueue(
      pulled.queue,
      pulled.currentIndex,
      pulled.manualQueueCount,
      [t("X1")],
    );
    assert.deepEqual(ids(rotated.queue), ["A", "X2", "C", "X1", "B"]);
    assert.equal(rotated.currentIndex, 0);
    assert.equal(rotated.manualQueueCount, 3);

    const fromPast = insertAddToQueue(
      [t("P0"), t("A"), t("X1"), t("B")],
      1,
      1,
      [t("P0")],
    );
    assert.deepEqual(ids(fromPast.queue), ["A", "X1", "P0", "B"]);
    assert.equal(fromPast.currentIndex, 0);
    assert.equal(fromPast.manualQueueCount, 2);
  });

  it("is a no-op when enqueuing the currently playing track", () => {
    const base = [t("A"), t("X1"), t("B")];
    const resAdd = insertAddToQueue(base, 0, 1, [t("A")]);
    assert.deepEqual(ids(resAdd.queue), ["A", "X1", "B"]);
    assert.equal(resAdd.insertedCount, 0);
    assert.equal(resAdd.manualQueueCount, 1);

    const resNext = insertPlayNext(base, 0, [t("A")], 1);
    assert.deepEqual(ids(resNext.queue), ["A", "X1", "B"]);
    assert.equal(resNext.insertedCount, 0);
    assert.equal(resNext.manualQueueCount, 1);
  });

  it("adjusts manualQueueCount on index transitions", () => {
    assert.equal(adjustManualQueueOnIndexChange(0, 1, 2, 5), 1);
    assert.equal(adjustManualQueueOnIndexChange(0, 2, 2, 5), 0);
    assert.equal(adjustManualQueueOnIndexChange(0, 3, 2, 5), 0);
    assert.equal(adjustManualQueueOnIndexChange(2, 1, 2, 5), 0);
    assert.equal(adjustManualQueueOnIndexChange(2, 2, 2, 5), 2);
  });

  it("adjusts manualQueueCount on remove", () => {
    // remove manual item
    assert.equal(adjustManualQueueOnRemove(0, 1, 2, 5), 1);
    // remove current item when manual > 0
    assert.equal(adjustManualQueueOnRemove(0, 0, 2, 5), 1);
    // remove context item
    assert.equal(adjustManualQueueOnRemove(0, 4, 2, 5), 2);
    // remove past item
    assert.equal(adjustManualQueueOnRemove(2, 0, 1, 5), 1);
  });

  it("adjusts manualQueueCount on move", () => {
    // [A(0), X1(1), X2(2), B(3), C(4)], manual=2
    // drag manual X1(1) to context(4) -> leaves manual -> 1
    assert.equal(adjustManualQueueOnMove(0, 0, 1, 4, 2, 5), 1);
    // drag context B(3) into manual(1) -> enters manual -> 3
    assert.equal(adjustManualQueueOnMove(0, 0, 3, 1, 2, 5), 3);
    // reorder within manual (1 -> 2) -> stays 2
    assert.equal(adjustManualQueueOnMove(0, 0, 1, 2, 2, 5), 2);
    // reorder within context (3 -> 4) -> stays 2
    assert.equal(adjustManualQueueOnMove(0, 0, 3, 4, 2, 5), 2);
  });

  it("clears only manual slice and keeps current + context intact", () => {
    const base = [t("P0"), t("A"), t("X1"), t("X2"), t("B"), t("C")];
    const cleared = clearManualQueueItems(base, 1, 2);
    assert.deepEqual(ids(cleared.queue), ["P0", "A", "B", "C"]);
    assert.equal(cleared.currentIndex, 1);
    assert.equal(cleared.manualQueueCount, 0);
    assert.equal(cleared.removedCount, 2);
    assert.deepEqual(cleared.removedIds, ["X1", "X2"]);
  });

  it("preserves manual zone intact when enabling and disabling shuffle", () => {
    const base = [t("P0"), t("A"), t("X1"), t("X2"), t("B"), t("C"), t("D")];
    const seededRandom = () => 0.37;
    const shuffled = buildShuffledQueue(base, 1, seededRandom, 2);
    assert.equal(shuffled[0].id, "A");
    assert.deepEqual(ids(shuffled.slice(1, 3)), ["X1", "X2"]);
    assert.deepEqual(ids(shuffled).sort(), ids(base).sort());

    const snapshot = [t("P0"), t("A"), t("B"), t("C"), t("D")];
    const restored = restoreUnshuffledQueue(snapshot, shuffled, "A", 2);
    assert.equal(restored.queue[restored.currentIndex].id, "A");
    assert.deepEqual(
      ids(
        restored.queue.slice(
          restored.currentIndex + 1,
          restored.currentIndex + 1 + restored.manualQueueCount,
        ),
      ),
      ["X1", "X2"],
    );
    assert.equal(restored.manualQueueCount, 2);
    assert.equal(clampManualQueueCount(2, 1, 5), 0);
  });
});
