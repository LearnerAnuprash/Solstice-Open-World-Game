// The shared world: who is online, where they are, their homes, chat, voice neighbors,
// crews and co-op jobs. Players are split into worlds of up to 16.
import { randomBytes } from 'node:crypto';
import type { Socket } from './websocket.ts';
import type { Store, ProfileRow } from './db.ts';
import { CoopMission, MISSIONS, missionCards, type Member } from './coop.ts';
import { CreatureSim, TrafficSim, type Siege, type Walker } from './npcs.ts';
import {
  GARAGE,
  HOME_PLOTS,
  SUBURB,
  bayAt,
  garageBay,
  garageKeypad,
  homeAt,
  homeDoor,
  homeSpawn,
  inGarage,
  insideHome,
} from '../shared/homes.ts';
import { NPC_RANGE, TRAFFIC_CARS } from '../shared/npcs.ts';
import {
  ECONOMY,
  LIMITS,
  PROTOCOL_VERSION,
  WEAPON_PRICES,
  parseLoadout,
  TIMES_OF_DAY,
  parseClientMessage,
  passengerSeats,
  type Appearance,
  type CarInfo,
  type CarPose,
  type ChatLine,
  type ClientMessage,
  type CrewInfo,
  type Garage,
  type HomeInfo,
  type PedEvent,
  type PlayerInfo,
  type PlayerState,
  type Progress,
  type ServerMessage,
  type TimeOfDay,
} from '../shared/protocol.ts';

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}
/** The STUN/TURN servers for one account; TURN credentials are minted per player. */
export type IceProvider = (userId: number) => IceServer[];

export class Player {
  readonly id = randomBytes(9).toString('base64url');
  state: PlayerState;
  home = -1;
  voice = false;
  passive = false;
  crew: Crew | null = null;
  readonly invites = new Map<string, number>();
  readonly voicePeers = new Set<string>();
  readonly chatTimes: number[] = [];
  readonly eventTimes: number[] = [];
  readonly pedTimes: number[] = [];
  readonly hitTimes: number[] = [];
  /** Cars kept at home, bay by bay; saved to the account as soon as it changes. */
  garage: Garage = Array.from({ length: LIMITS.garage }, () => null);
  /** Where this player lay down to sleep, while they are in bed. */
  bed: { x: number; z: number } | null = null;
  /** Server-granted money and xp since the last save, so saves can be checked. */
  granted = { cash: 0, xp: 0 };
  paid = 0;
  /** A crew reward waiting until this player has lost the police; lost if they go down. */
  held: { cash: number; xp: number; reason: string } | null = null;
  /**
   * Money the client may have earned on its own (heists, solo missions) that a save can
   * still add: a bank job's worth, refilling slowly. Each save uses up what it gained.
   */
  allowance = EARN_BURST;
  lastSaveCheck = Date.now();
  messages = 0;
  messageWindow = Date.now();
  readonly userId: number;
  name: string;
  appearance: Appearance;
  progress: Progress;
  savedAt: number | null;
  readonly socket: Socket;
  constructor(
    userId: number,
    name: string,
    appearance: Appearance,
    progress: Progress,
    savedAt: number | null,
    socket: Socket,
  ) {
    this.userId = userId;
    this.name = name;
    this.appearance = appearance;
    this.progress = progress;
    this.savedAt = savedAt;
    this.socket = socket;
    this.state = {
      x: 0,
      y: 0,
      z: 0,
      angle: 0,
      speed: 0,
      weapon: 0,
      aiming: false,
      dead: false,
      health: 100,
      wanted: 0,
    };
  }
  info(): PlayerInfo {
    return {
      id: this.id,
      name: this.name,
      appearance: this.appearance,
      home: this.home,
      passive: this.passive,
      voice: this.voice,
    };
  }
  send(message: ServerMessage) {
    this.socket.send(JSON.stringify(message));
  }
  member(): Member {
    return {
      id: this.id,
      name: this.name,
      x: this.state.x,
      z: this.state.z,
      driving: this.state.vehicle?.id ?? null,
      riding: this.state.ride ?? null,
      dead: this.state.dead,
    };
  }
}

/** What saves may add beyond server-paid rewards: one bank job at once, then slowly more. */
const EARN_BURST = ECONOMY.bankTake + 500;
const EARN_PER_MINUTE = 300;

/** A shared car and when it last changed hands, for evicting old ones. */
interface Car extends CarInfo {
  /** The player who last drove it; their cars go when they leave. */
  owner: string | null;
  touched: number;
}
/** Garage cars belong to their keeper: they are never evicted or handed on. */
const kept = (car: Car) => car.keeper !== undefined;
const garageId = (player: Player, slot: number) => `${player.id}.g${slot}`;
const publicCar = ({ owner: _owner, touched: _touched, ...car }: Car): CarInfo => car;

class Crew {
  readonly id = randomBytes(6).toString('base64url');
  readonly members: Player[] = [];
  mission: CoopMission | null = null;
  lastBroadcast = 0;
  leader: Player;
  constructor(leader: Player) {
    this.leader = leader;
    this.members.push(leader);
  }
  info(): CrewInfo {
    return {
      id: this.id,
      leader: this.leader.id,
      members: this.members.map((m) => ({ id: m.id, name: m.name })),
    };
  }
}

/** Milliseconds without any message or pong before a connection is dropped. */
export const KEEPALIVE_TIMEOUT = 30_000;

const distance = (a: PlayerState, b: PlayerState) => Math.hypot(a.x - b.x, a.z - b.z);
const inSafeZone = (state: PlayerState) =>
  Math.hypot(state.x - SUBURB.x, state.z - SUBURB.z) < SUBURB.radius;

