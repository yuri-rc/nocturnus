import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { config } from "../../config/index.js";

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (db) return db;
  const dir = path.dirname(config.dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  db = new Database(config.dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("synchronous = NORMAL");
  db.pragma("busy_timeout = 5000");
  return db;
}

export function generateId(): string {
  return crypto.randomBytes(9).toString("base64url");
}

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}
