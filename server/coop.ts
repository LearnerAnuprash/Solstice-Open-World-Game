// Crew missions. The server runs them from what players report (positions, seats, deaths,
// kills), so a mission only advances when the crew is really where it needs to be. Each
// mission is a short story in phases; every phase has its own objective and map target.
import { BRIEFINGS, timeline } from '../shared/briefings.ts';
import {
  VAULT_STACKS,
  armored,
  flies,
  twoWheeled,
  truckAt,
  type BankView,
  type CarInfo,
  type CoopState,
  type CrewMission,
  type RacerState,
  type TruckState,
} from '../shared/protocol.ts';
import {
  CLEAR_AHEAD,
  GRID,
  PURSE_PER_RACER,
  RaceTracker,
  START_LINE,
  purse,
} from '../shared/race.ts';
import type { WildKind } from '../shared/wildlife.ts';
import { GUNMAN_GUARD, GUNMAN_KING, type GunmanKind, type Wall } from '../shared/npcs.ts';
import { Duel, PURSE_PER_FIGHTER, RING, type FighterState } from '../shared/duel.ts';
import type { Spot } from './gunmen.ts';
import { ScriptRun, type Script } from './stages.ts';
import { SCRIPTED } from './missions/index.ts';

export { alongLoop, truckAt } from '../shared/protocol.ts';

export interface Member {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  speed: number;
  wanted: number;
  health: number;
  /** The shared car this member drives, or rides in. */
  driving: string | null;
  riding: string | null;
  dead: boolean;
  /** Holding E at something: the vault's drill, or a mission's own work. */
  drilling: boolean;
}

/** What a mission may ask of the world it runs in. */
export interface MissionWorld {
  members(): Member[];
  /** Seconds on the world clock. */
  clock(now: number): number;
  car(id: string): CarInfo | undefined;
  spawnCar(car: Omit<CarInfo, 'id' | 'driver' | 'passengers'>): string;
  removeCar(id: string): void;
  /** Take away the empty cars left within `radius` of a point, but for the ones to `keep`. */
  clearCars(at: { x: number; z: number }, radius: number, keep: readonly string[]): void;
  /** Solstice Bank's vault, the same one for everybody in the world. */
  bank: BankView;
  /** Post guards or Kings in a group; they go for `foes` as soon as they see them. */
  post(kind: GunmanKind, group: string, spots: readonly Spot[], walls?: readonly Wall[]): number[];
  /** How many of a group are on their feet within `radius` of a point. */
  count(group: string, at: { x: number; z: number }, radius: number): number;
  /** Bring back a kind of animal round a place, when none that will do is left alive. */
  restock(kind: WildKind, at: { x: number; z: number }, coat?: string): void;
  /** Set a group on these players. */
  sic(group: string, foes: string[], alerted?: boolean): void;
  standing(group: string): number;
  /** The fight is over: those who came for it leave. */
  dismiss(group: string): void;
  /** Pay one member now, rather than everyone at the end. */
  award(id: string, cash: number, xp: number, reason: string): void;
}

interface Point {
  x: number;
  z: number;
}

type Kind = 'getaway' | 'armored' | 'siege' | 'turf' | 'race' | 'duel' | 'script';
export interface Job extends CrewMission {
  kind: Kind;
  phases: string[];
  /** How a scripted mission goes, and what is said at the end of it. */
  script?: Script;
  success?: string;
  /** One pot for the whole crew: nobody is paid until nobody is wanted. */
  pot?: boolean;
}

/** Written as stages: the list of phases follows from them. */
const scripted = ({
  meet,
  ...job
}: Omit<Job, 'kind' | 'phases'> & { meet: string; script: Script }): Job => ({
  ...job,
  kind: 'script',
  phases: [meet, ...job.script.stages.map((stage) => stage.title)],
});

