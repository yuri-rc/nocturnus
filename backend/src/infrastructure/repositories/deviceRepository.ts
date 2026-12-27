import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export function listUserDevices(
  userId: string,
  db: Database.Database = getDb(),
): any[] {
  return db
    .prepare(
      "SELECT * FROM devices WHERE user_id = ? ORDER BY last_seen_at DESC",
    )
    .all(userId) as any[];
}

export function findUserDeviceById(
  id: string,
  userId: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db
    .prepare("SELECT * FROM devices WHERE id = ? AND user_id = ?")
    .get(id, userId);
  return row || null;
}

export function createDevice(
  input: {
    id: string;
    userId: string;
    name: string;
    type: string | null;
    lastSeenAt: number;
    isActive: number;
  },
  db: Database.Database = getDb(),
): any {
  db.prepare(
    "INSERT INTO devices (id, user_id, name, type, last_seen_at, is_active) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(
    input.id,
    input.userId,
    input.name,
    input.type,
    input.lastSeenAt,
    input.isActive,
  );
  return db.prepare("SELECT * FROM devices WHERE id = ?").get(input.id);
}

export function updateDevice(
  id: string,
  patch: {
    name?: string;
    type?: unknown;
    isActive?: number;
    lastSeenAt: number;
  },
  db: Database.Database = getDb(),
): any {
  const fields: string[] = [];
  const values: unknown[] = [];
  if (patch.name !== undefined) {
    fields.push("name = ?");
    values.push(patch.name);
  }
  if (patch.type !== undefined) {
    fields.push("type = ?");
    values.push(patch.type);
  }
  if (patch.isActive !== undefined) {
    fields.push("is_active = ?");
    values.push(patch.isActive);
  }
  fields.push("last_seen_at = ?");
  values.push(patch.lastSeenAt);
  values.push(id);
  db.prepare(`UPDATE devices SET ${fields.join(", ")} WHERE id = ?`).run(
    ...values,
  );
  return db.prepare("SELECT * FROM devices WHERE id = ?").get(id);
}

export function deleteUserDevice(
  id: string,
  userId: string,
  db: Database.Database = getDb(),
): boolean {
  const result = db
    .prepare("DELETE FROM devices WHERE id = ? AND user_id = ?")
    .run(id, userId);
  return result.changes > 0;
}
