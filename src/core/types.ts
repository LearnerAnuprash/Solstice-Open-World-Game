import type { Appearance } from './Appearance.js';
export interface Position2D {
  x: number;
  z: number;
}
export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Optional vertical extent; colliders without one block every height. */
  minY?: number;
  maxY?: number;
}
export interface CityBlock extends Position2D {
  park: boolean;
}
export interface Building extends Position2D {
  width: number;
  depth: number;
  height: number;
  kind?: 'tower' | 'house' | 'bank' | 'school' | 'hospital' | 'store' | 'apartment' | 'police';
  /** Enterable buildings are hollow: their walls are listed as solids instead. */
  hollow?: boolean;
  /** Top of a roof that can be stood on: sight lines stop there, not a margin above it. */
  roof?: number;
}
/** An axis-aligned solid used by bullets, cameras and line-of-sight checks. */
export interface Solid {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  enabled?: boolean;
}
export type Quality = 'low' | 'medium' | 'high';
export type Atmosphere = 'sunset' | 'night' | 'day';
export type Action =
  | 'interact'
  | 'camera'
  | 'map'
  | 'mapClose'
  | 'pause'
  | 'horn'
  | 'jump'
  | 'dodge'
  | 'reload'
  | 'weapon1'
  | 'weapon2'
  | 'weapon3'
  | 'weapon4'
  | 'weapon5'
  | 'weapon6'
  | 'weapon7'
  | 'weapon8'
  | 'weapon9'
  | 'weaponNext'
  | 'weaponPrevious'
  | 'accept'
  | 'chat'
  | 'players'
  | 'jobs'
  | 'emote'
  | 'passenger'
  /** K: the camera, at the fair. */
  | 'photo'
  /** B: the sword (or the bow) onto the back, and into the hand again. */
  | 'sling'
  /** F, with nothing that shoots in hand: take hold of someone, and throw them. */
  | 'grab'
  /** Z: a kick. */
  | 'kick'
  /** T: the next way of using a sword, or in a taxi, fares on and off. */
  | 'style';
export interface Controls {
  throttle: number;
  steer: number;
  boost: boolean;
  brake: boolean;
  /** Aircraft: slip sideways without turning, 1 to the left. */
  slide?: number;
  /** Aircraft: nobody is flying it any more. */
  idle?: boolean;
}
export interface SaveData {
  bestTime: number | null;
  distance: number;
  quality: Quality;
  /** The solo clock: the game hour (0 up to 24). Online the world keeps its own. */
  hour: number;
  sound: boolean;
  appearance: Appearance;
  xp: number;
  cash: number;
  /** Ids of finished story missions. */
  missions: string[];
  voice: 'speech' | 'babble' | 'off';
  /** Voice chat online: an open microphone unless the player chose otherwise. */
  voiceChat: 'open' | 'push' | 'listen' | 'off';
  /** Mouse look speed, and the share of it kept while aiming. */
  sensitivity: number;
  aimSensitivity: number;
  /** Weapons bought at the gun shops and the rounds carried for each slot. */
  weapons: number[];
  ammo: number[];
  /** Outfits bought at the clothes shop; the starter outfits are everyone's. */
  outfits: string[];
  /** The house bought in Solstice Heights (a lot id in shared/homes.ts), solo. */
  home: string | null;
  /** The horse bought in solo play (see shared/horses.ts). */
  horse: string | null;
  playerName: string;
  netServer: string;
  netRoom: string;
}
