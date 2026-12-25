import * as THREE from 'three';
import type { CoopState, MissionMark } from '../../shared/protocol.js';
import { UNIFORMS } from '../../shared/outfits.js';
import type { Agent, Agents } from '../entities/Agents.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { weaponModel } from '../entities/WeaponModel.js';
import type { City } from '../world/City.js';
import { flaskMesh, KROSTO_LOOKS } from './Lab.js';
import { SNIPER, WEAPONS } from './Weapons.js';

type Prop = NonNullable<MissionMark['prop']>;
/** Too big, or too well bolted down, to go when the crew is done with it. */
const STAYS = new Set<Prop>(['panel', 'machine', 'podium', 'lantern']);
const FLASKS = [0xff4f4f, 0x3fa9ff, 0x47e08a, 0xffc23d, 0xc070ff];

const steel = new THREE.MeshStandardMaterial({ color: 0x59626b, metalness: 0.7, roughness: 0.4 }),
  dark = new THREE.MeshStandardMaterial({ color: 0x1b2026, metalness: 0.3, roughness: 0.6 }),
  wood = new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.9 }),
  paper = new THREE.MeshStandardMaterial({ color: 0xf2ecdc, roughness: 0.95 }),
  orange = new THREE.MeshStandardMaterial({ color: 0xff6a1f, roughness: 0.5 }),
  red = new THREE.MeshStandardMaterial({ color: 0x8f1d24, roughness: 0.9 }),
  navy = new THREE.MeshStandardMaterial({ color: 0x1b2a4d, roughness: 0.9 }),
  gold = new THREE.MeshStandardMaterial({ color: 0xd9a93a, metalness: 0.6, roughness: 0.35 }),
  skin = new THREE.MeshStandardMaterial({
    color: 0xcfd3d4,
    metalness: 0.35,
    roughness: 0.55,
    side: THREE.DoubleSide,
  }),
  stone = new THREE.MeshStandardMaterial({ color: 0x9a968c, roughness: 0.95 }),
  slate = new THREE.MeshStandardMaterial({ color: 0x3b4346, roughness: 0.7 }),
  unlit = new THREE.MeshStandardMaterial({ color: 0xd8c9a4, roughness: 0.9 }),
  lit = new THREE.MeshStandardMaterial({
    color: 0xffb457,
    emissive: 0xff8a2a,
    emissiveIntensity: 1.6,
  }),
  glow = new THREE.MeshStandardMaterial({
    color: 0x47e08a,
    emissive: 0x47e08a,
    emissiveIntensity: 0.45,
  });
const box = (
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x = 0,
  y = h / 2,
  z = 0,
) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
};
const drum = (r: number, h: number, material: THREE.Material, x: number, y: number, z: number) => {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 18), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
};

