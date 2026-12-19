import * as THREE from 'three';
import { ReferenceCrowd } from './ReferenceCrowd.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { seededRandom, distance2D } from '../core/math.js';
import type { City } from '../world/City.js';
import { terrainHeight } from '../world/Terrain.js';
import { impactDamage } from '../game/Vitals.js';
import type { Vehicle } from './Vehicle.js';
import type { Position2D } from '../core/types.js';
import type { PedEvent } from '../../shared/protocol.js';

/** One lap around a block's pavement, in meters. */
const LAP = 424;
const wrap = (v: number) => ((v % LAP) + LAP) % LAP;
/** The shortest signed way round the lap, in (−LAP/2, LAP/2]. */
const around = (v: number) => {
  const w = wrap(v);
  return w > LAP / 2 ? w - LAP : w;
};

interface Walker {
  x: number;
  z: number;
  cx: number;
  cz: number;
  progress: number;
  /** Where on the lap this person was when the clock read zero. */
  base: number;
  /** Meters ahead of (or behind) where the clock alone would put them. */
  lag: number;
  /** Seconds since last hurt; hurt people recover, and the dead are replaced. */
  hurtTime: number;
  speed: number;
  angle: number;
  phase: number;
  health: number;
  down: number;
  hitCooldown: number;
  knockX: number;
  knockZ: number;
  injured: boolean;
  /** Seconds left standing still to talk to the player. */
  talking: number;
  /** Seconds left running from gunfire. */
  fear: number;
}
/**
 * Instanced crowds animate with a handful of draw calls, regardless of population. Each
 * person walks a lap of their block on a clock: online, every player runs the same clock,
 * so everyone sees the same people in the same places. Scares, hits and chats are shared
 * through `onEvent`, and people drift back onto the clock once things calm down.
 */
