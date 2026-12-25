// The shared world: who is online, where they are, the time of day, chat, voice neighbors,
// crews and co-op jobs. Players are split into worlds of up to 16.
import { inCircle } from '../shared/briefings.ts';
import { randomBytes } from 'node:crypto';
import type { Socket } from './websocket.ts';
import type { Store, ProfileRow } from './db.ts';
import {
  BANK_GROUP,
  CoopMission,
  MISSIONS,
  PLACES,
  missionCards,
  type Job,
  type Member,
} from './coop.ts';
import { ROUND_BONUS, isContest, payShare, roundDone, startable } from '../shared/teams.ts';
import { GunmenSim, type Gunman, type Mark, type Spot } from './gunmen.ts';
import { CreatureSim, TrafficSim, type Siege, type Walker } from './npcs.ts';
import { WILD, WildlifeSim, type WildKind, type WildWalker } from '../shared/wildlife.ts';
import { inFair, type Photo } from '../shared/fair.ts';
import { HOME_PRICE, SUBURB, homeById } from '../shared/homes.ts';
import { HORSES, HORSE_CARS_FROM, HORSE_PRICE, horseById, horseOfCar } from '../shared/horses.ts';
import {
  BRAWL_FIELDS,
  GUNMAN_GUARD,
  GUNMAN_VIP,
  type Wall,
  NPC_RANGE,
  TRAFFIC_CARS,
  isPatrolman,
  pocketsOf,
} from '../shared/npcs.ts';
import { DEFAULT_OUTFIT, canWear, outfitPrice } from '../shared/outfits.ts';
import {
  DROPPED_ROUNDS,
  ECONOMY,
  LIMITS,
  PROTOCOL_VERSION,
  ARRIVALS,
  SPAWN,
  WEAPON_PRICES,
  hourAt,
  parseLoadout,
  parseClientMessage,
  armored,
  flies,
  passengerSeats,
  type Appearance,
  type BankView,
  type CarInfo,
  type CarPose,
  type ChatLine,
  type ClientMessage,
  type CrewInfo,
  type Drop,
  type PedEvent,
  type PlayerInfo,
  type PlayerState,
  type Progress,
  type ServerMessage,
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
  voice = false;
  passive = false;
  /** The missions behind them in their current round (see shared/teams.ts). */
  tour: string[] = [];
  crew: Crew | null = null;
  readonly invites = new Map<string, number>();
  readonly voicePeers = new Set<string>();
  readonly chatTimes: number[] = [];
  readonly eventTimes: number[] = [];
  readonly pedTimes: number[] = [];
  readonly hitTimes: number[] = [];
  readonly shellTimes: number[] = [];
  readonly photoTimes: number[] = [];
  readonly rocketTimes: number[] = [];
  readonly lootTimes: number[] = [];
  readonly staffTimes: number[] = [];
  /** Weapons picked up off the street: a save need not have paid for them. */
  readonly found = new Set<number>();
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
  /** When this visit to the world began, for play time. */
  joinedAt = Date.now();
  readonly userId: number;
  name: string;
  appearance: Appearance;
  progress: Progress;
  savedAt: number | null;
  /** Replaced when they come back after losing the connection. */
  socket: Socket;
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
      y: this.state.y,
      z: this.state.z,
      speed: Math.abs(this.state.speed),
      wanted: this.state.wanted,
      health: this.state.health,
      driving: this.state.vehicle?.id ?? null,
      riding: this.state.ride ?? null,
      dead: this.state.dead,
      drilling: !!this.state.drill,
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
  /** Who jumped out of it last: their game rolls it to a stop. */
  roller?: string;
}
const publicCar = ({ owner: _owner, touched: _touched, roller: _roller, ...car }: Car): CarInfo =>
  car;

/**
 * What a crew earned together, kept until the police have lost every one of them: then
 * everyone is paid. If anyone goes down first, it is gone for all of them.
 */
interface Pot {
  /** Everyone in on it, and the cash and xp each is owed. */
  due: Map<Player, [cash: number, xp: number]>;
  reason: string;
  /** The members the pot has been announced to. */
  told: boolean;
}

/** The dead come back to work after this long, and drops lie about for a while (ms). */
const STAFF_RETURN = 90_000,
  DROP_LIFE = 120_000,
  MAX_DROPS = 80;
/** The vault is closed up again this long after a robbery, once the bank is empty (ms). */
const VAULT_RESET = 60_000;

/** How long after a restart a crew is put back together as its members return (ms). */
const REGROUP = 5 * 60_000;
/** A crew as it was when the server stopped, by account. */
export interface KeptCrew {
  members: number[];
  leader: number;
  team: CrewInfo['team'];
  /** They were on a mission, which does not come back. */
  onJob: boolean;
}
class Crew {
  readonly id = randomBytes(6).toString('base64url');
  readonly members: Player[] = [];
  mission: CoopMission | null = null;
  /** Registered: missions are only for teams. */
  team: CrewInfo['team'] = null;
  /** What each member is paid of the mission under way, as a share of its worth. */
  readonly shares = new Map<string, number>();
  lastBroadcast = 0;
  /** When those missing from a marker were last called to it. */
  called = 0;
  leader: Player;
  constructor(leader: Player) {
    this.leader = leader;
    this.members.push(leader);
  }
  info(): CrewInfo {
    return {
      id: this.id,
      leader: this.leader.id,
      members: this.members.map((m) => ({ id: m.id, name: m.name, tour: m.tour })),
      team: this.team,
    };
  }
}

/** Is there room for another within `max` in the last `window` ms? Notes it if so. */
function within(times: number[], max: number, window: number, now: number) {
  const recent = times.filter((t) => now - t < window);
  const room = recent.length < max;
  if (room) recent.push(now);
  times.splice(0, times.length, ...recent);
  return room;
}

/** Milliseconds without any message or pong before a connection is dropped. */
export const KEEPALIVE_TIMEOUT = 40_000;
/**
 * How long a player whose connection dropped keeps their place (ms): their crew, their
 * mission, their seat and their id are all there when they are back within it.
 */
export const LINGER = 30_000;
/** What a client says when it gives up on a silent connection to open another at once. */
export const STALE = 4010;

const distance = (a: PlayerState, b: PlayerState) => Math.hypot(a.x - b.x, a.z - b.z);
const inSafeZone = (state: PlayerState) =>
  Math.hypot(state.x - SUBURB.x, state.z - SUBURB.z) < SUBURB.radius || inFair(state, 3);

