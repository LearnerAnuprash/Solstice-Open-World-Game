/**
 * Messages between the game client and the Solstice server. Shared by both sides and
 * free of imports, so Node and Vite load it unchanged. Everything that arrives from the
 * network is validated with the parsers at the bottom before use.
 */
import { inFair, parseFairPose, parsePhoto, type FairPose, type Photo } from './fair.ts';
import type { DuelState, FighterState } from './duel.ts';
import { teamName } from './teams.ts';

export const PROTOCOL_VERSION = 17;

/** Money rules both sides keep. */
export const ECONOMY = Object.freeze({
  /** What a new player starts with. */
  startCash: 500,
  /** The most one bank job pays. */
  bankTake: 3000,
});
/**
 * Gun shop prices by weapon slot (0: not for sale), and the most rounds, loaded and
 * spare, a player can carry for each. Slot 9 is the bare fists, 10 the bow. A gun is sold
 * empty: its ammunition is priced by the magazine in src/game/Weapons.ts.
 */
export const WEAPON_PRICES: readonly number[] = Object.freeze([
  100, 400, 2200, 1500, 1200, 3500, 6000, 0, 0, 0, 600,
]);
export const MAX_ROUNDS: readonly number[] = Object.freeze([
  0, 132, 390, 70, 440, 45, 9, 0, 0, 0, 40,
]);

/** Limits both sides enforce. */
export const LIMITS = Object.freeze({
  name: 16,
  chat: 200,
  /** Chat messages per window, and the window in milliseconds. */
  chatBurst: 5,
  chatWindow: 8000,
  worldCapacity: 16,
  crewSize: 4,
  /**
   * Voice connects inside `voiceRange` and drops beyond `voiceDrop` (meters). A crew hears
   * each other at any distance.
   */
  voiceRange: 45,
  voiceDrop: 55,
  maxPayment: 10000,
  /** Shared cars: per player (the ones they last drove) and per world. */
  carsPerPlayer: 3,
  worldCars: 40,
  /** How close (m) a player has to be to get into a car. */
  carReach: 9,
  /**
   * The street crowd: every client walks the same people on the same clock. After those on
   * the streets come the drivers of the traffic.
   */
  pedestrians: 480 + 44,
  /** Police and pedestrian news only reaches players this close (m). */
  newsRange: 450,
  /** Police in one snapshot: cruisers and officers. */
  copCars: 14,
  copOfficers: 24,
  /** How many entries POLICE_KINDS and OFFICER_KITS have (this file imports nothing). */
  copKinds: 7,
  copKits: 5,
  /** Hits on creatures and gunmen a player can land in a second. */
  creatureHits: 25,
  /** People in one player's fights at once, in a `brawl` message. */
  brawlers: 12,
  /** How close (m) a dropped pistol or some cash has to be to pick it up. */
  pickupReach: 2.4,
});

/** Where every player starts, online and solo: by the car on Ocean Drive. */
/** Ids from here on are cars parked at the kerb; below are traffic and the city's own. */
export const KERB_CARS_FROM = 1000;
export const SPAWN = Object.freeze({ x: -555, z: 215, angle: 0 });
/** Where people arrive, either side of the car there: a step apart, so nobody stands in another. */
export const ARRIVALS: readonly { x: number; z: number }[] = Object.freeze(
  [0, 1.6, -1.6, 3.2, -3.2, 4.8, -4.8, 6.4, -6.4, 8, -8].flatMap((dz) =>
    [-3, 3].map((dx) => Object.freeze({ x: SPAWN.x + dx, z: SPAWN.z + dz })),
  ),
);

/**
 * The world clock. A day of 24 game hours passes in 48 real minutes (a game minute every
 * two real seconds). The sun is up 65% of it, from `sunrise` to `sunset` (dawn and dusk
 * included), and it is night for the other 35%.
 */
export const DAY = Object.freeze({
  seconds: 48 * 60,
  sunrise: 5.2,
  sunset: 20.8,
});
/** The game hour (0 up to 24) on a clock that read `start` hours when `seconds` was 0. */
export function hourAt(start: number, seconds: number) {
  const hour = (start + (seconds / DAY.seconds) * 24) % 24;
  return hour < 0 ? hour + 24 : hour;
}

/** Passenger seats besides the driver's. */
/** Kinds that fly: they are tilted by their pilots, not by the ground. */
export const flies = (kind: string) =>
  kind === 'helicopter' || kind === 'plane' || kind === 'policeheli' || kind === 'policejet';
/** A tank: on tracks, with a gun that points where its driver looks. */
export const armored = (kind: string) => kind === 'panzer';
export const twoWheeled = (kind: string) => kind === 'motorcycle' || kind === 'policebike';
export const passengerSeats = (kind: string) =>
  twoWheeled(kind) || armored(kind) || kind === 'horse' ? 1 : 3;

