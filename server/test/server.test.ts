// End-to-end checks of the server: run with `npm run test:server`.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../index.ts';
import { HOME_PLOTS, garageBay, garageKeypad, homeDoor, homeSpawn } from '../../shared/homes.ts';
import { CREATURE_DENS, CREATURE_FIELDS, TRAFFIC_FIELDS } from '../../shared/npcs.ts';
import type { ServerMessage } from '../../shared/protocol.ts';
import { CodeThrottle } from '../auth.ts';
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

class Client {
  readonly messages: ServerMessage[] = [];
  private readonly waiters: {
    match: (m: ServerMessage) => boolean;
    done: (m: ServerMessage) => void;
  }[] = [];
  socket!: WebSocket;
  welcome!: Extract<ServerMessage, { type: 'welcome' }>;
  static async open(cookie: string) {
    const client = new Client();
    const url = base.replace('http', 'ws') + '/ws';
    // Node's WebSocket (undici) accepts extra handshake headers.
    client.socket = new WebSocket(url, { headers: { Cookie: cookie, Origin: origin } } as never);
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
    // Choosing a look again keeps the name.
    const again = await post('/api/profile', { name: 'Other', appearance }, first.cookie);
    assert.equal((again.body.profile as { name: string }).name, 'first_one');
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
  let maya: Client, leo: Client, mayaCookie: string;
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

  test('each player gets their own house and sees the other arrive', async () => {
    const mayaHome = instance.hub.worlds[0].players.size;
    assert.equal(mayaHome, 2);
    const homes = await maya.next('homes', (m) => m.homes.filter((h) => h.owner).length === 2);
    const names = homes.homes.filter((h) => h.name).map((h) => h.name);
    assert.deepEqual(names.sort(), ['Leo', 'Maya']);
    await maya.next('join', (m) => m.player.name === 'Leo');
  });

  test('chat reaches everyone; whispers only reach their target', async () => {
    maya.send({ type: 'chat', text: 'hello <script>bay</script>', channel: 'all' });
    const line = await leo.next('chat', (m) => m.line.from !== null);
    assert.equal(line.line.text, 'hello scriptbay/script');
    assert.equal(line.line.name, 'Maya');
  });

  test('saving only works inside your own house', async () => {
    const world = instance.hub.worlds[0];
    const mayaPlayer = [...world.players.values()].find((p) => p.name === 'Maya')!;
    const plot = HOME_PLOTS[mayaPlayer.home];
    const progress = {
      cash: 900,
      xp: 40,
      missions: ['race'],
      bestTime: 120,
      distance: 5000,
      car: { kind: 'ferrari', color: 0xff0000 },
      stats: { coop: 0, races: 0, kills: 0 },
    };
    maya.move(0, 0);
    maya.send({ type: 'save', progress, appearance });
    await maya.next('save-denied');
    const spawn = homeSpawn(plot);
    maya.move(spawn.x, spawn.z);
    maya.send({ type: 'save', progress, appearance });
    await maya.next('saved');
    const row = instance.store.profile(mayaPlayer.userId)!;
    assert.equal(row.progress.cash, 900);
    assert.equal(row.progress.car.kind, 'ferrari');
    // A tampered client cannot save millions it never earned.
    maya.send({ type: 'save', progress: { ...progress, cash: 50_000_000 }, appearance });
    await maya.next('saved');
    assert.ok(instance.store.profile(mayaPlayer.userId)!.progress.cash < 10_000);
    // Weapons have to be paid for: a bazooka (6000) is more than one save can have earned.
    const armed = { ...progress, weapons: [1, 6], ammo: [0, 500, 0, 0, 0, 0, 9] };
    maya.send({ type: 'save', progress: armed, appearance });
    await maya.next('saved');
    const saved = instance.store.profile(mayaPlayer.userId)!.progress;
    assert.deepEqual(saved.weapons, []);
    // A pistol is affordable; its rounds are capped at what can be carried.
    maya.send({ type: 'save', progress: { ...armed, weapons: [1] }, appearance });
    await maya.next('saved');
    const pistol = instance.store.profile(mayaPlayer.userId)!.progress;
    assert.deepEqual(pistol.weapons, [1]);
    assert.equal(pistol.ammo[1], 132);
  });

  test('walking into someone else’s house gets you sent back outside', async () => {
    const world = instance.hub.worlds[0];
    const mayaPlayer = [...world.players.values()].find((p) => p.name === 'Maya')!;
    const plot = HOME_PLOTS[mayaPlayer.home];
    leo.move(plot.x, plot.z);
    const evict = await leo.next('evict');
    const door = homeDoor(plot);
    assert.ok(Math.hypot(evict.x - door.x, evict.z - door.z) < 4);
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

  test('crews form by invitation and run a crew mission from its marker', async () => {
    const world = instance.hub.worlds[0];
    const leoId = [...world.players.values()].find((p) => p.name === 'Leo')!.id;
    const mayaId = [...world.players.values()].find((p) => p.name === 'Maya')!.id;
    maya.send({ type: 'invite', to: leoId });
    const invite = await leo.next('invite');
    leo.send({ type: 'crew-accept', from: invite.from });
    const crew = await maya.next('crew', (m) => (m.crew?.members.length ?? 0) === 2);
    assert.equal(crew.crew!.members.length, 2);
    assert.ok(maya.welcome.missions.some((m) => m.id === 'getaway'));
    // Missions start at their marker, not from across town.
    maya.move(500, 500);
    await new Promise((r) => setTimeout(r, 50));
    maya.send({ type: 'crew-start', mission: 'getaway' });
    await maya.next('notice', (m) => /marker/.test(m.text));
    maya.move(-210, -150);
    leo.move(-205, -150);
    await new Promise((r) => setTimeout(r, 50));
    maya.send({ type: 'crew-start', mission: 'getaway' });
    await leo.next('coop', (m) => m.mission?.id === 'getaway' && m.mission.phase === 0);
    // Assembled: the alarm trips and the bank has to be held.
    const hold = await leo.next('coop', (m) => m.mission?.phase === 1);
    assert.equal(hold.mission!.alarm, 3);
    maya.move(-210, -200);
    leo.move(-205, -200);
    const mission = world.players.get(mayaId)!.crew!.mission!;
    // Skip the 25 s hold.
    (mission as unknown as { bar: number }).bar = 0.99;
    const board = await maya.next('coop', (m) => m.mission?.phase === 2 && !!m.mission.car);
    const carId = board.mission!.car!;
    const car = await leo.next('car', (m) => m.car.id === carId);
    assert.equal(car.car.mission, true);
    maya.move(car.car.x, car.car.z + 2);
    leo.move(car.car.x + 2, car.car.z);
    await new Promise((r) => setTimeout(r, 50));
    maya.send({ type: 'car-enter', id: carId, seat: 'driver' });
    leo.send({ type: 'car-enter', id: carId, seat: 'passenger' });
    await maya.next('car', (m) => m.car.id === carId && m.car.passengers.length === 1);
    const ride = { vehicle: { id: carId, kind: 'suv', color: 0x1d252c } };
    maya.move(car.car.x, car.car.z, ride);
    leo.move(car.car.x, car.car.z, { ride: carId });
    await maya.next('coop', (m) => m.mission?.phase === 3);
    maya.move(-575, -545, ride);
    leo.move(-575, -545, { ride: carId });
    const result = await leo.next('coop-result');
    assert.ok(result.passed, result.detail);
    const reward = await leo.next('reward');
    assert.equal(reward.cash, 3000);
    // The getaway car stays: someone is still in it.
    assert.ok(world.cars.has(carId));
    maya.send({ type: 'car-exit', id: carId, pose: { x: -575, y: 1, z: -545, angle: 0 } });
    leo.move(-575, -540);
    maya.move(-572, -545);
  });

  test('a crew mission fails the moment anyone in the crew goes down', async () => {
    const world = instance.hub.worlds[0];
    const mayaId = [...world.players.values()].find((p) => p.name === 'Maya')!.id;
    maya.move(1050, -880);
    leo.move(1052, -880);
    await new Promise((r) => setTimeout(r, 50));
    maya.send({ type: 'crew-start', mission: 'siege' });
    await leo.next('coop', (m) => m.mission?.id === 'siege' && m.mission.phase === 1);
    assert.ok(world.players.get(mayaId)!.crew!.mission);
    leo.move(1052, -880, { dead: true });
    const result = await maya.next('coop-result', (m) => !m.passed);
    assert.match(result.detail, /Leo went down\. Mission failed\./);
    leo.move(1052, -880);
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

  test('police and pedestrians are shared with players nearby', async () => {
    maya.move(0, 0);
    leo.move(30, 0);
    await new Promise((r) => setTimeout(r, 50));
    const cops = { cars: [10, 0, 5, 1, 12], officers: [12, 0, 6, 0.5, 3, 1] };
    maya.move(0, 0, { wanted: 2, cops });
    const seen = await leo.next('state', (m) => !!m.cops);
    assert.deepEqual(seen.cops, cops);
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

  test('garages: kept cars are saved at once, wait in their bays, and only the crew drives them', async () => {
    const world = instance.hub.worlds[0];
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const player = [...world.players.values()].find((p) => p.name === 'Maya')!;
    const mayaId = player.id;
    const plot = HOME_PLOTS[player.home];
    // The car that used to wait in the driveway moved into bay 1.
    assert.deepEqual(maya.welcome.garage, [{ kind: 'sports', color: 0x7ac9bb }, null, null]);
    const g0 = `${mayaId}.g0`;
    const first = world.cars.get(g0)!;
    const bay0 = garageBay(plot, 0);
    assert.equal(first.keeper, mayaId);
    assert.ok(Math.hypot(first.x - bay0.x, first.z - bay0.z) < 0.01);
    // Leo is in her crew (since the crew mission): he may drive it.
    const leoId = [...world.players.values()].find((p) => p.name === 'Leo')!.id;
    leo.move(bay0.x + 2, bay0.z);
    await sleep(50);
    leo.send({ type: 'car-enter', id: g0, seat: 'driver' });
    await maya.next('car', (m) => m.car.id === g0 && m.car.driver === leoId);
    leo.send({ type: 'car-exit', id: g0, pose: { x: bay0.x, y: 0, z: bay0.z, angle: bay0.angle } });
    await maya.next('car', (m) => m.car.id === g0 && m.car.driver === null);
    // Out of her crew, he can ride along but not drive it.
    leo.send({ type: 'crew-leave' });
    await leo.next('crew', (m) => m.crew === null);
    leo.send({ type: 'car-enter', id: g0, seat: 'driver' });
    await leo.next('notice', (m) => /only their crew/.test(m.text));
    leo.send({ type: 'car-enter', id: g0, seat: 'passenger' });
    await maya.next('car', (m) => m.car.id === g0 && m.car.passengers.length === 1);
    leo.move(bay0.x + 2, bay0.z, { ride: g0 });
    // Ids under "g" are the server's: nobody can claim one.
    maya.send({
      type: 'car-claim',
      car: { id: `${mayaId}.g2`, kind: 'gtr', color: 1, x: bay0.x, y: 0, z: bay0.z, angle: 0 },
      seat: null,
    });
    // Maya drives a street car into bay 2, gets out and keeps it.
    const bay1 = garageBay(plot, 1);
    maya.move(bay1.x + 1.5, bay1.z);
    await sleep(50);
    assert.ok(!world.cars.has(`${mayaId}.g2`));
    const street = `${mayaId}.20`;
    maya.send({
      type: 'car-claim',
      car: { id: street, kind: 'ferrari', color: 0xe63433, x: bay1.x, y: 0, z: bay1.z, angle: 3 },
      seat: 'driver',
    });
    await maya.next('car', (m) => m.car.id === street);
    // Not with someone else inside, and not outside the garage.
    maya.send({
      type: 'car-exit',
      id: street,
      pose: { x: bay1.x, y: 0, z: bay1.z + 30, angle: 3 },
    });
    await maya.next('car', (m) => m.car.id === street && m.car.driver === null);
    maya.send({ type: 'garage-store', id: street });
    await maya.next('notice', (m) => /inside your garage/.test(m.text));
    maya.move(bay1.x + 1.5, bay1.z + 30);
    await sleep(50);
    maya.send({ type: 'car-enter', id: street, seat: 'driver' });
    await maya.next('car', (m) => m.car.id === street && m.car.driver === mayaId);
    maya.send({ type: 'car-exit', id: street, pose: { x: bay1.x, y: 0, z: bay1.z, angle: 3 } });
    maya.send({ type: 'garage-store', id: street });
    const saved = await maya.next('garage', (m) => !!m.garage[1]);
    assert.deepEqual(saved.garage[1], { kind: 'ferrari', color: 0xe63433 });
    await leo.next('car-gone', (m) => m.id === street);
    const kept = await leo.next('car', (m) => m.car.id === `${mayaId}.g1`);
    assert.equal(kept.car.keeper, mayaId);
    assert.equal(kept.car.bay, 1);
    // Saved to her account right away, not only at the laptop.
    assert.deepEqual(instance.store.profile(player.userId)!.garage, saved.garage);
    // She drives it off and leaves it out; the keypad brings it back to its bay.
    const g1 = `${mayaId}.g1`;
    maya.move(bay1.x + 1.5, bay1.z);
    await sleep(50);
    maya.send({ type: 'car-enter', id: g1, seat: 'driver' });
    await maya.next('car', (m) => m.car.id === g1 && m.car.driver === mayaId);
    maya.move(900, 300, { vehicle: { id: g1, kind: 'ferrari', color: 0xe63433 } });
    await sleep(50);
    maya.send({ type: 'car-exit', id: g1, pose: { x: 900, y: 0, z: 300, angle: 0 } });
    await maya.next('car', (m) => m.car.id === g1 && m.car.driver === null);
    maya.send({ type: 'garage-recall', slot: 1 });
    await maya.next('notice', (m) => /keypad/.test(m.text));
    const pad = garageKeypad(plot);
    maya.move(pad.x, pad.z);
    await sleep(50);
    maya.send({ type: 'garage-recall', slot: 1 });
    const back = await leo.next('car', (m) => m.car.id === g1 && Math.abs(m.car.x - bay1.x) < 0.01);
    assert.equal(back.car.z, bay1.z);
    // Scrapping frees the bay, for good.
    maya.send({ type: 'garage-scrap', slot: 1 });
    await leo.next('car-gone', (m) => m.id === g1);
    const freed = await maya.next('garage', (m) => !m.garage[1]);
    assert.equal(freed.garage[1], null);
    // Logging off takes her garage cars home; Leo, riding in one, is let out.
    leo.move(bay0.x + 2, bay0.z);
  });

  test('traffic and creatures are the server’s: everyone nearby sees the same ones', async () => {
    const world = instance.hub.worlds[0];
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const mayaId = [...world.players.values()].find((p) => p.name === 'Maya')!.id;
    maya.move(0, 0);
    leo.move(20, 0);
    await sleep(300);
    const cars = (list: number[]) => {
      const out = new Map<number, number[]>();
      for (let i = 0; i < list.length; i += TRAFFIC_FIELDS)
        out.set(list[i], list.slice(i + 1, i + TRAFFIC_FIELDS));
      return out;
    };
    const first = cars((await maya.next('npcs', (m) => m.traffic.length > 0)).traffic);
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

  test('sleep: the time moves on for everyone, and only once everyone is in bed', async () => {
    const world = instance.hub.worlds[0];
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const id = (name: string) => [...world.players.values()].find((p) => p.name === name)!.id;
    assert.equal(maya.welcome.time, 'sunset');
    assert.equal(world.time, 'sunset');
    maya.move(10, 10);
    leo.move(30, 0);
    await sleep(50);
    // Maya lies down: Leo hears, and the time waits for him.
    maya.send({ type: 'sleep', on: true });
    assert.deepEqual((await leo.next('sleepers')).asleep, [id('Maya')]);
    // Nobody sleeps dead.
    leo.move(30, 0, { dead: true });
    await sleep(50);
    leo.send({ type: 'sleep', on: true });
    await sleep(100);
    assert.equal(world.time, 'sunset');
    // Once he is in bed too, night falls for both.
    leo.move(30, 0);
    await sleep(50);
    leo.send({ type: 'sleep', on: true });
    const night = await maya.next('time');
    assert.deepEqual(night, { type: 'time', time: 'night', slept: true });
    assert.deepEqual(await leo.next('time'), night);
    assert.equal(world.time, 'night');
    // Walking away from the bed gets you up again.
    maya.send({ type: 'sleep', on: true });
    await leo.next('sleepers', (m) => m.asleep.length === 1);
    maya.move(20, 10);
    await leo.next('sleepers', (m) => m.asleep.length === 0);
    // A newcomer gets the world's time; when the last one up leaves, the sleepers sleep through.
    const sam = await Client.open(await account('sam@example.com', 'Sam'));
    assert.equal(sam.welcome.time, 'night');
    sam.move(-30, 0);
    maya.move(10, 10);
    await sleep(50);
    maya.send({ type: 'sleep', on: true });
    leo.send({ type: 'sleep', on: true });
    await sam.next('sleepers', (m) => m.asleep.length === 2);
    assert.equal(world.time, 'night');
    sam.close();
    assert.deepEqual(await maya.next('time'), { type: 'time', time: 'day', slept: true });
    assert.equal(world.time, 'day');
  });

  test('a second login replaces the first connection', async () => {
    const again = await Client.open(mayaCookie);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(maya.socket.readyState, WebSocket.CLOSED);
    again.close();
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
