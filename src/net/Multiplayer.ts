import * as THREE from 'three';
import { Avatar } from '../entities/Avatar.js';
import { Vehicle } from '../entities/Vehicle.js';
import { seatOccupant } from '../entities/Seats.js';
import { isVehicleKind } from '../entities/VehicleTypes.js';
import { EMOTES, isEmote } from '../entities/Emotes.js';
import { weaponModel, releaseWeapon } from '../entities/WeaponModel.js';
import { FISTS, WEAPONS } from '../game/Weapons.js';
import { normalizeAppearance, type Appearance } from '../core/Appearance.js';
import { angleDelta, clamp, damp } from '../core/math.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import {
  PROTOCOL_VERSION,
  parseServerMessage,
  type CarInfo,
  type CarPose,
  type ChatLine,
  type ClientMessage,
  type CoopState,
  type CrewInfo,
  type CrewMission,
  type Garage,
  type HomeInfo,
  type PedEvent,
  type PlayerInfo,
  type PlayerState,
  type Progress,
  type ServerMessage,
  type TimeOfDay,
} from '../../shared/protocol.js';
import { VoiceChat } from './VoiceChat.js';
import { RemotePolice } from './RemotePolice.js';

export type NetStatus = 'offline' | 'connecting' | 'online' | 'error';
interface Sample extends PlayerState {
  at: number;
}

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
  dead = false;
  wanted = 0;
  emote: string | undefined;
  /** Hand-over-hand cycle while they climb a tree. */
  climbPhase = 0;
  /** The shared car they drive, or ride in. */
  driving: string | null = null;
  riding: string | null = null;
  police: RemotePolice | null = null;
  readonly tag: THREE.Sprite;
  private tagText = '';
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
    const turn = angleDelta(a.angle, b.angle);
    this.turn = span > 0 ? damp(this.turn, turn / span, 10, dt) : 0;
    const angle = a.angle + turn * Math.min(t, 1.5);
    this.angle += angleDelta(this.angle, angle) * (jump ? 1 : 1 - Math.exp(-dt * 25));
    return b;
  }
  constructor(info: PlayerInfo) {
    this.info = info;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 64;
    this.tag = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(canvas),
        depthTest: false,
        transparent: true,
      }),
    );
    this.tag.scale.set(3, 0.6, 1);
    this.tag.renderOrder = 10;
  }
  get name() {
    return this.info.name;
  }
  label(speaking: boolean, crewmate: boolean) {
    const text = `${speaking ? '🔊 ' : ''}${this.info.name.toUpperCase()}${this.wanted ? ' ' + '★'.repeat(this.wanted) : ''}${this.info.passive ? ' ☮' : ''}`;
    const key = `${text}|${crewmate}`;
    if (key === this.tagText) return;
    this.tagText = key;
    const material = this.tag.material as THREE.SpriteMaterial;
    const canvas = (material.map as THREE.CanvasTexture).image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 320, 64);
    ctx.fillStyle = crewmate ? 'rgba(30,70,52,.8)' : 'rgba(14,32,41,.72)';
    ctx.fillRect(8, 12, 304, 40);
    ctx.fillStyle = this.wanted ? '#ffd34d' : crewmate ? '#9ff0c0' : '#c1ee80';
    ctx.font = '600 24px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 160, 33, 292);
    material.map!.needsUpdate = true;
  }
}

/** A car everyone sees. `local` cars are this game's own objects (street, driveway). */
export interface NetCar {
  info: CarInfo;
  vehicle: Vehicle;
  local: boolean;
}

export interface LocalPlayer {
  snapshot(): PlayerState;
}

/**
 * The connection to the Solstice server: other players' avatars, shared cars (parked where
 * they were left, driven or ridden by anyone), the police chasing other players, the
 * shared street crowd, gunfire, player-versus-player hits, homes, chat, crews, crew
 * missions and proximity voice.
 */
