// The admin side: its own password, sessions and cookie, and pages nothing in the game
// links to. /admin/login signs in; /admin shows who is playing, for how long and from
// where, and can block an account. The password is seeded on first start (ADMIN_PASSWORD,
// or a random one printed in the log) and changed from the dashboard; admin-password.ts
// replaces a lost one (`npm run deploy:admin` on the AWS server).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomInt } from 'node:crypto';
import { RateLimiter, hashPassword, newToken, tokenHash, verifyPassword } from './auth.ts';
import { cookies, json, readObject } from './http.ts';
import {
  ADMIN_SORTS,
  type AdminFilter,
  type AdminPlayerRow,
  type AdminSort,
  type Store,
} from './db.ts';
import type { Hub } from './world.ts';

const COOKIE = 'solstice_admin';
/** An admin stays signed in for 12 hours. */
const SESSION = 12 * 3600 * 1000;
const FILTERS = new Set<AdminFilter>(['all', 'online', 'offline', 'blocked']);
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'admin');
const PAGES: Record<string, string> = {
  '/admin': 'index.html',
  '/admin/': 'index.html',
  '/admin/login': 'login.html',
  '/admin/admin.css': 'admin.css',
  '/admin/login.js': 'login.js',
  '/admin/dashboard.js': 'dashboard.js',
};
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

export interface AdminOptions {
  store: Store;
  hub: Hub;
  /** The first password, used only while none is stored yet (ADMIN_PASSWORD). */
  seed: string | null;
  /** Whether cookies get `Secure`. */
  secure: (request: IncomingMessage) => boolean;
  sameOrigin: (request: IncomingMessage) => boolean;
  clientIp: (request: IncomingMessage) => string;
}

export function adminPasswordProblem(value: unknown) {
  if (typeof value !== 'string' || value.length < 12) return 'Use at least 12 characters.';
  if (value.length > 128) return 'Use at most 128 characters.';
  return null;
}

/** A random first password: four groups of five, without look-alike characters. */
export function generatedPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const groups = Array.from({ length: 4 }, () =>
    Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join(''),
  );
  return groups.join('-');
}

const encodeCursor = (cursor: [number | string, number]) =>
  Buffer.from(JSON.stringify(cursor)).toString('base64url');
function decodeCursor(value: string | null): [number | string, number] | null | undefined {
  if (!value) return null;
  if (value.length > 200) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      (typeof parsed[0] === 'number' || typeof parsed[0] === 'string') &&
      Number.isInteger(parsed[1])
    )
      return parsed as [number | string, number];
  } catch {
    /* Not ours. */
  }
  return undefined;
}

export class Admin {
  private readonly options: AdminOptions;
  /** Sign-in attempts per address: 10 every 15 minutes. */
  private readonly attempts = new RateLimiter(10, 15 * 60_000);
  private readonly files = new Map<string, Buffer>();
  /** The first password is stored (hashing takes a moment) before anyone can sign in. */
  readonly ready: Promise<void>;
  constructor(options: AdminOptions) {
    this.options = options;
    this.ready = this.seed();
  }
  private async seed() {
    const { store, seed } = this.options;
    if (store.adminPassword()) return;
    const problem = seed === null ? null : adminPasswordProblem(seed);
    const password = seed !== null && !problem ? seed : generatedPassword();
    store.setAdminPassword(await hashPassword(password), true);
    if (password === seed)
      console.log(
        'Admin password seeded from ADMIN_PASSWORD. Sign in at /admin/login and change it.',
      );
    else
      console.log(
        (problem ? `ADMIN_PASSWORD was not used (${problem}) ` : '') +
          `Admin password (first start, shown once): ${password}\n` +
          'Sign in at /admin/login and change it.',
      );
  }

