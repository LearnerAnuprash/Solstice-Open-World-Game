import * as THREE from 'three';
import { shadowOnly, type ShadowCaster, type DetailChunk } from './StaticBatch.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from '../core/math.js';

/**
 * Procedural trees built like game foliage: tapered bark limbs with photographed bark,
 * and alpha-cut leaf cards whose normals point out of the crown so light wraps around it.
 * Each species has several variants; every placement is an instance, so thousands of
 * trees cost a few dozen draw calls.
 */
export type Species = 'broadleaf' | 'conifer' | 'palm' | 'shrub' | 'cactus';
const VARIANTS = 3;
/** Side of the cells the far ranges' trees are drawn in. */
const FAR = 800;

/** A piece of wood someone could hold on to: a tapered cylinder, in the tree's own frame. */
export interface Limb {
  from: THREE.Vector3;
  to: THREE.Vector3;
  r0: number;
  r1: number;
  /** The limb it grows from; -1 for the trunk. */
  parent: number;
  /** Part of the trunk, climbed around; a branch is climbed along its top. */
  trunk: boolean;
}
interface Template {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry | null;
  limbs: Limb[];
}
interface Placement {
  x: number;
  y: number;
  z: number;
  scale: number;
  angle: number;
  variant: number;
  /** Trees in the same region share one instanced mesh, so a region out of view is skipped. */
  region: number;
}
/** A limb placed in the world, with what a climber needs to follow it. */
export interface TreeLimb extends Limb {
  /** Unit direction from `from` to `to`. */
  axis: THREE.Vector3;
  length: number;
  children: number[];
}
/** One planted tree, with its wood in world space. */
export interface Tree {
  species: Species;
  x: number;
  y: number;
  z: number;
  scale: number;
  limbs: TreeLimb[];
}

/** A tapered cylinder between two points. */
function limb(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, sides = 7) {
  const length = from.distanceTo(to);
  const geometry = new THREE.CylinderGeometry(r1, r0, length, sides, 1, true);
  geometry.translate(0, length / 2, 0);
  const direction = to.clone().sub(from).normalize();
  geometry.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction),
  );
  geometry.translate(from.x, from.y, from.z);
  // Bark repeats about every 1.5 m along a limb.
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * Math.max(1, r0 * 6), uv.getY(i) * (length / 1.5));
  return geometry.toNonIndexed();
}

/** Shade foliage as one rounded mass: normals point away from the crown center. */
function crownNormals(
  geometry: THREE.BufferGeometry,
  crown: THREE.Vector3,
  lift = 0.4,
  squash = 0.6,
) {
  const position = geometry.attributes.position,
    normal = geometry.attributes.normal;
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    n.set(
      position.getX(i) - crown.x,
      (position.getY(i) - crown.y) * squash + lift,
      position.getZ(i) - crown.z,
    ).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}
/** A leaf card centered at `center` with the given orientation. */
function card(center: THREE.Vector3, size: number, rotation: THREE.Euler, crown: THREE.Vector3) {
  const geometry = new THREE.PlaneGeometry(size, size);
  geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(rotation));
  geometry.translate(center.x, center.y, center.z);
  return crownNormals(geometry, crown).toNonIndexed();
}
/**
 * A drooping blade (frond or branch spray) whose base sits at `base`, pointing outward
 * at heading `angle`, raised by `tilt` radians above horizontal.
 */
function blade(
  base: THREE.Vector3,
  angle: number,
  width: number,
  length: number,
  droop: number,
  tilt: number,
  crown: THREE.Vector3,
) {
  const geometry = new THREE.PlaneGeometry(width, length, 1, 4);
  geometry.translate(0, length / 2, 0);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const t = position.getY(i) / length;
    position.setZ(i, -droop * t * t);
  }
  geometry.rotateX(-Math.PI / 2 + tilt);
  geometry.rotateY(-angle - Math.PI / 2);
  geometry.translate(base.x, base.y, base.z);
  return crownNormals(geometry, crown, 0.6, 0.5).toNonIndexed();
}