export interface Appearance {
  body: string;
  complexion: string;
  hair: string;
  hairColor: string;
  beard: boolean;
  /** An outfit id from shared/outfits.ts. */
  outfit: string;
}
/** What a profile saved before outfits existed wears (shared/outfits.ts DEFAULT_OUTFIT). */
export const LEGACY_OUTFIT = 'tunic';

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
  /** Present while driving: the shared car's id, model and paint. */
  vehicle?: { id: string; kind: string; color: number };
  /** Present while riding as a passenger: the car's id. */
  ride?: string;
  /**
   * On a bike's pillion with a gun: where it points (radians), round from the bike's
   * heading (positive to the left) and up from level.
   */
  aim?: { yaw: number; pitch: number };
  /** A looping emote: dance, sit, talk. */
  emote?: string;
  /** The police after this player, a few times a second while wanted. */
  cops?: CopSnapshot;
  /** Up a tree. */
  climb?: ClimbPose;
  /** Falling a long way, or under a parachute. */
  dive?: DivePose;
  /**
   * A melee blow or dodge roll in progress: the move's name, a count that tells two alike
   * apart, and how far into its clip it is (s).
   */
  move?: { name: string; n: number; at: number };
  /** The guard up against blows. */
  guard?: boolean;
  /** In a fighting stance, with a blade or fists. */
  ready?: boolean;
  /** What is slung on their back: a sword's or the bow's slot in WEAPONS. */
  back?: number;
  /** How far the bow in hand is drawn, 0 to 1. */
  draw?: number;
  /** Getting into or out of a car, or thrown to the ground. */
  scene?: ScenePose;
  /** Flying: how the aircraft they pilot is tilted. */
  air?: Attitude;
  /** Working the drill at the bank's vault. */
  drill?: boolean;
  /** At the fair: on a ride, or with something in their hand (see shared/fair.ts). */
  fair?: FairPose;
  /** The sender's clock (seconds) when this was taken, so others can replay it smoothly. */
  t?: number;
}

/** A player falling through the air, and how the body lies (radians). */
export interface DivePose {
  /** The parachute: 0 packed (free fall) to 1 open. */
  open: number;
  pitch: number;
  roll: number;
}

/**
 * A player up a tree or a ladder: sitting on a branch or holding on, how the body is tipped
 * (radians), how high the feet are above the ground, and the pace of the hands (m/s,
 * negative going down). `ladder` marks a ladder, climbed upright.
 */
export interface ClimbPose {
  perch: boolean;
  pitch: number;
  roll: number;
  height: number;
  rate: number;
  ladder?: boolean;
}

/**
 * Flat numbers to keep snapshots small. `cars`: x, y, z, angle, speed, kind per vehicle
 * (its place in POLICE_KINDS). `officers`: x, y, z, angle, speed, mode (0 walking, 1 aiming,
 * 2 down), kit per officer (their place in OFFICER_KITS).
 */
export interface CopSnapshot {
  cars: number[];
  officers: number[];
  /** Where each tank among the cars points its gun, in their order: yaw and pitch. */
  guns?: number[];
}

/** How an aircraft is tilted (radians) and how fast its engine turns (0 to 1). */
export interface Attitude {
  pitch: number;
  roll: number;
  power: number;
}
export interface CarPose {
  x: number;
  y: number;
  z: number;
  angle: number;
  /** An aircraft in the air. */
  air?: Attitude;
}
/** A car everyone in the world sees: parked where it was left, or driven by someone. */
export interface CarInfo extends CarPose {
  id: string;
  kind: string;
  color: number;
  driver: string | null;
  passengers: string[];
  /** Placed by a crew mission; it goes away when the mission ends. */
  mission?: boolean;
  /**
   * The id of the street car it was taken from (traffic and parked cars are the same in
   * every player's city): other players remove their own copy so it is not seen twice.
   */
  source?: number;
}

/**
 * Clips a player can be seen held in: getting into a car, dragging someone out of it,
 * tumbling along the road, getting up. The index goes over the wire.
 */
export const SCENE_CLIPS = [
  'Idle_Loop',
  'Death01',
  'Roll',
  'Sitting_Enter',
  'Sitting_Exit',
  'Push_Loop',
  'Interact',
  'PickUp_Table',
  'Fixing_Kneeling',
] as const;
export const sceneClip = (name: string) =>
  Math.max(0, (SCENE_CLIPS as readonly string[]).indexOf(name));
/** A scripted moment: which clip, at what time of it, and how far head over heels. */
export interface ScenePose {
  clip: number;
  at: number;
  pitch: number;
  /** Turned over about the length of the body: rolling out of a car. */
  roll?: number;
}

/** Things that happen to the shared street crowd. */
export type PedEvent =
  /** Someone was hurt; `fling` is how fast a car (or a blast) that threw them was going. */
  | { kind: 'hit'; i: number; damage: number; dx: number; dz: number; fling?: number }
  /** A driver was dragged out of the seat at (x, y, z), to (tx, tz) beside the car. */
  | {
      kind: 'eject';
      i: number;
      x: number;
      y: number;
      z: number;
      tx: number;
      tz: number;
      angle: number;
    }
  | { kind: 'scare'; x: number; z: number; radius: number; time: number }
  | { kind: 'talk'; i: number; time: number };

/** Cash or a pistol lying on the ground, the same one for everybody. */
export interface Drop {
  id: number;
  kind: 'cash' | 'gun';
  x: number;
  /** About how high it lies; the game sets it on the floor there. */
  y: number;
  z: number;
  /** Dollars, or rounds in the pistol. */
  amount: number;
}
/** What the pistol of a guard, an officer or anyone else has left in it. */
export const DROPPED_ROUNDS = 12;

/**
 * Solstice Bank as everyone in the world sees it: how far the vault's lock is drilled and by
 * whom, whether it stands open, and which stacks are gone (a bit for each).
 */
export interface BankView {
  /** A crew is robbing it right now. */
  heist: boolean;
  drill: number;
  driller: string | null;
  open: boolean;
  alarm: boolean;
  taken: number;
}
/** Stacks of cash in the vault. */
export const VAULT_STACKS = 6;