export class World {
  readonly players = new Map<string, Player>();
  readonly chat: ChatLine[] = [];
  readonly homes = new Map<number, Player>();
  readonly name: string;
  readonly cars = new Map<string, Car>();
  /** Hurt pedestrians by index: health and when it last changed. */
  readonly peds = new Map<number, { health: number; at: number }>();
  private readonly born = Date.now();
  private missionCars = 0;
  /** The traffic and creatures everyone here sees, moved by the server. */
  readonly traffic = new TrafficSim();
  readonly creatures = new CreatureSim();
  private simBeat = 0;
  private readonly store: Store;
  private readonly ice: IceProvider;
  constructor(name: string, store: Store, ice: IceProvider) {
    this.name = name;
    this.store = store;
    this.ice = ice;
  }
  /** Seconds since the world began; clients run pedestrians and trucks on it. */
  clock(now = Date.now()) {
    return (now - this.born) / 1000;
  }
  sendClock() {
    this.broadcast({ type: 'clock', clock: this.clock() });
  }
  get full() {
    return this.players.size >= LIMITS.worldCapacity;
  }
  broadcast(message: ServerMessage, except?: Player) {
    const text = JSON.stringify(message);
    for (const player of this.players.values())
      if (player !== except && player.socket.backlog < 256 * 1024) player.socket.send(text);
  }
  system(text: string) {
    this.say({ from: null, name: 'SOLSTICE', text, channel: 'system', at: Date.now() });
  }
  private say(line: ChatLine) {
    this.chat.push(line);
    if (this.chat.length > 40) this.chat.shift();
    this.broadcast({ type: 'chat', line });
  }
  homeList(): HomeInfo[] {
    return HOME_PLOTS.map((plot) => {
      const owner = this.homes.get(plot.id);
      return { plot: plot.id, owner: owner?.id ?? null, name: owner?.name ?? null };
    });
  }
  join(player: Player, preferredHome: number | null) {
    // Keep the player's own house when it is free here; otherwise the first empty plot.
    const free = (id: number) => id >= 0 && id < HOME_PLOTS.length && !this.homes.has(id);
    player.home =
      preferredHome !== null && free(preferredHome)
        ? preferredHome
        : HOME_PLOTS.find((plot) => !this.homes.has(plot.id))!.id;
    this.homes.set(player.home, player);
    if (preferredHome !== player.home) this.store.setHome(player.userId, player.home);
    const spawn = homeSpawn(HOME_PLOTS[player.home]);
    player.state = {
      ...player.state,
      x: spawn.x,
      z: spawn.z,
      y: SUBURB.elevation,
      angle: spawn.angle,
    };
    this.players.set(player.id, player);
    player.send({
      type: 'welcome',
      v: PROTOCOL_VERSION,
      id: player.id,
      world: this.name,
      you: player.info(),
      progress: player.progress,
      savedAt: player.savedAt,
      players: [...this.players.values()].filter((p) => p !== player).map((p) => p.info()),
      homes: this.homeList(),
      chat: this.chat,
      missions: missionCards(),
      ice: this.ice(player.userId),
      clock: this.clock(),
      cars: [...this.cars.values()].map(publicCar),
      peds: [...this.peds].map(([i, ped]) => ({ i, health: ped.health })),
      garage: player.garage,
      time: this.time,
    });
    this.broadcast({ type: 'join', player: player.info() }, player);
    // Whoever is in bed now waits for the newcomer too.
    const asleep = this.sleepers();
    if (asleep.length) player.send({ type: 'sleepers', asleep });
    this.broadcast({ type: 'homes', homes: this.homeList() });
    player.garage.forEach((_, slot) => this.parkGarageCar(player, slot));
    this.system(`${player.name} arrived in Bay City.`);
  }
  leave(player: Player) {
    if (!this.players.delete(player.id)) return;
    // The last one awake leaving lets the rest sleep through.
    if (player.bed || this.sleepers().length) this.rest();
    if (this.homes.get(player.home) === player) this.homes.delete(player.home);
    this.leaveSeat(player);
    // Their garage cars go home with them (whoever is inside gets out)…
    for (const car of [...this.cars.values()]) if (car.keeper === player.id) this.dropCar(car.id);
    // …and the cars they drove go too, unless someone else is in one: then it's theirs now.
    for (const car of [...this.cars.values()]) {
      if (car.owner !== player.id || car.mission || kept(car)) continue;
      const heir = car.driver ?? car.passengers[0] ?? null;
      if (heir) car.owner = heir;
      else this.dropCar(car.id);
    }
    this.leaveCrew(player, false);
    for (const other of this.players.values()) {
      other.invites.delete(player.id);
      other.voicePeers.delete(player.id);
    }
    this.broadcast({ type: 'leave', id: player.id });
    this.broadcast({ type: 'homes', homes: this.homeList() });
    this.system(`${player.name} left.`);
  }
  /** Handle one raw message; false means the client misbehaved badly enough to drop. */
  receive(player: Player, text: string): boolean {
    const now = Date.now();
    if (now - player.messageWindow > 1000) {
      player.messageWindow = now;
      player.messages = 0;
    }
    if (++player.messages > 60) return true; // Over budget: ignore quietly.
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return false;
    }
    const message = parseClientMessage(raw);
    if (!message) return true;
    this.handle(player, message, now);
    return true;
  }
  private handle(player: Player, m: ClientMessage, now: number) {
    switch (m.type) {
      case 'state': {
        const { type: _type, ...state } = m;
        player.state = state;
        this.settleHeld(player);
        // Up and about again: dead, driving, riding or walked away from the bed.
        const bed = player.bed;
        if (
          bed &&
          (state.dead ||
            state.vehicle ||
            state.ride ||
            Math.hypot(state.x - bed.x, state.z - bed.z) > 4)
        )
          this.sleep(player, false);
        this.guardHomes(player);
        this.followSeat(player, now);
        this.sendState(player);
        return;
      }
      case 'car-claim':
        return this.claimCar(player, m.car, m.seat, now);
      case 'car-enter':
        return this.enterCar(player, m.id, m.seat, now);
      case 'car-exit':
        return this.exitCar(player, m.id, m.pose, now);
      case 'ped':
        return this.pedEvent(player, m.event, now);
      case 'creature-hit':
        return this.hitCreature(player, m.i, m.damage, now);
      case 'garage-store':
        return this.storeCar(player, m.id);
      case 'garage-recall':
        return this.recallCar(player, m.slot);
      case 'garage-scrap':
        return this.scrapCar(player, m.slot);
      case 'sleep':
        return this.sleep(player, m.on);
      case 'shot':
        for (const other of this.players.values())
          if (other !== player && distance(other.state, player.state) < 450)
            other.send({ type: 'shot', id: player.id, from: m.from, to: m.to });
        return;
      case 'hit': {
        const target = this.players.get(m.target);
        if (!target || target === player || player.passive || target.passive) return;
        if (inSafeZone(target.state) || inSafeZone(player.state)) return;
        if (distance(target.state, player.state) > 260) return;
        target.send({ type: 'hit', id: player.id, damage: m.damage });
        return;
      }
      case 'emote':
        this.broadcast({ type: 'emote', id: player.id, emote: m.emote }, player);
        return;
      case 'chat':
        return this.chatMessage(player, m, now);
      case 'voice':
        player.voice = m.enabled;
        if (!m.enabled) player.voicePeers.clear();
        this.broadcast({ type: 'player', player: player.info() });
        this.updateVoice();
        return;
      case 'rtc': {
        // Signaling only flows between players who are currently voice neighbors.
        const target = this.players.get(m.to);
        if (!target || !player.voicePeers.has(target.id)) return;
        target.send({ type: 'rtc', from: player.id, data: m.data });
        return;
      }
      case 'save':
        return this.save(player, m.progress, m.appearance);
      case 'invite': {
        const target = this.players.get(m.to);
        if (!target || target === player) return;
        if (target.crew && target.crew === player.crew) return;
        if (player.crew && player.crew.members.length >= LIMITS.crewSize)
          return player.send({ type: 'notice', text: 'Your crew is full.' });
        target.invites.set(player.id, now);
        target.send({ type: 'invite', from: player.id, name: player.name });
        player.send({ type: 'notice', text: `Invited ${target.name} to your crew.` });
        return;
      }
      case 'crew-accept': {
        const inviter = this.players.get(m.from);
        const at = player.invites.get(m.from);
        player.invites.delete(m.from);
        if (!inviter || at === undefined || now - at > 120_000) return;
        const crew = inviter.crew ?? new Crew(inviter);
        if (crew.members.length >= LIMITS.crewSize)
          return player.send({ type: 'notice', text: 'That crew is full.' });
        if (crew.mission) return player.send({ type: 'notice', text: 'That crew is on a job.' });
        this.leaveCrew(player, true);
        inviter.crew = crew;
        crew.members.push(player);
        player.crew = crew;
        this.sendCrew(crew);
        for (const member of crew.members)
          member.send({ type: 'notice', text: `${player.name} joined the crew.` });
        return;
      }
      case 'crew-leave':
        return this.leaveCrew(player, true);
      case 'crew-start': {
        const job = MISSIONS.find((mission) => mission.id === m.mission);
        if (!job) return;
        const crew = player.crew;
        if (!crew || crew.members.length < 2)
          return player.send({
            type: 'notice',
            text: 'Crew missions need a crew of two or more. Invite someone from the player list (P).',
          });
        if (crew.mission)
          return player.send({ type: 'notice', text: 'Your crew is already on a mission.' });
        if (Math.hypot(player.state.x - job.start.x, player.state.z - job.start.z) > 15)
          return player.send({
            type: 'notice',
            text: `Go to the ${job.title} marker to start it.`,
          });
        crew.mission = new CoopMission(job.id, this.missionWorld(crew), now);
        for (const member of crew.members)
          member.send({
            type: 'notice',
            text: `${player.name} started ${job.title}. ${job.phases[0]}.`,
          });
        this.sendCoop(crew, now);
        return;
      }
      case 'coop-quit':
        if (player.crew?.mission && player.crew.leader === player)
          player.crew.mission.quit(`${player.name} called off the mission.`);
        return;
      case 'coop-kill':
        // Creatures are the server's own now: their kills are counted where they fall.
        if (m.target === 'creature') return;
        if (player.crew?.mission?.reportKill(player.member(), m.target, now))
          this.sendCoop(player.crew, now);
        return;
      case 'pay': {
        const target = this.players.get(m.to);
        if (!target || target === player) return;
        const available = player.progress.cash + player.granted.cash - player.paid;
        if (m.amount > available)
          return player.send({
            type: 'notice',
            text: 'Save at home first: you can only send saved money.',
          });
        player.paid += m.amount;
        target.granted.cash += m.amount;
        target.send({ type: 'reward', cash: m.amount, xp: 0, reason: `Sent by ${player.name}` });
        player.send({ type: 'reward', cash: -m.amount, xp: 0, reason: `Sent to ${target.name}` });
        return;
      }
      case 'passive':
        player.passive = m.on;
        this.broadcast({ type: 'player', player: player.info() });
        return;
      case 'event': {
        const recent = player.eventTimes.filter((t) => now - t < 30_000);
        if (recent.length >= 3) return;
        player.eventTimes.splice(0, player.eventTimes.length, ...recent, now);
        this.broadcast({ type: 'notice', text: `${player.name} ${m.text}` }, player);
        return;
      }
    }
  }
  private chatMessage(player: Player, m: Extract<ClientMessage, { type: 'chat' }>, now: number) {
    const recent = player.chatTimes.filter((t) => now - t < LIMITS.chatWindow);
    player.chatTimes.splice(0, player.chatTimes.length, ...recent);
    if (recent.length >= LIMITS.chatBurst)
      return player.send({ type: 'notice', text: 'Slow down: chat is rate limited.' });
    player.chatTimes.push(now);
    const line: ChatLine = {
      from: player.id,
      name: player.name,
      text: m.text,
      channel: m.channel,
      at: now,
    };
    if (m.channel === 'all') return this.say(line);
    if (m.channel === 'crew') {
      if (!player.crew) return player.send({ type: 'notice', text: 'You are not in a crew.' });
      for (const member of player.crew.members) member.send({ type: 'chat', line });
      return;
    }
    const target = this.players.get(m.to ?? '');
    if (!target) return player.send({ type: 'notice', text: 'That player is not online.' });
    line.to = target.id;
    target.send({ type: 'chat', line });
    if (target !== player) player.send({ type: 'chat', line });
  }
  /** Saving only works standing inside your own house. */
  private save(player: Player, claimed: Progress, appearance: Appearance) {
    const plot = HOME_PLOTS[player.home];
    if (!plot || !insideHome(plot, player.state.x, player.state.z, 0.3) || player.state.dead)
      return player.send({
        type: 'save-denied',
        reason: 'You can only save inside your own house.',
      });
    // Money and xp the client could have earned on its own since the last save: one bank
    // job and steady work, but a tampered client cannot invent a fortune.
    const now = Date.now();
    const minutes = (now - player.lastSaveCheck) / 60_000;
    const base = player.progress.cash + player.granted.cash - player.paid;
    const allowance = Math.min(EARN_BURST, player.allowance + minutes * EARN_PER_MINUTE);
    const xpCap = player.progress.xp + player.granted.xp + 100 + minutes * 400;
    // Weapons bought since the last save were paid for out of that money.
    const before = new Set(player.progress.weapons ?? []);
    let weapons = claimed.weapons;
    let bought = weapons
      .filter((slot) => !before.has(slot))
      .reduce((sum, slot) => sum + WEAPON_PRICES[slot], 0);
    if (bought > base + allowance) {
      weapons = weapons.filter((slot) => before.has(slot));
      bought = 0;
    }
    const cash = Math.min(claimed.cash, Math.max(0, Math.floor(base + allowance - bought)));
    const progress: Progress = {
      ...claimed,
      ...parseLoadout(weapons, claimed.ammo),
      // Co-op and race counts are the server's own; the client cannot raise them.
      stats: {
        ...claimed.stats,
        coop: player.progress.stats.coop,
        races: player.progress.stats.races,
      },
      cash,
      xp: Math.min(claimed.xp, Math.floor(xpCap)),
    };
    player.savedAt = this.store.saveProgress(player.userId, progress, appearance);
    player.progress = progress;
    player.appearance = appearance;
    player.granted = { cash: 0, xp: 0 };
    player.paid = 0;
    player.allowance = Math.max(0, allowance - Math.max(0, cash + bought - base));
    player.lastSaveCheck = now;
    player.send({ type: 'saved', at: player.savedAt });
    this.broadcast({ type: 'player', player: player.info() }, player);
  }
  /**
   * Pay a crew reward: at once if nobody is after this player, or kept back until they
   * lose the police. Going down before then loses it.
   */
  private reward(player: Player, cash: number, xp: number, reason: string) {
    if (player.state.dead) return;
    if (!player.state.wanted) {
      player.granted.cash += cash;
      player.granted.xp += xp;
      player.send({ type: 'reward', cash, xp, reason });
      return;
    }
    const held = player.held ?? { cash: 0, xp: 0, reason };
    player.held = { cash: held.cash + cash, xp: held.xp + xp, reason };
    player.send({ type: 'held', cash: player.held.cash, reason });
  }
  /** A held reward is paid once the police give up, and lost if the player goes down. */
  private settleHeld(player: Player) {
    const held = player.held;
    if (!held || (player.state.wanted && !player.state.dead)) return;
    player.held = null;
    player.send({ type: 'held', cash: 0, reason: held.reason });
    if (!player.state.dead) return this.reward(player, held.cash, held.xp, held.reason);
    const amount = held.cash.toLocaleString('en-US');
    player.send({
      type: 'notice',
      text: `You went down with the police on you. The $${amount} from ${held.reason} is gone.`,
    });
  }
  /** Nobody stands inside a house that is not theirs. */
  private guardHomes(player: Player) {
    const plot = homeAt(player.state.x, player.state.z, -0.4);
    if (!plot || plot.id === player.home) return;
    const door = homeDoor(plot);
    player.send({ type: 'evict', x: door.x, z: door.z + plot.facing * 2.5 });
  }
  private sendCrew(crew: Crew) {
    for (const member of crew.members) member.send({ type: 'crew', crew: crew.info() });
  }
  private leaveCrew(player: Player, notify: boolean) {
    const crew = player.crew;
    if (!crew) return;
    crew.members.splice(crew.members.indexOf(player), 1);
    player.crew = null;
    if (notify) {
      player.send({ type: 'crew', crew: null });
      player.send({ type: 'coop', mission: null });
    }
    if (!crew.members.length) return;
    if (crew.leader === player) crew.leader = crew.members[0];
    for (const member of crew.members)
      member.send({ type: 'notice', text: `${player.name} left the crew.` });
    this.sendCrew(crew);
  }
  private sendCoop(crew: Crew, now: number) {
    crew.lastBroadcast = now;
    const mission = crew.mission;
    if (!mission) return;
    const state = mission.state(now);
    for (const member of crew.members) member.send({ type: 'coop', mission: state });
  }
  /** What a crew's mission can see and change. */
  private missionWorld(crew: Crew) {
    return {
      members: () => crew.members.map((p) => p.member()),
      clock: (now: number) => this.clock(now),
      car: (id: string) => this.cars.get(id),
      spawnCar: (car: Omit<CarInfo, 'id' | 'driver' | 'passengers'>) => {
        const id = `m.${++this.missionCars}`;
        this.putCar({ ...car, id, driver: null, passengers: [], owner: null, touched: Date.now() });
        return id;
      },
      removeCar: (id: string) => {
        const car = this.cars.get(id);
        if (car && !car.driver && !car.passengers.length) this.dropCar(id);
        else if (car) {
          // Someone is still inside: it stays, as an ordinary car they can keep driving.
          car.mission = undefined;
          car.owner = car.driver ?? car.passengers[0];
          this.broadcast({ type: 'car', car: publicCar(car) });
        }
      },
    };
  }

  // ----- shared cars ------------------------------------------------------------------

  /** Positions, with the police after this player only for those close enough to see them. */
  private sendState(player: Player) {
    let state = player.state;
    if (state.vehicle && !this.cars.has(state.vehicle.id)) {
      const { vehicle: _vehicle, ...rest } = state;
      state = rest;
    }
    if (state.ride && !this.cars.has(state.ride)) {
      const { ride: _ride, ...rest } = state;
      state = rest;
    }
    const full = JSON.stringify({ type: 'state', id: player.id, ...state });
    const { cops: _cops, ...rest } = state;
    const light = state.cops ? JSON.stringify({ type: 'state', id: player.id, ...rest }) : full;
    for (const other of this.players.values()) {
      if (other === player || other.socket.backlog >= 256 * 1024) continue;
      other.socket.send(distance(other.state, state) < LIMITS.newsRange ? full : light);
    }
  }
  private putCar(car: Car) {
    this.cars.set(car.id, car);
    this.broadcast({ type: 'car', car: publicCar(car) });
    // Too many cars: forget the oldest empty ones.
    const owned = (owner: string | null) =>
      [...this.cars.values()].filter(
        (c) => !c.mission && !kept(c) && c.owner === owner && c.id !== car.id,
      );
    const empty = (c: Car) => !c.driver && !c.passengers.length && !c.mission && !kept(c);
    const evict = (list: Car[], keep: number) => {
      const spare = list.filter(empty).sort((a, b) => a.touched - b.touched);
      while (list.length > keep && spare.length) {
        const old = spare.shift()!;
        list.splice(list.indexOf(old), 1);
        this.dropCar(old.id);
      }
    };
    if (car.owner && !kept(car)) evict(owned(car.owner), LIMITS.carsPerPlayer - 1);
    const street = [...this.cars.values()].filter((c) => !kept(c));
    if (street.length > LIMITS.worldCars) evict(street, LIMITS.worldCars);
  }
  private dropCar(id: string) {
    const car = this.cars.get(id);
    if (!car) return;
    this.cars.delete(id);
    this.broadcast({ type: 'car-gone', id });
    // A car taken from traffic: a new one joins the loop.
    if (car.source !== undefined && car.source >= 1 && car.source <= TRAFFIC_CARS)
      this.traffic.release(
        car.source,
        [...this.players.values()].map((p) => p.state),
      );
  }
  private carNear(player: Player, car: CarPose, reach: number) {
    return Math.hypot(player.state.x - car.x, player.state.z - car.z) < reach;
  }
  /**
   * A car this player's game knows (traffic, their driveway car) becomes shared: everyone
   * sees it from now on, parked where it is left.
   */
  private claimCar(
    player: Player,
    info: CarInfo,
    seat: 'driver' | 'passenger' | null,
    now: number,
  ) {
    if (!info.id.startsWith(`${player.id}.`) || this.cars.has(info.id)) return;
    if (info.id.startsWith(`${player.id}.g`)) return; // Garage ids are the server's.
    if (!this.carNear(player, info, LIMITS.carReach + 3)) return;
    this.leaveSeat(player);
    const car: Car = {
      ...info,
      driver: seat === 'driver' ? player.id : null,
      passengers: seat === 'passenger' ? [player.id] : [],
      owner: player.id,
      touched: now,
    };
    delete car.mission;
    delete car.keeper;
    delete car.bay;
    // Taken from traffic: it leaves the loop, if it really was that car.
    if (car.source !== undefined && car.source >= 1 && car.source <= TRAFFIC_CARS) {
      const street = this.traffic.get(car.source);
      if (street && !street.taken && Math.hypot(street.x - car.x, street.z - car.z) < 40)
        this.traffic.take(car.source);
      else delete car.source;
    }
    this.putCar(car);
  }
  private enterCar(player: Player, id: string, seat: 'driver' | 'passenger', now: number) {
    const car = this.cars.get(id);
    if (!car) return player.send({ type: 'car-gone', id });
    if (car.driver === player.id || car.passengers.includes(player.id)) {
      // Changing seats inside the same car.
      if (seat === 'driver' && car.driver === null) {
        car.passengers = car.passengers.filter((p) => p !== player.id);
        car.driver = player.id;
        car.owner = car.mission ? null : player.id;
        car.touched = now;
        this.broadcast({ type: 'car', car: publicCar(car) });
      }
      return;
    }
    // Refused: say why, and resend the car so the player's game puts them back out.
    const refuse = (text: string) => {
      player.send({ type: 'notice', text });
      player.send({ type: 'car', car: publicCar(car) });
    };
    if (!this.carNear(player, car, LIMITS.carReach)) return refuse('Get closer to the car.');
    if (seat === 'driver' && car.driver) return refuse('Someone is already driving it.');
    if (seat === 'driver' && car.keeper && car.keeper !== player.id) {
      const keeper = this.players.get(car.keeper);
      if (!keeper?.crew || keeper.crew !== player.crew)
        return refuse(
          `That's ${keeper?.name ?? 'someone'}'s car: only their crew can drive it. Press Q to ride along.`,
        );
    }
    if (seat === 'passenger' && car.passengers.length >= passengerSeats(car.kind))
      return refuse('No free seat in that car.');
    this.leaveSeat(player);
    if (seat === 'driver') {
      car.driver = player.id;
      if (!car.mission) car.owner = player.id;
    } else car.passengers.push(player.id);
    car.touched = now;
    this.broadcast({ type: 'car', car: publicCar(car) });
  }
  private exitCar(player: Player, id: string, pose: CarPose, now: number) {
    const car = this.cars.get(id);
    if (!car) return;
    if (car.driver === player.id) {
      car.driver = null;
      // Trust the driver's last pose, but not a teleport.
      if (Math.hypot(pose.x - car.x, pose.z - car.z) < 60) Object.assign(car, pose);
    } else if (car.passengers.includes(player.id))
      car.passengers = car.passengers.filter((p) => p !== player.id);
    else return;
    car.touched = now;
    this.broadcast({ type: 'car', car: publicCar(car) });
  }
  /** Leave whatever seat the player is in (leaving, entering another car, dying…). */
  private leaveSeat(player: Player) {
    for (const car of this.cars.values()) {
      if (car.driver === player.id) car.driver = null;
      else if (car.passengers.includes(player.id))
        car.passengers = car.passengers.filter((p) => p !== player.id);
      else continue;
      this.broadcast({ type: 'car', car: publicCar(car) });
    }
  }
  /** The driver's position moves the car; a client that stopped reporting a seat left it. */
  private followSeat(player: Player, now: number) {
    const state = player.state;
    for (const car of this.cars.values()) {
      if (car.driver === player.id) {
        if (state.vehicle?.id === car.id) {
          car.x = state.x;
          car.y = state.y;
          car.z = state.z;
          car.angle = state.angle;
          car.touched = now;
        } else {
          car.driver = null;
          this.broadcast({ type: 'car', car: publicCar(car) });
        }
      } else if (car.passengers.includes(player.id) && state.ride !== car.id) {
        car.passengers = car.passengers.filter((p) => p !== player.id);
        this.broadcast({ type: 'car', car: publicCar(car) });
      }
    }
  }

  // ----- garages -------------------------------------------------------------------------

  /** Put a kept car in its bay (or back in it), for everyone to see. */
  private parkGarageCar(player: Player, slot: number) {
    const kept = player.garage[slot];
    const plot = HOME_PLOTS[player.home];
    if (!kept || !plot) return;
    const bay = garageBay(plot, slot);
    this.putCar({
      id: garageId(player, slot),
      kind: kept.kind,
      color: kept.color,
      x: bay.x,
      y: SUBURB.elevation,
      z: bay.z,
      angle: bay.angle,
      driver: null,
      passengers: [],
      keeper: player.id,
      bay: slot,
      owner: null,
      touched: Date.now(),
    });
  }
  private saveGarage(player: Player) {
    this.store.saveGarage(player.userId, player.garage);
    player.send({ type: 'garage', garage: player.garage });
  }
  /** Keep a car parked inside this player's garage: it is theirs from now on. */
  private storeCar(player: Player, id: string) {
    const plot = HOME_PLOTS[player.home];
    const car = this.cars.get(id);
    if (!plot || !car) return;
    const say = (text: string) => player.send({ type: 'notice', text });
    if (car.keeper)
      return say(car.keeper === player.id ? 'That one is already yours.' : 'That is not your car.');
    if (car.mission) return say('Mission cars cannot be kept.');
    if (car.passengers.length || (car.driver && car.driver !== player.id))
      return say('Everyone has to get out first.');
    if (car.driver !== player.id && car.owner !== player.id)
      return say('Drive it into your garage yourself to keep it.');
    if (!inGarage(plot, car.x, car.z, 1.5)) return say('Park it inside your garage first.');
    const free = player.garage
      .map((kept, slot) => (kept ? -1 : slot))
      .filter((slot) => slot >= 0)
      .sort(
        (a, b) => Math.abs(garageBay(plot, a).x - car.x) - Math.abs(garageBay(plot, b).x - car.x),
      );
    if (!free.length)
      return say(
        `Your garage is full (${GARAGE.bays} cars). Scrap one at the keypad to make room.`,
      );
    const slot = free[0];
    player.garage[slot] = { kind: car.kind, color: car.color };
    this.dropCar(car.id);
    this.parkGarageCar(player, slot);
    this.saveGarage(player);
    say(`Kept in bay ${slot + 1}. It's yours: it waits here whenever you're online.`);
  }
  private nearKeypad(player: Player) {
    const plot = HOME_PLOTS[player.home];
    if (!plot) return false;
    const pad = garageKeypad(plot);
    return Math.hypot(player.state.x - pad.x, player.state.z - pad.z) < 10;
  }
  /** Bring a kept car home from wherever it was left. */
  private recallCar(player: Player, slot: number) {
    const plot = HOME_PLOTS[player.home];
    const say = (text: string) => player.send({ type: 'notice', text });
    if (!plot || !player.garage[slot]) return;
    if (!this.nearKeypad(player)) return say('Use the keypad at your garage.');
    const car = this.cars.get(garageId(player, slot));
    if (!car) return this.parkGarageCar(player, slot);
    if (car.driver || car.passengers.length) return say('Someone is in that car right now.');
    if (bayAt(plot, car.x, car.z) === slot) return say('It is already in its bay.');
    const bay = garageBay(plot, slot);
    Object.assign(car, { x: bay.x, y: SUBURB.elevation, z: bay.z, angle: bay.angle });
    this.broadcast({ type: 'car', car: publicCar(car) });
    say('Your car is back in its bay.');
  }
  /** Let a kept car go for good, freeing its bay. */
  private scrapCar(player: Player, slot: number) {
    const say = (text: string) => player.send({ type: 'notice', text });
    if (!player.garage[slot]) return;
    if (!this.nearKeypad(player)) return say('Use the keypad at your garage.');
    const car = this.cars.get(garageId(player, slot));
    if (car && (car.driver || car.passengers.length))
      return say('Someone is in that car right now.');
    this.dropCar(garageId(player, slot));
    player.garage[slot] = null;
    this.saveGarage(player);
    say(`Bay ${slot + 1} is free.`);
  }

  // ----- traffic and creatures -----------------------------------------------------------

  /** The time of day everyone here shares: it moves on only when everyone sleeps. */
  time: TimeOfDay = 'sunset';
  private sleepers() {
    return [...this.players.values()].filter((p) => p.bed).map((p) => p.id);
  }
  /** Into bed, or out of it. Nobody sleeps dead, at the wheel or in a passenger seat. */
  private sleep(player: Player, on: boolean) {
    const state = player.state;
    const lying = on && !state.dead && !state.vehicle && !state.ride;
    if (lying === !!player.bed) return;
    player.bed = lying ? { x: state.x, z: state.z } : null;
    this.rest();
  }
  /** When the whole world is asleep the time moves on for everyone; until then, who is in bed. */
  private rest() {
    const everyone = [...this.players.values()];
    if (everyone.length && everyone.every((p) => p.bed)) {
      this.time = TIMES_OF_DAY[(TIMES_OF_DAY.indexOf(this.time) + 1) % TIMES_OF_DAY.length];
      for (const p of everyone) p.bed = null;
      this.broadcast({ type: 'time', time: this.time, slept: true });
      return;
    }
    this.broadcast({ type: 'sleepers', asleep: this.sleepers() });
  }
  /** The village under siege by a crew right now, if any. */
  private siege(): Siege | null {
    for (const player of this.players.values()) {
      const siege = player.crew?.mission?.besieging;
      if (siege) return siege;
    }
    return null;
  }
  /** About ten times a second: move traffic and creatures, and tell everyone nearby. */
  simulate(dt: number, now = Date.now()) {
    if (!this.players.size) return;
    const clock = this.clock(now);
    const people: Walker[] = [...this.players.values()].map((p) => ({
      id: p.id,
      x: p.state.x,
      z: p.state.z,
      dead: p.state.dead,
      // Feet higher than a creature can lunge.
      aloft: (p.state.climb?.height ?? 0) > 1.4,
    }));
    this.traffic.step(dt, clock, people, [...this.cars.values()]);
    for (const bite of this.creatures.step(dt, clock, people, this.siege()))
      this.players
        .get(bite.player)
        ?.send({ type: 'bitten', i: bite.creature, damage: bite.damage });
    if (++this.simBeat % 2) return;
    for (const player of this.players.values()) {
      if (player.socket.backlog >= 256 * 1024) continue;
      player.send({
        type: 'npcs',
        traffic: this.traffic.snapshot(player.state, NPC_RANGE.traffic),
        creatures: this.creatures.snapshot(player.state, NPC_RANGE.creatures),
      });
    }
  }
  /** A player hurt a creature; a kill earns its xp and counts toward a siege. */
  private hitCreature(player: Player, index: number, damage: number, now: number) {
    const creature = this.creatures.creatures[index];
    if (!creature || player.state.dead) return;
    const recent = player.hitTimes.filter((t) => now - t < 1000);
    if (recent.length >= LIMITS.creatureHits) return;
    player.hitTimes.splice(0, player.hitTimes.length, ...recent, now);
    if (Math.hypot(creature.x - player.state.x, creature.z - player.state.z) > 260) return;
    const kill = this.creatures.hit(index, damage, player.id, this.siege());
    if (!kill) return;
    const text = JSON.stringify({ type: 'creature-down', i: index, by: player.id });
    for (const other of this.players.values())
      if (Math.hypot(other.state.x - creature.x, other.state.z - creature.z) < NPC_RANGE.creatures)
        other.socket.send(text);
    if (player.crew?.mission?.reportKill(player.member(), 'creature', now))
      this.sendCoop(player.crew, now);
  }

  // ----- the street crowd -------------------------------------------------------------

  /** Relay what happened to pedestrians to players near enough to see it. */
  private pedEvent(player: Player, event: PedEvent, now: number) {
    const recent = player.pedTimes.filter((t) => now - t < 1000);
    if (recent.length >= 12) return;
    player.pedTimes.splice(0, player.pedTimes.length, ...recent, now);
    if (event.kind === 'hit') {
      const ped = this.peds.get(event.i) ?? { health: 100, at: now };
      ped.health = Math.max(0, ped.health - event.damage);
      ped.at = now;
      this.peds.set(event.i, ped);
    }
    const text = JSON.stringify({ type: 'ped', id: player.id, event });
    for (const other of this.players.values())
      if (other !== player && distance(other.state, player.state) < LIMITS.newsRange)
        other.socket.send(text);
  }
  /** Hurt people recover after a minute; the dead are replaced after two. */
  private healPeds(now: number) {
    for (const [i, ped] of this.peds)
      if (now - ped.at > (ped.health > 0 ? 60_000 : 120_000)) this.peds.delete(i);
  }
  /** Runs twice a second: co-op progress and voice neighbors. */
  tick(now = Date.now()) {
    const crews = new Set<Crew>();
    for (const player of this.players.values()) if (player.crew) crews.add(player.crew);
    for (const crew of crews) {
      const mission = crew.mission;
      if (!mission) continue;
      const changed = mission.tick(now);
      const result = mission.done;
      if (result) {
        crew.mission = null;
        mission.cleanup();
        for (const member of crew.members) {
          const pay = result.pay.get(member.id);
          member.send({ type: 'coop', mission: null });
          member.send({
            type: 'coop-result',
            title: mission.job.title,
            passed: result.passed,
            detail: result.detail,
          });
          if (pay) {
            member.progress.stats.coop++;
            this.reward(member, pay.cash, pay.xp, mission.job.title);
          }
        }
        if (result.passed)
          this.system(
            `${crew.members.map((m) => m.name).join(', ')} completed ${mission.job.title}.`,
          );
      } else if (changed || now - crew.lastBroadcast > 1000) this.sendCoop(crew, now);
    }
    this.healPeds(now);
    this.updateVoice();
  }
  /** Voice connects between nearby players, with hysteresis so the edge does not flicker. */
  private updateVoice() {
    for (const player of this.players.values()) {
      const peers = new Set<string>();
      if (player.voice)
        for (const other of this.players.values()) {
          if (other === player || !other.voice) continue;
          const d = distance(player.state, other.state);
          const connected = player.voicePeers.has(other.id);
          if (d < LIMITS.voiceRange || (connected && d < LIMITS.voiceDrop)) peers.add(other.id);
        }
      const changed =
        peers.size !== player.voicePeers.size ||
        [...peers].some((id) => !player.voicePeers.has(id));
      if (!changed) continue;
      player.voicePeers.clear();
      for (const id of peers) player.voicePeers.add(id);
      player.send({ type: 'voice-peers', peers: [...peers] });
    }
  }
}

