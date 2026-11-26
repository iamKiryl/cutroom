import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createExportTables } from "./video-exports.ts";
import { createVideoTables } from "./video-store.ts";

export function openStore(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT NOT NULL,
      password_hash TEXT, role TEXT NOT NULL CHECK(role IN ('user', 'admin'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS login_attempts (
      key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS publications (
      project_id TEXT PRIMARY KEY REFERENCES projects(id), title TEXT NOT NULL,
      author TEXT NOT NULL, cover_url TEXT NOT NULL, preview TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS materials (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
      name TEXT NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS materials_project ON materials(project_id);
    INSERT OR IGNORE INTO users(id, name, role) VALUES ('cutroom-demo', 'Cutroom', 'user');
    INSERT OR IGNORE INTO projects VALUES ('audio-player', 'cutroom-demo', 'Audio Player · демо', 0);
    INSERT OR IGNORE INTO publications VALUES (
      'audio-player', 'Audio Player · демо', 'Cutroom', '/audio-player-cover.png', 'audio-player'
    );
  `);
  createVideoTables(db);
  createExportTables(db);
  return db;
}