/** Saved progress: the game saves it to the account by itself as it changes. */
export interface Progress {
  cash: number;
  xp: number;
  missions: string[];
  bestTime: number | null;
  distance: number;
  /** Unused since homes were taken out; kept so older saves still read. */
  car: { kind: string; color: number };
  stats: { coop: number; races: number; kills: number };
  /** Weapons bought at the gun shops (slots), and the rounds carried for each slot. */
  weapons: number[];
  ammo: number[];
  /** Outfits bought at the clothes shop (ids); the starter outfits are everyone's. */
  outfits: string[];
}

export interface PlayerInfo {
  id: string;
  name: string;
  appearance: Appearance;
  passive: boolean;
  voice: boolean;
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
  /** `tour`: the missions this member has behind them in their current round. */
  members: { id: string; name: string; tour: string[] }[];
  /** Once registered: its name, missions passed under it, and how many in a row. */
  team: { name: string; done: number; chain: number } | null;
}

/** An armored truck on a loop: where it is follows from the shared world clock. */
export interface TruckState {
  /** The loop as flat x, z pairs. */
  route: number[];
  /** Distance along the loop at clock time `at`, and meters per second since. */
  s: number;
  at: number;
  speed: number;
  stopped: boolean;
  /** A road with an end, rather than a loop. */
  open?: boolean;
  /** What it looks like, when it is not the armored truck. */
  kind?: string;
}

/** A place in a crew mission. */
export interface MissionMark {
  x: number;
  z: number;
  /** Its height, for a roof or a gate in the air. */
  y?: number;
  radius: number;
  label?: string;
  /** Taken, or finished with. */
  done?: boolean;
  /** Hold E here. */
  use?: boolean;
  /** Fly or drive through it. */
  gate?: boolean;
  /** What stands there. */
  prop?:
    | 'case'
    | 'crate'
    | 'flask'
    | 'machine'
    | 'panel'
    | 'rifle'
    | 'papers'
    | 'recorder'
    | 'podium'
    | 'lantern'
    | 'wreck'
    | 'solvent'
    | 'acid'
    | 'fuel'
    | 'evidence'
    | 'chocks'
    | 'pump'
    | 'hatch'
    | 'transformer'
    | 'radio'
    | 'valve'
    | 'cashbox';
}
/** A crew mission in progress, as each member sees it. */
export interface CoopState {
  id: string;
  title: string;
  objective: string;
  /** Index into `phases`. */
  phase: number;
  phases: string[];
  /** Where the crew should head; absent when there is no single place. */
  target?: { x: number; z: number; radius: number };
  progress: string;
  /**
   * The mission is being given out (see shared/briefings.ts): from when on the world clock,
   * for how many seconds, and who has seen enough. It begins once that is over.
   */
  brief?: { at: number; seconds: number; skipped: string[] };
  /** 0–1 for holds and pressure. */
  bar?: number;
  remaining: number;
  /** Raise every member's wanted level to at least this when the phase starts. */
  alarm?: number;
  /** The mission's getaway car. */
  car?: string;
  truck?: TruckState;
  /** Who carries the loot, and where it lies when nobody does. */
  carrier?: string | null;
  loot?: { x: number; z: number } | null;
  /** Places that matter now: to stand on, to work at, to fly through. */
  marks?: MissionMark[];
  /** What the mission has put somewhere for as long as it lasts. */
  scenery?: MissionMark[];
  /** The city's power is out. */
  dark?: boolean;
  /** The crew's aircraft has a spray boom on it; `on` while it is spraying. */
  spray?: 'fitted' | 'on';
  /** What only this member knows, for them to pass on. */
  tell?: string;
  /** What is being said on the radio; a new `id` is a new line. */
  radio?: { id: string; who: string; text: string };
  /** Something to keep an eye on, 0 to 1: `good` if more of it is better. */
  meter?: { label: string; value: number; good?: boolean };
  /** Radar sees whatever flies higher than this (m). */
  ceiling?: number;
  /** A gun everyone in the crew has for as long as this lasts (its slot in WEAPONS). */
  lend?: number;
  /** Who the carrier is bringing along, when it is a person. */
  guest?: string;
  /** Someone held at a place until the crew has cleared it. */
  captive?: { name: string; x: number; z: number; angle: number };
  /** Creatures keep coming around this place. */
  siege?: { x: number; z: number; radius: number };
  /** A race: the grid, the countdown and who is where (see shared/race.ts for the course). */
  race?: RaceState;
  /** A sword fight: the round, the rule and the score (see shared/duel.ts). */
  duel?: DuelState;
}

/** One driver in a race, the leader first. */
export interface RacerState {
  id: string;
  name: string;
  /** Which place on the grid they start from (0 is the front row). */
  slot: number;
  /** Gates passed, and the way they took through the split. */
  passed: number;
  route: string | null;
  /** How much of the race is behind them, 0 to 1. */
  progress: number;
  /** Seconds from the start to the line, once over it. */
  time: number | null;
  /** Down, gone or out of their car's race. */
  out: boolean;
}
export interface RaceState {
  /** When the lights go green, on the world clock. */
  go: number;
  /** What the winner takes. */
  purse: number;
  racers: RacerState[];
  /** When the race is called off for those still driving, on the world clock. */
  closes: number;
}

