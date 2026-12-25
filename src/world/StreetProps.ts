import { blank, local, pushCircle, reach, separation, type Footprint } from '../core/Footprint.js';
import * as THREE from 'three';
import type { Position2D } from '../core/types.js';
import { terrainHeight } from './Terrain.js';

export type PropKind = 'lamp' | 'signal' | 'bench' | 'bin' | 'bollard';
interface Prop extends Position2D {
  kind: PropKind;
  halfWidth: number;
  halfDepth: number;
  angle: number;
  /** Where it stood before anything hit it. */
  home: Position2D & { angle: number };
  /** How far it has tipped over (radians), how fast it is tipping, and where it will lie. */
  fall: number;
  tipping: number;
  rest: number;
  broken: boolean;
  /** The way it falls, as a heading. */
  direction: number;
  /** Its base sliding over the road, and how high it is off it. */
  vx: number;
  vz: number;
  height: number;
  vy: number;
  /** Seconds since it was knocked down, and until it is next heard scraping or landing. */
  age: number;
  quiet: number;
  parts: { mesh: THREE.InstancedMesh; index: number; local: THREE.Matrix4 }[];
}
/** What each kind is like to run into. */
const BUILD: Record<
  PropKind,
  {
    /** Height, how far its arm reaches to one side and at what height, and half its thickness. */
    tall: number;
    arm: number;
    armAt: number;
    half: number;
    /** Share of a car's speed it takes to knock down. */
    cost: number;
  }
> = {
  lamp: { tall: 8.8, arm: 3.4, armAt: 8.7, half: 0.13, cost: 0.13 },
  signal: { tall: 6.4, arm: 7.2, armAt: 6.2, half: 0.14, cost: 0.15 },
  bench: { tall: 1.45, arm: 0, armAt: 0, half: 0.4, cost: 0.06 },
  bin: { tall: 1.3, arm: 0, armAt: 0, half: 0.45, cost: 0.04 },
  bollard: { tall: 1.1, arm: 0, armAt: 0, half: 0.2, cost: 0.08 },
};
/** What of a leaning pole is below this height is in a car's way (m). */
const CAR_HEIGHT = 1.5;
/** Broken street furniture is put back once nobody is near to see it (s, m). */
const MENDED = 150,
  UNSEEN = 170;
/** A prop hit by a car, or coming down on the road after it. */
export interface PropNoise extends Position2D {
  kind: PropKind;
  y: number;
  /** `hit`: a car struck it. `land`: it came down. `scrape`: a car is pushing it along. */
  what: 'hit' | 'land' | 'scrape';
  /** How hard (m/s). */
  force: number;
  heading: number;
}
/**
 * Lamps, signals and benches, drawn as instances. A car that hits one fast enough shears
 * it off at the foot: the foot is thrown ahead of the bumper, the pole topples away from
 * the car, comes down on the road with a bounce and slides to a stop. A car never drives
 * through one, up or down: whatever it touches is shoved out of its way.
 */
