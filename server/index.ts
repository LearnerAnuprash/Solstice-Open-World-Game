// SOLSTICE server: accounts and saves over HTTP, the shared world over WebSocket, and the
// built game from dist/. Run with `npm run server` (Node 24 runs the TypeScript directly).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHmac } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { Store } from './db.ts';
import {
  CodeThrottle,
  RateLimiter,
  codeHash,
  codeMatches,
  hashPassword,
  newCode,
  newToken,
  normalizeEmail,
  passwordProblem,
  personName,
  tokenHash,
  usernameProblem,
  verifyGoogleCredential,
  verifyPassword,
} from './auth.ts';
import { allowedProvider, emailKey, maskEmail, parseDomains } from '../shared/email.ts';
import { LogMailer, codeEmail, mailerFromEnv, type CodePurpose, type Mailer } from './mail.ts';
import { accept, reject } from './websocket.ts';
import { Hub, type IceProvider, type IceServer } from './world.ts';
import { parseAppearance } from '../shared/protocol.ts';
import { DEFAULT_OUTFIT, canWear } from '../shared/outfits.ts';
import { cookies, json, readObject } from './http.ts';
import { Admin } from './admin.ts';
import { VISITOR_COOKIE, VISITOR_COOKIE_AGE, automated } from './visitors.ts';

export interface ServerOptions {
  port: number;
  host: string;
  database: string;
  googleClientId: string | null;
  /** Extra origins allowed to call the API, besides the server's own. */
  origins: string[];
  /** Send cookies with `Secure` (set when served over HTTPS, directly or via a proxy). */
  secureCookies: boolean;
  /**
   * Behind one reverse proxy (CloudFront, nginx): take the client address from the last
   * X-Forwarded-For entry, the one the proxy appended. Earlier entries are client-supplied.
   */
  trustProxy: boolean;
  ice: IceServer[];
  /** A TURN relay using the TURN REST API (coturn `use-auth-secret`), for voice behind strict NATs. */
  turn?: TurnOptions | null;
  staticDir: string | null;
  /**
   * New accounts per address per hour, and sign-in attempts per address per 15 minutes.
   * Generous because players behind carrier-grade NAT or one Wi-Fi share an address;
   * the per-email limit is what stops password guessing.
   */
  registrations?: number | undefined;
  logins?: number | undefined;
  /** Delivers sign-in codes. Without one they are printed in the server log. */
  mailer?: Mailer | undefined;
  /** Email domains accepted besides the big providers (EMAIL_DOMAINS), such as a school's. */
  emailDomains?: string[];
  /**
   * The first admin password (ADMIN_PASSWORD), stored on first start only. Without one, a
   * random password is made and printed in the log. It is changed from /admin.
   */
  adminPassword?: string | null;
}

export interface TurnOptions {
  urls: string[];
  secret: string;
  /** Credential lifetime in seconds. */
  ttl?: number;
}

/** Time-limited TURN credentials: username `expiry:account`, password HMAC-SHA1 of it. */
export function turnCredentials(turn: TurnOptions, userId: number, now = Date.now()): IceServer {
  const username = `${Math.floor(now / 1000) + (turn.ttl ?? 86_400)}:${userId}`;
  const credential = createHmac('sha1', turn.secret).update(username).digest('base64');
  return { urls: turn.urls, username, credential };
}

const SESSION_COOKIE = 'solstice_session';
/** "Remember me on this device": signed in for 30 days. */
const REMEMBERED_SESSION = 30 * 24 * 3600 * 1000;
/** Otherwise the cookie ends with the browser session, and the server forgets it within a day. */
const BROWSER_SESSION = 24 * 3600 * 1000;
/** A code is good for 10 minutes; the sign-in it belongs to can be finished for 30. */
const CODE_TTL = 10 * 60_000;
const TICKET_TTL = 30 * 60_000;
const CODE_ATTEMPTS = 5;
/**
 * New visitors counted per address per hour. A school or one carrier's NAT shares an
 * address; past this, someone opening the game from there is counted on a later visit.
 */