/** Position on a closed loop of points, `s` meters from the first. */
export function alongLoop(route: number[], s: number): { x: number; z: number; angle: number } {
  const points = route.length / 2;
  let total = 0;
  const lengths: number[] = [];
  for (let i = 0; i < points; i++) {
    const j = (i + 1) % points;
    const length = Math.hypot(route[j * 2] - route[i * 2], route[j * 2 + 1] - route[i * 2 + 1]);
    lengths.push(length);
    total += length;
  }
  let left = ((s % total) + total) % total;
  for (let i = 0; i < points; i++) {
    if (left <= lengths[i] || i === points - 1) {
      const j = (i + 1) % points;
      const t = lengths[i] ? Math.min(1, left / lengths[i]) : 0;
      const dx = route[j * 2] - route[i * 2],
        dz = route[j * 2 + 1] - route[i * 2 + 1];
      return {
        x: route[i * 2] + dx * t,
        z: route[i * 2 + 1] + dz * t,
        angle: Math.atan2(-dx, -dz),
      };
    }
    left -= lengths[i];
  }
  return { x: route[0], z: route[1], angle: 0 };
}

/** Meters from the first point of a road to its last. */
export function pathLength(route: readonly number[]) {
  let total = 0;
  for (let i = 2; i < route.length; i += 2)
    total += Math.hypot(route[i] - route[i - 2], route[i + 1] - route[i - 1]);
  return total;
}
/** Position on a road from its first point to its last, where it ends. */
export function alongPath(route: number[], s: number) {
  return alongLoop(route, Math.max(0, Math.min(s, pathLength(route) - 0.01)));
}
export const truckAt = (truck: TruckState, clock: number) =>
  (truck.open ? alongPath : alongLoop)(
    truck.route,
    truck.stopped ? truck.s : truck.s + truck.speed * (clock - truck.at),
  );

/** A crew mission's card and its start marker. */
export interface CrewMission {
  id: string;
  title: string;
  tagline: string;
  description: string;
  place: string;
  reward: number;
  xp: number;
  minutes: number;
  /** The fewest players who can start it. */
  crew: number;
  start: { x: number; z: number };
  /** A race in the crew's own cars: the winner takes `reward` for every driver in it. */
  race?: boolean;
  /** A sword fight between the members: the winner takes `reward` for every fighter. */
  duel?: boolean;
}

export type ServerMessage =
  | {
      type: 'welcome';
      v: number;
      id: string;
      world: string;
      you: PlayerInfo;
      /** Where they stand as they arrive. */
      at: { x: number; z: number };
      progress: Progress;
      savedAt: number | null;
      players: PlayerInfo[];
      chat: ChatLine[];
      missions: CrewMission[];
      ice: { urls: string | string[]; username?: string; credential?: string }[];
      /** Seconds since this world began: pedestrians, trucks and the time of day run on it. */
      clock: number;
      /** The game hour when `clock` was 0 (see `hourAt`). */
      day: number;
      cars: CarInfo[];
      /** Pedestrians who are hurt or down right now. */
      peds: { i: number; health: number }[];
      /** The houses of Solstice Heights that are owned, and by whom (see shared/homes.ts). */
      homes: { lot: string; owner: string }[];
      /** The horses that are owned, and by whom (see shared/horses.ts). */
      horses: { horse: string; owner: string }[];
      /** What hangs on the fair's photo wall, the newest first. */
      photos: Photo[];
      bank: BankView;
      drops: Drop[];
      /** Shop and bank staff who are dead right now (`venue:place behind the counter`). */
      staff: string[];
    }
  /** Someone bought a house: every owner again. */
  | { type: 'homes'; homes: { lot: string; owner: string }[] }
  /** Someone bought a horse: every owner again. */
  | { type: 'horses'; horses: { horse: string; owner: string }[] }
  /** Someone's picture went up on the fair's wall. */
  | { type: 'photo'; photo: Photo }
  /** Someone let off a rocket at the fair. */
  | { type: 'rocket'; x: number; z: number; seed: number }
  | { type: 'join'; player: PlayerInfo }
  | { type: 'leave'; id: string }
  | { type: 'player'; player: PlayerInfo }
  | ({ type: 'state'; id: string } & PlayerState)
  | { type: 'shot'; id: string; from: number[]; to: number[] }
  /** `throw`: they were thrown off their feet, this way (m/s). */
  | { type: 'hit'; id: string; damage: number; throw?: { x: number; z: number } }
  /** Player `id` parried this player's blow: they are open for a moment. */
  | { type: 'parry'; id: string }
  | { type: 'emote'; id: string; emote: string }
  | { type: 'chat'; line: ChatLine }
  | { type: 'voice-peers'; peers: string[] }
  | { type: 'rtc'; from: string; data: RtcSignal }
  | { type: 'crew'; crew: CrewInfo | null }
  | { type: 'invite'; from: string; name: string }
  | { type: 'coop'; mission: CoopState | null }
  | { type: 'coop-result'; title: string; passed: boolean; detail: string }
  /** A race is over: everyone in it in the order they finished. */
  | { type: 'race-result'; title: string; purse: number; racers: RacerState[] }
  /** A sword fight is over: everyone in it, the winner first. */
  | { type: 'duel-result'; title: string; purse: number; fighters: FighterState[] }
  | { type: 'reward'; cash: number; xp: number; reason: string }
  /** A crew reward kept back until this player loses the police (0 when it is settled). */
  | { type: 'held'; cash: number; reason: string }
  | { type: 'saved'; at: number }
  | { type: 'notice'; text: string }
  /** The world clock again, every few seconds, so a late welcome cannot leave it behind. */
  | { type: 'clock'; clock: number }
  | { type: 'car'; car: CarInfo }
  | { type: 'car-gone'; id: string }
  | { type: 'ped'; id: string; event: PedEvent }
  /**
   * The traffic and creatures near this player, a few times a second, as flat numbers
   * (TRAFFIC_FIELDS, CREATURE_FIELDS and GUNMAN_FIELDS per entry, in shared/npcs.ts).
   */
  | {
      type: 'npcs';
      traffic: number[];
      creatures: number[];
      gunmen: number[];
      /** The countryside's animals (WILD_FIELDS each, in shared/wildlife.ts). */
      wild: number[];
    }
  /** An animal mauled this player. */
  | { type: 'mauled'; i: number; damage: number }
  /** A creature fell; `by` landed the last blow and earns its xp. */
  | { type: 'creature-down'; i: number; by: string }
  /** A creature struck this player. */
  | { type: 'bitten'; i: number; damage: number }
  /** Gunman `i` fired at `target`; `damage` is 0 for a miss. */
  | { type: 'gunfire'; i: number; to: number[]; target: string; damage: number }
  /** A guard or a King fell, to player `by`. */
  | { type: 'gunman-down'; i: number; by: string }
  | { type: 'bank'; bank: BankView }
  | { type: 'drop'; drop: Drop }
  /** Picked up by `by`, or gone after lying there long enough. */
  | { type: 'drop-gone'; id: number; by: string | null }
  | { type: 'staff'; down: string[] }
  /** The street people player `id` is fighting (BRAWL_FIELDS per entry). */
  | { type: 'brawl'; id: string; list: number[] }
  /** Another player hurt an officer who is after this one, at (x, z). */
  /** Another player's shell on its way; `live` if it may hurt this one. */
  | { type: 'shell'; from: number[]; way: number[]; live: boolean }
  | { type: 'cop-hit'; x: number; z: number; damage: number }
  /** A car nobody is driving any more, still rolling. */
  | ({ type: 'car-roll'; id: string; speed: number } & CarPose)
  /** It blew up: `car-gone` follows. Whoever is aboard dies with it. */
  | ({ type: 'car-wrecked'; id: string } & CarPose)
  | { type: 'error'; reason: string };