export class Pedestrians {
  readonly walkers: Walker[] = [];
  /** Something happened to the crowd here that other players should see too. */
  onEvent: ((event: PedEvent) => void) | null = null;
  private lastScare: { x: number; z: number; at: number } | null = null;
  private readonly colors: THREE.Color[] = [];
  readonly body: THREE.InstancedMesh;
  readonly head: THREE.InstancedMesh;
  readonly hair: THREE.InstancedMesh;
  readonly legs: THREE.InstancedMesh;
  readonly arms: THREE.InstancedMesh;
  reference: ReferenceCrowd | null = null;
  private readonly transform = new THREE.Object3D();
  constructor(
    private readonly scene: THREE.Scene,
    city: City,
    count = 112,
  ) {
    const rng = seededRandom(932);
    const make = (geometry: THREE.BufferGeometry, color: number, multiplier = 1) => {
      const mesh = new THREE.InstancedMesh(
        geometry,
        new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
        count * multiplier,
      );
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    };
    this.body = make(new THREE.CapsuleGeometry(0.22, 0.36, 2, 6), 0xffffff);
    this.head = make(new THREE.SphereGeometry(0.165, 6, 6), 0xffffff);
    this.hair = make(
      new THREE.SphereGeometry(0.17, 6, 4, 0, Math.PI * 2, 0, Math.PI / 2),
      0x34302f,
    );
    this.legs = make(new THREE.CapsuleGeometry(0.085, 0.53, 2, 5), 0x2a3b4a, 2);
    this.arms = make(new THREE.CapsuleGeometry(0.065, 0.38, 2, 5), 0xffffff, 2);
    const colors = [0xc87f83, 0xe0d4b8, 0x8fb8ae, 0x6f91aa, 0x9a94b4, 0xc4a073];
    for (let i = 0; i < count; i++) {
      const block =
        i < 20
          ? city.blocks.filter((b) => b.x < -400)[i % 8]
          : city.blocks[Math.floor(rng() * city.blocks.length)];
      this.walkers.push({
        health: 100,
        down: 0,
        hitCooldown: 0,
        knockX: 0,
        knockZ: 0,
        injured: false,
        talking: 0,
        fear: 0,
        x: 0,
        z: 0,
        cx: block.x,
        cz: block.z,
        progress: 0,
        base: rng() * LAP,
        lag: 0,
        hurtTime: 0,
        speed: 1 + rng() * 0.8,
        angle: 0,
        phase: rng() * 7,
      });
      const color = new THREE.Color(colors[i % colors.length]);
      this.colors.push(color);
      this.body.setColorAt(i, color);
      this.arms.setColorAt(i * 2, color);
      this.arms.setColorAt(i * 2 + 1, color);
      this.head.setColorAt(i, new THREE.Color([0xd9af8e, 0x986849, 0xbb8568, 0xe4c0a3][i % 4]));
    }
    this.update(0, { x: -555, z: 215 }, 0, 0);
  }
  useReference(assets: ReferenceAssets, capacity?: number) {
    for (const mesh of [this.body, this.head, this.hair, this.legs, this.arms])
      mesh.visible = false;
    this.reference = new ReferenceCrowd(this.scene, assets, capacity);
  }
  hit(index: number, damage: number, dx = 0, dz = 0, remote = false) {
    const walker = this.walkers[index];
    if (!walker || walker.health <= 0 || damage <= 0) return false;
    walker.health = Math.max(0, walker.health - damage);
    walker.injured = true;
    walker.hurtTime = 0;
    walker.down = walker.health <= 0 ? 999 : damage >= 60 || walker.health < 40 ? 3 : 0;
    walker.knockX += dx;
    walker.knockZ += dz;
    this.tint(index);
    if (!remote) this.onEvent?.({ kind: 'hit', i: index, damage, dx, dz });
    return true;
  }
  private tint(index: number) {
    const walker = this.walkers[index];
    this.body.setColorAt(
      index,
      walker.health <= 0
        ? new THREE.Color(0x555763)
        : walker.injured
          ? new THREE.Color(0xb7786e)
          : this.colors[index],
    );
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
  }
  /** Someone joining sees who is already hurt or down. */
  setHealth(index: number, health: number) {
    const walker = this.walkers[index];
    if (!walker) return;
    walker.health = Math.max(0, Math.min(100, health));
    walker.injured = walker.health < 100;
    walker.down = walker.health <= 0 ? 999 : 0;
    walker.hurtTime = 0;
    this.tint(index);
  }
  /** Stop to talk (to the player, or to another player elsewhere). */
  talk(index: number, time: number, remote = false) {
    const walker = this.walkers[index];
    if (!walker || walker.health <= 0) return;
    walker.talking = Math.max(walker.talking, time);
    if (!remote) this.onEvent?.({ kind: 'talk', i: index, time });
  }
  /** Apply what another player saw happen. */
  apply(event: PedEvent) {
    if (event.kind === 'hit') this.hit(event.i, event.damage, event.dx, event.dz, true);
    else if (event.kind === 'talk') this.talk(event.i, event.time, true);
    else this.scare({ x: event.x, z: event.z }, event.radius, event.time, true);
  }
  /** Knock down people in the path of moving cars; returns what the player's car did. */
  hitVehicles(vehicles: readonly Vehicle[], player: Vehicle | null = null) {
    const result = { hurt: 0, killed: 0 };
    const walkers = this.walkers;
    for (const vehicle of vehicles) {
      const speed = Math.abs(vehicle.speed);
      if (speed <= 2) continue;
      const from = vehicle.previousPosition;
      const dx = vehicle.position.x - from.x,
        dz = vehicle.position.z - from.z;
      const length2 = dx * dx + dz * dz;
      const cos = Math.cos(vehicle.angle),
        sin = Math.sin(vehicle.angle);
      const halfWidth = vehicle.halfWidth + 0.3,
        halfLength = vehicle.length / 2 + 0.4;
      // Nobody outside the box the car swept this step can be in its path.
      const reach = Math.hypot(halfWidth, halfLength);
      const minX = Math.min(from.x, vehicle.position.x) - reach,
        maxX = Math.max(from.x, vehicle.position.x) + reach,
        minZ = Math.min(from.z, vehicle.position.z) - reach,
        maxZ = Math.max(from.z, vehicle.position.z) + reach;
      for (let i = 0; i < walkers.length; i++) {
        const walker = walkers[i];
        if (walker.x < minX || walker.x > maxX || walker.z < minZ || walker.z > maxZ) continue;
        if (walker.health <= 0 || walker.hitCooldown > 0) continue;
        const t = length2
          ? Math.max(
              0,
              Math.min(1, ((walker.x - from.x) * dx + (walker.z - from.z) * dz) / length2),
            )
          : 1;
        const ox = walker.x - (from.x + t * dx),
          oz = walker.z - (from.z + t * dz);
        if (
          Math.abs(ox * cos - oz * sin) > halfWidth ||
          Math.abs(ox * sin + oz * cos) > halfLength ||
          Math.abs(vehicle.position.y - terrainHeight(walker.x, walker.z)) > 2
        )
          continue;
        const struck = this.hit(
          i,
          impactDamage(speed),
          -sin * speed * 0.4 * Math.sign(vehicle.speed),
          -cos * speed * 0.4 * Math.sign(vehicle.speed),
        );
        walker.hitCooldown = 1;
        if (struck && vehicle === player) {
          result.hurt++;
          if (walker.health <= 0) result.killed++;
        }
      }
    }
    return result;
  }
  private pose(
    mesh: THREE.InstancedMesh,
    index: number,
    walker: Walker,
    x: number,
    y: number,
    z: number,
    swing = 0,
  ) {
    const c = Math.cos(walker.angle),
      s = Math.sin(walker.angle);
    const fallen = walker.down > 0 || walker.health <= 0;
    const localY = fallen ? 0.2 + z : y;
    const localZ = fallen ? -y : z;
    this.transform.position.set(
      walker.x + c * x + s * localZ,
      terrainHeight(walker.x, walker.z) + localY + 0.28,
      walker.z - s * x + c * localZ,
    );
    this.transform.rotation.set(fallen ? Math.PI / 2 : swing, walker.angle, 0, 'YXZ');
    this.transform.updateMatrix();
    mesh.setMatrixAt(index, this.transform.matrix);
  }
  /** Gunfire or a robbery nearby: people in range run. */
  scare(center: Position2D, radius: number, time = 8, remote = false) {
    let any = false;
    for (const walker of this.walkers)
      if (walker.health > 0 && distance2D(walker, center) < radius) {
        walker.fear = Math.max(walker.fear, time);
        walker.talking = 0;
        any = true;
      }
    // Every shot scares people; others only need to hear about it now and then.
    const now = performance.now();
    const last = this.lastScare;
    const repeat =
      last && now - last.at < 1500 && Math.hypot(last.x - center.x, last.z - center.z) < 12;
    if (any && !remote && !repeat) {
      this.lastScare = { x: center.x, z: center.z, at: now };
      this.onEvent?.({
        kind: 'scare',
        x: Math.round(center.x * 10) / 10,
        z: Math.round(center.z * 10) / 10,
        radius,
        time,
      });
    }
  }
  /** Nearest standing pedestrian within `radius`, by index. */
  nearest(center: Position2D, radius: number) {
    let best = -1,
      distance = radius;
    this.walkers.forEach((walker, i) => {
      if (walker.health <= 0 || walker.down > 0) return;
      if (this.reference && !this.reference.isVisible(i)) return;
      const d = distance2D(walker, center);
      if (d < distance) {
        distance = d;
        best = i;
      }
    });
    return best;
  }
  /** `clock`: seconds on the shared world clock (the game's own time when playing solo). */
  update(dt: number, player: Position2D, vehicleSpeed: number, clock: number) {
    this.walkers.forEach((walker, i) => {
      walker.hitCooldown = Math.max(0, walker.hitCooldown - dt);
      walker.fear = Math.max(0, walker.fear - dt);
      // Recovery: the hurt heal after a minute, the dead are replaced after two.
      if (walker.injured) {
        walker.hurtTime += dt;
        if (walker.hurtTime > (walker.health > 0 ? 60 : 120)) {
          walker.health = 100;
          walker.injured = false;
          walker.down = 0;
          walker.knockX = walker.knockZ = 0;
          walker.lag = 0;
          this.tint(i);
        }
      }
      if (walker.talking > 0 && walker.health > 0 && walker.down <= 0) {
        // Stand and face the player while talking; the clock runs on without them.
        walker.lag -= walker.speed * dt;
        walker.talking = Math.max(0, walker.talking - dt);
        walker.angle = Math.atan2(-(player.x - walker.x), -(player.z - walker.z));
        if (!this.reference) {
          this.pose(this.body, i, walker, 0, 1.15, 0);
          this.pose(this.head, i, walker, 0, 1.65, 0);
        }
        return;
      }
      const fallen = walker.down > 0 || walker.health <= 0;
      if (fallen) {
        walker.lag -= walker.speed * dt;
        walker.down = Math.max(0, walker.down - dt);
        walker.x += walker.knockX * dt;
        walker.z += walker.knockZ * dt;
        walker.knockX *= Math.exp(-4 * dt);
        walker.knockZ *= Math.exp(-4 * dt);
        // Rejoin the nearest point on the original pavement route after recovering.
        if (!walker.down && walker.health > 0) {
          const choices = [walker.cx - 53, walker.cx + 53, walker.cz - 53, walker.cz + 53];
          const distances = [
            Math.abs(walker.x - choices[0]),
            Math.abs(walker.x - choices[1]),
            Math.abs(walker.z - choices[2]),
            Math.abs(walker.z - choices[3]),
          ];
          const side = distances.indexOf(Math.min(...distances));
          const offsetX = Math.max(0, Math.min(106, walker.x - walker.cx + 53));
          const offsetZ = Math.max(0, Math.min(106, walker.z - walker.cz + 53));
          const progress =
            side === 0
              ? 424 - offsetZ
              : side === 1
                ? 106 + offsetZ
                : side === 2
                  ? offsetX
                  : 318 - offsetX;
          walker.lag = around(progress - walker.base - walker.speed * clock);
        }
      }
      // Dodging a car only steps aside; running from gunfire also gets them ahead.
      const afraid = walker.fear > 0;
      const dodging = afraid || (distance2D(walker, player) < 10 && Math.abs(vehicleSpeed) > 5);
      const pace = fallen ? 0 : walker.injured ? 0.45 : afraid ? 3 : 1;
      if (!fallen) {
        walker.lag += walker.speed * (pace - 1) * dt;
        // Calm again: drift back onto the shared clock at up to half walking pace.
        if (!afraid && !walker.injured) {
          const back = around(walker.lag);
          const step = Math.min(Math.abs(back), walker.speed * 0.5 * dt);
          walker.lag = back - Math.sign(back) * step;
        }
      }
      const speed = walker.speed * pace;
      walker.progress = wrap(walker.base + walker.speed * clock + walker.lag);
      walker.phase += speed * dt * 4;
      const segment = Math.floor(walker.progress / 106),
        offset = walker.progress % 106;
      if (!fallen) {
        if (segment === 0) {
          walker.x = walker.cx - 53 + offset;
          walker.z = walker.cz - 53;
          walker.angle = -Math.PI / 2;
        } else if (segment === 1) {
          walker.x = walker.cx + 53;
          walker.z = walker.cz - 53 + offset;
          walker.angle = Math.PI;
        } else if (segment === 2) {
          walker.x = walker.cx + 53 - offset;
          walker.z = walker.cz + 53;
          walker.angle = Math.PI / 2;
        } else {
          walker.x = walker.cx - 53;
          walker.z = walker.cz + 53 - offset;
          walker.angle = 0;
        }
      }
      if (dodging && !fallen) {
        walker.x += Math.sign(walker.cx - walker.x) * 2.6;
        walker.z += Math.sign(walker.cz - walker.z) * 2.6;
      }
      const swing = Math.sin(walker.phase) * (dodging ? 0.8 : 0.4);
      if (!this.reference) {
        this.pose(this.body, i, walker, 0, 1.15, 0);
        this.pose(this.head, i, walker, 0, 1.65, 0);
        this.pose(this.hair, i, walker, 0, 1.7, 0);
        this.pose(this.legs, i * 2, walker, -0.12, 0.52, Math.sin(swing) * 0.24, swing);
        this.pose(this.legs, i * 2 + 1, walker, 0.12, 0.52, -Math.sin(swing) * 0.24, -swing);
        this.pose(this.arms, i * 2, walker, -0.28, 1.12, -Math.sin(swing) * 0.2, -swing);
        this.pose(this.arms, i * 2 + 1, walker, 0.28, 1.12, Math.sin(swing) * 0.2, swing);
      }
    });
    if (this.reference) this.reference.update(this.walkers, player, dt);
    else
      for (const mesh of [this.body, this.head, this.hair, this.legs, this.arms])
        mesh.instanceMatrix.needsUpdate = true;
  }
}