function broadleaf(seed: number): Template {
  const rng = seededRandom(seed);
  const wood: THREE.BufferGeometry[] = [],
    leaves: THREE.BufferGeometry[] = [];
  const height = 9 + rng() * 2.5,
    trunkTop = new THREE.Vector3((rng() - 0.5) * 0.6, height * 0.42, (rng() - 0.5) * 0.6);
  const limbs: Limb[] = [
    {
      from: new THREE.Vector3(0, -0.3, 0),
      to: trunkTop,
      r0: 0.38,
      r1: 0.27,
      parent: -1,
      trunk: true,
    },
  ];
  wood.push(limb(new THREE.Vector3(0, -0.3, 0), trunkTop, 0.38, 0.27));
  const crown = new THREE.Vector3(trunkTop.x, height * 0.68, trunkTop.z);
  const branches = 5 + Math.floor(rng() * 2);
  for (let b = 0; b < branches; b++) {
    const a = (b / branches) * Math.PI * 2 + rng() * 0.6;
    const reach = 2.4 + rng() * 1.6,
      lift = 2.2 + rng() * 2.4;
    const end = trunkTop
      .clone()
      .add(new THREE.Vector3(Math.cos(a) * reach, lift, Math.sin(a) * reach));
    const base = trunkTop.clone().add(new THREE.Vector3(0, -0.4 + rng() * 0.6, 0));
    wood.push(limb(base, end, 0.2, 0.07, 5));
    limbs.push({ from: base, to: end, r0: 0.2, r1: 0.07, parent: 0, trunk: false });
    for (let c = 0; c < 4; c++) {
      const center = end
        .clone()
        .add(new THREE.Vector3((rng() - 0.5) * 2.6, (rng() - 0.3) * 2, (rng() - 0.5) * 2.6));
      leaves.push(
        card(
          center,
          3 + rng() * 1.4,
          new THREE.Euler(rng() * 1.2 - 0.6, rng() * Math.PI, rng() * 0.6),
          crown,
        ),
      );
    }
  }
  // Fill the crown center and top so it reads as one mass from below and afar.
  for (let c = 0; c < 9; c++) {
    const a = rng() * Math.PI * 2,
      r = rng() * 2.2;
    const center = crown
      .clone()
      .add(new THREE.Vector3(Math.cos(a) * r, (rng() - 0.2) * 2.6, Math.sin(a) * r));
    leaves.push(
      card(
        center,
        3.6 + rng() * 1.2,
        new THREE.Euler(rng() * 1.4 - 0.7, rng() * Math.PI, 0),
        crown,
      ),
    );
  }
  return { wood: mergeGeometries(wood)!, leaves: mergeGeometries(leaves)!, limbs };
}

function conifer(seed: number): Template {
  const rng = seededRandom(seed);
  const wood: THREE.BufferGeometry[] = [],
    leaves: THREE.BufferGeometry[] = [];
  const height = 15 + rng() * 5;
  wood.push(limb(new THREE.Vector3(0, -0.3, 0), new THREE.Vector3(0, height, 0), 0.42, 0.05, 7));
  // The whorls are needles on twigs: the trunk is what holds a climber.
  const limbs: Limb[] = [
    {
      from: new THREE.Vector3(0, -0.3, 0),
      to: new THREE.Vector3(0, height, 0),
      r0: 0.42,
      r1: 0.05,
      parent: -1,
      trunk: true,
    },
  ];
  const crown = new THREE.Vector3(0, height * 0.55, 0);
  const whorls = 9;
  for (let w = 0; w < whorls; w++) {
    const t = w / whorls,
      y = height * (0.22 + t * 0.72),
      radius = (1 - t) * 3.8 + 0.6;
    const count = 6 - Math.floor(t * 3);
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + w * 0.7 + rng() * 0.4;
      leaves.push(
        blade(
          new THREE.Vector3(0, y, 0),
          a,
          radius * 0.95,
          radius * 1.15,
          radius * 0.4,
          0.22,
          crown,
        ),
      );
    }
  }
  for (let k = 0; k < 2; k++)
    leaves.push(
      card(
        new THREE.Vector3(0, height - 0.8, 0),
        2.4,
        new THREE.Euler(0, (k * Math.PI) / 2, 0),
        crown,
      ),
    );
  return { wood: mergeGeometries(wood)!, leaves: mergeGeometries(leaves)!, limbs };
}

