import { config } from "../../config/index.js";

export interface Semaphore {
  run<T>(fn: () => Promise<T>): Promise<T>;
  getActiveCount(): number;
  getPendingCount(): number;
}

export function createSemaphore(maxConcurrency: number): Semaphore {
  const limit = Math.max(1, Math.floor(maxConcurrency) || 1);
  let active = 0;
  const waiters: Array<() => void> = [];

  const acquire = (): Promise<void> => {
    if (active < limit) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      waiters.push(() => {
        active += 1;
        resolve();
      });
    });
  };

  const release = (): void => {
    active = Math.max(0, active - 1);
    const next = waiters.shift();
    if (next) next();
  };

  return {
    async run<T>(fn: () => Promise<T>): Promise<T> {
      await acquire();
      try {
        return await fn();
      } finally {
        release();
      }
    },
    getActiveCount: () => active,
    getPendingCount: () => waiters.length,
  };
}

export interface RateLimiter {
  schedule<T>(fn: () => Promise<T>): Promise<T>;
}

export function createRateLimiter(minIntervalMs: number): RateLimiter {
  const interval = Math.max(0, Math.floor(minIntervalMs) || 0);
  let chain: Promise<void> = Promise.resolve();
  let lastStartAt = 0;

  return {
    schedule<T>(fn: () => Promise<T>): Promise<T> {
      const waitTurn = chain.then(async () => {
        if (interval > 0 && lastStartAt > 0) {
          const elapsed = Date.now() - lastStartAt;
          const remaining = interval - elapsed;
          if (remaining > 0) {
            await new Promise((resolve) => setTimeout(resolve, remaining));
          }
        }
        lastStartAt = Date.now();
      });
      chain = waitTurn.catch(() => {});
      return waitTurn.then(() => fn());
    },
  };
}

export const downloadCpuLimiter: Semaphore = createSemaphore(
  config.downloadCpuConcurrency,
);
