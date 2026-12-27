import type Database from "better-sqlite3";
import { getDb } from "../database/client.js";

export function listUsers(db: Database.Database = getDb()): any[] {
  return db.prepare("SELECT * FROM users ORDER BY created_at ASC").all() as any[];
}

export function listUsedProfileColors(db: Database.Database = getDb()): string[] {
  const rows = db
    .prepare("SELECT color FROM users WHERE color IS NOT NULL AND color != ''")
    .all() as Array<{ color: string }>;
  return rows.map((r) => r.color);
}

export function findUserById(
  id: string,
  db: Database.Database = getDb(),
): any | null {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  return row || null;
}

export function createUser(
  input: {
    id: string;
    name: string;
    avatarUrl: string | null;
    color: string;
    createdAt: number;
  },
  db: Database.Database = getDb(),
): any {
  db.prepare(
    "INSERT INTO users (id, name, avatar_url, color, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(input.id, input.name, input.avatarUrl, input.color, input.createdAt);
  return db.prepare("SELECT * FROM users WHERE id = ?").get(input.id);
}

export function updateUser(
  id: string,
  patch: { name?: string; avatarUrl?: string | null },
  db: Database.Database = getDb(),
): any {
  const fields: string[] = [];
  const values: unknown[] = [];
  if (patch.name !== undefined) {
    fields.push("name = ?");
    values.push(patch.name);
  }
  if (patch.avatarUrl !== undefined) {
    fields.push("avatar_url = ?");
    values.push(patch.avatarUrl);
  }
  if (fields.length > 0) {
    values.push(id);
    db.prepare(`UPDATE users SET ${fields.join(", ")} WHERE id = ?`).run(
      ...values,
    );
  }
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id);
}

export function deleteUser(
  id: string,
  db: Database.Database = getDb(),
): boolean {
  const result = db.prepare("DELETE FROM users WHERE id = ?").run(id);
  return result.changes > 0;
}
