import { FISTS, WEAPONS } from './Weapons.js';
import * as THREE from 'three';
import type { Character } from '../entities/Character.js';
import type { Pedestrians } from '../entities/Pedestrians.js';
import type { Monsters } from '../entities/Monsters.js';
import type { City } from '../world/City.js';
import { Effects } from '../rendering/Effects.js';
import { terrainHeight } from '../world/Terrain.js';
import type { Agent, Agents } from '../entities/Agents.js';
import type { MeleeMove } from './Melee.js';
import { arrowModel, ARROW_LENGTH } from '../entities/Bow.js';

/** Target indices at or above this refer to agents, by id. */
const AGENT_BASE = 1_000_000;
/** Target indices at or above this refer to other players in a multiplayer session. */
const REMOTE_BASE = 2_000_000;
/** Target indices at or above this refer to the police's aircraft. */
const AIR_BASE = 3_000_000;
/** Target indices at or above this refer to the countryside's animals. */
const WILD_BASE = 4_000_000;
/**
 * Where on a body a shot lands: the head is worth far more than the chest, an arm or a leg
 * far less. A pistol takes one round to the head, three to the body or five to the legs.
 */
export type Zone = 'head' | 'body' | 'legs';
export const ZONE_DAMAGE: Record<Zone, number> = { head: 3.2, body: 1, legs: 0.55 };
/**
 * The part of someone standing at (x, z) that a ray meets: how high up them it passes, and
 * for the head, close enough to the middle. `height`: how tall they are now (crouching, less).
 */
export function zoneAt(ray: THREE.Ray, x: number, z: number, feet: number, height = 1.8): Zone {
  const { origin: o, direction: d } = ray;
  const flat = d.x * d.x + d.z * d.z;
  // Straight down: from a roof, onto the head.
  if (flat < 1e-4) return d.y < 0 ? 'head' : 'legs';
  const t = Math.max(0, ((x - o.x) * d.x + (z - o.z) * d.z) / flat);
  const aside = Math.hypot(o.x + d.x * t - x, o.z + d.z * t - z);
  const up = (o.y + d.y * t - feet) / height;
  if (up > 0.855) return aside < 0.23 ? 'head' : 'body';
  return up < 0.46 ? 'legs' : 'body';
}
/** The countryside's animals, when there are any. */
export interface WildTargets {
  raycast(
    ray: THREE.Ray,
    range: number,
    melee: boolean,
    point: THREE.Vector3,
  ): { id: number; distance: number; zone: Zone } | null;
  /** What it did: null if it was already down. */
  hit(id: number, damage: number, x: number, z: number): { down: boolean; note: string } | null;
}
/** How fast an arrow leaves a bow drawn a little, and all the way (m/s). */
const ARROW_SPEED = [24, 72] as const;
const ARROW_DROP = 9.8,
  /** Out to here the archer allows for the drop: a deer looks up at 44 m and bolts at 26. */
  ARROW_SURE = 70;
export const arrowSpeed = (draw: number) =>
  ARROW_SPEED[0] + (ARROW_SPEED[1] - ARROW_SPEED[0]) * draw;
/** Turn `way`, from the bow to a point, into the way to loose for the arrow to fall on it. */
export function allowForDrop(way: THREE.Vector3, draw: number) {
  const far = way.length(),
    share = Math.min(1, ARROW_SURE / far),
    speed = arrowSpeed(draw);
  const rise = way.y * share;
  const { x, y, z } = way.multiplyScalar(share);
  // Aimed higher it flies a little longer, so again until the two agree.
  let time = way.length() / speed;
  for (let i = 0; i < 4; i++) {
    way.set(x, y + 0.5 * ARROW_DROP * time * time, z);
    // A weak draw cannot reach: half way up the sky is the furthest it goes.
    way.y = Math.min(way.y, rise + Math.hypot(x, z));
    time = way.length() / speed;
  }
  return way.normalize();
}
/** Things in the air that can be shot down. */
export interface AirTargets {
  raycast(
    ray: THREE.Ray,
    range: number,
    box: THREE.Box3,
    point: THREE.Vector3,
  ): { id: number; distance: number } | null;
  /** True when that brought it down. */
  hit(id: number, damage: number): boolean;
}
export interface RemoteTargets {
  raycast(
    ray: THREE.Ray,
    range: number,
    box: THREE.Box3,
    point: THREE.Vector3,
  ): {
    id: string | null;
    distance: number;
    /** Where they stand, when on foot: for telling a head from a leg. */
    stands?: { x: number; z: number; feet: number } | undefined;
  };
  hit(id: string, damage: number): void;
}
/** How fast a tank's shell flies (m/s), and how far. */
export const SHELL_SPEED = 85,
  SHELL_RANGE = 340;
