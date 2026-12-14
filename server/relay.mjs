#!/usr/bin/env node
/**
 * SOLSTICE multiplayer relay: a dependency-free WebSocket server that forwards messages
 * between players in the same room. It does not simulate the game; each client runs its
 * own world and the relay only passes presence, movement and events along.
 *
 *   node server/relay.mjs              # listens on 127.0.0.1:8787
 *   HOST=0.0.0.0 PORT=9000 node server/relay.mjs
 *
 * Safety limits: 8 KB per message, 60 messages a second per connection, 16 players a
 * room, room names of letters, digits and dashes, and the sender's id is always stamped
 * by the server so nobody can impersonate another player.
 */
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 8787);
const MAX_MESSAGE = 8 * 1024;
const MAX_RATE = 60;
const ROOM_CAPACITY = 16;
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const TYPES = new Set(['hello', 'state', 'shot', 'hit', 'event', 'bye']);

/** room name -> Set of clients */
const rooms = new Map();

function frame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const length = data.length;
  const header =
    length < 126 ? Buffer.alloc(2) : length < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  header[0] = 0x80 | opcode;
  if (length < 126) header[1] = length;
  else if (length < 65536) {
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, data]);
}

class Client {
  constructor(socket) {
    this.socket = socket;
    this.id = randomBytes(6).toString('hex');
    this.room = null;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.windowStart = Date.now();
    this.count = 0;
    this.alive = true;
    socket.on('data', (chunk) => this.receive(chunk));
    socket.on('close', () => this.leave());
    socket.on('error', () => this.leave());
  }
  send(text) {
    if (!this.socket.destroyed) this.socket.write(frame(text));
  }
  close(code = 1000) {
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code);
    if (!this.socket.destroyed) this.socket.end(frame(payload, 0x8));
    this.leave();
  }
  receive(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.buffer.length > MAX_MESSAGE * 4) return this.close(1009);
    while (this.buffer.length >= 2) {
      const first = this.buffer[0],
        second = this.buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f,
        offset = 2;
      if (!masked) return this.close(1002); // Clients must mask frames.
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const big = this.buffer.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE)) return this.close(1009);
        length = Number(big);
        offset = 10;
      }
      if (length > MAX_MESSAGE) return this.close(1009);
      if (this.buffer.length < offset + 4 + length) return;
      const mask = this.buffer.subarray(offset, offset + 4);
      const payload = Buffer.from(this.buffer.subarray(offset + 4, offset + 4 + length));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      this.buffer = this.buffer.subarray(offset + 4 + length);
      if (opcode === 0x8) return this.close();
      if (opcode === 0x9) {
        if (!this.socket.destroyed) this.socket.write(frame(payload, 0xa));
        continue;
      }
      if (opcode === 0xa) {
        this.alive = true;
        continue;
      }
      if (opcode === 0x1 || opcode === 0x0) {
        this.fragments.push(payload);
        if (this.fragments.reduce((sum, part) => sum + part.length, 0) > MAX_MESSAGE)
          return this.close(1009);
        if (fin) {
          const text = Buffer.concat(this.fragments).toString('utf8');
          this.fragments = [];
          this.message(text);
        }
      } else if (opcode === 0x2) return this.close(1003);
    }
  }
  message(text) {
    const now = Date.now();
    if (now - this.windowStart > 1000) {
      this.windowStart = now;
      this.count = 0;
    }
    if (++this.count > MAX_RATE) return;
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object' || Array.isArray(message)) return;
    if (message.type === 'join') return this.join(message.room);
    if (!this.room || !TYPES.has(message.type)) return;
    message.id = this.id;
    const out = JSON.stringify(message);
    for (const peer of rooms.get(this.room) ?? []) if (peer !== this) peer.send(out);
  }
  join(name) {
    if (typeof name !== 'string' || !/^[a-z0-9-]{1,32}$/i.test(name)) {
      this.send(
        JSON.stringify({ type: 'error', reason: 'Room names use letters, digits and dashes.' }),
      );
      return;
    }
    this.leave(false);
    const room = rooms.get(name) ?? new Set();
    if (room.size >= ROOM_CAPACITY) {
      this.send(JSON.stringify({ type: 'error', reason: 'That room is full.' }));
      return;
    }
    room.add(this);
    rooms.set(name, room);
    this.room = name;
    this.send(JSON.stringify({ type: 'welcome', id: this.id, players: room.size }));
    log(`${this.id} joined ${name} (${room.size} online)`);
  }
  leave(announce = true) {
    if (!this.room) return;
    const room = rooms.get(this.room);
    room?.delete(this);
    if (announce)
      for (const peer of room ?? []) peer.send(JSON.stringify({ type: 'bye', id: this.id }));
    if (room && !room.size) rooms.delete(this.room);
    log(`${this.id} left ${this.room}`);
    this.room = null;
  }
}

const log = (text) => console.log(`[relay ${new Date().toISOString().slice(11, 19)}] ${text}`);

const server = createServer((request, response) => {
  // A plain request gets a health check, so you can see the relay is up.
  const players = [...rooms.values()].reduce((sum, room) => sum + room.size, 0);
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ ok: true, rooms: rooms.size, players }));
});

const clients = new Set();
server.on('upgrade', (request, socket) => {
  const key = request.headers['sec-websocket-key'];
  if (request.headers.upgrade?.toLowerCase() !== 'websocket' || typeof key !== 'string') {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return;
  }
  const accept = createHash('sha1')
    .update(key + GUID)
    .digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  socket.setNoDelay(true);
  const client = new Client(socket);
  clients.add(client);
  socket.on('close', () => clients.delete(client));
});

// Drop connections that stop answering pings.
setInterval(() => {
  for (const client of clients) {
    if (!client.alive) {
      client.socket.destroy();
      clients.delete(client);
      client.leave();
      continue;
    }
    client.alive = false;
    if (!client.socket.destroyed) client.socket.write(frame(Buffer.alloc(0), 0x9));
  }
}, 15000).unref();

server.listen(PORT, HOST, () => log(`listening on ws://${HOST}:${PORT}`));
