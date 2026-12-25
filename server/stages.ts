// Scripted crew missions. A mission is a list of stages, and a stage is data: what kind of
// thing it asks for, where, and what is said on the radio meanwhile. `ScriptRun` plays one
// through from what players report, on the server, so it only moves on when the crew has
// really done it. The missions themselves are in missions/.
import { spokenFor } from '../shared/briefings.ts';
import {
  alongPath,
  flies,
  pathLength,
  type CarInfo,
  type CoopState,
  type MissionMark,
  type TruckState,
} from '../shared/protocol.ts';
import type { GunmanKind, Wall } from '../shared/npcs.ts';
import type { WildKind } from '../shared/wildlife.ts';
import type { Spot } from './gunmen.ts';
import type { Member, MissionWorld } from './coop.ts';

export interface Place {
  x: number;
  z: number;
  /** Its height, where one matters: a roof, or a gate in the air. */
  y?: number;
  radius: number;
  label?: string;
  prop?: MissionMark['prop'];
}
/** Something said on the radio. */
export interface Line {
  who: string;
  text: string;
  /** While defending: said once this share of the work is done, not in its turn. */
  when?: number;
}
export interface Squad {
  kind: GunmanKind;
  spots: readonly Spot[];
  /** How many of the spots are filled: so many, and so many more for each of the crew. */
  count?: { base: number; each: number };
  /** They start shooting at once, wherever the crew is. */
  alerted?: boolean;
  /** They only watch, until this stage is over; then all of them come running. */
  calm?: boolean;
}
export interface MissionVehicle {
  key: string;
  kind: string;
  color: number;
  x: number;
  y: number;
  z: number;
  angle: number;
}
interface Common {
  /** Its line in the list of phases. */
  title: string;
  objective: string;
  radio?: readonly Line[];
  /** Seconds to do it in, and what to say when they run out. */
  seconds?: number;
  late?: string;
  /** Stars the crew gets as it begins. */
  alarm?: number;
  vehicles?: readonly MissionVehicle[];
  /** A gun (its slot in WEAPONS) everyone has from here to the end, whoever owns one. */
  lend?: number;
  squads?: readonly Squad[];
  /** The city has no power while this lasts. */
  dark?: boolean;
  /**
   * What only one of the crew is told: whoever took the place of that label earlier, or
   * else one of them at random. `{answer}` is the right order, or who to shoot.
   */
  tell?: { to?: string; text: string };
}
/** Everyone in one place, or (`split`) one at each of several at the same moment. */
interface Gather extends Common {
  do: 'gather';
  places: readonly Place[];
  split?: boolean;
  /** Seconds they have to stay. */
  hold?: number;
  onFoot?: boolean;
}
/**
 * Things to work on, holding E for `hold` seconds each (or just walking over them, at 0):
 * in any order, in the one right order, or all within `window` seconds of the first.
 */
