import * as THREE from 'three';
import { clamp, damp } from '../core/math.js';
import type { Controls } from '../core/types.js';
import { terrainHeight } from '../world/Terrain.js';
import { Animal, Fidget } from './animals/Animal.js';
import { AnimalModels, type AnimalModel } from './animals/AnimalModels.js';
import { HORSE_COATS } from './animals/Coats.js';
import type { Vehicle } from './Vehicle.js';
import { horseOfCar, type HorseSpec } from '../../shared/horses.js';

/** Every animal's model: loaded once, with the game's other models. */
export const ANIMALS = new AnimalModels();

/** Cantering and flat out (m/s), and how it backs up. */
const CANTER = 11.5,
  GALLOP = 19,
  BACK = -1.4;
/** Straight up at a jump (m/s): it clears a little over a meter. */
const LEAP = 7;

const LEATHER = new THREE.MeshStandardMaterial({ color: 0x4a2a17, roughness: 0.48 });
const STRAP = new THREE.MeshStandardMaterial({ color: 0x2c1a10, roughness: 0.55 });
const STEEL = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, metalness: 0.9, roughness: 0.28 });
const BLANKETS = [0x7c2f28, 0x2f4a63, 0x3f5a3c, 0x7a6243].map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.96, side: THREE.DoubleSide }),
);

/** How far the skin is from a line through the body, round it: what tack is fitted to. */
class Girths {
  private readonly points: THREE.Vector3[] = [];
  constructor(geometry: THREE.BufferGeometry) {
    const at = geometry.attributes.position!;
    for (let i = 0; i < at.count; i++)
      this.points.push(new THREE.Vector3().fromBufferAttribute(at, i));
  }
  /** Points on the skin round `centre`, in the plane square to `along`; angle 0 is up. */
  ring(centre: THREE.Vector3, along: THREE.Vector3, angles: number[], out: number, reach = 0.4) {
    const axis = along.clone().normalize();
    const right = new THREE.Vector3(1, 0, 0);
    const up = new THREE.Vector3().crossVectors(right, axis);
    if (up.y < 0) up.negate();
    const to = new THREE.Vector3();
    const near: { angle: number; radius: number }[] = [];
    for (const p of this.points) {
      to.subVectors(p, centre);
      if (Math.abs(to.dot(axis)) > 0.045) continue;
      const x = to.dot(right),
        y = to.dot(up),
        radius = Math.hypot(x, y);
      if (radius < reach) near.push({ angle: Math.atan2(x, y), radius });
    }
    return angles.map((angle) => {
      let radius = 0;
      for (let wide = 0.14; !radius && wide < 1.2; wide *= 1.7)
        for (const p of near) {
          const gap = Math.atan2(Math.sin(p.angle - angle), Math.cos(p.angle - angle));
          if (Math.abs(gap) < wide) radius = Math.max(radius, p.radius);
        }
      return centre
        .clone()
        .addScaledVector(right, Math.sin(angle) * (radius + out))
        .addScaledVector(up, Math.cos(angle) * (radius + out));
    });
  }
}
/** A skin over rows of points. */
function sheet(rows: THREE.Vector3[][], closed = false) {
  const positions: number[] = [],
    index: number[] = [];
  const n = rows[0]!.length;
  for (const row of rows) for (const p of row) positions.push(p.x, p.y, p.z);
  for (let r = 0; r + 1 < rows.length; r++)
    for (let c = 0; c < (closed ? n : n - 1); c++) {
      const a = r * n + c,
        b = r * n + ((c + 1) % n);
      index.push(a, a + n, b, b, a + n, b + n);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
const angles = (from: number, to: number, count: number) =>
  Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));