export class Multiplayer {
  status: NetStatus = 'offline';
  self: PlayerInfo | null = null;
  world = '';
  homes: HomeInfo[] = [];
  crew: CrewInfo | null = null;
  coop: CoopState | null = null;
  missions: CrewMission[] = [];
  chat: ChatLine[] = [];
  /** This player's garage at home, bay by bay. */
  garage: Garage = [];
  /** The world's time of day, the same for everyone in it. */
  time: TimeOfDay | null = null;
  /** Who is in bed now; the time moves on once that is everyone. */
  readonly asleep = new Set<string>();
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
  onWelcome: ((first: boolean, progress: Progress, savedAt: number | null) => void) | null = null;
  onShot: ((from: THREE.Vector3, to: THREE.Vector3) => void) | null = null;
  onHit: ((damage: number, from: string) => void) | null = null;
  onNotice: ((text: string) => void) | null = null;
  onChat: ((line: ChatLine) => void) | null = null;
  onHomes: ((homes: HomeInfo[]) => void) | null = null;
  onRoster: (() => void) | null = null;
  onCrew: ((crew: CrewInfo | null) => void) | null = null;
  onInvite: ((from: string, name: string) => void) | null = null;
  onCoop: ((coop: CoopState | null) => void) | null = null;
  onCoopResult: ((title: string, passed: boolean, detail: string) => void) | null = null;
  onReward: ((cash: number, xp: number, reason: string) => void) | null = null;
  /** A crew reward kept back until the police are lost (0 once it is paid or lost). */
  onHeld: ((cash: number, reason: string) => void) | null = null;
  onSaved: ((at: number) => void) | null = null;
  onSaveDenied: ((reason: string) => void) | null = null;
  onEvict: ((x: number, z: number) => void) | null = null;
  /** A shared car appeared that this game did not have; add it to the drivable cars. */
  onCarAdded: ((vehicle: Vehicle, info: CarInfo) => void) | null = null;
  onCarRemoved: ((vehicle: Vehicle) => void) | null = null;
  /** Any shared car went away, ours included. */
  onCarGone: ((id: string, vehicle: Vehicle) => void) | null = null;
  /** Seats changed: the game checks whether it still has the one it thinks it has. */
  onCarChanged: ((car: NetCar) => void) | null = null;
  onPed: ((event: PedEvent) => void) | null = null;
  onPeds: ((peds: { i: number; health: number }[]) => void) | null = null;
  /** The server's traffic and creatures near this player, as flat numbers. */
  onNpcs: ((traffic: number[], creatures: number[]) => void) | null = null;
  onCreatureDown: ((index: number, mine: boolean) => void) | null = null;
  onBitten: ((index: number, damage: number) => void) | null = null;
  onGarage: ((garage: Garage) => void) | null = null;
  /** The world's time of day changed; `slept` when everyone sleeping moved it on. */
  onTime: ((time: TimeOfDay, slept: boolean) => void) | null = null;
  /** Someone went to bed or got up; `fresh` are those who just lay down. */
  onSleepers: ((fresh: string[]) => void) | null = null;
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
  connect() {
    this.wanted = true;
    this.open();
  }
  private open() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    this.setStatus('connecting');
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.onmessage = (event) => {
      if (typeof event.data !== 'string' || event.data.length > 64 * 1024) return;
      try {
        const message = parseServerMessage(JSON.parse(event.data));
        if (message) this.receive(message);
      } catch {
        /* Ignore malformed frames. */
      }
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.clearWorld();
      if (event.code === 4000) {
        this.wanted = false;
        this.setStatus('error', 'You signed in from another tab. This one is now offline.');
        return;
      }
      if (!this.wanted) return this.setStatus('offline');
      // Reconnect with backoff; the server keeps the house for whoever logs in next.
      const delay = Math.min(15000, 1000 * 2 ** this.retry++);
      this.setStatus('connecting', `Connection lost. Retrying in ${Math.round(delay / 1000)} s…`);
      this.retryTimer = setTimeout(() => this.open(), delay);
    };
  }
  disconnect() {
    this.wanted = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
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
    this.onCrew?.(null);
    this.onCoop?.(null);
    this.onRoster?.();
  }
  private setStatus(status: NetStatus, detail?: string) {
    this.status = status;
    this.onStatus?.(status, detail);
  }
  send(message: ClientMessage) {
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
        this.self = message.you;
        this.world = message.world;
        this.homes = message.homes;
        this.missions = message.missions;
        this.chat = [...message.chat];
        this.garage = message.garage ?? [];
        this.time = message.time ?? null;
        this.asleep.clear();
        this.clockBase = message.clock;
        this.clockAt = performance.now();
        this.voice.ice = message.ice as RTCIceServer[];
        this.roster.clear();
        for (const player of message.players) this.roster.set(player.id, player);
        for (const car of message.cars) this.upsertCar(car);
        const first = !this.welcomed;
        this.welcomed = true;
        this.setStatus('online');
        this.onWelcome?.(first, message.progress, message.savedAt);
        this.onPeds?.(message.peds);
        this.onHomes?.(this.homes);
        this.onGarage?.(this.garage);
        if (this.time) this.onTime?.(this.time, false);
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
          this.scene.add(remote.tag);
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
          this.onNpcs?.(message.traffic, message.creatures);
        return;
      case 'creature-down':
        this.onCreatureDown?.(message.i, message.by === this.self?.id);
        return;
      case 'bitten':
        this.onBitten?.(message.i, message.damage);
        return;
      case 'garage':
        this.garage = message.garage;
        this.onGarage?.(this.garage);
        return;
      case 'time':
        this.time = message.time;
        this.asleep.clear();
        this.onTime?.(message.time, message.slept);
        return;
      case 'sleepers': {
        const fresh = message.asleep.filter((id) => !this.asleep.has(id));
        this.asleep.clear();
        for (const id of message.asleep) this.asleep.add(id);
        this.onSleepers?.(fresh);
        return;
      }
      case 'clock':
        this.syncClock(message.clock);
        return;
      case 'shot':
        this.onShot?.(new THREE.Vector3(...message.from), new THREE.Vector3(...message.to));
        return;
      case 'hit':
        this.onHit?.(message.damage, this.roster.get(message.id)?.name ?? 'Someone');
        return;
      case 'emote':
        return;
      case 'homes':
        this.homes = message.homes;
        this.onHomes?.(message.homes);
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
      case 'held':
        this.onHeld?.(message.cash, message.reason);
        return;
      case 'reward':
        this.onReward?.(message.cash, message.xp, message.reason);
        return;
      case 'saved':
        this.onSaved?.(message.at);
        return;
      case 'save-denied':
        this.onSaveDenied?.(message.reason);
        return;
      case 'evict':
        this.onEvict?.(message.x, message.z);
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
    if (car) car.info = info;
    else {
      if (!isVehicleKind(info.kind)) return;
      const vehicle = new Vehicle(
        this.scene,
        6000 + this.cars.size,
        info.color,
        info,
        info.angle,
        info.kind,
      );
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
      Object.assign(car.info, pose);
    } else car.info.passengers = car.info.passengers.filter((p) => p !== self);
    this.send({ type: 'car-exit', id, pose });
  }
  carOf(vehicle: Vehicle | null) {
    return vehicle?.netId ? (this.cars.get(vehicle.netId) ?? null) : null;
  }
  /** Whose garage car this is (null for ordinary cars), and whether this player may drive it. */
  keeper(car: NetCar) {
    const keeper = car.info.keeper;
    if (!keeper) return null;
    const self = this.self?.id;
    const crewmate = !!this.crew?.members.some((m) => m.id === keeper) && keeper !== self;
    return {
      mine: keeper === self,
      name: keeper === self ? 'you' : (this.roster.get(keeper)?.name ?? 'someone'),
      canDrive: keeper === self || crewmate,
    };
  }
  /** Into bed, or up again. */
  sleep(on: boolean) {
    this.send({ type: 'sleep', on });
  }
  /** Everyone in the world who is still up, by name (you first). */
  get awake() {
    const self = this.self?.id;
    const names = self && !this.asleep.has(self) ? ['you'] : [];
    for (const [id, player] of this.roster)
      if (id !== self && !this.asleep.has(id)) names.push(player.name);
    return names;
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
      const driver = info.driver ? this.remotes.get(info.driver) : undefined;
      vehicle.previousPosition.copy(vehicle.position);
      if (driver?.samples.length && driver.driving === info.id) {
        vehicle.position.copy(driver.position);
        vehicle.angle = driver.angle;
        vehicle.speed = driver.speed;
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
        vehicle.speed = damp(vehicle.speed, 0, 4, dt);
        vehicle.steering = damp(vehicle.steering, 0, 4, dt);
        vehicle.parked = !info.driver;
      }
      vehicle.orient((x, z) => this.ground(x, z, vehicle.position.y + 0.5));
      vehicle.animate(dt);
    }
  }

  // ----- other players ------------------------------------------------------------------

  private updateInfo(remote: RemotePlayer, info: PlayerInfo) {
    const before = JSON.stringify(remote.info.appearance);
    remote.info = info;
    if (remote.avatar && JSON.stringify(info.appearance) !== before)
      remote.avatar.setAppearance(normalizeAppearance(info.appearance));
  }
  private drop(id: string) {
    const remote = this.remotes.get(id);
    if (!remote) return;
    this.remotes.delete(id);
    remote.avatar?.dispose();
    remote.police?.clear();
    releaseWeapon(remote.weapon);
    remote.tag.removeFromParent();
    (remote.tag.material as THREE.SpriteMaterial).map?.dispose();
    remote.tag.material.dispose();
  }
  update(dt: number) {
    this.now += dt;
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
      remote.weapon.visible = !seated && (!climb || climb.perch);
      if (inside) seatOccupant(avatar, car.vehicle, seat, dt);
      else {
        if (avatar.root.parent !== this.scene) this.scene.add(avatar.root);
        avatar.root.rotation.set(climb?.pitch ?? 0, remote.angle, climb?.roll ?? 0, 'YXZ');
        avatar.root.position.set(0, -0.3, 0).applyEuler(avatar.root.rotation).add(remote.position);
      }
      if (b.weapon !== remote.weaponSlot && this.assets) {
        remote.weaponSlot = b.weapon;
        releaseWeapon(remote.weapon);
        remote.weapon.add(weaponModel(WEAPONS[b.weapon] ?? WEAPONS[FISTS], this.assets));
        avatar.mountWeapon(remote.weapon, WEAPONS[b.weapon]?.kind === 'sword');
      }
      const armed = !!WEAPONS[b.weapon]?.magazine;
      if (climb) {
        remote.climbPhase += (Math.abs(climb.rate) * dt * Math.PI * 2) / 0.9;
        if (climb.perch)
          avatar.perch(dt, {
            armed: armed && b.aiming,
            aiming: b.aiming,
            sword: WEAPONS[b.weapon]?.kind === 'sword',
          });
        else avatar.climb(remote.climbPhase, dt);
      } else if (!inside)
        avatar.pose(0, b.dead ? 0 : Math.abs(remote.speed), armed && b.aiming, 0, false, dt, {
          dead: b.dead,
          aiming: b.aiming,
          sword: WEAPONS[b.weapon]?.kind === 'sword',
          clip: isEmote(remote.emote) ? EMOTES[remote.emote] : undefined,
        });
    }
    const crewmate = !!this.crew?.members.some((m) => m.id === remote.info.id);
    remote.label(this.voice.speaking(remote.info.id), crewmate);
    const at = car ? car.vehicle.position : remote.position;
    remote.tag.position.set(at.x, at.y + (seated ? 2.4 + seat * 0.55 : 2.1), at.z);
  }
  /** Bullets can hit other players; the victim's client applies the damage. */
  raycast(ray: THREE.Ray, range: number, box: THREE.Box3, point: THREE.Vector3) {
    let best: string | null = null,
      distance = range;
    for (const [id, remote] of this.remotes) {
      if (remote.dead || !remote.samples.length || remote.info.passive) continue;
      const r = remote.driving || remote.riding ? 1.2 : 0.4;
      box.min.set(remote.position.x - r, remote.position.y - 0.3, remote.position.z - r);
      box.max.set(remote.position.x + r, remote.position.y + 1.6, remote.position.z + r);
      if (ray.intersectBox(box, point)) {
        const d = ray.origin.distanceTo(point);
        if (d < distance) {
          distance = d;
          best = id;
        }
      }
    }
    return { id: best, distance };
  }
  hit(id: string, damage: number) {
    this.send({ type: 'hit', target: id, damage: Math.min(250, Math.max(0, damage)) });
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
          crew: !!this.crew?.members.some((m) => m.id === r.info.id),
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
