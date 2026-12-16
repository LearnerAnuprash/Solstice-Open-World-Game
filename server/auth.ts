// Password hashing, session tokens, login rate limits and Google ID token verification.
import {
  createHash,
  createPublicKey,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
  verify,
} from 'node:crypto';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function derive(password: string, salt: Buffer, N: number, r: number, p: number, keylen: number) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password.normalize('NFKC'),
      salt,
      keylen,
      { N, r, p, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}

/** `scrypt$N$r$p$salt$hash`, all base64url. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.keylen);
  return [
    'scrypt',
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString('base64url'),
    key.toString('base64url'),
  ].join('$');
}

const DUMMY = `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${randomBytes(16).toString('base64url')}$${randomBytes(64).toString('base64url')}`;

/**
 * Constant-time comparison. With no stored hash (unknown email, or a Google-only account)
 * a dummy hash is still derived so the response time does not reveal which one it was.
 */
export async function verifyPassword(password: string, stored: string | null) {
  const [scheme, n, r, p, salt, hash] = (stored ?? DUMMY).split('$');
  if (scheme !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64url');
  const key = await derive(
    password,
    Buffer.from(salt, 'base64url'),
    Number(n),
    Number(r),
    Number(p),
    expected.length,
  );
  return timingSafeEqual(key, expected) && stored !== null;
}

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
export function normalizeEmail(email: unknown) {
  if (typeof email !== 'string') return null;
  const value = email.trim().toLowerCase();
  return value.length <= 254 && EMAIL.test(value) ? value : null;
}
export function passwordProblem(password: unknown) {
  if (typeof password !== 'string') return 'Enter a password.';
  if (password.length < 8) return 'Use at least 8 characters for your password.';
  if (password.length > 128) return 'Passwords can be at most 128 characters.';
  if (!/[a-z]/i.test(password) || !/[0-9\W_]/.test(password))
    return 'Mix letters with at least one number or symbol.';
  return null;
}

/** Sliding window counter keyed by IP or email. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly window: number;
  constructor(limit: number, window: number) {
    this.limit = limit;
    this.window = window;
  }
  /** Record an attempt; false when the key is over its limit. */
  take(key: string) {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.window);
    if (list.length >= this.limit) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 50000) this.sweep();
    return true;
  }
  clear(key: string) {
    this.hits.delete(key);
  }
  private sweep() {
    const now = Date.now();
    for (const [key, list] of this.hits)
      if (!list.some((t) => now - t < this.window)) this.hits.delete(key);
  }
}

// ----- Google Sign-In ------------------------------------------------------------------

type JsonWebKey = import('node:crypto').JsonWebKeyInput['key'];
const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
let googleKeys: { keys: (JsonWebKey & { kid: string })[]; expires: number } | null = null;

async function googleKey(kid: string, fetcher: typeof fetch) {
  if (
    !googleKeys ||
    googleKeys.expires < Date.now() ||
    !googleKeys.keys.some((k) => k.kid === kid)
  ) {
    const response = await fetcher(GOOGLE_CERTS);
    if (!response.ok) throw new Error('Google keys unavailable');
    const age = /max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1];
    const body = (await response.json()) as { keys: (JsonWebKey & { kid: string })[] };
    googleKeys = {
      keys: body.keys,
      expires: Date.now() + Math.min(Number(age ?? 3600), 86400) * 1000,
    };
  }
  const jwk = googleKeys.keys.find((k) => k.kid === kid);
  return jwk ? createPublicKey({ key: jwk, format: 'jwk' }) : null;
}

export interface GoogleIdentity {
  sub: string;
  email: string;
}

/**
 * Verify a Google Identity Services credential (an RS256 JWT): signature against Google's
 * published keys, issuer, audience (our client id), expiry and a verified email.
 */
