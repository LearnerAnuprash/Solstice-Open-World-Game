import { Progression } from '../game/Progression.js';
import { normalizeAppearance, DEFAULT_APPEARANCE } from './Appearance.js';
import type { SaveData } from './types.js';
import { DEFAULT_AIM_SENSITIVITY, DEFAULT_SENSITIVITY } from './Input.js';
import { ECONOMY, parseLoadout } from '../../shared/protocol.js';

/** Settings kept on this device even when progress lives on the server. */
const SETTINGS = [
  'quality',
  'atmosphere',
  'sound',
  'voice',
  'sensitivity',
  'aimSensitivity',
] as const;
const within = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const KEY = 'solstice.save.v1';
/** Storage can be disabled by the browser; that must never prevent playing. */
export class SaveStore {
  data: SaveData;
  /**
   * Online, progress lives on the server and is saved only at home; this device keeps
   * just the settings (graphics, atmosphere, sound, voices).
   */
  online = false;
  constructor() {
    this.data = {
      bestTime: null,
      distance: 0,
      quality: 'high',
      atmosphere: 'sunset',
      sound: true,
      appearance: { ...DEFAULT_APPEARANCE },
      xp: 0,
      cash: ECONOMY.startCash,
      missions: [],
      voice: 'speech',
      sensitivity: DEFAULT_SENSITIVITY,
      aimSensitivity: DEFAULT_AIM_SENSITIVITY,
      weapons: [],
      ammo: [],
      playerName: `PLAYER-${Math.floor(Math.random() * 9000 + 1000)}`,
      netServer: 'ws://localhost:8787',
      netRoom: 'bay-city',
    };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (saved && typeof saved === 'object') {
        this.data.appearance = normalizeAppearance(saved.appearance);
        this.data.xp = new Progression(saved.xp).xp;
        if (Number.isFinite(saved.bestTime) && saved.bestTime > 0)
          this.data.bestTime = saved.bestTime;
        if (Number.isFinite(saved.distance) && saved.distance >= 0)
          this.data.distance = saved.distance;
        if (['low', 'medium', 'high'].includes(saved.quality)) this.data.quality = saved.quality;
        if (['sunset', 'day', 'night'].includes(saved.atmosphere))
          this.data.atmosphere = saved.atmosphere;
        if (typeof saved.sound === 'boolean') this.data.sound = saved.sound;
        if (Number.isFinite(saved.cash) && saved.cash >= 0)
          this.data.cash = Math.min(1e9, Math.floor(saved.cash));
        if (Array.isArray(saved.missions))
          this.data.missions = saved.missions
            .filter((id: unknown) => typeof id === 'string')
            .slice(0, 50);
        if (['speech', 'babble', 'off'].includes(saved.voice)) this.data.voice = saved.voice;
        if (within(saved.sensitivity, 0.1, 2)) this.data.sensitivity = saved.sensitivity;
        if (within(saved.aimSensitivity, 0.2, 1)) this.data.aimSensitivity = saved.aimSensitivity;
        Object.assign(this.data, parseLoadout(saved.weapons, saved.ammo));
        if (typeof saved.playerName === 'string' && saved.playerName.trim())
          this.data.playerName = saved.playerName.slice(0, 16);
        if (typeof saved.netServer === 'string' && /^wss?:\/\//.test(saved.netServer))
          this.data.netServer = saved.netServer.slice(0, 200);
        if (typeof saved.netRoom === 'string' && /^[a-z0-9-]{1,32}$/i.test(saved.netRoom))
          this.data.netRoom = saved.netRoom;
      }
    } catch {
      /* Use defaults when storage is unavailable or malformed. */
    }
  }
  write(patch: Partial<SaveData>) {
    Object.assign(this.data, patch);
    this.data.xp = new Progression(this.data.xp).xp;
    this.data.appearance = normalizeAppearance(this.data.appearance);
    try {
      if (this.online) {
        const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
        for (const key of SETTINGS) stored[key] = this.data[key];
        localStorage.setItem(KEY, JSON.stringify(stored));
      } else localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* Private browsing may disable storage. */
    }
  }
}