export const MISSIONS: readonly Job[] = [
  {
    id: 'getaway',
    kind: 'getaway',
    title: 'The Getaway',
    tagline: 'Rob Solstice Bank with a crew of three or more, then all ride out in one car.',
    pot: true,
    description:
      'One of you holds the drill to the vault while the others cover them: the guards come shooting, and the more of you there are, the more of them. Clear out the cash, pile into the getaway car (one drives, the rest ride along) and lose the heat at the old pier. It pays $1,000 a head, and only if everybody lives until the police are lost.',
    place: 'Solstice Bank',
    reward: 1000,
    xp: 400,
    minutes: 12,
    crew: 3,
    start: { x: -210, z: -150 },
    phases: [
      'Assemble outside Solstice Bank',
      'Drill the vault open and hold off the guards',
      'Clear out the vault',
      'Everyone into the getaway car',
      'Lose the heat at the old pier',
    ],
  },
  {
    id: 'armored',
    kind: 'armored',
    title: 'Gold Rush',
    tagline: 'Box in an armored truck, crack it open, and run the gold out of town.',
    description:
      'An armored truck circles Eastside. Drive alongside it to force it off the road, crack the doors on foot while security calls it in, then whoever grabs the gold carries it to the barn at Golden Meadows. Nobody can go down: lose one of the crew and the job is off.',
    place: 'Eastside',
    reward: 2500,
    xp: 350,
    minutes: 12,
    crew: 2,
    start: { x: 430, z: 10 },
    phases: [
      'Assemble in Eastside',
      'Run the armored truck off the road',
      'Crack the truck open',
      'Carry the gold to Golden Meadows',
    ],
  },
  {
    id: 'siege',
    kind: 'siege',
    title: 'Hold Pine Hollow',
    tagline: 'Three waves of creatures. Nobody leaves the village.',
    description:
      'Pine Hollow is under siege. Ride up the mountain road together and hold the village through three waves of creatures. Kills only count inside the village, and if the whole crew walks away, it falls.',
    place: 'Pine Hollow',
    reward: 1500,
    xp: 500,
    minutes: 14,
    crew: 2,
    start: { x: 1050, z: -880 },
    phases: ['Ride out to Pine Hollow', 'Wave one', 'Wave two', 'Final wave'],
  },
  {
    id: 'turf',
    kind: 'turf',
    title: "Kings' Ransom",
    tagline: 'Raid the Purple Kings, crack their stash and bring it home.',
    description:
      "Storm the Purple Kings' lot in Palm Heights: they are armed and they shoot on sight. Take every one of them down, crack the stash, and get it to The Meridian. Whoever cracks it carries it; protect them on the way.",
    place: 'Palm Heights',
    reward: 2000,
    xp: 300,
    minutes: 12,
    crew: 2,
    start: { x: 300, z: 300 },
    phases: [
      "Assemble near the Kings' lot",
      'Take down the Purple Kings',
      'Crack the stash',
      'Bring the stash to The Meridian',
    ],
  },
  {
    id: 'race',
    kind: 'race',
    title: 'Sundust Run',
    tagline: 'Race your crew round the southern hills. The winner takes the whole purse.',
    description:
      'Everyone brings their own car (four wheels) to the start line outside Solstice Heights. Race through Sundust Village, then pick your way: the long, easy coast road, the narrow smugglers’ cave, or the shortest and hardest, over a broken bridge you have to jump. All three meet again for the run back to town. Only first place is paid: $1,000 for every driver in the race.',
    place: 'Solstice Heights',
    reward: PURSE_PER_RACER,
    xp: 250,
    minutes: 12,
    crew: 2,
    race: true,
    start: { x: Math.round(START_LINE.x), z: Math.round(START_LINE.z) },
    phases: [
      'Bring your own car to the start line (four wheels, no bikes)',
      'On the grid: wait for the lights',
      'Race! First over the line takes it all',
    ],
  },
  {
    id: 'duel',
    kind: 'duel',
    title: 'The Tidewater Ring',
    tagline: 'Cross swords with your own team on the beach. One champion, one purse.',
    description:
      'Two to four of you step into the ring by Ocean Drive with matched swords. Wind up heavy blows, parry and riposte, leap in, change style with T. The rule changes every round: classic, glass blades, then masters, where only heavy blows truly bite. Step over the rope for three seconds and the round is lost. Nobody gets hurt for real, and the champion takes $750 for every fighter.',
    place: 'Ocean Drive beach',
    reward: PURSE_PER_FIGHTER,
    xp: 200,
    minutes: 12,
    crew: 2,
    duel: true,
    start: { x: RING.x + 15, z: RING.z },
    phases: ['Gather at the ring on the beach', 'Fight for the ring'],
  },
  ...SCRIPTED.map(scripted),
];

/** The cards clients show, without the server's bookkeeping. */
export const missionCards = (): CrewMission[] =>
  MISSIONS.map(({ kind: _k, phases: _p, script: _s, success: _t, pot: _o, ...card }) => card);

/** Places the missions use, shared with tests. */
export const PLACES = Object.freeze({
  bank: { minX: -230, maxX: -190, minZ: -217, maxZ: -177 },
  keypad: { x: -207.4, z: -205.8, radius: 2.4 },
  /** The stacks of cash in the vault, in the order the game builds them. */
  stacks: [-214.7, -205.3].flatMap((x) => [-215, -212.5, -210].map((z) => ({ x, z }))),
  /** Where the bank's guards stand, and the corners the rest come running from. */
  guards: [
    { x: -214, z: -180.5, angle: Math.PI },
    { x: -219, z: -192, angle: Math.PI },
    { x: -200.5, z: -191, angle: Math.PI },
    { x: -193.6, z: -194, angle: Math.PI },
    { x: -221, z: -181, angle: Math.PI },
    { x: -199, z: -180.5, angle: Math.PI },
  ],
  backup: [
    { x: -234, z: -170, angle: -Math.PI / 2 },
    { x: -186, z: -170, angle: Math.PI / 2 },
  ],
  getawayCar: { x: -135, z: -150, angle: 0 },
  pier: { x: -575, z: -545, radius: 22 },
  truckLoop: [
    { x: 285, z: -275 },
    { x: 285, z: 275 },
    { x: 555, z: 275 },
    { x: 555, z: -275 },
  ],
  barn: { x: 680, z: 1250, radius: 18 },
  village: { x: 1050, z: -900, radius: 140 },
  lot: { x: 350, z: 350 },
  /** Where more Kings come from, out of sight of the lot, and where each of them heads. */
  kingsBackup: [
    { x: 374, z: 372, angle: 0.8, from: { x: 389, z: 389 } },
    { x: 345, z: 381, angle: 0, from: { x: 339, z: 400 } },
    { x: 378, z: 380, angle: 0.8, from: { x: 390.5, z: 391 } },
    { x: 341, z: 384, angle: -0.4, from: { x: 340.5, z: 402 } },
    { x: 380, z: 366, angle: 1.2, from: { x: 392, z: 389 } },
    { x: 350, z: 384, angle: 0, from: { x: 342, z: 400 } },
  ],
  meridian: { x: -321, z: 263, radius: 8 },
});