export async function verifyGoogleCredential(
  credential: string,
  clientId: string,
  fetcher: typeof fetch = fetch,
): Promise<GoogleIdentity | null> {
  const parts = credential.split('.');
  if (parts.length !== 3 || credential.length > 4096) return null;
  let header: { alg?: string; kid?: string }, payload: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  } catch {
    return null;
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  const key = await googleKey(header.kid, fetcher);
  if (!key) return null;
  const valid = verify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    key,
    Buffer.from(parts[2], 'base64url'),
  );
  if (!valid) return null;
  const now = Date.now() / 1000;
  if (payload.iss !== 'accounts.google.com' && payload.iss !== 'https://accounts.google.com')
    return null;
  if (payload.aud !== clientId) return null;
  if (typeof payload.exp !== 'number' || payload.exp < now - 30) return null;
  if (payload.email_verified !== true || typeof payload.email !== 'string') return null;
  if (typeof payload.sub !== 'string') return null;
  return { sub: payload.sub, email: payload.email.toLowerCase() };
}

// ----- Usernames, names and email codes ----------------------------------------------

const RESERVED = new Set([
  'admin',
  'administrator',
  'moderator',
  'mod',
  'solstice',
  'support',
  'system',
  'staff',
  'police',
  'server',
]);

/** Usernames sign you in and name you in the world: 3 to 16 letters, digits, `_` or `.`. */
export function usernameProblem(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return 'Choose a username.';
  const name = value.trim();
  if (name.length < 3) return 'Usernames need at least 3 characters.';
  if (name.length > 16) return 'Usernames can be at most 16 characters.';
  if (!/^[A-Za-z0-9_.]+$/.test(name)) return 'Use only letters, numbers, dots and underscores.';
  if (!/[A-Za-z]/.test(name)) return 'Usernames need at least one letter.';
  if (RESERVED.has(name.toLowerCase())) return 'That username is reserved. Pick another one.';
  return null;
}

/** A first or last name as typed, without markup or control characters. */
export function personName(value: unknown, max = 40) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M} '.-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export const newCode = () => randomInt(0, 1_000_000).toString().padStart(6, '0');
/** Codes are stored hashed with their ticket, so a copy of the database cannot replay them. */
export const codeHash = (ticket: string, code: string) =>
  createHash('sha256').update(`${ticket}:${code}`).digest('hex');
export function codeMatches(ticket: string, code: string, stored: string) {
  const given = Buffer.from(codeHash(ticket, code), 'hex');
  const expected = Buffer.from(stored, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * How often one mailbox may be sent a code. The first code and one resend go out at once;
 * every code after that waits `wait` after the previous one. At most `hourly` an hour.
 * A quiet half hour, or a successful sign-in, starts the count again.
 */
export class CodeThrottle {
  private readonly state = new Map<string, { streak: number; last: number; sent: number[] }>();
  readonly wait: number;
  private readonly hourly: number;
  private readonly quiet: number;
  constructor(wait = 90_000, hourly = 8, quiet = 30 * 60_000) {
    this.wait = wait;
    this.hourly = hourly;
    this.quiet = quiet;
  }
  /** Milliseconds until this mailbox may be sent another code; 0 means now. */
  remaining(key: string, now = Date.now()) {
    const entry = this.entry(key, now);
    const hour = entry.sent.length >= this.hourly ? entry.sent[0] + 3600_000 - now : 0;
    const resend = entry.streak >= 2 ? entry.last + this.wait - now : 0;
    return Math.max(0, hour, resend);
  }
  record(key: string, now = Date.now()) {
    const entry = this.entry(key, now);
    entry.streak++;
    entry.last = now;
    entry.sent.push(now);
    this.state.set(key, entry);
    if (this.state.size > 50000) this.sweep(now);
  }
  reset(key: string) {
    const entry = this.state.get(key);
    if (entry) entry.streak = 0;
  }
  private entry(key: string, now: number) {
    const entry = this.state.get(key) ?? { streak: 0, last: 0, sent: [] };
    entry.sent = entry.sent.filter((t) => now - t < 3600_000);
    if (now - entry.last > this.quiet) entry.streak = 0;
    return entry;
  }
  private sweep(now: number) {
    for (const [key, entry] of this.state)
      if (now - entry.last > Math.max(this.quiet, 3600_000)) this.state.delete(key);
  }
}