interface Tack {
  /** On the back, in the resting animal's frame. */
  saddle: THREE.Group;
  bridle: THREE.Group;
}
let fitted: Tack | null = null;
/** Saddle, blanket, girth, stirrups and bridle, fitted to the sculpted horse once. */
function tack(model: AnimalModel): Tack {
  if (fitted) return fitted;
  const girths = new Girths(model.dress('bay').full);
  const saddle = new THREE.Group(),
    bridle = new THREE.Group();
  const add = (
    group: THREE.Group,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    name = '',
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  const along = new THREE.Vector3(0, 0, 1);
  /** A piece lying on the back and down the sides, from z to z. */
  const drape = (z0: number, z1: number, side: number, out: number, rows: number) =>
    sheet(
      angles(z0, z1, rows).map((z) =>
        girths.ring(new THREE.Vector3(0, 1.2, z), along, angles(-side, side, 25), out),
      ),
    );
  add(saddle, drape(-0.42, 0.24, 1.72, 0.012, 9), BLANKETS[0]!, 'BLANKET');
  const skirt = add(saddle, drape(-0.34, 0.14, 1.36, 0.028, 7), LEATHER);
  skirt.material = LEATHER.clone();
  (skirt.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  // The seat: up at the pommel, dished, and up again at the cantle.
  const rise = (t: number) => 0.045 + 0.075 * Math.pow(Math.abs(t * 2 - 0.95), 2.4);
  const seat = angles(0, 1, 13).map((t) => {
    const z = -0.31 + t * 0.42;
    const wide = 0.1 + 0.075 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.62);
    const ridge = girths.ring(new THREE.Vector3(0, 1.2, z), along, [0], rise(t))[0]!;
    return angles(-1, 1, 11).map(
      (s) => new THREE.Vector3(s * wide, ridge.y - 0.075 * Math.pow(Math.abs(s), 2.2), z),
    );
  });
  const top = add(saddle, sheet(seat), LEATHER.clone());
  (top.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  (top.material as THREE.MeshStandardMaterial).color.setHex(0x5b361e);
  const pommel = seat[0]![5]!;
  add(
    saddle,
    new THREE.CylinderGeometry(0.014, 0.024, 0.09, 10).translate(0, pommel.y + 0.035, pommel.z),
    LEATHER,
  );
  add(
    saddle,
    new THREE.SphereGeometry(0.031, 12, 8)
      .scale(1, 0.55, 1)
      .translate(0, pommel.y + 0.085, pommel.z),
    LEATHER,
  );
  // The girth, all the way round behind the elbows.
  const round = angles(-Math.PI, Math.PI, 41).slice(0, 40);
  const band = (
    centre: THREE.Vector3,
    way: THREE.Vector3,
    width: number,
    out: number,
    reach = 0.5,
  ) => {
    const step = way
      .clone()
      .normalize()
      .multiplyScalar(width / 2);
    const ring = girths.ring(centre, way, round, out, reach);
    // A strap lies flat: smoothed so it bridges hollows.
    const smooth = ring.map((p, i) =>
      p
        .clone()
        .add(ring[(i + 1) % 40]!)
        .add(ring[(i + 39) % 40]!)
        .divideScalar(3),
    );
    return sheet(
      [smooth.map((p) => p.clone().sub(step)), smooth.map((p) => p.clone().add(step))],
      true,
    );
  };
  const strap = STRAP.clone();
  strap.side = THREE.DoubleSide;
  add(saddle, band(new THREE.Vector3(0, 1.2, -0.26), along, 0.075, 0.018), strap);
  for (const side of [-1, 1]) {
    const hang = girths.ring(
      new THREE.Vector3(0, 1.2, -0.16),
      along,
      [side * 1.2, side * 1.75],
      0.05,
    );
    const foot = new THREE.Vector3(side * STIRRUP.x, STIRRUP.y + 0.17, STIRRUP.z);
    const leather = new THREE.CatmullRomCurve3([hang[0]!, hang[1]!, foot]);
    add(saddle, new THREE.TubeGeometry(leather, 10, 0.011, 5), STRAP);
    add(
      saddle,
      new THREE.TorusGeometry(0.066, 0.008, 6, 18, Math.PI)
        .scale(1, 1.6, 1)
        .rotateY(Math.PI / 2)
        .translate(foot.x, STIRRUP.y + 0.055, foot.z),
      STEEL,
    );
    add(
      saddle,
      new THREE.BoxGeometry(0.045, 0.012, 0.14).translate(foot.x, STIRRUP.y + 0.05, foot.z),
      STEEL,
    );
  }
  // The bridle: a noseband, a band across the brow, and cheek straps down to the bit.
  const face = new THREE.Vector3(0, -0.53, -0.45).normalize();
  const at = (t: number) => new THREE.Vector3(0, 1.95, -1.05).addScaledVector(face, t);
  add(bridle, band(at(0.38), face, 0.024, 0.008, 0.2), strap);
  add(bridle, band(at(0.08), face, 0.02, 0.01, 0.22), strap);
  for (const side of [-1, 1]) {
    const cheek = [0.08, 0.2, 0.32, 0.45].map(
      (t) => girths.ring(at(t), face, [side * 1.75], 0.012, 0.22)[0]!,
    );
    add(bridle, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cheek), 10, 0.007, 5), STRAP);
    const ring = cheek[3]!;
    BIT.set(Math.abs(ring.x), ring.y, ring.z);
    add(
      bridle,
      new THREE.TorusGeometry(0.026, 0.005, 6, 16)
        .rotateY(Math.PI / 2)
        .translate(ring.x, ring.y, ring.z),
      STEEL,
    );
  }
  return (fitted = { saddle, bridle });
}
/** Where things are on the resting horse. */
const STIRRUP = new THREE.Vector3(0.36, 0.84, -0.2);
const BIT = new THREE.Vector3(0.07, 1.6, -1.35);
const POINTS = {
  SEAT_RIDER: new THREE.Vector3(0, 1.635, -0.07),
  SEAT_PILLION: new THREE.Vector3(0, 1.63, 0.36),
  EYE_RIDER: new THREE.Vector3(0, 2.36, -0.16),
  EYE_PILLION: new THREE.Vector3(0, 2.38, 0.3),
  STIRRUP_L: new THREE.Vector3(-STIRRUP.x, STIRRUP.y + 0.06, STIRRUP.z),
  STIRRUP_R: new THREE.Vector3(STIRRUP.x, STIRRUP.y + 0.06, STIRRUP.z),
  /** The pillion's legs hang behind the rider's. */
  FOOT_L: new THREE.Vector3(-0.37, 0.88, 0.2),
  FOOT_R: new THREE.Vector3(0.37, 0.88, 0.2),
  REIN_L: new THREE.Vector3(-0.055, 1.79, -0.43),
  REIN_R: new THREE.Vector3(0.055, 1.79, -0.43),
  /** Round the rider's waist. */
  HOLD_L: new THREE.Vector3(-0.15, 1.83, -0.16),
  HOLD_R: new THREE.Vector3(0.15, 1.83, -0.16),
} as const;
export type HorsePoint = keyof typeof POINTS;

