import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter, createSemaphore } from "./asyncLimiter.js";

describe("asyncLimiter", () => {
  it("limits concurrent executions and maintains FIFO order", async () => {
    const sem = createSemaphore(2);
    let active = 0;
    let peak = 0;
    const startedOrder: number[] = [];

    const tasks = [1, 2, 3, 4, 5].map((id) =>
      sem.run(async () => {
        startedOrder.push(id);
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 25));
        active -= 1;
        return id;
      }),
    );

    assert.equal(sem.getActiveCount(), 2);
    assert.equal(sem.getPendingCount(), 3);

    const results = await Promise.all(tasks);
    assert.deepEqual(results, [1, 2, 3, 4, 5]);
    assert.deepEqual(startedOrder, [1, 2, 3, 4, 5]);
    assert.equal(peak, 2);
    assert.equal(sem.getActiveCount(), 0);
    assert.equal(sem.getPendingCount(), 0);
  });

  it("releases slot even when a task throws", async () => {
    const sem = createSemaphore(1);

    await assert.rejects(
      () =>
        sem.run(async () => {
          throw new Error("boom");
        }),
      /boom/,
    );

    assert.equal(sem.getActiveCount(), 0);
    assert.equal(sem.getPendingCount(), 0);

    const value = await sem.run(async () => "recovered");
    assert.equal(value, "recovered");
  });

  it("enforces minimum interval between consecutive rate-limited starts", async () => {
    const limiter = createRateLimiter(40);
    const startTimes: number[] = [];

    await Promise.all(
      [1, 2, 3].map(() =>
        limiter.schedule(async () => {
          startTimes.push(Date.now());
        }),
      ),
    );

    assert.equal(startTimes.length, 3);
    assert.ok(
      startTimes[1] - startTimes[0] >= 35,
      `expected gap >= 35ms, got ${startTimes[1] - startTimes[0]}ms`,
    );
    assert.ok(
      startTimes[2] - startTimes[1] >= 35,
      `expected gap >= 35ms, got ${startTimes[2] - startTimes[1]}ms`,
    );
  });
});
