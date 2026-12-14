import type { Appearance } from '../core/Appearance.js';
import type { VehicleKind } from '../entities/VehicleTypes.js';

/** Bump when messages change shape; peers ignore other versions. */
export const PROTOCOL_VERSION = 1;

export interface PlayerSnapshot {
  x: number;
  y: number;
  z: number;
  angle: number;
  speed: number;
  /** Present while driving. */
  vehicle?: { kind: VehicleKind; color: number };
  weapon: number;
  aiming: boolean;
  dead: boolean;
  health: number;
  wanted: number;
}

/**
 * Everything peers exchange. The relay stamps `id` with the sender's connection id, so
 * a client cannot speak for another player.
 */
export type NetMessage =
  | { type: 'hello'; id: string; v: number; name: string; appearance: Appearance }
  | ({ type: 'state'; id: string; t: number } & PlayerSnapshot)
  | { type: 'shot'; id: string; from: [number, number, number]; to: [number, number, number] }
  | { type: 'hit'; id: string; target: string; damage: number }
  | { type: 'event'; id: string; text: string }
  | { type: 'bye'; id: string };

const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
const triple = (value: unknown) =>
  Array.isArray(value) && value.length === 3 && value.every(number);

/** Validate untrusted input from the network before the game touches it. */
export function parseMessage(raw: unknown): NetMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.id !== 'string' || m.id.length > 64) return null;
  switch (m.type) {
    case 'hello':
      return m.v === PROTOCOL_VERSION &&
        typeof m.name === 'string' &&
        m.appearance &&
        typeof m.appearance === 'object'
        ? (m as unknown as NetMessage)
        : null;
    case 'state':
      return ['t', 'x', 'y', 'z', 'angle', 'speed', 'weapon', 'health', 'wanted'].every((key) =>
        number(m[key]),
      )
        ? (m as unknown as NetMessage)
        : null;
    case 'shot':
      return triple(m.from) && triple(m.to) ? (m as unknown as NetMessage) : null;
    case 'hit':
      return typeof m.target === 'string' &&
        number(m.damage) &&
        (m.damage as number) >= 0 &&
        (m.damage as number) <= 250
        ? (m as unknown as NetMessage)
        : null;
    case 'event':
      return typeof m.text === 'string' && m.text.length <= 140
        ? (m as unknown as NetMessage)
        : null;
    case 'bye':
      return m as unknown as NetMessage;
    default:
      return null;
  }
}
