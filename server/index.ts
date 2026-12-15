// SOLSTICE server: accounts and saves over HTTP, the shared world over WebSocket, and the
// built game from dist/. Run with `npm run server` (Node 24 runs the TypeScript directly).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHmac } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { Store } from './db.ts';
import {
  RateLimiter,
  hashPassword,
  newToken,
  normalizeEmail,
  passwordProblem,
  tokenHash,
  verifyGoogleCredential,
  verifyPassword,
} from './auth.ts';
import { accept, reject } from './websocket.ts';
import { Hub, type IceProvider, type IceServer } from './world.ts';
import { cleanName, parseAppearance } from '../shared/protocol.ts';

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
  registrations?: number;
  logins?: number;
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
const SESSION_TTL = 30 * 24 * 3600 * 1000;
const MAX_BODY = 16 * 1024;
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

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function cookies(request: IncomingMessage) {
  const out = new Map<string, string>();
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) out.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
  }
  return out;
}

function readBody(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolveBody, rejectBody) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        rejectBody(new Error('too large'));
        request.destroy();
      } else chunks.push(chunk);
    });
    request.on('end', () => {
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        rejectBody(new Error('bad json'));
      }
    });
    request.on('error', rejectBody);
  });
}

export function startServer(options: ServerOptions) {
  const store = new Store(options.database);
  const turn = options.turn ?? null;
  const ice: IceProvider = (userId) =>
    turn ? [...options.ice, turnCredentials(turn, userId)] : options.ice;
  const hub = new Hub(store, ice);
  const loginLimit = new RateLimiter(options.logins ?? 30, 15 * 60_000);
  const emailLimit = new RateLimiter(8, 15 * 60_000);
  const registerLimit = new RateLimiter(options.registrations ?? 20, 60 * 60_000);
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
  const sessionUser = (request: IncomingMessage) => {
    const token = cookies(request).get(SESSION_COOKIE);
    if (!token || token.length > 100) return null;
    return store.sessionUser(tokenHash(token));
  };
  const startSession = (request: IncomingMessage, response: ServerResponse, userId: number) => {
    const token = newToken();
    store.createSession(tokenHash(token), userId, SESSION_TTL);
    response.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL / 1000}` +
        (secure(request) ? '; Secure' : ''),
    );
  };
  const account = (userId: number) => {
    const user = store.userById(userId)!;
    const profile = store.profile(userId);
    return {
      email: user.email,
      google: !!user.google_sub,
      profile: profile && {
        name: profile.name,
        appearance: profile.appearance,
        progress: profile.progress,
        savedAt: profile.saved_at,
      },
    };
  };

  async function api(request: IncomingMessage, response: ServerResponse, path: string) {
    const method = request.method ?? 'GET';
    if (method === 'GET' && path === '/api/config')
      return json(response, 200, { google: options.googleClientId, online: hub.count });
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
    let body: Record<string, unknown>;
    try {
      const parsed = await readBody(request);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('shape');
      body = parsed as Record<string, unknown>;
    } catch {
      return json(response, 400, { error: 'Malformed request.' });
    }
    const ip = clientIp(request);
    switch (path) {
      case '/api/auth/register': {
        if (!registerLimit.take(ip))
          return json(response, 429, { error: 'Too many new accounts from here. Try later.' });
        const email = normalizeEmail(body.email);
        if (!email) return json(response, 400, { error: 'Enter a valid email address.' });
        const problem = passwordProblem(body.password);
        if (problem) return json(response, 400, { error: problem });
        if (store.userByEmail(email))
          return json(response, 409, {
            error: 'That email already has an account. Sign in instead.',
          });
        const user = store.createUser(email, await hashPassword(body.password as string), null);
        startSession(request, response, user.id);
        return json(response, 201, account(user.id));
      }
      case '/api/auth/login': {
        const email = normalizeEmail(body.email);
        if (!loginLimit.take(ip) || (email && !emailLimit.take(email)))
          return json(response, 429, {
            error: 'Too many attempts. Wait a few minutes and try again.',
          });
        const password = typeof body.password === 'string' ? body.password.slice(0, 128) : '';
        const user = email ? store.userByEmail(email) : undefined;
        const valid = await verifyPassword(password, user?.password ?? null);
        if (!user || !valid) return json(response, 401, { error: 'Wrong email or password.' });
        if (email) emailLimit.clear(email);
        startSession(request, response, user.id);
        return json(response, 200, account(user.id));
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
          const existing = store.userByEmail(identity.email);
          // Google verified this address, so it may claim the account with that email.
          if (existing) {
            store.linkGoogle(existing.id, identity.sub);
            user = existing;
          } else user = store.createUser(identity.email, null, identity.sub);
        }
        startSession(request, response, user.id);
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
      case '/api/profile': {
        const user = sessionUser(request);
        if (!user) return json(response, 401, { error: 'Sign in first.' });
        const name = cleanName(body.name);
        const appearance = parseAppearance(body.appearance);
        if (name.length < 3)
          return json(response, 400, { error: 'Names need at least 3 letters or digits.' });
        if (!appearance) return json(response, 400, { error: 'Pick an appearance.' });
        if (store.nameTaken(name, user.id))
          return json(response, 409, { error: `${name} is taken. Try another name.` });
        if (hub.isOnline(user.id))
          return json(response, 409, { error: 'You are already in the world on another tab.' });
        if (store.profile(user.id)) store.updateIdentity(user.id, name, appearance);
        else store.createProfile(user.id, name, appearance);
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
    createReadStream(file).pipe(response);
  }

  const server = createServer((request, response) => {
    securityHeaders(response);
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname === '/health') return json(response, 200, { ok: true, online: hub.count });
    if (url.pathname.startsWith('/api/'))
      return void api(request, response, url.pathname).catch((error: unknown) => {
        console.error(error);
        if (!response.headersSent) json(response, 500, { error: 'Server error.' });
      });
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return json(response, 405, { error: 'Method not allowed.' });
    serveStatic(request, response, url.pathname);
  });

  server.on('upgrade', (request, stream) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') return reject(stream, 404, 'Not Found');
    if (!sameOrigin(request)) return reject(stream, 403, 'Forbidden');
    const user = sessionUser(request);
    if (!user) return reject(stream, 401, 'Unauthorized');
    const profile = store.profile(user.id);
    if (!profile) return reject(stream, 409, 'Conflict');
    const socket = accept(request, stream, 24 * 1024);
    if (socket) hub.connect(socket, user.id, profile);
  });

  server.listen(options.port, options.host);
  return {
    server,
    store,
    hub,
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
  };
  const { close } = startServer(options);
  console.log(
    `SOLSTICE server on http://${options.host}:${options.port}` +
      (options.staticDir ? ' (serving dist/)' : ' (API only; run `npm run dev` for the game)') +
      (options.googleClientId ? '' : '\nGoogle sign-in is off: set GOOGLE_CLIENT_ID to enable it.'),
  );
  const shutdown = () => void close().then(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