export interface ShellContext {
  character: Character;
  crowd: Pedestrians;
  city: City;
  monsters?: Monsters | undefined;
  power: number;
  /** This player fired it: what it hits is their doing. */
  mine: boolean;
  /** It may hurt this player. */
  live: boolean;
  /** How far along its way it meets a vehicle or the player, within `range`. */
  body?: (from: THREE.Vector3, way: THREE.Vector3, range: number) => number;
}
export type HitKind = 'pedestrian' | 'creature' | 'agent';

export class Combat {
  private readonly ray = new THREE.Ray();
  private readonly box = new THREE.Box3();
  private readonly point = new THREE.Vector3();
  private readonly lines: { mesh: THREE.Line; ttl: number }[] = [];
  private cursor = 0;
  private readonly rockets: {
    mesh: THREE.Mesh;
    direction: THREE.Vector3;
    remaining: number;
    context: {
      character: Character;
      crowd: Pedestrians;
      city: City;
      monsters?: Monsters | undefined;
    } | null;
  }[] = [];
  /** Tank shells on their way. */
  private readonly shells: {
    mesh: THREE.Mesh;
    direction: THREE.Vector3;
    remaining: number;
    context: ShellContext | null;
  }[] = [];
  /** Is the player behind armor, where a blast cannot reach them? */
  sheltered: (() => boolean) | null = null;
  /** Something blew up: how near is up to whoever hears of it. `mine`: this player did it. */
  onBlast: ((at: THREE.Vector3, power: number, mine: boolean, live: boolean) => void) | null = null;
  /** Fire, smoke, sparks and debris, for anything that needs them. */
  readonly effects: Effects;
  hitMarker = 0;
  /** Counts blows landed, and whether the last was a critical or brought them down. */
  landed = 0;
  critical = false;
  lastHit = '';
  /** Clerks, guards, police and gangs, when the game has them. */
  agents: Agents | null = null;
  /** Other players, when connected to a multiplayer session. */
  remotes: RemoteTargets | null = null;
  /** Deer, lions, elephants and the rest. */
  wild: WildTargets | null = null;
  /** The last hit was to the head. */
  headshot = false;
  /** The police's helicopters and jets, when there are any. */
  air: AirTargets | null = null;
  private readonly remoteIds: string[] = [];
  /** The first bullet of the most recent shot, for sharing with other players. */
  lastShot: { from: THREE.Vector3; to: THREE.Vector3 } | null = null;
  /** Told about every hit the player lands, so crimes can be noticed. */
  onHit: ((kind: HitKind, killed: boolean, agent?: Agent) => void) | null = null;
  /** Arrows in the air and stuck in things. `mine`: this player's, which hurt and can be got back. */
  private readonly arrows: {
    mesh: THREE.Group;
    velocity: THREE.Vector3;
    /** Seconds left to fly, or, stuck, to stay. */
    left: number;
    flying: boolean;
    mine: boolean;
    damage: number;
    context: { crowd: Pedestrians; city: City; monsters?: Monsters | undefined } | null;
  }[] = [];
  /** An arrow of this player's struck something: flesh, or wood and stone. */
  onArrow: ((at: THREE.Vector3, flesh: boolean) => void) | null = null;
  constructor(private readonly scene: THREE.Scene) {
    this.effects = new Effects(scene);
    const rocketGeometry = new THREE.ConeGeometry(0.1, 0.45, 8).rotateX(-Math.PI / 2);
    const rocketMaterial = new THREE.MeshStandardMaterial({
      color: 0xffda7c,
      emissive: 0xff8822,
      emissiveIntensity: 2,
    });
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(rocketGeometry, rocketMaterial);
      mesh.visible = false;
      scene.add(mesh);
      this.rockets.push({ mesh, direction: new THREE.Vector3(), remaining: 0, context: null });
    }
    const shellGeometry = new THREE.SphereGeometry(0.13, 8, 6).scale(1, 1, 9);
    const shellMaterial = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false });
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(shellGeometry, shellMaterial);
      mesh.visible = false;
      scene.add(mesh);
      this.shells.push({ mesh, direction: new THREE.Vector3(), remaining: 0, context: null });
    }
    const material = new THREE.LineBasicMaterial({ color: 0xffe4a3, toneMapped: false });
    for (let i = 0; i < 32; i++) {
      const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const mesh = new THREE.Line(geometry, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.lines.push({ mesh, ttl: 0 });
    }
  }
  update(dt: number) {
    this.hitMarker = Math.max(0, this.hitMarker - dt);
    for (const rocket of this.rockets) {
      if (!rocket.context) continue;
      const { character, crowd, city, monsters } = rocket.context;
      const step = Math.min(rocket.remaining, dt * 65);
      const wall = this.wallDistance(rocket.mesh.position, rocket.direction, step, city);
      const target = this.target(
        rocket.mesh.position,
        rocket.direction,
        wall,
        crowd,
        false,
        monsters,
      );
      rocket.mesh.position.addScaledVector(rocket.direction, target.distance);
      rocket.remaining -= step;
      if (target.index >= 0 || wall < step || rocket.remaining <= 0) {
        this.explode(rocket.mesh.position, character, crowd, city, monsters);
        rocket.context = null;
        rocket.mesh.visible = false;
      }
    }
    for (const shell of this.shells) {
      const { context } = shell;
      if (!context) continue;
      const at = shell.mesh.position;
      const step = Math.min(shell.remaining, dt * SHELL_SPEED);
      let reach = this.wallDistance(at, shell.direction, step, context.city, 0);
      if (context.mine)
        reach = this.target(
          at,
          shell.direction,
          reach,
          context.crowd,
          false,
          context.monsters,
        ).distance;
      const body = context.body?.(at, shell.direction, reach) ?? reach;
      const hit = Math.min(reach, body);
      at.addScaledVector(shell.direction, hit);
      shell.remaining -= step;
      if (hit < step || shell.remaining <= 0) {
        shell.context = null;
        shell.mesh.visible = false;
        this.explode(at, context.character, context.crowd, context.city, context.monsters, {
          power: context.power,
          mine: context.mine,
          live: context.live,
        });
      }
    }
    for (const arrow of this.arrows) this.flyArrow(arrow, dt);
    for (const line of this.lines) {
      line.ttl -= dt;
      line.mesh.visible = line.ttl > 0;
    }
  }
  /** Loose an arrow, drawn `draw` of the way: another player's is only for show. */
  loose(
    from: THREE.Vector3,
    way: THREE.Vector3,
    draw: number,
    damage: number,
    mine: boolean,
    context: { crowd: Pedestrians; city: City; monsters?: Monsters | undefined },
  ) {
    let arrow = this.arrows.find((a) => a.left <= 0);
    if (!arrow && this.arrows.length < 24) {
      const mesh = arrowModel();
      this.scene.add(mesh);
      arrow = {
        mesh,
        velocity: new THREE.Vector3(),
        left: 0,
        flying: false,
        mine,
        damage: 0,
        context: null,
      };
      this.arrows.push(arrow);
    }
    arrow ??= this.arrows.reduce((a, b) => (a.left < b.left ? a : b));
    arrow.velocity.copy(way).normalize().multiplyScalar(arrowSpeed(draw));
    arrow.mesh.position.copy(from);
    arrow.mesh.visible = true;
    Object.assign(arrow, { left: 5, flying: true, mine, damage, context });
    this.aimArrow(arrow);
  }
  /**
   * Which way to loose from `from` so the arrow comes down where the camera is looking.
   * The archer allows for the drop out to `ARROW_SURE`; past that, aim high.
   */
  bowLine(
    from: THREE.Vector3,
    camera: THREE.PerspectiveCamera,
    draw: number,
    context: { crowd: Pedestrians; city: City; monsters?: Monsters | undefined },
  ) {
    camera.updateMatrixWorld();
    const view = camera.getWorldDirection(new THREE.Vector3());
    const wall = this.wallDistance(camera.position, view, 180, context.city);
    // Whatever is a hand or two beside the crosshair says how far off to reckon with, too: an
    // arrow meant for its back would otherwise be sent to the hill behind, high over it.
    const aim = this.target(camera.position, view, wall, context.crowd, true, context.monsters);
    const way = camera.position.clone().addScaledVector(view, aim.distance).sub(from);
    return allowForDrop(way, draw);
  }
  private readonly ahead = new THREE.Vector3(0, 0, -1);
  private readonly heading = new THREE.Vector3();
  private aimArrow(arrow: { mesh: THREE.Group; velocity: THREE.Vector3 }) {
    arrow.mesh.quaternion.setFromUnitVectors(
      this.ahead,
      this.heading.copy(arrow.velocity).normalize(),
    );
  }
  private flyArrow(arrow: (typeof this.arrows)[number], dt: number) {
    if (arrow.left <= 0) return;
    arrow.left -= dt;
    if (arrow.left <= 0) {
      arrow.mesh.visible = false;
      arrow.context = null;
      return;
    }
    const { context } = arrow;
    if (!arrow.flying || !context) return;
    arrow.velocity.y -= ARROW_DROP * dt;
    const step = arrow.velocity.length() * dt;
    this.aimArrow(arrow);
    const way = this.heading.clone();
    // Reckoned at the point, not the feathers.
    const tip = arrow.mesh.position.clone().addScaledVector(way, ARROW_LENGTH);
    const wall = this.wallDistance(tip, way, step, context.city, 0);
    if (arrow.mine) {
      this.remoteIds.length = 0;
      const target = this.target(tip, way, wall, context.crowd, false, context.monsters);
      if (target.index >= 0) {
        const at = tip.addScaledVector(way, target.distance);
        arrow.left = 0;
        arrow.mesh.visible = false;
        this.headshot = target.zone === 'head';
        this.critical = false;
        this.land(
          new Map([
            [
              target.index,
              {
                damage: arrow.damage * ZONE_DAMAGE[target.zone],
                x: way.x * 3,
                z: way.z * 3,
                head: target.zone === 'head',
              },
            ],
          ]),
          context.crowd,
          context.monsters,
        );
        this.onArrow?.(at, true);
        return;
      }
    }
    if (wall < step) {
      // Buried a hand deep, and there to be pulled out again.
      arrow.mesh.position.addScaledVector(way, wall + 0.09);
      arrow.flying = false;
      arrow.left = 45;
      arrow.context = null;
      if (arrow.mine) this.onArrow?.(arrow.mesh.position, false);
      return;
    }
    arrow.mesh.position.addScaledVector(way, step);
  }
  /** Pull this player's arrows out of the ground around (x, z); returns how many. */
  gatherArrows(at: THREE.Vector3, room: number) {
    let found = 0;
    for (const arrow of this.arrows) {
      if (found >= room) break;
      if (!arrow.mine || arrow.flying || arrow.left <= 0 || arrow.left > 44) continue;
      if (arrow.mesh.position.distanceTo(at) > 1.7) continue;
      arrow.left = 0;
      arrow.mesh.visible = false;
      found++;
    }
    return found;
  }
  /**
   * How far a shot or a blow goes before a wall or the ground stops it. Gunfire pads
   * whole buildings by a meter; a blow at arm's length asks for exact walls (`pad` 0), so a
   * thin wall a step away still stands between the blade and whoever is behind it.
   */
  private wallDistance(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    range: number,
    city: City,
    pad = 1,
  ) {
    this.ray.set(origin, direction);
    let closest = city.rayDistance(origin, direction, range, pad);
    // Terrain also blocks fire when the aim intersects a nearby slope.
    for (let d = 0.5; d < closest; d += 0.5) {
      this.ray.at(d, this.point);
      if (this.point.y < terrainHeight(this.point.x, this.point.z)) {
        closest = d;
        break;
      }
    }
    return closest;
  }
  private target(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    range: number,
    crowd: Pedestrians,
    melee: boolean,
    monsters?: Monsters,
  ) {
    this.ray.set(origin, direction);
    let distance = range,
      index = -1,
      zone: Zone = 'body';
    crowd.walkers.forEach((walker, i) => {
      if (walker.health <= 0 || walker.away) return;
      if (crowd.reference && !crowd.reference.isVisible(i)) return;
      const y = crowd.groundUnder(walker) + (walker.tumble?.height ?? 0);
      const fallen = walker.down > 0;
      const radius = melee ? 0.8 : fallen ? 0.7 : 0.38;
      this.box.min.set(walker.x - radius, y + 0.1, walker.z - radius);
      this.box.max.set(walker.x + radius, y + (fallen ? 0.85 : 1.92), walker.z + radius);
      if (this.ray.intersectBox(this.box, this.point)) {
        const d = origin.distanceTo(this.point);
        if (d < distance) {
          distance = d;
          index = i;
          zone = fallen ? 'body' : zoneAt(this.ray, walker.x, walker.z, y);
        }
      }
    });
    monsters?.creatures.forEach((creature, i) => {
      if (creature.health <= 0) return;
      const { x, y, z } = creature.position,
        radius = melee ? 0.95 : creature.kind === 'Imp' ? 0.45 : 0.65;
      this.box.min.set(x - radius, y + 0.05, z - radius);
      this.box.max.set(x + radius, y + (creature.kind === 'Imp' ? 1.5 : 1.9), z + radius);
      if (this.ray.intersectBox(this.box, this.point)) {
        const d = origin.distanceTo(this.point);
        if (d < distance) {
          distance = d;
          index = crowd.walkers.length + i;
          zone = zoneAt(this.ray, x, z, y, creature.kind === 'Imp' ? 1.45 : 1.85);
        }
      }
    });
    if (this.agents) {
      const found = this.agents.raycast(this.ray, distance, melee, this.box, this.point);
      if (found.agent) {
        distance = found.distance;
        index = AGENT_BASE + found.agent.id;
        const { agent } = found;
        zone = agent.tumble
          ? 'body'
          : zoneAt(
              this.ray,
              agent.position.x,
              agent.position.z,
              agent.position.y,
              agent.mode === 'cower' ? 1.2 : 1.8,
            );
      }
    }
    if (this.remotes) {
      const found = this.remotes.raycast(this.ray, distance, this.box, this.point);
      if (found.id) {
        distance = found.distance;
        let slot = this.remoteIds.indexOf(found.id);
        if (slot < 0) slot = this.remoteIds.push(found.id) - 1;
        index = REMOTE_BASE + slot;
        const { stands } = found;
        zone = stands ? zoneAt(this.ray, stands.x, stands.z, stands.feet) : 'body';
      }
    }
    const flying = this.air?.raycast(this.ray, distance, this.box, this.point);
    if (flying) {
      distance = flying.distance;
      index = AIR_BASE + flying.id;
      zone = 'body';
    }
    const animal = this.wild?.raycast(this.ray, distance, melee, this.point);
    if (animal) {
      distance = animal.distance;
      index = WILD_BASE + animal.id;
      zone = animal.zone;
    }
    return { distance, index, zone };
  }
  /** Send a tank's shell on its way. */
  shell(from: THREE.Vector3, way: THREE.Vector3, context: ShellContext) {
    const shell = this.shells.find((s) => !s.context) ?? this.shells[0];
    shell.mesh.position.copy(from);
    shell.direction.copy(way).normalize();
    shell.remaining = SHELL_RANGE;
    shell.context = context;
    shell.mesh.visible = true;
    shell.mesh.lookAt(this.point.copy(from).add(shell.direction));
  }
  get activeShells() {
    return this.shells.filter((s) => s.context).length;
  }
  /** What the middle of the view is on, `near` meters off or more, for a gun away from the eye. */
  sight(
    camera: THREE.PerspectiveCamera,
    near: number,
    range: number,
    crowd: Pedestrians,
    city: City,
    monsters?: Monsters,
  ) {
    camera.updateMatrixWorld();
    const view = camera.getWorldDirection(new THREE.Vector3());
    const wall = this.wallDistance(camera.position, view, range, city);
    const { distance } = this.target(camera.position, view, wall, crowd, false, monsters);
    return camera.position.clone().addScaledVector(view, Math.max(near, distance));
  }
  /** Draw a brief bullet trail, for shots fired by anyone. */
  tracer(from: THREE.Vector3, to: THREE.Vector3) {
    const line = this.lines[this.cursor++ % this.lines.length];
    const attr = line.mesh.geometry.attributes.position as THREE.BufferAttribute;
    attr.setXYZ(0, from.x, from.y, from.z);
    attr.setXYZ(1, to.x, to.y, to.z);
    attr.needsUpdate = true;
    line.ttl = 0.07;
    line.mesh.visible = true;
  }
  /** A shot or a swing. `from`: where a shot leaves, when not the character's own gun (a pillion's). */
  fire(
    character: Character,
    camera: THREE.PerspectiveCamera,
    crowd: Pedestrians,
    city: City,
    monsters?: Monsters,
    from?: THREE.Vector3,
  ) {
    const weapon = character.arsenal.weapon,
      melee = !weapon.magazine;
    const origin =
      from && !melee
        ? from.clone()
        : !melee && character.avatar
          ? character.muzzlePosition(new THREE.Vector3())
          : character.position.clone().add(new THREE.Vector3(0, 1.2, 0));
    let direction = new THREE.Vector3(-Math.sin(character.angle), 0, -Math.cos(character.angle));
    if (!melee) {
      camera.updateMatrixWorld();
      const view = camera.getWorldDirection(new THREE.Vector3());
      const wall = this.wallDistance(camera.position, view, weapon.range + 20, city);
      const aim = this.target(camera.position, view, wall, crowd, false, monsters);
      const point = camera.position.clone().addScaledVector(view, aim.distance);
      direction = point.sub(origin).normalize();
    }
    character.attackPose = melee ? 0.45 : 0.16;
    if (!melee)
      character.recoil = Math.min(
        0.12,
        character.recoil +
          (character.arsenal.slot === 3 || character.arsenal.slot === 5 ? 0.045 : 0.012),
      );
    if (weapon.kind === 'rocket') {
      const rocket = this.rockets.find((rocket) => !rocket.context);
      if (rocket) {
        rocket.mesh.position.copy(origin);
        rocket.direction.copy(direction);
        rocket.remaining = weapon.range;
        rocket.context = { character, crowd, city, monsters };
        rocket.mesh.visible = true;
        rocket.mesh.lookAt(origin.clone().add(direction));
      }
      return 0;
    }
    this.lastShot = null;
    this.remoteIds.length = 0;
    const impacts = new Map<number, { damage: number; x: number; z: number; head?: boolean }>();
    for (let pellet = 0; pellet < weapon.pellets; pellet++) {
      const shot = direction.clone();
      // First pellet/bullet is centered; subsequent shotgun pellets form a spread.
      const spread =
        weapon.spread *
        (character.aiming
          ? character.arsenal.slot === 5
            ? 0
            : weapon.pellets > 1
              ? 0.7
              : 0.22
          : 1);
      if (spread && (pellet > 0 || weapon.pellets === 1)) {
        shot.x += (Math.random() - 0.5) * spread;
        shot.y += (Math.random() - 0.5) * spread;
        shot.z += (Math.random() - 0.5) * spread;
        shot.normalize();
      }
      const wall = this.wallDistance(origin, shot, weapon.range, city);
      const target = this.target(origin, shot, wall, crowd, melee, monsters);
      if (target.index >= 0) {
        const damage =
          weapon.damage *
          (character.arsenal.slot === 3 ? Math.max(0.35, 1 - target.distance / 50) : 1) *
          (melee ? 1 : ZONE_DAMAGE[target.zone]);
        const previous = impacts.get(target.index);
        impacts.set(target.index, {
          damage: (previous?.damage ?? 0) + damage,
          x: shot.x * (melee ? 4 : 1),
          z: shot.z * (melee ? 4 : 1),
          head: !!previous?.head || (!melee && target.zone === 'head'),
        });
      }
      if (!melee && !this.lastShot)
        this.lastShot = {
          from: origin.clone(),
          to: origin.clone().addScaledVector(shot, target.distance),
        };
      if (!melee) {
        const line = this.lines[this.cursor++ % this.lines.length];
        const attr = line.mesh.geometry.attributes.position as THREE.BufferAttribute;
        attr.setXYZ(0, origin.x, origin.y, origin.z);
        attr.setXYZ(
          1,
          origin.x + shot.x * target.distance,
          origin.y + shot.y * target.distance,
          origin.z + shot.z * target.distance,
        );
        attr.needsUpdate = true;
        line.ttl = 0.075;
        line.mesh.visible = true;
      }
    }
    // Apply a shotgun volley together so a falling pose cannot hide later pellets.
    return this.land(impacts, crowd, monsters);
  }
  private readonly sweep = new THREE.Vector3();
  /**
   * A melee blow landing, at its impact frame: rays at chest height fanned across the
   * move's arc, each stopped by walls. A slash catches everyone in its arc; a thrust or
   * a punch only the nearest, straight ahead first. Returns the number of hits.
   */
  strike(
    character: Character,
    move: MeleeMove,
    power: number,
    crowd: Pedestrians,
    city: City,
    monsters?: Monsters,
  ) {
    // A boot does what a boot does, whatever is in hand.
    const weapon = move.bare ? WEAPONS[FISTS]! : character.arsenal.weapon;
    const range = weapon.range + move.reach;
    const origin = this.point.copy(character.position);
    // Out of a jump the blow comes down on people whose heads are below it.
    origin.y += move.aerial ? 0.2 : 0.95;
    const from = origin.clone();
    this.remoteIds.length = 0;
    this.lastShot = null;
    const fan = !move.sweep
      ? [0, -1, 1]
      : move.arc > 2
        ? [0, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75, 1]
        : [0, -0.5, 0.5, -1, 1];
    const impacts = new Map<number, { damage: number; x: number; z: number }>();
    const shove = move.act?.endsWith('kick') ? 8 : move.heavy ? 7 : 4;
    for (const share of fan) {
      const angle = character.angle + share * move.arc;
      const direction = this.sweep.set(-Math.sin(angle), 0, -Math.cos(angle));
      const wall = this.wallDistance(from, direction, range, city, 0);
      const target = this.target(from, direction, wall, crowd, true, monsters);
      if (target.index < 0 || impacts.has(target.index)) continue;
      impacts.set(target.index, {
        damage: weapon.damage * move.damage * power,
        x: direction.x * shove,
        z: direction.z * shove,
      });
      if (!move.sweep) break;
    }
    return this.land(impacts, crowd, monsters);
  }
  /** Deal a volley's damage to everyone it reached. */
  private land(
    impacts: Map<number, { damage: number; x: number; z: number; head?: boolean }>,
    crowd: Pedestrians,
    monsters?: Monsters,
  ) {
    let hits = 0;
    this.headshot = false;
    for (const [index, impact] of impacts) {
      if (index >= WILD_BASE) {
        const struck = this.wild?.hit(index - WILD_BASE, impact.damage, impact.x, impact.z);
        if (!struck) continue;
        this.lastHit = struck.note;
        this.headshot ||= !!impact.head;
        hits++;
        continue;
      }
      if (index >= AIR_BASE) {
        this.lastHit = this.air?.hit(index - AIR_BASE, impact.damage) ? 'DOWN' : 'HIT';
        hits++;
      } else if (index >= REMOTE_BASE) {
        const id = this.remoteIds[index - REMOTE_BASE];
        if (id) {
          this.remotes?.hit(id, impact.damage);
          this.headshot ||= !!impact.head;
          hits++;
          this.lastHit = 'HIT';
        }
      } else if (index >= AGENT_BASE) {
        const agent = this.agents?.list.find((a) => a.id === index - AGENT_BASE);
        if (agent && this.agents!.hit(agent, impact.damage, impact.x, impact.z)) {
          this.headshot ||= !!impact.head;
          hits++;
          this.lastHit = agent.mode === 'dead' ? 'DOWN' : 'HIT';
          this.onHit?.('agent', agent.mode === 'dead', agent);
        }
      } else if (index >= crowd.walkers.length) {
        const creatureIndex = index - crowd.walkers.length;
        if (monsters?.hit(creatureIndex, impact.damage)) {
          this.headshot ||= !!impact.head;
          hits++;
          const creature = monsters.creatures[creatureIndex];
          this.lastHit = creature.health <= 0 ? `+${creature.xp} XP` : 'HIT';
          this.onHit?.('creature', creature.health <= 0);
        }
      } else if (crowd.hit(index, impact.damage, impact.x, impact.z)) {
        this.headshot ||= !!impact.head;
        hits++;
        this.lastHit = crowd.walkers[index].health <= 0 ? 'DOWN' : 'HIT';
        this.onHit?.('pedestrian', crowd.walkers[index].health <= 0);
      }
    }
    if (hits) {
      this.hitMarker = 0.35;
      this.landed += hits;
    }
    return hits;
  }
  get activeRockets() {
    return this.rockets.filter((rocket) => rocket.context).length;
  }
  /** Something other than a rocket blows up: everyone near it is hurt, near or far seen. */
  blast(
    at: THREE.Vector3,
    character: Character,
    crowd: Pedestrians,
    city: City,
    monsters?: Monsters,
  ) {
    this.explode(at, character, crowd, city, monsters);
  }
  /** A blast somewhere else's game reckons the damage of. */
  flash(at: THREE.Vector3, scale = 1) {
    this.effects.explosion(at, scale);
  }
  private explode(
    center: THREE.Vector3,
    character: Character,
    crowd: Pedestrians,
    city: City,
    monsters?: Monsters,
    { power = 190, mine = true, live = true } = {},
  ) {
    this.flash(center, power > 200 ? 1.15 : 0.9);
    this.onBlast?.(center, power, mine, live);
    const damageAt = (position: THREE.Vector3) => {
      const direction = position.clone().sub(center),
        distance = direction.length();
      if (distance >= 8) return 0;
      direction.normalize();
      // Offset away from an impact surface so a wall protects its far side.
      const origin = center.clone().addScaledVector(direction, 0.06);
      if (this.wallDistance(origin, direction, Math.max(0, distance - 0.1), city) < distance - 0.15)
        return 0;
      return power * (1 - distance / 8);
    };
    // Somebody else's: their game reckons what it did to the street, this one only to the player.
    if (mine) this.hurtAll(center, damageAt, crowd, monsters);
    if (live && !this.sheltered?.())
      character.vitals.damage(
        damageAt(character.position.clone().add(new THREE.Vector3(0, 0.8, 0))) * 0.6,
        'explosion',
      );
  }
  private hurtAll(
    center: THREE.Vector3,
    damageAt: (position: THREE.Vector3) => number,
    crowd: Pedestrians,
    monsters?: Monsters,
  ) {
    crowd.walkers.forEach((walker, i) => {
      const damage = damageAt(
        new THREE.Vector3(walker.x, crowd.groundUnder(walker) + 0.9, walker.z),
      );
      if (
        damage &&
        crowd.hit(i, damage, walker.x - center.x, walker.z - center.z, false, damage / 9)
      ) {
        this.hitMarker = 0.35;
        this.landed++;
        this.lastHit = walker.health <= 0 ? 'DOWN' : 'HIT';
        this.onHit?.('pedestrian', walker.health <= 0);
      }
    });
    for (const agent of [...(this.agents?.list ?? [])]) {
      const damage = damageAt(agent.position.clone().add(new THREE.Vector3(0, 0.9, 0)));
      const away = agent.position;
      if (
        damage &&
        this.agents!.hit(agent, damage, away.x - center.x, away.z - center.z, damage / 9)
      ) {
        this.hitMarker = 0.35;
        this.landed++;
        this.lastHit = agent.mode === 'dead' ? 'DOWN' : 'HIT';
        this.onHit?.('agent', agent.mode === 'dead', agent);
      }
    }
    monsters?.creatures.forEach((creature) => {
      const damage = damageAt(creature.position.clone().add(new THREE.Vector3(0, 0.9, 0)));
      if (damage && monsters.hit(creature.id, damage)) {
        this.hitMarker = 0.4;
        this.landed++;
        this.lastHit = creature.health <= 0 ? `+${creature.xp} XP` : 'HIT';
      }
    });
  }
}
