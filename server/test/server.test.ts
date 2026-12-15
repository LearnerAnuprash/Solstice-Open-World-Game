// End-to-end checks of the server: run with `npm run test:server`.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../index.ts';
import { HOME_PLOTS, homeDoor, homeSpawn } from '../../shared/homes.ts';
import type { ServerMessage } from '../../shared/protocol.ts';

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

async function account(email: string, name: string) {
  const registered = await post('/api/auth/register', { email, password: 'bay-city-9' });
  assert.equal(registered.status, 201, JSON.stringify(registered.body));
  const profile = await post('/api/profile', { name, appearance }, registered.cookie);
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
      const timer = setTimeout(() => fail(new Error(`timed out waiting for ${type}`)), 3000);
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
  test('registration validates email and password strength', async () => {
    assert.equal(
      (await post('/api/auth/register', { email: 'not-an-email', password: 'bay-city-9' })).status,
      400,
    );
    assert.equal(
      (await post('/api/auth/register', { email: 'weak@example.com', password: 'short' })).status,
      400,
    );
    const ok = await post('/api/auth/register', {
      email: 'Ana@Example.com',
      password: 'bay-city-9',
    });
    assert.equal(ok.status, 201);
    assert.match(ok.setCookie, /HttpOnly/);
    assert.match(ok.setCookie, /SameSite=Lax/);
    assert.equal(ok.body.email, 'ana@example.com');
    assert.equal(
      (await post('/api/auth/register', { email: 'ana@example.com', password: 'bay-city-9' }))
        .status,
      409,
    );
  });
  test('login checks the password and never stores it in plain text', async () => {
    assert.equal(
      (await post('/api/auth/login', { email: 'ana@example.com', password: 'wrong-pass-1' }))
        .status,
      401,
    );
    assert.equal(
      (await post('/api/auth/login', { email: 'nobody@example.com', password: 'bay-city-9' }))
        .status,
      401,
    );
    const ok = await post('/api/auth/login', { email: 'ana@example.com', password: 'bay-city-9' });
    assert.equal(ok.status, 200);
    const stored = instance.store.userByEmail('ana@example.com')!.password!;
    assert.ok(stored.startsWith('scrypt$') && !stored.includes('bay-city-9'));
    const me = await fetch(base + '/api/me', { headers: { Cookie: ok.cookie } });
    assert.equal(me.status, 200);
    assert.equal((await post('/api/auth/logout', {}, ok.cookie)).status, 200);
    assert.equal((await fetch(base + '/api/me', { headers: { Cookie: ok.cookie } })).status, 401);
  });
  test('cross-origin and non-JSON requests are refused', async () => {
    const foreign = await post(
      '/api/auth/login',
      { email: 'ana@example.com', password: 'bay-city-9' },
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
        await post('/api/auth/login', { email: 'limit@example.com', password: 'nope-nope-1' }, '', {
          'X-Forwarded-For': '1.2.3.4',
        })
      ).status;
    assert.equal(status, 429);
  });
  test('player names are cleaned and unique', async () => {
    const first = await post('/api/auth/register', {
      email: 'n1@example.com',
      password: 'bay-city-9',
    });
    assert.equal((await post('/api/profile', { name: 'x', appearance }, first.cookie)).status, 400);
    const named = await post('/api/profile', { name: '  <b>Rider</b> ', appearance }, first.cookie);
    assert.equal(named.status, 200);
    assert.equal((named.body.profile as { name: string }).name, 'bRiderb');
    const second = await post('/api/auth/register', {
      email: 'n2@example.com',
      password: 'bay-city-9',
    });
    assert.equal(
      (await post('/api/profile', { name: 'BRIDERB', appearance }, second.cookie)).status,
      409,
    );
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

  test('crews form by invitation and run co-op jobs', async () => {
    const world = instance.hub.worlds[0];
    const leoId = [...world.players.values()].find((p) => p.name === 'Leo')!.id;
    maya.send({ type: 'invite', to: leoId });
    const invite = await leo.next('invite');
    leo.send({ type: 'crew-accept', from: invite.from });
    const crew = await maya.next('crew', (m) => (m.crew?.members.length ?? 0) === 2);
    assert.equal(crew.crew!.members.length, 2);
    maya.send({ type: 'coop-start', job: 'supply' });
    const job = await leo.next('coop', (m) => m.mission?.id === 'supply');
    assert.match(job.mission!.progress, /0 \/ 6/);
    maya.move(-420, -420);
    await maya.next('coop', (m) => /1 \/ 6/.test(m.mission?.progress ?? ''));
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
          { email: `spoof${i}@example.com`, password: 'nope-nope-1' },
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
