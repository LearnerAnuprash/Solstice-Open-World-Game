import { horseOfCar } from '../../shared/horses.js';
import { layoutPlates, Nameplate } from './Nameplate.js';
import * as THREE from 'three';
import { fromCamera, plainer } from '../rendering/Simpler.js';
import type { Photo } from '../../shared/fair.js';
import type { Guests } from '../world/fair/Guests.js';
import { Avatar } from '../entities/Avatar.js';
import { Vehicle } from '../entities/Vehicle.js';
import { seatOccupant } from '../entities/Seats.js';
import { isVehicleKind } from '../entities/VehicleTypes.js';
import { EMOTES, isEmote } from '../entities/Emotes.js';
import { weaponModel, releaseWeapon } from '../entities/WeaponModel.js';
import { FISTS, WEAPONS, firearm, slings } from '../game/Weapons.js';
import { movePose, MeleeReplay, meleeWeapon } from '../game/Melee.js';
import type { DamageSource } from '../game/Vitals.js';
import { normalizeAppearance, type Appearance } from '../core/Appearance.js';
import { angleDelta, clamp, damp } from '../core/math.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { placeBody } from '../entities/Tumble.js';
import { handsOn, taskClip, type Task } from '../game/HandsOn.js';
import { DISSOLVE, REST } from '../entities/Character.js';
import {
  PROTOCOL_VERSION,
  SCENE_CLIPS,
  parseServerMessage,
  type BankView,
  type CarInfo,
  type CarPose,
  type ChatLine,
  type ClientMessage,
  type CoopState,
  type CrewInfo,
  type CrewMission,
  type DivePose,
  type RacerState,
  type Drop,
  type PedEvent,
  type PlayerInfo,
  type PlayerState,
  type Progress,
  type ServerMessage,
  hourAt,
} from '../../shared/protocol.js';
import type { FighterState } from '../../shared/duel.js';
import { hangBody, Parachute } from '../entities/Parachute.js';
import { VoiceChat } from './VoiceChat.js';
import { RemotePolice } from './RemotePolice.js';

export type NetStatus = 'offline' | 'connecting' | 'online' | 'error';
interface Sample extends PlayerState {
  at: number;
}

/** A number that goes with a player's id, for the color of their canopy. */
export const seedOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
/** Marks a target as an officer chasing another player. */
const OFFICER = 'officer:';
/** Marks a target as one of the aircraft chasing another player. */
const CRAFT = 'craft:';

/** Seconds on this computer's clock, which keeps running while the game is paused. */
const wallClock = () => performance.now() / 1000;
/** The longest a player is carried on past their last snapshot, while the next is late. */
const EXTRAPOLATE = 0.25;

/**
 * Another player, drawn a little in the past from their snapshots. Snapshots carry the
 * sender's clock, so they are replayed at the pace they were taken, however unevenly the
 * network delivers them; the delay grows with how uneven that is.
 */
class RemotePlayer {
  info: PlayerInfo;
  avatar: Avatar | null = null;
  weapon = new THREE.Group();
  weaponSlot = -1;
  /** The sword or bow on their back. */
  readonly back = new THREE.Group();
  backSlot = -1;
  /** How far their bow was drawn a frame ago. */
  drawn = 0;
  /** And how far up from level it pointed (radians). */
  drawnUp = 0;
  /** Their blows and rolls, replayed here from what they send. */
  readonly melee = new MeleeReplay();
  readonly samples: Sample[] = [];
  readonly position = new THREE.Vector3();
  /** Sender clock to this clock: the quickest delivery seen, drifting slowly. */
  offset: number | null = null;
  /** How much later than the quickest delivery snapshots arrive, on average (s). */
  jitter = 0;
  /** How far in the past they are drawn (s). */
  delay = 0.12;
  readonly velocity = new THREE.Vector3();
  private placed = false;
  private readonly target = new THREE.Vector3();
  angle = 0;
  speed = 0;
  /** How fast they are turning, for steering the front wheels of their car. */
  turn = 0;
  /** How the aircraft they fly is tilted. */
  readonly air = { pitch: 0, roll: 0, power: 0 };
  /** The snapshots they are being drawn between, and how far from one to the other. */
  private before: Sample | null = null;
  private share = 1;
  dead = false;
  /** Seconds since they died. */
  deadTime = 0;
  health = 100;
  wanted = 0;
  emote: string | undefined;
  /** Hand-over-hand cycle while they climb a tree. */
  climbPhase = 0;
  /** What a falling body and its canopy hang from. */
  readonly holder = new THREE.Group();
  chute: Parachute | null = null;
  /** Down again: the canopy is gone. */
  pack() {
    this.chute?.dispose();
    this.chute = null;
  }
  /** The shared car they drive, or ride in. */
  driving: string | null = null;
  riding: string | null = null;
  /** The car they are in, and their seat in it: 0 drives. */
  car: NetCar | null = null;
  seat = 0;
  police: RemotePolice | null = null;
  readonly plate = new Nameplate();
  /** When a snapshot taken at the sender's `t` belongs on this clock. */
  arrival(t: number | undefined) {
    const now = wallClock();
    if (t === undefined) return now;
    const observed = now - t;
    // A reload or a long stall restarts the estimate.
    if (this.offset === null || Math.abs(observed - this.offset) > 5) this.offset = observed;
    else if (observed < this.offset) this.offset = observed;
    else this.offset += (observed - this.offset) * 0.01;
    this.jitter += (observed - this.offset - this.jitter) * 0.1;
    return t + this.offset;
  }
  /** Where they are now: between snapshots, or a little past the newest while it is late. */
  follow(dt: number) {
    const wanted = clamp(1 / 12 + 0.04 + this.jitter * 2, 0.1, 0.35);
    this.delay += (wanted - this.delay) * Math.min(1, dt * 0.5);
    const renderAt = wallClock() - this.delay;
    const samples = this.samples;
    while (samples.length > 2 && samples[1].at <= renderAt) samples.shift();
    const a = samples[0],
      b = samples[1] ?? a;
    const span = b.at - a.at;
    const jump = Math.hypot(b.x - a.x, b.z - a.z) > 40;
    const t = span > 0 && !jump ? clamp((renderAt - a.at) / span, 0, 1 + EXTRAPOLATE / span) : 1;
    this.target.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
    if (span > 0 && !jump) this.velocity.set(b.x - a.x, b.y - a.y, b.z - a.z).divideScalar(span);
    else this.velocity.set(0, 0, 0);
    if (this.velocity.lengthSq() > 120 * 120) this.velocity.setLength(120);
    // Carried along at their speed, with what is left of the error eased out.
    if (!this.placed || this.position.distanceTo(this.target) > 8) {
      this.position.copy(this.target);
      this.placed = true;
    } else {
      this.position.addScaledVector(this.velocity, dt);
      this.position.lerp(this.target, 1 - Math.exp(-dt * 18));
    }
    if (b.air) {
      const from = a.air ?? b.air,
        share = clamp(t, 0, 1);
      for (const key of ['pitch', 'roll', 'power'] as const) {
        const wanted = from[key] + (b.air[key] - from[key]) * share;
        this.air[key] += (wanted - this.air[key]) * (1 - Math.exp(-dt * 14));
      }
    }
    const turn = angleDelta(a.angle, b.angle);
    this.turn = span > 0 ? damp(this.turn, turn / span, 10, dt) : 0;
    this.before = a;
    this.share = clamp(t, 0, 1);
    const angle = a.angle + turn * Math.min(t, 1.5);
    this.angle += angleDelta(this.angle, angle) * (jump ? 1 : 1 - Math.exp(-dt * 25));
    return b;
  }
  /** Getting into a car or tumbling: the clip, how far into it, and how far tipped over. */
  sceneAt(now: Sample) {
    const scene = now.scene;
    if (!scene) return null;
    const from = this.before?.scene;
    const same = from?.clip === scene.clip && scene.at >= from.at;
    return {
      clip: SCENE_CLIPS[scene.clip],
      time: same ? from.at + (scene.at - from.at) * this.share : scene.at,
      pitch: from ? from.pitch + (scene.pitch - from.pitch) * this.share : scene.pitch,
      roll: same
        ? (from.roll ?? 0) + ((scene.roll ?? 0) - (from.roll ?? 0)) * this.share
        : (scene.roll ?? 0),
    };
  }
  constructor(info: PlayerInfo) {
    this.info = info;
  }
  get name() {
    return this.info.name;
  }
}