function palm(seed: number): Template {
  const rng = seededRandom(seed);
  const wood: THREE.BufferGeometry[] = [],
    leaves: THREE.BufferGeometry[] = [];
  const height = 10 + rng() * 3,
    lean = 0.6 + rng() * 0.9;
  let previous = new THREE.Vector3(0, -0.3, 0);
  const segments = 6;
  const limbs: Limb[] = [];
  for (let s = 1; s <= segments; s++) {
    const t = s / segments;
    const point = new THREE.Vector3(Math.sin(t * 1.4) * lean, t * height, 0);
    const r0 = 0.3 - t * 0.08,
      r1 = 0.3 - (t + 1 / segments) * 0.08;
    wood.push(limb(previous, point, r0, r1, 8));
    limbs.push({ from: previous, to: point, r0, r1, parent: s - 2, trunk: true });
    previous = point;
  }
  const top = previous;
  const crown = top.clone().add(new THREE.Vector3(0, -1.5, 0));
  const fronds = 11;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rng() * 0.3;
    leaves.push(blade(top, a, 1.9, 4.6 + rng() * 1.4, 2.2, 0.5 + rng() * 0.35, crown));
  }
  return { wood: mergeGeometries(wood)!, leaves: mergeGeometries(leaves)!, limbs };
}

function shrub(seed: number): Template {
  const rng = seededRandom(seed);
  const leaves: THREE.BufferGeometry[] = [];
  const crown = new THREE.Vector3(0, 0.3, 0);
  for (let c = 0; c < 7; c++) {
    const a = rng() * Math.PI * 2,
      r = rng() * 0.6;
    leaves.push(
      card(
        new THREE.Vector3(Math.cos(a) * r, 0.75 + rng() * 0.3, Math.sin(a) * r),
        1.6 + rng() * 0.5,
        new THREE.Euler(rng() * 0.6 - 0.3, rng() * Math.PI, 0),
        crown,
      ),
    );
  }
  const stub = limb(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0, 0.4, 0), 0.06, 0.04, 4);
  return { wood: stub, leaves: mergeGeometries(leaves)!, limbs: [] };
}

/** A saguaro: ribbed column with arms. */
function cactus(seed: number): Template {
  const rng = seededRandom(seed);
  const parts: THREE.BufferGeometry[] = [];
  const height = 4 + rng() * 3;
  const column = (from: THREE.Vector3, to: THREE.Vector3, r: number) => {
    const g = limb(from, to, r, r * 0.92, 12);
    parts.push(g);
    const cap = new THREE.SphereGeometry(
      r * 0.92,
      12,
      6,
      0,
      Math.PI * 2,
      0,
      Math.PI / 2,
    ).toNonIndexed();
    cap.translate(to.x, to.y, to.z);
    parts.push(cap);
  };
  column(new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(0, height, 0), 0.34);
  // Spines and all: found by a climber only to be refused.
  const limbs: Limb[] = [
    {
      from: new THREE.Vector3(0, -0.2, 0),
      to: new THREE.Vector3(0, height, 0),
      r0: 0.34,
      r1: 0.31,
      parent: -1,
      trunk: true,
    },
  ];
  const arms = 1 + Math.floor(rng() * 3);
  for (let a = 0; a < arms; a++) {
    const angle = rng() * Math.PI * 2,
      y = height * (0.35 + rng() * 0.3);
    const out = new THREE.Vector3(Math.cos(angle) * 0.9, y + 0.25, Math.sin(angle) * 0.9);
    parts.push(limb(new THREE.Vector3(0, y, 0), out, 0.22, 0.22, 10));
    column(out, out.clone().add(new THREE.Vector3(0, 1.2 + rng() * 1.4, 0)), 0.22);
  }
  return { wood: mergeGeometries(parts)!, leaves: null, limbs };
}

