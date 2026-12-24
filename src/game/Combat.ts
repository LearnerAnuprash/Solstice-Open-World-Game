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

/** Target indices at or above this refer to agents, by id. */
const AGENT_BASE = 1_000_000;
/** Target indices at or above this refer to other players in a multiplayer session. */
const REMOTE_BASE = 2_000_000;
/** Target indices at or above this refer to the police's aircraft. */
const AIR_BASE = 3_000_000;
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
  ): { id: string | null; distance: number };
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
  /** The police's helicopters and jets, when there are any. */
  air: AirTargets | null = null;
  private readonly remoteIds: string[] = [];
  /** The first bullet of the most recent shot, for sharing with other players. */
  lastShot: { from: THREE.Vector3; to: THREE.Vector3 } | null = null;
  /** Told about every hit the player lands, so crimes can be noticed. */
  onHit: ((kind: HitKind, killed: boolean, agent?: Agent) => void) | null = null;
  constructor(scene: THREE.Scene) {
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
    for (const line of this.lines) {
      line.ttl -= dt;
      line.mesh.visible = line.ttl > 0;
    }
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
      index = -1;
    crowd.walkers.forEach((walker, i) => {
      if (walker.health <= 0 || walker.away) return;
      if (crowd.reference && !crowd.reference.isVisible(i)) return;
      const y = terrainHeight(walker.x, walker.z) + (walker.tumble?.height ?? 0);
      const fallen = walker.down > 0;
      const radius = melee ? 0.8 : fallen ? 0.7 : 0.38;
      this.box.min.set(walker.x - radius, y + 0.1, walker.z - radius);
      this.box.max.set(walker.x + radius, y + (fallen ? 0.85 : 2.1), walker.z + radius);
      if (this.ray.intersectBox(this.box, this.point)) {
        const d = origin.distanceTo(this.point);
        if (d < distance) {
          distance = d;
          index = i;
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
        }
      }
    });
    if (this.agents) {
      const found = this.agents.raycast(this.ray, distance, melee, this.box, this.point);
      if (found.agent) {
        distance = found.distance;
        index = AGENT_BASE + found.agent.id;
      }
    }
    if (this.remotes) {
      const found = this.remotes.raycast(this.ray, distance, this.box, this.point);
      if (found.id) {
        distance = found.distance;
        let slot = this.remoteIds.indexOf(found.id);
        if (slot < 0) slot = this.remoteIds.push(found.id) - 1;
        index = REMOTE_BASE + slot;
      }
    }
    const flying = this.air?.raycast(this.ray, distance, this.box, this.point);
    if (flying) {
      distance = flying.distance;
      index = AIR_BASE + flying.id;
    }
    return { distance, index };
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
    const impacts = new Map<number, { damage: number; x: number; z: number }>();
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
          (character.arsenal.slot === 3 ? Math.max(0.35, 1 - target.distance / 50) : 1);
        const previous = impacts.get(target.index);
        impacts.set(target.index, {
          damage: (previous?.damage ?? 0) + damage,
          x: shot.x * (melee ? 4 : 1),
          z: shot.z * (melee ? 4 : 1),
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
    impacts: Map<number, { damage: number; x: number; z: number }>,
    crowd: Pedestrians,
    monsters?: Monsters,
  ) {
    let hits = 0;
    for (const [index, impact] of impacts) {
      if (index >= AIR_BASE) {
        this.lastHit = this.air?.hit(index - AIR_BASE, impact.damage) ? 'DOWN' : 'HIT';
        hits++;
      } else if (index >= REMOTE_BASE) {
        const id = this.remoteIds[index - REMOTE_BASE];
        if (id) {
          this.remotes?.hit(id, impact.damage);
          hits++;
          this.lastHit = 'HIT';
        }
      } else if (index >= AGENT_BASE) {
        const agent = this.agents?.list.find((a) => a.id === index - AGENT_BASE);
        if (agent && this.agents!.hit(agent, impact.damage, impact.x, impact.z)) {
          hits++;
          this.lastHit = agent.mode === 'dead' ? 'DOWN' : 'HIT';
          this.onHit?.('agent', agent.mode === 'dead', agent);
        }
      } else if (index >= crowd.walkers.length) {
        const creatureIndex = index - crowd.walkers.length;
        if (monsters?.hit(creatureIndex, impact.damage)) {
          hits++;
          const creature = monsters.creatures[creatureIndex];
          this.lastHit = creature.health <= 0 ? `+${creature.xp} XP` : 'HIT';
          this.onHit?.('creature', creature.health <= 0);
        }
      } else if (crowd.hit(index, impact.damage, impact.x, impact.z)) {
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
        new THREE.Vector3(walker.x, terrainHeight(walker.x, walker.z) + 0.9, walker.z),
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