export class World {
  readonly players = new Map<string, Player>();
  readonly chat: ChatLine[] = [];
  readonly name: string;
  readonly cars = new Map<string, Car>();
  /** Hurt pedestrians by index: health and when it last changed. */
  readonly peds = new Map<number, { health: number; at: number }>();
  private readonly born = Date.now();
  private missionCars = 0;
  /** The traffic and creatures everyone here sees, moved by the server. */
  readonly traffic = new TrafficSim();
  readonly creatures = new CreatureSim();
  /** The deer, lions and the rest of the countryside. */
  readonly wildlife = new WildlifeSim();
  /** The bank's guards and the Purple Kings, moved and aimed by the server. */
  readonly gunmen = new GunmenSim();
  readonly bank: BankView = {
    heist: false,
    drill: 0,
    driller: null,
    open: false,
    alarm: false,
    taken: 0,
  };
  private bankSent = '';
  private robbedAt = 0;
  private guardGone = 0;
  /** Cash and pistols on the ground, by id. */
  readonly drops = new Map<number, Drop & { at: number }>();
  private dropCount = 0;
  /** Street people who died and have dropped what they had. */
  private readonly searched = new Set<number>();
  /** Shop and bank staff who are dead, and when they died. */
  readonly staff = new Map<string, number>();
  readonly pots: Pot[] = [];
  private simBeat = 0;
  private readonly store: Store;
  private readonly ice: IceProvider;
  /** A house was bought here: every world hears who owns what. */
  private readonly homesChanged: () => void;
  private readonly horsesChanged: () => void;
  /** A photograph went up: every world shares the one wall. */
  private readonly hung: (photo: Photo) => void;
  constructor(
    name: string,
    store: Store,
    ice: IceProvider,
    homesChanged = () => {},
    horsesChanged = () => {},
    hung: (photo: Photo) => void = () => {},
  ) {
    this.name = name;
    this.store = store;
    this.ice = ice;
    this.homesChanged = homesChanged;
    this.horsesChanged = horsesChanged;
    this.hung = hung;
    this.gunmen.spawn(GUNMAN_GUARD, BANK_GROUP, PLACES.guards.slice(0, 1));
    this.bankSent = JSON.stringify(this.bank);
  }
  /** Tell everyone here who owns which house. */
  sendHorses(horses = this.store.horses()) {
    this.broadcast({ type: 'horses', horses });
  }
  sendHomes(homes = this.store.homes()) {
    this.broadcast({ type: 'homes', homes });
  }
  /** Seconds since the world began; clients run pedestrians, trucks and the day on it. */
  clock(now = Date.now()) {
    return (now - this.born) / 1000;
  }
  /**
   * The game hour when this world began. Every world keeps the same time, counted from
   * 1 January 1970 (midnight then), so a restarted server carries on the same day.
   */
  get day() {
    return hourAt(0, this.born / 1000);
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
  join(player: Player) {
    // Everyone starts on Ocean Drive, on foot beside the car there.
    const { x, z } = this.arrival();
    player.state = { ...player.state, x, z, y: 0, angle: SPAWN.angle };
    this.players.set(player.id, player);
    this.welcome(player);
    this.broadcast({ type: 'join', player: player.info() }, player);
    this.system(`${player.name} arrived in Bay City.`);
  }
  /** A place to arrive that nobody is standing in. */
  private arrival() {
    const free = (at: { x: number; z: number }) =>
      [...this.players.values()].every(
        ({ state }) => Math.hypot(state.x - at.x, state.z - at.z) > 1.2,
      );
    return ARRIVALS.find(free) ?? ARRIVALS[this.players.size % ARRIVALS.length]!;
  }
  /** The crews as they stand, to be put back together after a restart. */
  keptCrews(): KeptCrew[] {
    const crews = new Set([...this.players.values()].flatMap((p) => p.crew ?? []));
    return [...crews]
      .filter((crew) => crew.members.length > 1)
      .map((crew) => ({
        members: crew.members.map((m) => m.userId),
        leader: crew.leader.userId,
        team: crew.team,
        onJob: !!crew.mission,
      }));
  }
  /** Back after the server restarted: into the crew they were in, with whoever is back too. */
  regroup(player: Player, kept: KeptCrew) {
    const mates = [...this.players.values()].filter(
      (p) => p !== player && kept.members.includes(p.userId),
    );
    const mate = mates.find((p) => p.crew) ?? mates[0];
    if (!mate || player.crew) return;
    const crew = mate.crew ?? new Crew(mate);
    if (crew.mission || crew.members.length >= LIMITS.crewSize) return;
    mate.crew = player.crew = crew;
    crew.members.push(player);
    crew.team ??= kept.team;
    crew.leader = crew.members.find((m) => m.userId === kept.leader) ?? crew.leader;
    this.sendCrew(crew);
    const text = kept.onJob
      ? 'The server restarted. Your crew is back together, but the mission has to be started again.'
      : 'The server restarted. Your crew is back together.';
    for (const member of mates.length === 1 ? crew.members : [player])
      member.send({ type: 'notice', text });
  }
  /** Back on a new connection, where they left off: nobody else saw them go. */
  resume(player: Player) {
    this.welcome(player);
    // Their voice links died with the old connection: everyone near makes new ones.
    player.voicePeers.clear();
    for (const other of this.players.values()) other.voicePeers.delete(player.id);
    const { crew } = player;
    player.send({ type: 'crew', crew: crew?.info() ?? null });
    player.send({ type: 'coop', mission: crew?.mission?.state(Date.now(), player.id) ?? null });
    if (player.held)
      player.send({ type: 'held', cash: player.held.cash, reason: player.held.reason });
  }
  private welcome(player: Player) {
    player.send({
      type: 'welcome',
      v: PROTOCOL_VERSION,
      id: player.id,
      world: this.name,
      you: player.info(),
      at: { x: player.state.x, z: player.state.z },
      progress: player.progress,
      savedAt: player.savedAt,
      players: [...this.players.values()].filter((p) => p !== player).map((p) => p.info()),
      chat: this.chat,
      missions: missionCards(),
      ice: this.ice(player.userId),
      clock: this.clock(),
      day: this.day,
      cars: [...this.cars.values()].map(publicCar),
      peds: [...this.peds].map(([i, ped]) => ({ i, health: ped.health })),
      homes: this.store.homes(),
      horses: this.store.horses(),
      photos: this.store.photos(),
      bank: this.bank,
      drops: [...this.drops.values()].map(({ at: _at, ...drop }) => drop),
      staff: [...this.staff.keys()],
    });
  }
  leave(player: Player) {
    if (!this.players.delete(player.id)) return;
    this.leaveSeat(player);
    // The cars they drove go too, unless someone else is in one: then it's theirs now.
    for (const car of [...this.cars.values()]) {
      if (car.owner !== player.id || car.mission) continue;
      const heir = car.driver ?? car.passengers[0] ?? null;
      if (heir) car.owner = heir;
      else this.dropCar(car.id);
    }
    this.leaveCrew(player, false);
    // Whoever leaves gives up their cut; the others' money still depends on the others.
    for (const pot of this.pots) pot.due.delete(player);
    for (const other of this.players.values()) {
      other.invites.delete(player.id);
      other.voicePeers.delete(player.id);
    }
    this.broadcast({ type: 'leave', id: player.id });
    this.system(`${player.name} left.`);
  }
  /** Handle one raw message; false means the client misbehaved badly enough to drop. */
  receive(player: Player, text: string): boolean {
    const now = Date.now();
    if (now - player.messageWindow > 1000) {
      player.messageWindow = now;
      player.messages = 0;
    }
    if (++player.messages > 120) return true; // Over budget: ignore quietly.
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return false;
    }
    const message = parseClientMessage(raw);
    if (!message) return true;
    // One player's message going wrong is no reason for the rest to lose the world.
    try {
      this.handle(player, message, now);
    } catch (error) {
      console.error(`${message.type} from a player failed:`, error);
    }
    return true;
  }
  private handle(player: Player, m: ClientMessage, now: number) {
    switch (m.type) {
      case 'state': {
        const { type: _type, ...state } = m;
        const from = player.state;
        player.state = state;
        this.settleHeld(player);
        if (this.pots.length) this.settlePots();
        this.followSeat(player, now);
        if (player.crew?.mission?.grab(player.member())) {
          this.sendBank();
          this.sendCoop(player.crew, now);
        }
        if (player.crew?.mission?.moved(player.member(), from, now))
          this.sendCoop(player.crew, now);
        this.sendState(player);
        return;
      }
      case 'car-claim':
        return this.claimCar(player, m.car, m.seat, now);
      case 'car-enter':
        return this.enterCar(player, m.id, m.seat, now);
      case 'car-exit':
        return this.exitCar(player, m.id, m.pose, now);
      case 'car-roll':
        return this.rollCar(player, m.id, m.pose, m.speed, now);
      case 'car-wreck':
        return this.wreckCar(player, m.id, m.pose);
      case 'ped':
        return this.pedEvent(player, m.event, now);
      case 'brawl':
        if (m.list.length % BRAWL_FIELDS) return;
        return this.nearby(player.state, LIMITS.newsRange, { ...m, id: player.id }, player);
      case 'creature-hit':
        return this.hitCreature(player, m.i, m.damage, now);
      case 'wild-hit':
        return this.hitBeast(player, m.i, m.damage, now);
      case 'gunman-hit':
        return this.hitGunman(player, m.i, m.damage, now);
      case 'cop-hit': {
        // The chase runs on the wanted player's game: it hears who was hit.
        const owner = this.players.get(m.owner);
        if (!owner || owner === player || distance(owner.state, player.state) > 300) return;
        if (!within(player.hitTimes, LIMITS.creatureHits, 1000, now)) return;
        return owner.send({ type: 'cop-hit', x: m.x, z: m.z, damage: m.damage });
      }
      case 'staff-down':
        return this.staffDown(player, m.id, now);
      case 'loot':
        return this.loot(player, m, now);
      case 'pickup':
        return this.pickUp(player, m.id);
      case 'shell': {
        // From a tank they drive, or from the one the police sent after them.
        const driving = armored(player.state.vehicle?.kind ?? '');
        if (m.police ? player.state.wanted < 5 : !driving) return;
        if (Math.hypot(m.from[0]! - player.state.x, m.from[2]! - player.state.z) > 220) return;
        if (!within(player.shellTimes, 2, 2000, now)) return;
        for (const other of this.players.values()) {
          if (other === player || distance(other.state, player.state) > 450) continue;
          const spared =
            player.passive || other.passive || inSafeZone(other.state) || inSafeZone(player.state);
          other.send({ type: 'shell', from: m.from, way: m.way, live: m.police || !spared });
        }
        return;
      }
      case 'shot':
        // A gunshot clears the woods; an arrow does not.
        this.wildlife.scare(player.state, 75);
        for (const other of this.players.values())
          if (other !== player && distance(other.state, player.state) < 450)
            other.send({ type: 'shot', id: player.id, from: m.from, to: m.to });
        return;
      case 'hit': {
        const target = this.players.get(m.target);
        if (!target || target === player) return;
        // In the ring only the fighters matter to each other, whatever their settings.
        const bout = player.crew?.mission?.duel ?? target.crew?.mission?.duel;
        if (bout && (bout.has(player.id) || bout.has(target.id))) {
          const damage = bout.blow(player.id, target.id, m.damage, this.clock(now));
          if (damage === null || distance(target.state, player.state) > 8) return;
          return target.send({ type: 'hit', id: player.id, damage });
        }
        if (player.passive || target.passive) return;
        if (inSafeZone(target.state) || inSafeZone(player.state)) return;
        if (distance(target.state, player.state) > 260) return;
        // Nobody is thrown from across the street.
        if (m.throw && distance(target.state, player.state) > 6) return;
        target.send({
          type: 'hit',
          id: player.id,
          damage: m.damage,
          ...(m.throw ? { throw: m.throw } : {}),
        });
        return;
      }
      case 'parry': {
        const target = this.players.get(m.target);
        if (!target || target === player || distance(target.state, player.state) > 8) return;
        target.send({ type: 'parry', id: player.id });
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
        return this.save(player, m.progress, m.outfit);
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
      case 'team-register':
        return this.registerTeam(player, m.name);
      case 'crew-start': {
        const job = MISSIONS.find((mission) => mission.id === m.mission);
        if (!job) return;
        const crew = player.crew;
        if (!crew || crew.members.length < job.crew)
          return player.send({
            type: 'notice',
            text:
              job.crew > 2
                ? `${job.title} takes a crew of ${job.crew} or more: you are ${crew?.members.length ?? 1}. Invite players from the list (P).`
                : 'Crew missions need a crew of two or more. Invite someone from the player list (P).',
          });
        if (!crew.team)
          return player.send({
            type: 'notice',
            text: 'Register your team first: press J and give it a name.',
          });
        if (
          !startable(
            job,
            crew.members.map((m) => m.tour),
          )
        )
          return player.send({
            type: 'notice',
            text: `${crew.team.name} has done ${job.title} this round. It opens again once the other missions are done.`,
          });
        if (crew.mission)
          return player.send({ type: 'notice', text: 'Your crew is already on a mission.' });
        // Nobody starts it for the others: the whole crew stands in the circle.
        // A metre to spare: positions arrive a moment late.
        const there = ({ state }: Player) => !state.dead && inCircle(job, state, 1);
        if (!there(player))
          return player.send({
            type: 'notice',
            text: `Go to the ${job.title} marker to start it.`,
          });
        const away = crew.members.filter((m) => !there(m));
        const seated = crew.members.filter((m) => !job.race && (m.state.vehicle || m.state.ride));
        if (away.length || seated.length) {
          const names = (list: Player[]) => list.map((m) => m.name).join(', ');
          player.send({
            type: 'notice',
            text: away.length
              ? `Everyone has to be in the circle to start ${job.title}. Still missing: ${names(away)}.`
              : `Everyone has to be on foot to start ${job.title}. Still in a vehicle: ${names(seated)}.`,
          });
          if (now - crew.called > 8000) {
            crew.called = now;
            for (const m of away)
              if (m !== player)
                m.send({
                  type: 'notice',
                  text: `${player.name} is ready to start ${job.title}: get into the circle in ${job.place}.`,
                });
          }
          return;
        }
        // One vault, one lot and one grid: two crews cannot have them at once.
        if (['getaway', 'turf', 'race', 'duel', 'script'].includes(job.kind))
          for (const other of this.players.values())
            if (other.crew && other.crew !== crew && other.crew.mission?.job === job)
              return player.send({
                type: 'notice',
                text: `Another crew is on ${job.title} right now. Try again when they are done.`,
              });
        if (job.kind === 'getaway' && this.bank.open && !this.closeVault())
          return player.send({
            type: 'notice',
            text: 'The vault is still open from the last job. Clear everyone out of the bank first.',
          });
        crew.shares.clear();
        for (const m of crew.members) crew.shares.set(m.id, payShare(job, m.tour, crew.team.chain));
        crew.mission = new CoopMission(job.id, this.missionWorld(crew), now);
        crew.mission.brief(now);
        for (const member of crew.members)
          member.send({
            type: 'notice',
            text: `${player.name} started ${job.title}. ${job.phases[0]}.`,
          });
        this.sendCoop(crew, now);
        return;
      }
      case 'brief-skip':
        if (player.crew?.mission?.skip(player.id)) this.sendCoop(player.crew, now);
        return;
      case 'coop-quit':
        if (player.crew?.mission && player.crew.leader === player)
          player.crew.mission.quit(`${player.name} called off the mission.`);
        return;
      case 'pay': {
        const target = this.players.get(m.to);
        if (!target || target === player) return;
        const available = player.progress.cash + player.granted.cash - player.paid;
        if (m.amount > available)
          return player.send({
            type: 'notice',
            text: 'You can only send saved money: it saves in a moment, so try again soon.',
          });
        player.paid += m.amount;
        target.granted.cash += m.amount;
        target.send({ type: 'reward', cash: m.amount, xp: 0, reason: `Sent by ${player.name}` });
        player.send({ type: 'reward', cash: -m.amount, xp: 0, reason: `Sent to ${target.name}` });
        return;
      }
      case 'buy-home': {
        const lot = homeById(m.lot);
        if (!lot) return;
        const bought = this.buyDeed(
          player,
          HOME_PRICE,
          `${lot.number} Solstice Heights is yours`,
          ['a house', 'That house is sold, or you have one already.'],
          (progress) => this.store.buyHome(player.userId, lot.id, progress, player.appearance),
        );
        if (bought) this.homesChanged();
        return;
      }
      case 'buy-horse': {
        const horse = horseById(m.horse);
        if (!horse) return;
        const bought = this.buyDeed(
          player,
          HORSE_PRICE,
          `${horse.name} is yours`,
          ['a horse', 'That horse is sold, or you have one already.'],
          (progress) => this.store.buyHorse(player.userId, horse.id, progress, player.appearance),
        );
        if (bought) this.horsesChanged();
        return;
      }
      case 'call-horse':
        return this.callHorse(player, m.pose, now);
      case 'photo': {
        if (!inFair(player.state, 12) || !within(player.photoTimes, 6, 60_000, now)) return;
        const id = this.store.addPhoto(player.userId, m.photo, now);
        const photo: Photo = { ...m.photo, id, by: player.name };
        this.broadcast({ type: 'photo', photo });
        this.hung(photo);
        return;
      }
      case 'rocket':
        if (!inFair(player.state, 12) || !within(player.rocketTimes, 5, 10_000, now)) return;
        for (const other of this.players.values())
          if (other !== player && distance(other.state, player.state) < 2600) other.send(m);
        return;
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
  /** Pay for something that is one of a kind, at once and together with the deed. */
  private buyDeed(
    player: Player,
    price: number,
    reason: string,
    [what, taken]: [string, string],
    buy: (progress: Progress) => number | null,
  ) {
    const available = player.progress.cash + player.granted.cash - player.paid;
    if (price > available) {
      player.send({
        type: 'notice',
        text: `You need $${price.toLocaleString('en-US')} saved to buy ${what}: it saves in a moment, so try again soon.`,
      });
      return false;
    }
    // Saved with the deed, so a lost connection cannot undo either.
    const progress: Progress = { ...player.progress, cash: Math.floor(available - price) };
    const at = buy(progress);
    if (at === null) {
      player.send({ type: 'notice', text: taken });
      return false;
    }
    player.progress = progress;
    player.savedAt = at;
    player.granted.cash = 0;
    player.paid = 0;
    player.send({ type: 'reward', cash: -price, xp: 0, reason });
    return true;
  }
  /** Whether this player may take the reins or the wheel: an owned horse knows its owner. */
  private mayDrive(player: Player, source: number | undefined) {
    const horse = horseOfCar(source);
    if (!horse) return true;
    const owner = this.store.horses().find((entry) => entry.horse === horse.id)?.owner;
    return !owner || owner === player.name;
  }
  /** A player whistled: their horse sets out from a spot near them, brought in by their game. */
  private callHorse(player: Player, pose: CarPose, now: number) {
    const mine = this.store.horses().find((entry) => entry.owner === player.name);
    const horse = horseById(mine?.horse);
    if (!horse || player.state.dead || !this.carNear(player, pose, 130)) return;
    const source = HORSE_CARS_FROM + HORSES.indexOf(horse);
    let car = [...this.cars.values()].find((c) => c.source === source);
    if (car && (car.driver || car.passengers.length))
      return player.send({ type: 'notice', text: `Someone is on ${horse.name}.` });
    const { x, y, z, angle } = pose;
    if (car) {
      Object.assign(car, { x, y, z, angle, owner: player.id, roller: player.id, touched: now });
      return this.broadcast({ type: 'car', car: publicCar(car) });
    }
    car = {
      id: `${player.id}.h${now.toString(36)}`,
      kind: 'horse',
      color: horse.coat,
      ...{ x, y, z, angle, source },
      driver: null,
      passengers: [],
      owner: player.id,
      roller: player.id,
      touched: now,
    };
    this.putCar(car);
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
  /**
   * The game saves by itself as progress changes. The look is fixed once chosen: a save
   * only changes the outfit, and only to one this player has.
   */
  private save(player: Player, claimed: Progress, outfit: string) {
    // Money and xp the client could have earned on its own since the last save: one bank
    // job and steady work, but a tampered client cannot invent a fortune.
    const now = Date.now();
    const minutes = (now - player.lastSaveCheck) / 60_000;
    const base = player.progress.cash + player.granted.cash - player.paid;
    const allowance = Math.min(EARN_BURST, player.allowance + minutes * EARN_PER_MINUTE);
    const xpCap = player.progress.xp + player.granted.xp + 100 + minutes * 400;
    // Weapons and outfits bought since the last save were paid for out of that money.
    const before = new Set(player.progress.weapons ?? []);
    const wardrobe = new Set(player.progress.outfits ?? []);
    let weapons = claimed.weapons;
    let outfits = claimed.outfits.filter((id) => outfitPrice(id) > 0);
    let bought =
      weapons
        .filter((slot) => !before.has(slot) && !player.found.has(slot))
        .reduce((sum, slot) => sum + WEAPON_PRICES[slot], 0) +
      outfits.filter((id) => !wardrobe.has(id)).reduce((sum, id) => sum + outfitPrice(id), 0);
    if (bought > base + allowance) {
      weapons = weapons.filter((slot) => before.has(slot) || player.found.has(slot));
      outfits = outfits.filter((id) => wardrobe.has(id));
      bought = 0;
    }
    // Only an outfit everyone has, or one paid for, can be worn.
    const appearance: Appearance = {
      ...player.appearance,
      outfit: canWear(outfit, outfits) ? outfit : DEFAULT_OUTFIT,
    };
    const cash = Math.min(claimed.cash, Math.max(0, Math.floor(base + allowance - bought)));
    const progress: Progress = {
      ...claimed,
      ...parseLoadout(weapons, claimed.ammo),
      outfits,
      // Co-op and race counts are the server's own; the client cannot raise them.
      stats: {
        ...claimed.stats,
        coop: player.progress.stats.coop,
        races: player.progress.stats.races,
      },
      cash,
      xp: Math.min(claimed.xp, Math.floor(xpCap)),
    };
    const wearing = player.appearance.outfit;
    player.savedAt = this.store.saveProgress(player.userId, progress, appearance);
    player.progress = progress;
    player.appearance = appearance;
    player.granted = { cash: 0, xp: 0 };
    player.paid = 0;
    player.allowance = Math.max(0, allowance - Math.max(0, cash + bought - base));
    player.lastSaveCheck = now;
    player.send({ type: 'saved', at: player.savedAt });
    if (appearance.outfit !== wearing)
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
    if (!crew.members.length) {
      // The last of them: nobody is left for the tick to find, so what their mission put in
      // the world (vehicles, armed men, the alarm in the vault) goes now.
      crew.mission?.cleanup();
      crew.mission = null;
      return;
    }
    if (crew.leader === player) crew.leader = crew.members[0];
    for (const member of crew.members)
      member.send({ type: 'notice', text: `${player.name} left the crew.` });
    this.sendCrew(crew);
  }
  private sendCoop(crew: Crew, now: number) {
    crew.lastBroadcast = now;
    const mission = crew.mission;
    if (!mission) return;
    // Each of them may know something the others do not.
    for (const member of crew.members)
      member.send({ type: 'coop', mission: mission.state(now, member.id) });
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
          delete car.mission;
          car.owner = car.driver ?? car.passengers[0];
          this.broadcast({ type: 'car', car: publicCar(car) });
        }
      },
      clearCars: (at: { x: number; z: number }, radius: number, keep: readonly string[]) => {
        for (const car of [...this.cars.values()]) {
          // Not a horse someone paid for, nor another crew's getaway car.
          if (car.driver || car.passengers.length || car.mission || car.kind === 'horse') continue;
          if (keep.includes(car.id) || Math.hypot(car.x - at.x, car.z - at.z) > radius) continue;
          this.dropCar(car.id);
        }
      },
      bank: this.bank,
      post: (
        kind: Gunman['kind'],
        group: string,
        spots: readonly Spot[],
        walls?: readonly Wall[],
      ) => this.gunmen.spawn(kind, group, spots, walls),
      count: (group: string, at: { x: number; z: number }, radius: number) =>
        this.gunmen.around(group, at, radius),
      sic: (group: string, foes: string[], alerted = false) =>
        this.gunmen.sic(group, foes, alerted),
      standing: (group: string) => this.gunmen.alive(group),
      restock: (kind: WildKind, at: { x: number; z: number }, coat?: string) =>
        this.wildlife.restock(kind, at, coat),
      dismiss: (group: string) => {
        // The bank keeps the one guard who works there.
        const [keep] =
          group === BANK_GROUP ? this.gunmen.of(group).filter((m) => m.health > 0) : [];
        if (keep) keep.home = { ...PLACES.guards[0] };
        this.gunmen.standDown(group, (man) => man !== keep);
      },
      award: (id: string, cash: number, xp: number, reason: string) => {
        const winner = crew.members.find((m) => m.id === id);
        if (!winner) return;
        winner.progress.stats.races++;
        this.reward(winner, ...this.due(crew, winner, { cash, xp }), reason);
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
      [...this.cars.values()].filter((c) => !c.mission && c.owner === owner && c.id !== car.id);
    const empty = (c: Car) => !c.driver && !c.passengers.length && !c.mission;
    const evict = (list: Car[], keep: number) => {
      const spare = list.filter(empty).sort((a, b) => a.touched - b.touched);
      while (list.length > keep && spare.length) {
        const old = spare.shift()!;
        list.splice(list.indexOf(old), 1);
        this.dropCar(old.id);
      }
    };
    if (car.owner) evict(owned(car.owner), LIMITS.carsPerPlayer - 1);
    const street = [...this.cars.values()];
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
    if (!this.carNear(player, info, LIMITS.carReach + 3)) return;
    if (seat === 'driver' && !this.mayDrive(player, info.source))
      return player.send({ type: 'car-gone', id: info.id });
    this.leaveSeat(player);
    const car: Car = {
      ...info,
      driver: seat === 'driver' ? player.id : null,
      passengers: seat === 'passenger' ? [player.id] : [],
      owner: player.id,
      touched: now,
    };
    delete car.mission;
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
    if (seat === 'driver' && !this.mayDrive(player, car.source))
      return refuse('That horse belongs to someone else.');
    if (seat === 'driver' && car.driver) return refuse('Someone is already driving it.');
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
      if (Math.hypot(pose.x - car.x, pose.z - car.z) < 60)
        Object.assign(car, { air: undefined, ...pose });
    } else if (car.passengers.includes(player.id))
      car.passengers = car.passengers.filter((p) => p !== player.id);
    else return;
    if (car.driver === null && !car.passengers.includes(player.id)) car.roller = player.id;
    car.touched = now;
    this.broadcast({ type: 'car', car: publicCar(car) });
  }
  /** A car its driver jumped out of rolls on, where their game says, until it stops. */
  private rollCar(player: Player, id: string, pose: CarPose, speed: number, now: number) {
    const car = this.cars.get(id);
    if (!car || car.driver || car.roller !== player.id) return;
    if (Math.hypot(pose.x - car.x, pose.z - car.z) > 40) return;
    Object.assign(car, { air: undefined, ...pose });
    car.touched = now;
    this.nearby(car, LIMITS.newsRange, { type: 'car-roll', id, ...pose, speed }, player);
  }
  /** An aircraft came down hard: everyone sees it go up, and it is gone. */
  private wreckCar(player: Player, id: string, pose: CarPose) {
    const car = this.cars.get(id);
    if (!car || !(flies(car.kind) || armored(car.kind))) return;
    if (car.driver !== player.id && (car.driver || car.roller !== player.id)) return;
    if (Math.hypot(pose.x - car.x, pose.z - car.z) > 60) return;
    this.broadcast({ type: 'car-wrecked', id, ...pose });
    this.dropCar(id);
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

  // ----- traffic and creatures -----------------------------------------------------------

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
    for (const mauling of this.wildlife.step(
      dt,
      people.map((p) => this.prey(p.id, p)),
    )) {
      this.players
        .get(mauling.player)
        ?.send({ type: 'mauled', i: mauling.i, damage: mauling.damage });
    }
    const marks: Mark[] = [...this.players.values()].map((p) => ({
      id: p.id,
      x: p.state.x,
      y: p.state.y,
      z: p.state.z,
      speed: Math.abs(p.state.speed),
      dead: p.state.dead,
      driving: !!p.state.vehicle || !!p.state.ride,
    }));
    for (const shot of this.gunmen.step(dt, marks)) {
      const man = this.gunmen.men.get(shot.i)!;
      if (shot.hit) this.players.get(shot.target)?.crew?.mission?.struck(shot.target, shot.damage);
      this.nearby(man, LIMITS.newsRange, {
        type: 'gunfire',
        i: shot.i,
        to: shot.to,
        target: shot.target,
        damage: shot.hit ? shot.damage : 0,
      });
    }
    if (++this.simBeat % 2) return;
    for (const player of this.players.values()) {
      if (player.socket.backlog >= 256 * 1024) continue;
      player.send({
        type: 'npcs',
        traffic: this.traffic.snapshot(player.state, NPC_RANGE.traffic),
        creatures: this.creatures.snapshot(player.state, NPC_RANGE.creatures),
        gunmen: this.gunmen.snapshot(player.state, NPC_RANGE.gunmen),
        wild: this.wildlife.snapshot(player.state),
      });
    }
  }
  /** A player hurt a creature; a kill earns its xp and counts toward a siege. */
  private hitCreature(player: Player, index: number, damage: number, now: number) {
    const creature = this.creatures.creatures[index];
    if (!creature || player.state.dead) return;
    if (!within(player.hitTimes, LIMITS.creatureHits, 1000, now)) return;
    if (Math.hypot(creature.x - player.state.x, creature.z - player.state.z) > 260) return;
    const kill = this.creatures.hit(index, damage, player.id, this.siege());
    if (!kill) return;
    this.nearby(creature, NPC_RANGE.creatures, { type: 'creature-down', i: index, by: player.id });
    // Whoever fells the chief, the village is rid of it.
    if (kill.chief) for (const { crew } of this.players.values()) crew?.mission?.chiefFell();
    if (player.crew?.mission?.creatureDown(player.member(), now)) this.sendCoop(player.crew, now);
  }
  /** A player as the animals see them: shut in a car, they are out of reach; on a horse, not. */
  private prey(id: string, at: Walker): WildWalker {
    const { vehicle, ride } = this.players.get(id)!.state;
    const seat = vehicle?.id ?? ride;
    const inCar = !!seat && this.cars.get(seat)?.kind !== 'horse';
    return { id, x: at.x, z: at.z, dead: at.dead, safe: !!at.aloft || inCar };
  }
  /** A player hurt an animal; whoever brings it down is paid for it. */
  private hitBeast(player: Player, i: number, damage: number, now: number) {
    const beast = this.wildlife.beasts[i];
    if (!beast || beast.health <= 0 || player.state.dead) return;
    if (!within(player.hitTimes, LIMITS.creatureHits, 1000, now)) return;
    if (Math.hypot(beast.x - player.state.x, beast.z - player.state.z) > 320) return;
    const by = { id: player.id, x: player.state.x, z: player.state.z, dead: false };
    if (!this.wildlife.hit(i, damage, by)) return;
    const { cash, xp } = WILD[beast.kind];
    player.granted.cash += cash;
    player.granted.xp += xp;
    player.send({
      type: 'reward',
      cash,
      xp,
      reason: `You brought down ${beast.kind === 'elephant' ? 'an' : 'a'} ${beast.kind}`,
    });
    if (player.crew?.mission?.felled(beast)) this.sendCoop(player.crew, now);
  }
  /** Send something to everyone within `range` of a point. */
  private nearby(
    at: { x: number; z: number },
    range: number,
    message: ServerMessage,
    except?: Player,
  ) {
    const text = JSON.stringify(message);
    for (const other of this.players.values())
      if (
        other !== except &&
        other.socket.backlog < 256 * 1024 &&
        Math.hypot(other.state.x - at.x, other.state.z - at.z) < range
      )
        other.socket.send(text);
  }

  // ----- the bank, its guards and the Kings ---------------------------------------------

  /** A player hurt a guard or a King; the dead leave a pistol and what was in their pocket. */
  private hitGunman(player: Player, i: number, damage: number, now: number) {
    const man = this.gunmen.men.get(i);
    if (!man || man.health <= 0 || player.state.dead) return;
    if (!within(player.hitTimes, LIMITS.creatureHits, 1000, now)) return;
    if (Math.hypot(man.x - player.state.x, man.z - player.state.z) > 260) return;
    if (!this.gunmen.hit(i, damage, player.id)) return;
    for (const crew of new Set([...this.players.values()].map((p) => p.crew)))
      if (crew?.mission?.manDown(i)) this.sendCoop(crew, now);
    this.nearby(man, LIMITS.newsRange, { type: 'gunman-down', i, by: player.id });
    // The bank's floor stands a step above the street.
    const y = man.home.y ?? (man.kind === GUNMAN_GUARD ? 0.9 : 0);
    if (man.kind === GUNMAN_VIP) return;
    this.drop('gun', man.x, y, man.z, DROPPED_ROUNDS, now);
    this.drop('cash', man.x + 0.5, y, man.z + 0.3, 10 + (i % 3), now);
  }
  private sendBank() {
    const text = JSON.stringify(this.bank);
    if (text === this.bankSent) return;
    this.bankSent = text;
    this.broadcast({ type: 'bank', bank: this.bank });
  }
  /** Shut the vault with its cash back in place, unless someone is in the bank. */
  private closeVault() {
    const bank = PLACES.bank;
    for (const { state } of this.players.values())
      if (state.x > bank.minX && state.x < bank.maxX && state.z > bank.minZ && state.z < bank.maxZ)
        return false;
    Object.assign(this.bank, { drill: 0, driller: null, open: false, alarm: false, taken: 0 });
    return true;
  }
  /** Twice a second: the vault after a robbery, the guard's shift, and shared news of it. */
  private watchBank(now: number) {
    const bank = this.bank;
    if (bank.heist) this.robbedAt = now;
    else if ((bank.alarm || bank.drill > 0) && now - this.robbedAt > VAULT_RESET) this.closeVault();
    if (this.gunmen.alive(BANK_GROUP) || bank.heist) this.guardGone = now;
    else if (now - this.guardGone > STAFF_RETURN)
      this.gunmen.spawn(GUNMAN_GUARD, BANK_GROUP, PLACES.guards.slice(0, 1));
    this.sendBank();
  }
  /** Someone behind a counter died: for everyone, until they are back at work. */
  private staffDown(player: Player, id: string, now: number) {
    if (this.staff.has(id) || this.staff.size >= 40) return;
    if (!within(player.staffTimes, 8, 10_000, now)) return;
    this.staff.set(id, now);
    this.broadcast({ type: 'staff', down: [...this.staff.keys()] });
  }
  private staffReturn(now: number) {
    let back = false;
    for (const [id, at] of this.staff)
      if (now - at > STAFF_RETURN) back = this.staff.delete(id) || back;
    if (back) this.broadcast({ type: 'staff', down: [...this.staff.keys()] });
  }

  // ----- cash and pistols on the ground ---------------------------------------------------

  private drop(kind: Drop['kind'], x: number, y: number, z: number, amount: number, now: number) {
    const drop: Drop = { id: ++this.dropCount, kind, x, y, z, amount };
    this.drops.set(drop.id, { ...drop, at: now });
    this.broadcast({ type: 'drop', drop });
    if (this.drops.size > MAX_DROPS) this.dropGone(this.drops.keys().next().value!, null);
  }
  private dropGone(id: number, by: string | null) {
    if (this.drops.delete(id)) this.broadcast({ type: 'drop-gone', id, by });
  }
  /**
   * What someone had on them falls where they died. The server knows who on the street is
   * dead and what each of them carries, so nobody is searched twice.
   */
  private loot(player: Player, m: Extract<ClientMessage, { type: 'loot' }>, now: number) {
    if (Math.hypot(m.x - player.state.x, m.z - player.state.z) > 260) return;
    if (m.ped === null) {
      // An officer after this player: only those who are wanted meet any.
      if (player.state.wanted && within(player.lootTimes, 10, 60_000, now))
        this.drop('gun', m.x, m.y, m.z, DROPPED_ROUNDS, now);
      return;
    }
    if (this.peds.get(m.ped)?.health !== 0 || this.searched.has(m.ped)) return;
    this.searched.add(m.ped);
    const pockets = pocketsOf(m.ped, isPatrolman(m.ped));
    this.drop('cash', m.x, m.y, m.z, pockets.cash, now);
    if (pockets.gun) this.drop('gun', m.x + 0.5, m.y, m.z + 0.35, DROPPED_ROUNDS, now);
  }
  private pickUp(player: Player, id: number) {
    const drop = this.drops.get(id);
    if (!drop || player.state.dead || player.state.vehicle || player.state.ride) return;
    // A little further than the game's own reach: positions arrive late.
    if (Math.hypot(drop.x - player.state.x, drop.z - player.state.z) > LIMITS.pickupReach + 3)
      return;
    this.dropGone(id, player.id);
    if (drop.kind === 'gun') player.found.add(1);
    else {
      player.granted.cash += drop.amount;
      player.send({ type: 'reward', cash: drop.amount, xp: 0, reason: 'Picked up' });
    }
  }

  // ----- the street crowd -------------------------------------------------------------

  /** Relay what happened to pedestrians to players near enough to see it. */
  private pedEvent(player: Player, event: PedEvent, now: number) {
    if (!within(player.pedTimes, 16, 1000, now)) return;
    if (event.kind === 'hit') {
      const ped = this.peds.get(event.i) ?? { health: 100, at: now };
      ped.health = Math.max(0, ped.health - event.damage);
      ped.at = now;
      this.peds.set(event.i, ped);
    }
    // Someone new at the wheel of the traffic, dragged out in their turn.
    if (event.kind === 'eject') {
      this.peds.delete(event.i);
      this.searched.delete(event.i);
    }
    this.nearby(player.state, LIMITS.newsRange, { type: 'ped', id: player.id, event }, player);
  }
  /** Hurt people recover after a minute; the dead are replaced after two. */
  private healPeds(now: number) {
    for (const [i, ped] of this.peds)
      if (now - ped.at > (ped.health > 0 ? 60_000 : 120_000)) {
        this.peds.delete(i);
        this.searched.delete(i);
      }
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
          member.send({ type: 'coop', mission: null });
          member.send(
            result.duel
              ? { type: 'duel-result', title: mission.job.title, ...result.duel }
              : result.race
                ? { type: 'race-result', title: mission.job.title, ...result.race }
                : {
                    type: 'coop-result',
                    title: mission.job.title,
                    passed: result.passed,
                    detail: result.detail,
                  },
          );
          const pay = result.pay.get(member.id);
          if (!pay) continue;
          member.progress.stats.coop++;
          if (!mission.job.pot)
            this.reward(member, ...this.due(crew, member, pay), mission.job.title);
        }
        // The bank's money is one pot: nobody is paid until everyone has got away.
        if (result.passed && mission.job.pot) {
          this.pots.push({
            due: new Map(
              crew.members.map((m) => [
                m,
                this.due(crew, m, { cash: mission.job.reward, xp: mission.job.xp }),
              ]),
            ),
            reason: mission.job.title,
            told: false,
          });
          this.settlePots();
        }
        this.tally(crew, mission.job, result.passed);
        if (result.race || result.duel) this.system(`${mission.job.title}: ${result.detail}`);
        else if (result.passed)
          this.system(
            `${crew.members.map((m) => m.name).join(', ')} completed ${mission.job.title}.`,
          );
      } else if (changed || now - crew.lastBroadcast > 1000) this.sendCoop(crew, now);
    }
    this.settlePots();
    this.watchBank(now);
    this.staffReturn(now);
    for (const [id, drop] of this.drops) if (now - drop.at > DROP_LIFE) this.dropGone(id, null);
    this.healPeds(now);
    this.updateVoice();
  }
  /** A member's own pay: more for a team on a run, less for doing the same job again. */
  private due(crew: Crew, member: Player, pay: { cash: number; xp: number }): [number, number] {
    const share = crew.shares.get(member.id) ?? 1;
    return [Math.round((pay.cash * share) / 10) * 10, Math.round(pay.xp * Math.min(1, share))];
  }
  /** The leader names the crew: from then on it is a team, and missions are open to it. */
  private registerTeam(player: Player, name: string) {
    const { crew } = player;
    if (!crew || crew.members.length < 2 || crew.leader !== player || crew.mission) return;
    const team = this.store.team(name, [
      player.userId,
      ...crew.members.filter((m) => m !== player).map((m) => m.userId),
    ]);
    if (!team)
      return player.send({
        type: 'notice',
        text: `“${name}” belongs to another team. Pick a different name.`,
      });
    crew.team = { name: team.name, done: team.done, chain: 0 };
    this.sendCrew(crew);
    for (const m of crew.members)
      m.send({ type: 'notice', text: `You are now ${team.name}. Pick a mission with J.` });
  }
  /** After a mission: the team's run, and who has finished a round of them all. */
  private tally(crew: Crew, job: Job, passed: boolean) {
    const { team } = crew;
    if (team && !isContest(job)) team.chain = passed ? team.chain + 1 : 0;
    if (!passed) return this.sendCrew(crew);
    if (team) {
      team.done++;
      this.store.teamPassed(team.name);
    }
    for (const member of crew.members) {
      if (!member.tour.includes(job.id)) {
        member.tour = [...member.tour, job.id];
        this.store.toured(member.userId, job.id);
      }
      if (!roundDone(MISSIONS, crew.members.length, member.tour)) continue;
      member.tour = [];
      this.store.newTour(member.userId);
      this.reward(member, ROUND_BONUS, 0, 'a full round of missions');
    }
    this.sendCrew(crew);
  }
  /** Pay out, or write off, what crews are still running from the police with. */
  private settlePots() {
    for (const pot of [...this.pots]) {
      const { due, reason } = pot;
      const members = [...due.keys()];
      const down = members.find((m) => m.state.dead);
      if (!down && members.some((m) => m.state.wanted)) {
        if (!pot.told) for (const [m, [cash]] of due) m.send({ type: 'held', cash, reason });
        pot.told = true;
        continue;
      }
      this.pots.splice(this.pots.indexOf(pot), 1);
      for (const [member, [cash, xp]] of due) {
        if (pot.told) member.send({ type: 'held', cash: 0, reason });
        if (!down) {
          member.granted.cash += cash;
          member.granted.xp += xp;
          member.send({ type: 'reward', cash, xp, reason });
        } else
          member.send({
            type: 'notice',
            text: `${down === member ? 'You' : down.name} went down before the police lost the crew. Nobody gets paid for ${reason}.`,
          });
      }
    }
  }
  /**
   * Voice connects crewmates wherever they are, and anyone else nearby, with hysteresis so
   * the edge does not flicker.
   */
  private updateVoice() {
    for (const player of this.players.values()) {
      const peers = new Set<string>();
      if (player.voice)
        for (const other of this.players.values()) {
          if (other === player || !other.voice) continue;
          const d = distance(player.state, other.state);
          const connected = player.voicePeers.has(other.id);
          const crewmates = !!player.crew && player.crew === other.crew;
          if (crewmates || d < LIMITS.voiceRange || (connected && d < LIMITS.voiceDrop))
            peers.add(other.id);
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
  /** The most players in at once since the server started, and when. */
  readonly peak = { players: 0, at: Date.now() };
  readonly startedAt = Date.now();
  private stopped = false;
  private readonly timer: NodeJS.Timeout;
  private readonly store: Store;
  private readonly ice: IceProvider;
  /** Crews from before a restart, until everyone has had time to come back. */
  private kept: KeptCrew[];
  private readonly started = Date.now();
  /** Players whose connection dropped, and when their place is given up. */
  private readonly lingering = new Map<Player, NodeJS.Timeout>();
  constructor(store: Store, ice: IceProvider) {
    this.store = store;
    this.ice = ice;
    this.kept = store.takeCrews(Date.now() - REGROUP) as KeptCrew[];
    let step = 0,
      beat = 0,
      last = Date.now();
    this.timer = setInterval(() => {
      // Every 100 ms: traffic and creatures.
      const now = Date.now();
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      this.each((world) => world.simulate(dt, now));
      if (++step % 5) return;
      // Every 500 ms: crew missions and voice neighbors.
      this.each((world) => world.tick(now));
      // Every 5 s: the shared clock that places pedestrians and the armored truck.
      if (beat % 10 === 0) for (const world of this.worlds) world.sendClock();
      // Keepalive: ping every 10 s and drop clients silent for 30 s. Players far from the
      // server, on mobile data or with a menu open (no position updates) must not be cut
      // off by one slow pong: a reconnect gives them a new id and loses crew and voice.
      if (++beat % 20) return;
      for (const player of this.online.values()) {
        if (this.lingering.has(player)) continue;
        if (now - player.socket.lastSeen > KEEPALIVE_TIMEOUT) player.socket.terminate();
        else player.socket.ping();
      }
    }, 100);
    this.timer.unref();
  }
  /** Run every world; one that fails a step is noted and carries on with the next. */
  private each(step: (world: World) => void) {
    for (const world of this.worlds)
      try {
        step(world);
      } catch (error) {
        console.error(`${world.name} failed a step:`, error);
      }
  }
  get count() {
    return this.online.size;
  }
  /** The public worlds to choose from (every copy of Bay City counts as the one place). */
  get choices() {
    return [{ id: 'bay-city', name: 'Bay City', kind: 'public' as const, players: this.count }];
  }
  stop() {
    clearInterval(this.timer);
    for (const timer of this.lingering.values()) clearTimeout(timer);
    // Play time so far is kept before the sockets close (the store closes right after).
    const now = Date.now();
    for (const player of this.online.values()) {
      this.store.played(player.userId, (now - player.joinedAt) / 1000, now);
      player.joinedAt = now;
    }
    this.store.keepCrews(this.worlds.flatMap((world) => world.keptCrews()));
    this.stopped = true;
    for (const player of this.online.values()) player.socket.close(1001);
  }
  /** Who is in the world right now: account, world and when they came in. */
  presence() {
    const out = new Map<number, { world: string; since: number }>();
    for (const [userId, player] of this.online) {
      const world = this.worlds.find((w) => w.players.get(player.id) === player);
      out.set(userId, { world: world?.name ?? '', since: player.joinedAt });
    }
    return out;
  }
  /** Each world and how many are in it. */
  worldList() {
    return this.worlds.map((world) => ({ name: world.name, players: world.players.size }));
  }
  /** A blocked account leaves the world at once; its client stops trying to come back. */
  kick(userId: number) {
    const player = this.online.get(userId);
    if (!player) return false;
    player.send({ type: 'notice', text: 'This account has been blocked from Bay City.' });
    this.dismiss(player, 4003);
    return true;
  }
  connect(
    socket: Socket,
    userId: number,
    profile: ProfileRow,
    country: string | null = null,
    resume: string | null = null,
  ) {
    const before = this.online.get(userId);
    const place = before && this.worlds.find((w) => w.players.get(before.id) === before);
    if (before && place && resume === before.id) {
      // The same visit on a new connection: they were never gone.
      clearTimeout(this.lingering.get(before));
      this.lingering.delete(before);
      const old = before.socket;
      before.socket = socket;
      old.onMessage = old.onClose = null;
      old.close(STALE);
      this.listen(before, place);
      place.resume(before);
      return before;
    }
    // Somebody whose line dropped and who starts afresh gives up their old place.
    if (before && this.lingering.has(before)) this.depart(before);
    // One session per account: a new login replaces the old connection.
    const other = this.online.get(userId);
    if (other) this.dismiss(other, 4000);
    const player = new Player(
      userId,
      profile.name,
      profile.appearance,
      profile.progress,
      profile.saved_at,
      socket,
    );
    player.tour = this.store.tour(userId);
    let world = this.worlds.find((w) => !w.full);
    if (!world) {
      world = new World(
        `Bay City ${this.worlds.length + 1}`,
        this.store,
        this.ice,
        () => {
          const homes = this.store.homes();
          for (const each of this.worlds) each.sendHomes(homes);
        },
        () => {
          const horses = this.store.horses();
          for (const each of this.worlds) each.sendHorses(horses);
        },
        (photo) => {
          for (const each of this.worlds)
            if (each !== world) each.broadcast({ type: 'photo', photo });
        },
      );
      this.worlds.push(world);
    }
    const home = world;
    this.online.set(userId, player);
    if (this.online.size > this.peak.players)
      Object.assign(this.peak, { players: this.online.size, at: Date.now() });
    this.store.arrived(userId, country);
    this.listen(player, home);
    home.join(player);
    if (this.kept.length) {
      if (Date.now() - this.started > REGROUP) this.kept = [];
      const crew = this.kept.find((c) => c.members.includes(userId));
      if (crew) home.regroup(player, crew);
    }
    return player;
  }
  private listen(player: Player, home: World) {
    const { socket } = player;
    let dismissed = false;
    socket.onMessage = (text) => {
      if (home.receive(player, text)) return;
      dismissed = true;
      socket.close(1003);
    };
    socket.onClose = (code) => {
      // Saying goodbye (leaving, closing the page) is leaving. A line that just dropped may
      // be back in a moment, and their crew and seat wait for them.
      const dropped = code === STALE || (code === null && !this.dismissed.delete(player));
      if (!dropped || dismissed || this.stopped) return this.depart(player);
      const timer = setTimeout(() => this.depart(player), LINGER);
      timer.unref();
      this.lingering.set(player, timer);
    };
  }
  /** Those the server itself is showing out: they do not linger. */
  private readonly dismissed = new Set<Player>();
  private dismiss(player: Player, code: number) {
    if (this.lingering.has(player)) return this.depart(player);
    this.dismissed.add(player);
    player.socket.close(code);
  }
  /** Out of the world for good. */
  private depart(player: Player) {
    clearTimeout(this.lingering.get(player));
    this.lingering.delete(player);
    const { userId } = player;
    const home = this.worlds.find((w) => w.players.get(player.id) === player);
    home?.leave(player);
    if (!this.stopped) this.store.played(userId, (Date.now() - player.joinedAt) / 1000);
    if (this.online.get(userId) === player) this.online.delete(userId);
    const index = home ? this.worlds.indexOf(home) : -1;
    if (home && !home.players.size && index > 0) this.worlds.splice(index, 1);
  }
}
