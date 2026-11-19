import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from './config';

fs.mkdirSync(config.dataDir, { recursive: true });
export const db = new Database(path.join(config.dataDir, 'tickets.db'));
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS fare_cache (
    key TEXT PRIMARY KEY,
    fetched_at INTEGER NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS monitors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    params TEXT NOT NULL,
    target_price REAL,
    drop_pct REAL NOT NULL DEFAULT 10,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    last_run_at TEXT,
    last_price REAL,
    last_summary TEXT,
    last_alert_price REAL
  );
  CREATE TABLE IF NOT EXISTS price_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monitor_id INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
    checked_at TEXT NOT NULL,
    price REAL,
    summary TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_history_monitor ON price_history(monitor_id, checked_at);
  CREATE TABLE IF NOT EXISTS api_usage (
    provider TEXT NOT NULL,
    month TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (provider, month)
  );
`);
db.pragma('foreign_keys = ON');

export function cacheGet<T>(key: string, maxAgeMs: number): T | null {
  const row = db.prepare('SELECT fetched_at, payload FROM fare_cache WHERE key = ?').get(key) as
    | { fetched_at: number; payload: string }
    | undefined;
  if (!row || Date.now() - row.fetched_at > maxAgeMs) return null;
  return JSON.parse(row.payload) as T;
}

export function cacheSet(key: string, value: unknown): void {
  db.prepare(
    'INSERT INTO fare_cache (key, fetched_at, payload) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET fetched_at = excluded.fetched_at, payload = excluded.payload',
  ).run(key, Date.now(), JSON.stringify(value));
}

const month = () => new Date().toISOString().slice(0, 7);

export function usageGet(provider: string): number {
  const row = db.prepare('SELECT count FROM api_usage WHERE provider = ? AND month = ?').get(provider, month()) as
    | { count: number }
    | undefined;
  return row?.count ?? 0;
}

export function usageBump(provider: string): void {
  db.prepare(
    'INSERT INTO api_usage (provider, month, count) VALUES (?, ?, 1) ON CONFLICT(provider, month) DO UPDATE SET count = count + 1',
  ).run(provider, month());
}