/** A car everyone sees. `local` cars are this game's own objects (street, driveway). */
export interface NetCar {
  info: CarInfo;
  vehicle: Vehicle;
  local: boolean;
  /** Jumped out of and still rolling, at this speed, on another player's game. */
  rolling?: number;
  /** Seconds an aircraft has hung in the air with nobody flying it. */
  adrift?: number;
}

export interface LocalPlayer {
  snapshot(): PlayerState;
}

/**
 * The connection to the Solstice server: other players' avatars, shared cars (parked where
 * they were left, driven or ridden by anyone), the police chasing other players, the
 * shared street crowd, gunfire, player-versus-player hits, the time of day, chat, crews,
 * crew missions and voice.
 */
export class Multiplayer {
  status: NetStatus = 'offline';
  self: PlayerInfo | null = null;
  world = '';
  crew: CrewInfo | null = null;
  coop: CoopState | null = null;
  missions: CrewMission[] = [];
  chat: ChatLine[] = [];
  /** The game hour when the world clock read 0 (see `hour`). */
  private day = 0;
  /** Player list, including those whose first position has not arrived yet. */
  readonly roster = new Map<string, PlayerInfo>();
  readonly remotes = new Map<string, RemotePlayer>();
  readonly cars = new Map<string, NetCar>();
  readonly voice: VoiceChat;
  private socket: WebSocket | null = null;
  private assets: ReferenceAssets | null = null;
  private sendTimer = 0;
  private sends = 0;
  private now = 0;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private wanted = false;
  private clockBase = 0;
  private clockAt = 0;
  private carCount = 0;
  private readonly scene: THREE.Scene;
  private readonly local: LocalPlayer;
  /** Ground height for placing remote cars on slopes and decks. */
  ground: (x: number, z: number, y: number) => number = () => 0;
  onStatus: ((status: NetStatus, detail?: string) => void) | null = null;
  /** In the world; `resumed` when it is the same visit after the line had dropped. */
  onWelcome:
    | ((first: boolean, progress: Progress, savedAt: number | null, resumed: boolean) => void)
    | null = null;
  onShot: ((from: THREE.Vector3, to: THREE.Vector3) => void) | null = null;
  /** A player hit this one: how hard, their name, and where they stood if it was a blow. */
  /** Another player hurt this one: from where, and whether with a blow a guard can turn. */
  /** Another player let an arrow go: drawn here, felt there. */
  onLoose: ((from: THREE.Vector3, way: THREE.Vector3, draw: number) => void) | null = null;
  onHit:
    | ((
        damage: number,
        from: DamageSource | null,
        melee: boolean,
        thrown?: { x: number; z: number },
      ) => void)
    | null = null;
  /** Another player parried this one's blow. */
  onParried: (() => void) | null = null;
  /** A sword fight is over: the winner first. */
  onDuelResult: ((fighters: FighterState[], purse: number) => void) | null = null;
  /**
   * Solo: somebody this game moves itself, drawn and struck like another player. `hear`
   * gets what would have been sent to them.
   */
  private stooge: { id: string; hear(message: ClientMessage): boolean } | null = null;
  enact(info: PlayerInfo, hear: (message: ClientMessage) => boolean) {
    this.stooge = { id: info.id, hear };
    this.roster.set(info.id, info);
  }
  enacted(state: PlayerState) {
    if (this.stooge) this.receive({ type: 'state', id: this.stooge.id, ...state });
  }
  dismiss() {
    if (this.stooge) this.receive({ type: 'leave', id: this.stooge.id });
    this.stooge = null;
  }
  /** Whoever stands at (x, z) had their blow turned aside by this player's guard. */
  parry(x: number, z: number) {
    for (const [id, remote] of this.remotes)
      if (Math.hypot(remote.position.x - x, remote.position.z - z) < 1) {
        this.send({ type: 'parry', target: id });
        return;
      }
  }
  onNotice: ((text: string) => void) | null = null;
  onChat: ((line: ChatLine) => void) | null = null;
  onRoster: (() => void) | null = null;
  onCrew: ((crew: CrewInfo | null) => void) | null = null;
  onInvite: ((from: string, name: string) => void) | null = null;
  onCoop: ((coop: CoopState | null) => void) | null = null;
  onCoopResult: ((title: string, passed: boolean, detail: string) => void) | null = null;
  onRaceResult: ((racers: RacerState[], purse: number) => void) | null = null;
  onReward: ((cash: number, xp: number, reason: string) => void) | null = null;
  /** A crew reward kept back until the police are lost (0 once it is paid or lost). */
  onHeld: ((cash: number, reason: string) => void) | null = null;
  onSaved: ((at: number) => void) | null = null;
  /** Who owns which house; `fresh` when someone has just bought one. */
  /** The fair poses whoever is on a ride there, and holds up what they carry. */
  guests: Guests | null = null;
  /** Puts whoever drills the vault to work on it; false while they are not up to it yet. */
  onDriller: ((avatar: Avatar, at: THREE.Vector3) => boolean) | null = null;
  /** What a crewmate at work here has in front of them. */
  taskAt: ((at: THREE.Vector3) => Task | null) | null = null;
  onPhotos: ((photos: Photo[], fresh: boolean) => void) | null = null;
  onRocket: ((x: number, z: number, seed: number) => void) | null = null;
  /** Everyone else on their feet, for a photograph. */
  sitters() {
    return [...this.remotes.values()]
      .filter((remote) => remote.avatar && !remote.dead && !remote.driving && !remote.riding)
      .map((remote) => ({
        position: remote.position,
        angle: remote.angle,
        appearance: normalizeAppearance(remote.info.appearance as Appearance),
      }));
  }
  onHorses: ((horses: { horse: string; owner: string }[], fresh: boolean) => void) | null = null;
  onHomes: ((homes: { lot: string; owner: string }[], fresh: boolean) => void) | null = null;
  /** A shared car appeared that this game did not have; add it to the drivable cars. */
  onCarAdded: ((vehicle: Vehicle, info: CarInfo) => void) | null = null;
  onCarRemoved: ((vehicle: Vehicle) => void) | null = null;
  /** An aircraft blew up here. */
  onWreck: ((at: THREE.Vector3, vehicle: Vehicle | null) => void) | null = null;
  /** Another player's tank, or the police's after them, fired. */
  onShell: ((from: THREE.Vector3, way: THREE.Vector3, live: boolean) => void) | null = null;
  shell(from: THREE.Vector3, way: THREE.Vector3, police: boolean) {
    this.send({ type: 'shell', from: from.toArray(), way: way.toArray(), police });
  }
  /** Tell whoever the police tank at (x, z) is after that a blast hit it. */
  hitArmor(x: number, z: number, direct: boolean) {
    for (const [owner, remote] of this.remotes)
      if (
        remote.police?.cars.some(
          ({ car }) => car.armor && Math.hypot(car.position.x - x, car.position.z - z) < 0.1,
        )
      )
        this.send({ type: 'cop-hit', owner, x, z, damage: direct ? 250 : 200 });
  }
  /** Any shared car went away, ours included. */
  onCarGone: ((id: string, vehicle: Vehicle) => void) | null = null;
  /** Seats changed: the game checks whether it still has the one it thinks it has. */
  onCarChanged: ((car: NetCar) => void) | null = null;
  /** Another player got in or out on this side (−1 the driver's). */
  onDoor: ((vehicle: Vehicle, side: -1 | 1) => void) | null = null;
  onPed: ((event: PedEvent) => void) | null = null;
  onPeds: ((peds: { i: number; health: number }[]) => void) | null = null;
  /** The server's traffic and creatures near this player, as flat numbers. */
  onNpcs:
    ((traffic: number[], creatures: number[], gunmen: number[], wild: number[]) => void) | null =
    null;
  onMauled: ((i: number, damage: number) => void) | null = null;
  /** A guard or a King fired; `damage` is what it does to this player (0: a miss, or not them). */
  onGunfire: ((index: number, to: THREE.Vector3, damage: number) => void) | null = null;
  onGunmanDown: ((index: number, mine: boolean) => void) | null = null;
  /** Cash and pistols on the ground, the same ones for everyone. */
  onDrops: ((drops: Drop[]) => void) | null = null;
  onDropGone: ((id: number, mine: boolean) => void) | null = null;
  /** Which shop and bank staff are dead right now. */
  onStaff: ((down: string[]) => void) | null = null;
  /** The street people another player is fighting. */
  onBrawl: ((list: number[]) => void) | null = null;
  /** Another player shot an officer who is after this one. */
  onCopHit: ((x: number, z: number, damage: number) => void) | null = null;
  /** This player hurt an officer chasing someone else, standing here. */
  onCopStruck: ((at: THREE.Vector3, damage: number) => void) | null = null;
  /** Another player lost health in sight. */
  onBleed: ((at: THREE.Vector3, damage: number) => void) | null = null;
  /** Solstice Bank's vault, as the server has it. */
  bank: BankView | null = null;
  onCreatureDown: ((index: number, mine: boolean) => void) | null = null;
  onBitten: ((index: number, damage: number) => void) | null = null;
  private welcomed = false;
  constructor(scene: THREE.Scene, local: LocalPlayer) {
    this.scene = scene;
    this.local = local;
    this.voice = new VoiceChat(
      (to, data) => this.send({ type: 'rtc', to, data }),
      () => this.self?.id ?? '',
    );
  }
  useReference(assets: ReferenceAssets) {
    this.assets = assets;
  }
  get online() {
    return this.status === 'online';
  }
  get players() {
    return this.roster.size;
  }
  get mode() {
    return this.wanted ? 'server' : 'off';
  }
  /** Seconds on the world's shared clock. */
  get clock() {
    return this.clockBase + (performance.now() - this.clockAt) / 1000;
  }
  /** The world's game hour (0 up to 24): everyone in it sees the same time of day. */
  get hour() {
    return hourAt(this.day, this.clock);
  }
  /**
   * A message read late (the page was busy) makes the clock look behind, never ahead, so
   * the furthest-along reading is the best one.
   */
  private syncClock(clock: number) {
    if (!Number.isFinite(clock) || clock <= this.clock) return;
    this.clockBase = clock;
    this.clockAt = performance.now();
  }
  /** Connect to the game server this page was served from. */
  connect(world = 'bay-city') {
    this.wanted = true;
    this.choice = world;
    this.open();
  }
  /** The world picked in the menu (an id from /api/worlds). */
  private choice = 'bay-city';
  /** When anything last came in, or the connection was opened (performance.now()). */
  private heardAt = 0;
  private watch: ReturnType<typeof setInterval> | null = null;
  /**
   * The server says something every few seconds. A connection gone quiet is dead, whatever
   * the browser thinks of it: give it up and open another rather than stand there stuck.
   */
  private listen() {
    this.watch ??= setInterval(() => {
      const quiet = performance.now() - this.heardAt;
      const { socket } = this;
      if (!socket || !this.wanted) return;
      if (quiet < (socket.readyState === WebSocket.OPEN ? 16_000 : 10_000)) return;
      socket.onclose = socket.onmessage = null;
      socket.close(4010);
      this.lost();
    }, 2000);
  }
  /** Back on the network: no need to wait for the next try. */
  private readonly retryNow = () => {
    if (this.wanted && !this.socket) this.open();
  };
  private open() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    // The same visit goes on where it left off, if the server still has our place.
    const query = new URLSearchParams({ world: this.choice });
    if (this.self) query.set('resume', this.self.id);
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?${query}`;
    this.setStatus('connecting');
    const socket = new WebSocket(url);
    this.socket = socket;
    this.heardAt = performance.now();
    this.listen();
    window.addEventListener('online', this.retryNow);
    socket.onmessage = (event) => {
      this.heardAt = performance.now();
      if (typeof event.data !== 'string' || event.data.length > 256 * 1024) return;
      try {
        const message = parseServerMessage(JSON.parse(event.data));
        if (message) this.receive(message);
      } catch (error) {
        console.warn('A message from the server could not be used:', error);
      }
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (event.code === 4000) {
        this.wanted = false;
        this.clearWorld();
        this.setStatus('error', 'You signed in from another tab. This one is now offline.');
        return;
      }
      // Blocked by an admin: coming back would only be refused.
      if (event.code === 4003) {
        this.wanted = false;
        this.clearWorld();
        this.setStatus('error', 'This account has been blocked from Bay City.');
        return;
      }
      if (!this.wanted) return this.setStatus('offline');
      this.lost();
    };
  }
  /** Whether the account is still signed in; asked after a few tries that led nowhere. */
  signedIn: (() => Promise<boolean>) | null = null;
  /**
   * The line dropped. The world stays as it was on this screen, car and all, while another
   * is opened: at once the first time, then with growing pauses.
   */
  private lost() {
    this.socket = null;
    const delay = this.retry ? Math.min(8000, 700 * 2 ** this.retry) : 150;
    this.retry++;
    this.setStatus('connecting', this.retry > 2 ? 'Connection lost · Reconnecting…' : undefined);
    if (this.retry === 4)
      void this.signedIn?.()
        .then((yes) => {
          if (yes || !this.wanted || this.online) return;
          this.disconnect();
          this.setStatus('error', 'Your sign-in ran out. Leave to the menu and sign in again.');
        })
        .catch(() => undefined);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.open(), delay);
  }
  disconnect() {
    this.wanted = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.watch) clearInterval(this.watch);
    this.watch = null;
    window.removeEventListener('online', this.retryNow);
    this.socket?.close();
    this.socket = null;
    this.voice.disable();
    this.clearWorld();
    this.setStatus('offline');
  }
  private clearWorld() {
    for (const id of [...this.remotes.keys()]) this.drop(id);
    this.roster.clear();
    for (const id of [...this.cars.keys()]) this.removeCar(id);
    this.crew = null;
    this.coop = null;
    this.bank = null;
    this.onDrops?.([]);
    this.onStaff?.([]);
    this.onCrew?.(null);
    this.onCoop?.(null);
    this.onRoster?.();
  }
  private setStatus(status: NetStatus, detail?: string) {
    this.status = status;
    this.onStatus?.(status, detail);
  }
  send(message: ClientMessage) {
    if (this.stooge?.hear(message)) return;
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
  shot(from: THREE.Vector3, to: THREE.Vector3) {
    this.send({ type: 'shot', from: [from.x, from.y, from.z], to: [to.x, to.y, to.z] });
  }
  broadcast(text: string) {
    this.send({ type: 'event', text: text.slice(0, 140) });
  }
  playerByName(name: string) {
    const wanted = name.toLowerCase();
    return [...this.roster.values()].find((p) => p.name.toLowerCase() === wanted) ?? null;
  }
  /** Where the server has this player arrive. */
  arrival: { x: number; z: number } | null = null;
  private receive(message: ServerMessage) {
    switch (message.type) {
      case 'welcome': {
        if (message.v !== PROTOCOL_VERSION) {
          this.wanted = false;
          this.socket?.close();
          this.setStatus('error', 'The server runs a different version. Reload the page.');
          return;
        }
        this.retry = 0;
        const resumed = this.self?.id === message.you.id;
        // A new visit starts from an empty street; the same one only from what has changed.
        if (!resumed) this.clearWorld();
        else {
          const here = new Set(message.players.map((p) => p.id));
          for (const id of [...this.remotes.keys()]) if (!here.has(id)) this.drop(id);
          const cars = new Set(message.cars.map((c) => c.id));
          for (const id of [...this.cars.keys()]) if (!cars.has(id)) this.removeCar(id);
          for (const remote of this.remotes.values()) remote.samples.length = 0;
        }
        this.self = message.you;
        this.arrival = message.at ?? null;
        this.world = message.world;
        this.missions = message.missions;
        this.chat = [...message.chat];
        this.day = message.day;
        this.clockBase = message.clock;
        this.clockAt = performance.now();
        this.voice.ice = message.ice as RTCIceServer[];
        this.roster.clear();
        for (const player of message.players) this.roster.set(player.id, player);
        for (const car of message.cars) this.upsertCar(car);
        const first = !this.welcomed;
        this.welcomed = true;
        this.setStatus('online');
        this.onWelcome?.(first, message.progress, message.savedAt, resumed);
        this.onPeds?.(message.peds);
        this.bank = message.bank;
        this.onDrops?.(message.drops);
        this.onStaff?.(message.staff);
        this.onHomes?.(message.homes ?? [], false);
        this.onHorses?.(message.horses ?? [], false);
        this.onPhotos?.(message.photos ?? [], false);
        this.onRoster?.();
        if (this.voice.active) this.send({ type: 'voice', enabled: true });
        return;
      }
      case 'join':
        this.roster.set(message.player.id, message.player);
        this.onRoster?.();
        return;
      case 'player':
        if (message.player.id === this.self?.id) this.self = message.player;
        else {
          this.roster.set(message.player.id, message.player);
          const remote = this.remotes.get(message.player.id);
          if (remote) this.updateInfo(remote, message.player);
        }
        this.onRoster?.();
        return;
      case 'leave':
        this.roster.delete(message.id);
        this.drop(message.id);
        this.onRoster?.();
        return;
      case 'state': {
        const info = this.roster.get(message.id);
        if (!info) return;
        let remote = this.remotes.get(message.id);
        if (!remote) {
          remote = new RemotePlayer(info);
          this.remotes.set(message.id, remote);
          this.scene.add(remote.plate.sprite);
        }
        const { type: _type, id: _id, ...state } = message;
        const sample: Sample = { ...state, at: remote.arrival(state.t) };
        if (sample.vehicle && !isVehicleKind(sample.vehicle.kind)) delete sample.vehicle;
        if (sample.vehicle) this.ensureCar(sample.vehicle, message.id, state);
        if (state.cops) {
          remote.police ??= new RemotePolice(this.scene, this.assets);
          remote.police.apply(state.cops);
        }
        // Late snapshots that arrive after newer ones are not replayed.
        const newest = remote.samples[remote.samples.length - 1];
        if (newest && sample.at <= newest.at) return;
        remote.samples.push(sample);
        if (remote.samples.length > 20) remote.samples.shift();
        return;
      }
      case 'car':
        this.upsertCar(message.car);
        return;
      case 'car-gone':
        this.removeCar(message.id);
        return;
      case 'ped':
        this.onPed?.(message.event);
        return;
      case 'npcs':
        if (Array.isArray(message.traffic) && Array.isArray(message.creatures))
          this.onNpcs?.(
            message.traffic,
            message.creatures,
            message.gunmen ?? [],
            message.wild ?? [],
          );
        return;
      case 'gunfire':
        this.onGunfire?.(
          message.i,
          new THREE.Vector3(...message.to),
          message.target === this.self?.id ? message.damage : 0,
        );
        return;
      case 'gunman-down':
        this.onGunmanDown?.(message.i, message.by === this.self?.id);
        return;
      case 'bank':
        this.bank = message.bank;
        return;
      case 'drop':
        this.onDrops?.([message.drop]);
        return;
      case 'drop-gone':
        this.onDropGone?.(message.id, message.by === this.self?.id);
        return;
      case 'staff':
        this.onStaff?.(message.down);
        return;
      case 'brawl':
        if (Array.isArray(message.list)) this.onBrawl?.(message.list);
        return;
      case 'cop-hit':
        this.onCopHit?.(message.x, message.z, message.damage);
        return;
      case 'car-roll': {
        const car = this.cars.get(message.id);
        if (!car) return;
        const { x, y, z, angle, air } = message;
        Object.assign(car.info, { x, y, z, angle, air });
        car.rolling = message.speed;
        return;
      }
      case 'car-wrecked': {
        const vehicle = this.cars.get(message.id)?.vehicle ?? null;
        this.onWreck?.(new THREE.Vector3(message.x, message.y, message.z), vehicle);
        return;
      }
      case 'mauled':
        this.onMauled?.(message.i, message.damage);
        return;
      case 'creature-down':
        this.onCreatureDown?.(message.i, message.by === this.self?.id);
        return;
      case 'bitten':
        this.onBitten?.(message.i, message.damage);
        return;
      case 'clock':
        this.syncClock(message.clock);
        return;
      case 'photo':
        this.onPhotos?.([message.photo], true);
        return;
      case 'rocket':
        this.onRocket?.(message.x, message.z, message.seed);
        return;
      case 'horses':
        this.onHorses?.(message.horses, true);
        return;
      case 'homes':
        this.onHomes?.(message.homes, true);
        return;
      case 'shot':
        this.onShot?.(new THREE.Vector3(...message.from), new THREE.Vector3(...message.to));
        return;
      case 'shell':
        this.onShell?.(
          new THREE.Vector3(...message.from),
          new THREE.Vector3(...message.way),
          message.live,
        );
        return;
      case 'hit': {
        // A blade or fist in their hand: a blow the guard may turn, from where they stand.
        const remote = this.remotes.get(message.id);
        const weapon = WEAPONS[remote?.weaponSlot ?? -1];
        const kick = !!remote?.melee.move?.bare;
        const from = remote && { x: remote.position.x, z: remote.position.z, kick };
        const melee = kick || (!!weapon && meleeWeapon(weapon));
        this.onHit?.(message.damage, from ?? null, melee, message.throw);
        return;
      }
      case 'parry':
        this.onParried?.();
        return;
      case 'emote':
        return;
      case 'chat':
        this.chat.push(message.line);
        if (this.chat.length > 60) this.chat.shift();
        this.onChat?.(message.line);
        return;
      case 'voice-peers':
        this.voice.setPeers(message.peers);
        return;
      case 'rtc':
        void this.voice.signal(message.from, message.data);
        return;
      case 'crew':
        this.crew = message.crew;
        this.onCrew?.(message.crew);
        return;
      case 'invite':
        this.onInvite?.(message.from, message.name);
        return;
      case 'coop':
        this.coop = message.mission;
        this.onCoop?.(message.mission);
        return;
      case 'coop-result':
        this.onCoopResult?.(message.title, message.passed, message.detail);
        return;
      case 'race-result':
        this.onRaceResult?.(message.racers, message.purse);
        return;
      case 'duel-result':
        this.onDuelResult?.(message.fighters, message.purse);
        return;
      case 'held':
        this.onHeld?.(message.cash, message.reason);
        return;
      case 'reward':
        this.onReward?.(message.cash, message.xp, message.reason);
        return;
      case 'saved':
        this.onSaved?.(message.at);
        return;
      case 'notice':
        this.onNotice?.(message.text);
        return;
      case 'error':
        this.onNotice?.(message.reason);
        return;
    }
  }

  // ----- shared cars ------------------------------------------------------------------

  private upsertCar(info: CarInfo) {
    let car = this.cars.get(info.id);
    if (car) {
      const before = car.info;
      car.info = info;
      if (info.driver) delete car.rolling;
      // Doors open and shut as other players get in and out.
      const self = this.self?.id;
      if (before.driver !== info.driver && self !== (info.driver ?? before.driver))
        this.onDoor?.(car.vehicle, -1);
      else if (
        before.passengers.length !== info.passengers.length &&
        ![...before.passengers, ...info.passengers].some(
          (id) => id === self && before.passengers.includes(id) !== info.passengers.includes(id),
        )
      )
        this.onDoor?.(car.vehicle, 1);
    } else {
      if (!isVehicleKind(info.kind)) return;
      const vehicle = new Vehicle(
        this.scene,
        6000 + this.cars.size,
        info.color,
        info,
        info.angle,
        info.kind,
      );
      if (vehicle.horse) vehicle.horse.spec = horseOfCar(info.source);
      vehicle.position.y = info.y;
      vehicle.netId = info.id;
      vehicle.parked = true;
      vehicle.orient((x, z) => this.ground(x, z, info.y + 0.5));
      car = { info, vehicle, local: false };
      this.cars.set(info.id, car);
      this.onCarAdded?.(vehicle, info);
    }
    this.onCarChanged?.(car);
  }
  /** A player drives a car we have not heard of yet: show it until the server's note. */
  private ensureCar(
    vehicle: { id: string; kind: string; color: number },
    driver: string,
    pose: CarPose,
  ) {
    if (this.cars.has(vehicle.id)) return;
    this.upsertCar({ ...vehicle, ...pose, driver, passengers: [] });
  }
  private removeCar(id: string) {
    const car = this.cars.get(id);
    if (!car) return;
    this.cars.delete(id);
    car.vehicle.netId = null;
    // A car this player is driving stays under them, whoever shared it first.
    const driving = !!this.self && car.info.driver === this.self.id;
    if (!car.local && !driving) {
      car.vehicle.mesh.removeFromParent();
      this.onCarRemoved?.(car.vehicle);
    }
    this.onCarGone?.(id, car.vehicle);
  }
  /**
   * Share one of this game's own cars (a street car, the driveway car): from now on it is
   * parked where it is left for everyone, and anyone can drive it or ride along.
   */
  claim(vehicle: Vehicle, seat: 'driver' | 'passenger' | null, source?: number) {
    const self = this.self;
    if (!self || !this.online) return null;
    const id = `${self.id}.${++this.carCount}`;
    const info: CarInfo = {
      id,
      kind: vehicle.kind,
      color: vehicle.color,
      x: vehicle.position.x,
      y: vehicle.position.y,
      z: vehicle.position.z,
      angle: vehicle.angle,
      driver: seat === 'driver' ? self.id : null,
      passengers: seat === 'passenger' ? [self.id] : [],
      ...(source !== undefined ? { source } : {}),
    };
    vehicle.netId = id;
    this.cars.set(id, { info, vehicle, local: true });
    this.send({ type: 'car-claim', car: info, seat });
    return id;
  }
  /** Take a seat in a shared car; the server has the last word if two players race for it. */
  enter(id: string, seat: 'driver' | 'passenger') {
    const car = this.cars.get(id);
    const self = this.self?.id;
    if (!car || !self) return false;
    const info = car.info;
    if (seat === 'driver') {
      if (info.driver && info.driver !== self) return false;
      info.passengers = info.passengers.filter((p) => p !== self);
      info.driver = self;
    } else if (!info.passengers.includes(self)) info.passengers.push(self);
    this.send({ type: 'car-enter', id, seat });
    return true;
  }
  exit(id: string, pose: CarPose) {
    const car = this.cars.get(id);
    const self = this.self?.id;
    if (!car || !self) return;
    if (car.info.driver === self) {
      car.info.driver = null;
      Object.assign(car.info, { air: undefined, ...pose });
    } else car.info.passengers = car.info.passengers.filter((p) => p !== self);
    this.send({ type: 'car-exit', id, pose });
  }
  /** Tell the others where a car this player jumped out of has rolled to. */
  roll(vehicle: Vehicle) {
    const car = this.carOf(vehicle);
    if (!car || car.info.driver) return;
    const { x, y, z } = vehicle.position;
    const air = vehicle.air?.grounded === false ? { air: vehicle.air.attitude() } : {};
    const pose = { x, y, z, angle: vehicle.angle, ...air };
    Object.assign(car.info, { air: undefined, ...pose });
    this.send({ type: 'car-roll', id: car.info.id, pose, speed: vehicle.speed });
  }
  /** Tell the others that the aircraft this player flew (or left) blew up. */
  wreck(vehicle: Vehicle) {
    const car = this.carOf(vehicle);
    if (!car) return;
    const { x, y, z } = vehicle.position;
    this.send({ type: 'car-wreck', id: car.info.id, pose: { x, y, z, angle: vehicle.angle } });
  }
  carOf(vehicle: Vehicle | null) {
    return vehicle?.netId ? (this.cars.get(vehicle.netId) ?? null) : null;
  }
  nameOf(id: string) {
    return this.roster.get(id)?.name ?? 'someone';
  }
  /** Who is in a car, by name, for prompts. */
  occupants(car: NetCar) {
    const name = (id: string) =>
      id === this.self?.id ? 'you' : (this.roster.get(id)?.name ?? 'someone');
    return {
      driver: car.info.driver ? name(car.info.driver) : null,
      riders: car.info.passengers.map(name),
    };
  }
  /** Shared cars this game does not drive: parked ones and those other players drive. */
  private animateCars(dt: number) {
    const self = this.self?.id;
    for (const car of this.cars.values()) {
      const { info, vehicle } = car;
      if (info.driver && info.driver === self) continue;
      // Rolling on after this player jumped out: the game moves it, as it does while driven.
      if (vehicle.coasting) continue;
      const driver = info.driver ? this.remotes.get(info.driver) : undefined;
      vehicle.previousPosition.copy(vehicle.position);
      if (driver?.samples.length && driver.driving === info.id) {
        vehicle.position.copy(driver.position);
        vehicle.angle = driver.angle;
        vehicle.speed = driver.speed;
        if (vehicle.air) Object.assign(vehicle.air, driver.air, { grounded: false });
        const gun = driver.samples.at(-1)?.aim;
        if (gun) vehicle.armor?.aim(gun.yaw, gun.pitch);
        vehicle.steering = damp(
          vehicle.steering,
          clamp(
            (driver.turn * 2.2) / Math.max(0.4, Math.min(1, Math.abs(driver.speed) / 9)),
            -1,
            1,
          ) * Math.sign(driver.speed || 1),
          8,
          dt,
        );
        vehicle.parked = false;
      } else {
        // Parked where it was left (or where its driver was last seen).
        const far = Math.hypot(vehicle.position.x - info.x, vehicle.position.z - info.z) > 20;
        const rate = far ? 1 : 1 - Math.exp(-dt * 6);
        vehicle.position.x += (info.x - vehicle.position.x) * rate;
        vehicle.position.y += (info.y - vehicle.position.y) * rate;
        vehicle.position.z += (info.z - vehicle.position.z) * rate;
        vehicle.angle += angleDelta(vehicle.angle, info.angle) * rate;
        vehicle.speed = damp(vehicle.speed, car.rolling ?? 0, car.rolling ? 12 : 4, dt);
        vehicle.steering = damp(vehicle.steering, 0, 4, dt);
        vehicle.parked = !info.driver;
        if (vehicle.air) {
          // Its pilot vanished in mid-air (lost their connection): it is found on the ground.
          car.adrift = info.air && !info.driver && !car.rolling ? (car.adrift ?? 0) + dt : 0;
          if (info.air && car.adrift > 1.5) {
            info.y = this.ground(info.x, info.z, info.y) + 0.05;
            delete info.air;
          }
          vehicle.air.grounded = !info.air;
          if (info.air) Object.assign(vehicle.air, info.air);
        }
      }
      if (vehicle.air)
        vehicle.air.height =
          vehicle.position.y -
          this.ground(vehicle.position.x, vehicle.position.z, vehicle.position.y);
      vehicle.orient((x, z) => this.ground(x, z, vehicle.position.y + 0.5));
      vehicle.animate(dt);
    }
  }

  // ----- other players ------------------------------------------------------------------

  private updateInfo(remote: RemotePlayer, info: PlayerInfo) {
    const before = JSON.stringify(remote.info.appearance);
    remote.info = info;
    if (remote.avatar && JSON.stringify(info.appearance) !== before) {
      remote.avatar.setAppearance(normalizeAppearance(info.appearance));
      // A new body has nothing in its hands or on its back yet.
      remote.weaponSlot = remote.backSlot = -1;
    }
  }
  private drop(id: string) {
    const remote = this.remotes.get(id);
    if (!remote) return;
    this.remotes.delete(id);
    this.guests?.drop(id);
    remote.avatar?.dispose();
    remote.pack();
    remote.holder.removeFromParent();
    remote.police?.clear();
    releaseWeapon(remote.weapon);
    releaseWeapon(remote.back);
    remote.plate.dispose();
  }
  update(dt: number) {
    this.now += dt;
    if (this.stooge) for (const remote of this.remotes.values()) this.animate(remote, dt);
    if (this.status !== 'online') return;
    this.sendTimer -= dt;
    if (this.sendTimer <= 0) {
      this.sendTimer = 1 / 12;
      const snapshot = this.local.snapshot();
      // The police ride along a few times a second; positions go every time.
      if (snapshot.cops && this.sends++ % 3) delete snapshot.cops;
      this.send({ type: 'state', ...snapshot, t: wallClock() });
    }
    for (const remote of this.remotes.values()) this.animate(remote, dt);
    this.animateCars(dt);
    for (const remote of this.remotes.values())
      remote.police?.update(dt, (x, z, y) => this.ground(x, z, y));
  }
  private animate(remote: RemotePlayer, dt: number) {
    if (!remote.samples.length) return;
    const b = remote.follow(dt);
    remote.speed = b.speed;
    if (b.health < remote.health - 2 && !b.vehicle && !b.ride)
      this.onBleed?.(remote.position, remote.health - b.health);
    remote.health = b.health;
    remote.dead = b.dead;
    remote.wanted = b.wanted;
    remote.emote = b.emote;
    remote.driving = b.vehicle?.id ?? null;
    remote.riding = b.ride ?? null;
    const car = this.cars.get(remote.driving ?? remote.riding ?? '');
    const seated = !!car;
    if (!remote.avatar && this.assets) {
      remote.avatar = new Avatar(
        this.assets,
        normalizeAppearance(remote.info.appearance as Appearance),
      );
      this.scene.add(remote.avatar.root);
    }
    // Name tags stack above a car with several people in it.
    const seat =
      car && remote.riding ? Math.max(1, car.info.passengers.indexOf(remote.info.id) + 1) : 0;
    const avatar = remote.avatar;
    if (avatar) {
      // Whoever drives or rides sits in their seat, seen through the windows.
      const inside = seated && car.vehicle.referenceModel;
      // Up a tree: the body lies along the wood, tipped as they sent it.
      const climb = seated ? undefined : b.climb;
      avatar.root.visible = !seated || inside;
      avatar.setPlain(plainer(fromCamera(remote.position), avatar.isPlain));
      remote.deadTime = b.dead ? remote.deadTime + dt : 0;
      avatar.fade(b.dead ? (remote.deadTime - REST) / DISSOLVE : 0);
      // On a bike's pillion with a gun, they turn in the seat to point it where they aim.
      const gunner = inside && car.vehicle.open && !!b.aim && firearm(WEAPONS[b.weapon]) && !b.dead;
      remote.weapon.visible = gunner || (!seated && (!climb || climb.perch));
      if (inside)
        seatOccupant(
          avatar,
          car.vehicle,
          seat,
          dt,
          gunner && b.aim
            ? { yaw: b.aim.yaw, pitch: b.aim.pitch, armed: true, aiming: true, attack: 0 }
            : null,
        );
      else {
        if (avatar.root.parent !== this.scene) this.scene.add(avatar.root);
        avatar.root.rotation.set(climb?.pitch ?? 0, remote.angle, climb?.roll ?? 0, 'YXZ');
        avatar.root.position.set(0, -0.3, 0).applyEuler(avatar.root.rotation).add(remote.position);
      }
      if (b.weapon !== remote.weaponSlot && this.assets) {
        remote.weaponSlot = b.weapon;
        releaseWeapon(remote.weapon);
        remote.weapon.add(weaponModel(WEAPONS[b.weapon] ?? WEAPONS[FISTS], this.assets));
        avatar.mountWeapon(remote.weapon, WEAPONS[b.weapon]?.kind);
      }
      const back = b.back ?? -1;
      if (back !== remote.backSlot && this.assets) {
        remote.backSlot = back;
        releaseWeapon(remote.back);
        remote.back.removeFromParent();
        const slung = WEAPONS[back];
        if (slings(slung)) {
          remote.back.add(weaponModel(slung!, this.assets));
          avatar.sling(remote.back, slung!.kind);
        }
      }
      const drawn = remote.drawn;
      remote.drawn = b.draw ?? 0;
      if (drawn > 0.25 && !remote.drawn && WEAPONS[b.weapon]?.kind === 'bow' && !b.dead) {
        const { x, y, z } = remote.position;
        // `aim` is up from level here.
        const up = remote.drawnUp;
        const flat = Math.cos(up);
        this.onLoose?.(
          new THREE.Vector3(x - Math.sin(b.angle) * 0.35, y + 1.22, z - Math.cos(b.angle) * 0.35),
          new THREE.Vector3(-Math.sin(b.angle) * flat, Math.sin(up), -Math.cos(b.angle) * flat),
          drawn,
        );
      }
      if (remote.drawn) remote.drawnUp = b.aim?.pitch ?? 0;
      const armed = firearm(WEAPONS[b.weapon]);
      if (climb) {
        remote.climbPhase += (Math.abs(climb.rate) * dt * Math.PI * 2) / (climb.ladder ? 0.6 : 0.9);
        if (climb.perch)
          avatar.perch(dt, {
            armed: armed && b.aiming,
            aiming: b.aiming,
            sword: WEAPONS[b.weapon]?.kind === 'sword',
          });
        else if (climb.ladder) avatar.ladder(remote.climbPhase, dt);
        else avatar.climb(remote.climbPhase, dt);
      } else if (!inside) {
        const sword = WEAPONS[b.weapon]?.kind === 'sword';
        if (b.dive && !b.dead) {
          this.hang(remote, avatar, b.dive, dt);
          return this.nameplate(remote, null, 0);
        }
        remote.pack();
        const { id } = remote.info;
        if (
          this.guests?.ride(
            id,
            avatar,
            b.dead ? undefined : b.fair,
            remote.position,
            remote.angle,
            dt,
            this.clock,
          )
        ) {
          remote.weapon.visible = false;
          return this.nameplate(remote, null, 0);
        }
        remote.melee.update(dt, b.dead ? undefined : b.move);
        const move = remote.melee.move;
        const scene = remote.sceneAt(b);
        if (scene) {
          // Thrown, tumbling, or on their way into a car.
          const fallen = scene.clip === 'Death01' ? clamp((scene.time - 0.6) / 0.6, 0, 1) : 0;
          const p = remote.position;
          placeBody(
            avatar.root,
            p.x,
            p.y - 0.28,
            p.z,
            remote.angle,
            scene.pitch,
            fallen,
            scene.roll,
          );
          remote.weapon.visible = false;
          avatar.pose(0, 0, false, 0, false, dt, {
            move: { clip: scene.clip, time: scene.time, body: true },
          });
        } else {
          const task =
            b.drill && !b.dead && !move && Math.abs(remote.speed) < 1
              ? (this.taskAt?.(remote.position) ?? null)
              : null;
          avatar.pose(
            0,
            b.dead || move ? 0 : Math.abs(remote.speed),
            armed && b.aiming,
            0,
            false,
            dt,
            {
              dead: b.dead,
              aiming: b.aiming,
              sword: sword && !task,
              clip: task
                ? taskClip(task)
                : isEmote(remote.emote)
                  ? EMOTES[remote.emote]
                  : undefined,
              move: move ? movePose(move, remote.melee.time) : undefined,
              stance: b.ready && !armed ? (sword ? 'sword' : 'fists') : undefined,
              block: !!b.guard,
              pitch: b.draw ? -(b.aim?.pitch ?? 0) : 0,
              bow:
                WEAPONS[b.weapon]?.kind === 'bow' && !task
                  ? { draw: b.draw ?? 0, raised: b.aiming || !!b.draw, nocked: true }
                  : undefined,
            },
          );
          if (task) {
            handsOn(avatar, task, this.clock % 1000);
            remote.weapon.visible = false;
          }
        }
        this.guests?.carry(id, avatar, b.fair, remote.angle);
        if (id === this.bank?.driller && !b.dead && !scene && Math.abs(remote.speed) < 1)
          if (this.onDriller?.(avatar, remote.position)) remote.weapon.visible = false;
      }
    }
    this.nameplate(remote, car ?? null, seat);
  }
  /** Falling or under a parachute: the body and its canopy turn together. */
  private hang(remote: RemotePlayer, avatar: Avatar, dive: DivePose, dt: number) {
    const { holder } = remote;
    if (holder.parent !== this.scene) this.scene.add(holder);
    if (avatar.root.parent !== holder) holder.add(avatar.root);
    holder.position.copy(remote.position);
    holder.rotation.y = remote.angle;
    remote.weapon.visible = false;
    if (dive.open > 0 && !remote.chute) {
      remote.chute = new Parachute(seedOf(remote.info.id));
      holder.add(remote.chute.root);
    }
    hangBody(avatar, remote.chute, dive, this.now, dt);
  }
  /** Kept in step with what the plate says; where it hangs is settled in `plates`. */
  private nameplate(remote: RemotePlayer, car: NetCar | null, seat: number) {
    const { plate, info } = remote;
    plate.state.name = info.name;
    plate.state.crewmate = this.isCrewmate(info.id);
    plate.state.speaking = this.voice.speaking(info.id);
    plate.state.passive = info.passive;
    plate.state.wanted = remote.wanted;
    plate.state.health = remote.health;
    remote.car = car;
    remote.seat = seat;
  }
  private readonly headAt = new THREE.Vector3();
  /**
   * Hang everyone's name over their head, once the camera and every car are where this frame
   * will draw them. `own`: the vehicle this player is in, whose driver and passengers are
   * right beside them.
   */
  plates(
    dt: number,
    camera: THREE.PerspectiveCamera,
    own: Vehicle | null,
    inside: boolean,
    blocked: (point: THREE.Vector3) => boolean,
  ) {
    const plates: Nameplate[] = [];
    for (const remote of this.remotes.values()) {
      const { plate, avatar, car } = remote;
      plates.push(plate);
      // From inside the car a name would sit across the view: they are beside you.
      plate.hidden = !remote.samples.length || remote.dead || (inside && car?.vehicle === own);
      if (car) {
        // Over their own seat, just clear of the roof.
        const { vehicle } = car;
        vehicle.seatEye(remote.seat, this.headAt);
        vehicle.mesh.updateWorldMatrix(true, true);
        this.headAt.y += vehicle.open ? 0.45 : 0.75;
        plate.anchor.copy(this.headAt).applyMatrix4(vehicle.body.matrixWorld);
      } else if (avatar?.root.visible) {
        avatar.jointPosition('Head', this.headAt);
        // The height of the head without its bob: only a crouch or a climb brings it down.
        plate.anchor.copy(remote.position);
        plate.anchor.y += THREE.MathUtils.clamp(this.headAt.y - 0.3, 0.6, 1.5) > 1.2 ? 1.72 : 1.2;
      } else plate.anchor.copy(remote.position).y += 1.72;
    }
    layoutPlates(plates, camera, dt, blocked);
  }
  /** The shared car this player is in, if any: nobody shoots their own driver or passengers. */
  aboard: string | null = null;
  /** Bullets can hit other players; the victim's client applies the damage. */
  raycast(ray: THREE.Ray, range: number, box: THREE.Box3, point: THREE.Vector3) {
    let best: string | null = null,
      distance = range,
      stands: { x: number; z: number; feet: number } | undefined;
    for (const [id, remote] of this.remotes) {
      if (remote.dead || !remote.samples.length || remote.info.passive) continue;
      if (this.aboard && (remote.driving ?? remote.riding) === this.aboard) continue;
      const r = remote.driving || remote.riding ? 1.2 : 0.4;
      box.min.set(remote.position.x - r, remote.position.y - 0.3, remote.position.z - r);
      box.max.set(remote.position.x + r, remote.position.y + 1.6, remote.position.z + r);
      if (ray.intersectBox(box, point)) {
        const d = ray.origin.distanceTo(point);
        if (d < distance) {
          distance = d;
          best = id;
          const { x, y, z } = remote.position;
          stands = r < 1 ? { x, z, feet: y - 0.3 } : undefined;
        }
      }
    }
    // So can the helicopters and jets after them: a passenger's guns are their pilot's defence.
    for (const [owner, remote] of this.remotes)
      remote.police?.cars.forEach(({ car }, i) => {
        if (!car.air) return;
        const { x, y, z } = car.position;
        box.min.set(x - 2.6, y + 0.2, z - 2.6);
        box.max.set(x + 2.6, y + 3, z + 2.6);
        if (!ray.intersectBox(box, point)) return;
        const d = ray.origin.distanceTo(point);
        if (d < distance) {
          distance = d;
          best = `${CRAFT}${owner}:${i}`;
          stands = undefined;
        }
      });
    // Officers after another player can be shot too: that player's game takes the damage.
    for (const [owner, remote] of this.remotes)
      remote.police?.officers.forEach((officer, i) => {
        if (officer.mode === 2) return;
        const { x, y, z } = officer.position;
        box.min.set(x - 0.4, y, z - 0.4);
        box.max.set(x + 0.4, y + 1.85, z + 0.4);
        if (!ray.intersectBox(box, point)) return;
        const d = ray.origin.distanceTo(point);
        if (d < distance) {
          distance = d;
          best = `${OFFICER}${owner}:${i}`;
          stands = { x, z, feet: y };
        }
      });
    return { id: best, distance, stands };
  }
  hit(id: string, damage: number) {
    if (id.startsWith(CRAFT)) {
      const [owner, index] = id.slice(CRAFT.length).split(':');
      const car = this.remotes.get(owner)?.police?.cars[Number(index)]?.car;
      if (car)
        this.send({
          type: 'cop-hit',
          owner,
          x: car.position.x,
          z: car.position.z,
          damage: Math.min(190, damage),
        });
      return;
    }
    if (id.startsWith(OFFICER)) {
      const [owner, index] = id.slice(OFFICER.length).split(':');
      const officer = this.remotes.get(owner)?.police?.officers[Number(index)];
      if (!officer) return;
      const { x, z } = officer.position;
      this.send({ type: 'cop-hit', owner, x, z, damage: Math.min(250, damage) });
      this.onCopStruck?.(officer.position, damage);
      return;
    }
    this.send({ type: 'hit', target: id, damage: Math.min(250, Math.max(0, damage)) });
  }
  /** Somebody on foot in arm's reach, within `cone` of the way (x, z) faces: to be thrown. */
  within(at: { x: number; y: number; z: number }, angle: number, reach: number, cone: number) {
    let best: { id: string; x: number; z: number } | null = null;
    for (const [id, remote] of this.remotes) {
      if (remote.dead || remote.info.passive || remote.driving || remote.riding) continue;
      const { x, y, z } = remote.position;
      const dx = x - at.x,
        dz = z - at.z,
        d = Math.hypot(dx, dz);
      if (d >= reach || Math.abs(y - at.y) > 1.2) continue;
      if (Math.abs(angleDelta(angle, Math.atan2(-dx, -dz))) > cone) continue;
      reach = d;
      best = { id, x, z };
    }
    return best;
  }
  /** Throw another player off their feet, this way (m/s). */
  throwPlayer(id: string, damage: number, x: number, z: number) {
    this.send({ type: 'hit', target: id, damage: Math.min(250, damage), throw: { x, z } });
  }
  /** Another player's health as last heard. */
  healthOf(id: string) {
    return this.remotes.get(id)?.health;
  }
  isCrewmate(id: string) {
    return !!this.crew?.members.some((m) => m.id === id);
  }
  /** Where another player walks, and which way; null in a car or out of sight. */
  walking(id: string) {
    const remote = this.remotes.get(id);
    if (!remote?.samples.length || remote.driving || remote.samples.at(-1)!.ride) return null;
    const { x, y, z } = remote.position;
    return { x, y, z, angle: remote.angle };
  }
  /** The car another player is in, driving or not. */
  carWith(id: string) {
    const remote = this.remotes.get(id);
    return this.cars.get(remote?.driving ?? remote?.riding ?? '')?.vehicle ?? null;
  }
  /** Another player's body, while they are seen on foot. */
  avatarOf(id: string) {
    return this.remotes.get(id)?.avatar ?? null;
  }
  positionOf(id: string) {
    const remote = this.remotes.get(id);
    return remote?.samples.length ? remote.position : null;
  }
  /** Map blips for other players. */
  get blips() {
    return [...this.remotes.values()]
      .filter((r) => r.samples.length)
      .map((r) => {
        const car = this.cars.get(r.driving ?? r.riding ?? '');
        return {
          id: r.info.id,
          x: r.position.x,
          z: r.position.z,
          angle: r.angle,
          name: r.name,
          crew: this.isCrewmate(r.info.id),
          seat: car
            ? `${r.driving ? 'driving' : 'riding in'} a ${car.vehicle.name}`
            : r.dead
              ? 'wasted'
              : '',
        };
      });
  }
  /** The cruisers chasing other players nearby. */
  get copCars() {
    return [...this.remotes.values()].flatMap((r) => r.police?.cars.map((c) => c.car) ?? []);
  }
  /** The police chasing other players nearby, for the map. */
  get copBlips() {
    return [...this.remotes.values()].flatMap((r) => r.police?.blips ?? []);
  }
  /** For diagnostics. */
  get remotePolice() {
    return [...this.remotes.values()].reduce(
      (sum, r) => ({
        cars: sum.cars + (r.police?.cars.length ?? 0),
        officers: sum.officers + (r.police?.officers.length ?? 0),
      }),
      { cars: 0, officers: 0 },
    );
  }
}
