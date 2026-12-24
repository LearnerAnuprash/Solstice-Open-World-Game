import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { crowdAppearance } from '../core/Appearance.js';
import { ROADS } from '../core/config.js';
import { clamp } from '../core/math.js';
import type { Position2D } from '../core/types.js';
import type { Agent, Agents } from '../entities/Agents.js';
import { Avatar } from '../entities/Avatar.js';
import { seatOccupant } from '../entities/Seats.js';
import type { Vehicle } from '../entities/Vehicle.js';
import type { Blip } from '../ui/Minimap.js';
import type { City } from '../world/City.js';
import { Waymark } from '../world/Waymark.js';

export const TAXI_COLOR = '#ffc832';
/** The meter: what it starts at, and what a meter of road adds. */
const FLAG_FALL = 25,
  PER_METER = 0.11;
/** How fast a contented passenger expects to get there by road (m/s), with time to spare. */
const EXPECTED = 13,
  GRACE = 14;
/** Near enough to the kerb they wait at, and slow enough, to be let in or out (m, m/s). */
const STOP = 9,
  STILL = 0.8;
/** Of the fare: the best tip, and what each fare in a row adds to the next, up to a limit. */
const TIP = 0.5,
  STREAK = 0.05,
  STREAK_MOST = 0.5;

export interface Stop extends Position2D {
  /** Where the car stops, by the kerb. */
  curb: Position2D;
  name: string;
}

/**
 * The spot by the nearest city street to a place, kept off the crossings: where they stand
 * on the pavement, and where the car pulls up beside them.
 */
export function kerbside(p: Position2D, name: string): Stop {
  const near = (v: number) => ROADS.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
  const x = near(p.x),
    z = near(p.z);
  const clear = (v: number, road: number) => {
    const first = ROADS[0]!,
      last = ROADS[ROADS.length - 1]!;
    // Away from the corner, toward the middle of the block.
    const off = v - road || 1;
    const kept = Math.abs(off) < 26 ? road + Math.sign(off) * 26 : v;
    return kept > last ? last - 26 : kept < first ? first + 26 : kept;
  };
  if (Math.abs(p.x - x) <= Math.abs(p.z - z)) {
    const side = p.x < x ? -1 : 1,
      along = clear(p.z, z);
    return { x: x + side * 15, z: along, curb: { x: x + side * 9.5, z: along }, name };
  }
  const side = p.z < z ? -1 : 1,
    along = clear(p.x, x);
  return { x: along, z: z + side * 15, curb: { x: along, z: z + side * 9.5 }, name };
}

/** What a trip of `meters` pays, by how long it took and how rough it was (0 to 1). */
export function fareFor(meters: number, seconds: number, rough: number, streak: number) {
  const base = FLAG_FALL + meters * PER_METER;
  const due = meters / EXPECTED + GRACE;
  const haste = clamp(1 - (seconds - due * 0.75) / (due * 0.75), 0, 1);
  const tip = base * TIP * haste * (1 - clamp(rough, 0, 1));
  const bonus = base * Math.min(STREAK_MOST, streak * STREAK);
  return { base: Math.round(base), tip: Math.round(tip), bonus: Math.round(bonus) };
}

export interface TaxiWorld {
  readonly scene: THREE.Scene;
  readonly city: City;
  readonly agents: Agents;
  assets(): ReferenceAssets | null;
  wanted(): number;
  /** How far it is by road. */
  roadLength(from: Position2D, to: Position2D): number;
  say(name: string, look: number, text: string): void;
  toast(text: string): void;
  earn(amount: number, reason: string): void;
  door(car: Vehicle): void;
  chime(kind: 'on' | 'off' | 'hail' | 'paid'): void;
  random?(): number;
}

export interface TaxiMeter {
  title: string;
  place: string;
  fare: number;
  /** How much of the tip is still to be had, 0 to 1; null before anyone is aboard. */
  tip: number | null;
  streak: number;
}

type Stage =
  | { is: 'looking'; wait: number }
  | { is: 'pickup'; stop: Stop }
  | { is: 'boarding'; stop: Stop }
  | { is: 'ride'; from: Position2D; stop: Stop; meters: number; time: number; rough: number }
  | { is: 'leaving'; time: number };

const HELLO = [
  'Hi! {place}, please.',
  'Can you get me to {place}? I am running late.',
  'Afternoon. {place}, and no scenic route.',
  '{place}. There is a tip in it if you are quick.',
];
const THANKS = ['Thanks, keep the change!', 'That was quick. Cheers!', 'Perfect. Have a good one.'];
const ROUGH = [
  'My neck! Take it easy!',
  'Where did you learn to drive?',
  'Are you trying to kill us?',
];
const SLOW = ['Finally. I could have walked.', 'Well. We got here.'];
const SCARED = ['Sirens? No, no. Let me out!', 'I want nothing to do with this. Stop the car!'];
const NAMES = ['Mara', 'Devon', 'Priya', 'Hugo', 'Lena', 'Omar', 'Tess', 'Ravi', 'June', 'Felix'];

