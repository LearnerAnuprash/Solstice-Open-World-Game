// A small RFC 6455 WebSocket implementation: text frames, fragmentation, ping/pong and
// close, with hard size limits. No extensions are negotiated.
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(payload: Buffer, opcode = 0x1) {
  const length = payload.length;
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
  return Buffer.concat([header, payload]);
}

export class Socket {
  private buffer = Buffer.alloc(0);
  private fragments: Buffer[] = [];
  private closed = false;
  /** When the client last sent anything, a pong included (ms since the epoch). */
  lastSeen = Date.now();
  onMessage: ((text: string) => void) | null = null;
  /** Told once when it ends; `code` is the client's own goodbye, null if the line just dropped. */
  onClose: ((code: number | null) => void) | null = null;
  private readonly stream: Duplex;
  private readonly maxMessage: number;
  constructor(stream: Duplex, maxMessage: number) {
    this.stream = stream;
    this.maxMessage = maxMessage;
    stream.on('data', (chunk: Buffer) => this.receive(chunk));
    stream.on('close', () => this.finish());
    stream.on('error', () => this.finish());
  }
  get open() {
    return !this.closed && !this.stream.destroyed;
  }
  /** Bytes queued for a slow client; used to drop updates rather than buffer forever. */
  get backlog() {
    return (this.stream as Duplex & { writableLength?: number }).writableLength ?? 0;
  }
  send(text: string) {
    if (this.open) this.stream.write(frame(Buffer.from(text)));
  }
  ping() {
    if (this.open) this.stream.write(frame(Buffer.alloc(0), 0x9));
  }
  close(code = 1000) {
    if (!this.open) return this.finish();
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code);
    this.stream.end(frame(payload, 0x8));
    this.finish();
  }
  terminate() {
    this.stream.destroy();
    this.finish();
  }
  private finish(code: number | null = null) {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.(code);
  }
  private receive(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.buffer.length > this.maxMessage * 4) return this.close(1009);
    while (this.buffer.length >= 2) {
      const first = this.buffer[0],
        second = this.buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      if (!(second & 0x80)) return this.close(1002); // Clients must mask frames.
      let length = second & 0x7f,
        offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const big = this.buffer.readBigUInt64BE(2);
        if (big > BigInt(this.maxMessage)) return this.close(1009);
        length = Number(big);
        offset = 10;
      }
      if (length > this.maxMessage) return this.close(1009);
      if (this.buffer.length < offset + 4 + length) return;
      const mask = this.buffer.subarray(offset, offset + 4);
      const payload = Buffer.from(this.buffer.subarray(offset + 4, offset + 4 + length));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      this.buffer = this.buffer.subarray(offset + 4 + length);
      if (opcode === 0x8) {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
        if (this.open) this.stream.end(frame(payload.subarray(0, 2), 0x8));
        return this.finish(code);
      }
      if (opcode === 0x9) {
        if (this.open) this.stream.write(frame(payload, 0xa));
        continue;
      }
      if (opcode === 0xa) {
        this.lastSeen = Date.now();
        continue;
      }
      if (opcode === 0x1 || opcode === 0x0) {
        this.fragments.push(payload);
        if (this.fragments.reduce((sum, part) => sum + part.length, 0) > this.maxMessage)
          return this.close(1009);
        if (fin) {
          const text = Buffer.concat(this.fragments).toString('utf8');
          this.fragments = [];
          this.lastSeen = Date.now();
          this.onMessage?.(text);
        }
      } else return this.close(1003);
    }
  }
}

/** Complete the HTTP upgrade handshake, or answer 400 and return null. */
export function accept(request: IncomingMessage, stream: Duplex, maxMessage: number) {
  const key = request.headers['sec-websocket-key'];
  if (request.headers.upgrade?.toLowerCase() !== 'websocket' || typeof key !== 'string') {
    stream.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return null;
  }
  const digest = createHash('sha1')
    .update(key + GUID)
    .digest('base64');
  stream.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${digest}\r\n\r\n`,
  );
  (stream as Duplex & { setNoDelay?: (on: boolean) => void }).setNoDelay?.(true);
  return new Socket(stream, maxMessage);
}

export function reject(stream: Duplex, status: number, reason: string) {
  stream.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}
