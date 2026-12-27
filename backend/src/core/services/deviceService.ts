import type Database from "better-sqlite3";
import {
  generateId,
  getDb,
  nowSeconds,
} from "../../infrastructure/database/client.js";
import {
  createDevice as insertDevice,
  deleteUserDevice,
  findUserDeviceById,
  listUserDevices as queryUserDevices,
  updateDevice as persistDeviceUpdate,
} from "../../infrastructure/repositories/deviceRepository.js";
import { NotFoundError, ValidationError } from "../errors/domainErrors.js";

export function listDevices(
  userId: string,
  db: Database.Database = getDb(),
): any[] {
  return queryUserDevices(userId, db);
}

export function createDevice(
  userId: string,
  body: any,
  db: Database.Database = getDb(),
): any {
  if (!body?.name?.trim()) {
    throw new ValidationError("name is required");
  }
  return insertDevice(
    {
      id: generateId(),
      userId,
      name: body.name.trim(),
      type: body.type || null,
      lastSeenAt: nowSeconds(),
      isActive: 1,
    },
    db,
  );
}

export function getDeviceById(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
): any {
  const device = findUserDeviceById(id, userId, db);
  if (!device) {
    throw new NotFoundError("Not Found");
  }
  return device;
}

export function updateDevice(
  userId: string,
  id: string,
  body: any,
  db: Database.Database = getDb(),
): any {
  const existing = findUserDeviceById(id, userId, db);
  if (!existing) {
    throw new NotFoundError("Not Found");
  }
  const patch: {
    name?: string;
    type?: unknown;
    isActive?: number;
    lastSeenAt: number;
  } = { lastSeenAt: nowSeconds() };
  if (body?.name !== undefined) {
    patch.name = String(body.name).trim();
  }
  if (body?.type !== undefined) {
    patch.type = body.type;
  }
  if (body?.isActive !== undefined) {
    patch.isActive = body.isActive ? 1 : 0;
  }
  return persistDeviceUpdate(id, patch, db);
}

export function deleteDevice(
  userId: string,
  id: string,
  db: Database.Database = getDb(),
): void {
  const removed = deleteUserDevice(id, userId, db);
  if (!removed) {
    throw new NotFoundError("Not Found");
  }
}