const BUILDERS: Record<Species, (seed: number) => Template> = {
  broadleaf,
  conifer,
  palm,
  shrub,
  cactus,
};

/** Trunk collision radius per unit scale. */
export const TRUNK_RADIUS: Record<Species, number> = {
  broadleaf: 0.45,
  conifer: 0.45,
  palm: 0.32,
  shrub: 0,
  cactus: 0.4,
};

/**
 * Dithered away instead of drawn: leaf fragments within a couple of meters of the lens, and
 * those near the line of sight to `revealFocus` (both in view space).
 */
const REVEAL = /* glsl */ `#include <clipping_planes_fragment>
  {
    vec3 seen = -vViewPosition;
    float clear = 1.0 - smoothstep(0.9, 1.9, length(seen));
    if (revealTube > 0.0) {
      float t = clamp(dot(seen, revealFocus) / dot(revealFocus, revealFocus), 0.0, 1.0);
      float off = length(seen - revealFocus * t);
      clear = max(clear, (1.0 - smoothstep(revealTube * 0.55, revealTube, off)) * step(t, 0.97));
    }
    if (clear > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))))
      discard;
  }`;
/**
 * Mipmaps average leaves with the gaps between them, so far off a crown's alpha sinks under
 * the alpha test and only its trunk is left standing: give alpha back as the texture shrinks.
 */
const KEEP_COVERAGE = /* glsl */ `#include <map_fragment>
  #ifdef USE_MAP
  {
    vec2 texel = vMapUv * vec2(textureSize(map, 0));
    vec2 dx = dFdx(texel), dy = dFdy(texel);
    float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
    diffuseColor.a *= 1.0 + lod * 0.25;
  }
  #endif`;
/** Each species variant is built from its own fixed seed, so every game grows the same trees. */
const seedOf = (species: Species, variant: number) => species.length * 977 + variant * 131;
/** Trees a person could try to climb, filed in 12 m squares. */
const CLIMB_CELL = 12;
const CLIMBABLE: Species[] = ['broadleaf', 'conifer', 'palm', 'cactus'];

