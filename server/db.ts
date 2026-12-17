// Accounts, sessions and saved games in SQLite (Node's built-in driver).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ECONOMY, type Appearance, type Garage, type Progress } from '../shared/protocol.ts';
import { emailKey } from '../shared/email.ts';

export interface UserRow {
  id: number;
  email: string;
  password: string | null;
  google_sub: string | null;
  created_at: number;
  /** The login name, and the player's name in the world. Null until chosen. */
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  /** The mailbox the address delivers to (see emailKey); unique, so one inbox is one account. */
  email_key: string | null;
  /** When a code sent to the address was last entered. */
  verified_at: number | null;
}
export interface NewUser {
  email: string;
  password: string | null;
  googleSub?: string | null;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  verified?: boolean;
}
/** A code sent by email that finishes a sign-up or a sign-in. */
export interface ChallengeRow {
  ticket_hash: string;
  purpose: 'register' | 'login';
  email: string;
  email_key: string;
  user_id: number | null;
  /** Sign-ups: the account to create once the code is entered (password already hashed). */
  pending: string | null;
  code_hash: string;
  attempts: number;
  remember: number;
  code_expires_at: number;
  expires_at: number;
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
  cash: ECONOMY.startCash,
  xp: 0,
  missions: [],
  bestTime: null,
  distance: 0,
  car: { kind: 'sports', color: 0x7ac9bb },
  stats: { coop: 0, races: 0, kills: 0 },
  weapons: [],
  ammo: [],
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
    this.migrateAccounts();
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS email_codes (
        ticket_hash TEXT PRIMARY KEY,
        purpose TEXT NOT NULL,
        email TEXT NOT NULL,
        email_key TEXT NOT NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        pending TEXT,
        code_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        remember INTEGER NOT NULL DEFAULT 0,
        code_expires_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS email_codes_key ON email_codes(email_key);
    `);
  }
  /**
   * Usernames, names and verified mailboxes arrived with email codes. Existing players keep
   * their player name as their username, and every address gets its mailbox key.
   */
  private migrateAccounts() {
    const columns = new Set(
      (this.db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name),
    );
    for (const [name, type] of [
      ['username', 'TEXT COLLATE NOCASE'],
      ['first_name', 'TEXT'],
      ['last_name', 'TEXT'],
      ['email_key', 'TEXT'],
      ['verified_at', 'INTEGER'],
    ])
      if (!columns.has(name)) this.db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
    const missing = this.db
      .prepare('SELECT id, email FROM users WHERE email_key IS NULL ORDER BY id')
      .all() as { id: number; email: string }[];
    const taken = this.db.prepare('SELECT 1 FROM users WHERE email_key = ?');
    const setKey = this.db.prepare('UPDATE users SET email_key = ? WHERE id = ?');
    for (const row of missing) {
      const key = emailKey(row.email);
      // Two old accounts on one mailbox both keep working; only the older one gets the key.
      if (!taken.get(key)) setKey.run(key, row.id);
    }
    this.db.exec(`
      UPDATE users SET username = (SELECT name FROM profiles WHERE profiles.user_id = users.id)
        WHERE username IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users(username COLLATE NOCASE);
      CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users(email_key);
    `);
  }
  close() {
    this.db.close();
  }
  userByEmail(email: string) {
    return this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
  }
  /** The account on this mailbox, whichever spelling of the address it signed up with. */
  userByMailbox(email: string) {
    return (this.db.prepare('SELECT * FROM users WHERE email_key = ?').get(emailKey(email)) ??
      this.userByEmail(email)) as UserRow | undefined;
  }
  userByUsername(username: string) {
    return this.db
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
      .get(username) as UserRow | undefined;
  }
  /** Taken as a username or as a player name, by anyone but `exceptUser`. */
  usernameTaken(name: string, exceptUser = 0) {
    return (
      !!this.db
        .prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE AND id != ?')
        .get(name, exceptUser) || this.nameTaken(name, exceptUser)
    );
  }
  userByGoogle(sub: string) {
    return this.db.prepare('SELECT * FROM users WHERE google_sub = ?').get(sub) as
      UserRow | undefined;
  }
  userById(id: number) {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  }
  createUser(user: NewUser) {
    const now = Date.now();
    const result = this.db
      .prepare(
        `INSERT INTO users (email, email_key, password, google_sub, username, first_name, last_name,
          verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.email,
        emailKey(user.email),
        user.password,
        user.googleSub ?? null,
        user.username ?? null,
        user.firstName ?? null,
        user.lastName ?? null,
        user.verified ? now : null,
        now,
      );
    return this.userById(Number(result.lastInsertRowid))!;
  }
  markVerified(userId: number) {
    this.db.prepare('UPDATE users SET verified_at = ? WHERE id = ?').run(Date.now(), userId);
  }
  // ----- Email codes -----
  createChallenge(row: Omit<ChallengeRow, 'attempts' | 'created_at'>) {
    // One open code per mailbox: asking again replaces the last one.
    this.db.prepare('DELETE FROM email_codes WHERE email_key = ?').run(row.email_key);
    this.db
      .prepare(
        `INSERT INTO email_codes (ticket_hash, purpose, email, email_key, user_id, pending, code_hash,
          remember, code_expires_at, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.ticket_hash,
        row.purpose,
        row.email,
        row.email_key,
        row.user_id,
        row.pending,
        row.code_hash,
        row.remember,
        row.code_expires_at,
        row.expires_at,
        Date.now(),
      );
  }
  challenge(ticketHash: string) {
    return this.db.prepare('SELECT * FROM email_codes WHERE ticket_hash = ?').get(ticketHash) as
      ChallengeRow | undefined;
  }
  renewChallenge(ticketHash: string, codeHash: string, codeExpiresAt: number) {
    this.db
      .prepare(
        'UPDATE email_codes SET code_hash = ?, code_expires_at = ?, attempts = 0 WHERE ticket_hash = ?',
      )
      .run(codeHash, codeExpiresAt, ticketHash);
  }
  failedAttempt(ticketHash: string) {
    this.db
      .prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE ticket_hash = ?')
      .run(ticketHash);
  }
  deleteChallenge(ticketHash: string) {
    this.db.prepare('DELETE FROM email_codes WHERE ticket_hash = ?').run(ticketHash);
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
    this.db.prepare('DELETE FROM email_codes WHERE expires_at < ?').run(Date.now());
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
  /** The player name is the username: setting one sets both. */
  createProfile(userId: number, name: string, appearance: Appearance) {
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          'INSERT INTO profiles (user_id, name, appearance, progress, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(
          userId,
          name,
          JSON.stringify(appearance),
          JSON.stringify(DEFAULT_PROGRESS),
          Date.now(),
        );
      this.db.prepare('UPDATE users SET username = ? WHERE id = ?').run(name, userId);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  /** A look chosen before entering the world; the name never changes here. */
  setAppearance(userId: number, appearance: Appearance) {
    this.db
      .prepare('UPDATE profiles SET appearance = ? WHERE user_id = ?')
      .run(JSON.stringify(appearance), userId);
  }
  /** A username for an account that has none yet (made with Google). It is set only once. */
  setUsername(userId: number, username: string) {
    const result = this.db
      .prepare('UPDATE users SET username = ? WHERE id = ? AND username IS NULL')
      .run(username, userId);
    if (!result.changes) throw new Error('username already set');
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