/** Every world on this server; players go to the first one with room. */
export class Hub {
  readonly worlds: World[] = [];
  private readonly online = new Map<number, Player>();
  private readonly timer: NodeJS.Timeout;
  private readonly store: Store;
  private readonly ice: IceProvider;
  constructor(store: Store, ice: IceProvider) {
    this.store = store;
    this.ice = ice;
    let step = 0,
      beat = 0,
      last = Date.now();
    this.timer = setInterval(() => {
      // Every 100 ms: traffic and creatures.
      const now = Date.now();
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      for (const world of this.worlds) world.simulate(dt, now);
      if (++step % 5) return;
      // Every 500 ms: crew missions and voice neighbors.
      for (const world of this.worlds) world.tick(now);
      // Every 5 s: the shared clock that places pedestrians and the armored truck.
      if (beat % 10 === 0) for (const world of this.worlds) world.sendClock();
      // Keepalive: ping every 10 s and drop clients silent for 30 s. Players far from the
      // server, on mobile data or with a menu open (no position updates) must not be cut
      // off by one slow pong: a reconnect gives them a new id and loses crew and voice.
      if (++beat % 20) return;
      for (const player of this.online.values()) {
        if (now - player.socket.lastSeen > KEEPALIVE_TIMEOUT) player.socket.terminate();
        else player.socket.ping();
      }
    }, 100);
    this.timer.unref();
  }
  get count() {
    return this.online.size;
  }
  stop() {
    clearInterval(this.timer);
    for (const player of this.online.values()) player.socket.close(1001);
  }
  connect(socket: Socket, userId: number, profile: ProfileRow) {
    // One session per account: a new login replaces the old connection.
    this.online.get(userId)?.socket.close(4000);
    const player = new Player(
      userId,
      profile.name,
      profile.appearance,
      profile.progress,
      profile.saved_at,
      socket,
    );
    // The first visit since garages arrived: the old driveway car moves into bay 1.
    if (profile.garage) player.garage = profile.garage.slice(0, LIMITS.garage);
    else {
      player.garage[0] = { ...profile.progress.car };
      this.store.saveGarage(userId, player.garage);
    }
    while (player.garage.length < LIMITS.garage) player.garage.push(null);
    let world = this.worlds.find((w) => !w.full);
    if (!world) {
      world = new World(`Bay City ${this.worlds.length + 1}`, this.store, this.ice);
      this.worlds.push(world);
    }
    const home = world;
    this.online.set(userId, player);
    home.join(player, profile.home_plot);
    socket.onMessage = (text) => {
      if (!home.receive(player, text)) socket.close(1003);
    };
    socket.onClose = () => {
      home.leave(player);
      if (this.online.get(userId) === player) this.online.delete(userId);
      const index = this.worlds.indexOf(home);
      if (!home.players.size && index > 0) this.worlds.splice(index, 1);
    };
    return player;
  }
  /** The account is online: profile edits go through the live player. */
  isOnline(userId: number) {
    return this.online.has(userId);
  }
}
