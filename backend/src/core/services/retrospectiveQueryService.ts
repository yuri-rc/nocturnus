import type Database from "better-sqlite3";
import { config } from "../../config/index.js";
import { getDb } from "../../infrastructure/database/client.js";
import {
  findUserRetrospectiveSnapshot,
  listUserRetrospectiveSnapshots,
  markRetrospectiveSnapshotSeen,
  type RetrospectiveSnapshotRow,
} from "../../infrastructure/repositories/retrospectiveSnapshotRepository.js";
import {
  DomainError,
  NotFoundError,
  UnauthorizedError,
} from "../errors/domainErrors.js";
import type { PeriodType } from "../types/retrospective.js";
import { RetrospectiveService } from "./retrospectiveService.js";

export interface RetrospectiveHighlight {
  periodType: string;
  periodKey: string;
  periodLabel: string;
  reason: "unseen" | "recent";
}

export function pickRetrospectiveHighlight(
  rows: RetrospectiveSnapshotRow[],
  now: Date = new Date(),
): RetrospectiveHighlight | null {
  const candidates = rows.map((r) => ({
    ...r,
    payload: JSON.parse(r.payload_json),
  }));

  const brtMonth = parseInt(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      month: "2-digit",
    }).format(now),
    10,
  );

  if (brtMonth === 12) {
    const unseenAnnual = candidates.find(
      (c) => c.period_type === "annual" && !c.seen_at,
    );
    if (unseenAnnual) {
      return {
        periodType: unseenAnnual.period_type,
        periodKey: unseenAnnual.period_key,
        periodLabel: unseenAnnual.payload.periodLabel,
        reason: "unseen",
      };
    }
  }

  const unseen = candidates.find((c) => !c.seen_at);
  if (unseen) {
    return {
      periodType: unseen.period_type,
      periodKey: unseen.period_key,
      periodLabel: unseen.payload.periodLabel,
      reason: "unseen",
    };
  }

  const nowMs = now.getTime();
  const recent = candidates.find((c) => {
    const diffDays = (nowMs - c.generated_at) / (1000 * 3600 * 24);
    return c.period_type === "monthly" ? diffDays <= 7 : diffDays <= 30;
  });

  if (recent) {
    return {
      periodType: recent.period_type,
      periodKey: recent.period_key,
      periodLabel: recent.payload.periodLabel,
      reason: "recent",
    };
  }

  return null;
}

export function listAvailableRetrospectives(
  userId: string | undefined,
  opts: { db?: Database.Database; now?: Date } = {},
) {
  if (!userId) {
    throw new UnauthorizedError("Unauthorized");
  }
  const db = opts.db ?? getDb();
  const now = opts.now ?? new Date();
  const rows = listUserRetrospectiveSnapshots(userId, db);

  const available = rows.map((r) => {
    const payload = JSON.parse(r.payload_json);
    return {
      periodType: r.period_type,
      periodKey: r.period_key,
      periodLabel: payload.periodLabel,
      generatedAt: r.generated_at,
      seenAt: r.seen_at,
    };
  });

  const highlight = pickRetrospectiveHighlight(rows, now);
  return { available, highlight };
}

export async function getDebugMockRetrospective(
  periodTypeParam: string | undefined,
  opts: { db?: Database.Database; nodeEnv?: string } = {},
) {
  const nodeEnv = opts.nodeEnv ?? config.nodeEnv;
  if (nodeEnv === "production") {
    throw new NotFoundError("Not Found");
  }
  const periodType: PeriodType =
    periodTypeParam === "monthly" ? "monthly" : "annual";
  const db = opts.db ?? getDb();
  const service = new RetrospectiveService(db);
  try {
    return await service.buildDebugMockRetrospective(periodType);
  } catch (err: any) {
    throw new DomainError(err?.message || "Failed to build debug mock", 500);
  }
}

export function getRetrospectiveSnapshot(
  userId: string | undefined,
  periodType: string,
  periodKey: string,
  db: Database.Database = getDb(),
) {
  if (!userId) {
    throw new UnauthorizedError("Unauthorized");
  }
  const row = findUserRetrospectiveSnapshot(userId, periodType, periodKey, db);
  if (!row) {
    throw new NotFoundError("Retrospective not found");
  }
  return {
    payload: JSON.parse(row.payload_json),
    seenAt: row.seen_at,
  };
}

export function markRetrospectiveSeen(
  userId: string | undefined,
  periodType: string,
  periodKey: string,
  db: Database.Database = getDb(),
) {
  if (!userId) {
    throw new UnauthorizedError("Unauthorized");
  }
  const now = Date.now();
  const updated = markRetrospectiveSnapshotSeen(
    userId,
    periodType,
    periodKey,
    now,
    db,
  );
  if (!updated) {
    throw new NotFoundError("Retrospective not found");
  }
  return { ok: true, seenAt: now };
}
