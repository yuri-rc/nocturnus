import type Database from "better-sqlite3";
import { getDb, nowSeconds } from "../../infrastructure/database/client.js";
import {
  deleteFavorite,
  insertFavorite,
  listUserFavorites,
  trackExistsById,
} from "../../infrastructure/repositories/favoriteRepository.js";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../errors/domainErrors.js";
import { promoteTrackToLibrary } from "./radioService.js";

export interface FavoriteServiceOptions {
  db?: Database.Database;
  promoteTrack?: (trackId: string) => void;
}

export function listFavorites(
  userId: string,
  db: Database.Database = getDb(),
): any[] {
  return listUserFavorites(userId, db);
}

export function addFavorite(
  userId: string,
  trackId: unknown,
  opts: FavoriteServiceOptions = {},
): { userId: string; trackId: string } {
  if (!trackId || typeof trackId !== "string") {
    throw new ValidationError("trackId is required");
  }
  const db = opts.db ?? getDb();
  const promote = opts.promoteTrack ?? promoteTrackToLibrary;

  if (!trackExistsById(trackId, db)) {
    throw new NotFoundError("Track not found");
  }

  try {
    insertFavorite(userId, trackId, nowSeconds(), db);
    promote(trackId);
    return { userId, trackId };
  } catch (err: any) {
    if (err?.message?.includes("UNIQUE")) {
      promote(trackId);
      throw new ConflictError("Already in favorites");
    }
    throw err;
  }
}

export function removeFavorite(
  userId: string,
  trackId: string,
  db: Database.Database = getDb(),
): void {
  const removed = deleteFavorite(userId, trackId, db);
  if (!removed) {
    throw new NotFoundError("Not Found");
  }
}
