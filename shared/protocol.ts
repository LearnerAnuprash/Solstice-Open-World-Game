/**
 * Messages between the game client and the Solstice server. Shared by both sides and
 * free of imports, so Node and Vite load it unchanged. Everything that arrives from the
 * network is validated with the parsers at the bottom before use.
 */
export const PROTOCOL_VERSION = 5;

/** Money rules both sides keep. */
export const ECONOMY = Object.freeze({
  /** What a new player starts with. */
  startCash: 500,
  /** The most one bank job pays. */
  bankTake: 3000,
});
/**
 * Gun shop prices by weapon slot (0: not for sale), and the most rounds, loaded and
 * spare, a player can carry for each. Slot 9 is the bare fists.
 */
export const WEAPON_PRICES: readonly number[] = Object.freeze([
  100, 350, 2200, 1500, 1200, 3500, 6000, 0, 0, 0,
]);
export const MAX_ROUNDS: readonly number[] = Object.freeze([0, 132, 390, 70, 440, 45, 9, 0, 0, 0]);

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
  /** Shared cars: per player (the ones they last drove) and per world. */
  carsPerPlayer: 3,
  worldCars: 40,
  /** How close (m) a player has to be to get into a car. */
  carReach: 9,
  /** The street crowd: every client walks the same people on the same clock. */
  pedestrians: 112,
  /** Police and pedestrian news only reaches players this close (m). */
  newsRange: 450,
  /** Police in one snapshot: cruisers and officers. */
  copCars: 6,
  copOfficers: 12,
  /** Cars a player can keep in their garage at home. */
  garage: 3,
  /** Hits on creatures a player can land in a second. */
  creatureHits: 25,
});

/** The times of day, in the order a night's sleep moves through them. */
export const TIMES_OF_DAY = ['sunset', 'night', 'day'] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];

/** Passenger seats besides the driver's. */
export const passengerSeats = (kind: string) => (kind === 'motorcycle' ? 1 : 3);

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
  /** Present while driving: the shared car's id, model and paint. */
  vehicle?: { id: string; kind: string; color: number };
  /** Present while riding as a passenger: the car's id. */
  ride?: string;
  /** A looping emote: dance, sit, talk. */
  emote?: string;
  /** The police after this player, a few times a second while wanted. */
  cops?: CopSnapshot;
  /** Up a tree. */
  climb?: ClimbPose;
  /** The sender's clock (seconds) when this was taken, so others can replay it smoothly. */
  t?: number;
}

/**
 * A player up a tree: sitting on a branch or holding on, how the body is tipped (radians),
 * how high the feet are above the ground, and the pace of the hands (m/s, negative going down).
 */
export interface ClimbPose {
  perch: boolean;
  pitch: number;
  roll: number;
  height: number;
  rate: number;
}

/**
 * Flat numbers to keep snapshots small. `cars`: x, y, z, angle, speed per cruiser.
 * `officers`: x, y, z, angle, speed, mode per officer (0 walking, 1 aiming, 2 down).
 */
export interface CopSnapshot {
  cars: number[];
  officers: number[];
}

export interface CarPose {
  x: number;
  y: number;
  z: number;
  angle: number;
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
  /** A garage car: the player it belongs to. Only they and their crew can drive it. */
  keeper?: string;
  /** Its bay in the keeper's garage. */
  bay?: number;
}

/** A car kept in a garage, saved with the account. */
export interface GarageCar {
  kind: string;
  color: number;
}
/** A garage's bays, each holding a car or empty. */
export type Garage = (GarageCar | null)[];

/** Things that happen to the shared street crowd. */
export type PedEvent =
  | { kind: 'hit'; i: number; damage: number; dx: number; dz: number }
  | { kind: 'scare'; x: number; z: number; radius: number; time: number }
  | { kind: 'talk'; i: number; time: number };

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
  /** Weapons bought at the gun shops (slots), and the rounds carried for each slot. */
  weapons: number[];
  ammo: number[];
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