  /** GET /admin, /admin/login and their script and style; anything else under /admin is 404. */
  page(request: IncomingMessage, response: ServerResponse, path: string) {
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return json(response, 405, { error: 'Method not allowed.' });
    const name = PAGES[path];
    if (!name) return json(response, 404, { error: 'Not found.' });
    let body = this.files.get(name);
    if (!body) {
      body = readFileSync(join(DIR, name));
      this.files.set(name, body);
    }
    response.writeHead(200, {
      'Content-Type': TYPES[extname(name)],
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  }

  private session(request: IncomingMessage) {
    const token = cookies(request).get(COOKIE);
    return token && token.length <= 100 ? tokenHash(token) : null;
  }
  private signedIn(request: IncomingMessage) {
    const session = this.session(request);
    return !!session && this.options.store.adminSession(session);
  }
  private cookie(request: IncomingMessage, token: string, age: number) {
    return (
      `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${age}` +
      (this.options.secure(request) ? '; Secure' : '')
    );
  }

  /** Everything under /api/admin/. */
  async api(request: IncomingMessage, response: ServerResponse, url: URL) {
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const path = url.pathname;
    const method = request.method ?? 'GET';
    if (method === 'GET') {
      if (!this.signedIn(request)) return json(response, 401, { error: 'Sign in first.' });
      if (path === '/api/admin/me') return this.me(response);
      if (path === '/api/admin/stats') return this.stats(response);
      if (path === '/api/admin/players') return this.players(response, url);
      return json(response, 404, { error: 'Not found.' });
    }
    if (method !== 'POST') return json(response, 405, { error: 'Method not allowed.' });
    if (!this.options.sameOrigin(request))
      return json(response, 403, { error: 'Cross-origin request refused.' });
    if (!(request.headers['content-type'] ?? '').startsWith('application/json'))
      return json(response, 415, { error: 'Send JSON.' });
    const body = await readObject(request);
    if (!body) return json(response, 400, { error: 'Malformed request.' });
    if (path === '/api/admin/login') return this.login(request, response, body);
    if (path === '/api/admin/logout') {
      const session = this.session(request);
      if (session) this.options.store.deleteAdminSession(session);
      response.setHeader('Set-Cookie', this.cookie(request, '', 0));
      return json(response, 200, { ok: true });
    }
    if (!this.signedIn(request)) return json(response, 401, { error: 'Sign in first.' });
    if (path === '/api/admin/password') return this.changePassword(request, response, body);
    if (path === '/api/admin/players/block') return this.block(response, body);
    return json(response, 404, { error: 'Not found.' });
  }

  private async login(
    request: IncomingMessage,
    response: ServerResponse,
    body: Record<string, unknown>,
  ) {
    const ip = this.options.clientIp(request);
    if (!this.attempts.take(ip))
      return json(response, 429, { error: 'Too many attempts. Wait a few minutes and try again.' });
    await this.ready;
    const password = typeof body.password === 'string' ? body.password.slice(0, 128) : '';
    const stored = this.options.store.adminPassword();
    if (!(await verifyPassword(password, stored?.password ?? null)))
      return json(response, 401, { error: 'That password is not right.' });
    this.attempts.clear(ip);
    const token = newToken();
    this.options.store.createAdminSession(tokenHash(token), SESSION);
    response.setHeader('Set-Cookie', this.cookie(request, token, SESSION / 1000));
    return json(response, 200, { ok: true });
  }

  private me(response: ServerResponse) {
    const stored = this.options.store.adminPassword();
    return json(response, 200, {
      seeded: stored?.seeded === 1,
      passwordChangedAt: stored?.updated_at ?? null,
    });
  }

  private async changePassword(
    request: IncomingMessage,
    response: ServerResponse,
    body: Record<string, unknown>,
  ) {
    const current = typeof body.current === 'string' ? body.current.slice(0, 128) : '';
    const stored = this.options.store.adminPassword();
    if (!(await verifyPassword(current, stored?.password ?? null)))
      return json(response, 400, {
        error: 'Your current password is not right.',
        field: 'current',
      });
    const problem = adminPasswordProblem(body.next);
    if (problem) return json(response, 400, { error: problem, field: 'next' });
    if (body.next === current)
      return json(response, 400, {
        error: 'Choose a password you have not been using.',
        field: 'next',
      });
    // Every other admin session ends; this one carries on.
    this.options.store.setAdminPassword(
      await hashPassword(body.next as string),
      false,
      this.session(request),
    );
    return json(response, 200, { ok: true });
  }

  private stats(response: ServerResponse) {
    const { store, hub } = this.options;
    const now = Date.now();
    const presence = hub.presence();
    const totals = store.adminStats([...presence.keys()], now);
    // Visits still going count too.
    let live = 0;
    for (const visit of presence.values()) live += (now - visit.since) / 1000;
    const playSeconds = Math.round(totals.playSeconds + live);
    return json(response, 200, {
      now,
      startedAt: hub.startedAt,
      online: presence.size,
      peak: hub.peak,
      worlds: hub.worldList(),
      ...totals,
      playSeconds,
      averageSeconds: totals.everPlayed ? Math.round(playSeconds / totals.everPlayed) : 0,
    });
  }

  private players(response: ServerResponse, url: URL) {
    const { store, hub } = this.options;
    const params = url.searchParams;
    const sort = (params.get('sort') ?? 'recent') as AdminSort;
    const filter = (params.get('filter') ?? 'all') as AdminFilter;
    if (!(sort in ADMIN_SORTS)) return json(response, 400, { error: 'Unknown sort.' });
    if (!FILTERS.has(filter)) return json(response, 400, { error: 'Unknown filter.' });
    const cursor = decodeCursor(params.get('cursor'));
    if (cursor === undefined) return json(response, 400, { error: 'Bad cursor.' });
    const limit = Math.min(100, Math.max(1, Math.floor(Number(params.get('limit') ?? 25)) || 25));
    const search = (params.get('q') ?? '').trim().slice(0, 64);
    const presence = hub.presence();
    const now = Date.now();
    const page = store.adminPlayers({
      sort,
      filter,
      search,
      cursor,
      limit,
      online: [...presence.keys()],
    });
    const player = (row: AdminPlayerRow) => {
      const visit = presence.get(row.id) ?? null;
      return {
        id: row.id,
        username: row.username,
        name: [row.first_name, row.last_name].filter(Boolean).join(' ') || null,
        email: row.email,
        google: !!row.google_sub,
        joinedAt: row.created_at,
        lastSeenAt: visit ? now : row.last_seen_at,
        playSeconds: Math.round(row.play_seconds + (visit ? (now - visit.since) / 1000 : 0)),
        visits: row.plays,
        country: row.country,
        online: visit && { world: visit.world, since: visit.since },
        blocked: row.blocked_at ? { at: row.blocked_at, reason: row.blocked_reason } : null,
        started: !!row.has_profile,
        xp: row.xp,
        cash: row.cash,
      };
    };
    return json(response, 200, {
      total: page.total,
      players: page.rows.map(player),
      next: page.next && encodeCursor(page.next),
    });
  }

  private block(response: ServerResponse, body: Record<string, unknown>) {
    const id = body.id;
    if (!Number.isInteger(id) || typeof body.blocked !== 'boolean')
      return json(response, 400, { error: 'Malformed request.' });
    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 200)
        : 'Blocked by an admin.';
    const { store, hub } = this.options;
    if (!store.setBlocked(id as number, body.blocked ? reason : null))
      return json(response, 404, { error: 'No such account.' });
    const kicked = body.blocked ? hub.kick(id as number) : false;
    return json(response, 200, { ok: true, blocked: body.blocked, kicked });
  }
}
