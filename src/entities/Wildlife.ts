import * as THREE from 'three';
import { angleDelta, damp } from '../core/math.js';
import type { Position2D } from '../core/types.js';
import type { WildTargets, Zone } from '../game/Combat.js';
import { impactDamage } from '../game/Vitals.js';
import { terrainHeight } from '../world/Terrain.js';
import type { City } from '../world/City.js';
import type { Vehicle } from './Vehicle.js';
import { Animal, Fidget } from './animals/Animal.js';
import { ANIMALS } from './Horse.js';
import {
  WILD,
  WILD_FIELDS,
  WILD_WINDUP,
  WildAct,
  WildlifeSim,
  huntable,
  type Beast,
  type WildKind,
  type WildWalker,
} from '../../shared/wildlife.js';

/** Bodies as thick as they look, full grown: trunk, head and legs (m). */
const GIRTH: Record<WildKind, readonly [body: number, head: number, leg: number]> = {
  deer: [0.27, 0.17, 0.07],
  lion: [0.31, 0.27, 0.1],
  elephant: [0.95, 0.72, 0.27],
  goat: [0.2, 0.13, 0.05],
  cat: [0.09, 0.08, 0.03],
  dog: [0.16, 0.13, 0.05],
};
/** Seen from this far, small and large (m). */
const SIGHT: Record<WildKind, number> = {
  deer: 240,
  lion: 250,
  elephant: 340,
  goat: 160,
  cat: 70,
  dog: 110,
};
/** How long the dead are left lying (s). */
const LIES = 60;

interface Shown {
  animal: Animal;
  /** Where it is drawn: eased toward where it is. */
  at: THREE.Vector3;
  angle: number;
  turn: number;
  slope: number;
  attack: number;
  dead: number;
  /** Petted a moment ago. */
  pleased: number;
  alert: boolean;
  call: number;
  rammed: number;
  fidget: Fidget;
}
interface Sighting {
  x: number;
  z: number;
  angle: number;
  speed: number;
  at: number;
}
export interface WildSounds {
  roarOut(distance: number): void;
  trumpet(distance: number): void;
  bark(distance: number): void;
  meow(distance: number): void;
  bleat(distance: number): void;
}
const a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  onRay = new THREE.Vector3(),
  onLimb = new THREE.Vector3();

/**
 * The countryside's animals as this player sees them. Solo this game runs them; online the
 * server does (the same simulation), and this draws what it reports and sends it the hits.
 */
