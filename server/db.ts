// Accounts, sessions and saved games in SQLite (Node's built-in driver).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Appearance, Garage, Progress } from '../shared/protocol.ts';

export interface UserRow {
  id: number;
  email: string;
  password: string | null;
  google_sub: string | null;
  created_at: number;
}
export interface ProfileRow {
  user_id: number;
  name: string;
  appearance: Appearance;
  progress: Progress;
  home_plot: number | null;
  saved_at: number | null;
  created_at: number;
  /** Cars kept in the garage at home; null until the first visit after garages arrived. */
  garage: Garage | null;
}

export const DEFAULT_PROGRESS: Progress = Object.freeze({
  cash: 500,
  xp: 0,
  missions: [],
  bestTime: null,
  distance: 0,
  car: { kind: 'sports', color: 0x7ac9bb },
  stats: { coop: 0, races: 0, kills: 0 },
}) as Progress;

export class Store {
  readonly db: DatabaseSync;
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password TEXT,
        google_sub TEXT UNIQUE,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
      CREATE TABLE IF NOT EXISTS profiles (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        appearance TEXT NOT NULL,
        progress TEXT NOT NULL,
        home_plot INTEGER,
        saved_at INTEGER,
        created_at INTEGER NOT NULL
      );
    `);
    // Added with garages: databases from before get the column in place.
    const columns = this.db.prepare('PRAGMA table_info(profiles)').all() as { name: string }[];
    if (!columns.some((c) => c.name === 'garage'))
      this.db.exec('ALTER TABLE profiles ADD COLUMN garage TEXT');
  }
  close() {
    this.db.close();
  }
  userByEmail(email: string) {
    return this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
  }
  userByGoogle(sub: string) {
    return this.db.prepare('SELECT * FROM users WHERE google_sub = ?').get(sub) as
      UserRow | undefined;
  }
  userById(id: number) {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  }
  createUser(email: string, password: string | null, googleSub: string | null) {
    const result = this.db
      .prepare('INSERT INTO users (email, password, google_sub, created_at) VALUES (?, ?, ?, ?)')
      .run(email, password, googleSub, Date.now());
    return this.userById(Number(result.lastInsertRowid))!;
  }
  linkGoogle(userId: number, sub: string) {
    this.db.prepare('UPDATE users SET google_sub = ? WHERE id = ?').run(sub, userId);
  }
  createSession(tokenHash: string, userId: number, ttl: number) {
    const now = Date.now();
    this.db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
      )
      .run(tokenHash, userId, now + ttl, now);
  }
  sessionUser(tokenHash: string) {
    const row = this.db
      .prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as { user_id: number; expires_at: number } | undefined;
    if (!row) return null;
    if (row.expires_at < Date.now()) {
      this.deleteSession(tokenHash);
      return null;
    }
    return this.userById(row.user_id) ?? null;
  }
  deleteSession(tokenHash: string) {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }
  purgeSessions() {
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  }
  profile(userId: number): ProfileRow | null {
    const row = this.db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(userId) as
      | (Omit<ProfileRow, 'appearance' | 'progress' | 'garage'> & {
          appearance: string;
          progress: string;
          garage: string | null;
        })
      | undefined;
    if (!row) return null;
    return {
      ...row,
      appearance: JSON.parse(row.appearance),
      progress: { ...DEFAULT_PROGRESS, ...JSON.parse(row.progress) },
      garage: row.garage ? JSON.parse(row.garage) : null,
    };
  }
  nameTaken(name: string, exceptUser: number) {
    return !!this.db
      .prepare('SELECT 1 FROM profiles WHERE name = ? AND user_id != ?')
      .get(name, exceptUser);
  }
  createProfile(userId: number, name: string, appearance: Appearance) {
    this.db
      .prepare(
        'INSERT INTO profiles (user_id, name, appearance, progress, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(userId, name, JSON.stringify(appearance), JSON.stringify(DEFAULT_PROGRESS), Date.now());
  }
  updateIdentity(userId: number, name: string, appearance: Appearance) {
    this.db
      .prepare('UPDATE profiles SET name = ?, appearance = ? WHERE user_id = ?')
      .run(name, JSON.stringify(appearance), userId);
  }
  setHome(userId: number, plot: number) {
    this.db.prepare('UPDATE profiles SET home_plot = ? WHERE user_id = ?').run(plot, userId);
  }
  /** The garage is saved the moment it changes, not at the laptop: kept cars are never lost. */
  saveGarage(userId: number, garage: Garage) {
    this.db
      .prepare('UPDATE profiles SET garage = ? WHERE user_id = ?')
      .run(JSON.stringify(garage), userId);
  }
  saveProgress(userId: number, progress: Progress, appearance: Appearance) {
    const at = Date.now();
    this.db
      .prepare('UPDATE profiles SET progress = ?, appearance = ?, saved_at = ? WHERE user_id = ?')
      .run(JSON.stringify(progress), JSON.stringify(appearance), at, userId);
    return at;
  }
  leaderboard(limit = 10) {
    const rows = this.db
      .prepare('SELECT name, progress FROM profiles WHERE saved_at IS NOT NULL')
      .all() as { name: string; progress: string }[];
    return rows
      .map((row) => {
        const progress = JSON.parse(row.progress) as Progress;
        return {
          name: row.name,
          xp: progress.xp,
          cash: progress.cash,
          coop: progress.stats?.coop ?? 0,
        };
      })
      .sort((a, b) => b.xp - a.xp || b.cash - a.cash)
      .slice(0, limit);
  }
}
