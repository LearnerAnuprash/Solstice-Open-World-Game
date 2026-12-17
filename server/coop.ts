// Crew missions. The server runs them from what players report (positions, seats, deaths,
// kills), so a mission only advances when the crew is really where it needs to be. Each
// mission is a short story in phases; every phase has its own objective and map target.
import {
  truckAt,
  type CarInfo,
  type CoopState,
  type CrewMission,
  type TruckState,
} from '../shared/protocol.ts';

export { alongLoop, truckAt } from '../shared/protocol.ts';

export interface Member {
  id: string;
  name: string;
  x: number;
  z: number;
  /** The shared car this member drives, or rides in. */
  driving: string | null;
  riding: string | null;
  dead: boolean;
}

/** What a mission may ask of the world it runs in. */
export interface MissionWorld {
  members(): Member[];
  /** Seconds on the world clock. */
  clock(now: number): number;
  car(id: string): CarInfo | undefined;
  spawnCar(car: Omit<CarInfo, 'id' | 'driver' | 'passengers'>): string;
  removeCar(id: string): void;
}

interface Point {
  x: number;
  z: number;
}

type Kind = 'getaway' | 'armored' | 'siege' | 'turf';

export const MISSIONS: readonly (CrewMission & { kind: Kind; phases: string[] })[] = [
  {
    id: 'getaway',
    kind: 'getaway',
    title: 'The Getaway',
    tagline: 'Rob Solstice Bank together, then all ride out in one car.',
    description:
      'Hold the bank while the vault is cracked with the police closing in, pile into the getaway car (one drives, the rest ride along), and lose the heat at the old pier.',
    place: 'Solstice Bank',
    reward: 3000,
    xp: 400,
    minutes: 12,
    start: { x: -210, z: -150 },
    phases: [
      'Assemble outside Solstice Bank',
      'Hold the bank while the vault is cracked',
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
    start: { x: 1050, z: -880 },
    phases: ['Ride out to Pine Hollow', 'Wave one', 'Wave two', 'Final wave'],
  },
  {
    id: 'turf',
    kind: 'turf',
    title: "Kings' Ransom",
    tagline: 'Raid the Purple Kings, crack their stash and bring it home.',
    description:
      "Storm the Purple Kings' lot in Palm Heights, take every one of them down, crack the stash, and get it to The Meridian. Whoever cracks it carries it; protect them on the way.",
    place: 'Palm Heights',
    reward: 2000,
    xp: 300,
    minutes: 12,
    start: { x: 300, z: 300 },
    phases: [
      "Assemble near the Kings' lot",
      'Take down the Purple Kings',
      'Crack the stash',
      'Bring the stash to The Meridian',
    ],
  },
];

/** The cards clients show, without the server's bookkeeping. */
export const missionCards = (): CrewMission[] =>
  MISSIONS.map(({ kind: _kind, phases: _phases, ...card }) => card);

/** Places the missions use, shared with tests. */
export const PLACES = Object.freeze({
  bank: { minX: -230, maxX: -190, minZ: -217, maxZ: -177 },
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
  meridian: { x: -321, z: 263, radius: 8 },
});

export interface Outcome {
  passed: boolean;
  detail: string;
  /** Pay per member id. */
  pay: Map<string, { cash: number; xp: number }>;
}

const TICK = 0.5;
const ASSEMBLE = 35;
const near = (member: Member, point: Point, radius: number) =>
  !member.dead && Math.hypot(member.x - point.x, member.z - point.z) < radius;
const inside = (member: Member, r: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
  !member.dead && member.x > r.minX && member.x < r.maxX && member.z > r.minZ && member.z < r.maxZ;

export class CoopMission {
  readonly job: (typeof MISSIONS)[number];
  phase = 0;
  private bar = 0;
  private alarm: number | undefined;
  private result: Outcome | null = null;
  private readonly deadline: number;
  private readonly world: MissionWorld;
  // Getaway
  private car: string | null = null;
  // Gold Rush
  private truck: TruckState | null = null;
  private pressure = 0;
  // Carried loot (gold, stash)
  private carrier: string | null = null;
  private loot: Point | null = null;
  // Siege
  private kills = 0;
  private breakUntil = 0;
  private abandoned = 0;
  // Turf
  private enemies: { id: number; x: number; z: number; dead: boolean }[] = [];
  private readonly killTimes: number[] = [];
  constructor(jobId: string, world: MissionWorld, now = Date.now()) {
    const job = MISSIONS.find((j) => j.id === jobId);
    if (!job) throw new Error('unknown mission');
    this.job = job;
    this.world = world;
    this.deadline = now + job.minutes * 60_000;
  }
  get done() {
    return this.result;
  }
  private get crew() {
    return this.world.members();
  }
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
    if (job === 'getaway' && this.phase === 2) {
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
      this.enemies = Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + 0.4;
        const radius = 7 + (i % 3) * 5;
        return {
          id: i + 1,
          x: Math.round(PLACES.lot.x + Math.cos(angle) * radius),
          z: Math.round(PLACES.lot.z + Math.sin(angle) * radius),
          dead: false,
        };
      });
    }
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
    if (now > this.deadline) return this.finish(false, 'Out of time.');
    // Everyone comes home, or the job is off.
    const down = crew.find((m) => m.dead);
    if (down) return this.finish(false, `${down.name} went down. Mission failed.`);
    if (this.phase === 0) {
      const start = this.job.kind === 'siege' ? PLACES.village : this.job.start;
      const radius = this.job.kind === 'siege' ? 70 : ASSEMBLE;
      if (crew.every((m) => near(m, start, radius)))
        return this.next(now, this.job.kind === 'getaway' ? 3 : undefined);
      return false;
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
  }
  private getaway(crew: Member[], now: number) {
    if (this.phase === 1) {
      const all = crew.every((m) => inside(m, PLACES.bank));
      const before = this.bar;
      this.bar = Math.max(0, Math.min(1, this.bar + (all ? TICK / 25 : -TICK / 60)));
      if (this.bar >= 1) return this.next(now);
      return before !== this.bar;
    }
    const car = this.car ? this.world.car(this.car) : undefined;
    if (!car) return this.finish(false, 'The getaway car is gone.');
    const aboard = (m: Member) => m.driving === car.id || m.riding === car.id;
    if (this.phase === 2) return crew.every(aboard) ? this.next(now) : false;
    const there = Math.hypot(car.x - PLACES.pier.x, car.z - PLACES.pier.z) < PLACES.pier.radius;
    if (there && crew.every(aboard))
      return this.finish(true, 'The crew made it to the pier with the money.');
    return false;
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
        this.loot = { x: at.x, z: at.z };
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
      if (this.phase === 3) return this.finish(true, 'Pine Hollow held through the final wave.');
      return this.next(now);
    }
    return false;
  }
  private get waveTarget() {
    return [0, 4, 6, 8][this.phase] + this.crew.length * 2;
  }
  private turf(crew: Member[], now: number) {
    if (this.phase === 1) {
      if (this.enemies.every((e) => e.dead)) return this.next(now);
      return false;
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
  /**
   * A member reports a kill: a creature during the siege, or one of the mission's rivals
   * by id. Kills count only near the fight and at a believable pace.
   */
  reportKill(member: Member, target: string, now = Date.now()) {
    if (this.result || member.dead) return false;
    const recent = this.killTimes.filter((t) => now - t < 1500 * this.crew.length);
    if (recent.length >= this.crew.length * 2) return false;
    if (this.job.kind === 'siege' && this.phase >= 1 && target === 'creature') {
      if (now < this.breakUntil || !near(member, PLACES.village, PLACES.village.radius + 30))
        return false;
      this.killTimes.splice(0, this.killTimes.length, ...recent, now);
      this.kills++;
      return true;
    }
    if (this.job.kind === 'turf' && this.phase === 1) {
      const enemy = this.enemies.find((e) => String(e.id) === target && !e.dead);
      if (!enemy || !near(member, enemy, 90)) return false;
      this.killTimes.splice(0, this.killTimes.length, ...recent, now);
      enemy.dead = true;
      return true;
    }
    return false;
  }
  quit(reason: string) {
    this.finish(false, reason);
  }
  /** While a siege is on: the village the creatures storm. */
  get besieging() {
    return this.job.kind === 'siege' && this.phase >= 1 && !this.result ? PLACES.village : null;
  }
  /** Remove what the mission put in the world. */
  cleanup() {
    if (this.car) this.world.removeCar(this.car);
    this.car = null;
  }
  private finish(passed: boolean, detail: string) {
    const pay = new Map<string, { cash: number; xp: number }>();
    if (passed)
      for (const member of this.crew)
        pay.set(member.id, { cash: this.job.reward, xp: this.job.xp });
    this.result = { passed, detail, pay };
    return true;
  }
  state(now = Date.now()): CoopState {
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
    if (this.phase === 0) {
      const start = this.job.kind === 'siege' ? PLACES.village : this.job.start;
      const radius = this.job.kind === 'siege' ? 70 : ASSEMBLE;
      const here = crew.filter((m) => near(m, start, radius)).length;
      state.target = { ...start, radius };
      state.progress = `${here} / ${crew.length} here`;
      return state;
    }
    switch (this.job.kind) {
      case 'getaway': {
        if (this.phase === 1) {
          const bank = PLACES.bank;
          const inBank = crew.filter((m) => inside(m, bank)).length;
          state.target = { x: -210, z: -197, radius: 14 };
          state.objective = 'Hold the bank: everyone inside while the vault is cracked';
          state.progress = `${inBank} / ${crew.length} inside`;
          state.bar = this.bar;
          return state;
        }
        const car = this.car ? this.world.car(this.car) : undefined;
        if (car) state.car = car.id;
        const aboard = crew.filter((m) => m.driving === car?.id || m.riding === car?.id).length;
        state.progress = `${aboard} / ${crew.length} in the car`;
        if (this.phase === 2) {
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
          state.objective = 'Defend Pine Hollow: defeat the creatures inside the village';
          state.progress = `${Math.min(this.kills, this.waveTarget)} / ${this.waveTarget} creatures`;
          state.bar = Math.min(1, this.kills / this.waveTarget);
        }
        if (this.abandoned > 0)
          state.objective = `Get back to Pine Hollow! ${Math.ceil(25 - this.abandoned)} s`;
        return state;
      }
      case 'turf': {
        if (this.phase === 1) {
          state.enemies = this.enemies.map((e) => ({ ...e }));
          const down = this.enemies.filter((e) => e.dead).length;
          state.objective = 'Take down every Purple King on the lot';
          state.target = { ...PLACES.lot, radius: 26 };
          state.progress = `${down} / ${this.enemies.length} down`;
          state.bar = down / this.enemies.length;
        } else if (this.phase === 2) {
          state.objective = 'Stand on the stash to crack it';
          state.target = { ...PLACES.lot, radius: 3.5 };
          state.progress = 'Cracking…';
          state.bar = this.bar;
        } else this.carryState(state, PLACES.meridian, 'stash', 'The Meridian');
        return state;
      }
    }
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
