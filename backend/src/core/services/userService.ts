import type Database from "better-sqlite3";
import {
  generateId,
  getDb,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import {
  createUser as insertUser,
  deleteUser as removeUser,
  findUserById,
  listUsedProfileColors,
  listUsers as queryUsers,
  updateUser as persistUserUpdate,
} from "../../infrastructure/repositories/userRepository.js";
import { NotFoundError, ValidationError } from "../errors/domainErrors.js";

export const PROFILE_COLORS = [
  "#521A41",
  "#2B4C7E",
  "#1F6F5B",
  "#7A3E26",
  "#4A3F78",
  "#6B2D5C",
  "#2E5A44",
  "#7C5222",
  "#355C7D",
  "#5C3D2E",
];

export function pickProfileColor(db: Database.Database = getDb()): string {
  const usedColors = listUsedProfileColors(db);
  const used = new Set(usedColors.map((c) => c.toUpperCase()));
  const available = PROFILE_COLORS.filter((c) => !used.has(c.toUpperCase()));
  const pool = available.length > 0 ? available : PROFILE_COLORS;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function listUsers(db: Database.Database = getDb()): any[] {
  return queryUsers(db);
}

export function createUser(
  body: any,
  db: Database.Database = getDb(),
): any {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 32) {
    throw new ValidationError(
      "name is required and must be at most 32 characters",
    );
  }
  const color = pickProfileColor(db);
  return insertUser(
    {
      id: generateId(),
      name,
      avatarUrl: body.avatarUrl || null,
      color,
      createdAt: nowSeconds(),
    },
    db,
  );
}

export function getUserById(
  id: string,
  db: Database.Database = getDb(),
): any {
  const user = findUserById(id, db);
  if (!user) {
    throw new NotFoundError("Not Found");
  }
  return user;
}

export function updateUser(
  id: string,
  body: any,
  db: Database.Database = getDb(),
): any {
  const existing = findUserById(id, db);
  if (!existing) {
    throw new NotFoundError("Not Found");
  }
  const patch: { name?: string; avatarUrl?: string | null } = {};
  if (body?.name !== undefined) {
    patch.name = String(body.name).trim();
  }
  if (body?.avatarUrl !== undefined) {
    patch.avatarUrl = body.avatarUrl || null;
  }
  if (patch.name === undefined && patch.avatarUrl === undefined) {
    throw new ValidationError("Nothing to update");
  }
  return persistUserUpdate(id, patch, db);
}

export function deleteUser(
  id: string,
  db: Database.Database = getDb(),
): void {
  const removed = removeUser(id, db);
  if (!removed) {
    throw new NotFoundError("Not Found");
  }
}
