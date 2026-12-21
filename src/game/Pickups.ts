import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { weaponModel, releaseWeapon } from '../entities/WeaponModel.js';
import { DROPPED_ROUNDS, type Drop } from '../../shared/protocol.js';
import { WEAPONS } from './Weapons.js';

export { DROPPED_ROUNDS };
/** The pistol's slot in WEAPONS: the gun people on the street carry. */
export const PISTOL = 1;
/** How close the player has to walk to pick something up (m). */
const REACH = 1.25;
/** Seconds a drop lies there, and how many may lie about, when this game runs them. */
const LIFE = 120,
  MOST = 40;

interface Item {
  drop: Drop;
  mesh: THREE.Group;
  gun: THREE.Group | null;
  age: number;
  /** Seconds before asking the server for it again. */
  asked: number;
}

/**
 * Cash and pistols dropped by the dead, lying where they fell until someone walks over them.
 * Online the server hands them out, so what one player takes is gone for everyone.
 */
export class Pickups {
  private readonly items = new Map<number, Item>();
  private assets: ReferenceAssets | null = null;
  private nextId = -1;
  private time = 0;
  private readonly notes: THREE.BufferGeometry;
  private readonly paper = new THREE.MeshStandardMaterial({ color: 0x7fae6e, roughness: 0.85 });
  private readonly ring = new THREE.RingGeometry(0.3, 0.38, 28).rotateX(-Math.PI / 2);
  private readonly glow = {
    cash: this.marker(0x9ff0a0),
    gun: this.marker(0xffd98a),
  };
  constructor(
    private readonly scene: THREE.Scene,
    private readonly ground: (x: number, z: number, y: number) => number,
    /** The player walks over something: true if they took it (or asked the server to). */
    private readonly take: (drop: Drop) => boolean,
  ) {
    // A few loose notes, fanned as they fell.
    const sheets = [0, 1, 2, 3].map((k) =>
      new THREE.BoxGeometry(0.17, 0.006, 0.075)
        .rotateY(k * 0.75 + 0.2)
        .translate(Math.cos(k * 1.9) * 0.07, 0.012 + k * 0.007, Math.sin(k * 1.9) * 0.06),
    );
    this.notes = mergeGeometries(sheets)!;
  }
  private marker(color: number) {
    return new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }
  useReference(assets: ReferenceAssets) {
    this.assets = assets;
  }
  /** Something on the ground, from the server. */
  add(drop: Drop) {
    if (this.items.has(drop.id)) return;
    const mesh = new THREE.Group();
    let gun: THREE.Group | null = null;
    if (drop.kind === 'gun') {
      gun = new THREE.Group();
      gun.add(weaponModel(WEAPONS[PISTOL], this.assets));
      // On its side.
      gun.rotation.set(0, (drop.id * 2.4) % 6.28, Math.PI / 2);
      gun.position.y = 0.05;
      mesh.add(gun);
    } else {
      const cash = new THREE.Mesh(this.notes, this.paper);
      cash.rotation.y = (drop.id * 1.7) % 6.28;
      cash.receiveShadow = true;
      mesh.add(cash);
    }
    const halo = new THREE.Mesh(this.ring, this.glow[drop.kind]);
    halo.position.y = 0.02;
    mesh.add(halo);
    mesh.position.set(drop.x, this.ground(drop.x, drop.z, drop.y + 0.6) + 0.015, drop.z);
    this.scene.add(mesh);
    this.items.set(drop.id, { drop, mesh, gun, age: 0, asked: 0 });
  }
  /** Something dropped in this game alone (solo play). */
  drop(kind: Drop['kind'], x: number, y: number, z: number, amount: number) {
    this.add({ id: this.nextId--, kind, x, y, z, amount });
    if (this.items.size > MOST) this.remove(this.items.keys().next().value!);
  }
  /** Taken, or gone after lying there long enough. */
  remove(id: number) {
    const item = this.items.get(id);
    if (!item) return null;
    this.items.delete(id);
    if (item.gun) releaseWeapon(item.gun);
    item.mesh.removeFromParent();
    return item.drop;
  }
  clear() {
    for (const id of [...this.items.keys()]) this.remove(id);
  }
  /** `player`: where the player stands, or null while they cannot pick anything up. */
  update(dt: number, player: THREE.Vector3 | null) {
    this.time += dt;
    const pulse = 0.28 + 0.16 * Math.sin(this.time * 4);
    this.glow.cash.opacity = this.glow.gun.opacity = pulse;
    for (const [id, item] of this.items) {
      item.age += dt;
      item.asked = Math.max(0, item.asked - dt);
      if (id < 0 && item.age > LIFE) {
        this.remove(id);
        continue;
      }
      // Let it land, and be seen, before it can be taken.
      if (!player || item.age < 1 || item.asked) continue;
      const { x, y, z } = item.mesh.position;
      if (Math.hypot(player.x - x, player.z - z) > REACH || Math.abs(player.y - y) > 1.4) continue;
      item.asked = 1;
      if (this.take(item.drop) && id < 0) this.remove(id);
    }
  }
  get list() {
    return [...this.items.values()].map((item) => item.drop);
  }
}
