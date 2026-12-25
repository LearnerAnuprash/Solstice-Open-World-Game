// End-to-end checks of the server: run with `npm run test:server`.
import { FAIR } from '../../shared/fair.ts';
import { HORSES, HORSE_CARS_FROM, HORSE_PRICE } from '../../shared/horses.ts';
import { WILD, WILD_FIELDS } from '../../shared/wildlife.ts';
import { after, before, describe, test } from 'node:test';
import { RING } from '../../shared/duel.ts';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../index.ts';
import {
  BRAWL_FIELDS,
  CREATURE_DENS,
  CREATURE_FIELDS,
  GUNMAN_FIELDS,
  GUNMAN_KING,
  STREET_PEOPLE,
  TRAFFIC_FIELDS,
  pocketsOf,
} from '../../shared/npcs.ts';
import { PLACES } from '../coop.ts';
import { DAY, SPAWN, hourAt, type ServerMessage } from '../../shared/protocol.ts';
import { CodeThrottle, hashPassword } from '../auth.ts';
import { allowedProvider, emailKey, maskEmail } from '../../shared/email.ts';
import { SmtpMailer, codeEmail, type MailMessage, type Mailer } from '../mail.ts';

/** Keeps the emails instead of sending them. */
class TestMailer implements Mailer {
  readonly kind = 'smtp' as const;
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage) {
    this.sent.push(message);
  }
  code(to: string) {
    const message = this.sent.findLast((m) => m.to === to);
    assert.ok(message, `no email to ${to}`);
    return /^(\d{6}) /.exec(message.subject)![1];
  }
}
const mail = new TestMailer();
const ADMIN_PASSWORD = 'first-admin-password';

let base = '';
let origin = '';
let instance: ReturnType<typeof startServer>;

before(async () => {
  instance = startServer({
    port: 0,
    host: '127.0.0.1',
    database: ':memory:',
    googleClientId: null,
    origins: [],
    secureCookies: false,
    trustProxy: false,
    ice: [],
    staticDir: null,
    registrations: 100,
    mailer: mail,
    emailDomains: ['example.com'],
    adminPassword: ADMIN_PASSWORD,
  });
  await new Promise<void>((done) => instance.server.once('listening', () => done()));
  const port = (instance.server.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
  origin = base;
});
after(() => instance.close());

const appearance = {
  body: 'female',
  complexion: 'dark',
  hair: 'long',
  hairColor: 'black',
  beard: false,
};

async function post(
  path: string,
  body: unknown,
  cookie = '',
  headers: Record<string, string> = {},
) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie, ...headers },
    body: JSON.stringify(body),
  });
  const setCookie = response.headers.get('set-cookie') ?? '';
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    cookie: setCookie.split(';')[0],
    setCookie,
  };
}

/** Sign in again, code and all. */
async function signedIn(email: string) {
  const started = await post('/api/auth/login', { login: email, password: 'bay-city-9' });
  return post('/api/auth/verify', { ticket: started.body.ticket, code: mail.code(email) });
}

/** Sign up and enter the emailed code; returns the session cookie. */
async function register(email: string, username: string, extra: Record<string, unknown> = {}) {
  const started = await post('/api/auth/register', {
    firstName: username,
    username,
    email,
    password: 'bay-city-9',
    remember: true,
    ...extra,
  });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const verified = await post('/api/auth/verify', {
    ticket: started.body.ticket,
    code: mail.code(email),
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  return verified;
}

async function account(email: string, name: string) {
  const registered = await register(email, name);
  const profile = await post('/api/profile', { appearance }, registered.cookie);
  assert.equal(profile.status, 200, JSON.stringify(profile.body));
  return registered.cookie;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Wait for something to become true on the server. */
async function until(ready: () => boolean, longest = 3000) {
  const end = Date.now() + longest;
  while (!ready()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await sleep(25);
  }
}

class Client {
  readonly messages: ServerMessage[] = [];
  private readonly waiters: {
    match: (m: ServerMessage) => boolean;
    done: (m: ServerMessage) => void;
  }[] = [];
  socket!: WebSocket;
  welcome!: Extract<ServerMessage, { type: 'welcome' }>;
  /** The close code, once the socket closes. */
  closed!: Promise<number>;
  static async open(cookie: string, resume = '') {
    const client = new Client();
    const url = base.replace('http', 'ws') + '/ws' + (resume ? `?resume=${resume}` : '');
    // Node's WebSocket (undici) accepts extra handshake headers.
    client.socket = new WebSocket(url, { headers: { Cookie: cookie, Origin: origin } } as never);
    client.closed = new Promise((done) =>
      client.socket.addEventListener('close', (event) => done(event.code)),
    );
    client.socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as ServerMessage;
      client.messages.push(message);
      for (const waiter of [...client.waiters])
        if (waiter.match(message)) {
          client.waiters.splice(client.waiters.indexOf(waiter), 1);
          waiter.done(message);
        }
    };
    client.welcome = await client.next('welcome');
    return client;
  }
  next<T extends ServerMessage['type']>(
    type: T,
    match: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true,
  ) {
    const seen = this.messages.find((m) => m.type === type && match(m as never));
    if (seen) {
      this.messages.splice(this.messages.indexOf(seen), 1);
      return Promise.resolve(seen as Extract<ServerMessage, { type: T }>);
    }
    return new Promise<Extract<ServerMessage, { type: T }>>((done, fail) => {
      const timer = setTimeout(() => {
        const recent = this.messages.filter((m) => m.type === type || m.type === 'notice');
        fail(new Error(`timed out waiting for ${type}; got ${JSON.stringify(recent.slice(-4))}`));
      }, 3000);
      this.waiters.push({
        match: (m) => m.type === type && match(m as never),
        done: (m) => {
          clearTimeout(timer);
          this.messages.splice(this.messages.indexOf(m), 1);
          done(m as never);
        },
      });
    });
  }
  send(message: unknown) {
    this.socket.send(JSON.stringify(message));
  }
  move(x: number, z: number, extra: Record<string, unknown> = {}) {
    this.send({
      type: 'state',
      x,
      y: 1.5,
      z,
      angle: 0,
      speed: 0,
      weapon: 0,
      aiming: false,
      dead: false,
      health: 100,
      wanted: 0,
      ...extra,
    });
  }
  close() {
    this.socket.close();
  }
}

describe('accounts', () => {
  const signUp = (body: Record<string, unknown>) =>
    post('/api/auth/register', {
      firstName: 'Ana',
      username: 'ana_bay',
      email: 'ana@example.com',
      password: 'bay-city-9',
      ...body,
    });

  test('sign-up checks names, email and password before sending a code', async () => {
    assert.equal((await signUp({ email: 'not-an-email' })).status, 400);
    assert.equal((await signUp({ password: 'short' })).status, 400);
    assert.equal((await signUp({ firstName: '  <> ' })).status, 400);
    for (const username of ['ab', 'has space', '1234', 'admin', 'x'.repeat(17)])
      assert.equal((await signUp({ username })).status, 400, username);
    const sent = mail.sent.length;
    for (const email of ['ana@yopmail.com', 'ana@tempmail.dev', 'ana@mailinator.com']) {
      const refused = await signUp({ email });
      assert.equal(refused.status, 400, email);
      assert.match(String(refused.body.error), /Gmail/);
    }
    assert.equal(mail.sent.length, sent, 'no email for a refused sign-up');
  });

  test('an account exists only once its emailed code is entered', async () => {
    const started = await signUp({ email: 'Ana@Example.com', remember: true });
    assert.equal(started.status, 202, JSON.stringify(started.body));
    assert.equal(started.setCookie, '', 'no session before the code');
    assert.equal(started.body.email, 'ana@example.com');
    assert.equal(started.body.resendIn, 0, 'one resend is allowed straight away');
    assert.equal(instance.store.userByMailbox('ana@example.com'), undefined);
    const email = mail.sent.at(-1)!;
    assert.equal(email.to, 'ana@example.com');
    assert.match(email.subject, /^\d{6} is your SOLSTICE confirmation code$/);
    assert.match(email.text, /Hi Ana,/);
    assert.doesNotMatch(email.text + email.html, /—/, 'no em dashes');

    const wrong = await post('/api/auth/verify', { ticket: started.body.ticket, code: '000000' });
    assert.equal(wrong.status, 400);
    assert.match(String(wrong.body.error), /4 tries left/);
    const ok = await post('/api/auth/verify', {
      ticket: started.body.ticket,
      code: mail.code('ana@example.com'),
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.match(ok.setCookie, /HttpOnly/);
    assert.match(ok.setCookie, /SameSite=Lax/);
    assert.match(ok.setCookie, /Max-Age=2592000/, 'remembered for 30 days');
    assert.equal(ok.body.username, 'ana_bay');
    assert.equal(ok.body.firstName, 'Ana');
    const user = instance.store.userByMailbox('ana@example.com')!;
    assert.ok(user.verified_at);
    assert.ok(user.password!.startsWith('scrypt$') && !user.password!.includes('bay-city-9'));
    // The code works once.
    const again = await post('/api/auth/verify', {
      ticket: started.body.ticket,
      code: mail.code('ana@example.com'),
    });
    assert.equal(again.status, 410);
  });

  test('one mailbox and one username are one account', async () => {
    assert.equal((await signUp({ username: 'someone_else' })).status, 409, 'same email');
    assert.equal((await signUp({ email: 'other@example.com', username: 'ANA_BAY' })).status, 409);
    await register('ana.bay@gmail.com', 'gmail_ana');
    for (const email of [
      'anabay@gmail.com',
      'a.n.a.b.a.y+games@gmail.com',
      'anabay@googlemail.com',
    ])
      assert.equal((await signUp({ email, username: 'gmail_ana2' })).status, 409, email);
    const free = await fetch(base + '/api/auth/username?name=fresh_name');
    assert.deepEqual(await free.json(), { available: true, problem: null });
    const taken = (await (await fetch(base + '/api/auth/username?name=Ana_Bay')).json()) as {
      available: boolean;
    };
    assert.equal(taken.available, false);
  });

  test('sign-in takes an email or username, then the emailed code', async () => {
    assert.equal(
      (await post('/api/auth/login', { login: 'ana@example.com', password: 'wrong-pass-1' }))
        .status,
      401,
    );
    assert.equal(
      (await post('/api/auth/login', { login: 'nobody@example.com', password: 'bay-city-9' }))
        .status,
      401,
    );
    const started = await post('/api/auth/login', { login: 'Ana_Bay', password: 'bay-city-9' });
    assert.equal(started.status, 202, JSON.stringify(started.body));
    assert.equal(started.setCookie, '');
    assert.equal(started.body.email, 'an***@example.com');
    assert.match(mail.sent.at(-1)!.subject, /sign-in code/);
    const ok = await post('/api/auth/verify', {
      ticket: started.body.ticket,
      code: mail.code('ana@example.com'),
    });
    assert.equal(ok.status, 200);
    assert.doesNotMatch(ok.setCookie, /Max-Age/, 'not remembered: ends with the browser session');
    const me = await fetch(base + '/api/me', { headers: { Cookie: ok.cookie } });
    assert.equal(me.status, 200);
    assert.equal((await post('/api/auth/logout', {}, ok.cookie)).status, 200);
    assert.equal((await fetch(base + '/api/me', { headers: { Cookie: ok.cookie } })).status, 401);
    // By email, in any spelling that reaches the same Gmail inbox.
    const dotted = await post('/api/auth/login', {
      login: 'anabay+x@gmail.com',
      password: 'bay-city-9',
    });
    assert.equal(dotted.status, 202);
    assert.equal(mail.sent.at(-1)!.to, 'ana.bay@gmail.com');
  });

  test('one resend straight away, then 90 seconds between codes', async () => {
    await register('resend@example.com', 'resender');
    const started = await post('/api/auth/login', { login: 'resender', password: 'bay-city-9' });
    assert.equal(started.status, 202);
    const first = mail.code('resend@example.com');
    const resent = await post('/api/auth/resend', { ticket: started.body.ticket });
    assert.equal(resent.status, 200, JSON.stringify(resent.body));
    assert.equal(resent.body.resendIn, 90);
    const blocked = await post('/api/auth/resend', { ticket: started.body.ticket });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.body.retryAfter) > 85 && Number(blocked.body.retryAfter) <= 90);
    assert.match(String(blocked.body.error), /Wait 1:[23]\d/);
    // Starting over does not get around it.
    const restart = await post('/api/auth/login', { login: 'resender', password: 'bay-city-9' });
    assert.equal(restart.status, 429);
    // Only the newest code works.
    const latest = mail.code('resend@example.com');
    if (latest !== first)
      assert.equal(
        (await post('/api/auth/verify', { ticket: started.body.ticket, code: first })).status,
        400,
      );
    assert.equal(
      (await post('/api/auth/verify', { ticket: started.body.ticket, code: latest })).status,
      200,
    );
  });

  test('the resend rule, over time', () => {
    const throttle = new CodeThrottle();
    const t = 1_000_000;
    assert.equal(throttle.remaining('a', t), 0);
    throttle.record('a', t);
    assert.equal(throttle.remaining('a', t), 0, 'first resend is immediate');
    throttle.record('a', t + 1000);
    assert.equal(throttle.remaining('a', t + 1000), 90_000);
    assert.equal(throttle.remaining('a', t + 61_000), 30_000);
    assert.equal(throttle.remaining('a', t + 91_000), 0);
    throttle.record('a', t + 91_000);
    assert.equal(throttle.remaining('a', t + 91_000), 90_000, 'every later code waits too');
    throttle.reset('a');
    assert.equal(throttle.remaining('a', t + 92_000), 0, 'a finished sign-in starts over');
  });

  test('five wrong codes use the code up', async () => {
    await register('guess@example.com', 'guesser');
    const started = await post('/api/auth/login', { login: 'guesser', password: 'bay-city-9' });
    for (let i = 0; i < 5; i++)
      assert.equal(
        (await post('/api/auth/verify', { ticket: started.body.ticket, code: '999999' })).status,
        mail.code('guess@example.com') === '999999' ? 200 : 400,
      );
    const late = await post('/api/auth/verify', {
      ticket: started.body.ticket,
      code: mail.code('guess@example.com'),
    });
    assert.equal(late.status, 429);
  });

  test('email rules: providers, mailboxes and masking', () => {
    assert.ok(allowedProvider('x@gmail.com'));
    assert.ok(allowedProvider('x@outlook.com'));
    assert.ok(!allowedProvider('x@yopmail.com'));
    assert.ok(!allowedProvider('x@temp-mail.org'));
    assert.ok(allowedProvider('x@school.edu', new Set(['school.edu'])));
    assert.equal(emailKey('A.Na+Games@GoogleMail.com'), 'ana@gmail.com');
    assert.equal(emailKey('ana+x@outlook.com'), 'ana@outlook.com');
    assert.equal(emailKey('a.na@outlook.com'), 'a.na@outlook.com', 'only Gmail ignores dots');
    assert.equal(emailKey('ana@pm.me'), 'ana@proton.me');
    assert.equal(maskEmail('ana@gmail.com'), 'an***@gmail.com');
  });

  test('cross-origin and non-JSON requests are refused', async () => {
    const foreign = await post(
      '/api/auth/login',
      { login: 'ana@example.com', password: 'bay-city-9' },
      '',
      { Origin: 'https://evil.example' },
    );
    assert.equal(foreign.status, 403);
    const form = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'text/plain' },
      body: '{}',
    });
    assert.equal(form.status, 415);
  });
  test('repeated wrong passwords are rate limited', async () => {
    let status = 0;
    for (let i = 0; i < 12; i++)
      status = (
        await post('/api/auth/login', { login: 'limit@example.com', password: 'nope-nope-1' }, '', {
          'X-Forwarded-For': '1.2.3.4',
        })
      ).status;
    assert.equal(status, 429);
  });
  test('the player name is the username, and it cannot be changed', async () => {
    const first = await register('n1@example.com', 'first_one');
    assert.equal((await post('/api/profile', { appearance: {} }, first.cookie)).status, 400);
    const named = await post('/api/profile', { name: 'Rider', appearance }, first.cookie);
    assert.equal(named.status, 200);
    assert.equal((named.body.profile as { name: string }).name, 'first_one');
    assert.equal(named.body.username, 'first_one');
    // The look is chosen once: asking again changes neither the name nor the look.
    const again = await post(
      '/api/profile',
      { name: 'Other', appearance: { ...appearance, hair: 'buzz', outfit: 'nightstalker' } },
      first.cookie,
    );
    assert.equal(again.status, 200);
    const kept = again.body.profile as {
      name: string;
      appearance: { hair: string; outfit: string };
    };
    assert.equal(kept.name, 'first_one');
    assert.equal(kept.appearance.hair, 'long');
    assert.equal(kept.appearance.outfit, 'tunic');
    // Only accounts without a username (made with Google) may choose one, and only once.
    const chosen = await post('/api/account/username', { username: 'new_name' }, first.cookie);
    assert.equal(chosen.status, 409);
  });

  test('an account made with Google chooses its username once', async () => {
    const google = await register('g1@example.com', 'google_one');
    const user = instance.store.userByUsername('google_one')!;
    instance.store.db.prepare('UPDATE users SET username = NULL WHERE id = ?').run(user.id);
    assert.equal((await post('/api/profile', { appearance }, google.cookie)).status, 409);
    const bad = await post('/api/account/username', { username: 'x' }, google.cookie);
    assert.equal(bad.status, 400);
    assert.equal(bad.body.field, 'username');
    const taken = await post('/api/account/username', { username: 'FIRST_ONE' }, google.cookie);
    assert.equal(taken.status, 409);
    const chosen = await post('/api/account/username', { username: 'Pick_Me' }, google.cookie);
    assert.equal(chosen.status, 200, JSON.stringify(chosen.body));
    assert.equal(chosen.body.username, 'Pick_Me');
    const twice = await post('/api/account/username', { username: 'Pick_Two' }, google.cookie);
    assert.equal(twice.status, 409);
    const profile = await post('/api/profile', { appearance }, google.cookie);
    assert.equal((profile.body.profile as { name: string }).name, 'Pick_Me');
  });
});