/** What stands at a mark, built from simple parts. */
function build(prop: Prop, index: number, assets: ReferenceAssets | null) {
  const group = new THREE.Group();
  const crate = () => {
    group.add(box(0.9, 0.7, 0.9, wood));
    for (const y of [0.09, 0.61]) group.add(box(0.96, 0.1, 0.96, dark, 0, y));
  };
  switch (prop) {
    case 'crate':
      crate();
      break;
    case 'case':
    case 'papers':
      group.add(box(0.62, 0.44, 0.18, dark), box(0.2, 0.05, 0.05, steel, 0, 0.47));
      if (prop === 'papers') group.add(box(0.3, 0.02, 0.42, paper, 0.55, 0.01));
      break;
    case 'rifle': {
      crate();
      const gun = weaponModel(WEAPONS[SNIPER]!, assets);
      gun.position.set(0, 0.78, 0.25);
      gun.rotation.z = Math.PI / 2;
      group.add(gun);
      break;
    }
    case 'flask': {
      group.add(box(0.7, 0.8, 0.5, steel));
      const flask = flaskMesh('round', FLASKS[index % FLASKS.length]!);
      flask.scale.setScalar(2.6);
      flask.position.y = 0.8;
      group.add(flask);
      break;
    }
    case 'panel':
      group.add(box(1.1, 1.7, 0.5, steel), box(0.86, 0.5, 0.04, dark, 0, 1.25, 0.27));
      for (let i = 0; i < 6; i++)
        group.add(box(0.08, 0.08, 0.03, i % 3 ? glow : orange, -0.3 + i * 0.12, 0.8, 0.27));
      break;
    case 'lantern': {
      // A stone garden lantern: foot, post, lamp house with paper windows, and a tiled cap.
      group.add(box(0.72, 0.16, 0.72, stone), drum(0.15, 0.85, stone, 0, 0.58, 0));
      group.add(box(0.62, 0.12, 0.62, stone, 0, 1.06));
      for (const x of [-0.21, 0.21])
        for (const z of [-0.21, 0.21]) group.add(box(0.07, 0.42, 0.07, stone, x, 1.33, z));
      const flame = box(0.36, 0.4, 0.36, unlit, 0, 1.33);
      flame.name = 'flame';
      group.add(flame);
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.62, 0.3, 4, 1).rotateY(Math.PI / 4),
        slate,
      );
      cap.position.y = 1.69;
      cap.castShadow = true;
      group.add(cap, drum(0.07, 0.16, stone, 0, 1.9, 0));
      break;
    }
    case 'podium': {
      // A carpet, a lectern with its seal, and a row of the republic's banners behind.
      group.add(box(15, 0.05, 6, red));
      group.add(
        box(0.8, 1.15, 0.5, wood, 0, undefined, 3.2),
        box(0.96, 0.07, 0.62, dark, 0, 1.18, 3.2),
      );
      group.add(box(0.4, 0.4, 0.03, gold, 0, 0.75, 3.46));
      for (const x of [-0.12, 0.12]) group.add(drum(0.012, 0.35, dark, x, 1.38, 3.2));
      for (let i = 0; i < 6; i++) {
        const x = -6.5 + i * 2.6;
        group.add(drum(0.05, 4.6, steel, x, 2.3, -3.4), drum(0.09, 0.09, gold, x, 4.64, -3.4));
        group.add(box(1.5, 2.7, 0.04, i % 2 ? navy : red, x + 0.8, 3.1, -3.4));
        group.add(box(1.5, 0.34, 0.05, gold, x + 0.8, 3.1, -3.4));
      }
      break;
    }
    case 'wreck': {
      // A small airliner in three pieces, with a wing torn off and scorched ground under it.
      const scorch = drum(11, 0.04, dark, 0, 0.05, 0);
      scorch.scale.z = 0.55;
      scorch.castShadow = false;
      group.add(scorch);
      const tube = (length: number, x: number, z: number, yaw: number, roll: number) => {
        const hull = new THREE.Group();
        const shell = new THREE.Mesh(
          new THREE.CylinderGeometry(1.25, 1.25, length, 24, 1, true),
          skin,
        );
        shell.rotation.z = Math.PI / 2;
        shell.castShadow = true;
        hull.add(shell);
        for (let i = 1; i < length; i += 1.1)
          for (const side of [-1, 1])
            hull.add(box(0.36, 0.42, 0.05, dark, i - length / 2, 0.2, side * 1.23));
        for (const side of [-1, 1]) hull.add(box(length, 0.16, 0.05, navy, 0, -0.15, side * 1.24));
        hull.position.set(x, 0.85, z);
        hull.rotation.set(roll, yaw, 0.05);
        group.add(hull);
        return hull;
      };
      const front = tube(5, -9, 0, 0.35, 0.3);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(1.25, 24, 16), skin);
      nose.scale.x = 1.5;
      nose.position.x = -2.5;
      nose.castShadow = true;
      front.add(nose, box(0.5, 0.45, 1.7, dark, -3.35, 0.35));
      tube(7, 0, 1.5, -0.15, -0.2);
      const tail = tube(5, 10, -2, 0.5, 0.45);
      const fin = box(1.8, 3, 0.14, navy, 1.7, 1, 0);
      fin.rotation.z = -0.35;
      tail.add(fin, box(1.3, 0.12, 5, skin, 1.9, 0.5));
      const wing = box(2, 0.22, 9, skin, 2, 0.35, 8);
      wing.rotation.set(0.05, 0.5, 0.12);
      const engine = drum(0.55, 1.9, steel, -4.5, 0.55, 6);
      engine.rotation.z = Math.PI / 2;
      group.add(wing, engine);
      for (let i = 0; i < 16; i++) {
        const angle = i * 2.4,
          far = 4 + ((i * 7) % 9);
        const scrap = box(0.3 + (i % 4) * 0.22, 0.06, 0.4, i % 3 ? skin : steel);
        scrap.position.set(Math.cos(angle) * far, 0.12, Math.sin(angle) * far * 0.7);
        scrap.rotation.set(0.2, angle, 0.15);
        group.add(scrap);
      }
      break;
    }
    case 'recorder':
      group.add(box(0.75, 0.3, 0.4, orange), drum(0.14, 0.34, orange, 0.5, 0.17, 0));
      group.add(box(0.76, 0.05, 0.41, paper, 0, 0.17));
      break;
    case 'machine': {
      group.add(box(2.4, 0.3, 1.6, dark));
      for (const x of [-0.7, 0.7]) {
        group.add(drum(0.42, 1.5, steel, x, 1.05, 0), drum(0.3, 0.9, glow, x, 1.05, 0.16));
      }
      group.add(box(0.7, 0.9, 0.5, steel, 0, 0.75, 0.3), box(0.5, 0.3, 0.03, glow, 0, 0.95, 0.56));
      group.add(drum(0.05, 1.7, steel, 0, 1.6, -0.4), drum(0.16, 0.06, orange, 0, 2.45, -0.4));
      break;
    }
  }
  return group;
}

