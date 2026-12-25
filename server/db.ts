// Accounts, sessions and saved games in SQLite (Node's built-in driver).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ECONOMY, LEGACY_OUTFIT, type Appearance, type Progress } from '../shared/protocol.ts';
import { PHOTO_WALL, parsePhoto, type Photo } from '../shared/fair.ts';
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
  /** Time spent in the shared world, in seconds, and how many times they came in. */
  play_seconds: number;
  plays: number;
  /** When they were last in the world (or signed in), and the country they came from. */
  last_seen_at: number | null;
  country: string | null;
  /** Blocked by an admin: no sign-in, no sessions, no world. */
  blocked_at: number | null;
  blocked_reason: string | null;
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
  saved_at: number | null;
  created_at: number;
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
  outfits: [],
}) as Progress;

export class Store {
  readonly db: DatabaseSync;
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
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
        saved_at INTEGER,
        created_at INTEGER NOT NULL
      );
    `);
    // Houses and their garages were taken out, kept cars with them: databases from then
    // lose the house each player was given and the cars they kept.
    const columns = this.db.prepare('PRAGMA table_info(profiles)').all() as { name: string }[];
    for (const column of ['garage', 'home_plot'])
      if (columns.some((c) => c.name === column))
        this.db.exec(`ALTER TABLE profiles DROP COLUMN ${column}`);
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
      CREATE TABLE IF NOT EXISTS admin (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        password TEXT NOT NULL,
        seeded INTEGER NOT NULL DEFAULT 1,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash TEXT PRIMARY KEY,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      -- Browsers that opened the game for the first time, per UTC day (see visitors.ts).
      CREATE TABLE IF NOT EXISTS visitor_days (
        day TEXT PRIMARY KEY,
        visitors INTEGER NOT NULL
      );
      -- Houses bought in Solstice Heights (lots in shared/homes.ts): one each.
      CREATE TABLE IF NOT EXISTS homes (
        lot TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        bought_at INTEGER NOT NULL
      );
      -- Horses bought in the countryside (shared/horses.ts): one each.
      CREATE TABLE IF NOT EXISTS horses (
        horse TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        bought_at INTEGER NOT NULL
      );
      -- Photographs on the fair's wall, as descriptions of what was in front of the lens (JSON,
      -- see shared/fair.ts). Only as many as hang there are kept.
      CREATE TABLE IF NOT EXISTS fair_photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        photo TEXT NOT NULL,
        taken_at INTEGER NOT NULL
      );
      -- Teams (see shared/teams.ts): a name belongs to whoever registered it first.
      CREATE TABLE IF NOT EXISTS teams (
        name TEXT PRIMARY KEY COLLATE NOCASE,
        founder INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        done INTEGER NOT NULL DEFAULT 0,
        founded_at INTEGER NOT NULL
      );
      -- Crews as they were when the server last stopped, to put back together (JSON).
      CREATE TABLE IF NOT EXISTS kept_crews (
        crew TEXT NOT NULL,
        kept_at INTEGER NOT NULL
      );
      -- The missions each player has behind them in their current round.
      CREATE TABLE IF NOT EXISTS tours (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        mission TEXT NOT NULL,
        PRIMARY KEY (user_id, mission)
      ) WITHOUT ROWID;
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
      ['play_seconds', 'INTEGER NOT NULL DEFAULT 0'],
      ['plays', 'INTEGER NOT NULL DEFAULT 0'],
      ['last_seen_at', 'INTEGER'],
      ['country', 'TEXT'],
      ['blocked_at', 'INTEGER'],
      ['blocked_reason', 'TEXT'],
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
  /** The team of this name for a crew of these people; null when it belongs to others. */
  team(name: string, crew: number[]) {
    const find = this.db.prepare('SELECT name, founder, done FROM teams WHERE name = ?');
    type Row = { name: string; founder: number; done: number };
    const known = find.get(name) as Row | undefined;
    if (known) return crew.includes(known.founder) ? known : null;
    this.db
      .prepare('INSERT INTO teams (name, founder, founded_at) VALUES (?, ?, ?)')
      .run(name, crew[0]!, Date.now());
    return find.get(name) as Row;
  }
  teamPassed(name: string) {
    this.db.prepare('UPDATE teams SET done = done + 1 WHERE name = ?').run(name);
  }
  /** Remember the crews while the server restarts. */
  keepCrews(crews: readonly unknown[]) {
    this.db.exec('DELETE FROM kept_crews');
    const add = this.db.prepare('INSERT INTO kept_crews (crew, kept_at) VALUES (?, ?)');
    for (const crew of crews) add.run(JSON.stringify(crew), Date.now());
  }
  /** The crews kept since `since`; they are handed out once. */
  takeCrews(since: number): unknown[] {
    const rows = this.db.prepare('SELECT crew FROM kept_crews WHERE kept_at > ?').all(since);
    this.db.exec('DELETE FROM kept_crews');
    return (rows as { crew: string }[]).map((row) => JSON.parse(row.crew) as unknown);
  }
  /** The missions this player has behind them in their current round. */
  tour(userId: number) {
    const rows = this.db.prepare('SELECT mission FROM tours WHERE user_id = ?').all(userId);
    return (rows as { mission: string }[]).map((row) => row.mission);
  }
  toured(userId: number, mission: string) {
    this.db
      .prepare('INSERT OR IGNORE INTO tours (user_id, mission) VALUES (?, ?)')
      .run(userId, mission);
  }
  newTour(userId: number) {
    this.db.prepare('DELETE FROM tours WHERE user_id = ?').run(userId);
  }
  /** A browser opened the game for the first time. */
  countVisitor(now = Date.now()) {
    this.db
      .prepare(
        `INSERT INTO visitor_days (day, visitors) VALUES (?, 1)
          ON CONFLICT(day) DO UPDATE SET visitors = visitors + 1`,
      )
      .run(new Date(now).toISOString().slice(0, 10));
  }
  /** Every browser that has opened the game, each once. */
  visitors() {
    const row = this.db.prepare('SELECT SUM(visitors) AS n FROM visitor_days').get() as {
      n: number | null;
    };
    return row.n ?? 0;
  }
  purgeSessions() {
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    this.db.prepare('DELETE FROM email_codes WHERE expires_at < ?').run(Date.now());
  }
  profile(userId: number): ProfileRow | null {
    const row = this.db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(userId) as
      | (Omit<ProfileRow, 'appearance' | 'progress'> & {
          appearance: string;
          progress: string;
        })
      | undefined;
    if (!row) return null;
    return {
      ...row,
      // Profiles from before outfits existed wear the default one.
      appearance: { outfit: LEGACY_OUTFIT, ...JSON.parse(row.appearance) },
      progress: { ...DEFAULT_PROGRESS, ...JSON.parse(row.progress) },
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
  /** A username for an account that has none yet (made with Google). It is set only once. */
  setUsername(userId: number, username: string) {
    const result = this.db
      .prepare('UPDATE users SET username = ? WHERE id = ? AND username IS NULL')
      .run(username, userId);
    if (!result.changes) throw new Error('username already set');
  }
  // ----- homes -----
  /** Every owned house and its owner's player name. */
  homes(): { lot: string; owner: string }[] {
    return this.db
      .prepare(
        'SELECT homes.lot AS lot, profiles.name AS owner FROM homes JOIN profiles ON profiles.user_id = homes.user_id ORDER BY homes.lot',
      )
      .all()
      .map((row) => ({ lot: String(row.lot), owner: String(row.owner) }));
  }
  /**
   * Buy the house on `lot` and pay for it from `progress` in one transaction. False when the
   * lot is taken or this player has a house already.
   */
  buyHome(
    userId: number,
    lot: string,
    progress: Progress,
    appearance: Appearance,
    now = Date.now(),
  ) {
    return this.buyDeed('homes', 'lot', userId, lot, progress, appearance, now);
  }
  /** The photographs on the fair's wall, the newest first, each with its taker's player name. */
  photos(): Photo[] {
    return this.db
      .prepare(
        'SELECT fair_photos.id AS id, fair_photos.photo AS photo, profiles.name AS name FROM fair_photos JOIN profiles ON profiles.user_id = fair_photos.user_id ORDER BY fair_photos.id DESC LIMIT ?',
      )
      .all(PHOTO_WALL)
      .flatMap((row) => {
        const photo = parsePhoto(JSON.parse(String(row.photo)));
        return photo ? [{ ...photo, id: Number(row.id), by: String(row.name) }] : [];
      });
  }
  /** Hang one more, and take down whatever no longer fits. Returns its number. */
  addPhoto(userId: number, photo: Omit<Photo, 'id' | 'by'>, now = Date.now()) {
    const id = Number(
      this.db
        .prepare('INSERT INTO fair_photos (user_id, photo, taken_at) VALUES (?, ?, ?)')
        .run(userId, JSON.stringify(photo), now).lastInsertRowid,
    );
    this.db
      .prepare(
        'DELETE FROM fair_photos WHERE id NOT IN (SELECT id FROM fair_photos ORDER BY id DESC LIMIT ?)',
      )
      .run(PHOTO_WALL);
    return id;
  }
  /** Every owned horse and its owner's player name. */
  horses(): { horse: string; owner: string }[] {
    return this.db
      .prepare(
        'SELECT horses.horse AS horse, profiles.name AS owner FROM horses JOIN profiles ON profiles.user_id = horses.user_id ORDER BY horses.horse',
      )
      .all()
      .map((row) => ({ horse: String(row.horse), owner: String(row.owner) }));
  }
  /** The same for a horse. */
  buyHorse(
    userId: number,
    horse: string,
    progress: Progress,
    appearance: Appearance,
    now = Date.now(),
  ) {
    return this.buyDeed('horses', 'horse', userId, horse, progress, appearance, now);
  }
  private buyDeed(
    table: 'homes' | 'horses',
    key: 'lot' | 'horse',
    userId: number,
    id: string,
    progress: Progress,
    appearance: Appearance,
    now: number,
  ) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const taken = this.db
        .prepare(`SELECT 1 FROM ${table} WHERE ${key} = ? OR user_id = ?`)
        .get(id, userId);
      if (taken) {
        this.db.exec('ROLLBACK');
        return null;
      }
      this.db
        .prepare(`INSERT INTO ${table} (${key}, user_id, bought_at) VALUES (?, ?, ?)`)
        .run(id, userId, now);
      const at = this.saveProgress(userId, progress, appearance);
      this.db.exec('COMMIT');
      return at;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  saveProgress(userId: number, progress: Progress, appearance: Appearance) {
    const at = Date.now();
    this.db
      .prepare('UPDATE profiles SET progress = ?, appearance = ?, saved_at = ? WHERE user_id = ?')
      .run(JSON.stringify(progress), JSON.stringify(appearance), at, userId);
    return at;
  }
  // ----- play time, presence and blocking -----
  /** Into the world: one more visit, seen now, from this country (when known). */
  arrived(userId: number, country: string | null, now = Date.now()) {
    this.db
      .prepare(
        'UPDATE users SET plays = plays + 1, last_seen_at = ?, country = COALESCE(?, country) WHERE id = ?',
      )
      .run(now, country, userId);
  }
  /** Signed in (or out of the world): seen now, from this country (when known). */
  seen(userId: number, country: string | null, now = Date.now()) {
    this.db
      .prepare('UPDATE users SET last_seen_at = ?, country = COALESCE(?, country) WHERE id = ?')
      .run(now, country, userId);
  }
  /** Time in the world, added when a visit ends. */
  played(userId: number, seconds: number, now = Date.now()) {
    this.db
      .prepare('UPDATE users SET play_seconds = play_seconds + ?, last_seen_at = ? WHERE id = ?')
      .run(Math.max(0, Math.round(seconds)), now, userId);
  }
  /**
   * Block an account (with a reason) or lift the block (null). Blocking signs it out
   * everywhere and cancels any sign-in waiting on an emailed code.
   */
  setBlocked(userId: number, reason: string | null, now = Date.now()) {
    const result = this.db
      .prepare('UPDATE users SET blocked_at = ?, blocked_reason = ? WHERE id = ?')
      .run(reason === null ? null : now, reason, userId);
    if (reason !== null) {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      this.db.prepare('DELETE FROM email_codes WHERE user_id = ?').run(userId);
    }
    return result.changes > 0;
  }
  // ----- the admin side -----
  adminPassword() {
    return (this.db.prepare('SELECT password, seeded, updated_at FROM admin WHERE id = 1').get() ??
      null) as { password: string; seeded: number; updated_at: number } | null;
  }
  /** The first password (seeded) or a chosen one. A new one signs every other admin out. */
  setAdminPassword(hash: string, seeded: boolean, keep: string | null = null) {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO admin (id, password, seeded, updated_at) VALUES (1, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET password = excluded.password, seeded = excluded.seeded,
          updated_at = excluded.updated_at`,
      )
      .run(hash, seeded ? 1 : 0, now);
    this.db.prepare('DELETE FROM admin_sessions WHERE token_hash != ?').run(keep ?? '');
  }
  createAdminSession(tokenHash: string, ttl: number) {
    const now = Date.now();
    this.db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(now);
    this.db
      .prepare('INSERT INTO admin_sessions (token_hash, expires_at, created_at) VALUES (?, ?, ?)')
      .run(tokenHash, now + ttl, now);
  }
  adminSession(tokenHash: string) {
    const row = this.db
      .prepare('SELECT expires_at FROM admin_sessions WHERE token_hash = ?')
      .get(tokenHash) as { expires_at: number } | undefined;
    return !!row && row.expires_at > Date.now();
  }
  deleteAdminSession(tokenHash: string) {
    this.db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
  }
  /** Totals for the admin overview. `online` are the accounts in the world right now. */
  adminStats(online: number[], now = Date.now()) {
    const day = 86_400_000;
    const one = (sql: string, ...params: (number | string)[]) =>
      (this.db.prepare(sql).get(...params) as { n: number | null }).n ?? 0;
    const onlineIds = JSON.stringify(online);
    const countries = this.db
      .prepare(
        `SELECT country AS code, COUNT(*) AS players FROM users WHERE country IS NOT NULL
          GROUP BY country ORDER BY players DESC, country LIMIT 8`,
      )
      .all() as { code: string; players: number }[];
    // Sign-ups per day for the last 14 days (UTC days), oldest first, zeros included.
    const today = Math.floor(now / day);
    const counts = new Map(
      (
        this.db
          .prepare(
            'SELECT CAST(created_at / ? AS INTEGER) AS d, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY d',
          )
          .all(day, (today - 13) * day) as { d: number; n: number }[]
      ).map((row) => [row.d, row.n]),
    );
    const signups = Array.from({ length: 14 }, (_, i) => ({
      day: new Date((today - 13 + i) * day).toISOString().slice(0, 10),
      accounts: counts.get(today - 13 + i) ?? 0,
    }));
    return {
      accounts: one('SELECT COUNT(*) AS n FROM users'),
      players: one('SELECT COUNT(*) AS n FROM profiles'),
      newDay: one('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', now - day),
      newWeek: one('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', now - 7 * day),
      activeDay: one(
        `SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= ? OR id IN (SELECT value FROM json_each(?))`,
        now - day,
        onlineIds,
      ),
      activeWeek: one(
        `SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= ? OR id IN (SELECT value FROM json_each(?))`,
        now - 7 * day,
        onlineIds,
      ),
      signedIn: one('SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE expires_at > ?', now),
      blocked: one('SELECT COUNT(*) AS n FROM users WHERE blocked_at IS NOT NULL'),
      playSeconds: one('SELECT SUM(play_seconds) AS n FROM users'),
      everPlayed: one('SELECT COUNT(*) AS n FROM users WHERE plays > 0'),
      countries,
      signups,
    };
  }
  /**
   * One page of accounts for the admin list, newest activity first (or by play time,
   * sign-up or name), after `cursor`: the sort value and id of the last row shown.
   */
  adminPlayers(query: AdminQuery) {
    const sort = ADMIN_SORTS[query.sort];
    const where: string[] = [];
    const params: (number | string | null)[] = [];
    const ids = JSON.stringify(query.online);
    if (query.filter === 'online') where.push('u.id IN (SELECT value FROM json_each(?))');
    if (query.filter === 'offline') where.push('u.id NOT IN (SELECT value FROM json_each(?))');
    if (query.filter === 'online' || query.filter === 'offline') params.push(ids);
    if (query.filter === 'blocked') where.push('u.blocked_at IS NOT NULL');
    if (query.search) {
      const like = `%${query.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push(
        `(u.username LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR u.first_name LIKE ? ESCAPE '\\'
          OR u.last_name LIKE ? ESCAPE '\\')`,
      );
      params.push(like, like, like, like);
    }
    const filtered = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (
      this.db.prepare(`SELECT COUNT(*) AS n FROM users u ${filtered}`).get(...params) as {
        n: number;
      }
    ).n;
    const page = [...where];
    const pageParams = [...params];
    if (query.cursor) {
      const [value, id] = query.cursor;
      const after = sort.dir === 'DESC' ? '<' : '>';
      page.push(`(${sort.expr} ${after} ? OR (${sort.expr} = ? AND u.id ${after} ?))`);
      pageParams.push(value, value, id);
    }
    const rows = this.db
      .prepare(
        `SELECT u.id, u.username, u.first_name, u.last_name, u.email, u.created_at, u.last_seen_at,
          u.play_seconds, u.plays, u.country, u.blocked_at, u.blocked_reason, u.google_sub,
          p.user_id IS NOT NULL AS has_profile, json_extract(p.progress, '$.xp') AS xp,
          json_extract(p.progress, '$.cash') AS cash, ${sort.expr} AS sort_value
          FROM users u LEFT JOIN profiles p ON p.user_id = u.id
          ${page.length ? `WHERE ${page.join(' AND ')}` : ''}
          ORDER BY ${sort.expr} ${sort.dir}, u.id ${sort.dir} LIMIT ?`,
      )
      .all(...pageParams, query.limit + 1) as unknown as AdminPlayerRow[];
    const more = rows.length > query.limit;
    const shown = rows.slice(0, query.limit);
    const last = shown.at(-1);
    return {
      total,
      rows: shown,
      next: more && last ? ([last.sort_value, last.id] as [number | string, number]) : null,
    };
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

/** How the admin list can be ordered: each is a column (with a stable tie-break on id). */
export const ADMIN_SORTS = {
  recent: { expr: 'COALESCE(u.last_seen_at, 0)', dir: 'DESC' },
  playtime: { expr: 'u.play_seconds', dir: 'DESC' },
  newest: { expr: 'u.created_at', dir: 'DESC' },
  name: { expr: "COALESCE(u.username, '') COLLATE NOCASE", dir: 'ASC' },
} as const;
export type AdminSort = keyof typeof ADMIN_SORTS;
export type AdminFilter = 'all' | 'online' | 'offline' | 'blocked';
export interface AdminQuery {
  sort: AdminSort;
  filter: AdminFilter;
  search: string;
  cursor: [number | string, number] | null;
  limit: number;
  /** Accounts in the world right now. */
  online: number[];
}
export interface AdminPlayerRow {
  id: number;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string;
  created_at: number;
  last_seen_at: number | null;
  play_seconds: number;
  plays: number;
  country: string | null;
  blocked_at: number | null;
  blocked_reason: string | null;
  google_sub: string | null;
  has_profile: number;
  xp: number | null;
  cash: number | null;
  sort_value: number | string;
}
