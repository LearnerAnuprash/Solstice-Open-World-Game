import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from '../core/math.js';
import type { Position2D } from '../core/types.js';

/**
 * Procedural trees built like game foliage: tapered bark limbs with photographed bark,
 * and alpha-cut leaf cards whose normals point out of the crown so light wraps around it.
 * Each species has several variants; every placement is an instance, so thousands of
 * trees cost a few dozen draw calls.
 */
export type Species = 'broadleaf' | 'conifer' | 'palm' | 'shrub' | 'cactus';
const VARIANTS = 3;
/** Side of the square cells trees are drawn by, so a cell out of view or out of sight is skipped. */
const CELL = 800;
/** Trees within this distance of the player are drawn in full and cast shadows. */
const DETAIL_RANGE = 180;
/** Beyond this distance from a cell's nearest edge the haze has hidden its trees. */
const SIGHT = 1500;
/**
 * How finely a tree is built: `full` near the player; `plain`, with fewer sides and flat
 * blades, for the many seen from afar, where it looks the same for a fraction of the cost.
 */
type Detail = 'full' | 'plain';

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
}
/** One species' trees in a cell, shared out between the full and the plain build. */
interface TreeGroup {
  placements: Placement[];
  /** Each placement's transform, 16 numbers apiece, in `placements` order. */
  matrices: Float32Array;
  /** Wood and leaves of each variant in full: the trees within DETAIL_RANGE. */
  full: { variant: number; mesh: THREE.InstancedMesh }[];
  /** Wood and leaves in the plain build, every variant alike: all the other trees. */
  plain: THREE.InstancedMesh[];
}
interface TreeCell {
  x: number;
  z: number;
  half: number;
  root: THREE.Group;
  groups: TreeGroup[];
  /** Whether some of the cell's trees are drawn in full just now. */
  split: boolean;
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
  segments = 4,
) {
  const geometry = new THREE.PlaneGeometry(width, length, 1, segments);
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

function broadleaf(seed: number, detail: Detail): Template {
  const plain = detail === 'plain';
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
  wood.push(limb(new THREE.Vector3(0, -0.3, 0), trunkTop, 0.38, 0.27, plain ? 4 : 7));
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
    wood.push(limb(base, end, 0.2, 0.07, plain ? 3 : 5));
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

function conifer(seed: number, detail: Detail): Template {
  const plain = detail === 'plain';
  const rng = seededRandom(seed);
  const wood: THREE.BufferGeometry[] = [],
    leaves: THREE.BufferGeometry[] = [];
  const height = 15 + rng() * 5;
  wood.push(
    limb(new THREE.Vector3(0, -0.3, 0), new THREE.Vector3(0, height, 0), 0.42, 0.05, plain ? 4 : 7),
  );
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
          plain ? 1 : 4,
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

function palm(seed: number, detail: Detail): Template {
  const plain = detail === 'plain';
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
    wood.push(limb(previous, point, r0, r1, plain ? 4 : 8));
    limbs.push({ from: previous, to: point, r0, r1, parent: s - 2, trunk: true });
    previous = point;
  }
  const top = previous;
  const crown = top.clone().add(new THREE.Vector3(0, -1.5, 0));
  const fronds = 11;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rng() * 0.3;
    leaves.push(
      blade(top, a, 1.9, 4.6 + rng() * 1.4, 2.2, 0.5 + rng() * 0.35, crown, plain ? 1 : 4),
    );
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

/** What a cactus is colored with: its folds, its ribs, new growth, cork at the foot, spines. */
const FLESH = {
  fold: new THREE.Color(0x34472e),
  rib: new THREE.Color(0x7f9068),
  tip: new THREE.Color(0x93a866),
  cork: new THREE.Color(0x7d6a4f),
  spine: new THREE.Color(0xe4d9b8),
  petal: new THREE.Color(0xf6f0df),
  fruit: new THREE.Color(0xa33a3f),
};

/**
 * Pleated flesh along a path that stays in one upright plane (`side` is square to it),
 * closed with a dome. The ribs carry their spines in rows.
 */
function pleats(
  path: { at: THREE.Vector3; r: number }[],
  side: THREE.Vector3,
  ribs: number,
  plain: boolean,
  foot: number,
) {
  const position: number[] = [],
    color: number[] = [],
    index: number[] = [];
  const round = plain ? 8 : ribs * 2;
  const along = new THREE.Vector3(),
    out = new THREE.Vector3(),
    point = new THREE.Vector3(),
    paint = new THREE.Color();
  const spines: number[] = [];
  let walked = 0,
    grown = 0;
  path.forEach(({ at, r }, k) => {
    along.subVectors(path[Math.min(k + 1, path.length - 1)]!.at, path[Math.max(0, k - 1)]!.at);
    along.normalize();
    out.crossVectors(side, along).normalize();
    if (k) walked += at.distanceTo(path[k - 1]!.at);
    const young = k / (path.length - 1);
    // Old skin at the foot turns to cork.
    const cork = foot > 0 ? 1 - THREE.MathUtils.smoothstep(at.y, foot * 0.4, foot) : 0;
    const tuft = !plain && cork < 0.5 && k < path.length - 1 && walked - grown > 0.2;
    if (tuft) grown = walked;
    for (let i = 0; i < round; i++) {
      const angle = (i / round) * Math.PI * 2,
        crest = plain || i % 2 === 0;
      const reach = r * (plain ? 0.94 : crest ? 1 : 0.8 + cork * 0.12);
      const x = Math.cos(angle),
        z = Math.sin(angle);
      point
        .copy(at)
        .addScaledVector(side, x * reach)
        .addScaledVector(out, z * reach);
      position.push(point.x, point.y, point.z);
      if (plain) paint.lerpColors(FLESH.fold, FLESH.rib, 0.6);
      else paint.copy(crest ? FLESH.rib : FLESH.fold);
      paint.lerp(FLESH.tip, young ** 4 * 0.6).lerp(FLESH.cork, cork * 0.85);
      color.push(paint.r, paint.g, paint.b);
      if (!tuft || !crest) continue;
      // An areole: three spines standing out of the rib.
      for (const [up, across] of [
        [0.05, 0.03],
        [0.01, -0.045],
        [-0.045, 0.012],
      ] as const) {
        const tip = point
          .clone()
          .addScaledVector(side, x * 0.055 - z * across)
          .addScaledVector(out, z * 0.055 + x * across)
          .addScaledVector(along, up);
        const w = 0.006;
        spines.push(
          ...[point.x - along.x * w, point.y - along.y * w, point.z - along.z * w],
          ...[point.x + along.x * w, point.y + along.y * w, point.z + along.z * w],
          ...[tip.x, tip.y, tip.z],
        );
      }
    }
    if (!k) return;
    for (let i = 0; i < round; i++) {
      const j = (i + 1) % round,
        low = (k - 1) * round,
        high = k * round;
      index.push(low + i, high + i, low + j, low + j, high + i, high + j);
    }
  });
  const flesh = new THREE.BufferGeometry();
  flesh.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  flesh.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  flesh.setIndex(index);
  flesh.computeVertexNormals();
  const parts = [flesh.toNonIndexed()];
  if (spines.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(spines, 3));
    parts.push(tinted(g, FLESH.spine));
    // Seen from either side, as the skin is not.
    const back: number[] = [];
    for (let i = 0; i < spines.length; i += 9)
      back.push(
        ...spines.slice(i + 3, i + 6),
        ...spines.slice(i, i + 3),
        ...spines.slice(i + 6, i + 9),
      );
    const other = new THREE.BufferGeometry();
    other.setAttribute('position', new THREE.Float32BufferAttribute(back, 3));
    parts.push(tinted(other, FLESH.spine));
  }
  return parts;
}
function tinted(geometry: THREE.BufferGeometry, tint: THREE.Color) {
  geometry.deleteAttribute('uv');
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const count = geometry.attributes.position!.count;
  const color = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) tint.toArray(color, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return geometry;
}

/** A saguaro: a pleated column, waisted at the foot, with arms that sweep out and up. */
function cactus(seed: number, detail: Detail): Template {
  const plain = detail === 'plain';
  const rng = seededRandom(seed);
  const parts: THREE.BufferGeometry[] = [];
  const height = 4 + rng() * 3;
  const dome = (path: { at: THREE.Vector3; r: number }[], r: number) => {
    const top = path.at(-1)!.at;
    for (const a of plain ? [0.8, 1.45] : [0.35, 0.7, 1.05, 1.35, 1.54])
      path.push({
        at: top.clone().add(new THREE.Vector3(0, Math.sin(a) * r * 1.1, 0)),
        r: Math.cos(a) * r,
      });
  };
  const crown = (at: THREE.Vector3, r: number, turn: number) => {
    if (plain) return;
    // Buds, open flowers and fruit in a ring on the growing tip.
    for (let i = 0; i < 7; i++) {
      const angle = turn + (i / 7) * Math.PI * 2;
      const open = i % 3 !== 2;
      const g = open
        ? new THREE.ConeGeometry(0.055, 0.07, 7).rotateX(Math.PI)
        : new THREE.SphereGeometry(0.032, 6, 5).scale(1, 1.5, 1);
      g.rotateZ(-0.6).rotateY(-angle);
      g.translate(
        at.x + Math.cos(angle) * r * 0.62,
        at.y + r * 0.86,
        at.z + Math.sin(angle) * r * 0.62,
      );
      parts.push(tinted(g.toNonIndexed(), open ? FLESH.petal : FLESH.fruit));
    }
  };
  const X = new THREE.Vector3(1, 0, 0);
  const trunk: { at: THREE.Vector3; r: number }[] = [];
  const rings = plain ? 4 : Math.round(height / 0.22);
  for (let k = 0; k <= rings; k++) {
    const t = k / rings;
    // Waisted at the foot, fullest at half its height, and a little uneven year by year.
    const r = 0.26 + 0.1 * Math.sin(Math.min(1, t * 1.35) * Math.PI * 0.62);
    trunk.push({
      at: new THREE.Vector3(0, -0.2 + t * (height + 0.2 - 0.3), 0),
      r: r + (plain ? 0 : 0.008 * Math.sin(k * 1.7 + seed)),
    });
  }
  const top = trunk.at(-1)!;
  dome(trunk, top.r);
  parts.push(...pleats(trunk, X, 13, plain, 1.1));
  if (seed % 2) crown(top.at, top.r, seed);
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
      y = height * (0.35 + rng() * 0.3),
      rise = 1.2 + rng() * 1.4;
    const way = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const side = new THREE.Vector3(-way.z, 0, way.x);
    const path: { at: THREE.Vector3; r: number }[] = [];
    const on = (out: number, up: number, r: number) =>
      path.push({
        at: way
          .clone()
          .multiplyScalar(out)
          .setY(y + up),
        r,
      });
    // Narrow where it leaves the trunk, a quarter turn, then straight up.
    on(0.2, -0.02, 0.13);
    on(0.4, 0, 0.17);
    const bends = plain ? 2 : 7,
      bend = 0.45;
    for (let k = 0; k <= bends; k++) {
      const turn = (k / bends) * (Math.PI / 2);
      on(0.5 + Math.sin(turn) * bend, bend - Math.cos(turn) * bend, 0.185 + 0.025 * (k / bends));
    }
    const steps = plain ? 1 : Math.round(rise / 0.22);
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      on(0.95, bend + t * rise, 0.21 + 0.015 * Math.sin(t * Math.PI));
    }
    const tip = path.at(-1)!;
    dome(path, tip.r);
    parts.push(...pleats(path, side, 10, plain, 0));
    if ((seed + a) % 2) crown(tip.at, tip.r, angle);
  }
  return { wood: mergeGeometries(parts)!, leaves: null, limbs };
}