const REIN_STEPS = 9;
const from = new THREE.Vector3(),
  to = new THREE.Vector3(),
  bow = new THREE.Vector3(),
  spot = new THREE.Vector3();

/**
 * A horse to ride: the living animal, its tack, and how it goes. It is a vehicle to the
 * rest of the game, so it is mounted, shared and ridden pillion like a bike, but it walks,
 * trots, canters and gallops, tires, turns on the spot and jumps.
 */
export class HorseRig {
  animal: Animal | null = null;
  private reins: THREE.Mesh | null = null;
  private readonly inverse = new THREE.Matrix4();
  private turning = 0;
  private lastAngle = 0;
  private lastY = 0;
  private climbing = 0;
  private rest = 0;
  /** Galloped out: it has to get its wind back first. */
  private winded = false;
  private time = Math.random() * 60;
  private readonly fidget = new Fidget('horse');
  /** Someone to look round at (radians from ahead, left positive), if near. */
  look: number | null = null;
  /** Hooves that came down this frame. */
  footfalls = 0;
  /** Which of the countryside's horses it is. */
  spec: HorseSpec | null;
  constructor(private readonly vehicle: Vehicle) {
    this.spec = horseOfCar(vehicle.id);
    this.dress();
  }
  get coat() {
    return HORSE_COATS[this.vehicle.color % HORSE_COATS.length]!;
  }
  /** Put the model on once it has loaded. */
  dress() {
    if (this.animal || !ANIMALS.ready) return;
    const model = ANIMALS.get('horse');
    const animal = new Animal(model, this.coat);
    this.animal = animal;
    const { saddle, bridle } = tack(model);
    for (const [piece, name] of [
      [saddle, 'body'],
      [bridle, 'head'],
    ] as const) {
      const copy = piece.clone(true);
      const { at } = model.bones.find((b) => b.name === name)!;
      copy.position.set(-at[0], -at[1], -at[2]);
      copy.traverse((part) => {
        if (part instanceof THREE.Mesh && part.name === 'BLANKET')
          part.material = BLANKETS[this.vehicle.color % BLANKETS.length]!;
      });
      animal.bone(name).add(copy);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(2 * REIN_STEPS * 3 * 3), 3),
    );
    const index: number[] = [];
    for (let rein = 0; rein < 2; rein++)
      for (let i = 0; i + 1 < REIN_STEPS; i++)
        for (let k = 0; k < 3; k++) {
          const a = (rein * REIN_STEPS + i) * 3 + k,
            b = (rein * REIN_STEPS + i) * 3 + ((k + 1) % 3);
          index.push(a, b, a + 3, b, b + 3, a + 3);
        }
    geometry.setIndex(index);
    this.reins = new THREE.Mesh(geometry, STRAP);
    this.reins.frustumCulled = false;
    this.vehicle.body.add(animal.root, this.reins);
    this.vehicle.referenceModel = true;
    animal.update(0, { speed: 0 });
  }
  /** A point on it as it is posed now, in the vehicle body's frame. */
  point(name: HorsePoint, target: THREE.Vector3) {
    target.copy(POINTS[name]);
    if (!this.animal) return target;
    this.vehicle.body.updateWorldMatrix(true, true);
    this.world(name, target);
    return target.applyMatrix4(this.inverse.copy(this.vehicle.body.matrixWorld).invert());
  }
  /** The same, in the world. Call `point` first in a frame: it brings the bones up to date. */
  world(name: HorsePoint, target: THREE.Vector3) {
    target.copy(POINTS[name]);
    if (!this.animal) return this.vehicle.body.localToWorld(target);
    const model = ANIMALS.get('horse');
    const { at } = model.bones.find((b) => b.name === 'body')!;
    target.x -= at[0];
    target.y -= at[1];
    target.z -= at[2];
    return target.applyMatrix4(this.animal.bone('body').matrixWorld);
  }
  /** Rising out of the saddle with a trot, and off it at a gallop (m). */
  get post() {
    const { animal } = this;
    if (!animal) return 0;
    if (animal.gait === 'trot') return 0.035 + 0.035 * Math.sin(animal.phase * Math.PI * 2);
    return animal.gait === 'gallop' ? 0.05 : 0;
  }
  /** How far the rider leans over its neck, 0 to 1. */
  get crouch() {
    return clamp((Math.abs(this.vehicle.speed) - 7) / 11, 0, 1);
  }
  /**
   * Its speed and heading for this step, from the rider: W on through trot and canter,
   * Shift to gallop while it has the wind, S to slow and back up, Space to jump.
   */
  go(dt: number, input: Controls) {
    const { vehicle } = this;
    const { specs } = vehicle;
    this.rest = Math.max(0, this.rest - dt);
    if (vehicle.nitro <= 0) this.winded = true;
    else if (vehicle.nitro > 30) this.winded = false;
    vehicle.boosting = input.boost && input.throttle > 0 && !this.winded && vehicle.speed > 5;
    vehicle.nitro = clamp(vehicle.nitro + (vehicle.boosting ? -7.5 : 9) * dt, 0, 100);
    // Uphill is work: a steep bank is taken at a walk, or not at all.
    const slope = Math.tan(vehicle.mesh.rotation.x);
    const effort = clamp(1 - Math.max(0, slope - 0.12) * 1.35, 0, 1);
    const wanted =
      input.throttle > 0
        ? (vehicle.boosting ? GALLOP : CANTER) * input.throttle * effort
        : input.throttle < 0
          ? BACK
          : 0;
    if (!vehicle.airborne) {
      const { speed } = vehicle;
      if (input.throttle < 0 && speed > 0.2) vehicle.speed = Math.max(0, speed - 13 * dt);
      else if (wanted > speed)
        vehicle.speed = Math.min(wanted, speed + specs.acceleration * (speed < 2 ? 0.55 : 1) * dt);
      else if (wanted < speed)
        vehicle.speed = Math.max(wanted, speed - (input.throttle ? 5 : 3.2) * dt);
    }
    // Round on the spot at a walk; a wide sweep at a gallop.
    const pace = Math.abs(vehicle.speed);
    vehicle.steering = damp(vehicle.steering, input.steer, 6, dt);
    const rate = (specs.handling * 1.75) / (1 + pace * 0.085);
    vehicle.angle += vehicle.steering * rate * (vehicle.airborne ? 0.35 : 1) * dt;
    if (input.brake && !vehicle.airborne && !this.rest && vehicle.speed > 2.5) {
      vehicle.airborne = true;
      vehicle.verticalSpeed = LEAP;
      this.rest = 0.95;
    }
  }
  /** Move the animal, once a frame, `distance` meters from the camera. */
  update(dt: number, distance: number) {
    const far = distance > 34;
    this.dress();
    const { animal, vehicle } = this;
    this.footfalls = 0;
    if (!animal || dt <= 0) return;
    this.time += dt;
    const turned = Math.atan2(
      Math.sin(vehicle.angle - this.lastAngle),
      Math.cos(vehicle.angle - this.lastAngle),
    );
    this.lastAngle = vehicle.angle;
    this.turning = damp(this.turning, clamp(turned / dt, -3, 3), 10, dt);
    this.climbing = damp(
      this.climbing,
      clamp((vehicle.position.y - this.lastY) / dt, -20, 20),
      20,
      dt,
    );
    this.lastY = vehicle.position.y;
    // Another player's horse is seen to jump by how far it is off the ground.
    const { x, y, z } = vehicle.position;
    const flying = vehicle.controlled
      ? vehicle.airborne
      : vehicle.netId !== null && y - terrainHeight(x, z) > 0.45 && Math.abs(this.climbing) > 1.2;
    const ridden = vehicle.controlled || (vehicle.netId !== null && !vehicle.parked);
    const standing = Math.abs(vehicle.speed) < 0.3;
    // Turning on the spot, its feet still have to walk round.
    const speed = standing ? Math.min(1, Math.abs(this.turning) * 0.6) : vehicle.speed;
    const calm = !ridden && standing && this.look === null;
    const graze = calm && Math.sin(this.time * 0.13 + vehicle.id) > -0.35;
    animal.setDistance(distance);
    animal.update(dt, {
      speed,
      turn: this.turning,
      graze,
      gesture: this.fidget.update(dt, calm && !graze && speed < 0.1),
      alert: !calm && standing,
      look: this.look ?? 0,
      air: flying ? (vehicle.controlled ? vehicle.verticalSpeed : this.climbing) : null,
    });
    this.footfalls = flying ? 0 : animal.footfalls;
    if (!far) this.holdReins(ridden);
    if (this.reins) this.reins.visible = !far;
  }
  /** From the bit to the rider's hands, or lying on its neck. */
  private holdReins(ridden: boolean) {
    const { animal, reins, vehicle } = this;
    if (!animal || !reins) return;
    vehicle.body.updateWorldMatrix(true, true);
    this.inverse.copy(vehicle.body.matrixWorld).invert();
    const { at } = ANIMALS.get('horse').bones.find((b) => b.name === 'head')!;
    const array = reins.geometry.attributes.position!;
    let n = 0;
    for (const side of [-1, 1] as const) {
      from
        .set(BIT.x * side - at[0], BIT.y - at[1], BIT.z - at[2])
        .applyMatrix4(animal.bone('head').matrixWorld)
        .applyMatrix4(this.inverse);
      this.world(side < 0 ? 'REIN_L' : 'REIN_R', to).applyMatrix4(this.inverse);
      if (!ridden) to.y -= 0.1;
      // Round the outside of the neck, with a little slack.
      bow.lerpVectors(from, to, 0.5);
      bow.x += side * 0.13;
      bow.y -= ridden ? 0.07 : 0.16;
      for (let i = 0; i < REIN_STEPS; i++) {
        const t = i / (REIN_STEPS - 1),
          u = 1 - t;
        spot
          .copy(from)
          .multiplyScalar(u * u)
          .addScaledVector(bow, 2 * u * t)
          .addScaledVector(to, t * t);
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2;
          array.setXYZ(n++, spot.x + Math.cos(a) * 0.007, spot.y + Math.sin(a) * 0.007, spot.z);
        }
      }
    }
    array.needsUpdate = true;
    reins.geometry.computeVertexNormals();
  }
  /** What it is doing, for the HUD. */
  get pace() {
    if (this.vehicle.airborne) return 'JUMP';
    const speed = Math.abs(this.vehicle.speed);
    return speed < 0.4 ? 'HALT' : (this.animal?.gait ?? 'walk').toUpperCase();
  }
}
