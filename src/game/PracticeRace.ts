import { Waymark } from '../world/Waymark.js';
import * as THREE from 'three';
import type { Position2D } from '../core/types.js';
import { Vehicle } from '../entities/Vehicle.js';
import type { City } from '../world/City.js';
import type { Blip } from '../ui/Minimap.js';
import type { RaceState, RacerState } from '../../shared/protocol.js';
import {
  GRID,
  RaceTracker,
  START_LINE,
  along,
  heading,
  raceTime,
  routeOf,
  type RacePoint,
  type RouteId,
} from '../../shared/race.js';
import { CREW_COLOR } from './CrewPlay.js';
import type { Prompt } from './Heists.js';
import { RaceDriver } from './RaceDriver.js';

/** What a practice race needs from the game. */
export interface PracticeWorld {
  readonly camera?: THREE.PerspectiveCamera;
  readonly scene: THREE.Scene;
  readonly city: City;
  readonly vehicle: Vehicle | null;
  readonly focus: Position2D;
  readonly best: number | null;
  /** Kept on this device: the quickest time round. */
  record(seconds: number): void;
  dress(car: Vehicle): void;
  toast(text: string): void;
}

/** The player's own id in a practice race. */
export const SOLO = 'you';
/** Reach of the start marker (m), time on the grid and the longest a race may take (s). */
const REACH = 12,
  GRID_SECONDS = 6,
  LIMIT = 360;
/** The computer's drivers, one for each way: `pace` is a share of the car's top speed. */
export const RIVALS: readonly {
  name: string;
  route: RouteId;
  care: number;
  pace: number;
  color: number;
}[] = [
  { name: 'Rosa', route: 'coast', care: 0.62, pace: 0.9, color: 0xf2b134 },
  { name: 'Theo', route: 'cave', care: 0.62, pace: 0.9, color: 0x3a7bd5 },
  { name: 'Mika', route: 'bridge', care: 0.6, pace: 0.95, color: 0xb23a48 },
];
/** Standing still this long, they are put back on the road (s). */
const STUCK = 2.5;

interface Entrant {
  state: RacerState;
  tracker: RaceTracker;
  from: RacePoint | null;
}
interface Rival extends Entrant {
  car: Vehicle;
  driver: RaceDriver;
  still: number;
}

/**
 * The crew race for one, in solo play: the same course, gates and grid, against three
 * drivers in the same make of car as the player's, one down each way. There is no prize;
 * the best time is kept. It keeps the race's state as the server does online, and RaceDay
 * shows it the same way.
 */
