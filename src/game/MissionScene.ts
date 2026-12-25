import * as THREE from 'three';
import type { CoopState, MissionMark } from '../../shared/protocol.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import type { City } from '../world/City.js';
import { WRECK_WALLS } from '../../shared/npcs.js';
import { Escort, type Escorted } from './Escort.js';
import { taskAt } from './HandsOn.js';
import { missionProp, settle, STAYS } from './MissionProps.js';

interface Shown {
  group: THREE.Group;
  ring: THREE.Mesh;
  prop: THREE.Group | null;
  /** A gate in the air, with what it takes to keep it in sight from afar. */
  gate: ReturnType<typeof hoop> | null;
}

/** How thick a gate's hoop is close by (m), and for each meter it is away. */
const HOOP = 0.9,
  HOOP_FAR = 0.0036;
/**
 * A gate in the sky: a bright hoop on a dark edge, so that it stands out from pale haze and
 * dark hills alike. It thickens with distance (`far`), or it would be gone where it is needed.
 */
function hoop(radius: number) {
  const far = { value: 0 };
  const skin = (color: number, more: number) => {
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.far = far;
      shader.uniforms.more = { value: more };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float far;\nuniform float more;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>\ntransformed += normal * (far + more * (far + ${HOOP}));`,
        );
    };
    material.customProgramCacheKey = () => 'mission-hoop';
    return material;
  };
  const tube = new THREE.TorusGeometry(radius, HOOP, 10, 64);
  const ring = new THREE.Mesh(tube, skin(0xff9f43, 0));
  const edge = new THREE.Mesh(tube, skin(0x2a1405, 0.7));
  edge.renderOrder = 4;
  ring.renderOrder = 5;
  ring.add(edge);
  ring.frustumCulled = edge.frustumCulled = false;
  return { ring, edge, far };
}

const spot = (at: { x: number; z: number }) => `${at.x}:${at.z}`;

/**
 * What a scripted crew mission puts in the world on this player's screen: the places to
 * stand on and work at with what stands there, the gates to fly through, and whoever the
 * crew is bringing home. The server says where; this only draws it.
 */
export class MissionScene {
  private readonly shown = new Map<string, Shown>();
  /** What earlier stages of the mission left standing. */
  private readonly left = new Map<string, Shown>();
  private mission = '';
  /** The crashed airliner's walls: there only while it is. */
  private readonly hull: { enabled: boolean }[] = [];
  private guest: Escort | null = null;
  private time = 0;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly city: City,
    private readonly assets: () => ReferenceAssets | null,
  ) {}
  private floor(x: number, z: number, y?: number) {
    return this.city.groundAt(x, z, y ?? 0.6, 1.2);
  }
  private solid(y: number, there: boolean) {
    if (there && !this.hull.length)
      for (const [minX, maxX, minZ, maxZ, low] of WRECK_WALLS) {
        const rise = { minY: y - 1, maxY: y + (low ? 0.8 : 2.1) };
        const wall = { minX, maxX, minZ, maxZ, ...rise, enabled: true };
        this.hull.push(this.city.collision.track(wall));
      }
    for (const wall of this.hull) wall.enabled = there;
  }
  private make(mark: MissionMark, index: number, scenery = false): Shown {
    const group = new THREE.Group();
    const gate = mark.gate ? hoop(mark.radius) : null;
    const ring =
      gate?.ring ??
      new THREE.Mesh(
        new THREE.RingGeometry(Math.max(0.6, mark.radius - 0.35), mark.radius, 56).rotateX(
          -Math.PI / 2,
        ),
        new THREE.MeshBasicMaterial({
          color: 0xff9f43,
          transparent: true,
          opacity: 0.75,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
        }),
      );
    if (!scenery) group.add(ring);
    const prop = mark.prop ? missionProp(mark.prop, index, this.assets()) : null;
    if (prop) {
      group.add(prop);
      // The same thing, left by the stage before, is this one now.
      this.lose(spot(mark));
    }
    const y = gate ? (mark.y ?? 0) : this.floor(mark.x, mark.z, mark.y);
    group.position.set(mark.x, y, mark.z);
    if (!gate) ring.position.y = 0.12;
    this.scene.add(group);
    if (mark.prop === 'wreck') this.solid(y, true);
    return { group, ring, prop, gate };
  }
  /** How someone at `from` works at what stands on this mark, if anything does. */
  taskFor(mark: MissionMark, from: { x: number; z: number }) {
    for (const { group, prop } of this.shown.values())
      if (prop?.visible && group.position.x === mark.x && group.position.z === mark.z)
        return taskAt(prop, group.position, from);
    return null;
  }
  private drop(key: string, item: Shown) {
    this.shown.delete(key);
    item.group.removeFromParent();
    if (item.prop?.name === 'wreck') this.solid(0, false);
    item.ring.geometry.dispose();
    (item.ring.material as THREE.Material).dispose();
    (item.gate?.edge.material as THREE.Material | undefined)?.dispose();
  }
  /** The stage is over, but nobody has carried this away. */
  private leave(item: Shown) {
    const at = spot(item.group.position);
    if ([...this.shown.values()].some((o) => o.prop && spot(o.group.position) === at)) return;
    item.ring.removeFromParent();
    this.scene.add(item.group);
    this.left.set(at, item);
  }
  private lose(at: string) {
    this.left.get(at)?.group.removeFromParent();
    this.left.delete(at);
  }
  /** `carrier` is how a guest goes with whoever brings them; null while that is not known. */
  update(
    dt: number,
    coop: CoopState | null,
    eye: { x: number; z: number },
    carrier: Escorted | null,
  ) {
    this.time += dt;
    const marks = coop?.marks ?? [];
    const keep = new Set<string>();
    marks.forEach((mark, i) => {
      const key = `${coop!.id}:${coop!.phase}:${mark.x}:${mark.z}:${mark.y ?? ''}`;
      keep.add(key);
      let item = this.shown.get(key);
      if (!item) this.shown.set(key, (item = this.make(mark, i)));
      const material = item.ring.material as THREE.MeshBasicMaterial;
      if (item.gate) {
        // The next one bright, the one after faint, each facing whoever comes for it.
        item.group.rotation.y = Math.atan2(eye.x - mark.x, eye.z - mark.z);
        material.opacity = i ? 0.4 : 0.85 + Math.sin(this.time * 5) * 0.15;
        (item.gate.edge.material as THREE.Material).opacity = i ? 0.15 : 0.45;
        const away = Math.hypot(eye.x - mark.x, eye.z - mark.z);
        item.gate.far.value = Math.max(0, away * HOOP_FAR - HOOP);
        return;
      }
      material.color.setHex(mark.done ? 0x47e08a : 0xff9f43);
      material.opacity = mark.done ? 0.5 : 0.6 + Math.sin(this.time * 4) * 0.25;
      if (item.prop) settle(item.prop, !!mark.done, dt);
      // Picked up, or used up; what cannot be carried off stays.
      if (item.prop) item.prop.visible = !mark.done || STAYS.has(mark.prop!);
    });
    for (const mark of coop?.scenery ?? []) {
      const key = `${coop!.id}:${mark.x}:${mark.z}`;
      keep.add(key);
      if (!this.shown.has(key)) this.shown.set(key, this.make(mark, 0, true));
    }
    const mission = coop?.id ?? '';
    for (const [key, item] of [...this.shown])
      if (!keep.has(key)) {
        this.drop(key, item);
        if (item.prop?.visible && mission === this.mission && STAYS.has(item.prop.name as 'crate'))
          this.leave(item);
      }
    if (mission !== this.mission) for (const at of [...this.left.keys()]) this.lose(at);
    this.mission = mission;
    for (const { prop } of this.left.values()) settle(prop!, true, dt);
    this.bring(coop, carrier, dt);
  }
  /** Whoever the crew is after: bound, waiting, or with the one they trust. */
  private bring(coop: CoopState | null, carrier: Escorted | null, dt: number) {
    const now: Escorted | null = coop?.captive
      ? { held: coop.captive }
      : coop?.guest
        ? coop.loot
          ? { waits: coop.loot }
          : carrier
        : null;
    const assets = this.assets();
    if (!coop || !(coop.captive || coop.guest) || !assets) {
      this.guest?.dispose();
      this.guest = null;
      return;
    }
    // Not told where they are for a moment (someone out of sight): they stay as they were.
    if (now) (this.guest ??= new Escort(assets, this.scene, this.city)).update(dt, now);
  }
  clear() {
    for (const at of [...this.left.keys()]) this.lose(at);
    for (const [key, item] of [...this.shown]) this.drop(key, item);
    this.bring(null, null, 0);
  }
}