export type RtcSignal =
  | { kind: 'offer' | 'answer'; sdp: string }
  | { kind: 'ice'; candidate: string; mid: string | null; index: number | null };

export type ClientMessage =
  | ({ type: 'state' } & PlayerState)
  | { type: 'shot'; from: number[]; to: number[] }
  | { type: 'hit'; target: string; damage: number; throw?: { x: number; z: number } }
  /** This player's guard turned `target`'s blow aside. */
  | { type: 'parry'; target: string }
  | { type: 'emote'; emote: string }
  | { type: 'chat'; text: string; channel: 'all' | 'crew' | 'whisper'; to?: string }
  | { type: 'voice'; enabled: boolean }
  | { type: 'rtc'; to: string; data: RtcSignal }
  /** Autosave: the progress so far, and the outfit worn (the rest of the look is fixed). */
  | { type: 'save'; progress: Progress; outfit: string }
  | { type: 'invite'; to: string }
  | { type: 'crew-accept'; from: string }
  | { type: 'crew-leave' }
  /** Register the crew as a team under this name (its leader only). */
  | { type: 'team-register'; name: string }
  | { type: 'crew-start'; mission: string }
  | { type: 'coop-quit' }
  /** Seen enough of the briefing: it ends once everyone has. */
  | { type: 'brief-skip' }
  /** Share a car of your own game; `seat` is where you sit in it, if anywhere. */
  | { type: 'car-claim'; car: CarInfo; seat: 'driver' | 'passenger' | null }
  | { type: 'car-enter'; id: string; seat: 'driver' | 'passenger' }
  | { type: 'car-exit'; id: string; pose: CarPose }
  /** The car this player jumped out of is still rolling. */
  | { type: 'car-roll'; id: string; pose: CarPose; speed: number }
  /** The aircraft this player was flying (or jumped out of) blew up here. */
  | { type: 'car-wreck'; id: string; pose: CarPose }
  | { type: 'ped'; event: PedEvent }
  /** The street people this player is fighting (BRAWL_FIELDS per entry). */
  | { type: 'brawl'; list: number[] }
  /** This player hurt creature `i`. */
  | { type: 'creature-hit'; i: number; damage: number }
  /** This player hurt animal `i`. */
  | { type: 'wild-hit'; i: number; damage: number }
  /** This player hurt guard or King `i`. */
  | { type: 'gunman-hit'; i: number; damage: number }
  /** This player hurt an officer who is after player `owner`, at (x, z). */
  /** A tank fired: this player's own, or (`police`) the one after them. */
  | { type: 'shell'; from: number[]; way: number[]; police: boolean }
  | { type: 'cop-hit'; owner: string; x: number; z: number; damage: number }
  /** This player killed one of a shop's or the bank's staff. */
  | { type: 'staff-down'; id: string }
  /**
   * Someone this player killed drops what they carried: pedestrian `ped`, or an armed
   * person only this player's game runs (an officer after them), who leaves a pistol.
   */
  | { type: 'loot'; ped: number | null; x: number; y: number; z: number }
  | { type: 'pickup'; id: number }
  | { type: 'pay'; to: string; amount: number }
  /** Buy the house on this lot (see shared/homes.ts). */
  | { type: 'buy-home'; lot: string }
  /** Buy this horse (see shared/horses.ts). */
  | { type: 'buy-horse'; horse: string }
  /** Whistle for one's own horse: it sets out from here, near the player. */
  | { type: 'call-horse'; pose: CarPose }
  /** A photograph taken at the fair, for its wall. */
  | { type: 'photo'; photo: Omit<Photo, 'id' | 'by'> }
  | { type: 'rocket'; x: number; z: number; seed: number }
  | { type: 'passive'; on: boolean }
  | { type: 'event'; text: string };