export class PracticeRace {
  /** The race as it stands; null between races. */
  state: RaceState | null = null;
  /** How it came out, once: RaceDay takes it. */
  onDone: ((racers: readonly RacerState[], note: string) => void) | null = null;
  /** Seconds of play: it stands still while the game is paused. */
  clock = 0;
  rivals: Rival[] = [];
  private me: Entrant | null = null;
  private car: Vehicle | null = null;
  private readonly marker: Waymark;
  constructor(private readonly world: PracticeWorld) {
    this.marker = new Waymark(world.scene);
  }
  private get near() {
    const p = this.world.focus;
    return !this.state && Math.hypot(START_LINE.x - p.x, START_LINE.z - p.z) < REACH;
  }
  prompt(): Prompt | null {
    if (!this.near) return null;
    const { vehicle, best } = this.world;
    if (!vehicle || vehicle.open)
      return { text: 'Sundust Run · bring a car (four wheels) here for a practice race' };
    return {
      key: 'Y',
      text: `Start a practice race${best ? ` · best ${raceTime(best)}` : ''}`,
    };
  }
  /** Y at the marker, at the wheel. True when a race began. */
  start() {
    const { vehicle: car, scene, city } = this.world;
    if (!this.near || !car || car.open) return false;
    const go = this.clock + GRID_SECONDS;
    const entrant = (id: string, name: string, slot: number): Entrant => ({
      state: { id, name, slot, passed: 0, route: null, progress: 0, time: null, out: false },
      tracker: new RaceTracker(),
      from: null,
    });
    this.car = car;
    this.me = entrant(SOLO, 'You', 0);
    this.rivals = RIVALS.map((r, i) => {
      const spot = GRID[i + 1]!;
      const rival = new Vehicle(scene, i + 2, r.color, spot, spot.angle, car.kind);
      this.world.dress(rival);
      rival.alignToGround((x, z) => city.groundAt(x, z, rival.position.y));
      const driver = new RaceDriver(routeOf(r.route), rival, {
        care: r.care,
        pace: r.pace * rival.specs.speed,
      });
      return { ...entrant(r.name, r.name, i + 1), car: rival, driver, still: 0 };
    });
    this.state = { go, purse: 0, racers: [], closes: go + LIMIT };
    this.rank();
    return true;
  }
  update(dt: number, solo: boolean) {
    this.clock += dt;
    const p = this.world.focus;
    const { x, z } = START_LINE;
    if (!solo || this.state || Math.hypot(x - p.x, z - p.z) > 900) this.marker.hide();
    else
      this.marker.show(
        { x, y: this.world.city.groundAt(x, z, 50), z },
        {
          icon: 'flag',
          color: CREW_COLOR,
          title: 'Sundust Run',
          detail: 'Practice race · bring a car',
          radius: 4,
        },
      );
    if (this.world.camera) this.marker.update(dt, this.world.camera);
    const { state, me } = this;
    if (!state || !me) return;
    if (!solo) return this.stop();
    if (this.world.vehicle !== this.car) {
      this.stop();
      this.world.toast('Practice race stopped: you left your car');
      return;
    }
    if (this.clock < state.go) return;
    for (const rival of this.rivals) this.drive(rival, dt);
    this.judge(me, this.car!.position, dt);
    this.rank();
    if (me.state.time !== null) this.done(me.state.time);
    else if (this.clock > state.closes) {
      this.stop();
      this.world.toast('Practice race over: out of time');
    }
  }
  private drive(rival: Rival, dt: number) {
    const { car, driver, state } = rival;
    if (state.time !== null) {
      // Over the line: roll out along the road's end and stop.
      car.update(dt, { throttle: 0, steer: 0, boost: false, brake: true }, this.world.city);
      return;
    }
    car.update(dt, driver.drive(), this.world.city);
    this.judge(rival, car.position, dt);
    rival.still = Math.abs(car.speed) < 2 ? rival.still + dt : 0;
    if (rival.still < STUCK && driver.aside < 25) return;
    const { line, s } = driver.route;
    const at = Math.max(4, driver.at - 25),
      spot = along(line, s, at),
      way = heading(line, s, at);
    car.teleport(spot, Math.atan2(-way.x, -way.z));
    driver.from(at);
    rival.still = 0;
  }
  /** Through a gate? Judged as the server does it: a car put back on the road passes none. */
  private judge(entrant: Entrant, p: RacePoint, dt: number) {
    const { tracker, state, from } = entrant;
    entrant.from = { x: p.x, z: p.z };
    if (state.time !== null || !from || Math.hypot(p.x - from.x, p.z - from.z) > 15) return;
    const at = tracker.advance(from, p);
    state.passed = tracker.passed;
    state.route = tracker.route;
    state.progress = tracker.progress(p);
    if (at !== null && tracker.finished)
      state.time = Math.max(0, this.clock - dt * (1 - at) - this.state!.go);
  }
  /** The leader first, as the server sends it. */
  private rank() {
    this.state!.racers = [this.me!, ...this.rivals]
      .map((e) => e.state)
      .sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || b.progress - a.progress || 0);
  }
  private done(time: number) {
    const racers = this.state!.racers.map((r) => ({ ...r }));
    const { best } = this.world;
    const record = best === null || time < best;
    if (record) this.world.record(time);
    this.stop();
    this.onDone?.(
      racers,
      record ? 'Practice race · new best time!' : `Practice race · best ${raceTime(best)}`,
    );
  }
  /** Call it off: the others go home. */
  stop() {
    for (const { car } of this.rivals) car.mesh.removeFromParent();
    this.rivals = [];
    this.state = null;
    this.me = null;
    this.car = null;
  }
  blips(): Blip[] {
    if (!this.state)
      return [
        {
          x: START_LINE.x,
          z: START_LINE.z,
          color: CREW_COLOR,
          label: '★',
          title: 'Sundust Run · practice race',
          detail: 'Drive a car here and press Y to race three drivers. Your best time is kept.',
        },
      ];
    return this.rivals.map(({ car, state }) => ({
      x: car.position.x,
      z: car.position.z,
      heading: car.angle,
      color: '#ffd9a0',
      label: state.name.slice(0, 1),
      title: state.name,
      detail: 'Racing against you.',
    }));
  }
}
