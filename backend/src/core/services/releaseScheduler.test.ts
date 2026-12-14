import test from "node:test";
import assert from "node:assert/strict";
import {
  computeNextDailyRunDelayMs,
  getBrtDateTimeParts,
  shouldRunBootCatchup,
} from "./releaseScheduler.js";

test("computeNextDailyRunDelayMs agenda para o mesmo dia BRT antes das 06:30", () => {
  // 2026-12-13 05:00 BRT == 2026-12-13 08:00 UTC
  const nowMs = Date.UTC(2026, 11, 13, 8, 0, 0);
  const delayMs = computeNextDailyRunDelayMs(nowMs, "06:30");
  assert.equal(delayMs, 90 * 60 * 1000);
});

test("computeNextDailyRunDelayMs agenda para o dia seguinte BRT após as 06:30", () => {
  // 2026-12-13 07:00 BRT == 2026-12-13 10:00 UTC
  const nowMs = Date.UTC(2026, 11, 13, 10, 0, 0);
  const delayMs = computeNextDailyRunDelayMs(nowMs, "06:30");
  assert.equal(delayMs, 23.5 * 60 * 60 * 1000);

  const targetParts = getBrtDateTimeParts(nowMs + delayMs);
  assert.equal(targetParts.dateStr, "2026-12-14");
  assert.equal(targetParts.hour, 6);
  assert.equal(targetParts.minute, 30);
});

test("computeNextDailyRunDelayMs trata virada de mês/ano em BRT", () => {
  // 2026-12-31 22:00 BRT == 2027-01-01 01:00 UTC
  const nowMs = Date.UTC(2027, 0, 1, 1, 0, 0);
  const delayMs = computeNextDailyRunDelayMs(nowMs, "06:30");
  const targetParts = getBrtDateTimeParts(nowMs + delayMs);
  assert.equal(targetParts.dateStr, "2027-01-01");
  assert.equal(targetParts.hour, 6);
  assert.equal(targetParts.minute, 30);
});

test("shouldRunBootCatchup respeita janela 06:30 BRT e idempotência diária", () => {
  // 05:30 BRT -> antes da janela, nunca roda catch-up
  const beforeWindow = Date.UTC(2026, 11, 13, 8, 30, 0);
  assert.equal(shouldRunBootCatchup(beforeWindow, null, "06:30"), false);
  assert.equal(shouldRunBootCatchup(beforeWindow, "2026-12-12", "06:30"), false);

  // 08:00 BRT -> após a janela
  const afterWindow = Date.UTC(2026, 11, 13, 11, 0, 0);
  assert.equal(shouldRunBootCatchup(afterWindow, null, "06:30"), true);
  assert.equal(shouldRunBootCatchup(afterWindow, "2026-12-12", "06:30"), true);
  // Já rodou hoje -> não dispara novamente em restart
  assert.equal(shouldRunBootCatchup(afterWindow, "2026-12-13", "06:30"), false);
});