/** An armored truck on a loop: where it is follows from the shared world clock. */
export interface TruckState {
  /** The loop as flat x, z pairs. */
  route: number[];
  /** Distance along the loop at clock time `at`, and meters per second since. */
  s: number;
  at: number;
  speed: number;
  stopped: boolean;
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
  /** 0–1 for holds and pressure. */
  bar?: number;
  remaining: number;
  /** Raise every member's wanted level to at least this when the phase starts. */
  alarm?: number;
  /** The mission's getaway car. */
  car?: string;
  truck?: TruckState;
  /** Rivals placed by the mission; every member sees the same ones fall. */
  enemies?: { id: number; x: number; z: number; dead: boolean }[];
  /** Who carries the loot, and where it lies when nobody does. */
  carrier?: string | null;
  loot?: { x: number; z: number } | null;
  /** Creatures keep coming around this place. */
  siege?: { x: number; z: number; radius: number };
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

export const truckAt = (truck: TruckState, clock: number) =>
  alongLoop(truck.route, truck.stopped ? truck.s : truck.s + truck.speed * (clock - truck.at));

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
  start: { x: number; z: number };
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
      missions: CrewMission[];
      ice: { urls: string | string[]; username?: string; credential?: string }[];
      /** Seconds since this world began: pedestrians and trucks run on it. */
      clock: number;
      cars: CarInfo[];
      /** Pedestrians who are hurt or down right now. */
      peds: { i: number; health: number }[];
      garage: Garage;
      /** The world's time of day: everyone's, so it moves on only when everyone sleeps. */
      time: TimeOfDay;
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
  /** A crew reward kept back until this player loses the police (0 when it is settled). */
  | { type: 'held'; cash: number; reason: string }
  | { type: 'saved'; at: number }
  | { type: 'save-denied'; reason: string }
  | { type: 'evict'; x: number; z: number }
  | { type: 'notice'; text: string }
  /** The world clock again, every few seconds, so a late welcome cannot leave it behind. */
  | { type: 'clock'; clock: number }
  | { type: 'car'; car: CarInfo }
  | { type: 'car-gone'; id: string }
  | { type: 'ped'; id: string; event: PedEvent }
  /**
   * The traffic and creatures near this player, a few times a second, as flat numbers
   * (TRAFFIC_FIELDS and CREATURE_FIELDS per entry, in shared/npcs.ts).
   */
  | { type: 'npcs'; traffic: number[]; creatures: number[] }
  /** A creature fell; `by` landed the last blow and earns its xp. */
  | { type: 'creature-down'; i: number; by: string }
  /** A creature struck this player. */
  | { type: 'bitten'; i: number; damage: number }
  | { type: 'garage'; garage: Garage }
  /** The time of day changed; `slept` when it was everyone sleeping that moved it on. */
  | { type: 'time'; time: TimeOfDay; slept: boolean }
  /** Who is in bed now (player ids); the time moves on when that is everyone. */
  | { type: 'sleepers'; asleep: string[] }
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
  | { type: 'crew-start'; mission: string }
  | { type: 'coop-quit' }
  | { type: 'coop-kill'; target: string }
  /** Share a car of your own game; `seat` is where you sit in it, if anywhere. */
  | { type: 'car-claim'; car: CarInfo; seat: 'driver' | 'passenger' | null }
  | { type: 'car-enter'; id: string; seat: 'driver' | 'passenger' }
  | { type: 'car-exit'; id: string; pose: CarPose }
  | { type: 'ped'; event: PedEvent }
  /** This player hurt creature `i`. */
  | { type: 'creature-hit'; i: number; damage: number }
  /** Keep the car parked in this player's garage. */
  | { type: 'garage-store'; id: string }
  /** Bring a garage car back to its bay, or let it go for good. */
  | { type: 'garage-recall'; slot: number }
  | { type: 'garage-scrap'; slot: number }
  /** Into bed (at home or the safehouse), or up again. */
  | { type: 'sleep'; on: boolean }
  | { type: 'pay'; to: string; amount: number }
  | { type: 'passive'; on: boolean }
  | { type: 'event'; text: string };

// ----- validation ---------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
export const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const vec3 = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(finite);
const within = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));
/**
 * Car ids: the claiming player's id and a counter, `m.` and a counter for missions, or the
 * keeper's id, `g` and the bay for garage cars (only the server makes those).
 */