export class Wildlife implements WildTargets {
  readonly sim = new WildlifeSim();
  private readonly shown = new Map<number, Shown>();
  private readonly sightings = new Map<number, Sighting>();
  private reportedAt = 0;
  private spent = 0;
  sounds: WildSounds | null = null;
  /** Online: tell the server about a hit. */
  onHit: ((i: number, damage: number) => void) | null = null;
  /** Solo: this player brought one down. */
  onFelled: ((beast: Beast, cash: number, xp: number) => void) | null = null;
  /** One got its claws, or its tusks, into the player. */
  onMaul: ((damage: number, from: THREE.Vector3, kind: WildKind) => void) | null = null;
  onBleed: ((at: THREE.Vector3, damage: number, from: Position2D) => void) | null = null;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly city: City,
  ) {}
  get remote() {
    return this.reportedAt > 0 && performance.now() - this.reportedAt < 3000;
  }
  /** The server's animals near this player (WILD_FIELDS numbers each). */
  report(list: readonly number[], now = performance.now()) {
    this.reportedAt = now;
    const heard = new Set<number>();
    for (let n = 0; n + WILD_FIELDS <= list.length; n += WILD_FIELDS) {
      const [i, x, z, angle, speed, health, act] = list.slice(n, n + WILD_FIELDS) as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      const beast = this.sim.beasts[i];
      if (!beast) continue;
      heard.add(i);
      this.sightings.set(i, { x, z, angle, speed, at: now });
      if (act === WildAct.attack && beast.act !== WildAct.attack) beast.windup = WILD_WINDUP;
      Object.assign(beast, { x, z, angle, speed, health, act });
    }
    for (const i of this.sightings.keys()) if (!heard.has(i)) this.sightings.delete(i);
  }
  private self: WildWalker = { id: 'me', x: 0, z: 0, dead: false };
  /**
   * `focus`: the player; `safe`: out of reach in a car or up a tree; `vehicle`: what they
   * drive, which can run one down.
   */
  update(
    dt: number,
    focus: THREE.Vector3,
    state: { dead: boolean; safe: boolean },
    vehicle: Vehicle | null,
    eye: THREE.Vector3,
  ) {
    this.spent += dt;
    const { sim, remote } = this;
    this.self = { id: 'me', x: focus.x, z: focus.z, ...state };
    if (!remote) {
      for (const mauling of sim.step(dt, [this.self])) {
        const beast = sim.beasts[mauling.i]!;
        this.onMaul?.(mauling.damage, this.place(beast, new THREE.Vector3()), beast.kind);
      }
      for (const beast of sim.beasts)
        if (beast.speed > 0.1 && Math.hypot(beast.x - focus.x, beast.z - focus.z) < 120)
          this.city.resolve(beast, 0.5, 0, 0, terrainHeight(beast.x, beast.z));
    }
    for (const beast of sim.beasts) this.show(beast, dt, eye, remote);
    if (vehicle && Math.abs(vehicle.speed) > 3) this.ram(vehicle);
  }
  private place(beast: Beast, target: THREE.Vector3) {
    return target.set(beast.x, terrainHeight(beast.x, beast.z), beast.z);
  }
  private show(beast: Beast, dt: number, eye: THREE.Vector3, remote: boolean) {
    const distance = Math.hypot(beast.x - eye.x, beast.z - eye.z);
    let shown = this.shown.get(beast.i);
    const unseen = distance > SIGHT[beast.kind] || (remote && !this.sightings.has(beast.i));
    if (unseen || (beast.health <= 0 && (!shown || shown.dead > LIES))) {
      if (shown) shown.animal.root.visible = false;
      if (shown && beast.health > 0) shown.dead = 0;
      return;
    }
    if (!shown) {
      if (!ANIMALS.ready) return;
      const animal = new Animal(ANIMALS.get(beast.kind), beast.coat, beast.scale);
      this.scene.add(animal.root);
      shown = {
        animal,
        at: this.place(beast, new THREE.Vector3()),
        angle: beast.angle,
        turn: 0,
        slope: 0,
        attack: 0,
        dead: 0,
        pleased: 0,
        alert: false,
        call: 4 + Math.random() * 20,
        rammed: 0,
        fidget: new Fidget(beast.kind),
      };
      this.shown.set(beast.i, shown);
    }
    const { animal, at } = shown;
    const down = beast.health <= 0;
    // Online it goes on from where it was last seen, until the next report.
    let { x, z } = beast;
    const seen = remote ? this.sightings.get(beast.i) : null;
    if (seen && !down) {
      const ahead = Math.min(0.4, (performance.now() - seen.at) / 1000) * seen.speed;
      x -= Math.sin(seen.angle) * ahead;
      z -= Math.cos(seen.angle) * ahead;
    }
    const jump = !animal.root.visible || Math.hypot(x - at.x, z - at.z) > 12;
    const glide = remote ? 9 : 40;
    at.x = jump ? x : damp(at.x, x, glide, dt);
    at.z = jump ? z : damp(at.z, z, glide, dt);
    at.y = terrainHeight(at.x, at.z);
    const off = angleDelta(shown.angle, beast.angle);
    const swing = jump ? off : off * (1 - Math.exp(-dt * 9));
    shown.angle += swing;
    shown.turn = damp(shown.turn, jump || !dt ? 0 : swing / dt, 8, dt);
    const reach = animal.leg * beast.scale;
    const sin = Math.sin(shown.angle) * reach,
      cos = Math.cos(shown.angle) * reach;
    shown.slope = Math.atan2(
      terrainHeight(at.x - sin, at.z - cos) - terrainHeight(at.x + sin, at.z + cos),
      reach * 2,
    );
    animal.root.visible = true;
    animal.root.position.copy(at);
    animal.root.rotation.y = shown.angle;
    shown.dead = down ? shown.dead + dt : 0;
    shown.pleased = Math.max(0, shown.pleased - dt);
    if (beast.windup > 0 || beast.act === WildAct.attack)
      shown.attack = Math.min(1, shown.attack + dt / (WILD_WINDUP * 1.25));
    else if (shown.attack > 0)
      shown.attack = shown.attack >= 1 ? 0 : Math.min(1, shown.attack + dt * 1.6);
    if (remote) beast.windup = Math.max(0, beast.windup - dt);
    const alert = beast.act === WildAct.alert || beast.act === WildAct.attack;
    animal.setDistance(distance);
    const { act } = beast;
    // A dog or a cat sits up; the rest lie down when they rest.
    const resting = act === WildAct.sit && beast.kind !== 'dog';
    const lies = resting && (beast.kind !== 'cat' || beast.i % 2 === 0);
    animal.update(dt, {
      speed: down ? 0 : beast.speed,
      turn: shown.turn,
      slope: down ? 0 : shown.slope,
      graze: beast.act === WildAct.graze,
      sit: (act === WildAct.sit && !lies) || (act === WildAct.happy && beast.speed < 0.2),
      lie: lies && !down,
      stalk: beast.kind === 'lion' && alert && beast.speed < 4 && !shown.attack,
      gesture: shown.fidget.update(
        dt,
        !down && beast.speed < 0.2 && act === WildAct.stand && !shown.attack,
      ),
      happy: beast.act === WildAct.happy || shown.pleased > 0,
      alert,
      attack: shown.attack,
      dead: down,
    });
    if (down) return;
    // What they have to say: now and then, and when something is up.
    shown.call -= dt;
    const roused = alert && !shown.alert;
    shown.alert = alert;
    if ((!roused && shown.call > 0) || distance > 170) return;
    // Heard and seen: the head goes up with it.
    if (!roused && beast.speed < 0.2 && act === WildAct.stand) shown.fidget.start('call');
    shown.call = 14 + Math.random() * 30;
    const { sounds } = this;
    if (!sounds) return;
    if (beast.kind === 'lion') sounds.roarOut(distance);
    else if (beast.kind === 'elephant' && (roused || Math.random() < 0.4)) sounds.trumpet(distance);
    else if (beast.kind === 'dog') sounds.bark(distance);
    else if (beast.kind === 'cat') sounds.meow(distance);
    else if (beast.kind === 'goat') sounds.bleat(distance);
  }
  private ram(vehicle: Vehicle) {
    for (const [i, shown] of this.shown) {
      const beast = this.sim.beasts[i]!;
      if (beast.health <= 0 || !shown.animal.root.visible || this.spent - shown.rammed < 1)
        continue;
      const dx = shown.at.x - vehicle.position.x,
        dz = shown.at.z - vehicle.position.z;
      const side = dx * Math.cos(vehicle.angle) - dz * Math.sin(vehicle.angle),
        along = dx * Math.sin(vehicle.angle) + dz * Math.cos(vehicle.angle);
      const wide = GIRTH[beast.kind][0] * beast.scale;
      if (
        Math.abs(side) > vehicle.halfWidth + wide ||
        Math.abs(along) > vehicle.length / 2 + wide ||
        Math.abs(vehicle.position.y - shown.at.y) > 2.2
      )
        continue;
      shown.rammed = this.spent;
      const { speed } = vehicle;
      // Like driving into a wall.
      if (beast.kind === 'elephant') vehicle.speed *= -0.2;
      this.hit(i, impactDamage(speed), vehicle.position.x, vehicle.position.z);
    }
  }
  /** Something loud went off: what can hear it bolts. Online the server hears shots itself. */
  scare(at: Position2D, radius: number) {
    if (!this.remote) this.sim.scare(at, radius);
  }
  /** An explosion of this player's. */
  blast(at: THREE.Vector3, power: number, radius: number) {
    for (const beast of this.sim.beasts) {
      const gap = Math.hypot(beast.x - at.x, beast.z - at.z);
      if (beast.health > 0 && gap < radius)
        this.hit(beast.i, power * (1 - gap / radius), at.x, at.z);
    }
  }
  raycast(ray: THREE.Ray, range: number, melee: boolean, point: THREE.Vector3) {
    let best: { id: number; distance: number; zone: Zone } | null = null;
    const slack = melee ? 0.3 : 0;
    for (const [id, { animal, at }] of this.shown) {
      const beast = this.sim.beasts[id]!;
      if (beast.health <= 0 || !animal.root.visible) continue;
      const [body, head, leg] = GIRTH[beast.kind].map((v) => v * beast.scale) as [
        number,
        number,
        number,
      ];
      const tall = animal.leg * beast.scale * 2;
      // Not even near it.
      a.copy(at).setY(at.y + tall * 0.6);
      if (ray.distanceSqToPoint(a) > (tall * 1.4 + slack) ** 2) continue;
      animal.root.updateWorldMatrix(true, true);
      const limb = (from: string, to: string, radius: number, zone: Zone) => {
        a.setFromMatrixPosition(animal.bone(from).matrixWorld);
        b.setFromMatrixPosition(animal.bone(to).matrixWorld);
        const wide = radius + slack;
        const gap = ray.distanceSqToSegment(a, b, onRay, onLimb);
        if (gap > wide * wide) return;
        const distance = onRay.distanceTo(ray.origin) - Math.sqrt(wide * wide - gap);
        if (distance > range || (best && distance >= best.distance)) return;
        best = { id, distance: Math.max(0, distance), zone };
        ray.at(best.distance, point);
      };
      limb('hips', 'chest', body, 'body');
      limb('chest', 'neck2', body * 0.6, 'body');
      limb('neck2', 'head', head * 0.75, 'head');
      limb('head', 'jaw', head, 'head');
      for (const side of ['R', 'L'])
        for (const pair of ['fore', 'hind']) {
          limb(`${pair}A${side}`, `${pair}C${side}`, leg * 1.2, 'legs');
          limb(`${pair}C${side}`, `${pair}D${side}`, leg, 'legs');
        }
    }
    return best;
  }
  hit(id: number, damage: number, x = this.self.x, z = this.self.z) {
    const beast = this.sim.beasts[id];
    if (!beast || beast.health <= 0 || !(damage > 0)) return null;
    const at = this.shown.get(id)?.at ?? this.place(beast, new THREE.Vector3());
    if (!huntable(beast.kind)) {
      // Nobody hurts these: it is off before the blow lands.
      if (this.remote) this.onHit?.(id, damage);
      else this.sim.hit(id, damage, this.self);
      return null;
    }
    this.onBleed?.(at, damage, { x, z });
    if (this.remote) {
      // The server has the last word; this is only so the hit is felt at once.
      const down = beast.health <= damage;
      this.onHit?.(id, damage);
      return { down, note: down ? 'DOWN' : 'HIT' };
    }
    const down = this.sim.hit(id, damage, this.self);
    if (down) this.onFelled?.(beast, WILD[beast.kind].cash, WILD[beast.kind].xp);
    return { down, note: down ? 'DOWN' : 'HIT' };
  }
  /** The cat or dog within arm's reach. */
  pet(position: Position2D) {
    for (const [i, { at, animal }] of this.shown) {
      const beast = this.sim.beasts[i]!;
      if (beast.kind !== 'cat' && beast.kind !== 'dog') continue;
      if (animal.root.visible && Math.hypot(at.x - position.x, at.z - position.z) < 2.4)
        return beast;
    }
    return null;
  }
  stroke(beast: Beast) {
    const shown = this.shown.get(beast.i);
    if (shown) shown.pleased = 5;
  }
  get drawn() {
    return [...this.shown.values()].filter((s) => s.animal.root.visible).length;
  }
}
