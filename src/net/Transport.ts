import { parseMessage, type NetMessage } from './Protocol.js';

export type TransportStatus = 'connecting' | 'online' | 'offline' | 'error';
type Outgoing = NetMessage extends infer M
  ? M extends { id: string }
    ? Omit<M, 'id'>
    : never
  : never;

/** A way to reach other players. Messages from others arrive already validated. */
export interface Transport {
  readonly selfId: string;
  status: TransportStatus;
  send(message: Outgoing): void;
  close(): void;
  onMessage: ((message: NetMessage) => void) | null;
  onStatus: ((status: TransportStatus, detail?: string) => void) | null;
}

const randomId = () => Math.random().toString(36).slice(2, 10);

/**
 * Other tabs of this browser on this device, through a BroadcastChannel. Handy for trying
 * multiplayer without a server: open the game twice and pick the same room.
 */
export class LocalTransport implements Transport {
  readonly selfId = randomId();
  status: TransportStatus = 'online';
  onMessage: ((message: NetMessage) => void) | null = null;
  onStatus: ((status: TransportStatus, detail?: string) => void) | null = null;
  private readonly channel: BroadcastChannel;
  constructor(room: string) {
    this.channel = new BroadcastChannel(`solstice:${room}`);
    this.channel.onmessage = (event) => {
      const message = parseMessage(event.data);
      if (message && message.id !== this.selfId) this.onMessage?.(message);
    };
    queueMicrotask(() => this.onStatus?.('online'));
  }
  send(message: Outgoing) {
    this.channel.postMessage({ ...message, id: this.selfId });
  }
  close() {
    this.send({ type: 'bye' });
    this.channel.close();
    this.status = 'offline';
  }
}

/** A relay server (see server/relay.mjs) that forwards messages within a room. */
export class SocketTransport implements Transport {
  selfId = '';
  status: TransportStatus = 'connecting';
  onMessage: ((message: NetMessage) => void) | null = null;
  onStatus: ((status: TransportStatus, detail?: string) => void) | null = null;
  private readonly socket: WebSocket;
  private queue: string[] = [];
  constructor(url: string, room: string) {
    this.socket = new WebSocket(url);
    this.socket.addEventListener('open', () => {
      this.socket.send(JSON.stringify({ type: 'join', room }));
    });
    this.socket.addEventListener('message', (event) => {
      let data: unknown;
      try {
        data = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const control = data as { type?: string; id?: string; reason?: string };
      if (control?.type === 'welcome' && typeof control.id === 'string') {
        this.selfId = control.id;
        this.status = 'online';
        this.onStatus?.('online');
        for (const pending of this.queue.splice(0)) this.socket.send(pending);
        return;
      }
      if (control?.type === 'error') {
        this.status = 'error';
        this.onStatus?.('error', control.reason);
        return;
      }
      const message = parseMessage(data);
      if (message && message.id !== this.selfId) this.onMessage?.(message);
    });
    this.socket.addEventListener('close', () => {
      if (this.status !== 'error') this.status = 'offline';
      this.onStatus?.(this.status);
    });
    this.socket.addEventListener('error', () => {
      this.status = 'error';
      this.onStatus?.('error', 'Could not reach the relay server.');
    });
  }
  send(message: Outgoing) {
    const text = JSON.stringify(message);
    if (this.status === 'online') this.socket.send(text);
    else if (this.status === 'connecting' && this.queue.length < 20) this.queue.push(text);
  }
  close() {
    this.status = 'offline';
    this.socket.close();
  }
}
