import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import type { Controls, Position2D } from '../core/types.js';
import type { Vehicle } from '../entities/Vehicle.js';
import { RaceCrowd } from '../entities/RaceCrowd.js';
import type { Multiplayer } from '../net/Multiplayer.js';
import type { Minimap } from '../ui/Minimap.js';
import { RaceHud } from '../ui/RaceHud.js';
import type { City } from '../world/City.js';
import { RaceProps } from '../world/RaceProps.js';
import { ROUTE_COLORS } from '../world/RaceTrack.js';
import { terrainHeight } from '../world/Terrain.js';
import type { RaceState, RacerState } from '../../shared/protocol.js';
import { BRIDGE, GRID, ROUTES, type Gate, type RouteId } from '../../shared/race.js';
import type { AudioEngine } from './AudioEngine.js';
import { PracticeRace, SOLO } from './PracticeRace.js';
import { RaceGuide } from './RaceGuide.js';

/** What the race needs from the game. */
export interface RaceWorld {
  readonly net: Multiplayer;
  readonly scene: THREE.Scene;
  readonly camera?: THREE.PerspectiveCamera;
  readonly city: City;
  readonly audio: AudioEngine;
  readonly minimap: Minimap;
  readonly vehicle: Vehicle | null;
  readonly focus: Position2D;
  readonly quality: 'high' | 'medium' | 'low';
  /** Playing alone, where the race is run against the computer. */
  readonly solo: boolean;
  /** The best practice time on this device, and a better one. */
  readonly best: number | null;
  record(seconds: number): void;
  dress(car: Vehicle): void;
  /** The car was put somewhere else: bring the camera round behind it. */
  behind(car: Vehicle): void;
  toast(text: string): void;
}

const HELD: Controls = Object.freeze({ throttle: 0, steer: 0, boost: false, brake: true });
/** Being put back on the road costs this long standing still (s). */
const PENALTY = 1.5;
/** This far under the bridge's deck is in the gorge (m), and for this long is stuck (s). */
const FALLEN = 7,
  STUCK = 0.9;
const COMMON = '#fff2a8';

/** A glowing gate over the road: two posts of light with a curtain between them. */
class GateLight {
  readonly group = new THREE.Group();
  private readonly material = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  private readonly curtain = this.material.clone();
  constructor(scene: THREE.Scene) {
    const post = new THREE.CylinderGeometry(0.28, 0.28, 11, 10, 1, true).translate(0, 5.5, 0);
    for (const x of [-6, 6]) {
      const mesh = new THREE.Mesh(post, this.material);
      mesh.position.x = x;
      this.group.add(mesh);
    }
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(12, 5).translate(0, 2.5, 0), this.curtain);
    this.group.add(sheet);
    this.group.renderOrder = 5;
    this.group.visible = false;
    scene.add(this.group);
  }
  show(gate: Gate, y: number, color: string, time: number) {
    this.group.visible = true;
    this.group.position.set(gate.x, y - 0.5, gate.z);
    this.group.rotation.y = Math.atan2(gate.dx, gate.dz);
    this.material.color.set(color);
    this.curtain.color.set(color);
    this.curtain.opacity = 0.14 + 0.06 * Math.sin(time * 5);
  }
}

/**
 * The player's side of a crew race. The server says who is in it, when the lights go green
 * and who passed what (server/coop.ts); this lines the car up, holds it until then, shows
 * the way round, warns of going the wrong one, and puts the car back on the road.
 */