export interface Outcome {
  passed: boolean;
  detail: string;
  /** Pay per member id. */
  pay: Map<string, { cash: number; xp: number }>;
  /** How a race came out, the winner first (who has been paid already). */
  race?: { purse: number; racers: RacerState[] };
  /** How a sword fight came out, the winner first. */
  duel?: { purse: number; fighters: FighterState[] };
}

/** From everyone being on the grid to the green light (s): time to be lined up. */
export const GRID_SECONDS = 7;
/** How long a race may take, and how long the rest have once someone has won it (s). */
const RACE_LIMIT = 360,
  AFTER_WINNER = 60;
/** No car covers more ground than this between two reports (m/s, and m on top). */
const TOP_SPEED = 120,
  SLACK = 15;
interface Racer {
  id: string;
  name: string;
  slot: number;
  /** The car they lined up in: they finish in it or not at all. */
  car: string;
  tracker: RaceTracker;
  progress: number;
  /** World clock of the last report. */
  seen: number;
  time: number | null;
  out: boolean;
}

const TICK = 0.5;
const ASSEMBLE = 35;
/** Seconds of drilling the vault's lock takes. */
export const DRILL_SECONDS = 28;
/** More guards come running once this much of the lock is drilled. */
const BACKUP_AT = [1 / 3, 2 / 3];
/** The bank's own guards, whoever comes for them. */
export const BANK_GROUP = 'bank';
const near = (member: Member, point: Point, radius: number) =>
  !member.dead && Math.hypot(member.x - point.x, member.z - point.z) < radius;
