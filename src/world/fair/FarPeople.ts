import * as THREE from 'three';
import type { ReferenceAssets } from '../../assets/ReferenceAssets.js';
import { crowdAppearance } from '../../core/Appearance.js';
import { OUTFITS, outfitById, type OutfitStyle } from '../../../shared/outfits.js';
import { Avatar } from '../../entities/Avatar.js';
import { geometryOf, reduce, trianglesOf, type Triangle } from '../../rendering/FarCars.js';

/** How many different visitors there are; near and far, the same one looks the same. */
const VISITORS = 14;
/** Festival best, dyed for the day, and a few in what they wear anywhere. */
const shirt = (tint: number, peasant: 1 | 2 | 3 = 1): OutfitStyle => ({
  parts: OUTFITS[0]!.parts,
  peasant,
  tint,
});
const BEST: readonly OutfitStyle[] = [
  shirt(0xe0483a),
  shirt(0xf2b844),
  shirt(0xffffff, 3),
  shirt(0x58b890),
  shirt(0xffffff),
  shirt(0xe88aa8),
  outfitById('desert')!,
  shirt(0x5a8fd8),
  shirt(0xd8503c),
  shirt(0xb58ad4),
  shirt(0xffffff, 2),
  shirt(0xf0c060),
  outfitById('wanderer')!,
  shirt(0x70c4c8),
];
export const visitor = (look: number) => crowdAppearance(look % VISITORS);
export const festive = (look: number) => BEST[look % VISITORS]!;
const LOOKS = Array.from({ length: VISITORS }, (_, i) => i);
/** Pictures of a walk, one after the other. */
export const STEPS = 6;
export type Stance = 'stand' | 'sit' | 'cheer' | 'carry' | 'talk' | `walk${number}`;
const STANCES: readonly Stance[] = [
  'stand',
  'carry',
  'talk',
  'cheer',
  'sit',
  ...Array.from({ length: STEPS }, (_, i) => `walk${i}` as const),
];
/** Triangles for someone near the detailed crowd, and for someone well behind it. */
const NEAR = 1200,
  FAR = 320;
/** Nearer than this they have the better shape, m. */
const CLOSE = 38;
const color = new THREE.Color();

/** The shape with its colors run together at the corners, so no triangle stands out. */
function blended(triangles: readonly Triangle[]) {
  const around = new Map<string, [number, number, number, number]>();
  const key = (c: { x: number; y: number; z: number }) =>
    `${c.x.toFixed(3)},${c.y.toFixed(3)},${c.z.toFixed(3)}`;
  for (const { corners, color: own } of triangles)
    for (const corner of corners) {
      const k = key(corner);
      const sum = around.get(k) ?? [0, 0, 0, 0];
      own.forEach((v, i) => (sum[i] = sum[i]! + v));
      sum[3]++;
      around.set(k, sum);
    }
  const geometry = geometryOf(triangles);
  const colors = geometry.getAttribute('color');
  triangles.forEach(({ corners, color: own }, t) =>
    corners.forEach((corner, i) => {
      const sum = around.get(key(corner))!;
      const [r, g, b] = own.map((v, k) => v * 0.15 + (sum[k]! / sum[3]) * 0.85);
      colors.setXYZ(t * 3 + i, r!, g!, b!);
    }),
  );
  return geometry;
}

/**
 * Everyone at the fair who is not near enough for a skeleton: real people in real clothes,
 * baked while loading in a handful of stances, and all of them together one draw call.
 */