interface Shown {
  group: THREE.Group;
  ring: THREE.Mesh;
  prop: THREE.Group | null;
  gate: boolean;
}

/**
 * What a scripted crew mission puts in the world on this player's screen: the places to
 * stand on and work at with what stands there, the gates to fly through, and whoever the
 * crew is bringing home. The server says where; this only draws it.
 */
export class MissionScene {
  private readonly shown = new Map<string, Shown>();
  private guest: Agent | null = null;
  private time = 0;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly city: City,
    private readonly agents: Agents,
    private readonly assets: () => ReferenceAssets | null,
  ) {}
  private floor(x: number, z: number, y?: number) {
    return this.city.groundAt(x, z, y ?? 0.6, 1.2);
  }
  private make(mark: MissionMark, index: number, scenery = false): Shown {
    const group = new THREE.Group();
    const gate = !!mark.gate;
    const ring = new THREE.Mesh(
      gate
        ? new THREE.TorusGeometry(mark.radius, 0.9, 10, 48)
        : new THREE.RingGeometry(Math.max(0.6, mark.radius - 0.35), mark.radius, 56).rotateX(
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
    const prop = mark.prop ? build(mark.prop, index, this.assets()) : null;
    if (prop) group.add(prop);
    const y = gate ? (mark.y ?? 0) : this.floor(mark.x, mark.z, mark.y);
    group.position.set(mark.x, y, mark.z);
    if (!gate) ring.position.y = 0.12;
    this.scene.add(group);
    return { group, ring, prop, gate };
  }
  private drop(key: string, item: Shown) {
    this.shown.delete(key);
    item.group.removeFromParent();
    item.ring.geometry.dispose();
    (item.ring.material as THREE.Material).dispose();
  }
  /** `carrier` is where whoever has the loot, or the guest, is; null when in a car. */
  update(
    dt: number,
    coop: CoopState | null,
    eye: { x: number; z: number },
    carrier: { x: number; z: number; angle: number } | null,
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
        material.opacity = i ? 0.25 : 0.7 + Math.sin(this.time * 5) * 0.2;
        return;
      }
      material.color.setHex(mark.done ? 0x47e08a : 0xff9f43);
      material.opacity = mark.done ? 0.5 : 0.6 + Math.sin(this.time * 4) * 0.25;
      const flame = item.prop?.getObjectByName('flame') as THREE.Mesh | undefined;
      if (flame) flame.material = mark.done ? lit : unlit;
      // Picked up, or used up; what cannot be carried off stays.
      if (item.prop) item.prop.visible = !mark.done || STAYS.has(mark.prop!);
    });
    for (const mark of coop?.scenery ?? []) {
      const key = `${coop!.id}:${mark.x}:${mark.z}`;
      keep.add(key);
      if (!this.shown.has(key)) this.shown.set(key, this.make(mark, 0, true));
    }
    for (const [key, item] of [...this.shown]) if (!keep.has(key)) this.drop(key, item);
    this.bring(coop, carrier);
  }
  /** Whoever the crew is bringing home: waiting, or a step behind the one they trust. */
  private bring(coop: CoopState | null, carrier: { x: number; z: number; angle: number } | null) {
    const at = coop?.guest ? (coop.loot ? { ...coop.loot, angle: 0 } : carrier) : null;
    if (!at) {
      if (this.guest) this.agents.remove(this.guest);
      this.guest = null;
      return;
    }
    const waiting = !!coop!.loot;
    const x = waiting ? at.x : at.x + Math.sin(at.angle) * 1.3,
      z = waiting ? at.z : at.z + Math.cos(at.angle) * 1.3;
    if (!this.guest) {
      this.guest = this.agents.spawn({
        role: 'banker',
        name: coop!.guest!.toUpperCase(),
        x,
        y: this.floor(x, z),
        z,
        angle: at.angle,
        armed: false,
        appearance: KROSTO_LOOKS,
        outfit: UNIFORMS.doctor,
        tag: 'guest',
        link: { x, z, angle: at.angle, speed: 0, hit: () => {} },
      });
    }
    const { link, position } = this.guest;
    const gap = Math.hypot(x - position.x, z - position.z);
    Object.assign(link!, { x, z, angle: at.angle, speed: Math.min(8, gap * 5) });
    this.guest.mode = waiting ? 'cower' : 'idle';
  }
  clear() {
    for (const [key, item] of [...this.shown]) this.drop(key, item);
    this.bring(null, null);
  }
}