interface Use extends Common {
  do: 'use';
  places: readonly Place[];
  hold: number;
  order?: 'any' | 'secret' | 'together';
  window?: number;
  /** Mistakes allowed in a secret order, and what is said about one. */
  mistakes?: number;
  wrong?: Line;
  /** Only as many as there are people in the crew. */
  scale?: boolean;
  /** What to call them in the progress line. */
  noun: string;
}
interface Clear extends Common {
  do: 'clear';
  place: Place;
  /** Who they are holding there. */
  captive?: { name: string; x: number; z: number; angle: number };
}
/** Keep someone at a place while it works, and attackers off it. */
interface Defend extends Common {
  do: 'defend';
  place: Place;
  /** Seconds of work, while anyone is there. */
  work: number;
  /** More attackers as the work goes on, spread evenly over it. */
  waves: readonly Squad[];
  what: string;
}
interface Board extends Common {
  do: 'board';
  vehicle: string;
  /** It has not got room for everyone: whoever drives will do. */
  driver?: boolean;
}
/** Take the vehicle through every gate in order. */
interface Fly extends Common {
  do: 'fly';
  vehicle: string;
  gates: readonly Place[];
  /** Everyone has to be aboard. */
  together?: boolean;
  /** Above `y` meters radar sees it, and after `grace` seconds of that it is over. */
  radar?: { y: number; grace: number };
}
/** Bring the vehicle to a stop at a place with everyone in it. */
interface Park extends Common {
  do: 'park';
  vehicle: string;
  place: Place;
  /** Whoever is aboard will do. */
  alone?: boolean;
}
/** Carry something, or bring someone, to a place on foot or by car. */
interface Carry extends Common {
  do: 'carry';
  from: { x: number; z: number };
  place: Place;
  what: string;
  /** It is a person: they walk with the carrier, and are hurt by what hits the carrier. */
  guest?: boolean;
}
/** Follow a car along a road, close enough not to lose it and far enough not to be seen. */
interface Tail extends Common {
  do: 'tail';
  route: readonly { x: number; z: number }[];
  speed: number;
  kind: string;
  near: number;
  far: number;
}
/** Shoot the right one of several who look alike. */
interface Shoot extends Common {
  do: 'shoot';
  kind: GunmanKind;
  spots: readonly Spot[];
  /** How each of them can be told from the others, in the order of their looks. */
  looks: readonly string[];
  /** What to say when it was the wrong one. */
  wrong: string;
  place: Place;
}
/** Nobody in the crew is wanted any more. */
interface Lose extends Common {
  do: 'lose';
  /** Or meet here meanwhile. */
  place?: Place;
}
/** Bring down so many of a kind of animal, whoever of the crew does it. */
interface Hunt extends Common {
  do: 'hunt';
  prey: WildKind;
  count: number;
  /** Only the one in this coat will do. */
  coat?: string;
  /** Where they are to be found. */
  place: Place;
  /** What to call them in the progress line. */
  noun: string;
}
export type Stage =
  Hunt | Gather | Use | Clear | Defend | Board | Fly | Park | Carry | Tail | Shoot | Lose;
export interface Script {
  /** Walls its gunmen keep out of and cannot see through. */
  walls?: readonly Wall[];
  stages: readonly Stage[];
  /** Its aircraft carries a spray boom, which runs while flying through gates. */
  sprayer?: boolean;
  /** What stands somewhere from the first stage to the last. */
  scenery?: readonly Place[];
}

const TICK = 0.5;
/** Seconds of being too close, or too far, before a tail is over. */
const PATIENCE = 6;
/** How far up or down still counts as at a place with a height. */
const STOREY = 4;

export type Verdict = { passed: boolean; detail: string } | 'changed' | null;