// ----- validation ---------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
export const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const vec3 = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(finite);
const within = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));
/** Car ids: the claiming player's id and a counter, or `m.` and a counter for missions. */
export const CAR_ID = /^[\w-]{1,24}\.\d{1,6}$/;
const carId = (v: unknown): v is string => typeof v === 'string' && CAR_ID.test(v);
const KIND = /^[a-z0-9]{1,24}$/;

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
  hairColor: ['brown', 'black', 'blonde', 'auburn', 'silver'],
};
export function parseAppearance(v: unknown): Appearance | null {
  if (!isObj(v)) return null;
  for (const [key, allowed] of Object.entries(APPEARANCE_VALUES))
    if (!allowed.includes(v[key] as string)) return null;
  if (typeof v.beard !== 'boolean') return null;
  if (v.outfit !== undefined && !(str(v.outfit, 24) && /^[a-z0-9-]+$/.test(v.outfit))) return null;
  return {
    body: v.body as string,
    complexion: v.complexion as string,
    hair: v.hair as string,
    hairColor: v.hairColor as string,
    beard: v.beard,
    outfit: (v.outfit as string | undefined) ?? LEGACY_OUTFIT,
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
  if (finite(m.t) && m.t >= 0) state.t = m.t;
  if (
    isObj(m.vehicle) &&
    carId(m.vehicle.id) &&
    str(m.vehicle.kind, 24) &&
    KIND.test(m.vehicle.kind) &&
    finite(m.vehicle.color)
  )
    state.vehicle = {
      id: m.vehicle.id,
      kind: m.vehicle.kind,
      color: (m.vehicle.color as number) & 0xffffff,
    };
  else if (carId(m.ride)) state.ride = m.ride;
  if (state.ride || armored(state.vehicle?.kind ?? '')) {
    const aim = m.aim;
    if (isObj(aim) && finite(aim.yaw) && finite(aim.pitch))
      state.aim = {
        yaw: Math.max(-Math.PI, Math.min(Math.PI, aim.yaw)),
        pitch: Math.max(-1.5, Math.min(1.5, aim.pitch)),
      };
  }
  const air = state.vehicle && parseAttitude(m.air);
  if (air) state.air = air;
  if (str(m.emote, 24) && /^[a-z]+$/.test(m.emote)) state.emote = m.emote;
  const cops = parseCops(m.cops);
  if (cops) state.cops = cops;
  const move = m.move;
  if (
    isObj(move) &&
    str(move.name, 12) &&
    /^[a-z]+$/.test(move.name) &&
    finite(move.n) &&
    finite(move.at)
  )
    state.move = {
      name: move.name,
      n: Math.max(0, Math.min(999, Math.floor(move.n))),
      at: Math.max(0, Math.min(5, move.at)),
    };
  if (m.guard === true) state.guard = true;
  if (m.ready === true) state.ready = true;
  if (m.drill === true) state.drill = true;
  if (m.fair !== undefined && inFair(state, 20)) {
    const fair = parseFairPose(m.fair);
    if (fair) state.fair = fair;
  }
  if (finite(m.back) && m.back >= 0 && m.back <= 16) state.back = Math.floor(m.back);
  if (finite(m.draw) && m.draw > 0) state.draw = Math.min(1, m.draw);
  const scene = m.scene;
  if (isObj(scene) && finite(scene.clip) && finite(scene.at) && finite(scene.pitch))
    state.scene = {
      clip: Math.max(0, Math.min(SCENE_CLIPS.length - 1, Math.floor(scene.clip))),
      at: Math.max(0, Math.min(10, scene.at)),
      pitch: within(scene.pitch, 40),
      ...(finite(scene.roll) && scene.roll ? { roll: within(scene.roll, 40) } : {}),
    };
  const dive = m.dive;
  if (isObj(dive) && finite(dive.open) && finite(dive.pitch) && finite(dive.roll))
    state.dive = {
      open: Math.max(0, Math.min(1, dive.open)),
      pitch: within(dive.pitch, 1.6),
      roll: within(dive.roll, 1.6),
    };
  const climb = m.climb;
  if (
    isObj(climb) &&
    typeof climb.perch === 'boolean' &&
    finite(climb.pitch) &&
    finite(climb.roll) &&
    finite(climb.height) &&
    finite(climb.rate)
  )
    state.climb = {
      perch: climb.perch,
      pitch: Math.max(-Math.PI, Math.min(Math.PI, climb.pitch)),
      roll: Math.max(-Math.PI, Math.min(Math.PI, climb.roll)),
      height: Math.max(0, Math.min(80, climb.height)),
      rate: Math.max(-5, Math.min(5, climb.rate)),
      ...(climb.ladder === true ? { ladder: true } : {}),
    };
  return state;
}

/** Numbers in groups of `size`, at most `count` groups, each finite and bounded. */
function numbers(v: unknown, size: number, count: number): number[] | null {
  if (!Array.isArray(v) || v.length % size || v.length > size * count) return null;
  if (!v.every(finite)) return null;
  return (v as number[]).map((n) => Math.round(within(n, 5000) * 10) / 10);
}
/** Numbers per vehicle and per officer in a CopSnapshot. */
export const COP_CAR = 6,
  COP_OFFICER = 7;
function parseCops(v: unknown): CopSnapshot | null {
  if (!isObj(v)) return null;
  const cars = numbers(v.cars, COP_CAR, LIMITS.copCars);
  const officers = numbers(v.officers, COP_OFFICER, LIMITS.copOfficers);
  if (!cars || !officers) return null;
  // Each row ends in a place in a list; one that is not there spoils the whole snapshot.
  const listed = (rows: number[], size: number, length: number) =>
    rows.every((n, i) => (i + 1) % size || (Number.isInteger(n) && n >= 0 && n < length));
  if (!listed(cars, COP_CAR, LIMITS.copKinds)) return null;
  if (!listed(officers, COP_OFFICER, LIMITS.copKits)) return null;
  if (!cars.length && !officers.length) return null;
  const guns = v.guns === undefined ? null : numbers(v.guns, 2, LIMITS.copCars);
  return guns ? { cars, officers, guns } : { cars, officers };
}

function parseAttitude(v: unknown): Attitude | null {
  if (!isObj(v) || !finite(v.pitch) || !finite(v.roll) || !finite(v.power)) return null;
  return {
    pitch: within(v.pitch, 1.6),
    roll: within(v.roll, Math.PI),
    power: Math.max(0, Math.min(1, v.power)),
  };
}

function parsePose(v: unknown): CarPose | null {
  if (!isObj(v) || !finite(v.x) || !finite(v.y) || !finite(v.z) || !finite(v.angle)) return null;
  const air = parseAttitude(v.air);
  return {
    x: within(v.x, 5000),
    y: within(v.y, 1000),
    z: within(v.z, 5000),
    angle: Math.atan2(Math.sin(v.angle), Math.cos(v.angle)),
    ...(air ? { air } : {}),
  };
}

export function parseCar(v: unknown): CarInfo | null {
  if (!isObj(v) || !carId(v.id) || !str(v.kind, 24) || !KIND.test(v.kind)) return null;
  const pose = parsePose(v);
  if (!pose || !finite(v.color)) return null;
  return {
    id: v.id,
    kind: v.kind,
    color: v.color & 0xffffff,
    ...pose,
    driver: str(v.driver, 64) ? v.driver : null,
    passengers: Array.isArray(v.passengers)
      ? v.passengers.filter((id): id is string => str(id, 64)).slice(0, 3)
      : [],
    ...(v.mission === true ? { mission: true } : {}),
    ...(finite(v.source) && Number.isInteger(v.source) && v.source >= 0 && v.source < 6000
      ? { source: v.source }
      : {}),
  };
}

export function parsePedEvent(v: unknown): PedEvent | null {
  if (!isObj(v)) return null;
  const index = (n: unknown) =>
    finite(n) && Number.isInteger(n) && n >= 0 && n < LIMITS.pedestrians;
  if (v.kind === 'hit' && index(v.i) && finite(v.damage) && finite(v.dx) && finite(v.dz))
    return {
      kind: 'hit',
      i: v.i as number,
      damage: Math.max(0, Math.min(250, v.damage)),
      dx: within(v.dx, 60),
      dz: within(v.dz, 60),
      ...(finite(v.fling) && v.fling > 0 && { fling: Math.min(80, v.fling) }),
    };
  if (
    v.kind === 'eject' &&
    index(v.i) &&
    finite(v.x) &&
    finite(v.y) &&
    finite(v.z) &&
    finite(v.tx) &&
    finite(v.tz) &&
    finite(v.angle) &&
    Math.hypot(v.tx - v.x, v.tz - v.z) < 6
  )
    return {
      kind: 'eject',
      i: v.i as number,
      x: within(v.x, 4000),
      y: within(v.y, 1000),
      z: within(v.z, 4000),
      tx: within(v.tx, 4000),
      tz: within(v.tz, 4000),
      angle: within(v.angle, 100),
    };
  if (v.kind === 'scare' && finite(v.x) && finite(v.z) && finite(v.radius) && finite(v.time))
    return {
      kind: 'scare',
      x: within(v.x, 5000),
      z: within(v.z, 5000),
      radius: Math.max(0, Math.min(60, v.radius)),
      time: Math.max(0, Math.min(20, v.time)),
    };
  if (v.kind === 'talk' && index(v.i) && finite(v.time))
    return { kind: 'talk', i: v.i as number, time: Math.max(0, Math.min(30, v.time)) };
  return null;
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
    ...parseLoadout(v.weapons, v.ammo),
    outfits: Array.isArray(v.outfits)
      ? [...new Set(v.outfits)]
          .filter((id): id is string => str(id, 24) && /^[a-z0-9-]+$/.test(id))
          .slice(0, 40)
      : [],
  };
}