export class RaceDay {
  readonly hud = new RaceHud();
  readonly props: RaceProps;
  readonly crowd: RaceCrowd;
  /** Solo play's race; online the server runs it. */
  readonly practice: PracticeRace;
  private readonly lights: GateLight[];
  private guide = new RaceGuide();
  /** The race being run, by its green light; null between races. */
  private current: number | null = null;
  private held = 0;
  private fallen = 0;
  private time = 0;
  private drawn = 0;
  private hoops = new Set<number>();
  private finishers = 0;
  /** After the flag, the crowd and confetti stay a while. */
  private party = 0;
  constructor(private readonly world: RaceWorld) {
    this.props = new RaceProps(world.city);
    this.crowd = new RaceCrowd(world.scene, () => world.quality);
    this.lights = ROUTES.map(() => new GateLight(world.scene));
    this.practice = new PracticeRace(world);
    this.practice.onDone = (racers, note) => this.finish(racers, 0, note);
    world.net.onRaceResult = (racers, purse) => this.finish(racers, purse);
  }
  useReference(assets: ReferenceAssets) {
    this.crowd.useReference(assets);
  }
  private get state(): RaceState | null {
    const { net } = this.world;
    return this.practice.state ?? ((net.online && net.coop?.race) || null);
  }
  /** Who the player is in this race, and the clock it is run on. */
  private get self() {
    return this.world.solo ? SOLO : (this.world.net.self?.id ?? '');
  }
  private get clock() {
    return this.world.solo ? this.practice.clock : this.world.net.clock;
  }
  private get me(): RacerState | null {
    return this.state?.racers.find((r) => r.id === this.self) ?? null;
  }
  /** On the grid or on the course, and not finished: the car belongs to the race. */
  get active() {
    const me = this.me;
    return !!me && !me.out && me.time === null;
  }
  /** Waiting for the lights: nobody gets out, and nobody drives. */
  get waiting() {
    return this.active && this.clock < this.state!.go;
  }
  /** The computer's cars in a practice race. */
  get rivals(): Vehicle[] {
    return this.practice.rivals.map((r) => r.car);
  }
  /** Someone this driver is racing against, in the car they are racing. */
  rival(car: Vehicle) {
    if (this.rivals.includes(car)) return true;
    if (!car.netId || !this.active) return false;
    const driver = this.world.net.cars.get(car.netId)?.info.driver;
    return !!driver && driver !== this.me!.id && this.state!.racers.some((r) => r.id === driver);
  }
  /** The driver's controls, or the brakes while the car is held. */
  controls(input: Controls): Controls {
    return this.waiting || (this.active && this.held > 0) ? HELD : input;
  }
  /** R: back on the road, where the car last was on it. True when the key was the race's. */
  recover() {
    const car = this.world.vehicle;
    if (!this.active || !car) return false;
    if (this.waiting || this.held > 0) return true;
    const spot = this.guide.spot();
    this.put(car, spot, spot.angle);
    this.guide.moved(spot);
    this.held = PENALTY;
    this.fallen = 0;
    return true;
  }
  private put(car: Vehicle, at: Position2D, angle: number) {
    car.teleport(at, angle);
    this.world.behind(car);
  }
  update(dt: number) {
    const { city, audio } = this.world;
    this.practice.update(dt, this.world.solo);
    const state = this.state;
    this.time += dt;
    this.props.drift(dt);
    if (!state || !this.me) {
      if (this.current !== null) this.end();
      if (this.party > 0) {
        this.party -= dt;
        this.cheer(dt);
        if (this.party <= 0) this.pack();
      }
      return;
    }
    if (this.current !== state.go) this.begin(state);
    this.props.update(this.time);
    this.cheer(dt);
    this.lamps(state);
    const elapsed = this.clock - state.go;
    const won = state.racers.some((r) => r.time !== null);
    this.hud.show(
      state.racers,
      this.self,
      elapsed,
      won && !this.world.solo ? state.closes - this.clock : null,
    );
    // Someone else crossing the line is worth a cheer too.
    const finishers = state.racers.filter((r) => r.time !== null).length;
    if (finishers > this.finishers) this.props.celebrate();
    this.finishers = finishers;
    const car = this.world.vehicle;
    if (!this.active || !car || elapsed < 0) {
      this.hud.warn(null);
      this.gates([]);
      if (elapsed < 0) this.preview();
      return;
    }
    this.held = Math.max(0, this.held - dt);
    const at = car.position;
    if (this.guide.update(dt, at, car.velocity.x, car.velocity.y)) {
      audio.checkpoint();
      if (this.guide.tracker.finished) this.world.minimap.setRoute(null);
    }
    this.guide.agree(dt, this.me.passed);
    // Over the line: the server's word on it is a moment away.
    if (this.guide.tracker.finished) {
      this.gates([]);
      this.hud.warn(null);
      return;
    }
    this.hud.warn(this.held ? null : this.guide.astray);
    this.hoopla(car);
    // Down in the gorge there is no way back up: straight back to the run-up.
    const down =
      at.x > BRIDGE.far - 30 &&
      at.x < BRIDGE.lip + 30 &&
      Math.abs(at.z - BRIDGE.z) < 90 &&
      at.y < BRIDGE.y - FALLEN &&
      city.groundAt(at.x, at.z, at.y) > at.y - 1;
    this.fallen = down ? this.fallen + dt : 0;
    if (this.fallen > STUCK) {
      this.recover();
      this.world.toast('Into the gorge! Take the ramp at 100 km/h or more');
    }
    this.gates(
      this.guide.tracker.next().map(({ route, gate }) => ({ gate, color: this.color(route) })),
    );
    // The line on the map from here to the finish, a few times a second.
    this.drawn -= dt;
    if (this.drawn > 0) return;
    this.drawn = 0.4;
    const { line, s } = this.guide.route;
    this.world.minimap.setRoute(
      [{ x: at.x, z: at.z }, ...line.filter((_, i) => s[i]! > this.guide.at + 8)],
      this.color(this.guide.tracker.route),
    );
  }
  private color(route: RouteId | null) {
    return route ? ROUTE_COLORS[route] : COMMON;
  }
  private begin(state: RaceState) {
    this.current = state.go;
    this.guide = new RaceGuide();
    this.held = this.fallen = this.drawn = this.finishers = this.party = 0;
    this.hoops.clear();
    this.props.show(true);
    this.world.minimap.setCourse(
      [...ROUTES].reverse().map((r) => ({ line: r.line, color: ROUTE_COLORS[r.id] })),
    );
    const car = this.world.vehicle;
    const slot = GRID[this.me!.slot];
    if (!car || !slot || this.clock >= state.go) return;
    this.put(car, slot, slot.angle);
    car.nitro = 100;
    this.world.toast(
      'R puts you back on the road · Three ways through the hills: follow the signs',
    );
  }
  /** 3, 2, 1, GO. */
  private lamps(state: RaceState) {
    const left = state.go - this.clock;
    const text = left > 3 || left < -1.1 ? null : left > 0 ? String(Math.ceil(left)) : 'GO!';
    if (this.hud.countdown(text)) this.world.audio.countdown(left <= 0);
  }
  /** On the grid: the first gate down the road is already lit. */
  private preview() {
    this.gates(this.guide.tracker.next().map(({ gate }) => ({ gate, color: COMMON })));
  }
  private gates(next: { gate: Gate; color: string }[]) {
    this.lights.forEach((light, i) => {
      const shown = next[i];
      if (!shown) {
        light.group.visible = false;
        return;
      }
      const { x, z } = shown.gate;
      const y = Math.abs(z - BRIDGE.z) < 7 ? BRIDGE.y : terrainHeight(x, z);
      light.show(shown.gate, this.world.city.groundAt(x, z, y), shown.color, this.time);
    });
  }
  /** Through a hoop in the air: the nitro is full again. */
  private hoopla(car: Vehicle) {
    this.props.hoops.forEach((hoop, i) => {
      const x = car.position.x - hoop.x,
        z = car.position.z - hoop.z;
      const ahead = Math.abs(x * hoop.dx + z * hoop.dz),
        aside = Math.abs(x * hoop.dz - z * hoop.dx);
      if (this.hoops.has(i) || ahead > 2.5) return;
      if (Math.hypot(aside, car.position.y + 0.7 - hoop.y) > hoop.radius) return;
      this.hoops.add(i);
      car.nitro = 100;
      this.world.audio.checkpoint();
      this.world.toast('Through the hoop · Nitro refilled');
    });
  }
  private readonly others: Position2D[] = [];
  private cheer(dt: number) {
    const { vehicle, focus, net, audio } = this.world;
    this.others.length = 0;
    for (const car of net.cars.values()) this.others.push(car.vehicle.position);
    for (const car of this.rivals) this.others.push(car.position);
    const v = vehicle?.velocity;
    const loud = this.crowd.update(dt, focus, v?.x ?? 0, v?.y ?? 0, this.others);
    audio.loop('crowd', loud);
  }
  /** The race is over, or was called off. */
  private end() {
    this.current = null;
    this.held = 0;
    this.hud.close();
    this.gates([]);
    this.world.minimap.setCourse([]);
    this.world.minimap.setRoute(null);
    if (this.party <= 0) this.pack();
  }
  /** Everyone and everything goes home. */
  private pack() {
    this.party = 0;
    this.props.show(false);
    this.crowd.hide();
    this.world.audio.loop('crowd', 0);
  }
  private finish(racers: readonly RacerState[], purse: number, note?: string) {
    const self = this.self;
    this.party = 12;
    this.props.show(true);
    this.hud.finish(racers, self, purse, note);
    if (racers[0]?.id === self) this.world.audio.cash();
    else this.world.audio.checkpoint();
    this.props.celebrate();
  }
  /** Leaving the world. */
  clear() {
    this.practice.stop();
    this.end();
    this.pack();
  }
  /** For tests and diagnostics. */
  get diagnostics() {
    return {
      active: this.active,
      waiting: this.waiting,
      rivals: this.practice.rivals.map((r) => Math.round(r.driver.at)),
      passed: this.guide.tracker.passed,
      route: this.guide.route.id,
      at: Math.round(this.guide.at),
      astray: this.guide.astray,
      crowd: this.crowd.count,
      finished: this.guide.tracker.finished,
    };
  }
}