const NEW_VISITORS = 60;
const MAIL_PROVIDERS = 'Gmail, Outlook, Yahoo, iCloud or Proton';
const BLOCKED = 'This account has been blocked from Bay City.';
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.fbx': 'application/octet-stream',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' data: blob: https://*.googleusercontent.com",
  // Model textures embedded in .glb files are fetched from blob: URLs.
  "connect-src 'self' ws: wss: blob: data: https://accounts.google.com/gsi/",
  'frame-src https://accounts.google.com/gsi/',
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

function securityHeaders(response: ServerResponse) {
  response.setHeader('Content-Security-Policy', CSP);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Google's sign-in popup needs to talk back to this window.
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  response.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
}

const clock = (ms: number) => {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

export function startServer(options: ServerOptions) {
  const store = new Store(options.database);
  const turn = options.turn ?? null;
  const ice: IceProvider = (userId) =>
    turn ? [...options.ice, turnCredentials(turn, userId)] : options.ice;
  const hub = new Hub(store, ice);
  const loginLimit = new RateLimiter(options.logins ?? 30, 15 * 60_000);
  const emailLimit = new RateLimiter(8, 15 * 60_000);
  const registerLimit = new RateLimiter(options.registrations ?? 20, 60 * 60_000);
  const verifyLimit = new RateLimiter(60, 15 * 60_000);
  const lookupLimit = new RateLimiter(120, 60_000);
  const visitLimit = new RateLimiter(NEW_VISITORS, 60 * 60_000);
  const throttle = new CodeThrottle();
  const mailer = options.mailer ?? new LogMailer();
  const extraDomains = new Set((options.emailDomains ?? []).map((d) => d.toLowerCase()));
  const staticRoot = options.staticDir ? resolve(options.staticDir) : null;
  const purge = setInterval(() => store.purgeSessions(), 3600_000);
  purge.unref();

  const clientIp = (request: IncomingMessage) => {
    const forwarded = request.headers['x-forwarded-for'];
    if (options.trustProxy && typeof forwarded === 'string')
      return forwarded.split(',').at(-1)!.trim() || 'unknown';
    return request.socket.remoteAddress ?? 'unknown';
  };
  const secure = (request: IncomingMessage) =>
    options.secureCookies ||
    (options.trustProxy && request.headers['x-forwarded-proto'] === 'https');
  /** Requests that change state must come from the game's own page. */
  const sameOrigin = (request: IncomingMessage) => {
    const origin = request.headers.origin;
    if (!origin) return false;
    if (options.origins.includes(origin)) return true;
    try {
      return new URL(origin).host === request.headers.host;
    } catch {
      return false;
    }
  };
  /** A blocked account's sessions are gone, but one checked mid-request still counts as none. */
  const sessionUser = (request: IncomingMessage) => {
    const token = cookies(request).get(SESSION_COOKIE);
    if (!token || token.length > 100) return null;
    const user = store.sessionUser(tokenHash(token));
    return user && !user.blocked_at ? user : null;
  };
  /** The visitor's country, as CloudFront saw it (only trusted behind the proxy). */
  const viewerCountry = (request: IncomingMessage) => {
    const code = request.headers['cloudfront-viewer-country'];
    return options.trustProxy && typeof code === 'string' && /^[A-Z]{2}$/.test(code) ? code : null;
  };
  const admin = new Admin({
    store,
    hub,
    seed: options.adminPassword ?? null,
    secure: (request) => secure(request),
    sameOrigin: (request) => sameOrigin(request),
    clientIp: (request) => clientIp(request),
  });
  const startSession = (
    request: IncomingMessage,
    response: ServerResponse,
    userId: number,
    remember: boolean,
  ) => {
    const token = newToken();
    store.createSession(tokenHash(token), userId, remember ? REMEMBERED_SESSION : BROWSER_SESSION);
    store.seen(userId, viewerCountry(request));
    response.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/` +
        (remember ? `; Max-Age=${REMEMBERED_SESSION / 1000}` : '') +
        (secure(request) ? '; Secure' : ''),
    );
  };
  const account = (userId: number) => {
    const user = store.userById(userId)!;
    const profile = store.profile(userId);
    return {
      email: user.email,
      username: user.username,
      firstName: user.first_name,
      google: !!user.google_sub,
      profile: profile && {
        name: profile.name,
        appearance: profile.appearance,
        progress: profile.progress,
        savedAt: profile.saved_at,
      },
    };
  };

  const tooSoon = (response: ServerResponse, wait: number) => {
    response.setHeader('Retry-After', String(Math.ceil(wait / 1000)));
    return json(response, 429, {
      error: `Wait ${clock(wait)} before asking for another code.`,
      retryAfter: Math.ceil(wait / 1000),
    });
  };
  /** Email a fresh code. False when the mail server would not take it. */
  const mailCode = async (
    email: string,
    code: string,
    purpose: CodePurpose,
    name: string | null,
  ) => {
    try {
      await mailer.send(codeEmail({ to: email, code, purpose, name, minutes: CODE_TTL / 60_000 }));
      return true;
    } catch (error) {
      console.error(`Could not email a code: ${error instanceof Error ? error.message : error}`);
      return false;
    }
  };
  /** Start a sign-up or sign-in that finishes with the code just emailed. */
  const startChallenge = async (
    response: ServerResponse,
    challenge: {
      purpose: CodePurpose;
      email: string;
      userId: number | null;
      pending: unknown;
      remember: boolean;
      name: string | null;
      shownEmail: string;
    },
  ) => {
    const key = emailKey(challenge.email);
    const wait = throttle.remaining(key);
    if (wait) return tooSoon(response, wait);
    const ticket = newToken();
    const code = newCode();
    const now = Date.now();
    if (!(await mailCode(challenge.email, code, challenge.purpose, challenge.name)))
      return json(response, 502, {
        error: 'We could not send the email just now. Try again in a minute.',
      });
    store.createChallenge({
      ticket_hash: tokenHash(ticket),
      purpose: challenge.purpose,
      email: challenge.email,
      email_key: key,
      user_id: challenge.userId,
      pending: challenge.pending === null ? null : JSON.stringify(challenge.pending),
      code_hash: codeHash(ticket, code),
      remember: challenge.remember ? 1 : 0,
      code_expires_at: now + CODE_TTL,
      expires_at: now + TICKET_TTL,
    });
    throttle.record(key, now);
    return json(response, 202, {
      ticket,
      purpose: challenge.purpose,
      email: challenge.shownEmail,
      resendIn: Math.ceil(throttle.remaining(key, now) / 1000),
      expiresIn: CODE_TTL / 1000,
    });
  };

  async function api(request: IncomingMessage, response: ServerResponse, url: URL) {
    const path = url.pathname;
    const method = request.method ?? 'GET';
    if (path.startsWith('/api/admin/')) return admin.api(request, response, url);
    if (method === 'GET' && path === '/api/config')
      return json(response, 200, {
        google: options.googleClientId,
        online: hub.count,
        mail: mailer.kind,
        emailDomains: [...extraDomains],
      });
    if (method === 'GET' && path === '/api/auth/username') {
      if (!lookupLimit.take(clientIp(request)))
        return json(response, 429, { error: 'Slow down a little.' });
      const name = (url.searchParams.get('name') ?? '').trim();
      const problem = usernameProblem(name);
      if (problem) return json(response, 200, { available: false, problem });
      const taken = store.usernameTaken(name);
      return json(response, 200, {
        available: !taken,
        problem: taken ? 'That username is taken.' : null,
      });
    }
    if (method === 'GET' && path === '/api/leaderboard')
      return json(response, 200, { players: store.leaderboard(10) });
    if (method === 'GET' && path === '/api/me') {
      const user = sessionUser(request);
      return user
        ? json(response, 200, account(user.id))
        : json(response, 401, { error: 'Not signed in.' });
    }
    if (method !== 'POST') return json(response, 404, { error: 'Not found.' });
    if (!sameOrigin(request))
      return json(response, 403, { error: 'Cross-origin request refused.' });
    if (!(request.headers['content-type'] ?? '').startsWith('application/json'))
      return json(response, 415, { error: 'Send JSON.' });
    const body = await readObject(request);
    if (!body) return json(response, 400, { error: 'Malformed request.' });
    const ip = clientIp(request);
    switch (path) {
      case '/api/visit': {
        // The page opened: count this browser if it is new, and say how many have come.
        let counted = cookies(request).get(VISITOR_COOKIE) === '1';
        if (!counted && !automated(request.headers['user-agent']) && visitLimit.take(ip)) {
          store.countVisitor();
          counted = true;
        }
        if (counted)
          response.setHeader(
            'Set-Cookie',
            `${VISITOR_COOKIE}=1; HttpOnly; SameSite=Lax; Path=/api/visit; Max-Age=${VISITOR_COOKIE_AGE}` +
              (secure(request) ? '; Secure' : ''),
          );
        return json(response, 200, { visitors: store.visitors() });
      }
      case '/api/auth/register': {
        if (!registerLimit.take(ip))
          return json(response, 429, { error: 'Too many sign-ups from here. Try again later.' });
        const firstName = personName(body.firstName);
        const lastName = personName(body.lastName);
        if (!firstName)
          return json(response, 400, { error: 'Enter your first name.', field: 'firstName' });
        const username = typeof body.username === 'string' ? body.username.trim() : '';
        const nameProblem = usernameProblem(username);
        if (nameProblem) return json(response, 400, { error: nameProblem, field: 'username' });
        const email = normalizeEmail(body.email);
        if (!email)
          return json(response, 400, { error: 'Enter a valid email address.', field: 'email' });
        if (!allowedProvider(email, extraDomains))
          return json(response, 400, {
            error: `Use an address from a real email provider, like ${MAIL_PROVIDERS}. Temporary inboxes are not accepted.`,
            field: 'email',
          });
        const problem = passwordProblem(body.password);
        if (problem) return json(response, 400, { error: problem, field: 'password' });
        if (store.userByMailbox(email))
          return json(response, 409, {
            error: 'That email already has an account. Sign in instead.',
            field: 'email',
          });
        if (store.usernameTaken(username))
          return json(response, 409, { error: 'That username is taken.', field: 'username' });
        const key = emailKey(email);
        const wait = throttle.remaining(key);
        if (wait) return tooSoon(response, wait);
        return startChallenge(response, {
          purpose: 'register',
          email,
          userId: null,
          pending: {
            username,
            firstName,
            lastName: lastName || null,
            password: await hashPassword(body.password as string),
          },
          remember: body.remember === true,
          name: firstName,
          shownEmail: email,
        });
      }
      case '/api/auth/login': {
        const given = typeof body.login === 'string' ? body.login : body.email;
        const login = typeof given === 'string' ? given.trim().slice(0, 254) : '';
        const email = login.includes('@') ? normalizeEmail(login) : null;
        const limitKey = email ? emailKey(email) : login.toLowerCase();
        if (!loginLimit.take(ip) || (limitKey && !emailLimit.take(limitKey)))
          return json(response, 429, {
            error: 'Too many attempts. Wait a few minutes and try again.',
          });
        const password = typeof body.password === 'string' ? body.password.slice(0, 128) : '';
        const user = email
          ? store.userByMailbox(email)
          : login
            ? store.userByUsername(login)
            : undefined;
        const valid = await verifyPassword(password, user?.password ?? null);
        if (!user || !valid)
          return json(response, 401, { error: 'Wrong email, username or password.' });
        if (user.blocked_at) return json(response, 403, { error: BLOCKED });
        if (limitKey) emailLimit.clear(limitKey);
        return startChallenge(response, {
          purpose: 'login',
          email: user.email,
          userId: user.id,
          pending: null,
          remember: body.remember === true,
          name: user.first_name ?? user.username,
          shownEmail: maskEmail(user.email),
        });
      }
      case '/api/auth/verify': {
        if (!verifyLimit.take(ip))
          return json(response, 429, { error: 'Too many attempts. Wait a few minutes.' });
        const ticket =
          typeof body.ticket === 'string' && body.ticket.length <= 100 ? body.ticket : '';
        const code = typeof body.code === 'string' ? body.code.replace(/\D/g, '') : '';
        const row = ticket ? store.challenge(tokenHash(ticket)) : undefined;
        const now = Date.now();
        if (!row || row.expires_at < now)
          return json(response, 410, { error: 'This sign-in timed out. Start again.' });
        if (row.attempts >= CODE_ATTEMPTS)
          return json(response, 429, { error: 'Too many wrong codes. Send a new code.' });
        if (row.code_expires_at < now)
          return json(response, 400, { error: 'That code has expired. Send a new one.' });
        if (code.length !== 6 || !codeMatches(ticket, code, row.code_hash)) {
          store.failedAttempt(row.ticket_hash);
          const left = CODE_ATTEMPTS - row.attempts - 1;
          return json(response, 400, {
            error:
              left > 0
                ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.`
                : 'That code is not right. Send a new code to try again.',
          });
        }
        store.deleteChallenge(row.ticket_hash);
        throttle.reset(row.email_key);
        let userId: number;
        if (row.purpose === 'register') {
          const pending = JSON.parse(row.pending ?? '{}') as {
            username: string;
            firstName: string;
            lastName: string | null;
            password: string;
          };
          if (store.userByMailbox(row.email))
            return json(response, 409, {
              error: 'That email already has an account. Sign in instead.',
              restart: true,
            });
          if (store.usernameTaken(pending.username))
            return json(response, 409, {
              error: `Someone just took ${pending.username}. Pick another username.`,
              restart: true,
            });
          try {
            userId = store.createUser({
              email: row.email,
              password: pending.password,
              username: pending.username,
              firstName: pending.firstName,
              lastName: pending.lastName,
              verified: true,
            }).id;
          } catch {
            return json(response, 409, {
              error: 'That email or username was just taken. Start again.',
              restart: true,
            });
          }
        } else {
          const user = row.user_id ? store.userById(row.user_id) : undefined;
          if (!user) return json(response, 410, { error: 'This sign-in timed out. Start again.' });
          if (user.blocked_at) return json(response, 403, { error: BLOCKED });
          userId = user.id;
          store.markVerified(userId);
        }
        startSession(request, response, userId, row.remember === 1);
        return json(response, 200, account(userId));
      }
      case '/api/auth/resend': {
        const ticket =
          typeof body.ticket === 'string' && body.ticket.length <= 100 ? body.ticket : '';
        const row = ticket ? store.challenge(tokenHash(ticket)) : undefined;
        const now = Date.now();
        if (!row || row.expires_at < now)
          return json(response, 410, { error: 'This sign-in timed out. Start again.' });
        const wait = throttle.remaining(row.email_key, now);
        if (wait) return tooSoon(response, wait);
        const code = newCode();
        const name =
          row.purpose === 'register'
            ? ((JSON.parse(row.pending ?? '{}') as { firstName?: string }).firstName ?? null)
            : (() => {
                const user = row.user_id ? store.userById(row.user_id) : undefined;
                return user?.first_name ?? user?.username ?? null;
              })();
        if (!(await mailCode(row.email, code, row.purpose, name)))
          return json(response, 502, {
            error: 'We could not send the email just now. Try again in a minute.',
          });
        store.renewChallenge(row.ticket_hash, codeHash(ticket, code), now + CODE_TTL);
        throttle.record(row.email_key, now);
        return json(response, 200, {
          resendIn: Math.ceil(throttle.remaining(row.email_key, now) / 1000),
          expiresIn: CODE_TTL / 1000,
        });
      }
      case '/api/auth/google': {
        if (!options.googleClientId)
          return json(response, 404, { error: 'Google sign-in is not set up on this server.' });
        if (!loginLimit.take(ip)) return json(response, 429, { error: 'Too many attempts.' });
        if (typeof body.credential !== 'string')
          return json(response, 400, { error: 'Missing credential.' });
        let identity;
        try {
          identity = await verifyGoogleCredential(body.credential, options.googleClientId);
        } catch {
          return json(response, 503, { error: 'Could not reach Google. Try again.' });
        }
        if (!identity) return json(response, 401, { error: 'Google sign-in failed.' });
        let user = store.userByGoogle(identity.sub);
        if (!user) {
          const existing = store.userByMailbox(identity.email);
          // Google verified this address, so it may claim the account with that email.
          if (existing) {
            store.linkGoogle(existing.id, identity.sub);
            user = existing;
          } else
            user = store.createUser({
              email: identity.email,
              password: null,
              googleSub: identity.sub,
              verified: true,
            });
        }
        if (user.blocked_at) return json(response, 403, { error: BLOCKED });
        startSession(request, response, user.id, body.remember === true);
        return json(response, 200, account(user.id));
      }
      case '/api/auth/logout': {
        const token = cookies(request).get(SESSION_COOKIE);
        if (token) store.deleteSession(tokenHash(token));
        response.setHeader(
          'Set-Cookie',
          `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
        );
        return json(response, 200, { ok: true });
      }
      case '/api/account/username': {
        // Accounts made with Google start without a username; they choose one, once.
        const user = sessionUser(request);
        if (!user) return json(response, 401, { error: 'Sign in first.' });
        if (user.username)
          return json(response, 409, { error: 'Your username is already set.', field: 'username' });
        const name = typeof body.username === 'string' ? body.username.trim() : '';
        const problem = usernameProblem(name);
        if (problem) return json(response, 400, { error: problem, field: 'username' });
        if (store.usernameTaken(name))
          return json(response, 409, { error: 'That username is taken.', field: 'username' });
        try {
          store.setUsername(user.id, name);
        } catch {
          return json(response, 409, { error: 'That username is taken.', field: 'username' });
        }
        return json(response, 200, account(user.id));
      }
      case '/api/profile': {
        // The player's name in the world is their username; only the look is chosen here,
        // and only once: after that it is fixed (outfits change through saves).
        const user = sessionUser(request);
        if (!user) return json(response, 401, { error: 'Sign in first.' });
        if (!user.username) return json(response, 409, { error: 'Choose a username first.' });
        if (store.profile(user.id)) return json(response, 200, account(user.id));
        const appearance = parseAppearance(body.appearance);
        if (!appearance) return json(response, 400, { error: 'Pick an appearance.' });
        // A new player wears one of the starter outfits.
        if (!canWear(appearance.outfit, [])) appearance.outfit = DEFAULT_OUTFIT;
        try {
          store.createProfile(user.id, user.username, appearance);
        } catch {
          return json(response, 409, { error: 'Your profile could not be created. Try again.' });
        }
        return json(response, 200, account(user.id));
      }
    }
    return json(response, 404, { error: 'Not found.' });
  }

  function serveStatic(request: IncomingMessage, response: ServerResponse, path: string) {
    if (!staticRoot) return json(response, 404, { error: 'Not found.' });
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      return json(response, 400, { error: 'Bad path.' });
    }
    let file = normalize(join(staticRoot, decoded));
    if (file !== staticRoot && !file.startsWith(staticRoot + sep))
      return json(response, 403, { error: 'Forbidden.' });
    if (!existsSync(file) || statSync(file).isDirectory()) {
      if (extname(decoded)) return json(response, 404, { error: 'Not found.' });
      file = join(staticRoot, 'index.html');
    }
    const hashed = file.includes(`${sep}assets${sep}`) && /-[\w-]{8,}\.\w+$/.test(file);
    const stat = statSync(file);
    const etag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
    // Build output is fingerprinted and never changes. Models and textures keep their names,
    // so caches (the browser, a CDN) hold them for a day and revalidate; the page itself
    // is always revalidated so a deploy shows up on the next load.
    const cache = hashed
      ? 'public, max-age=31536000, immutable'
      : extname(file) === '.html'
        ? 'no-cache'
        : 'public, max-age=86400';
    const headers = {
      'Cache-Control': cache,
      ETag: etag,
      'Last-Modified': stat.mtime.toUTCString(),
    };
    if (request.headers['if-none-match'] === etag) {
      response.writeHead(304, headers);
      return response.end();
    }
    response.writeHead(200, {
      ...headers,
      'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': stat.size,
    });
    if (request.method === 'HEAD') return response.end();
    createReadStream(file)
      .on('error', () => response.destroy())
      .pipe(response);
  }

  const server = createServer((request, response) => {
    securityHeaders(response);
    const url = addressed(request);
    if (!url) return json(response, 400, { error: 'Bad request.' });
    if (url.pathname === '/api/worlds' && request.method === 'GET')
      return json(response, 200, { worlds: hub.choices });
    if (url.pathname === '/health') return json(response, 200, { ok: true, online: hub.count });
    // The admin pages: not linked from anywhere in the game.
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/'))
      return admin.page(request, response, url.pathname);
    if (url.pathname.startsWith('/api/'))
      return void api(request, response, url).catch((error: unknown) => {
        console.error(error);
        if (!response.headersSent) json(response, 500, { error: 'Server error.' });
      });
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return json(response, 405, { error: 'Method not allowed.' });
    serveStatic(request, response, url.pathname);
  });

  server.on('upgrade', (request, stream) => {
    // Someone hanging up during the handshake is not a reason for the server to stop.
    stream.on('error', () => stream.destroy());
    const url = addressed(request);
    if (!url) return reject(stream, 400, 'Bad Request');
    if (url.pathname !== '/ws') return reject(stream, 404, 'Not Found');
    const world = url.searchParams.get('world');
    if (world && !hub.choices.some((choice) => choice.id === world))
      return reject(stream, 404, 'Not Found');
    if (!sameOrigin(request)) return reject(stream, 403, 'Forbidden');
    const user = sessionUser(request);
    if (!user) return reject(stream, 401, 'Unauthorized');
    const profile = store.profile(user.id);
    if (!profile) return reject(stream, 409, 'Conflict');
    const socket = accept(request, stream, 24 * 1024);
    if (socket)
      hub.connect(socket, user.id, profile, viewerCountry(request), url.searchParams.get('resume'));
  });

  server.listen(options.port, options.host);
  return {
    server,
    store,
    hub,
    admin,
    close: () =>
      new Promise<void>((done) => {
        hub.stop();
        clearInterval(purge);
        server.close(() => {
          store.close();
          done();
        });
        server.closeAllConnections();
      }),
  };
}

/**
 * The address a request asks for; null when it is not one. Scanners send `//` and worse,
 * and an exception out of the request handler would take the whole server, and everyone
 * playing on it, down.
 */
function addressed(request: IncomingMessage) {
  try {
    return new URL(request.url ?? '/', 'http://localhost');
  } catch {
    return null;
  }
}

function positive(value: string | undefined) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}

function turnFromEnv(): TurnOptions | null {
  const urls = (process.env.TURN_URLS ?? '').split(',').filter(Boolean);
  const secret = process.env.TURN_SECRET ?? '';
  if (!urls.length) return null;
  if (secret.length < 16) {
    console.warn('TURN_URLS is set but TURN_SECRET is missing or short; voice relay is off.');
    return null;
  }
  return { urls, secret };
}

function iceFromEnv(): IceServer[] {
  try {
    const value = process.env.ICE_SERVERS;
    if (value) return JSON.parse(value) as IceServer[];
  } catch {
    console.warn('ICE_SERVERS is not valid JSON; using the default STUN server.');
  }
  return [{ urls: 'stun:stun.l.google.com:19302' }];
}

if (import.meta.main) {
  const options: ServerOptions = {
    port: Number(process.env.PORT ?? 8787),
    host: process.env.HOST ?? '127.0.0.1',
    database: process.env.DATABASE ?? 'data/solstice.db',
    googleClientId: process.env.GOOGLE_CLIENT_ID || null,
    origins: (process.env.ALLOWED_ORIGINS ?? '').split(',').filter(Boolean),
    secureCookies: process.env.COOKIE_SECURE === '1',
    trustProxy: process.env.TRUST_PROXY === '1',
    ice: iceFromEnv(),
    turn: turnFromEnv(),
    registrations: positive(process.env.REGISTRATIONS_PER_HOUR),
    logins: positive(process.env.LOGINS_PER_15_MIN),
    staticDir: existsSync('dist/index.html') ? 'dist' : null,
    mailer: mailerFromEnv(process.env),
    emailDomains: [...parseDomains(process.env.EMAIL_DOMAINS)],
    adminPassword: process.env.ADMIN_PASSWORD || null,
  };
  const { close } = startServer(options);
  console.log(
    `SOLSTICE server on http://${options.host}:${options.port}` +
      (options.staticDir ? ' (serving dist/)' : ' (API only; run `npm run dev` for the game)') +
      (options.googleClientId
        ? ''
        : '\nGoogle sign-in is off: set GOOGLE_CLIENT_ID to enable it.') +
      (options.mailer?.kind === 'smtp'
        ? `\nSign-in codes are emailed through ${process.env.SMTP_HOST}.`
        : '\nSMTP is not set up: sign-in codes are printed here instead of emailed (see SMTP_HOST in .env.example).'),
  );
  const shutdown = () => void close().then(() => process.exit(0));
  // Whatever slips through is written down; the players in the world stay in it.
  process.on('uncaughtException', (error) => console.error('Uncaught:', error));
  process.on('unhandledRejection', (reason) => console.error('Unhandled:', reason));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