/** Owned weapons (only ones for sale, each once) and rounds within what they can carry. */
export function parseLoadout(weapons: unknown, ammo: unknown) {
  const owned = Array.isArray(weapons)
    ? [...new Set(weapons)]
        .filter((n): n is number => Number.isInteger(n) && (WEAPON_PRICES[n as number] ?? 0) > 0)
        .sort((a, b) => a - b)
    : [];
  const rounds = WEAPON_PRICES.map((_, slot) => {
    const n = Array.isArray(ammo) ? ammo[slot] : 0;
    if (!owned.includes(slot) || !finite(n)) return 0;
    return Math.max(0, Math.min(MAX_ROUNDS[slot], Math.floor(n)));
  });
  return { weapons: owned, ammo: rounds };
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
    case 'parry':
      return str(m.target, 64) ? { type: 'parry', target: m.target } : null;
    case 'hit':
      return str(m.target, 64) && finite(m.damage)
        ? {
            type: 'hit',
            target: m.target,
            damage: Math.max(0, Math.min(250, m.damage)),
            ...(isObj(m.throw) && finite(m.throw.x) && finite(m.throw.z)
              ? { throw: { x: within(m.throw.x, 9), z: within(m.throw.z, 9) } }
              : {}),
          }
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
      return progress && str(m.outfit, 24) && /^[a-z0-9-]+$/.test(m.outfit)
        ? { type: 'save', progress, outfit: m.outfit }
        : null;
    }
    case 'invite':
      return str(m.to, 64) ? { type: 'invite', to: m.to } : null;
    case 'crew-accept':
      return str(m.from, 64) ? { type: 'crew-accept', from: m.from } : null;
    case 'crew-leave':
      return { type: 'crew-leave' };
    case 'team-register': {
      const name = teamName(m.name);
      return name ? { type: 'team-register', name } : null;
    }
    case 'crew-start':
      return str(m.mission, 32) ? { type: 'crew-start', mission: m.mission } : null;
    case 'coop-quit':
      return { type: 'coop-quit' };
    case 'brief-skip':
      return { type: 'brief-skip' };
    case 'car-claim': {
      const car = parseCar(m.car);
      return car && (m.seat === 'driver' || m.seat === 'passenger' || m.seat === null)
        ? { type: 'car-claim', car, seat: m.seat }
        : null;
    }
    case 'car-enter':
      return carId(m.id) && (m.seat === 'driver' || m.seat === 'passenger')
        ? { type: 'car-enter', id: m.id, seat: m.seat }
        : null;
    case 'car-exit': {
      const pose = parsePose(m.pose);
      return carId(m.id) && pose ? { type: 'car-exit', id: m.id, pose } : null;
    }
    case 'car-roll': {
      const pose = parsePose(m.pose);
      return carId(m.id) && pose && finite(m.speed)
        ? { type: 'car-roll', id: m.id, pose, speed: within(m.speed, 150) }
        : null;
    }
    case 'car-wreck': {
      const pose = parsePose(m.pose);
      return carId(m.id) && pose ? { type: 'car-wreck', id: m.id, pose } : null;
    }
    case 'brawl': {
      const list = numbers(m.list, 6, LIMITS.brawlers);
      return list ? { type: 'brawl', list } : null;
    }
    case 'gunman-hit':
      return finite(m.i) && Number.isInteger(m.i) && m.i > 0 && finite(m.damage)
        ? { type: 'gunman-hit', i: m.i, damage: Math.max(0, Math.min(250, m.damage)) }
        : null;
    case 'shell':
      return vec3(m.from) && vec3(m.way)
        ? { type: 'shell', from: m.from as number[], way: m.way as number[], police: !!m.police }
        : null;
    case 'cop-hit':
      return str(m.owner, 64) && finite(m.x) && finite(m.z) && finite(m.damage)
        ? {
            type: 'cop-hit',
            owner: m.owner,
            x: within(m.x, 5000),
            z: within(m.z, 5000),
            damage: Math.max(0, Math.min(250, m.damage)),
          }
        : null;
    case 'staff-down':
      return str(m.id, 32) && /^[a-z0-9-]{1,28}:\d$/.test(m.id)
        ? { type: 'staff-down', id: m.id }
        : null;
    case 'loot':
      return (m.ped === null ||
        (finite(m.ped) && Number.isInteger(m.ped) && m.ped >= 0 && m.ped < LIMITS.pedestrians)) &&
        finite(m.x) &&
        finite(m.y) &&
        finite(m.z)
        ? {
            type: 'loot',
            ped: m.ped as number | null,
            x: within(m.x, 5000),
            y: within(m.y, 1000),
            z: within(m.z, 5000),
          }
        : null;
    case 'pickup':
      return finite(m.id) && Number.isInteger(m.id) ? { type: 'pickup', id: m.id } : null;
    case 'ped': {
      const event = parsePedEvent(m.event);
      return event ? { type: 'ped', event } : null;
    }
    case 'creature-hit':
      return finite(m.i) && Number.isInteger(m.i) && m.i >= 0 && m.i < 64 && finite(m.damage)
        ? { type: 'creature-hit', i: m.i, damage: Math.max(0, Math.min(500, m.damage)) }
        : null;
    case 'wild-hit':
      return finite(m.i) && Number.isInteger(m.i) && m.i >= 0 && m.i < 256 && finite(m.damage)
        ? { type: 'wild-hit', i: m.i, damage: Math.max(0, Math.min(1000, m.damage)) }
        : null;
    case 'pay':
      return str(m.to, 64) && finite(m.amount) && m.amount >= 1
        ? { type: 'pay', to: m.to, amount: Math.min(LIMITS.maxPayment, Math.floor(m.amount)) }
        : null;
    case 'buy-home':
      // The server checks the lot exists (shared/homes.ts); this module imports nothing.
      return typeof m.lot === 'string' && /^heights-\d{1,2}$/.test(m.lot)
        ? { type: 'buy-home', lot: m.lot }
        : null;
    case 'buy-horse':
      return typeof m.horse === 'string' && /^horse-\d{1,2}$/.test(m.horse)
        ? { type: 'buy-horse', horse: m.horse }
        : null;
    case 'call-horse': {
      const pose = parsePose(m.pose);
      return pose ? { type: 'call-horse', pose } : null;
    }
    case 'passive':
      return typeof m.on === 'boolean' ? { type: 'passive', on: m.on } : null;
    case 'photo': {
      const photo = parsePhoto(m.photo);
      return photo ? { type: 'photo', photo } : null;
    }
    case 'rocket':
      return finite(m.x) && finite(m.z) && finite(m.seed) && inFair({ x: m.x, z: m.z }, 15)
        ? { type: 'rocket', x: m.x, z: m.z, seed: Math.abs(Math.floor(m.seed)) % 1e6 }
        : null;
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