export class FarPeople {
  private mesh: THREE.BatchedMesh | null = null;
  private readonly shapes = new Map<string, [number, number]>();
  private readonly ids: number[] = [];
  private readonly worn: number[] = [];
  private readonly tinted: number[] = [];
  private used = 0;
  private shown = 0;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly capacity: number,
  ) {}
  get ready() {
    return !!this.mesh;
  }
  prepare(
    assets: ReferenceAssets,
    /** What those who work at each place wear. */
    staff: readonly OutfitStyle[],
    raise: (avatar: Avatar, stance: Stance) => void,
  ) {
    if (this.mesh) return;
    const baked: [string, THREE.BufferGeometry, THREE.BufferGeometry][] = [];
    let corners = 0;
    const working = staff.flatMap((_, i) => [-1 - i * 2, -2 - i * 2]);
    for (const look of [...LOOKS, ...working]) {
      const avatar = new Avatar(assets, crowdAppearance(look < 0 ? -look : look), null);
      avatar.setOutfit(look < 0 ? staff[(-1 - look) >> 1]! : festive(look));
      avatar.setPlain(true);
      const stride = avatar.animator?.clips.get('Walk_Loop')?.duration ?? 1;
      for (const stance of STANCES) {
        const step = stance.startsWith('walk') ? Number(stance.slice(4)) : -1;
        const sits = stance === 'sit';
        avatar.root.position.set(0, 0, 0);
        avatar.pose(
          0,
          step < 0 ? 0 : WALK,
          false,
          0,
          false,
          // Long enough to have left the last stance behind; then a sixth of a stride at a time.
          step > 0 ? stride / STEPS : stride * 4,
          step < 0 ? { clip: sits ? 'Sitting_Idle_Loop' : 'Idle_Loop' } : {},
        );
        avatar.root.updateMatrixWorld(true);
        raise(avatar, stance);
        avatar.root.updateMatrixWorld(true);
        const triangles = trianglesOf(avatar.root, false, true);
        const shape = reduce(triangles, NEAR, 0.016);
        const near = blended(shape),
          far = blended(reduce(shape, FAR, 0.045));
        for (const g of [near, far]) g.deleteAttribute('finish');
        corners += near.attributes.position!.count + far.attributes.position!.count;
        baked.push([`${look}/${stance}`, near, far]);
      }
    }
    const mesh = new THREE.BatchedMesh(
      this.capacity,
      corners,
      0,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }),
    );
    mesh.name = 'Fair people';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.sortObjects = false;
    for (const [key, near, far] of baked) {
      this.shapes.set(key, [mesh.addGeometry(near), mesh.addGeometry(far)]);
      near.dispose();
      far.dispose();
    }
    for (let i = 0; i < this.capacity; i++) {
      const id = mesh.addInstance(0);
      mesh.setColorAt(id, color.setHex(0xffffff));
      mesh.setVisibleAt(id, false);
      this.ids.push(id);
      this.worn.push(0);
      this.tinted.push(-1);
    }
    this.mesh = mesh;
    this.scene.add(mesh);
  }
  /** From here on: those at the place whose middle this is. */
  begin(origin: THREE.Vector3) {
    this.used = 0;
    this.mesh?.position.copy(origin);
  }
  /** `staff`: which place's uniform, or −1 for a visitor. */
  add(look: number, staff: number, stance: Stance, matrix: THREE.Matrix4, distance: number) {
    const { mesh } = this;
    if (!mesh || this.used >= this.capacity) return;
    const at = this.used++,
      id = this.ids[at]!;
    const wear = staff >= 0 ? -1 - staff * 2 - (look % 2) : look % VISITORS;
    const shape = this.shapes.get(`${wear}/${stance}`)![distance < CLOSE ? 0 : 1];
    if (this.worn[at] !== shape) mesh.setGeometryIdAt(id, (this.worn[at] = shape));
    if (this.tinted[at] !== look) {
      this.tinted[at] = look;
      // No two in quite the same shade of the same clothes.
      const k = (n: number) => 0.8 + ((look * n) % 17) * 0.024;
      mesh.setColorAt(id, color.setRGB(k(5), k(7), k(11)));
    }
    mesh.setMatrixAt(id, matrix);
  }
  end() {
    const { mesh } = this;
    if (!mesh) return;
    for (let i = this.shown; i < this.used; i++) mesh.setVisibleAt(this.ids[i]!, true);
    for (let i = this.used; i < this.shown; i++) mesh.setVisibleAt(this.ids[i]!, false);
    this.shown = this.used;
    mesh.visible = this.used > 0;
  }
  hide() {
    if (this.mesh) this.mesh.visible = false;
  }
}
/** The speed at which the walk plays at its own pace, m/s. */
const WALK = 1.9;
