/**
 * Messages between the game client and the Solstice server. Shared by both sides and
 * free of imports, so Node and Vite load it unchanged. Everything that arrives from the
 * network is validated with the parsers at the bottom before use.
 */
export const PROTOCOL_VERSION = 2;

/** Limits both sides enforce. */
export const LIMITS = Object.freeze({
  name: 16,
  chat: 200,
  /** Chat messages per window, and the window in milliseconds. */
  chatBurst: 5,
  chatWindow: 8000,
  worldCapacity: 16,
  crewSize: 4,
  /** Voice connects inside `voiceRange` and drops beyond `voiceDrop` (meters). */
  voiceRange: 45,
  voiceDrop: 55,
  maxPayment: 10000,
});

export interface Appearance {
  body: string;
  complexion: string;
  hair: string;
  hairColor: string;
  beard: boolean;
}

/** What a player's client reports about itself, about 12 times a second. */
export interface PlayerState {
  x: number;
  y: number;
  z: number;
  angle: number;
  speed: number;
  weapon: number;
  aiming: boolean;
  dead: boolean;
  health: number;
  wanted: number;
  /** Present while driving. */
  vehicle?: { kind: string; color: number };
  /** A looping emote: dance, sit, talk. */
  emote?: string;
}

/** Saved progress. The server stores it only when the player saves at home. */
export interface Progress {
  cash: number;
  xp: number;
  missions: string[];
  bestTime: number | null;
  distance: number;
  /** The car parked in the player's driveway. */
  car: { kind: string; color: number };
  stats: { coop: number; races: number; kills: number };
}

export interface PlayerInfo {
  id: string;
  name: string;
  appearance: Appearance;
  home: number;
  passive: boolean;
  voice: boolean;
}

export interface HomeInfo {
  plot: number;
  owner: string | null;
  name: string | null;
}

export interface ChatLine {
  from: string | null;
  name: string;
  text: string;
  channel: 'all' | 'crew' | 'whisper' | 'system';
  at: number;
  to?: string;
}

export interface CrewInfo {
  id: string;
  leader: string;
  members: { id: string; name: string }[];
}

export interface CoopState {
  id: string;
  title: string;
  objective: string;
  /** Where the crew should head; absent when there is no single place. */
  target?: { x: number; z: number; radius: number };
  /** Every checkpoint left, for the map. */
  route?: { x: number; z: number }[];
  progress: string;
  remaining: number;
  /** For races: who is ahead. */
  standings?: { name: string; checkpoint: number; finished: boolean }[];
}

export interface CoopJob {
  id: string;
  title: string;
  description: string;
  reward: number;
  xp: number;
  minutes: number;
}

export type ServerMessage =
  | {
      type: 'welcome';
      v: number;
      id: string;
      world: string;
      you: PlayerInfo;
      progress: Progress;
      savedAt: number | null;
      players: PlayerInfo[];
      homes: HomeInfo[];
      chat: ChatLine[];
      jobs: CoopJob[];
      ice: { urls: string | string[]; username?: string; credential?: string }[];
    }
  | { type: 'join'; player: PlayerInfo }
  | { type: 'leave'; id: string }
  | { type: 'player'; player: PlayerInfo }
  | ({ type: 'state'; id: string } & PlayerState)
  | { type: 'shot'; id: string; from: number[]; to: number[] }
  | { type: 'hit'; id: string; damage: number }
  | { type: 'emote'; id: string; emote: string }
  | { type: 'homes'; homes: HomeInfo[] }
  | { type: 'chat'; line: ChatLine }
  | { type: 'voice-peers'; peers: string[] }
  | { type: 'rtc'; from: string; data: RtcSignal }
  | { type: 'crew'; crew: CrewInfo | null }
  | { type: 'invite'; from: string; name: string }
  | { type: 'coop'; mission: CoopState | null }
  | { type: 'coop-result'; title: string; passed: boolean; detail: string }
  | { type: 'reward'; cash: number; xp: number; reason: string }
  | { type: 'saved'; at: number }
  | { type: 'save-denied'; reason: string }
  | { type: 'evict'; x: number; z: number }
  | { type: 'notice'; text: string }
  | { type: 'error'; reason: string };