export class ScriptRun {
  index = -1;
  private readonly script: Script;
  private readonly world: MissionWorld;
  private readonly group: string;
  private readonly random: () => number;
  private began = 0;
  private bar = 0;
  private held = 0;
  /** Per place of a stage: done, and how far along. */
  private done: boolean[] = [];
  private work: number[] = [];
  private first = 0;
  private order: number[] = [];
  private mistakes = 0;
  private places: readonly Place[] = [];
  private passed = 0;
  private wave = 0;
  private health = 1;
  private meter = 0;
  private carrier: string | null = null;
  private loot: { x: number; z: number } | null = null;
  private convoy: TruckState | null = null;
  private men: number[] = [];
  private real = 0;
  private posted = 0;
  private verdict: Verdict = null;
  private lines: { at: number; who: string; text: string }[] = [];
  /** Who took which place, by its label. */
  private readonly posts = new Map<string, string>();
  private told: string | null = null;
  private readonly cars = new Map<string, string>();
  constructor(
    script: Script,
    world: MissionWorld,
    group: string,
    random: () => number = Math.random,
  ) {
    this.script = script;
    this.world = world;
    this.group = group;
    this.random = random;
  }
  get stage(): Stage {
    return this.script.stages[this.index]!;
  }
  private squadName(squad = this.index) {
    return `${this.group}:${squad}`;
  }
  private lent: number | undefined;
  /** Some of the last stages' people were only watching so far. */
  private watching = false;
  private post(squad: Squad) {
    const { base, each } = squad.count ?? { base: squad.spots.length, each: 0 };
    const spots = squad.spots.slice(0, base + each * this.world.members().length);
    if (squad.calm) {
      this.watching = true;
      this.world.post(squad.kind, `${this.group}:watch`, spots, this.script.walls);
      return;
    }
    this.posted += spots.length;
    this.world.post(squad.kind, this.squadName(), spots, this.script.walls);
    if (squad.alerted) this.sic(true);
  }
  private sic(alerted = false) {
    this.world.sic(
      this.squadName(),
      this.world.members().map((m) => m.id),
      alerted,
    );
  }
  begin(index: number, now: number) {
    this.index = index;
    const stage = this.stage;
    if (this.watching)
      this.world.sic(
        `${this.group}:watch`,
        this.world.members().map((m) => m.id),
        true,
      );
    this.lent = stage.lend ?? this.lent;
    Object.assign(this, { began: now, bar: 0, held: 0, first: 0, mistakes: 0, passed: 0 });
    Object.assign(this, { wave: 0, health: 1, meter: 0, carrier: null, loot: null, convoy: null });
    this.posted = 0;
    this.men = [];
    this.lines = [];
    let at = now + 700;
    for (const line of stage.radio ?? []) {
      if (line.when !== undefined) continue;
      this.lines.push({ ...line, at });
      at += (spokenFor(line.who, line.text) + 0.5) * 1000;
    }
    for (const { key, ...car } of stage.vehicles ?? [])
      this.cars.set(key, this.world.spawnCar({ ...car, mission: true }));
    for (const squad of stage.squads ?? []) this.post(squad);
    this.places =
      stage.do === 'use' || stage.do === 'gather'
        ? ('scale' in stage && stage.scale) || ('split' in stage && stage.split)
          ? stage.places.slice(0, Math.max(1, this.world.members().length))
          : stage.places
        : [];
    this.done = this.places.map(() => false);
    this.work = this.places.map(() => 0);
    this.order = this.places.map((_, i) => i);
    if (stage.do === 'use' && stage.order === 'secret') {
      for (let i = this.order.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.order[i], this.order[j]] = [this.order[j]!, this.order[i]!];
      }
    }
    if (stage.do === 'carry') this.loot = { ...stage.from };
    if (stage.do === 'tail')
      this.convoy = {
        route: stage.route.flatMap((p) => [p.x, p.z]),
        s: 0,
        at: this.world.clock(now),
        speed: stage.speed,
        stopped: false,
        open: true,
        kind: stage.kind,
      };
    if (stage.do === 'shoot') {
      this.real = Math.floor(this.random() * stage.looks.length);
      this.men = this.world.post(stage.kind, `${this.group}:marks`, stage.spots, this.script.walls);
    }
    const members = this.world.members();
    if (stage.tell) {
      const post = stage.tell.to && this.posts.get(stage.tell.to);
      this.told = members.some((m) => m.id === post)
        ? post!
        : (members[Math.floor(this.random() * members.length)]?.id ?? null);
    }
  }
  /** Say something now, before whatever else was to come. */
  private radio(line: Line, now: number) {
    this.lines = [...this.lines.filter((l) => l.at <= now), { ...line, at: now }];
  }
  private car(key: string): CarInfo | undefined {
    const id = this.cars.get(key);
    return id ? this.world.car(id) : undefined;
  }
  private aboard(m: Member, car: CarInfo) {
    return m.driving === car.id || m.riding === car.id;
  }
  /** Standing at a place: on its level, and not just passing over it. */
  private at(m: Member, place: Place, reach = place.radius) {
    if (m.dead || Math.hypot(m.x - place.x, m.z - place.z) > reach) return false;
    if (place.y !== undefined) return Math.abs(m.y - place.y) < STOREY;
    const seat = m.driving ?? m.riding;
    const car = seat ? this.world.car(seat) : undefined;
    return !car || !flies(car.kind) || m.speed < 4;
  }
  private onFoot(m: Member) {
    return !m.driving && !m.riding;
  }
  /** Which of the crew holds each place, nobody counted twice. */
  private holders(crew: readonly Member[], onFoot = false) {
    const taken = new Map<number, Member>();
    // A place someone can take over by moving along to another is still filled.
    const fill = (m: Member, tried: Set<number>): boolean => {
      for (const [i, place] of this.places.entries()) {
        if (tried.has(i) || !this.at(m, place)) continue;
        tried.add(i);
        const holder = taken.get(i);
        if (holder && !fill(holder, tried)) continue;
        taken.set(i, m);
        return true;
      }
      return false;
    };
    for (const m of crew) if (!onFoot || this.onFoot(m)) fill(m, new Set());
    return taken;
  }
  private fail(detail: string): Verdict {
    return { passed: false, detail };
  }
  private next(now: number, success: string): Verdict {
    this.sweep();
    if (this.index + 1 >= this.script.stages.length) return { passed: true, detail: success };
    this.begin(this.index + 1, now);
    return 'changed';
  }
  /** One step; `success` is what is said once the last stage is done. */
  tick(crew: readonly Member[], now: number, success: string): Verdict {
    if (this.verdict) {
      const verdict = this.verdict;
      this.verdict = null;
      return verdict === 'changed' ? this.next(now, success) : verdict;
    }
    const stage = this.stage;
    if (stage.seconds && now > this.began + stage.seconds * 1000)
      return this.fail(stage.late ?? 'Too slow.');
    // Whatever the mission rides on has to be there still.
    for (const key of this.cars.keys())
      if (!this.car(key) && this.needs(key)) return this.fail('The ride is gone. Mission failed.');
    if (this.posted) this.sic();
    const go = () => this.next(now, success);
    switch (stage.do) {
      case 'gather': {
        const here = stage.split
          ? this.holders(crew, stage.onFoot)
          : new Map(
              crew
                .filter((m) => this.at(m, stage.places[0]!) && (!stage.onFoot || this.onFoot(m)))
                .map((m, i) => [i, m]),
            );
        const all = stage.split ? here.size === this.places.length : here.size === crew.length;
        this.done = this.places.map((_, i) => !!stage.split && here.has(i));
        if (!all) {
          this.held = 0;
          return null;
        }
        this.held += TICK;
        if (this.held < (stage.hold ?? 0)) return 'changed';
        if (stage.split)
          for (const [i, m] of here) {
            const { label } = this.places[i]!;
            if (label) this.posts.set(label, m.id);
          }
        return go();
      }
      case 'use':
        return this.using(stage, crew, now)
          ? go()
          : (this.verdict ?? (this.busy ? 'changed' : null));
      case 'clear':
        return this.world.standing(this.squadName()) ? null : go();
      case 'defend': {
        const { place } = stage;
        const manned = crew.some((m) => this.at(m, place));
        const before = this.bar;
        if (manned) this.bar = Math.min(1, this.bar + TICK / stage.work);
        for (const { when, ...line } of stage.radio ?? [])
          if (when !== undefined && before < when && this.bar >= when) this.radio(line, now);
        const near = this.world.count(this.squadName(), place, 13);
        this.health = Math.max(0, this.health - near * 0.012);
        if (!this.health) return this.fail(`${stage.what} was destroyed.`);
        if (this.wave < stage.waves.length && this.bar >= this.wave / stage.waves.length)
          this.post({ alerted: true, ...stage.waves[this.wave++]! });
        return this.bar >= 1 ? go() : 'changed';
      }
      case 'board': {
        const car = this.car(stage.vehicle)!;
        const ready = stage.driver
          ? crew.some((m) => m.driving === car.id)
          : crew.every((m) => this.aboard(m, car));
        return ready ? go() : null;
      }
      case 'fly': {
        const car = this.car(stage.vehicle)!;
        const pilot = crew.find((m) => m.driving === car.id);
        if (stage.radar) {
          const seen = !!pilot && pilot.y > stage.radar.y;
          this.meter = Math.max(0, this.meter + (seen ? TICK / stage.radar.grace : -TICK / 12));
          if (this.meter >= 1) return this.fail('Radar picked you up. The deal is off.');
        }
        return this.passed >= stage.gates.length ? go() : null;
      }
      case 'park': {
        const car = this.car(stage.vehicle)!;
        const pilot = crew.find((m) => m.driving === car.id);
        const ready =
          !!pilot &&
          Math.abs(pilot.speed) < 3 &&
          this.at(pilot, stage.place) &&
          (stage.alone || crew.every((m) => this.aboard(m, car)));
        this.held = ready ? this.held + TICK : 0;
        return this.held >= 1 ? go() : null;
      }
      case 'carry':
        return this.carrying(stage, crew) ? go() : (this.verdict ?? null);
      case 'tail': {
        const convoy = this.convoy!;
        const s = convoy.speed * (this.world.clock(now) - convoy.at);
        if (s >= pathLength(convoy.route)) return go();
        const at = alongPath(convoy.route, s);
        const nearest = Math.min(...crew.map((m) => Math.hypot(m.x - at.x, m.z - at.z)));
        const wrong = nearest < stage.near || nearest > stage.far;
        this.held = nearest > stage.far ? 1 : 0;
        this.meter = Math.max(0, this.meter + (wrong ? TICK / PATIENCE : -TICK / 15));
        // They get to set off before anyone has to be behind them.
        if (now - this.began < 12_000) this.meter = 0;
        if (this.meter < 1) return 'changed';
        return this.fail(this.held ? 'You lost them.' : 'They saw you following.');
      }
      case 'hunt':
        if (this.passed >= stage.count) return go();
        this.world.restock(stage.prey, stage.place, stage.coat);
        return null;
      case 'shoot':
        return null;
      case 'lose': {
        const clear = crew.every((m) => !m.wanted);
        return clear && (!stage.place || crew.every((m) => this.at(m, stage.place!))) ? go() : null;
      }
    }
  }
  /** Does this stage, or one still to come, need the vehicle? */
  private needs(key: string) {
    return this.script.stages
      .slice(this.index)
      .some((stage) => 'vehicle' in stage && stage.vehicle === key);
  }
  private busy = false;
  private using(stage: Use, crew: readonly Member[], now: number) {
    this.busy = false;
    if (stage.order === 'together' && this.first && now > this.first + stage.window! * 1000) {
      this.first = 0;
      this.done.fill(false);
      this.work.fill(0);
      if (stage.wrong) this.radio(stage.wrong, now);
    }
    for (const [i, place] of this.places.entries()) {
      if (this.done[i]) continue;
      const busy = crew.some(
        (m) => this.onFoot(m) && this.at(m, place) && (m.drilling || !stage.hold),
      );
      this.busy ||= busy;
      this.work[i] = busy
        ? this.work[i]! + TICK / Math.max(TICK, stage.hold)
        : Math.max(0, this.work[i]! - TICK / 10);
      if (this.work[i]! < 1) continue;
      this.work[i] = 0;
      if (stage.order === 'secret' && this.order[this.done.filter(Boolean).length] !== i) {
        this.mistakes++;
        this.done.fill(false);
        this.work.fill(0);
        if (this.mistakes > (stage.mistakes ?? 2))
          this.verdict = this.fail(stage.late ?? 'One mistake too many.');
        else if (stage.wrong) this.radio(stage.wrong, now);
        return false;
      }
      this.done[i] = true;
      this.first ||= now;
    }
    this.bar = (this.done.filter(Boolean).length + Math.max(0, ...this.work)) / this.done.length;
    return this.done.every(Boolean);
  }
  private carrying(stage: Carry, crew: readonly Member[]) {
    const holder = crew.find((m) => m.id === this.carrier);
    if (this.carrier && !holder) {
      // They left the crew: it is where they were last seen.
      this.carrier = null;
      this.loot ??= { ...stage.from };
    }
    if (!holder && this.loot) {
      const { x, z } = this.loot;
      const taker = crew.find((m) => this.onFoot(m) && !m.dead && Math.hypot(m.x - x, m.z - z) < 4);
      if (taker) {
        this.carrier = taker.id;
        this.loot = null;
      }
    }
    if (!holder) return false;
    return this.at(holder, stage.place);
  }
  /** A member's vehicle went from `from` to where they are now: through a gate, perhaps. */
  moved(member: Member, from: { x: number; y: number; z: number }) {
    const stage = this.stage;
    if (stage?.do !== 'fly' || member.dead) return false;
    const car = this.car(stage.vehicle);
    if (!car || member.driving !== car.id) return false;
    if (stage.together && !this.world.members().every((m) => this.aboard(m, car))) return false;
    const gate = stage.gates[this.passed];
    if (!gate) return false;
    const dx = member.x - from.x,
      dy = member.y - from.y,
      dz = member.z - from.z;
    const length = dx * dx + dy * dy + dz * dz;
    // Being put somewhere else is not flying there.
    if (length > 80 * 80) return false;
    const y = gate.y ?? member.y;
    const t = length
      ? ((gate.x - from.x) * dx + (y - from.y) * dy + (gate.z - from.z) * dz) / length
      : 0;
    const k = Math.max(0, Math.min(1, t));
    const miss = Math.hypot(
      from.x + dx * k - gate.x,
      gate.y === undefined ? 0 : from.y + dy * k - y,
      from.z + dz * k - gate.z,
    );
    if (miss > gate.radius) return false;
    this.passed++;
    return true;
  }
  /** One of the crew brought down an animal. */
  felled(beast: { kind: WildKind; coat: string }) {
    const stage = this.stage;
    if (stage?.do !== 'hunt' || beast.kind !== stage.prey) return false;
    if (stage.coat && beast.coat !== stage.coat) return false;
    this.passed++;
    return true;
  }
  /** One of the server's people fell. */
  manDown(i: number) {
    const stage = this.stage;
    if (stage?.do !== 'shoot' || this.verdict) return false;
    const look = this.men.indexOf(i);
    if (look < 0) return false;
    this.verdict = look === this.real ? 'changed' : this.fail(stage.wrong);
    return true;
  }
  /** One of the crew was hit: so is whoever they are bringing home. */
  struck(member: string, damage: number) {
    const stage = this.stage;
    if (stage?.do !== 'carry' || !stage.guest || member !== this.carrier) return;
    this.health = Math.max(0, this.health - damage / 160);
    if (!this.health) this.verdict = this.fail(`${stage.what} did not make it.`);
  }
  /** The last stage's people have no more business here. */
  private sweep() {
    if (this.posted) this.world.dismiss(this.squadName());
    if (this.men.length) this.world.dismiss(`${this.group}:marks`);
  }
  cleanup() {
    this.sweep();
    if (this.watching) this.world.dismiss(`${this.group}:watch`);
    for (const id of this.cars.values()) this.world.removeCar(id);
    this.cars.clear();
  }
  /** Fill in what `member` should see. */
  describe(state: CoopState, crew: readonly Member[], now: number, member?: Member) {
    const stage = this.stage;
    state.objective = stage.objective;
    if (this.lent !== undefined) state.lend = this.lent;
    if (stage.dark) state.dark = true;
    if (this.script.sprayer) state.spray = stage.do === 'fly' ? 'on' : 'fitted';
    if (stage.seconds)
      state.remaining = Math.min(
        state.remaining,
        Math.max(0, Math.round((this.began - now) / 1000 + stage.seconds)),
      );
    const line = this.lines.filter((l) => l.at <= now).at(-1);
    if (line) state.radio = { id: `${this.index}:${line.at}`, who: line.who, text: line.text };
    if (stage.tell && member?.id === this.told) state.tell = this.secret(stage);
    const mark = (place: Place, extra: Partial<MissionMark> = {}): MissionMark => ({
      x: place.x,
      z: place.z,
      radius: place.radius,
      ...(place.y === undefined ? {} : { y: place.y }),
      ...(place.label ? { label: place.label } : {}),
      ...(place.prop ? { prop: place.prop } : {}),
      ...extra,
    });
    if (this.script.scenery) state.scenery = this.script.scenery.map((place) => mark(place));
    const head = (place: Place) => {
      state.target = { x: place.x, z: place.z, radius: place.radius };
    };
    /** Each is led to the nearest place still to be done. */
    const nearest = (places: readonly Place[], open: (i: number) => boolean) => {
      const from = member ?? crew[0];
      const left = places.filter((_, i) => open(i));
      if (!from || !left.length) return;
      const away = (p: Place) => Math.hypot(p.x - from.x, p.z - from.z);
      head(left.reduce((best, p) => (away(p) < away(best) ? p : best)));
    };
    const riding = (key: string) => {
      const car = this.car(key);
      if (car) state.car = car.id;
      return car;
    };
    const inCar = (car?: CarInfo) =>
      `${crew.filter((m) => car && this.aboard(m, car)).length} / ${crew.length} aboard`;
    switch (stage.do) {
      case 'gather': {
        if (stage.split) {
          const mine = this.places.findIndex(
            (p, i) => this.done[i] && member && this.at(member, p),
          );
          state.marks = this.places.map((p, i) => mark(p, { done: this.done[i]! }));
          if (mine >= 0) head(this.places[mine]!);
          else nearest(this.places, (i) => !this.done[i]);
          state.progress = `${this.done.filter(Boolean).length} / ${this.places.length} in position`;
        } else {
          const [place] = stage.places;
          state.marks = [mark(place!)];
          head(place!);
          state.progress = `${crew.filter((m) => this.at(m, place!)).length} / ${crew.length} here`;
        }
        if (stage.hold) state.bar = Math.min(1, this.held / stage.hold);
        return;
      }
      case 'use': {
        state.marks = this.places.map((p, i) =>
          mark(p, { done: this.done[i]!, ...(stage.hold ? { use: true } : {}) }),
        );
        nearest(this.places, (i) => !this.done[i]);
        state.progress = `${this.done.filter(Boolean).length} / ${this.places.length} ${stage.noun}`;
        state.bar = this.bar;
        if (stage.order === 'together' && this.first)
          state.progress += ` · ${Math.max(0, Math.ceil((this.first - now) / 1000 + stage.window!))} s`;
        return;
      }
      case 'clear': {
        const down = this.posted - this.world.standing(this.squadName());
        head(stage.place);
        state.progress = `${down} / ${this.posted} down`;
        state.bar = down / Math.max(1, this.posted);
        if (stage.captive) state.captive = stage.captive;
        return;
      }
      case 'hunt':
        head(stage.place);
        state.progress = `${Math.min(this.passed, stage.count)} / ${stage.count} ${stage.noun}`;
        state.bar = Math.min(1, this.passed / stage.count);
        return;
      case 'defend':
        head(stage.place);
        state.marks = [mark(stage.place)];
        state.progress = crew.some((m) => this.at(m, stage.place))
          ? `${Math.round(this.bar * 100)}%`
          : 'Nobody is with it!';
        state.bar = this.bar;
        state.meter = { label: stage.what, value: this.health, good: true };
        return;
      case 'board': {
        const car = riding(stage.vehicle);
        if (car) head({ x: car.x, z: car.z, radius: 6 });
        state.progress = inCar(car);
        return;
      }
      case 'fly': {
        const car = riding(stage.vehicle);
        const inside = !!member && !!car && this.aboard(member, car);
        if (inside || !car) {
          state.marks = stage.gates
            .slice(this.passed, this.passed + 2)
            .map((gate) => mark(gate, { gate: true }));
          if (stage.gates[this.passed]) head(stage.gates[this.passed]!);
        } else head({ x: car.x, z: car.z, radius: 6 });
        state.progress = `${this.passed} / ${stage.gates.length}`;
        state.bar = this.passed / stage.gates.length;
        if (stage.radar) {
          state.meter = { label: `Radar · stay under ${stage.radar.y} m`, value: this.meter };
          state.ceiling = stage.radar.y;
        }
        return;
      }
      case 'park': {
        const car = riding(stage.vehicle);
        const inside = !!member && !!car && this.aboard(member, car);
        head(inside || !car ? stage.place : { x: car.x, z: car.z, radius: 6 });
        state.marks = [mark(stage.place)];
        state.progress = stage.alone ? 'Stop on the mark' : inCar(car);
        return;
      }
      case 'carry': {
        const holder = crew.find((m) => m.id === this.carrier);
        state.carrier = holder?.id ?? null;
        state.loot = this.loot ? { ...this.loot } : null;
        if (stage.guest) {
          state.guest = stage.what;
          state.meter = { label: stage.what, value: this.health, good: true };
        }
        if (holder) {
          head(stage.place);
          state.marks = [mark(stage.place)];
          state.progress = holder.id === member?.id ? 'It is on you' : `Protect ${holder.name}`;
          if (stage.guest && holder.id === member?.id) state.progress = 'They are with you';
        } else if (this.loot) {
          head({ ...this.loot, radius: 4 });
          state.progress = stage.guest ? `Get to ${stage.what}` : `Pick up ${stage.what}`;
        }
        return;
      }
      case 'tail': {
        const convoy = this.convoy!;
        const s = convoy.speed * (this.world.clock(now) - convoy.at);
        const at = alongPath(convoy.route, s);
        state.truck = { ...convoy };
        head({ x: at.x, z: at.z, radius: stage.near });
        const away = member ? Math.round(Math.hypot(member.x - at.x, member.z - at.z)) : 0;
        state.progress = `${away} m · keep ${stage.near} to ${stage.far}`;
        state.bar = Math.min(1, s / pathLength(convoy.route));
        state.meter = { label: this.held ? 'Losing them' : 'Suspicion', value: this.meter };
        return;
      }
      case 'shoot':
        head(stage.place);
        state.marks = [mark(stage.place)];
        state.progress = 'One shot. The right one';
        return;
      case 'lose': {
        const wanted = crew.filter((m) => m.wanted).length;
        if (stage.place) {
          head(stage.place);
          state.marks = [mark(stage.place)];
        }
        const here = stage.place && crew.filter((m) => this.at(m, stage.place!)).length;
        state.progress = wanted
          ? `${wanted} still wanted`
          : `${here ?? crew.length} / ${crew.length} here`;
      }
    }
  }
  private secret(stage: Stage) {
    const answer =
      stage.do === 'use'
        ? this.order.map((i) => this.places[i]!.label ?? `${i + 1}`).join(', then ')
        : stage.do === 'shoot'
          ? stage.looks[this.real]!
          : '';
    return stage.tell!.text.replace('{answer}', answer);
  }
  /** Skip to what a test wants to know. */
  get inspect() {
    const { order, real, men, told, passed, cars, carrier } = this;
    return { order, real, men, told, passed, cars, carrier };
  }
}