export const CAR_ID = /^[\w-]{1,24}\.g?\d{1,6}$/;
const carId = (v: unknown): v is string => typeof v === 'string' && CAR_ID.test(v);
const KIND = /^[a-z0-9]{1,24}$/;
const slot = (v: unknown): v is number =>
  finite(v) && Number.isInteger(v) && v >= 0 && v < LIMITS.garage;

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
  if (str(m.emote, 24) && /^[a-z]+$/.test(m.emote)) state.emote = m.emote;
  const cops = parseCops(m.cops);
  if (cops) state.cops = cops;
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
    };
  return state;
}

/** Numbers in groups of `size`, at most `count` groups, each finite and bounded. */
function numbers(v: unknown, size: number, count: number): number[] | null {
  if (!Array.isArray(v) || v.length % size || v.length > size * count) return null;
  if (!v.every(finite)) return null;
  return (v as number[]).map((n) => Math.round(within(n, 5000) * 10) / 10);
}
function parseCops(v: unknown): CopSnapshot | null {
  if (!isObj(v)) return null;
  const cars = numbers(v.cars, 5, LIMITS.copCars);
  const officers = numbers(v.officers, 6, LIMITS.copOfficers);
  return cars && officers && (cars.length || officers.length) ? { cars, officers } : null;
}

function parsePose(v: unknown): CarPose | null {
  if (!isObj(v) || !finite(v.x) || !finite(v.y) || !finite(v.z) || !finite(v.angle)) return null;
  return {
    x: within(v.x, 5000),
    y: within(v.y, 500),
    z: within(v.z, 5000),
    angle: Math.atan2(Math.sin(v.angle), Math.cos(v.angle)),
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
    ...(finite(v.source) && Number.isInteger(v.source) && v.source >= 0 && v.source < 200
      ? { source: v.source }
      : {}),
    ...(str(v.keeper, 64) ? { keeper: v.keeper } : {}),
    ...(slot(v.bay) ? { bay: v.bay } : {}),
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
    case 'crew-start':
      return str(m.mission, 32) ? { type: 'crew-start', mission: m.mission } : null;
    case 'coop-quit':
      return { type: 'coop-quit' };
    case 'coop-kill':
      return str(m.target, 24) ? { type: 'coop-kill', target: m.target } : null;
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
    case 'ped': {
      const event = parsePedEvent(m.event);
      return event ? { type: 'ped', event } : null;
    }
    case 'creature-hit':
      return finite(m.i) && Number.isInteger(m.i) && m.i >= 0 && m.i < 64 && finite(m.damage)
        ? { type: 'creature-hit', i: m.i, damage: Math.max(0, Math.min(500, m.damage)) }
        : null;
    case 'garage-store':
      return carId(m.id) ? { type: 'garage-store', id: m.id } : null;
    case 'garage-recall':
    case 'garage-scrap':
      return slot(m.slot) ? { type: m.type, slot: m.slot } : null;
    case 'pay':
      return str(m.to, 64) && finite(m.amount) && m.amount >= 1
        ? { type: 'pay', to: m.to, amount: Math.min(LIMITS.maxPayment, Math.floor(m.amount)) }
        : null;
    case 'passive':
      return typeof m.on === 'boolean' ? { type: 'passive', on: m.on } : null;
    case 'sleep':
      return typeof m.on === 'boolean' ? { type: 'sleep', on: m.on } : null;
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