/** Shrubs are a few leaf cards already: the same build serves both details. */
const BUILDERS: Record<Species, (seed: number, detail: Detail) => Template> = {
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
  readonly cactusSkin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
  readonly foliage = new Map<Species, THREE.MeshStandardMaterial>();
  /** Every planted tree, by cell; filled by `build`. */
  private readonly cells: TreeCell[] = [];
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
  add(species: Species, x: number, y: number, z: number, scale = 1) {
    this.climbIndex = null;
    let list = this.placements.get(species);
    if (!list) this.placements.set(species, (list = []));
    list.push({
      x,
      y,
      z,
      scale,
      angle: this.random() * Math.PI * 2,
      variant: Math.floor(this.random() * VARIANTS),
    });
  }
  /** Take out every tree within `radius` of a point (before `build`); where they stood. */
  clearAround(x: number, z: number, radius: number) {
    const removed: Position2D[] = [];
    for (const [species, list] of this.placements) {
      const kept = list.filter((p) => {
        const near = Math.hypot(p.x - x, p.z - z) < radius;
        if (near) removed.push({ x: p.x, z: p.z });
        return !near;
      });
      this.placements.set(species, kept);
    }
    if (removed.length) this.climbIndex = null;
    return removed;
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
      limbs = BUILDERS[species](seedOf(species, variant), 'full').limbs;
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
          let entries = this.climbIndex.get(key);
          if (!entries) this.climbIndex.set(key, (entries = []));
          entries.push([species, p]);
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
  /** The material each part of a template is drawn with. */
  private parts(species: Species, template: Template): [THREE.BufferGeometry, THREE.Material][] {
    const wood =
      species === 'palm' ? this.palmBark : species === 'cactus' ? this.cactusSkin : this.bark;
    const parts: [THREE.BufferGeometry, THREE.Material][] = [[template.wood, wood]];
    const leaves = this.foliage.get(species);
    if (template.leaves && leaves) parts.push([template.leaves, leaves]);
    return parts;
  }
  /**
   * Plant every tree in the scene, by cell: each cell holds every variant of a species in
   * full (filled by `show` with the trees near the player) and one plain build of the
   * species for the rest. A cell's draws are a few per species, whatever its size.
   */
  build(scene: THREE.Scene) {
    const full = new Map<string, Template>();
    const plain = new Map<Species, Template>();
    const fullOf = (species: Species, variant: number) => {
      const key = `${species}:${variant}`;
      let template = full.get(key);
      if (!template) {
        template = BUILDERS[species](seedOf(species, variant), 'full');
        full.set(key, template);
        this.skeletons.set(key, template.limbs);
      }
      return template;
    };
    const plainOf = (species: Species) => {
      let template = plain.get(species);
      if (!template) {
        // Shrubs are a handful of cards already; their full build is their plain one.
        template =
          species === 'shrub' ? fullOf(species, 0) : BUILDERS[species](seedOf(species, 0), 'plain');
        plain.set(species, template);
      }
      return template;
    };
    const matrix = new THREE.Matrix4(),
      rotation = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      position = new THREE.Vector3(),
      scale = new THREE.Vector3();
    const cells = new Map<string, TreeCell>();
    for (const [species, list] of this.placements) {
      const bySquare = new Map<string, Placement[]>();
      for (const p of list) {
        const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
        let square = bySquare.get(key);
        if (!square) bySquare.set(key, (square = []));
        square.push(p);
      }
      for (const [key, placements] of bySquare) {
        let cell = cells.get(key);
        if (!cell) {
          const [cx = 0, cz = 0] = key.split(',').map(Number);
          cell = {
            x: (cx + 0.5) * CELL,
            z: (cz + 0.5) * CELL,
            half: CELL / 2,
            root: new THREE.Group(),
            groups: [],
            split: false,
          };
          cell.root.name = `Trees ${key}`;
          cell.root.visible = false;
          cells.set(key, cell);
          scene.add(cell.root);
        }
        const matrices = new Float32Array(placements.length * 16);
        const bounds = new THREE.Box3();
        let reach = 0;
        placements.forEach((p, i) => {
          matrix.compose(
            position.set(p.x, p.y, p.z),
            rotation.setFromAxisAngle(up, p.angle),
            scale.setScalar(p.scale),
          );
          matrix.toArray(matrices, i * 16);
          bounds.expandByPoint(position);
          reach = Math.max(reach, p.scale);
        });
        const group: TreeGroup = { placements, matrices, full: [], plain: [] };
        const meshes: THREE.InstancedMesh[] = [];
        for (let variant = 0; variant < VARIANTS; variant++) {
          const capacity = placements.reduce((n, p) => n + (p.variant === variant ? 1 : 0), 0);
          if (!capacity) continue;
          for (const [geometry, material] of this.parts(species, fullOf(species, variant))) {
            const mesh = new THREE.InstancedMesh(geometry, material, capacity);
            mesh.count = 0;
            mesh.visible = false;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            group.full.push({ variant, mesh });
            meshes.push(mesh);
          }
        }
        for (const [geometry, material] of this.parts(species, plainOf(species))) {
          const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
          (mesh.instanceMatrix.array as Float32Array).set(matrices);
          mesh.castShadow = false;
          mesh.receiveShadow = true;
          group.plain.push(mesh);
          meshes.push(mesh);
        }
        // One sphere for the cell's trees of this species, whichever build draws them.
        const sphere = bounds.getBoundingSphere(new THREE.Sphere());
        let size = 0;
        for (const mesh of meshes) {
          mesh.geometry.computeBoundingSphere();
          const own = mesh.geometry.boundingSphere;
          if (own) size = Math.max(size, own.center.length() + own.radius);
        }
        sphere.radius += size * reach;
        for (const mesh of meshes) {
          mesh.boundingSphere = sphere.clone();
          mesh.name = `Vegetation • ${species}`;
          mesh.matrixAutoUpdate = false;
          cell.root.add(mesh);
        }
        cell.groups.push(group);
      }
    }
    this.cells.push(...cells.values());
  }
  /**
   * Draw the cells within sight of `focus`, and in those that reach within DETAIL_RANGE of
   * it, move the trees that close from the plain build to the full one (which casts shadows).
   */
  show(focus: Position2D) {
    for (const cell of this.cells) {
      const dx = Math.max(0, Math.abs(focus.x - cell.x) - cell.half),
        dz = Math.max(0, Math.abs(focus.z - cell.z) - cell.half);
      const edge = Math.hypot(dx, dz);
      cell.root.visible = edge < SIGHT;
      if (edge < DETAIL_RANGE) this.split(cell, focus);
      else if (cell.split) this.join(cell);
    }
  }
  /** Fill the full builds with the cell's trees near `focus`, and the plain one with the rest. */
  private split(cell: TreeCell, focus: Position2D) {
    const range2 = DETAIL_RANGE * DETAIL_RANGE;
    for (const group of cell.groups) {
      const filled = new Array<number>(VARIANTS).fill(0);
      let rest = 0;
      const { placements, matrices } = group;
      const plain = group.plain.map((mesh) => mesh.instanceMatrix.array as Float32Array);
      const full = group.full.map(({ mesh }) => mesh.instanceMatrix.array as Float32Array);
      for (let i = 0; i < placements.length; i++) {
        const p = placements[i];
        const dx = p.x - focus.x,
          dz = p.z - focus.z;
        const source = matrices.subarray(i * 16, i * 16 + 16);
        if (dx * dx + dz * dz < range2) {
          const at = filled[p.variant]++ * 16;
          group.full.forEach(({ variant }, k) => {
            if (variant === p.variant) full[k].set(source, at);
          });
        } else {
          for (const target of plain) target.set(source, rest * 16);
          rest++;
        }
      }
      group.full.forEach(({ variant, mesh }) => {
        mesh.count = filled[variant];
        mesh.visible = mesh.count > 0;
        if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
      });
      for (const mesh of group.plain) {
        mesh.count = rest;
        mesh.visible = rest > 0;
        if (rest) mesh.instanceMatrix.needsUpdate = true;
      }
    }
    cell.split = true;
  }
  /** Back to every tree of the cell in the plain build. */
  private join(cell: TreeCell) {
    for (const group of cell.groups) {
      for (const { mesh } of group.full) {
        mesh.count = 0;
        mesh.visible = false;
      }
      for (const mesh of group.plain) {
        (mesh.instanceMatrix.array as Float32Array).set(group.matrices);
        mesh.count = group.placements.length;
        mesh.visible = true;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    cell.split = false;
  }
}