export class Vegetation {
  readonly placements = new Map<Species, Placement[]>();
  /** Each variant's wood, as its template was grown. */
  private readonly skeletons = new Map<string, Limb[]>();
  private climbIndex: Map<string, [Species, Placement][]> | null = null;
  private readonly trees = new WeakMap<Placement, Tree>();
  readonly bark = new THREE.MeshStandardMaterial({ color: 0x6e5a48, roughness: 0.95 });
  readonly palmBark = new THREE.MeshStandardMaterial({ color: 0x8a7a62, roughness: 0.95 });
  readonly cactusSkin = new THREE.MeshStandardMaterial({ color: 0x5d7a49, roughness: 0.75 });
  readonly foliage = new Map<Species, THREE.MeshStandardMaterial>();
  readonly casters: ShadowCaster[] = [];
  /**
   * The far ranges' trees, in big cells the city shows only within sight: the haze hides
   * them long before, and one mesh for all of them would always be in view.
   */
  readonly distant: DetailChunk[] = [];
  /**
   * Leaves step out of the view: those right at the camera always, and while someone climbs,
   * those on the line from the camera to them (`focus`, in view space; `tube` its radius).
   */
  private readonly reveal = {
    focus: { value: new THREE.Vector3() },
    tube: { value: 0 },
  };
  private random = seededRandom(5521);
  constructor() {
    for (const species of ['broadleaf', 'conifer', 'palm', 'shrub'] as Species[]) {
      const material = new THREE.MeshStandardMaterial({
        color: 0x5d8a4a,
        roughness: 0.85,
        side: THREE.DoubleSide,
        alphaTest: 0.45,
      });
      material.onBeforeCompile = (shader) => {
        shader.uniforms.revealFocus = this.reveal.focus;
        shader.uniforms.revealTube = this.reveal.tube;
        shader.fragmentShader = shader.fragmentShader
          .replace(
            'void main() {',
            'uniform vec3 revealFocus;\nuniform float revealTube;\nvoid main() {',
          )
          .replace('#include <clipping_planes_fragment>', REVEAL)
          .replace('#include <map_fragment>', KEEP_COVERAGE);
      };
      this.foliage.set(species, material);
    }
  }
  add(species: Species, x: number, y: number, z: number, scale = 1, region = 0) {
    this.climbIndex = null;
    if (!this.placements.has(species)) this.placements.set(species, []);
    this.placements.get(species)!.push({
      x,
      y,
      z,
      scale,
      angle: this.random() * Math.PI * 2,
      variant: Math.floor(this.random() * VARIANTS),
      region,
    });
  }
  get count() {
    let total = 0;
    for (const list of this.placements.values()) total += list.length;
    return total;
  }
  /** Clear the leaves between the camera and `focus` (a climber), or only those at the lens. */
  revealTo(focus: THREE.Vector3 | null, camera: THREE.Camera) {
    this.reveal.tube.value = focus ? 1 : 0;
    if (!focus) return;
    camera.updateMatrixWorld();
    this.reveal.focus.value.copy(focus).applyMatrix4(camera.matrixWorldInverse);
  }
  /** The wood of one species variant, in the tree's own frame. */
  private skeleton(species: Species, variant: number) {
    const key = `${species}:${variant}`;
    let limbs = this.skeletons.get(key);
    if (!limbs) {
      limbs = BUILDERS[species](seedOf(species, variant)).limbs;
      this.skeletons.set(key, limbs);
    }
    return limbs;
  }
  /** The nearest tree whose trunk is within `reach` of the bark, at x, z. */
  treeNear(x: number, z: number, reach: number): Tree | null {
    if (!this.climbIndex) {
      this.climbIndex = new Map();
      for (const species of CLIMBABLE)
        for (const p of this.placements.get(species) ?? []) {
          const key = `${Math.floor(p.x / CLIMB_CELL)},${Math.floor(p.z / CLIMB_CELL)}`;
          if (!this.climbIndex.has(key)) this.climbIndex.set(key, []);
          this.climbIndex.get(key)!.push([species, p]);
        }
    }
    const cx = Math.floor(x / CLIMB_CELL),
      cz = Math.floor(z / CLIMB_CELL);
    let best: [Species, Placement] | null = null,
      gap = reach;
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cz - 1; j <= cz + 1; j++)
        for (const entry of this.climbIndex.get(`${i},${j}`) ?? []) {
          const [species, p] = entry;
          const trunk = this.skeleton(species, p.variant)[0];
          if (!trunk) continue;
          const d = Math.hypot(p.x - x, p.z - z) - trunk.r0 * p.scale;
          if (d < gap) {
            gap = d;
            best = entry;
          }
        }
    if (!best) return null;
    let tree = this.trees.get(best[1]);
    if (!tree) this.trees.set(best[1], (tree = this.tree(best[0], best[1])));
    return tree;
  }
  /** A placement's wood moved, turned and scaled to where it stands. */
  private tree(species: Species, p: Placement): Tree {
    const up = new THREE.Vector3(0, 1, 0),
      origin = new THREE.Vector3(p.x, p.y, p.z);
    const place = (v: THREE.Vector3) =>
      v.clone().multiplyScalar(p.scale).applyAxisAngle(up, p.angle).add(origin);
    const limbs: TreeLimb[] = this.skeleton(species, p.variant).map((limb) => {
      const from = place(limb.from),
        to = place(limb.to);
      const length = from.distanceTo(to);
      return {
        from,
        to,
        r0: limb.r0 * p.scale,
        r1: limb.r1 * p.scale,
        parent: limb.parent,
        trunk: limb.trunk,
        axis: to.clone().sub(from).divideScalar(length),
        length,
        children: [],
      };
    });
    limbs.forEach((limb, i) => {
      if (limb.parent >= 0) limbs[limb.parent].children.push(i);
    });
    return { species, x: p.x, y: p.y, z: p.z, scale: p.scale, limbs };
  }
  build(scene: THREE.Scene) {
    const matrix = new THREE.Matrix4(),
      rotation = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0);
    // The camera draws each species variant as one instanced mesh; shadows come from
    // per-cell copies that are only switched on near the player.
    const cell = (p: Placement) => `${Math.floor(p.x / 200)},${Math.floor(p.z / 200)}`;
    const instanced = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      list: Placement[],
    ) => {
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((p, i) => {
        matrix.compose(
          new THREE.Vector3(p.x, p.y, p.z),
          rotation.setFromAxisAngle(up, p.angle),
          new THREE.Vector3(p.scale, p.scale, p.scale),
        );
        mesh.setMatrixAt(i, matrix);
      });
      mesh.computeBoundingSphere();
      return mesh;
    };
    for (const [species, list] of this.placements) {
      for (let variant = 0; variant < VARIANTS; variant++) {
        const ofVariant = list.filter((p) => p.variant === variant);
        if (!ofVariant.length) continue;
        const template = BUILDERS[species](seedOf(species, variant));
        this.skeletons.set(`${species}:${variant}`, template.limbs);
        const woodMaterial =
          species === 'palm' ? this.palmBark : species === 'cactus' ? this.cactusSkin : this.bark;
        const parts: [THREE.BufferGeometry, THREE.Material][] = [[template.wood, woodMaterial]];
        if (template.leaves) parts.push([template.leaves, this.foliage.get(species)!]);
        for (const region of new Set(ofVariant.map((p) => p.region))) {
          const all = ofVariant.filter((p) => p.region === region);
          const cells = new Map<string, Placement[]>();
          for (const p of all) {
            const key = cell(p);
            if (!cells.has(key)) cells.set(key, []);
            cells.get(key)!.push(p);
          }
          // The first region's trees are drawn as one mesh a part; the far ranges' by cell.
          const groups = new Map<string, Placement[]>();
          for (const p of all) {
            const key = region ? `${Math.floor(p.x / FAR)},${Math.floor(p.z / FAR)}` : '';
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(p);
          }
          for (const [geometry, material] of parts) {
            for (const [key, list] of groups) {
              const mesh = instanced(geometry, material, list);
              mesh.castShadow = false;
              mesh.receiveShadow = true;
              mesh.name = `Vegetation • ${species}`;
              scene.add(mesh);
              if (!region) continue;
              const [cx, cz] = key.split(',').map(Number);
              this.distant.push({
                meshes: [mesh],
                x: (cx + 0.5) * FAR,
                z: (cz + 0.5) * FAR,
                half: FAR / 2,
              });
            }
            for (const [key, instances] of cells) {
              const caster = shadowOnly(instanced(geometry, material, instances));
              caster.name = `Vegetation shadow • ${species}`;
              scene.add(caster);
              const [cx, cz] = key.split(',').map(Number);
              this.casters.push({ mesh: caster, x: (cx + 0.5) * 200, z: (cz + 0.5) * 200 });
            }
          }
        }
      }
    }
  }
}