const inside = (member: Member, r: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
  !member.dead && member.x > r.minX && member.x < r.maxX && member.z > r.minZ && member.z < r.maxZ;

let missionsRun = 0;

export class CoopMission {
  readonly job: Job;
  /** How a scripted mission is getting on. */
  readonly run: ScriptRun | null = null;
  phase = 0;
  private bar = 0;
  private alarm: number | undefined;
  private result: Outcome | null = null;
  private deadline: number;
  private readonly world: MissionWorld;
  // Getaway
  private car: string | null = null;
  private waves = 0;
  // Gold Rush
  private truck: TruckState | null = null;
  private pressure = 0;
  // Carried loot (gold, stash)
  private carrier: string | null = null;
  private loot: Point | null = null;
  // Siege
  private kills = 0;
  private breakUntil = 0;
  /** Tells this siege's waves from any other's. */
  private readonly siegeId = ++missionsRun;
  /** The chief that leads the last wave has fallen. */
  private chiefDown = false;
  private abandoned = 0;
  // Turf
  private kings = 0;
  /** Whether the rest of the Kings have come running. */
  private joined = false;
  // Race
  private racers: Racer[] = [];
  private go = 0;
  private closes = 0;
  /** A sword fight, once everyone is there. */
  duel: Duel | null = null;
  constructor(which: string | Job, world: MissionWorld, now = Date.now()) {
    const job = typeof which === 'string' ? MISSIONS.find((j) => j.id === which) : which;
    if (!job) throw new Error('unknown mission');
    this.job = job;
    this.world = world;
    this.deadline = now + job.minutes * 60_000;
    if (job.script) this.run = new ScriptRun(job.script, world, `${job.id}:${++missionsRun}`);
  }
  get done() {
    return this.result;
  }
  /** Being given out, until then: nothing else happens. */
  private briefing: { from: number; until: number; skipped: Set<string> } | null = null;
  /** Give the mission out first, with everyone at the marker. */
  brief(now = Date.now()) {
    const briefing = BRIEFINGS[this.job.id];
    if (!briefing) return;
    const length = timeline(briefing).seconds * 1000;
    this.briefing = { from: now, until: now + length, skipped: new Set() };
    this.deadline += length;
  }
  /** One of the crew has seen enough; true if that is news. */
  skip(id: string) {
    const { briefing } = this;
    if (!briefing || briefing.skipped.has(id)) return false;
    briefing.skipped.add(id);
    return true;
  }
  private get crew() {
    return this.world.members();
  }
  /** The Purple Kings of this mission. */
  private readonly gang = `kings:${++missionsRun}`;
  private next(now: number, alarm?: number) {
    this.phase++;
    this.bar = 0;
    this.alarm = alarm;
    this.enter(now);
    return true;
  }
  /** Set up what a new phase needs. */
  private enter(now: number) {
    const job = this.job.kind;
    this.run?.begin(0, now);
    if (job === 'getaway' && this.phase === 1) {
      const bank = this.world.bank;
      Object.assign(bank, { heist: true, drill: 0, driller: null, open: false, alarm: true });
      bank.taken = 0;
      this.waves = 0;
      // One guard more than there are robbers, counting whoever is on duty already.
      const want = this.crew.length + 1 - this.world.standing(BANK_GROUP);
      if (want > 0) this.world.post(GUNMAN_GUARD, BANK_GROUP, PLACES.guards.slice(1, 1 + want));
    }
    if (job === 'getaway' && this.phase === 3) {
      const spot = PLACES.getawayCar;
      this.car = this.world.spawnCar({
        kind: 'suv',
        color: 0x1d252c,
        x: spot.x,
        y: 0,
        z: spot.z,
        angle: spot.angle,
        mission: true,
      });
    }
    if (job === 'armored' && this.phase === 1) {
      this.truck = {
        route: PLACES.truckLoop.flatMap((p) => [p.x, p.z]),
        s: 0,
        at: this.world.clock(now),
        speed: 12,
        stopped: false,
      };
    }
    if (job === 'turf' && this.phase === 1) {
      const count = 6 + this.crew.length * 2;
      this.kings = count;
      this.world.post(
        GUNMAN_KING,
        this.gang,
        Array.from({ length: count }, (_, i) => {
          const angle = (i / count) * Math.PI * 2 + 0.4;
          const radius = 7 + (i % 3) * 5;
          return {
            x: PLACES.lot.x + Math.cos(angle) * radius,
            z: PLACES.lot.z + Math.sin(angle) * radius,
            angle: angle * 3,
          };
        }),
      );
    }
    if (job === 'race' && this.phase === 1) {
      const clock = this.world.clock(now);
      this.go = clock + GRID_SECONDS;
      this.closes = this.go + RACE_LIMIT;
      this.racers = this.crew.map((m, slot) => ({
        id: m.id,
        name: m.name,
        slot,
        car: m.driving!,
        tracker: new RaceTracker(),
        progress: 0,
        seen: clock,
        time: null,
        out: false,
      }));
      // Whatever was left standing on the grid, or just past the line, would be hit at the start.
      const keep = this.racers.map((r) => r.car);
      for (const at of [...GRID, ...CLEAR_AHEAD]) this.world.clearCars(at, 6, keep);
    }
    if (job === 'duel') this.duel = new Duel(this.crew, this.world.clock(now));
    if (job === 'siege' && this.phase >= 1) {
      this.kills = 0;
      this.breakUntil = this.phase > 1 ? now + 8000 : 0;
    }
  }
  /** Advance from current positions; returns true when anything visible changed. */
  tick(now = Date.now()): boolean {
    if (this.result) return false;
    const crew = this.crew;
    if (!crew.length) return this.finish(false, 'The crew split up.');
    if (this.briefing) {
      const { until, skipped } = this.briefing;
      if (now < until && !crew.every((m) => skipped.has(m.id))) return false;
      this.briefing = null;
      // The first round is counted down from here.
      if (this.duel) this.duel = new Duel(crew, this.world.clock(now));
      return true;
    }
    if (this.job.kind === 'race') return this.race(crew, now);
    if (this.duel) return this.bout(this.duel, crew, now);
    if (now > this.deadline) return this.finish(false, 'Out of time.');
    // Everyone comes home, or the job is off.
    const down = crew.find((m) => m.dead);
    if (down) return this.finish(false, `${down.name} went down. Mission failed.`);
    if (this.run && crew.length < this.job.crew)
      return this.finish(false, `The crew is down to ${crew.length}: it takes ${this.job.crew}.`);
    if (this.phase === 0) {
      const start = this.job.kind === 'siege' ? PLACES.village : this.job.start;
      const radius = this.job.kind === 'siege' ? 70 : ASSEMBLE;
      if (crew.every((m) => near(m, start, radius)))
        return this.next(now, this.job.kind === 'getaway' ? 3 : undefined);
      return false;
    }
    if (this.run) {
      const verdict = this.run.tick(crew, now, this.job.success ?? 'Done.');
      this.phase = this.run.index + 1;
      if (verdict && verdict !== 'changed') return this.finish(verdict.passed, verdict.detail);
      return !!verdict;
    }
    switch (this.job.kind) {
      case 'getaway':
        return this.getaway(crew, now);
      case 'armored':
        return this.armored(crew, now);
      case 'siege':
        return this.siege(crew, now);
      case 'turf':
        return this.turf(crew, now);
    }
    return false;
  }
  private bout(duel: Duel, crew: Member[], now: number) {
    const changed = duel.tick(crew, this.world.clock(now));
    const { champion } = duel;
    if (!champion)
      return duel.fighters.every((f) => f.gone)
        ? this.finish(false, 'The ring is empty.')
        : changed;
    const [first, second] = duel.score;
    // Whoever stays when the rest walk off has won nothing yet.
    if (!champion.wins) return this.finish(false, 'There is nobody left to fight.');
    this.finish(true, `${champion.name} holds the ring, ${first!.wins} to ${second!.wins}.`);
    this.result!.pay.clear();
    this.world.award(champion.id, duel.purse, this.job.xp, this.job.title);
    this.result!.duel = {
      purse: duel.purse,
      fighters: [champion, ...duel.score.filter((f) => f !== champion)],
    };
    return true;
  }
  /** Sitting at the wheel of their own car, not a bike, by the start line. */
  private lined(m: Member) {
    const car = m.driving ? this.world.car(m.driving) : undefined;
    return (
      !!car &&
      !twoWheeled(car.kind) &&
      car.kind !== 'horse' &&
      !armored(car.kind) &&
      !flies(car.kind) &&
      near(m, this.job.start, ASSEMBLE)
    );
  }
  /** A race goes on whoever drops out of it; it is over when nobody is left to finish. */
  private race(crew: Member[], now: number) {
    const clock = this.world.clock(now);
    if (this.phase === 0) {
      if (now > this.deadline) return this.finish(false, 'Not everyone made it to the start line.');
      if (crew.length < this.job.crew) return this.finish(false, 'There is nobody left to race.');
      return crew.every((m) => this.lined(m)) ? this.next(now) : false;
    }
    let changed = false;
    for (const r of this.racers) {
      if (r.out || r.time !== null) continue;
      const m = crew.find((c) => c.id === r.id);
      if (m && !m.dead && this.world.car(r.car)) continue;
      r.out = changed = true;
    }
    if (this.phase === 1 && clock >= this.go) return this.next(now);
    if (this.racers.some((r) => !r.out && r.time === null) && clock < this.closes) return changed;
    const [winner, second] = this.standings();
    if (!winner || winner.time === null) return this.finish(false, 'Nobody finished the race.');
    const behind =
      second && second.time !== null
        ? `, ${(second.time - winner.time).toFixed(2)} s ahead of ${second.name}`
        : '';
    this.finish(true, `${winner.name} won it${behind}.`);
    this.result!.pay.clear();
    this.result!.race = { purse: purse(this.racers.length), racers: this.standings() };
    return true;
  }
  /** Everyone in the race, the leader first. */
  private standings(): RacerState[] {
    const rank = (r: Racer) => (r.time !== null ? 2 : r.out ? 0 : 1);
    return [...this.racers]
      .sort(
        (a, b) =>
          rank(b) - rank(a) ||
          (a.time !== null && b.time !== null ? a.time - b.time : b.progress - a.progress),
      )
      .map((r) => ({
        id: r.id,
        name: r.name,
        slot: r.slot,
        passed: r.tracker.passed,
        route: r.tracker.route,
        progress: Math.round(r.progress * 1000) / 1000,
        time: r.time,
        out: r.out,
      }));
  }
  /**
   * A racer's car went from `from` to where they are now: through a gate, perhaps. Judged as
   * it is reported, a dozen times a second, so a close finish goes to the right car.
   */
  moved(member: Member, from: Point & { y: number }, now = Date.now()) {
    if (this.duel && !this.result) return this.duel.report(member, this.world.clock(now));
    if (this.run && !this.result && this.phase) return this.run.moved(member, from);
    if (this.result || this.job.kind !== 'race' || this.phase !== 2) return false;
    const racer = this.racers.find((r) => r.id === member.id);
    if (!racer || racer.out || racer.time !== null || member.dead) return false;
    const clock = this.world.clock(now);
    const since = Math.min(0.5, clock - racer.seen);
    racer.seen = clock;
    if (member.driving !== racer.car) return false;
    // Being put back on the road is a jump: it passes nothing on the way.
    if (Math.hypot(member.x - from.x, member.z - from.z) > SLACK + TOP_SPEED * since) return false;
    const at = racer.tracker.advance(from, member);
    racer.progress = racer.tracker.progress(member);
    if (at === null) return false;
    if (!racer.tracker.finished) return true;
    const first = !this.racers.some((r) => r.time !== null);
    racer.time = Math.max(0, clock - since * (1 - at) - this.go);
    if (first) {
      this.closes = Math.min(this.closes, clock + AFTER_WINNER);
      this.world.award(racer.id, purse(this.racers.length), this.job.xp, this.job.title);
    }
    return true;
  }
  private getaway(crew: Member[], now: number) {
    const bank = this.world.bank;
    // Three to start it, and three to see it through.
    if (crew.length < this.job.crew)
      return this.finish(
        false,
        `The crew is down to ${crew.length}: the bank takes ${this.job.crew}.`,
      );
    // The guards go for whoever is robbing them, all of them, wherever they are in there.
    this.world.sic(
      BANK_GROUP,
      crew.map((m) => m.id),
      this.phase === 1 && crew.some((m) => inside(m, PLACES.bank)),
    );
    if (this.phase === 1) {
      const driller =
        crew.find((m) => m.id === bank.driller && this.atDrill(m)) ??
        crew.find((m) => this.atDrill(m));
      const changed = bank.driller !== (driller?.id ?? null) || !!driller;
      bank.driller = driller?.id ?? null;
      if (driller) bank.drill = Math.min(1, bank.drill + TICK / DRILL_SECONDS);
      this.bar = bank.drill;
      if (this.waves < BACKUP_AT.length && bank.drill >= BACKUP_AT[this.waves]) {
        this.waves++;
        // They come from whichever corner of the building the crew is not standing at.
        const from = [...PLACES.backup].sort((a, b) => this.nearest(b) - this.nearest(a))[0];
        this.world.post(
          GUNMAN_GUARD,
          BANK_GROUP,
          Array.from({ length: crew.length - 1 }, (_, i) => ({
            x: from.x + (i % 2) * 1.4,
            z: from.z + i * 1.3,
            angle: from.angle,
          })),
        );
      }
      if (bank.drill < 1) return changed;
      bank.open = true;
      bank.driller = null;
      return this.next(now);
    }
    if (this.phase === 2) {
      const before = bank.taken;
      for (const member of crew) this.grab(member);
      const left = VAULT_STACKS - this.taken;
      this.bar = this.taken / VAULT_STACKS;
      return left ? before !== bank.taken : this.next(now);
    }
    const car = this.car ? this.world.car(this.car) : undefined;
    if (!car) return this.finish(false, 'The getaway car is gone.');
    const aboard = (m: Member) => m.driving === car.id || m.riding === car.id;
    if (this.phase === 3) return crew.every(aboard) ? this.next(now) : false;
    const there = Math.hypot(car.x - PLACES.pier.x, car.z - PLACES.pier.z) < PLACES.pier.radius;
    if (there && crew.every(aboard))
      return this.finish(true, 'The crew made it to the pier with the money.');
    return false;
  }
  private atDrill(m: Member) {
    return m.drilling && !m.driving && !m.riding && near(m, PLACES.keypad, PLACES.keypad.radius);
  }
  private nearest(point: Point) {
    return Math.min(...this.crew.map((m) => Math.hypot(m.x - point.x, m.z - point.z)));
  }
  private get taken() {
    return PLACES.stacks.filter((_, i) => this.world.bank.taken & (1 << i)).length;
  }
  /** A member on foot in the open vault takes the stacks within reach; true if any. */
  grab(member: Member) {
    const bank = this.world.bank;
    if (this.result || this.job.kind !== 'getaway' || this.phase !== 2) return false;
    if (member.driving || member.riding) return false;
    const before = bank.taken;
    PLACES.stacks.forEach((stack, i) => {
      if (near(member, stack, 1.7)) bank.taken |= 1 << i;
    });
    return bank.taken !== before;
  }
  private armored(crew: Member[], now: number) {
    const truck = this.truck!;
    const clock = this.world.clock(now);
    const at = truckAt(truck, clock);
    if (this.phase === 1) {
      const chasing = crew.filter((m) => m.driving && near(m, at, 16)).length;
      const before = this.pressure;
      this.pressure = Math.max(0, Math.min(1, this.pressure + (chasing ? chasing * 0.05 : -0.015)));
      // The driver floors it while someone is alongside.
      const speed = chasing ? 19 : 12;
      if (speed !== truck.speed) {
        truck.s += truck.speed * (clock - truck.at);
        truck.at = clock;
        truck.speed = speed;
      }
      if (this.pressure >= 1) {
        truck.s += truck.speed * (clock - truck.at);
        truck.at = clock;
        truck.stopped = true;
        return this.next(now, 2);
      }
      this.bar = this.pressure;
      return Math.abs(before - this.pressure) > 0.001;
    }
    if (this.phase === 2) {
      const all = crew.every((m) => !m.driving && !m.riding && near(m, at, 12));
      const before = this.bar;
      this.bar = Math.max(0, Math.min(1, this.bar + (all ? TICK / 15 : -TICK / 40)));
      if (this.bar >= 1) {
        // Out of the back doors, clear of the truck.
        this.loot = { x: at.x + Math.sin(at.angle) * 4.2, z: at.z + Math.cos(at.angle) * 4.2 };
        return this.next(now);
      }
      return before !== this.bar;
    }
    return this.carry(crew, PLACES.barn, 'The gold is in the barn.');
  }
  /** Loot changes hands by walking over it; the carrier has to reach `drop`. */
  private carry(crew: Member[], drop: Point & { radius: number }, success: string) {
    let changed = false;
    const holder = crew.find((m) => m.id === this.carrier);
    if (this.carrier && (!holder || holder.dead)) {
      this.loot = holder ? { x: holder.x, z: holder.z } : (this.loot ?? { ...drop });
      this.carrier = null;
      changed = true;
    }
    if (!this.carrier && this.loot) {
      const taker = crew.find((m) => !m.driving && !m.riding && near(m, this.loot!, 4));
      if (taker) {
        this.carrier = taker.id;
        this.loot = null;
        changed = true;
      }
    }
    const carrier = crew.find((m) => m.id === this.carrier);
    if (carrier && near(carrier, drop, drop.radius)) return this.finish(true, success);
    return changed;
  }
  private siege(crew: Member[], now: number) {
    const village = PLACES.village;
    const present = crew.some((m) => near(m, village, village.radius + 20));
    this.abandoned = present ? 0 : this.abandoned + TICK;
    if (this.abandoned > 25) return this.finish(false, 'The crew abandoned Pine Hollow.');
    if (now < this.breakUntil) return false;
    if (this.kills >= this.waveTarget) {
      if (this.phase === 3 && !this.chiefDown) return false;
      if (this.phase === 3) return this.finish(true, 'Pine Hollow held through the final wave.');
      return this.next(now);
    }
    return false;
  }
  private get waveTarget() {
    return [0, 4, 6, 8][this.phase] + this.crew.length * 2;
  }
  private turf(crew: Member[], now: number) {
    this.world.sic(
      this.gang,
      crew.map((m) => m.id),
    );
    if (this.phase === 1) {
      const standing = this.world.standing(this.gang);
      // Down to the last few, they are joined by the rest, from behind the wall and the walk-up.
      if (!this.joined && standing <= Math.ceil(this.kings / 3)) {
        const more = PLACES.kingsBackup.slice(0, 2 + this.crew.length);
        this.joined = true;
        this.kings += more.length;
        this.world.post(GUNMAN_KING, this.gang, more);
        return true;
      }
      return standing ? false : this.next(now);
    }
    if (this.phase === 2) {
      const cracking = crew.find((m) => !m.driving && !m.riding && near(m, PLACES.lot, 3.5));
      const before = this.bar;
      this.bar = Math.max(0, Math.min(1, this.bar + (cracking ? TICK / 8 : -TICK / 30)));
      if (this.bar >= 1 && cracking) {
        this.carrier = cracking.id;
        return this.next(now, 1);
      }
      return before !== this.bar;
    }
    return this.carry(crew, PLACES.meridian, 'The stash is safe at The Meridian.');
  }
  /** The chief of the last wave is dead, by anyone's hand. */
  chiefFell() {
    if (this.job.kind === 'siege' && this.phase === 3) this.chiefDown = true;
  }
  /** A member felled a creature: it counts toward the siege if it was near the village. */
  creatureDown(member: Member, now = Date.now()) {
    if (this.result || member.dead || this.job.kind !== 'siege' || this.phase < 1) return false;
    if (now < this.breakUntil || !near(member, PLACES.village, PLACES.village.radius + 30))
      return false;
    this.kills++;
    return true;
  }
  /** One of the crew brought down an animal. */
  felled(beast: { kind: WildKind; coat: string }) {
    return !this.result && this.phase > 0 && !!this.run?.felled(beast);
  }
  /** One of the server's people fell, by whoever's hand. */
  manDown(i: number) {
    return !this.result && this.phase > 0 && !!this.run?.manDown(i);
  }
  /** A member was hit by one of them. */
  struck(member: string, damage: number) {
    if (this.phase > 0) this.run?.struck(member, damage);
  }
  quit(reason: string) {
    this.finish(false, reason);
  }
  /** While a siege is on: the village the creatures storm. */
  get besieging() {
    if (this.job.kind !== 'siege' || this.phase < 1 || this.result) return null;
    return {
      ...PLACES.village,
      calm: Date.now() < this.breakUntil,
      wave: this.siegeId * 10 + this.phase,
      chief: this.phase === 3,
    };
  }
  /** Remove what the mission put in the world. */
  cleanup() {
    if (this.phase) this.run?.cleanup();
    if (this.car) this.world.removeCar(this.car);
    this.car = null;
    if (this.job.kind === 'turf') this.world.dismiss(this.gang);
    if (this.job.kind === 'getaway' && this.phase > 0) {
      const bank = this.world.bank;
      bank.heist = false;
      bank.driller = null;
      this.world.dismiss(BANK_GROUP);
    }
  }
  /** The bank job has begun (once the crew has assembled): nobody else can start one. */
  get kind() {
    return this.job.kind;
  }
  private finish(passed: boolean, detail: string) {
    const pay = new Map<string, { cash: number; xp: number }>();
    if (passed)
      for (const member of this.crew)
        pay.set(member.id, { cash: this.job.reward, xp: this.job.xp });
    this.result = { passed, detail, pay };
    return true;
  }
  state(now = Date.now(), viewer?: string): CoopState {
    const remaining = Math.max(0, Math.round((this.deadline - now) / 1000));
    const crew = this.crew;
    const state: CoopState = {
      id: this.job.id,
      title: this.job.title,
      phase: this.phase,
      phases: this.job.phases,
      objective: this.job.phases[this.phase],
      progress: '',
      remaining,
      ...(this.alarm ? { alarm: this.alarm } : {}),
    };
    if (this.briefing) {
      const { from, until, skipped } = this.briefing;
      state.brief = {
        at: this.world.clock(from),
        seconds: (until - from) / 1000,
        skipped: [...skipped],
      };
      if (this.duel) return state;
    }
    if (this.phase === 0) {
      const start = this.job.kind === 'siege' ? PLACES.village : this.job.start;
      const radius = this.job.kind === 'siege' ? 70 : ASSEMBLE;
      const racing = this.job.kind === 'race';
      const here = crew.filter((m) => (racing ? this.lined(m) : near(m, start, radius))).length;
      state.target = { ...start, radius };
      state.progress = `${here} / ${crew.length} ${racing ? 'in their cars' : 'here'}`;
      return state;
    }
    if (this.run) {
      this.run.describe(
        state,
        crew,
        now,
        crew.find((m) => m.id === viewer),
      );
      const { alarm } = this.run.stage;
      if (alarm) state.alarm = alarm;
      return state;
    }
    switch (this.job.kind) {
      case 'getaway': {
        if (this.phase === 1) {
          const bank = this.world.bank;
          const driller = crew.find((m) => m.id === bank.driller);
          state.target = { ...PLACES.keypad };
          state.objective = driller
            ? `${driller.name} is on the drill: hold off the guards`
            : 'One of you: hold E at the vault to drill. The rest: hold off the guards';
          state.progress = `Lock ${Math.round(bank.drill * 100)}%`;
          state.bar = this.bar;
          return state;
        }
        if (this.phase === 2) {
          state.target = { x: -210, z: -212, radius: 6 };
          state.objective = 'The vault is open: walk over the cash';
          state.progress = `${this.taken} / ${VAULT_STACKS} stacks`;
          state.bar = this.bar;
          return state;
        }
        const car = this.car ? this.world.car(this.car) : undefined;
        if (car) state.car = car.id;
        const aboard = crew.filter((m) => m.driving === car?.id || m.riding === car?.id).length;
        state.progress = `${aboard} / ${crew.length} in the car`;
        if (this.phase === 3) {
          state.objective = 'Into the getaway car: one drives (E), the rest ride along (Q)';
          if (car) state.target = { x: car.x, z: car.z, radius: 6 };
        } else {
          state.objective = 'Lose the heat: drive the whole crew to the old pier';
          state.target = { ...PLACES.pier };
        }
        return state;
      }
      case 'armored': {
        const truck = this.truck!;
        state.truck = { ...truck };
        const at = truckAt(truck, this.world.clock(now));
        if (this.phase === 1) {
          state.objective = 'Drive alongside the armored truck to force it off the road';
          state.target = { x: at.x, z: at.z, radius: 16 };
          state.progress = `Pressure ${Math.round(this.pressure * 100)}%`;
          state.bar = this.pressure;
        } else if (this.phase === 2) {
          state.objective = 'Everyone on foot at the truck while the doors are cracked';
          state.target = { x: at.x, z: at.z, radius: 12 };
          const there = crew.filter((m) => !m.driving && !m.riding && near(m, at, 12)).length;
          state.progress = `${there} / ${crew.length} at the truck`;
          state.bar = this.bar;
        } else this.carryState(state, PLACES.barn, 'gold', 'Golden Meadows');
        return state;
      }
      case 'siege': {
        state.siege = { ...PLACES.village };
        state.target = { ...PLACES.village };
        if (now < this.breakUntil) {
          state.objective = `Next wave in ${Math.ceil((this.breakUntil - now) / 1000)} s · hold position`;
          state.progress = 'Reload and regroup';
        } else {
          state.objective =
            this.phase < 3
              ? 'Defend Pine Hollow: defeat the creatures inside the village'
              : this.chiefDown
                ? 'The chief is down: finish the rest'
                : 'The last wave has a chief: bring it down';
          state.progress = `${Math.min(this.kills, this.waveTarget)} / ${this.waveTarget} creatures`;
          state.bar = Math.min(1, this.kills / this.waveTarget);
        }
        if (this.abandoned > 0)
          state.objective = `Get back to Pine Hollow! ${Math.ceil(25 - this.abandoned)} s`;
        return state;
      }
      case 'turf': {
        if (this.phase === 1) {
          const down = this.kings - this.world.standing(this.gang);
          state.objective = this.joined
            ? 'More Kings are coming from the south: take cover and finish them'
            : 'Take down every Purple King on the lot';
          state.target = { ...PLACES.lot, radius: 26 };
          state.progress = `${down} / ${this.kings} down`;
          state.bar = down / this.kings;
        } else if (this.phase === 2) {
          state.objective = 'Stand by the strongbox to crack it';
          state.target = { ...PLACES.lot, radius: 3.5 };
          state.progress = 'Cracking…';
          state.bar = this.bar;
        } else this.carryState(state, PLACES.meridian, 'stash', 'The Meridian');
        return state;
      }
      case 'duel': {
        state.duel = this.duel!.state();
        return state;
      }
      case 'race': {
        const clock = this.world.clock(now);
        state.remaining = Math.max(0, Math.round(this.closes - clock));
        state.race = {
          go: this.go,
          purse: purse(this.racers.length),
          racers: this.standings(),
          closes: this.closes,
        };
        return state;
      }
    }
    return state;
  }
  private carryState(state: CoopState, drop: Point & { radius: number }, what: string, to: string) {
    state.carrier = this.carrier;
    state.loot = this.loot ? { ...this.loot } : null;
    const carrier = this.crew.find((m) => m.id === this.carrier);
    if (carrier) {
      state.objective = `${carrier.name} has the ${what}: get it to ${to}`;
      state.target = { ...drop };
      state.progress = 'Protect the carrier';
    } else {
      state.objective = `The ${what} is on the ground: pick it up on foot`;
      if (this.loot) state.target = { ...this.loot, radius: 4 };
      state.progress = 'Grab it';
    }
  }
}