describe('visitors', () => {
  const CHROME =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
  const visit = (userAgent = CHROME, cookie = '') =>
    post('/api/visit', {}, cookie, { 'User-Agent': userAgent });

  test('each browser counts once, remembered by a cookie that holds nothing else', async () => {
    const before = (await visit(CHROME, 'solstice_visited=1')).body.visitors as number;
    const first = await visit();
    assert.equal(first.status, 200);
    assert.equal(first.body.visitors, before + 1);
    assert.equal(first.cookie, 'solstice_visited=1');
    assert.match(first.setCookie, /HttpOnly/);
    assert.match(first.setCookie, /Path=\/api\/visit/);
    const again = await visit(CHROME, first.cookie);
    assert.equal(again.body.visitors, before + 1);
    // Coming back renews the cookie, so a regular is never counted twice.
    assert.match(again.setCookie, /Max-Age=34560000/);
    const someoneElse = await visit();
    assert.equal(someoneElse.body.visitors, before + 2);
    assert.equal(instance.store.visitors(), before + 2);
  });
  test('crawlers, test browsers and scripts are not counted', async () => {
    const before = instance.store.visitors();
    for (const agent of [
      'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/140.0.0.0 Safari/537.36',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Chrome-Lighthouse',
      'curl/8.5.0',
      'python-requests/2.32.3',
      '',
    ]) {
      const seen = await visit(agent);
      assert.equal(seen.status, 200, agent);
      assert.equal(seen.setCookie, '', agent);
    }
    assert.equal(instance.store.visitors(), before);
    // A phone whose name ends in "bot" is still a person's browser.
    const phone = await visit(
      'Mozilla/5.0 (Linux; Android 12; CUBOT KINGKONG 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    );
    assert.equal(phone.body.visitors, before + 1);
  });
  test('other sites cannot add to the count, and one address only so fast', async () => {
    const before = instance.store.visitors();
    const foreign = await post('/api/visit', {}, '', {
      'User-Agent': CHROME,
      Origin: 'https://evil.example',
    });
    assert.equal(foreign.status, 403);
    assert.equal(instance.store.visitors(), before);
    // Earlier tests already counted a few from this address; 60 an hour is the most.
    let refused = null;
    for (let i = 0; i < 61 && !refused; i++) {
      const seen = await visit();
      if (!seen.setCookie) refused = seen;
    }
    assert.ok(refused, 'never limited');
    assert.equal(refused.status, 200);
    assert.equal(refused.body.visitors, instance.store.visitors());
    assert.ok(instance.store.visitors() - before < 60);
    // Someone already counted still sees the count.
    assert.equal((await visit(CHROME, 'solstice_visited=1')).body.visitors, refused.body.visitors);
  });
});

describe('email delivery', () => {
  test('speaks SMTP: AUTH, the envelope and a two-part message', async () => {
    const received: { lines: string[]; data: string } = { lines: [], data: '' };
    const server = createTcpServer((socket) => {
      let buffer = '';
      let inData = false;
      socket.write('220 test ESMTP\r\n');
      socket.on('data', (chunk) => {
        buffer += chunk.toString();
        let index: number;
        while ((index = buffer.indexOf('\r\n')) >= 0) {
          const line = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          if (inData) {
            if (line === '.') {
              inData = false;
              socket.write('250 queued\r\n');
            } else received.data += line + '\n';
            continue;
          }
          received.lines.push(line);
          if (line.startsWith('EHLO'))
            socket.write('250-test\r\n250-SIZE 1000000\r\n250 AUTH PLAIN LOGIN\r\n');
          else if (line.startsWith('AUTH PLAIN'))
            socket.write(
              Buffer.from(line.slice(11), 'base64').toString() === '\0bot@example.com\0app-pass'
                ? '235 ok\r\n'
                : '535 no\r\n',
            );
          else if (line === 'DATA') {
            inData = true;
            socket.write('354 go\r\n');
          } else if (line === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('250 ok\r\n');
        }
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const mailer = new SmtpMailer({
      host: '127.0.0.1',
      port: (server.address() as AddressInfo).port,
      secure: false,
      user: 'bot@example.com',
      pass: 'app-pass',
      from: 'SOLSTICE <bot@example.com>',
    });
    await mailer.send(
      codeEmail({
        to: 'kim@gmail.com',
        code: '482913',
        purpose: 'login',
        name: 'Kim',
        minutes: 10,
      }),
    );
    server.close();
    assert.ok(received.lines.includes('MAIL FROM:<bot@example.com>'));
    assert.ok(received.lines.includes('RCPT TO:<kim@gmail.com>'));
    assert.match(received.data, /^From: SOLSTICE <bot@example\.com>$/m);
    assert.match(received.data, /^Subject: 482913 is your SOLSTICE sign-in code$/m);
    assert.match(received.data, /multipart\/alternative/);
    const parts = [...received.data.matchAll(/base64\n\n([A-Za-z0-9+/=\n]+)/g)].map((m) =>
      Buffer.from(m[1].replace(/\n/g, ''), 'base64').toString(),
    );
    assert.equal(parts.length, 2);
    assert.match(parts[0], /482 913/);
    assert.match(parts[1], /<h1[^>]*>Your sign-in code<\/h1>/);
  });

  test('refuses to send a password in the clear to a remote server', async () => {
    const server = createTcpServer((socket) => {
      socket.write('220 test\r\n');
      socket.on('data', () => socket.write('250 test\r\n'));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    // Pretend the server is remote by name; it still answers on this machine.
    const mailer = new SmtpMailer({
      host: 'localhost.',
      port: (server.address() as AddressInfo).port,
      secure: false,
      user: 'bot@example.com',
      pass: 'secret',
      from: 'bot@example.com',
    });
    await assert.rejects(
      mailer.send({ to: 'a@gmail.com', subject: 's', text: 't', html: 'h' }),
      /STARTTLS/,
    );
    server.close();
  });
});

describe('shared world', () => {
  let maya: Client, leo: Client, nia: Client, mayaCookie: string;
  before(async () => {
    mayaCookie = await account('maya@example.com', 'Maya');
    const leoCookie = await account('leo@example.com', 'Leo');
    maya = await Client.open(mayaCookie);
    leo = await Client.open(leoCookie);
  });
  after(() => {
    maya.close();
    leo.close();
  });

  test('everyone starts on Ocean Drive and sees the other arrive', async () => {
    const world = instance.hub.worlds[0];
    assert.equal(world.players.size, 2);
    for (const player of world.players.values())
      assert.ok(Math.hypot(player.state.x - SPAWN.x, player.state.z - SPAWN.z) < 5, player.name);
    const [one, two] = [...world.players.values()].map((p) => p.state);
    assert.ok(Math.hypot(one!.x - two!.x, one!.z - two!.z) > 1.2, 'nobody stands in another');
    assert.deepEqual(leo.welcome.at, { x: two!.x, z: two!.z });
    await maya.next('join', (m) => m.player.name === 'Leo');
    // No house is anyone's until it is bought.
    assert.deepEqual(maya.welcome.homes, []);
  });

  test('chat reaches everyone; whispers only reach their target', async () => {
    maya.send({ type: 'chat', text: 'hello <script>bay</script>', channel: 'all' });
    const line = await leo.next('chat', (m) => m.line.from !== null);
    assert.equal(line.line.text, 'hello scriptbay/script');
    assert.equal(line.line.name, 'Maya');
  });

  test('progress saves from anywhere, and only what was earned and paid for', async () => {
    const world = instance.hub.worlds[0];
    const mayaPlayer = [...world.players.values()].find((p) => p.name === 'Maya')!;
    const progress = {
      cash: 900,
      xp: 40,
      missions: ['race'],
      bestTime: 120,
      distance: 5000,
      car: { kind: 'ferrari', color: 0xff0000 },
      stats: { coop: 0, races: 0, kills: 0 },
    };
    // Out in the street, nowhere near a bed: autosaves work wherever the player is.
    maya.move(900, 300);
    maya.send({ type: 'save', progress, outfit: 'tunic' });
    await maya.next('saved');
    const row = instance.store.profile(mayaPlayer.userId)!;
    assert.equal(row.progress.cash, 900);
    assert.equal(row.progress.car.kind, 'ferrari');
    // A tampered client cannot save millions it never earned.
    maya.send({ type: 'save', progress: { ...progress, cash: 50_000_000 }, outfit: 'tunic' });
    await maya.next('saved');
    assert.ok(instance.store.profile(mayaPlayer.userId)!.progress.cash < 10_000);
    // Weapons have to be paid for: a bazooka (6000) is more than one save can have earned.
    const armed = { ...progress, weapons: [1, 6], ammo: [0, 500, 0, 0, 0, 0, 9] };
    maya.send({ type: 'save', progress: armed, outfit: 'tunic' });
    await maya.next('saved');
    const saved = instance.store.profile(mayaPlayer.userId)!.progress;
    assert.deepEqual(saved.weapons, []);
    // A pistol is affordable; its rounds are capped at what can be carried.
    maya.send({ type: 'save', progress: { ...armed, weapons: [1] }, outfit: 'tunic' });
    await maya.next('saved');
    const pistol = instance.store.profile(mayaPlayer.userId)!.progress;
    assert.deepEqual(pistol.weapons, [1]);
    assert.equal(pistol.ammo[1], 132);
    // Outfits too: one not bought cannot be worn, and the dear ones need the money.
    maya.send({ type: 'save', progress: { ...armed, weapons: [1] }, outfit: 'warden' });
    await maya.next('saved');
    assert.equal(instance.store.profile(mayaPlayer.userId)!.appearance.outfit, 'tunic');
    maya.send({
      type: 'save',
      progress: { ...armed, weapons: [1], outfits: ['olive'] },
      outfit: 'olive',
    });
    await maya.next('saved');
    const dressed = instance.store.profile(mayaPlayer.userId)!;
    assert.deepEqual(dressed.progress.outfits, ['olive']);
    assert.equal(dressed.appearance.outfit, 'olive');
    // Leo sees her new clothes.
    await leo.next(
      'player',
      (m) => m.player.name === 'Maya' && m.player.appearance.outfit === 'olive',
    );
    maya.send({
      type: 'save',
      progress: { ...armed, weapons: [1], outfits: ['olive', 'nightstalker'] },
      outfit: 'nightstalker',
    });
    await maya.next('saved');
    const after = instance.store.profile(mayaPlayer.userId)!;
    assert.deepEqual(after.progress.outfits, ['olive']);
    assert.equal(after.appearance.outfit, 'tunic');
    // A save changes only the clothes: the rest of the look stays as it was first chosen.
    assert.equal(after.appearance.hair, appearance.hair);
    assert.equal(after.appearance.body, appearance.body);
    // The old shape of a save, with a whole appearance, is refused.
    maya.send({ type: 'save', progress, appearance: { ...appearance, hair: 'buzz' } });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(instance.store.profile(mayaPlayer.userId)!.appearance.hair, appearance.hair);
    maya.move(0, 0);
  });

  test('a house in Solstice Heights costs $50,000, one each, and everyone hears who bought it', async () => {
    const world = instance.hub.worlds[0];
    const find = (name: string) => [...world.players.values()].find((p) => p.name === name)!;
    const mayaPlayer = find('Maya'),
      leoPlayer = find('Leo');
    mayaPlayer.progress = { ...mayaPlayer.progress, cash: 1_000 };
    // Not enough money: nothing is bought.
    maya.send({ type: 'buy-home', lot: 'heights-3' });
    await maya.next('notice', (m) => m.text.includes('$50,000'));
    assert.deepEqual(instance.store.homes(), []);
    // With it (paid by the server since the last save), the house is hers, paid and saved.
    mayaPlayer.granted.cash += 60_000;
    maya.send({ type: 'buy-home', lot: 'heights-3' });
    const paid = await maya.next('reward', (m) => m.cash === -50_000);
    assert.match(paid.reason, /Solstice Heights/);
    const heard = await leo.next('homes');
    assert.deepEqual(heard.homes, [{ lot: 'heights-3', owner: 'Maya' }]);
    assert.equal(instance.store.profile(mayaPlayer.userId)!.progress.cash, 11_000);
    assert.equal(mayaPlayer.progress.cash + mayaPlayer.granted.cash - mayaPlayer.paid, 11_000);
    // One house each, and a sold house cannot be bought again.
    mayaPlayer.granted.cash += 100_000;
    maya.send({ type: 'buy-home', lot: 'heights-4' });
    await maya.next('notice', (m) => m.text.includes('sold'));
    leoPlayer.granted.cash += 100_000;
    leo.send({ type: 'buy-home', lot: 'heights-3' });
    await leo.next('notice', (m) => m.text.includes('sold'));
    // A lot that does not exist is ignored.
    leo.send({ type: 'buy-home', lot: 'heights-99' });
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(instance.store.homes(), [{ lot: 'heights-3', owner: 'Maya' }]);
    leoPlayer.granted.cash -= 100_000;
    mayaPlayer.granted.cash -= 100_000;
  });

  test('a photograph taken at the fair hangs there for everyone', async () => {
    const photo = {
      clock: 500,
      hour: 17.5,
      eye: [FAIR.x, FAIR.elevation + 1.6, FAIR.z],
      yaw: 1,
      pitch: 0.1,
      fov: 50,
      people: [],
    };
    // Not from across town.
    maya.send({ type: 'photo', photo });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(instance.store.photos().length, 0);
    maya.move(FAIR.x + 2, FAIR.z);
    leo.move(FAIR.x - 2, FAIR.z);
    await new Promise((r) => setTimeout(r, 60));
    maya.send({ type: 'photo', photo });
    const heard = await leo.next('photo');
    assert.equal(heard.photo.by, 'Maya');
    assert.deepEqual(heard.photo.eye, photo.eye);
    assert.equal((await maya.next('photo')).photo.id, heard.photo.id);
    // A rocket is seen by the others; the buyer has let theirs off already.
    maya.send({ type: 'rocket', x: FAIR.x, z: FAIR.z, seed: 41 });
    assert.equal((await leo.next('rocket')).seed, 41);
    // The wall holds eighteen: the oldest come down.
    const { userId } = [...instance.hub.worlds[0].players.values()].find((p) => p.name === 'Maya')!;
    for (let i = 0; i < 20; i++)
      instance.store.addPhoto(userId, { ...photo, clock: i, eye: [0, 0, 0] });
    const id = instance.store.addPhoto(userId, {
      ...photo,
      eye: [FAIR.x, FAIR.elevation + 2, FAIR.z],
    });
    const hung = instance.store.photos();
    assert.equal(hung.length, 1);
    assert.equal(hung[0]!.id, id);
  });

  test('a horse is bought once, carries only its owner, and comes to their whistle', async () => {
    const world = instance.hub.worlds[0];
    const find = (name: string) => [...world.players.values()].find((p) => p.name === name)!;
    const mayaPlayer = find('Maya'),
      leoPlayer = find('Leo');
    const [first, second] = HORSES;
    const pose = { x: first!.x, y: 0, z: first!.z, angle: 0 };
    maya.move(first!.x + 2, first!.z);
    leo.move(first!.x - 2, first!.z);
    const before = mayaPlayer.progress.cash + mayaPlayer.granted.cash - mayaPlayer.paid;
    mayaPlayer.granted.cash += HORSE_PRICE;
    maya.send({ type: 'buy-horse', horse: first!.id });
    await maya.next('reward', (m) => m.cash === -HORSE_PRICE);
    const heard = await leo.next('horses');
    assert.deepEqual(heard.horses, [{ horse: first!.id, owner: 'Maya' }]);
    assert.equal(mayaPlayer.progress.cash + mayaPlayer.granted.cash - mayaPlayer.paid, before);
    // One each, and not one that is somebody's.
    leoPlayer.granted.cash += HORSE_PRICE * 3;
    mayaPlayer.granted.cash += HORSE_PRICE;
    leo.send({ type: 'buy-horse', horse: first!.id });
    maya.send({ type: 'buy-horse', horse: second!.id });
    leo.send({ type: 'buy-horse', horse: 'horse-99' });
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(instance.store.horses(), [{ horse: first!.id, owner: 'Maya' }]);
    leoPlayer.granted.cash -= HORSE_PRICE * 3;
    mayaPlayer.granted.cash -= HORSE_PRICE;
    // Leo cannot take her horse, but can ride behind her.
    const car = { kind: 'horse', color: first!.coat, ...pose, source: HORSE_CARS_FROM };
    leo.send({ type: 'car-claim', car: { ...car, id: `${leoPlayer.id}.90` }, seat: 'driver' });
    await leo.next('car-gone', (m) => m.id === `${leoPlayer.id}.90`);
    const id = `${mayaPlayer.id}.90`;
    maya.send({ type: 'car-claim', car: { ...car, id }, seat: 'driver' });
    await leo.next('car', (m) => m.car.id === id && m.car.driver === mayaPlayer.id);
    leo.send({ type: 'car-enter', id, seat: 'passenger' });
    await maya.next('car', (m) => m.car.id === id && m.car.passengers.includes(leoPlayer.id));
    leo.send({ type: 'car-exit', id, pose });
    maya.send({ type: 'car-exit', id, pose });
    await leo.next('car', (m) => m.car.id === id && !m.car.driver && !m.car.passengers.length);
    // From across the map, it comes; Leo has none to whistle for.
    maya.move(first!.x + 900, first!.z);
    leo.move(first!.x + 900, first!.z);
    await new Promise((r) => setTimeout(r, 60));
    maya.messages.length = 0;
    const away = { ...pose, x: first!.x + 850 };
    leo.send({ type: 'call-horse', pose: away });
    maya.send({ type: 'call-horse', pose: away });
    const called = await maya.next('car', (m) => m.car.source === HORSE_CARS_FROM);
    assert.equal(called.car.x, away.x);
    assert.equal([...world.cars.values()].filter((c) => c.kind === 'horse').length, 1);
    maya.move(0, 0);
    leo.move(30, 0);
  });

  test('animals: a shot scares them, a lion mauls, and whoever fells one is paid', async () => {
    const world = instance.hub.worlds[0];
    const { beasts } = world.wildlife;
    const mayaPlayer = [...world.players.values()].find((p) => p.name === 'Maya')!;
    const deer = beasts.find((b) => b.kind === 'deer')!;
    maya.move(deer.x + 60, deer.z);
    const list = (await maya.next('npcs', (m) => m.wild.length > 0)).wild;
    assert.equal(list.length % WILD_FIELDS, 0);
    maya.send({ type: 'shot', from: [deer.x + 60, 1, deer.z], to: [deer.x, 1, deer.z] });
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(deer.fear > 0);
    const cash = mayaPlayer.granted.cash;
    maya.send({ type: 'wild-hit', i: deer.i, damage: 900 });
    const paid = await maya.next('reward', (m) => m.reason.includes('deer'));
    assert.equal(paid.cash, WILD.deer.cash);
    assert.equal(mayaPlayer.granted.cash, cash + WILD.deer.cash);
    assert.equal(deer.health, 0);
    // Nothing happens to a pet, or to what is too far off to have been hit.
    const dog = beasts.find((b) => b.kind === 'dog')!,
      elephant = beasts.find((b) => b.kind === 'elephant')!;
    maya.send({ type: 'wild-hit', i: elephant.i, damage: 900 });
    maya.move(dog.x + 1, dog.z);
    await new Promise((r) => setTimeout(r, 60));
    maya.send({ type: 'wild-hit', i: dog.i, damage: 900 });
    const lion = beasts.find((b) => b.kind === 'lion')!;
    maya.move(lion.x + 1.5, lion.z);
    const mauled = await maya.next('mauled');
    assert.equal(beasts[mauled.i]!.kind, 'lion');
    assert.equal(elephant.health, WILD.elephant.health);
    assert.equal(dog.health, WILD.dog.health);
    maya.move(0, 0);
  });

  test('voice connects nearby players and drops far ones', async () => {
    maya.send({ type: 'voice', enabled: true });
    leo.send({ type: 'voice', enabled: true });
    maya.move(100, 100);
    leo.move(110, 100);
    const near = await maya.next('voice-peers', (m) => m.peers.length === 1);
    assert.equal(near.peers.length, 1);
    leo.move(400, 100);
    await maya.next('voice-peers', (m) => m.peers.length === 0);
    // Signaling to a player who is not a voice neighbor is dropped.
    maya.send({ type: 'rtc', to: near.peers[0], data: { kind: 'offer', sdp: 'v=0' } });
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(!leo.messages.some((m) => m.type === 'rtc'));
  });

  test('a crew stays in voice across the whole map, until someone leaves it', async () => {
    const world = instance.hub.worlds[0];
    const idOf = (name: string) => [...world.players.values()].find((p) => p.name === name)!.id;
    for (const c of [maya, leo]) c.messages.length = 0;
    maya.move(-1900, -2800);
    leo.move(1900, 2800);
    maya.send({ type: 'invite', to: idOf('Leo') });
    leo.send({ type: 'crew-accept', from: (await leo.next('invite')).from });
    assert.deepEqual((await maya.next('voice-peers')).peers, [idOf('Leo')]);
    assert.deepEqual((await leo.next('voice-peers')).peers, [idOf('Maya')]);
    maya.send({ type: 'rtc', to: idOf('Leo'), data: { kind: 'offer', sdp: 'v=0' } });
    assert.equal((await leo.next('rtc')).from, idOf('Maya'));
    // Voice off is still off, crew or not.
    leo.send({ type: 'voice', enabled: false });
    assert.deepEqual((await maya.next('voice-peers')).peers, []);
    leo.send({ type: 'voice', enabled: true });
    assert.deepEqual((await maya.next('voice-peers')).peers, [idOf('Leo')]);
    leo.send({ type: 'crew-leave' });
    assert.deepEqual((await maya.next('voice-peers')).peers, []);
    assert.deepEqual((await leo.next('voice-peers', (m) => !m.peers.length)).peers, []);
    maya.move(100, 100);
    leo.move(400, 100);
    for (const c of [maya, leo]) c.messages.length = 0;
  });

  test('crews form by invitation and run a crew mission from its marker', async () => {
    const world = instance.hub.worlds[0];
    const leoId = [...world.players.values()].find((p) => p.name === 'Leo')!.id;
    maya.send({ type: 'invite', to: leoId });
    const invite = await leo.next('invite');
    leo.send({ type: 'crew-accept', from: invite.from });
    const crew = await maya.next('crew', (m) => (m.crew?.members.length ?? 0) === 2);
    assert.equal(crew.crew!.members.length, 2);
    assert.ok(maya.welcome.missions.some((m) => m.id === 'getaway'));
    // Missions start at their marker, not from across town.
    maya.move(500, 500);
    await new Promise((r) => setTimeout(r, 50));
    // No team, no missions.
    maya.send({ type: 'crew-start', mission: 'siege' });
    await maya.next('notice', (m) => /Register your team/.test(m.text));
    maya.send({ type: 'team-register', name: '  Night   Tide ' });
    const named = await leo.next('crew', (m) => !!m.crew?.team);
    assert.deepEqual(named.crew!.team, { name: 'Night Tide', done: 0, chain: 0 });
    maya.send({ type: 'crew-start', mission: 'siege' });
    await maya.next('notice', (m) => /marker/.test(m.text));
    // Two is not enough for a bank.
    maya.move(-210, -150);
    leo.move(-205, -150);
    await sleep(50);
    maya.send({ type: 'crew-start', mission: 'getaway' });
    await maya.next('notice', (m) => /crew of 3 or more/.test(m.text));
  });

  /** Everyone has heard enough of the briefing. */
  const skip = async (crew: Client[]) => {
    await crew[0].next('coop', (m) => !!m.mission?.brief);
    for (const c of crew) c.send({ type: 'brief-skip' });
    await crew[0].next('coop', (m) => !!m.mission && !m.mission.brief);
  };

  test('a mission starts with the whole crew in its circle, and is given out first', async () => {
    const start = { x: 1050, z: -880 };
    const begin = () => maya.send({ type: 'crew-start', mission: 'siege' });
    maya.move(start.x, start.z);
    leo.move(start.x + 11, start.z);
    await sleep(50);
    begin();
    await maya.next('notice', (m) => /has to be in the circle.*missing: Leo/.test(m.text));
    await leo.next('notice', (m) => /Maya is ready to start/.test(m.text));
    leo.move(start.x + 3, start.z, { dead: true });
    await sleep(50);
    begin();
    await maya.next('notice', (m) => /missing: Leo/.test(m.text));
    leo.move(start.x + 3, start.z);
    await sleep(50);
    for (const c of [maya, leo]) c.messages.length = 0;
    begin();
    const told = await leo.next('coop', (m) => !!m.mission?.brief);
    assert.equal(told.mission!.phase, 0);
    assert.ok(told.mission!.brief!.seconds > 10);
    // One of them skipping it is not enough.
    maya.send({ type: 'brief-skip' });
    const waiting = await leo.next('coop', (m) => m.mission?.brief?.skipped.length === 1);
    assert.equal(waiting.mission!.phase, 0);
    await sleep(700);
    assert.ok(!leo.messages.some((m) => m.type === 'coop' && m.mission && !m.mission.brief));
    leo.send({ type: 'brief-skip' });
    await leo.next('coop', (m) => m.mission?.phase === 1 && !m.mission.brief);
    maya.send({ type: 'coop-quit' });
    await maya.next('coop-result');
    await leo.next('coop-result');
  });

  test('three rob the bank: one vault, one drill and the same guards for everybody', async () => {
    const world = instance.hub.worlds[0];
    const idOf = (name: string) => [...world.players.values()].find((p) => p.name === name)!.id;
    nia = await Client.open(await account('nia@example.com', 'Nia'));
    const crew = [maya, leo, nia];
    const mayaId = idOf('Maya');
    assert.equal(nia.welcome.bank.open, false);
    maya.send({ type: 'invite', to: idOf('Nia') });
    nia.send({ type: 'crew-accept', from: (await nia.next('invite')).from });
    await maya.next('crew', (m) => m.crew?.members.length === 3);
    crew.forEach((c, i) => c.move(-210 + i * 3, -150));
    await sleep(50);
    maya.send({ type: 'crew-start', mission: 'getaway' });
    await skip(crew);
    const drill = await leo.next('coop', (m) => m.mission?.phase === 1);
    assert.equal(drill.mission!.alarm, 3);
    for (const c of crew) await c.next('bank', (m) => m.bank.heist && m.bank.alarm);
    // One guard more than there are robbers.
    assert.equal(world.gunmen.of('bank').length, 4);
    // Maya drills while the others cover her; everybody sees who holds the drill.
    maya.move(-207.4, -204.6, { drill: true });
    leo.move(-210, -192);
    nia.move(-204, -190);
    for (const c of crew)
      await c.next('bank', (m) => m.bank.driller === mayaId && m.bank.drill > 0);
    const men = (list: number[]) =>
      list.filter((_, k) => k % GUNMAN_FIELDS === 0).sort((a, b) => a - b);
    const seen = [];
    for (const c of crew) {
      c.messages.length = 0;
      seen.push(men((await c.next('npcs', (m) => m.gunmen.length > 0)).gunmen));
    }
    assert.equal(seen[0].length, 4);
    assert.deepEqual(seen[1], seen[0]);
    assert.deepEqual(seen[2], seen[0]);
    // They shoot at the robbers, and everyone there hears it.
    const shot = await nia.next('gunfire');
    assert.ok(crew.some((_, i) => shot.target === idOf(['Maya', 'Leo', 'Nia'][i])));
    // One of them goes down for Leo: down for all three.
    const guard = world.gunmen.of('bank')[0].i;
    leo.send({ type: 'gunman-hit', i: guard, damage: 250 });
    for (const c of crew)
      assert.equal((await c.next('gunman-down', (m) => m.i === guard)).by, idOf('Leo'));
    // A third of the way in, more come running: one fewer than there are robbers.
    const before = world.gunmen.of('bank').length;
    world.bank.drill = 0.34;
    await until(() => world.gunmen.of('bank').length === before + 2);
    world.bank.drill = 0.99;
    for (const c of crew) await c.next('bank', (m) => m.bank.open);
    // The cash is gone for everyone once one of them has it.
    for (const [k, stack] of PLACES.stacks.entries()) {
      crew[k % 3].move(stack.x, stack.z);
      await nia.next('bank', (m) => !!(m.bank.taken & (1 << k)));
    }
    const board = await maya.next('coop', (m) => m.mission?.phase === 3 && !!m.mission.car);
    const carId = board.mission!.car!;
    const { car } = await leo.next('car', (m) => m.car.id === carId);
    assert.equal(car.mission, true);
    for (const c of crew) c.move(car.x, car.z + 2);
    await sleep(50);
    maya.send({ type: 'car-enter', id: carId, seat: 'driver' });
    leo.send({ type: 'car-enter', id: carId, seat: 'passenger' });
    nia.send({ type: 'car-enter', id: carId, seat: 'passenger' });
    await maya.next('car', (m) => m.car.id === carId && m.car.passengers.length === 2);
    const ride = { vehicle: { id: carId, kind: 'suv', color: 0x1d252c } };
    maya.move(car.x, car.z, ride);
    leo.move(car.x, car.z, { ride: carId });
    nia.move(car.x, car.z, { ride: carId });
    await maya.next('coop', (m) => m.mission?.phase === 4);
    // At the pier, with the police still after Leo: nobody is paid yet.
    for (const c of crew) c.messages.length = 0;
    maya.move(-575, -545, ride);
    leo.move(-575, -545, { ride: carId, wanted: 3 });
    nia.move(-575, -545, { ride: carId });
    const result = await leo.next('coop-result');
    assert.ok(result.passed, result.detail);
    for (const c of crew) await c.next('held', (m) => m.cash === 1000);
    await sleep(700);
    assert.ok(!crew.some((c) => c.messages.some((m) => m.type === 'reward')));
    leo.move(-575, -545, { ride: carId });
    for (const c of crew) assert.equal((await c.next('reward')).cash, 1000);
    // The getaway car stays: someone is still in it.
    assert.ok(world.cars.has(carId));
    maya.send({ type: 'car-exit', id: carId, pose: { x: -575, y: 1, z: -545, angle: 0 } });
    leo.move(-575, -540);
    nia.move(-570, -540);
    maya.move(-572, -545);
  });

  test('bank money is one pot: if anyone goes down before the police are lost, nobody is paid', async () => {
    const world = instance.hub.worlds[0];
    const crew = [maya, leo, nia];
    const members = [...world.players.values()].filter((p) =>
      ['Maya', 'Leo', 'Nia'].includes(p.name),
    );
    assert.equal(members.length, 3);
    for (const c of crew) c.messages.length = 0;
    maya.move(-572, -545, { wanted: 2 });
    await sleep(50);
    (world as unknown as { pots: unknown[] }).pots.push({
      due: new Map(members.map((m) => [m, [1000, 400]])),
      reason: 'The Getaway',
      told: false,
    });
    for (const c of crew) await c.next('held', (m) => m.cash === 1000);
    // Leo is shot; Maya loses the police. It does not save the money.
    leo.move(-575, -540, { dead: true });
    for (const c of crew) await c.next('notice', (m) => /Nobody gets paid/.test(m.text));
    maya.move(-572, -545);
    leo.move(-575, -540);
    await sleep(700);
    assert.ok(!crew.some((c) => c.messages.some((m) => m.type === 'reward')));
    nia.send({ type: 'crew-leave' });
    await maya.next('crew', (m) => m.crew?.members.length === 2);
  });

  test("Kings' Ransom: the same armed Kings for everyone, and they shoot back", async () => {
    const crew = [maya, leo];
    for (const c of crew) c.messages.length = 0;
    maya.move(300, 300);
    leo.move(303, 300);
    await sleep(50);
    maya.send({ type: 'crew-start', mission: 'turf' });
    await skip(crew);
    await leo.next('coop', (m) => m.mission?.phase === 1);
    const rows: number[][] = [];
    for (const c of crew) rows.push((await c.next('npcs', (m) => m.gunmen.length > 0)).gunmen);
    const kings = (list: number[]) => {
      const out = new Map<number, number>();
      for (let k = 0; k < list.length; k += GUNMAN_FIELDS)
        if (list[k + 1] === GUNMAN_KING) out.set(list[k], list[k + 7]);
      return out;
    };
    // Six and two more for each of the crew, every one of them with a gun.
    assert.equal(kings(rows[0]).size, 10);
    assert.deepEqual([...kings(rows[1]).keys()], [...kings(rows[0]).keys()]);
    assert.ok([...kings(rows[0]).values()].every((gun) => gun > 0));
    maya.move(345, 340);
    leo.move(355, 340);
    const targets = new Set<string>();
    await until(() => {
      for (const m of maya.messages) if (m.type === 'gunfire') targets.add(m.target);
      return targets.size === 2;
    }, 8000);
    // Down for one is down for both, and the last one opens the way to the stash.
    for (const id of kings(rows[0]).keys()) {
      leo.send({ type: 'gunman-hit', i: id, damage: 250 });
      await maya.next('gunman-down', (m) => m.i === id);
    }
    // By then the rest have come running, two and one for each of the crew.
    const late = await maya.next('npcs', (m) =>
      [...kings(m.gunmen).keys()].some((id) => !kings(rows[0]).has(id)),
    );
    const more = [...kings(late.gunmen).keys()].filter((id) => !kings(rows[0]).has(id));
    assert.equal(more.length, 4);
    for (const id of more) leo.send({ type: 'gunman-hit', i: id, damage: 250 });
    await maya.next('coop', (m) => m.mission?.phase === 2);
    maya.send({ type: 'coop-quit' });
    await maya.next('coop-result');
    maya.move(0, 0);
    leo.move(3, 0);
  });

  test('what the dead drop is there for everybody, and goes to whoever gets to it first', async () => {
    const world = instance.hub.worlds[0];
    const crew = [maya, leo, nia];
    // What the guards and the Kings left behind is not part of this.
    world.drops.clear();
    maya.move(0, 0);
    leo.move(3, 0);
    nia.move(8, 0);
    await sleep(50);
    for (const c of crew) c.messages.length = 0;
    const armed = Array.from({ length: STREET_PEOPLE }, (_, i) => i).filter(
      (i) => pocketsOf(i, false).gun,
    );
    const share = armed.length / STREET_PEOPLE;
    assert.ok(share > 0.33 && share < 0.47, `${share} of people carry a pistol`);
    const ped = armed[0];
    const at = { x: 1, y: 0, z: 1 };
    // Nobody can search someone who is still on their feet.
    maya.send({ type: 'loot', ped, ...at });
    await sleep(100);
    assert.equal(world.drops.size, 0);
    maya.send({ type: 'ped', event: { kind: 'hit', i: ped, damage: 200, dx: 0, dz: 1 } });
    maya.send({ type: 'loot', ped, ...at });
    maya.send({ type: 'loot', ped, ...at });
    const { drop: cash } = await nia.next('drop', (m) => m.drop.kind === 'cash');
    const { drop: gun } = await nia.next('drop', (m) => m.drop.kind === 'gun');
    assert.ok(cash.amount >= 10 && cash.amount <= 12);
    assert.equal(world.drops.size, 2, 'one person, one pocketful');
    leo.send({ type: 'pickup', id: cash.id });
    nia.send({ type: 'pickup', id: cash.id });
    const gone = await maya.next('drop-gone', (m) => m.id === cash.id);
    assert.equal(world.players.get(gone.by!)!.name, 'Leo');
    assert.equal((await leo.next('reward')).cash, cash.amount);
    // Out of reach, it stays where it is.
    nia.send({ type: 'pickup', id: gun.id });
    await sleep(100);
    assert.ok(world.drops.has(gun.id));
    nia.move(3, 2);
    nia.send({ type: 'pickup', id: gun.id });
    await maya.next('drop-gone', (m) => m.id === gun.id);
    assert.ok(!nia.messages.some((m) => m.type === 'reward'));
    // An officer's pistol, for someone the police are really after.
    leo.send({ type: 'loot', ped: null, ...at });
    maya.move(0, 0, { wanted: 2 });
    maya.send({ type: 'loot', ped: null, ...at });
    await nia.next('drop', (m) => m.drop.kind === 'gun');
    await sleep(100);
    assert.equal(world.drops.size, 1);
    maya.move(0, 0);
  });

  test('shopkeepers, brawls, jumps from cars and shot officers are the same for everyone', async () => {
    const world = instance.hub.worlds[0];
    const idOf = (name: string) => [...world.players.values()].find((p) => p.name === name)!.id;
    for (const c of [maya, leo, nia]) c.messages.length = 0;
    // A gunsmith dies: the counter is empty in every game until someone takes over.
    maya.send({ type: 'staff-down', id: 'gunshop:0' });
    await leo.next('staff', (m) => m.down.includes('gunshop:0'));
    const staff = (world as unknown as { staff: Map<string, number> }).staff;
    staff.set('gunshop:0', Date.now() - 600_000);
    await leo.next('staff', (m) => !m.down.includes('gunshop:0'));
    // Who Maya is fighting, and what they are doing.
    const list = [4, 2, 3, 0, 1, 0];
    assert.equal(list.length, BRAWL_FIELDS);
    maya.send({ type: 'brawl', list });
    assert.deepEqual(await leo.next('brawl'), { type: 'brawl', id: idOf('Maya'), list });
    // Nobody at the wheel: the car rolls on in front of everybody and stops in one place.
    const id = `${idOf('Maya')}.40`;
    const pose = { x: 2, y: 0, z: 0, angle: 0 };
    maya.send({
      type: 'car-claim',
      car: { id, kind: 'sedan', color: 1, ...pose },
      seat: 'driver',
    });
    await leo.next('car', (m) => m.car.id === id && !!m.car.driver);
    maya.send({ type: 'car-exit', id, pose });
    await leo.next('car', (m) => m.car.id === id && !m.car.driver);
    maya.send({ type: 'car-roll', id, pose: { ...pose, z: -6 }, speed: 12 });
    const roll = await leo.next('car-roll', (m) => m.id === id);
    assert.deepEqual([roll.z, roll.speed], [-6, 12]);
    maya.send({ type: 'car-roll', id, pose: { ...pose, z: -30 }, speed: 0 });
    await until(() => world.cars.get(id)?.z === -30);
    // Shooting an officer who is after Leo reaches Leo's game, which runs that chase.
    maya.send({ type: 'cop-hit', owner: idOf('Leo'), x: 5, z: 5, damage: 40 });
    assert.deepEqual(await leo.next('cop-hit'), { type: 'cop-hit', x: 5, z: 5, damage: 40 });
    nia.close();
    await maya.next('leave');
  });

  test('a crew mission fails the moment anyone in the crew goes down', async () => {
    const world = instance.hub.worlds[0];
    const mayaId = [...world.players.values()].find((p) => p.name === 'Maya')!.id;
    maya.move(1050, -880);
    leo.move(1052, -880);
    await new Promise((r) => setTimeout(r, 50));
    maya.send({ type: 'crew-start', mission: 'siege' });
    await skip([maya, leo]);
    await leo.next('coop', (m) => m.mission?.id === 'siege' && m.mission.phase === 1);
    assert.ok(world.players.get(mayaId)!.crew!.mission);
    leo.move(1052, -880, { dead: true });
    const result = await maya.next('coop-result', (m) => !m.passed);
    assert.match(result.detail, /Leo went down\. Mission failed\./);
    leo.move(1052, -880);
  });

  test('a sword fight: only the fighters can hurt each other, passive or not', async () => {
    const world = instance.hub.worlds[0];
    const idOf = (name: string) => [...world.players.values()].find((p) => p.name === name)!.id;
    for (const c of [maya, leo]) c.messages.length = 0;
    leo.send({ type: 'passive', on: true });
    maya.move(RING.x + 15, RING.z);
    leo.move(RING.x + 12, RING.z);
    await sleep(50);
    maya.send({ type: 'crew-start', mission: 'duel' });
    await skip([maya, leo]);
    const fight = await leo.next('coop', (m) => !!m.mission?.duel);
    assert.equal(fight.mission!.duel!.fighters.length, 2);
    // Before the start a blow does nothing.
    maya.send({ type: 'hit', target: idOf('Leo'), damage: 20 });
    await sleep(120);
    assert.ok(!leo.messages.some((m) => m.type === 'hit'));
    const duel = world.players.get(idOf('Maya'))!.crew!.mission!.duel!;
    Object.assign(duel, { go: -1 });
    maya.send({ type: 'hit', target: idOf('Leo'), damage: 20 });
    assert.equal((await leo.next('hit')).damage, 11);
    leo.move(RING.x, RING.z, { health: 0 });
    const over = await maya.next('coop', (m) => !!m.mission?.duel?.over);
    assert.equal(over.mission!.duel!.over!.winner, idOf('Maya'));
    leo.move(RING.x, RING.z);
    leo.send({ type: 'passive', on: false });
    maya.send({ type: 'coop-quit' });
    await maya.next('coop-result');
  });

  test('crew rewards wait until the police are lost, and are lost going down', async () => {
    const world = instance.hub.worlds[0];
    const leoPlayer = [...world.players.values()].find((p) => p.name === 'Leo')!;
    const pay = (
      world as unknown as {
        reward(player: unknown, cash: number, xp: number, reason: string): void;
      }
    ).reward.bind(world);
    leo.move(300, 300, { wanted: 2 });
    await new Promise((r) => setTimeout(r, 50));
    pay(leoPlayer, 800, 20, 'Test job');
    const held = await leo.next('held', (m) => m.cash === 800);
    assert.equal(held.reason, 'Test job');
    leo.move(300, 300, { wanted: 0 });
    const reward = await leo.next('reward', (m) => m.reason === 'Test job');
    assert.equal(reward.cash, 800);
    leo.move(300, 300, { wanted: 3 });
    await new Promise((r) => setTimeout(r, 50));
    pay(leoPlayer, 500, 0, 'Second job');
    await leo.next('held', (m) => m.cash === 500);
    leo.move(300, 300, { wanted: 3, dead: true });
    await leo.next('notice', (m) => /is gone/.test(m.text));
    assert.equal(leoPlayer.held, null);
    leo.move(300, 300);
  });

  test('shared cars: claimed, parked where left, with seats for passengers', async () => {
    const world = instance.hub.worlds[0];
    const mayaId = [...world.players.values()].find((p) => p.name === 'Maya')!.id;
    maya.move(200, 200);
    leo.move(204, 200);
    await new Promise((r) => setTimeout(r, 50));
    const id = `${mayaId}.7`;
    const info = { id, kind: 'gtr', color: 0xff0000, x: 201, y: 0, z: 200, angle: 0.5 };
    // Only ids under your own player id can be claimed.
    leo.send({ type: 'car-claim', car: { ...info, id: `${mayaId}.8` }, seat: 'driver' });
    maya.send({
      type: 'car-claim',
      car: { ...info, driver: null, passengers: [] },
      seat: 'driver',
    });
    const claimed = await leo.next('car', (m) => m.car.id === id);
    assert.equal(claimed.car.driver, mayaId);
    assert.ok(!world.cars.has(`${mayaId}.8`));
    // The driver's position moves the car; someone else cannot take the wheel.
    maya.move(300, 210, { vehicle: { id, kind: 'gtr', color: 0xff0000 } });
    leo.move(302, 210);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(world.cars.get(id)!.x, 300);
    leo.send({ type: 'car-enter', id, seat: 'driver' });
    await leo.next('notice', (m) => /already driving/.test(m.text));
    leo.send({ type: 'car-enter', id, seat: 'passenger' });
    await maya.next('car', (m) => m.car.id === id && m.car.passengers.length === 1);
    // The driver gets out: it stays parked there for everyone, and the passenger can drive.
    maya.send({ type: 'car-exit', id, pose: { x: 301, y: 0, z: 211, angle: 1 } });
    const parked = await leo.next('car', (m) => m.car.id === id && m.car.driver === null);
    assert.equal(parked.car.x, 301);
    leo.send({ type: 'car-enter', id, seat: 'driver' });
    const swapped = await maya.next('car', (m) => m.car.id === id && m.car.driver !== null);
    assert.equal(swapped.car.passengers.length, 0);
    // Stopping to report the seat leaves it.
    leo.move(302, 212);
    await maya.next('car', (m) => m.car.id === id && m.car.driver === null);
    // A seat in a car the server does not know is never passed on (no ghost cars).
    const ghost = { id: `${mayaId}.99`, kind: 'gtr', color: 1 };
    maya.move(310, 212, { vehicle: ghost });
    const relayed = await leo.next('state', (m) => m.x === 310);
    assert.equal(relayed.vehicle, undefined);
    leo.send({ type: 'car-enter', id: ghost.id, seat: 'driver' });
    await leo.next('car-gone', (m) => m.id === ghost.id);
    maya.move(310, 212);
  });

  test('a helicopter: flown with its tilt, ridden by three, and gone for everyone when wrecked', async () => {
    const world = instance.hub.worlds[0];
    const idOf = (name: string) => [...world.players.values()].find((p) => p.name === name)!.id;
    const mayaId = idOf('Maya'),
      leoId = idOf('Leo');
    const id = `${mayaId}.90`;
    const at = { x: -1150, y: 1.6, z: -350, angle: 1 };
    const air = { pitch: -0.3, roll: 0.1, power: 1 };
    const vehicle = { id, kind: 'helicopter', color: 0xb3271e };
    maya.move(at.x, at.z);
    leo.move(at.x + 2, at.z);
    await leo.next('state', (m) => m.id === mayaId && m.x === at.x);
    maya.send({
      type: 'car-claim',
      car: { ...vehicle, ...at, driver: mayaId, passengers: [] },
      seat: 'driver',
    });
    await leo.next('car', (m) => m.car.id === id && m.car.driver === mayaId);
    leo.send({ type: 'car-enter', id, seat: 'passenger' });
    await maya.next('car', (m) => m.car.id === id && m.car.passengers.includes(leoId));
    // Its tilt and its height travel with it; nonsense is kept in bounds or left out.
    maya.move(at.x + 5, at.z, { y: 480, vehicle, air });
    const flying = await leo.next('state', (m) => m.id === mayaId && !!m.vehicle && m.y === 480);
    assert.deepEqual(flying.air, air);
    maya.move(at.x + 6, at.z, { vehicle, air: { ...air, power: 9 } });
    const bound = await leo.next('state', (m) => m.id === mayaId && m.x === at.x + 6);
    assert.equal(bound.air?.power, 1);
    maya.move(at.x + 7, at.z, { vehicle, air: { pitch: 'up' } });
    const plain = await leo.next('state', (m) => m.id === mayaId && m.x === at.x + 7);
    assert.equal(plain.air, undefined);
    // Only its pilot can say it is wrecked.
    leo.send({ type: 'car-wreck', id, pose: at });
    maya.send({ type: 'car-exit', id, pose: { ...at, y: 60, air } });
    const left = await leo.next('car', (m) => m.car.id === id && m.car.driver === null);
    assert.deepEqual(left.car.air, air);
    maya.send({ type: 'car-wreck', id, pose: at });
    const wreck = await leo.next('car-wrecked', (m) => m.id === id);
    assert.equal(wreck.x, at.x);
    await leo.next('car-gone', (m) => m.id === id);
  });

  test('someone falling, or under a parachute, is seen that way', async () => {
    const id = [...instance.hub.worlds[0].players.values()].find((p) => p.name === 'Maya')!.id;
    const dive = { open: 0.5, pitch: 0.2, roll: -0.1 };
    maya.move(20, 0, { y: 300, dive });
    leo.move(30, 0);
    const seen = await leo.next('state', (m) => m.id === id && m.x === 20);
    assert.equal(seen.y, 300);
    assert.deepEqual(seen.dive, dive);
    maya.move(21, 0, { dive: { open: 40, pitch: 90, roll: 0 } });
    const bound = await leo.next('state', (m) => m.id === id && m.x === 21);
    assert.deepEqual(bound.dive, { open: 1, pitch: 1.6, roll: 0 });
    maya.move(22, 0, { dive: { open: 'yes' } });
    const plain = await leo.next('state', (m) => m.id === id && m.x === 22);
    assert.equal(plain.dive, undefined);
  });

  test('police and pedestrians are shared with players nearby', async () => {
    maya.move(0, 0);
    leo.move(30, 0);
    await new Promise((r) => setTimeout(r, 50));
    const cops = { cars: [10, 0, 5, 1, 12, 1], officers: [12, 0, 6, 0.5, 3, 1, 3] };
    maya.move(0, 0, { wanted: 2, cops });
    const seen = await leo.next('state', (m) => !!m.cops);
    assert.deepEqual(seen.cops, cops);
    // An older game's shape, or a kind that is not there, is left out; the rest arrives.
    for (const [x, wrong] of [
      [1, { cars: [10, 0, 5, 1, 12], officers: [12, 0, 6, 0.5, 3, 1] }],
      [2, { cars: [10, 0, 5, 1, 12, 99], officers: [] }],
      [3, { cars: [], officers: [12, 0, 6, 0.5, 3, 1, 2.5] }],
    ] as const) {
      maya.move(x, 0, { wanted: 2, cops: wrong });
      const state = await leo.next('state', (m) => m.x === x);
      assert.equal(state.cops, undefined);
    }
    maya.send({ type: 'ped', event: { kind: 'hit', i: 5, damage: 150, dx: 1, dz: 0 } });
    const ped = await leo.next('ped');
    assert.deepEqual(ped.event, { kind: 'hit', i: 5, damage: 150, dx: 1, dz: 0 });
    assert.equal(instance.hub.worlds[0].peds.get(5)!.health, 0);
    // Far away, only the position arrives.
    leo.move(2000, 0);
    await new Promise((r) => setTimeout(r, 50));
    maya.move(0, 0, { wanted: 2, cops });
    const far = await leo.next('state', (m) => m.x === 0 && m.wanted === 2);
    assert.equal(far.cops, undefined);
    maya.move(0, 0);
  });

  test('a tank’s shells reach those nearby, and only a tank fires them', async () => {
    const from = [5, 2, 5],
      way = [0, 0, -1];
    maya.move(0, 0);
    leo.move(30, 0);
    await sleep(50);
    leo.messages.length = 0;
    maya.send({ type: 'shell', from, way, police: false });
    maya.send({ type: 'shell', from, way, police: true });
    await sleep(100);
    assert.ok(!leo.messages.some((m) => m.type === 'shell'), 'nobody on foot fires a tank');
    maya.move(0, 0, {
      wanted: 5,
      cops: { cars: [10, 0, 5, 1, 0, 4], officers: [], guns: [1, 0.1] },
    });
    maya.send({ type: 'shell', from, way, police: true });
    assert.deepEqual((await leo.next('state', (m) => !!m.cops)).cops?.guns, [1, 0.1]);
    assert.deepEqual(await leo.next('shell'), { type: 'shell', from, way, live: true });
    maya.move(0, 0, {
      vehicle: { id: 'maya.77', kind: 'panzer', color: 1 },
      aim: { yaw: 0.5, pitch: 0.1 },
    });
    maya.send({ type: 'shell', from, way, police: false });
    assert.deepEqual((await leo.next('state', (m) => !!m.aim)).aim, { yaw: 0.5, pitch: 0.1 });
    assert.equal((await leo.next('shell')).way[2], -1);
    maya.move(0, 0);
  });

  test('traffic and creatures are the server’s: everyone nearby sees the same ones', async () => {
    const world = instance.hub.worlds[0];
    const mayaId = [...world.players.values()].find((p) => p.name === 'Maya')!.id;
    maya.move(0, 0);
    leo.move(20, 0);
    await sleep(300);
    // What was sent where she stood before does not count.
    maya.messages.length = 0;
    const cars = (list: number[]) => {
      const out = new Map<number, number[]>();
      for (let i = 0; i < list.length; i += TRAFFIC_FIELDS)
        out.set(list[i], list.slice(i + 1, i + TRAFFIC_FIELDS));
      return out;
    };
    // How many are close by varies from second to second.
    const some = (m: { traffic: number[] }) => m.traffic.length >= 5 * TRAFFIC_FIELDS;
    const first = cars((await maya.next('npcs', some)).traffic);
    assert.ok(first.size >= 5, `${first.size} cars nearby`);
    await sleep(1500);
    maya.messages.length = 0;
    const later = cars((await maya.next('npcs')).traffic);
    const moved = [...first].filter(([id, [x, z]]) => {
      const now = later.get(id);
      return now && Math.hypot(now[0] - x, now[1] - z) > 2;
    });
    assert.ok(moved.length > 0, 'traffic drives on');
    // Far from downtown, the city's traffic is not sent at all.
    leo.move(2400, 2400);
    await sleep(300);
    leo.messages.length = 0;
    assert.equal((await leo.next('npcs')).traffic.length, 0);
    // Taking a traffic car takes it out of the traffic; it rejoins when that car goes.
    const street = world.traffic.cars[0];
    maya.move(street.x + 2, street.z);
    await sleep(50);
    const taken = `${mayaId}.30`;
    maya.send({
      type: 'car-claim',
      car: {
        id: taken,
        kind: 'sedan',
        color: 1,
        x: street.x,
        y: 0,
        z: street.z,
        angle: 0,
        source: 1,
      },
      seat: 'driver',
    });
    await maya.next('car', (m) => m.car.id === taken && m.car.source === 1);
    assert.equal(world.traffic.get(1)!.taken, true);
    maya.messages.length = 0;
    assert.ok(!cars((await maya.next('npcs')).traffic).has(1));
    // Her fourth car pushes the oldest empty one out, and with it the traffic car.
    for (let n = 31; n <= 33; n++) {
      maya.send({
        type: 'car-claim',
        car: {
          id: `${mayaId}.${n}`,
          kind: 'sedan',
          color: 1,
          x: street.x,
          y: 0,
          z: street.z,
          angle: 0,
        },
        seat: null,
      });
      await maya.next('car', (m) => m.car.id === `${mayaId}.${n}`);
    }
    await maya.next('car-gone', (m) => m.id === taken);
    assert.equal(world.traffic.get(1)!.taken, false);
    // A creature goes for whoever walks into its den, and a blow from anyone nearby counts.
    const den = CREATURE_DENS[0];
    // Up a tree in its den, out of reach: it comes and waits below, but cannot bite.
    const up = { perch: true, pitch: 0, roll: 0, height: 3.5, rate: 0 };
    leo.move(den.x, den.z, { climb: up });
    await sleep(2500);
    const leoState = [...world.players.values()].find((p) => p.name === 'Leo')!.state;
    assert.deepEqual(leoState.climb, up);
    const waiting = world.creatures.creatures[0];
    assert.ok(Math.hypot(waiting.x - den.x, waiting.z - den.z) < 3, 'it waits under the tree');
    assert.ok(!leo.messages.some((m) => m.type === 'bitten'), 'no bites up a tree');
    leo.move(den.x, den.z);
    const bite = await leo.next('bitten');
    assert.equal(bite.i, 0);
    assert.ok(bite.damage > 0);
    const seen = (await leo.next('npcs', (m) => m.creatures.length > 0)).creatures;
    assert.equal(seen.length % CREATURE_FIELDS, 0);
    maya.move(den.x + 200, den.z);
    await sleep(50);
    maya.send({ type: 'creature-hit', i: 0, damage: 500 });
    const down = await leo.next('creature-down');
    assert.deepEqual(down, { type: 'creature-down', i: 0, by: mayaId });
    assert.equal(world.creatures.creatures[0].health, 0);
    // Too far away to have landed it: ignored.
    maya.move(0, 0);
    await sleep(50);
    maya.send({ type: 'creature-hit', i: 1, damage: 500 });
    await sleep(100);
    assert.ok(world.creatures.creatures[1].health > 0);
    leo.move(30, 0);
  });

  test('one clock for every world: a 48-minute day that carries on across restarts', async () => {
    // The hour is counted from a fixed moment, not from when the server started: a
    // newcomer's world time matches the wall clock (one real second is 30 game seconds).
    const sam = await Client.open(await account('sam@example.com', 'Sam'));
    const now = hourAt(sam.welcome.day, sam.welcome.clock);
    const expected = hourAt(0, Date.now() / 1000);
    const gap = Math.abs(now - expected);
    assert.ok(Math.min(gap, 24 - gap) < 0.05, `${now} vs ${expected}`);
    // Everyone in the world shares it.
    assert.equal(sam.welcome.day, maya.welcome.day);
    assert.equal(DAY.seconds, 48 * 60);
    sam.close();
  });

  test('a dropped connection comes back to the same crew, car and id; goodbye is goodbye', async () => {
    const back = await Client.open(await account('dropped@example.com', 'dropped_bay'));
    const { id } = back.welcome.you;
    back.move(-558, 210);
    const car = { id: `${id}.1`, kind: 'sedan', color: 1, x: -557, y: 0, z: 210, angle: 0 };
    back.send({ type: 'car-claim', car: { ...car, driver: null, passengers: [] }, seat: 'driver' });
    await maya.next('car', (m) => m.car.id === car.id);
    // The client gives a silent line up and opens another.
    back.socket.close(4010);
    await back.closed;
    const again = await Client.open((await signedIn('dropped@example.com')).cookie, id);
    assert.equal(again.welcome.you.id, id);
    assert.equal(again.welcome.cars.find((c) => c.id === car.id)?.driver, id);
    assert.ok(!maya.messages.some((m) => m.type === 'leave' && m.id === id));
    again.close();
    await maya.next('leave', (m) => m.id === id);
  });

  test('requests that are not addresses are refused, and the world goes on', async () => {
    const { port } = instance.server.address() as AddressInfo;
    const ask = (head: string) =>
      new Promise<string>((done) => {
        let text = '';
        const line = connect(port, '127.0.0.1', () => line.write(head));
        line.on('data', (chunk) => (text += String(chunk)));
        line.on('close', () => done(text));
        line.on('error', () => done(text));
      });
    const close = 'Host: x\r\nConnection: close\r\n\r\n';
    assert.match(await ask(`GET // HTTP/1.1\r\n${close}`), /^HTTP\/1.1 400/);
    const upgrade = 'Host: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n';
    assert.match(await ask(`GET // HTTP/1.1\r\n${upgrade}`), /^HTTP\/1.1 400/);
    const { worlds } = (await (await fetch(`${base}/api/worlds`)).json()) as {
      worlds: { name: string; players: number }[];
    };
    assert.equal(worlds[0]?.name, 'Bay City');
    assert.ok(worlds[0]!.players >= 1);
  });

  test('a second login replaces the first connection', async () => {
    const again = await Client.open(mayaCookie);
    // The old socket is told to close; give the closing handshake a moment to finish.
    for (let i = 0; i < 20 && maya.socket.readyState !== WebSocket.CLOSED; i++)
      await new Promise((r) => setTimeout(r, 50));
    assert.equal(maya.socket.readyState, WebSocket.CLOSED);
    again.close();
  });
});

describe('the admin side', () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  async function get(path: string, cookie = '') {
    const response = await fetch(base + path, { headers: { Cookie: cookie } });
    const text = await response.text();
    let body: Record<string, any> = {};
    try {
      body = JSON.parse(text) as Record<string, any>;
    } catch {
      /* A page, not JSON. */
    }
    return { status: response.status, headers: response.headers, text, body };
  }
  async function adminLogin(password = ADMIN_PASSWORD) {
    const signed = await post('/api/admin/login', { password });
    assert.equal(signed.status, 200, JSON.stringify(signed.body));
    return signed.cookie;
  }
  let admin = '';

  test('its own pages and sign-in, apart from the game and kept out of search', async () => {
    const login = await get('/admin/login');
    assert.equal(login.status, 200);
    assert.match(login.headers.get('content-type') ?? '', /text\/html/);
    assert.match(login.headers.get('x-robots-tag') ?? '', /noindex/);
    assert.equal(login.headers.get('cache-control'), 'no-store');
    assert.match(login.text, /Admin password/);
    assert.equal((await get('/admin')).status, 200);
    assert.match((await get('/admin/admin.css')).headers.get('content-type') ?? '', /text\/css/);
    assert.equal((await get('/admin/secrets')).status, 404);
    // Nothing without signing in; a player's session is not an admin's.
    assert.equal((await get('/api/admin/stats')).status, 401);
    const player = await account('admin.player@example.com', 'adm_player');
    assert.equal((await get('/api/admin/stats', player)).status, 401);
    assert.equal(
      (await post('/api/admin/players/block', { id: 1, blocked: true }, player)).status,
      401,
    );
    // Sign-in: the wrong password, another site, then the right one.
    assert.equal((await post('/api/admin/login', { password: 'nope' })).status, 401);
    const foreign = await post('/api/admin/login', { password: ADMIN_PASSWORD }, '', {
      Origin: 'https://evil.example',
    });
    assert.equal(foreign.status, 403);
    const signed = await post('/api/admin/login', { password: ADMIN_PASSWORD });
    assert.equal(signed.status, 200);
    assert.match(signed.setCookie, /^solstice_admin=/);
    assert.match(signed.setCookie, /HttpOnly/);
    assert.match(signed.setCookie, /SameSite=Strict/);
    assert.match(signed.setCookie, /Path=\/api\/admin/);
    admin = signed.cookie;
    const me = await get('/api/admin/me', admin);
    assert.equal(me.status, 200);
    assert.equal(me.body.seeded, true);
    // Without a proxy in front, a country header is the client's own invention: ignored.
    const started = await post(
      '/api/auth/login',
      { login: 'adm_player', password: 'bay-city-9' },
      '',
      { 'CloudFront-Viewer-Country': 'FR' },
    );
    await post(
      '/api/auth/verify',
      { ticket: started.body.ticket, code: mail.code('admin.player@example.com') },
      '',
      { 'CloudFront-Viewer-Country': 'FR' },
    );
    assert.equal(instance.store.userByUsername('adm_player')!.country, null);
  });

  test('who is online, for how long, and every account a page at a time', async () => {
    const ana = await Client.open(await account('adm.ana@example.com', 'adm_ana'));
    await account('adm.ben@example.com', 'adm_ben');
    await account('adm.cy@example.com', 'adm_cy');
    await sleep(1100);
    const stats = (await get('/api/admin/stats', admin)).body;
    assert.ok(stats.online >= 1);
    assert.ok(stats.accounts >= 4);
    assert.ok(stats.newDay >= 4);
    assert.ok(stats.signedIn >= 4);
    assert.ok(stats.playSeconds >= 1, `played ${stats.playSeconds}`);
    assert.equal(stats.signups.length, 14);
    assert.ok(stats.signups.at(-1).accounts >= 4);
    assert.ok(stats.worlds.some((w: { players: number }) => w.players >= 1));
    assert.ok(stats.peak.players >= 1);
    // Online, with its world and time so far.
    const online = (await get('/api/admin/players?filter=online&limit=100', admin)).body;
    const seen = online.players.find((p: { username: string }) => p.username === 'adm_ana');
    assert.ok(seen, 'adm_ana is online');
    assert.match(seen.online.world, /^Bay City/);
    assert.ok(seen.playSeconds >= 1);
    assert.equal(seen.visits, 1);
    const offline = (await get('/api/admin/players?filter=offline&limit=100', admin)).body;
    assert.ok(!offline.players.some((p: { username: string }) => p.username === 'adm_ana'));
    // Search.
    const found = (await get('/api/admin/players?q=adm_be', admin)).body;
    assert.deepEqual(
      found.players.map((p: { username: string }) => p.username),
      ['adm_ben'],
    );
    // Every order pages through every account once, by cursor.
    for (const sort of ['recent', 'playtime', 'newest', 'name']) {
      const ids: number[] = [];
      let cursor: string | null = null;
      let total = 0;
      do {
        const page: Record<string, any> = (
          await get(
            `/api/admin/players?sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
            admin,
          )
        ).body;
        assert.ok(page.players.length <= 2);
        ids.push(...page.players.map((p: { id: number }) => p.id));
        total = page.total;
        cursor = page.next;
      } while (cursor);
      assert.equal(ids.length, total, sort);
      assert.equal(new Set(ids).size, total, `${sort}: no account twice`);
    }
    const byName = (await get('/api/admin/players?sort=name&limit=100', admin)).body.players.map(
      (p: { username: string | null }) => (p.username ?? '').toLowerCase(),
    );
    assert.deepEqual(byName, [...byName].sort());
    assert.equal((await get('/api/admin/players?cursor=bad!', admin)).status, 400);
    assert.equal((await get('/api/admin/players?sort=wealth', admin)).status, 400);
    // Leaving keeps the time played.
    ana.close();
    await ana.closed;
    await sleep(50);
    const row = instance.store.userByUsername('adm_ana')!;
    assert.ok(row.play_seconds >= 1, `kept ${row.play_seconds}`);
    assert.equal(row.plays, 1);
    assert.ok(row.last_seen_at! > Date.now() - 5000);
  });

  test('blocking: out of the world at once, signed out, and no way back until unblocked', async () => {
    const cookie = await account('adm.dee@example.com', 'adm_dee');
    const dee = await Client.open(cookie);
    const id = instance.store.userByUsername('adm_dee')!.id;
    const blocked = await post(
      '/api/admin/players/block',
      { id, blocked: true, reason: 'cheating' },
      admin,
    );
    assert.equal(blocked.status, 200, JSON.stringify(blocked.body));
    assert.equal(blocked.body.kicked, true);
    assert.equal(await dee.closed, 4003);
    // Signed out everywhere, and signing in again is refused once the password is right.
    assert.equal((await get('/api/me', cookie)).status, 401);
    const wrong = await post('/api/auth/login', { login: 'adm_dee', password: 'not-it-at-all' });
    assert.equal(wrong.status, 401);
    const refused = await post('/api/auth/login', { login: 'adm_dee', password: 'bay-city-9' });
    assert.equal(refused.status, 403);
    assert.match(String(refused.body.error), /blocked/);
    // On the list as blocked, with the reason.
    const list = (await get('/api/admin/players?filter=blocked', admin)).body;
    const row = list.players.find((p: { id: number }) => p.id === id);
    assert.equal(row.blocked.reason, 'cheating');
    assert.equal(row.online, null);
    assert.ok((await get('/api/admin/stats', admin)).body.blocked >= 1);
    // Unblocked: signing in works again.
    assert.equal(
      (await post('/api/admin/players/block', { id, blocked: false }, admin)).status,
      200,
    );
    const back = await post('/api/auth/login', { login: 'adm_dee', password: 'bay-city-9' });
    assert.equal(back.status, 202);
    // Nobody to block, or nonsense.
    assert.equal(
      (await post('/api/admin/players/block', { id: 999_999, blocked: true }, admin)).status,
      404,
    );
    assert.equal((await post('/api/admin/players/block', { id: 'x' }, admin)).status, 400);
  });

  test('the admin password changes, ending every other admin sign-in', async () => {
    const other = await adminLogin();
    const bad = await post(
      '/api/admin/password',
      { current: 'wrong', next: 'a-new-password!' },
      admin,
    );
    assert.equal(bad.status, 400);
    assert.equal(bad.body.field, 'current');
    const short = await post(
      '/api/admin/password',
      { current: ADMIN_PASSWORD, next: 'short' },
      admin,
    );
    assert.equal(short.body.field, 'next');
    const same = await post(
      '/api/admin/password',
      { current: ADMIN_PASSWORD, next: ADMIN_PASSWORD },
      admin,
    );
    assert.equal(same.status, 400);
    const changed = await post(
      '/api/admin/password',
      { current: ADMIN_PASSWORD, next: 'a-new-password!' },
      admin,
    );
    assert.equal(changed.status, 200);
    assert.equal((await get('/api/admin/me', admin)).body.seeded, false);
    assert.equal((await get('/api/admin/me', other)).status, 401);
    assert.equal((await post('/api/admin/login', { password: ADMIN_PASSWORD })).status, 401);
    const again = await adminLogin('a-new-password!');
    // Signing out ends that session.
    assert.equal((await post('/api/admin/logout', {}, again)).status, 200);
    assert.equal((await get('/api/admin/me', again)).status, 401);
  });

  test('ten wrong admin passwords from one address are enough for a while', async () => {
    let status = 0;
    for (let i = 0; i < 12 && status !== 429; i++)
      status = (await post('/api/admin/login', { password: `guess-${i}` })).status;
    assert.equal(status, 429);
  });
});

describe('replacing a lost admin password', () => {
  let live: ReturnType<typeof startServer>;
  let dir = '';
  let saved = { base: '', origin: '' };
  /** admin-password.ts as `npm run deploy:admin` runs it, beside a running server. */
  function reset(hash?: string) {
    return new Promise<{ code: number; out: string; err: string }>((done) =>
      execFile(
        process.execPath,
        [join(import.meta.dirname, '..', 'admin-password.ts')],
        {
          env: {
            PATH: process.env.PATH,
            DATABASE: join(dir, 'solstice.db'),
            ...(hash === undefined ? {} : { ADMIN_HASH: hash }),
          },
        },
        (error, out, err) => done({ code: error ? Number(error.code ?? 1) : 0, out, err }),
      ),
    );
  }
  const signIn = (password: string) => post('/api/admin/login', { password });
  let current = '';

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'solstice-admin-'));
    live = startServer({
      port: 0,
      host: '127.0.0.1',
      database: join(dir, 'solstice.db'),
      googleClientId: null,
      origins: [],
      secureCookies: false,
      trustProxy: false,
      ice: [],
      staticDir: null,
      registrations: 100,
      mailer: mail,
      emailDomains: ['example.com'],
      adminPassword: ADMIN_PASSWORD,
    });
    await new Promise<void>((done) => live.server.once('listening', () => done()));
    saved = { base, origin };
    base = origin = `http://127.0.0.1:${(live.server.address() as AddressInfo).port}`;
  });
  after(async () => {
    ({ base, origin } = saved);
    await live.close();
    rmSync(dir, { recursive: true, force: true });
  });

  test('a hash made elsewhere replaces it, and every admin is signed out', async () => {
    const before = await signIn(ADMIN_PASSWORD);
    assert.equal(before.status, 200);
    const chosen = 'made-on-my-own-machine';
    const result = await reset(await hashPassword(chosen));
    assert.equal(result.code, 0, result.err);
    // Its output, which Systems Manager keeps, has no password: only that it changed.
    assert.doesNotMatch(result.out, new RegExp(chosen));
    assert.match(result.out, /admin password is set/);
    const me = await fetch(`${base}/api/admin/me`, { headers: { Cookie: before.cookie } });
    assert.equal(me.status, 401);
    assert.equal((await signIn(ADMIN_PASSWORD)).status, 401);
    const after = await signIn(chosen);
    assert.equal(after.status, 200);
    // Still a first password: the dashboard asks for one of your own.
    const seeded = await fetch(`${base}/api/admin/me`, { headers: { Cookie: after.cookie } });
    assert.equal(((await seeded.json()) as { seeded: boolean }).seeded, true);
  });

  test('without a hash it makes one and prints it, for a local server', async () => {
    const result = await reset();
    assert.equal(result.code, 0, result.err);
    const password = /New admin password: (\S+)/.exec(result.out)?.[1] ?? '';
    assert.match(password, /^[\w]{5}(-[\w]{5}){3}$/);
    assert.equal((await signIn(password)).status, 200);
    current = password;
  });

  test('anything but a password hash is refused, and the password stays', async () => {
    const result = await reset('correct-horse-battery');
    assert.equal(result.code, 1);
    assert.match(result.err, /not a password hash/);
    assert.equal((await reset("scrypt$1$1$1$a$b'; rm -rf /")).code, 1);
    assert.equal((await signIn(current)).status, 200);
  });
});

describe('deployed behind a proxy, with a voice relay', () => {
  const secret = 'relay-secret-for-tests';
  let proxied: ReturnType<typeof startServer>;
  let dir = '';
  let saved = { base: '', origin: '' };

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'solstice-static-'));
    mkdirSync(join(dir, 'assets', 'models'), { recursive: true });
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Solstice</title>');
    writeFileSync(join(dir, 'assets', 'index-Bx12abCD.js'), 'console.log(1)');
    writeFileSync(join(dir, 'assets', 'models', 'car.glb'), 'glb');
    proxied = startServer({
      port: 0,
      host: '127.0.0.1',
      database: ':memory:',
      googleClientId: null,
      origins: [],
      secureCookies: true,
      trustProxy: true,
      ice: [{ urls: 'stun:stun.example.org:3478' }],
      turn: { urls: ['turn:203.0.113.5:3478?transport=udp'], secret },
      staticDir: dir,
      registrations: 100,
      logins: 10,
      mailer: mail,
      emailDomains: ['example.com'],
      adminPassword: ADMIN_PASSWORD,
    });
    await new Promise<void>((done) => proxied.server.once('listening', () => done()));
    saved = { base, origin };
    base = origin = `http://127.0.0.1:${(proxied.server.address() as AddressInfo).port}`;
  });
  after(async () => {
    ({ base, origin } = saved);
    await proxied.close();
    rmSync(dir, { recursive: true, force: true });
  });

  test('the country a player signs in from is the one CloudFront saw', async () => {
    await register('gia@example.com', 'gia_from_in');
    const started = await post(
      '/api/auth/login',
      { login: 'gia_from_in', password: 'bay-city-9' },
      '',
      { 'CloudFront-Viewer-Country': 'IN' },
    );
    const verified = await post(
      '/api/auth/verify',
      { ticket: started.body.ticket, code: mail.code('gia@example.com') },
      '',
      { 'CloudFront-Viewer-Country': 'IN' },
    );
    assert.equal(verified.status, 200);
    assert.equal(proxied.store.userByUsername('gia_from_in')!.country, 'IN');
    // Anything that is not a country code is ignored.
    await post('/api/auth/login', { login: 'gia_from_in', password: 'bay-city-9' }, '', {
      'CloudFront-Viewer-Country': '<script>',
    });
    assert.equal(proxied.store.userByUsername('gia_from_in')!.country, 'IN');
  });

  test('each player gets their own short-lived relay credentials', async () => {
    const tara = await Client.open(await account('tara@example.com', 'Tara'));
    const [stun, relay] = tara.welcome.ice as {
      urls: unknown;
      username: string;
      credential: string;
    }[];
    assert.deepEqual(stun, { urls: 'stun:stun.example.org:3478' });
    const [expiry, userId] = relay.username.split(':').map(Number);
    assert.ok(userId > 0);
    assert.ok(expiry > Date.now() / 1000 + 23 * 3600 && expiry < Date.now() / 1000 + 25 * 3600);
    // The relay (coturn with use-auth-secret) recomputes exactly this.
    const expected = createHmac('sha1', secret).update(relay.username).digest('base64');
    assert.equal(relay.credential, expected);
    tara.close();
  });

  test('rate limits use the address the proxy appended, not one the client made up', async () => {
    let status = 0;
    for (let i = 0; i < 12; i++)
      status = (
        await post(
          '/api/auth/login',
          { login: `spoof${i}@example.com`, password: 'nope-nope-1' },
          '',
          { 'X-Forwarded-For': `10.0.0.${i}, 198.51.100.7` },
        )
      ).status;
    assert.equal(status, 429);
  });

  test('build files are cached forever, models for a day, the page always revalidates', async () => {
    const script = await fetch(base + '/assets/index-Bx12abCD.js');
    assert.equal(script.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    const model = await fetch(base + '/assets/models/car.glb');
    assert.equal(model.headers.get('cache-control'), 'public, max-age=86400');
    const etag = model.headers.get('etag')!;
    assert.ok(etag);
    const again = await fetch(base + '/assets/models/car.glb', {
      headers: { 'If-None-Match': etag },
    });
    assert.equal(again.status, 304);
    const page = await fetch(base + '/');
    assert.equal(page.headers.get('cache-control'), 'no-cache');
    assert.match(await page.text(), /Solstice/);
  });
});