/**
 * Driving a taxi for a living: T in a cab switches its light on, and calls come one after
 * another. Each is a person waiting at a kerb: pull up, they walk over and get in, and pay
 * by the meter where they wanted to go, with a tip for a quick, smooth ride. The next call
 * comes by itself until the light is switched off.
 */
export class Taxi {
  on = false;
  /** Fares carried since the light went on. */
  streak = 0;
  earned = 0;
  stage: Stage = { is: 'looking', wait: 0 };
  private car: Vehicle | null = null;
  private away = 0;
  private look = 0;
  private name = '';
  private person: Agent | null = null;
  private seated: Avatar | null = null;
  private grumbled = 0;
  private readonly mark: Waymark;
  constructor(private readonly world: TaxiWorld) {
    this.mark = new Waymark(world.scene);
  }
  private random() {
    return this.world.random?.() ?? Math.random();
  }
  private pick<T>(list: readonly T[]) {
    return list[Math.floor(this.random() * list.length)]!;
  }
  toggle(car: Vehicle) {
    if (this.on) return this.stop('Off duty');
    this.on = true;
    this.car = car;
    this.streak = this.earned = this.away = 0;
    this.stage = { is: 'looking', wait: 1.5 };
    this.world.chime('on');
    this.world.toast('On duty · calls come in one after another · T to stop');
  }
  stop(why: string) {
    if (!this.on) return;
    if (this.stage.is === 'ride' && this.car) this.letOut(this.car, true);
    this.on = false;
    this.car = null;
    this.dismiss();
    this.unseat();
    this.mark.hide();
    this.world.chime('off');
    this.world.toast(
      this.streak
        ? `${why} · ${this.streak} ${this.streak === 1 ? 'fare' : 'fares'}, $${this.earned}`
        : why,
    );
  }
  /** Where the route line should lead. */
  get target(): Position2D | null {
    return this.stage.is === 'pickup' || this.stage.is === 'ride' ? this.stage.stop.curb : null;
  }
  get meter(): TaxiMeter | null {
    if (!this.on) return null;
    const s = this.stage;
    const extra = { streak: this.streak };
    if (s.is === 'pickup')
      return {
        title: `PICK UP ${this.name.toUpperCase()}`,
        place: s.stop.name,
        fare: 0,
        tip: null,
        ...extra,
      };
    if (s.is === 'boarding')
      return { title: 'WAIT FOR THEM', place: s.stop.name, fare: 0, tip: null, ...extra };
    if (s.is === 'ride') {
      const pay = fareFor(s.meters, s.time, s.rough, this.streak);
      return {
        title: 'DROP OFF',
        place: s.stop.name,
        fare: pay.base + pay.bonus + pay.tip,
        tip: pay.tip / (pay.base * TIP),
        ...extra,
      };
    }
    return {
      title: this.world.wanted() ? 'LOSE THE POLICE' : 'WAITING FOR A CALL',
      place: this.world.wanted() ? 'Nobody will ride with you' : 'Stay near the city',
      fare: 0,
      tip: null,
      ...extra,
    };
  }
  /** `driving`: the car this player is at the wheel of. */
  update(dt: number, driving: Vehicle | null, camera: THREE.PerspectiveCamera) {
    this.leave(dt);
    if (!this.on) return;
    const car = this.car!;
    // Out of the cab for a moment is fine; gone for good is not.
    this.away = driving === car ? 0 : this.away + dt;
    if (this.away > 25 || car.air || !car.mesh.parent) return this.stop('You left your cab');
    if (this.seated) seatOccupant(this.seated, car, 2, dt);
    const s = this.stage;
    const slow = Math.abs(car.speed) < STILL;
    const near = (stop: Stop) =>
      Math.hypot(stop.curb.x - car.position.x, stop.curb.z - car.position.z) < STOP;
    if (s.is === 'looking') {
      this.mark.hide();
      if (this.world.wanted()) return;
      if ((s.wait -= dt) <= 0) this.call(car.position);
    } else if (s.is === 'pickup') {
      if (this.world.wanted() > 1)
        return this.lookAgain('They saw the police and changed their mind');
      if (!this.person || this.person.mode === 'dead') return this.lookAgain('Your fare is gone');
      if (near(s.stop) && slow && driving === car) {
        this.stage = { is: 'boarding', stop: s.stop };
        this.mark.hide();
      }
    } else if (s.is === 'boarding') {
      const person = this.person;
      if (!person || person.mode === 'dead') return this.lookAgain('Your fare is gone');
      if (!near(s.stop)) {
        // Driven off: they stay where they are and wait.
        this.stage = { is: 'pickup', stop: s.stop };
        this.show(s.stop, 'pickup');
        return;
      }
      const door = this.doorOf(car);
      if (this.walk(person, door, dt)) this.board(car, s.stop);
    } else if (s.is === 'ride') {
      s.time += dt;
      this.grumbled = Math.max(0, this.grumbled - dt);
      if (this.world.wanted() > 1 && slow) {
        this.world.say(this.name, this.look, this.pick(SCARED));
        this.letOut(car, true);
        return this.lookAgain('Your fare ran for it');
      }
      if (near(s.stop) && slow && driving === car) this.arrive(car, s);
    }
    this.mark.update(dt, camera);
  }
  /** The cab hit something, at this speed. */
  bumped(speed: number) {
    const s = this.stage;
    if (s.is !== 'ride' || speed < 4) return;
    s.rough = Math.min(1, s.rough + speed / 45);
    if (this.grumbled) return;
    this.grumbled = 6;
    this.world.say(this.name, this.look, this.pick(ROUGH));
  }
  private lookAgain(why: string) {
    this.world.toast(why);
    this.dismiss();
    this.unseat();
    this.mark.hide();
    this.stage = { is: 'looking', wait: 3 };
  }
  /** Someone at a kerb a few streets away. */
  private call(from: Position2D) {
    const span = ROADS[ROADS.length - 1]! - ROADS[0]!;
    let best: Stop | null = null,
      score = Infinity;
    for (let i = 0; i < 14; i++) {
      const p = {
        x: ROADS[0]! + this.random() * span,
        z: ROADS[0]! + this.random() * span,
      };
      const stop = kerbside(p, 'Waiting at the kerb');
      // Room to stand, and a few hundred meters off.
      const at = { x: stop.x, z: stop.z };
      this.world.city.resolve(at, 0.5);
      if (Math.hypot(at.x - stop.x, at.z - stop.z) > 0.05) continue;
      const away = Math.abs(Math.hypot(stop.x - from.x, stop.z - from.z) - 220);
      if (away < score) {
        score = away;
        best = stop;
      }
    }
    if (!best) {
      this.stage = { is: 'looking', wait: 2 };
      return;
    }
    this.look = Math.floor(this.random() * 90);
    this.name = NAMES[this.look % NAMES.length]!;
    const angle = Math.atan2(best.x - best.curb.x, best.z - best.curb.z);
    this.dismiss();
    this.person = this.world.agents.spawn({
      role: 'banker',
      outfit: null,
      name: this.name.toUpperCase(),
      x: best.x,
      y: this.world.city.groundAt(best.x, best.z, 0.6),
      z: best.z,
      angle,
      armed: false,
      appearance: crowdAppearance(this.look),
      tag: 'fare',
      link: { x: best.x, z: best.z, angle, speed: 0, hit: () => {} },
    });
    this.stage = { is: 'pickup', stop: best };
    this.show(best, 'pickup');
    this.world.chime('hail');
  }
  private show(stop: Stop, kind: 'pickup' | 'drop') {
    const { x, z } = stop.curb;
    this.mark.show(
      { x, y: this.world.city.groundAt(x, z, 0.6), z },
      {
        icon: kind === 'pickup' ? 'player' : 'marker',
        color: TAXI_COLOR,
        title: kind === 'pickup' ? this.name : stop.name,
        detail: kind === 'pickup' ? 'Pull up beside them' : 'Stop here to let them out',
        radius: 4.5,
      },
    );
  }
  /** Beside the back door on the pavement's side. */
  private doorOf(car: Vehicle) {
    const person = this.person!.position;
    const cos = Math.cos(car.angle),
      sin = Math.sin(car.angle);
    const side = (person.x - car.position.x) * cos - (person.z - car.position.z) * sin < 0 ? -1 : 1;
    return {
      x: car.position.x + cos * side * 1.5 + sin * 0.7,
      z: car.position.z - sin * side * 1.5 + cos * 0.7,
    };
  }
  /** One step toward a place; true once there. */
  private walk(person: Agent, to: Position2D, dt: number) {
    const link = person.link!;
    const dx = to.x - link.x,
      dz = to.z - link.z,
      distance = Math.hypot(dx, dz);
    if (distance < 0.5) {
      link.speed = 0;
      return true;
    }
    const step = Math.min(distance, 2.6 * dt);
    link.x += (dx / distance) * step;
    link.z += (dz / distance) * step;
    link.angle = Math.atan2(-dx, -dz);
    link.speed = 2.6;
    return false;
  }
  private board(car: Vehicle, stop: Stop) {
    this.dismiss();
    this.world.door(car);
    const assets = this.world.assets();
    if (assets && car.referenceModel) {
      this.seated = new Avatar(assets, crowdAppearance(this.look));
      seatOccupant(this.seated, car, 2, 0);
    }
    const to = this.destination(stop);
    const meters = this.world.roadLength(stop.curb, to.curb);
    this.stage = { is: 'ride', from: { ...stop.curb }, stop: to, meters, time: 0, rough: 0 };
    this.grumbled = 4;
    this.show(to, 'drop');
    this.world.say(this.name, this.look, this.pick(HELLO).replace('{place}', to.name));
  }
  /** Somewhere with a name, not next door. */
  private destination(from: Position2D): Stop {
    const { city } = this.world;
    const edge = ROADS[ROADS.length - 1]! + 60,
      start = ROADS[0]! - 60;
    const places = [
      ...city.landmarks.map((l) => ({ ...l.entrance, name: title(l.name) })),
      ...city.venues.map((v) => ({ x: v.x, z: v.z, name: v.name })),
    ].filter(
      (p) =>
        p.x > start &&
        p.x < edge &&
        p.z > start &&
        p.z < edge &&
        Math.hypot(p.x - from.x, p.z - from.z) > 260,
    );
    const place = places.length ? this.pick(places) : { x: 0, z: 0, name: 'Downtown' };
    return kerbside(place, place.name);
  }
  private arrive(car: Vehicle, ride: Extract<Stage, { is: 'ride' }>) {
    const pay = fareFor(ride.meters, ride.time, ride.rough, this.streak);
    const total = pay.base + pay.tip + pay.bonus;
    this.streak++;
    this.earned += total;
    this.world.say(
      this.name,
      this.look,
      this.pick(pay.tip > pay.base * 0.2 ? THANKS : ride.rough > 0.5 ? ROUGH : SLOW),
    );
    this.world.earn(
      total,
      pay.tip > 0 ? `Fare $${pay.base + pay.bonus}, tip $${pay.tip}` : `Fare to ${ride.stop.name}`,
    );
    this.world.chime('paid');
    this.letOut(car, false);
    this.mark.hide();
    this.stage = { is: 'looking', wait: 4 };
  }
  /** People on their way off after a ride. */
  private readonly gone: { person: Agent; to: Position2D; time: number }[] = [];
  private letOut(car: Vehicle, hurried: boolean) {
    this.unseat();
    this.world.door(car);
    // Out on the right, onto the pavement.
    const cos = Math.cos(car.angle),
      sin = Math.sin(car.angle);
    const x = car.position.x + cos * 1.6 + sin * 0.7,
      z = car.position.z - sin * 1.6 + cos * 0.7;
    const person = this.world.agents.spawn({
      role: 'banker',
      outfit: null,
      name: this.name.toUpperCase(),
      x,
      y: this.world.city.groundAt(x, z, car.position.y + 0.6),
      z,
      angle: car.angle - Math.PI / 2,
      armed: false,
      appearance: crowdAppearance(this.look),
      tag: 'fare',
      link: { x, z, angle: car.angle - Math.PI / 2, speed: 0, hit: () => {} },
    });
    const far = hurried ? 26 : 14;
    this.gone.push({
      person,
      to: { x: x + cos * 5 - sin * far, z: z - sin * 5 - cos * far },
      time: 0,
    });
  }
  private leave(dt: number) {
    for (let i = this.gone.length - 1; i >= 0; i--) {
      const walking = this.gone[i]!;
      walking.time += dt;
      const there = walking.person.mode === 'dead' || this.walk(walking.person, walking.to, dt);
      if (!there && walking.time < 14) continue;
      this.gone.splice(i, 1);
      if (walking.person.mode !== 'dead') this.world.agents.remove(walking.person);
    }
  }
  private dismiss() {
    if (this.person && this.person.mode !== 'dead') this.world.agents.remove(this.person);
    this.person = null;
  }
  private unseat() {
    this.seated?.root.removeFromParent();
    this.seated?.dispose();
    this.seated = null;
  }
  blips(): Blip[] {
    const s = this.stage;
    if (!this.on || (s.is !== 'pickup' && s.is !== 'ride')) return [];
    return [
      {
        ...s.stop.curb,
        color: TAXI_COLOR,
        ring: true,
        edge: true,
        label: '★',
        title: s.is === 'pickup' ? `Pick up ${this.name}` : s.stop.name,
        detail: s.is === 'pickup' ? 'Pull up beside them.' : 'Your fare wants to get out here.',
      },
    ];
  }
}

/** BAY CITY POLICE → Bay City Police. */
const title = (name: string) =>
  name === name.toUpperCase()
    ? name.toLowerCase().replace(/(^|\s)\S/g, (letter) => letter.toUpperCase())
    : name;