export class StreetProps {
  readonly objects: Prop[] = [];
  /** What of them is electric. */
  readonly lights: THREE.MeshStandardMaterial[] = [];
  constructor(
    /** Height of the ground, or the pavement, they stand on. */
    private readonly ground: (x: number, z: number) => number = terrainHeight,
  ) {}
  private grid = new Map<string, Prop[]>();
  private readonly root = new THREE.Object3D();
  private readonly matrix = new THREE.Matrix4();
  /** Knocked down: moving, and lying still. */
  private readonly falling = new Set<Prop>();
  private readonly down = new Set<Prop>();
  private readonly scratch = blank();
  private readonly lying = blank();
  private readonly tilt = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  onNoise: ((noise: PropNoise) => void) | null = null;
  add(kind: PropKind, x: number, z: number, angle = 0) {
    const prop: Prop = {
      kind,
      x,
      z,
      angle,
      // Half the size of each prop's base, across (x) and deep (z), as built below.
      halfWidth: kind === 'bench' ? 1.4 : kind === 'bin' ? 0.475 : kind === 'bollard' ? 0.2 : 0.12,
      halfDepth: kind === 'bench' ? 0.43 : kind === 'bin' ? 0.475 : kind === 'bollard' ? 0.2 : 0.12,
      home: { x, z, angle },
      fall: 0,
      tipping: 0,
      rest: Math.PI / 2,
      broken: false,
      direction: 0,
      vx: 0,
      vz: 0,
      height: 0,
      vy: 0,
      age: 0,
      quiet: 0,
      parts: [],
    };
    this.objects.push(prop);
    const key = `${Math.floor(x / 40)},${Math.floor(z / 40)}`;
    if (!this.grid.has(key)) this.grid.set(key, []);
    this.grid.get(key)!.push(prop);
  }
  build(scene: THREE.Scene) {
    const metal = new THREE.MeshStandardMaterial({
      color: 0x3a525a,
      metalness: 0.6,
      roughness: 0.4,
    });
    const wood = new THREE.MeshStandardMaterial({ color: 0x92705a });
    const glow = new THREE.MeshStandardMaterial({
      color: 0xffe6b5,
      emissive: 0xffd098,
      emissiveIntensity: 2,
    });
    const red = new THREE.MeshStandardMaterial({
      color: 0xef676e,
      emissive: 0xff2233,
      emissiveIntensity: 1,
    });
    this.lights.push(glow, red);
    type Part = [number, number, number, number, number, number, THREE.Material];
    const shapes: Record<PropKind, Part[]> = {
      lamp: [
        [0.22, 8.8, 0.22, 0, 4.4, 0, metal],
        [3.3, 0.15, 0.18, -1.6, 8.7, 0, metal],
        [0.9, 0.16, 0.45, -3, 8.6, 0, glow],
      ],
      signal: [
        [0.24, 6.4, 0.24, 0, 3.2, 0, metal],
        [7, 0.18, 0.2, -3.5, 6.3, 0, metal],
        [0.65, 1.2, 0.4, -6.9, 5.9, 0, metal],
        [0.26, 0.26, 0.05, -6.9, 6.15, 0.23, red],
      ],
      bench: [
        [2.8, 0.18, 0.8, 0, 0.65, 0, wood],
        [2.8, 0.7, 0.14, 0, 1.1, 0.36, wood],
        [0.15, 0.65, 0.7, -1, 0.33, 0, metal],
        [0.15, 0.65, 0.7, 1, 0.33, 0, metal],
      ],
      bin: [
        [0.85, 1.2, 0.85, 0, 0.6, 0, metal],
        [0.95, 0.12, 0.95, 0, 1.25, 0, wood],
      ],
      bollard: [[0.4, 1.1, 0.4, 0, 0.55, 0, metal]],
    };
    for (const kind of Object.keys(shapes) as PropKind[]) {
      const props = this.objects.filter((p) => p.kind === kind);
      if (!props.length) continue;
      for (const [w, h, d, x, y, z, material] of shapes[kind]) {
        const mesh = new THREE.InstancedMesh(
          new THREE.BoxGeometry(w, h, d),
          material,
          props.length,
        );
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        scene.add(mesh);
        props.forEach((prop, index) =>
          prop.parts.push({ mesh, index, local: new THREE.Matrix4().makeTranslation(x, y, z) }),
        );
      }
      for (const prop of props) this.pose(prop);
    }
  }
  private pose(prop: Prop) {
    // Tipped over, it lies on its side rather than on its middle line.
    const lift = prop.broken ? BUILD[prop.kind].half * Math.sin(Math.min(prop.fall, 1.57)) : 0;
    this.root.position.set(prop.x, this.ground(prop.x, prop.z) + prop.height + lift, prop.z);
    this.root.quaternion.setFromAxisAngle(this.axis.set(0, 1, 0), prop.angle);
    if (prop.broken)
      this.root.quaternion.premultiply(
        this.tilt.setFromAxisAngle(
          this.axis.set(-Math.cos(prop.direction), 0, Math.sin(prop.direction)),
          prop.fall,
        ),
      );
    this.root.updateMatrix();
    for (const part of prop.parts) {
      this.matrix.multiplyMatrices(this.root.matrix, part.local);
      part.mesh.setMatrixAt(part.index, this.matrix);
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  private *near(position: Position2D, radius: number) {
    for (
      let gx = Math.floor((position.x - radius - 2) / 40);
      gx <= Math.floor((position.x + radius + 2) / 40);
      gx++
    )
      for (
        let gz = Math.floor((position.z - radius - 2) / 40);
        gz <= Math.floor((position.z + radius + 2) / 40);
        gz++
      )
        for (const prop of this.grid.get(`${gx},${gz}`) ?? []) if (!prop.broken) yield prop;
  }
  private shape(prop: Prop) {
    const f = this.scratch;
    f.x = prop.x;
    f.z = prop.z;
    f.angle = prop.angle;
    f.halfWidth = prop.halfWidth;
    f.halfLength = prop.halfDepth;
    return f;
  }
  /**
   * Struck by something doing `speed` along heading `direction`, `offset` meters to the
   * right of its middle: sheared off, unless it was too slow for that.
   */
  private knock(prop: Prop, speed: number, direction: number, offset = 0) {
    if (Math.abs(speed) < 5) return false;
    const pace = Math.min(34, Math.abs(speed));
    const heading = direction + (speed < 0 ? Math.PI : 0);
    // Struck off centre it goes off to that side, and always enough to clear the car.
    const side = (offset || 0.2) * (speed < 0 ? -1 : 1);
    const veer = Math.sign(side) * (0.35 + Math.min(0.5, Math.abs(side) * 0.45));
    const { tall } = BUILD[prop.kind];
    prop.broken = true;
    prop.direction = heading - veer;
    prop.tipping = (tall > 3 ? 0.5 : 2) + (pace * 0.55) / tall;
    prop.vx = -Math.sin(prop.direction) * pace * 0.8;
    prop.vz = -Math.cos(prop.direction) * pace * 0.8;
    prop.vy = Math.min(3.4, pace * (tall > 3 ? 0.05 : 0.16));
    prop.age = prop.quiet = 0;
    prop.rest = this.restOf(prop);
    this.falling.add(prop);
    this.down.add(prop);
    this.sound(prop, 'hit', pace);
    return true;
  }
  /** How far over it ends up: flat along the ground under it, uphill or down. */
  private restOf(prop: Prop) {
    const { tall } = BUILD[prop.kind];
    const x = prop.x - Math.sin(prop.direction) * tall,
      z = prop.z - Math.cos(prop.direction) * tall;
    return Math.PI / 2 - Math.atan2(this.ground(x, z) - this.ground(prop.x, prop.z), tall);
  }
  private sound(prop: Prop, what: PropNoise['what'], force: number) {
    this.onNoise?.({
      kind: prop.kind,
      x: prop.x,
      y: this.ground(prop.x, prop.z) + (what === 'hit' ? 0.6 : 0.2),
      z: prop.z,
      what,
      force,
      heading: prop.direction,
    });
  }
  /** A body (circle) against the props' exact bases. */
  resolve(position: Position2D, radius: number, speed = 0, direction = 0) {
    let blocked = false;
    for (const prop of this.near(position, radius)) {
      const shape = this.shape(prop);
      const dx = position.x - prop.x,
        dz = position.z - prop.z;
      if (Math.hypot(dx, dz) > radius + reach(shape)) continue;
      const probe = { x: position.x, z: position.z };
      if (!pushCircle(shape, probe, radius)) continue;
      // Nobody runs down a lamp post on foot.
      if (radius >= 1 && this.knock(prop, speed, direction)) continue;
      position.x = probe.x;
      position.z = probe.z;
      blocked = true;
    }
    return blocked;
  }
  /**
   * A car's rectangle against the props' exact bases, and against those already down.
   * What it knocks over takes some of its speed, left in the footprint's `kept`.
   */
  resolveFootprint(footprint: Footprint, speed = 0, direction = 0) {
    let blocked = false;
    const r = reach(footprint);
    for (const prop of this.near(footprint, r)) {
      // Props whose circle is clear of the footprint's cannot overlap it.
      const clear = r + Math.hypot(prop.halfWidth, prop.halfDepth);
      if (Math.abs(prop.x - footprint.x) > clear || Math.abs(prop.z - footprint.z) > clear)
        continue;
      const push = separation(footprint, this.shape(prop));
      if (!push) continue;
      if (this.knock(prop, speed, direction, local(footprint, prop).side)) {
        footprint.kept = (footprint.kept ?? 1) * (1 - BUILD[prop.kind].cost);
        continue;
      }
      footprint.x += push.x;
      footprint.z += push.z;
      blocked = true;
    }
    for (const prop of this.down) this.shove(prop, footprint, r, speed, direction);
    return blocked;
  }
  /** The part of a leaning or fallen pole (or its arm) that is low enough to be hit. */
  private lowPart(prop: Prop, arm: boolean) {
    const { tall, half, arm: length, armAt } = BUILD[prop.kind];
    const out = this.lying;
    const sin = Math.max(0, Math.sin(prop.fall)),
      cos = Math.cos(prop.fall);
    const fx = -Math.sin(prop.direction),
      fz = -Math.cos(prop.direction);
    if (arm) {
      if (!length || armAt * cos > CAR_HEIGHT) return null;
      const ax = -Math.cos(prop.angle),
        az = Math.sin(prop.angle);
      out.x = prop.x + fx * armAt * sin + (ax * length) / 2;
      out.z = prop.z + fz * armAt * sin + (az * length) / 2;
      out.angle = Math.atan2(-ax, -az);
      out.halfLength = length / 2;
      out.halfWidth = half;
      return out;
    }
    const along = Math.min(tall * sin, cos > 0.02 ? (CAR_HEIGHT * sin) / cos : Infinity);
    out.x = prop.x + (fx * along) / 2;
    out.z = prop.z + (fz * along) / 2;
    out.angle = prop.direction;
    out.halfLength = along / 2 + prop.halfDepth;
    out.halfWidth = half;
    return out;
  }
  /** A car driving into something already knocked down pushes it out of the way. */
  private shove(prop: Prop, car: Footprint, r: number, speed: number, direction: number) {
    const { tall, arm } = BUILD[prop.kind];
    if (Math.hypot(prop.x - car.x, prop.z - car.z) > r + tall + arm) return;
    for (const part of [false, true]) {
      const low = this.lowPart(prop, part);
      const push = low && separation(low, car);
      if (!push) continue;
      prop.x += push.x;
      prop.z += push.z;
      const pace = Math.abs(speed);
      if (pace < 0.5) continue;
      // Carried along by the bumper, and off it to the nearer side.
      const heading = direction + (speed < 0 ? Math.PI : 0);
      const side = Math.sign(local(car, low).side || 1);
      const slip = 1.2 + pace * 0.22;
      prop.vx = -Math.sin(heading) * pace + Math.cos(direction) * side * slip;
      prop.vz = -Math.cos(heading) * pace - Math.sin(direction) * side * slip;
      prop.age = Math.min(prop.age, 1);
      this.falling.add(prop);
      if (prop.quiet <= 0 && prop.fall > 1.2) {
        prop.quiet = 0.16;
        this.sound(prop, 'scrape', pace);
      }
    }
  }
  /** `focus`: where the player is, so that what is broken can be mended out of sight. */
  update(dt: number, focus?: Position2D) {
    for (let left = dt; left > 1e-6; left -= 1 / 60) this.step(Math.min(left, 1 / 60));
    if (!focus) return;
    for (const prop of this.down) {
      if (this.falling.has(prop)) continue;
      prop.age += dt;
      const { home } = prop;
      if (prop.age < MENDED) continue;
      if (Math.hypot(home.x - focus.x, home.z - focus.z) < UNSEEN) continue;
      if (Math.hypot(prop.x - focus.x, prop.z - focus.z) < UNSEEN) continue;
      Object.assign(prop, home, { broken: false, fall: 0, tipping: 0, height: 0, age: 0 });
      this.down.delete(prop);
      this.pose(prop);
    }
  }
  private step(dt: number) {
    for (const prop of this.falling) {
      const { tall, arm } = BUILD[prop.kind];
      prop.age += dt;
      prop.quiet -= dt;
      prop.x += prop.vx * dt;
      prop.z += prop.vz * dt;
      // In the air nothing slows it; on the road it scrapes to a stop.
      if (prop.height > 0 || prop.vy > 0) {
        prop.vy -= 13 * dt;
        prop.height = Math.max(0, prop.height + prop.vy * dt);
        if (prop.height === 0) {
          if (prop.vy < -2) this.sound(prop, 'land', -prop.vy);
          prop.vy = prop.vy < -2.5 ? -prop.vy * 0.25 : 0;
        }
      } else {
        const speed = Math.hypot(prop.vx, prop.vz);
        const kept = speed > 0 ? Math.max(0, speed - 9 * dt) / speed : 0;
        prop.vx *= kept;
        prop.vz *= kept;
      }
      // Tipping about its foot, faster the further over it is.
      if (prop.fall < prop.rest || prop.tipping < 0) {
        prop.tipping += ((14.7 / tall) * Math.sin(prop.fall) + 0.2) * dt;
        prop.fall += prop.tipping * dt;
        if (prop.fall >= prop.rest) {
          prop.fall = prop.rest;
          const blow = prop.tipping * tall * 0.6;
          if (blow > 1.2) this.sound(prop, 'land', blow);
          prop.tipping = blow > 2.5 ? -prop.tipping * 0.2 : 0;
        }
      }
      // A signal's arm swings round to lie flat on the road beside its pole.
      if (arm) {
        const across = Math.sin(prop.angle - prop.direction) >= 0 ? 0 : Math.PI;
        let turn = prop.direction + across - prop.angle;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        prop.angle += turn * Math.min(1, dt * 1.5 * prop.fall);
      }
      if (prop.vx || prop.vz) prop.rest = this.restOf(prop);
      this.pose(prop);
      const still = !prop.vx && !prop.vz && prop.height === 0 && prop.vy <= 0;
      if (still && prop.fall === prop.rest && prop.tipping === 0) this.falling.delete(prop);
    }
  }
}
