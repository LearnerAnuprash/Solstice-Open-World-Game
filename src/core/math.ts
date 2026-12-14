import type { Position2D } from './types.js';
/** Deterministic generation keeps the city identical between sessions. */
export function seededRandom(seed = 187) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));
export const damp = (a: number, b: number, rate: number, dt: number) =>
  a + (b - a) * (1 - Math.exp(-rate * dt));
export const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const distance2D = (a: Position2D, b: Position2D) => Math.hypot(a.x - b.x, a.z - b.z);
export const forward = (angle: number) => ({ x: -Math.sin(angle), z: -Math.cos(angle) });