export type RtcSignal =
  | { kind: 'offer' | 'answer'; sdp: string }
  | { kind: 'ice'; candidate: string; mid: string | null; index: number | null };

export type ClientMessage =
  | ({ type: 'state' } & PlayerState)
  | { type: 'shot'; from: number[]; to: number[] }
  | { type: 'hit'; target: string; damage: number }
  | { type: 'emote'; emote: string }
  | { type: 'chat'; text: string; channel: 'all' | 'crew' | 'whisper'; to?: string }
  | { type: 'voice'; enabled: boolean }
  | { type: 'rtc'; to: string; data: RtcSignal }
  | { type: 'save'; progress: Progress; appearance: Appearance }
  | { type: 'invite'; to: string }
  | { type: 'crew-accept'; from: string }
  | { type: 'crew-leave' }
  | { type: 'coop-start'; job: string }
  | { type: 'coop-quit' }
  | { type: 'coop-kill'; creature: string }
  | { type: 'pay'; to: string; amount: number }
  | { type: 'passive'; on: boolean }
  | { type: 'event'; text: string };

// ----- validation ---------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
export const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const vec3 = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(finite);

/** Letters, digits, spaces and a little punctuation; trimmed and capped. */
export function cleanName(name: unknown): string {
  if (typeof name !== 'string') return '';
  return name
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N} _.-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LIMITS.name);
}

/** Printable text only: control characters and angle brackets are removed. */
export function cleanText(text: unknown, max: number = LIMITS.chat): string {
  if (typeof text !== 'string') return '';
  return text
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮<>]/g, '')
    .trim()
    .slice(0, max);
}

const APPEARANCE_VALUES = {
  body: ['male', 'female'],
  complexion: ['light', 'dark'],
  hair: ['parted', 'buzz', 'long', 'buns', 'bald'],
  hairColor: ['brown', 'black', 'blonde', 'auburn'],
};
export function parseAppearance(v: unknown): Appearance | null {
  if (!isObj(v)) return null;
  for (const [key, allowed] of Object.entries(APPEARANCE_VALUES))
    if (!allowed.includes(v[key] as string)) return null;
  if (typeof v.beard !== 'boolean') return null;
  return {
    body: v.body as string,
    complexion: v.complexion as string,
    hair: v.hair as string,
    hairColor: v.hairColor as string,
    beard: v.beard,
  };
}

export function parseState(m: Obj): PlayerState | null {
  for (const key of ['x', 'y', 'z', 'angle', 'speed', 'weapon', 'health', 'wanted'])
    if (!finite(m[key])) return null;
  if (typeof m.aiming !== 'boolean' || typeof m.dead !== 'boolean') return null;
  const state: PlayerState = {
    x: m.x as number,
    y: m.y as number,
    z: m.z as number,
    angle: m.angle as number,
    speed: Math.max(-150, Math.min(150, m.speed as number)),
    weapon: Math.max(0, Math.min(16, Math.floor(m.weapon as number))),
    aiming: m.aiming,
    dead: m.dead,
    health: Math.max(0, Math.min(200, m.health as number)),
    wanted: Math.max(0, Math.min(5, Math.floor(m.wanted as number))),
  };
  if (isObj(m.vehicle) && str(m.vehicle.kind, 24) && finite(m.vehicle.color))
    state.vehicle = { kind: m.vehicle.kind, color: (m.vehicle.color as number) & 0xffffff };
  if (str(m.emote, 24) && /^[a-z]+$/.test(m.emote)) state.emote = m.emote;
  return state;
}

