import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DomainEventBus } from "./eventBus.js";

describe("DomainEventBus", () => {
  it("delivers typed payloads to multiple listeners and supports unsubscribe/off", () => {
    const bus = new DomainEventBus();
    const receivedA: string[] = [];
    const receivedB: string[] = [];

    const unsubA = bus.on("artist:library-ready", (p) => {
      receivedA.push(`${p.artistId}:${p.artistName}`);
    });
    const listenerB = (p: { artistId: string; artistName: string }) => {
      receivedB.push(`${p.artistId}:${p.artistName}`);
    };
    bus.on("artist:library-ready", listenerB);

    bus.emit("artist:library-ready", { artistId: "a1", artistName: "One" });
    assert.deepEqual(receivedA, ["a1:One"]);
    assert.deepEqual(receivedB, ["a1:One"]);

    unsubA();
    bus.emit("artist:library-ready", { artistId: "a2", artistName: "Two" });
    assert.deepEqual(receivedA, ["a1:One"]);
    assert.deepEqual(receivedB, ["a1:One", "a2:Two"]);

    bus.off("artist:library-ready", listenerB);
    bus.emit("artist:library-ready", { artistId: "a3", artistName: "Three" });
    assert.deepEqual(receivedB, ["a1:One", "a2:Two"]);
  });

  it("isolates synchronous and async listener errors without affecting emitter or sibling listeners", async () => {
    const bus = new DomainEventBus();
    const calls: string[] = [];
    const origWarn = console.warn;
    const warnings: unknown[][] = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args);
    };

    try {
      bus.on("job:failed", () => {
        calls.push("sync-throw");
        throw new Error("sync boom");
      });
      bus.on("job:failed", async () => {
        calls.push("async-reject");
        throw new Error("async boom");
      });
      bus.on("job:failed", (p) => {
        calls.push(`ok:${p.jobId}`);
      });

      assert.doesNotThrow(() => {
        bus.emit("job:failed", {
          jobId: "j-1",
          jobType: "radio",
          error: "network",
        });
      });

      await new Promise((resolve) => setTimeout(resolve, 20));

      assert.deepEqual(calls, ["sync-throw", "async-reject", "ok:j-1"]);
      assert.equal(warnings.length, 2);
    } finally {
      console.warn = origWarn;
    }
  });
});