export function parseProgress(v: unknown): Progress | null {
  if (!isObj(v)) return null;
  if (!finite(v.cash) || !finite(v.xp) || !finite(v.distance)) return null;
  if (!Array.isArray(v.missions)) return null;
  const car = isObj(v.car) ? v.car : {};
  const stats = isObj(v.stats) ? v.stats : {};
  const count = (n: unknown) => (finite(n) ? Math.max(0, Math.min(1e6, Math.floor(n))) : 0);
  return {
    cash: Math.max(0, Math.min(1e9, Math.floor(v.cash))),
    xp: Math.max(0, Math.min(1e7, Math.floor(v.xp))),
    missions: v.missions
      .filter((id): id is string => str(id, 32) && /^[a-z0-9-]+$/.test(id))
      .slice(0, 50),
    bestTime: finite(v.bestTime) && v.bestTime > 0 ? v.bestTime : null,
    distance: Math.max(0, Math.min(1e9, v.distance)),
    car: {
      kind: str(car.kind, 24) && /^[a-z0-9]+$/.test(car.kind) ? car.kind : 'sports',
      color: finite(car.color) ? car.color & 0xffffff : 0x7ac9bb,
    },
    stats: { coop: count(stats.coop), races: count(stats.races), kills: count(stats.kills) },
  };
}

function parseSignal(v: unknown): RtcSignal | null {
  if (!isObj(v)) return null;
  if ((v.kind === 'offer' || v.kind === 'answer') && str(v.sdp, 12000))
    return { kind: v.kind, sdp: v.sdp };
  if (v.kind === 'ice' && str(v.candidate, 1000))
    return {
      kind: 'ice',
      candidate: v.candidate,
      mid: str(v.mid, 64) ? v.mid : null,
      index: finite(v.index) ? v.index : null,
    };
  return null;
}

/** Validate a message from a client. Returns null for anything malformed. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null;
  const m = raw;
  switch (m.type) {
    case 'state': {
      const state = parseState(m);
      return state ? { type: 'state', ...state } : null;
    }
    case 'shot':
      return vec3(m.from) && vec3(m.to)
        ? { type: 'shot', from: m.from as number[], to: m.to as number[] }
        : null;
    case 'hit':
      return str(m.target, 64) && finite(m.damage)
        ? { type: 'hit', target: m.target, damage: Math.max(0, Math.min(250, m.damage)) }
        : null;
    case 'emote':
      return str(m.emote, 24) && /^[a-z]*$/.test(m.emote)
        ? { type: 'emote', emote: m.emote }
        : null;
    case 'chat': {
      const channel = m.channel === 'crew' || m.channel === 'whisper' ? m.channel : 'all';
      const text = cleanText(m.text);
      if (!text) return null;
      return channel === 'whisper'
        ? str(m.to, 64)
          ? { type: 'chat', text, channel, to: m.to }
          : null
        : { type: 'chat', text, channel };
    }
    case 'voice':
      return typeof m.enabled === 'boolean' ? { type: 'voice', enabled: m.enabled } : null;
    case 'rtc': {
      const data = parseSignal(m.data);
      return data && str(m.to, 64) ? { type: 'rtc', to: m.to, data } : null;
    }
    case 'save': {
      const progress = parseProgress(m.progress);
      const appearance = parseAppearance(m.appearance);
      return progress && appearance ? { type: 'save', progress, appearance } : null;
    }
    case 'invite':
      return str(m.to, 64) ? { type: 'invite', to: m.to } : null;
    case 'crew-accept':
      return str(m.from, 64) ? { type: 'crew-accept', from: m.from } : null;
    case 'crew-leave':
      return { type: 'crew-leave' };
    case 'coop-start':
      return str(m.job, 32) ? { type: 'coop-start', job: m.job } : null;
    case 'coop-quit':
      return { type: 'coop-quit' };
    case 'coop-kill':
      return str(m.creature, 24) ? { type: 'coop-kill', creature: m.creature } : null;
    case 'pay':
      return str(m.to, 64) && finite(m.amount) && m.amount >= 1
        ? { type: 'pay', to: m.to, amount: Math.min(LIMITS.maxPayment, Math.floor(m.amount)) }
        : null;
    case 'passive':
      return typeof m.on === 'boolean' ? { type: 'passive', on: m.on } : null;
    case 'event': {
      const text = cleanText(m.text, 140);
      return text ? { type: 'event', text } : null;
    }
    default:
      return null;
  }
}

/** Light validation of server messages: the server is trusted, but not its transport. */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null;
  if (raw.type === 'state') {
    const state = parseState(raw);
    return state && str(raw.id, 64) ? { type: 'state', id: raw.id, ...state } : null;
  }
  return raw as unknown as ServerMessage;
}
