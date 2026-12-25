#!/usr/bin/env node
/**
 * Run with: node --experimental-transform-types scripts/fit-outfits.mjs
 * (it reads the outfit catalogue and the animation retargeting from TypeScript sources).
 *
 * Fit the modular outfit parts onto the game's own two bodies.
 *
 * The outfit pack was modelled on a slimmer base body than the Superhero bodies the game
 * uses: its joints sit up to 7 cm away, the arms are longer and the hips narrower. Worn
 * as they come, sleeves would float above the shoulders and the body would show through.
 * For each part this script:
 *
 *  1. moves every vertex with the bones it is skinned to, from the pack's skeleton onto
 *     the game's: limbs are turned and stretched along their bones, the trunk and head
 *     follow their joints;
 *  2. pushes the cloth out of the body (and accessories out of the clothes beneath them)
 *     with a smoothed offset, so it hangs a few millimetres clear without tracing muscles;
 *  3. skins it like the body beneath it (weights blended from the nearest body vertices),
 *     on the game skeleton, so it bends exactly as the body does;
 *  4. records which body triangles it covers, so the game can leave them undrawn and skin
 *     never pokes through a sleeve;
 *  5. works out, for every set of parts the game puts together (shared/outfits.ts), which
 *     body triangles that set hides in every test pose: a vest and its sleeves take turns
 *     to cover the armpit as the arms move, which neither part does alone.
 *
 * It also makes Dr. Krosto's lab coat from the body itself (see labCoat below).
 *
 * Output: public/assets/outfits/{Male,Female}.gltf + .bin, one skinned mesh per part.
 * Input: scripts/.reference-outfits/ (written by extract-expansion-assets.py) and the
 * prepared bodies in public/assets/characters/.
 */
import * as THREE from 'three';
import { readFileSync, writeFileSync } from 'node:fs';

const { PART_SETS, partSetKey } = await import('../shared/outfits.ts');

const ROOT = new URL('../', import.meta.url);
const SOURCE = new URL('scripts/.reference-outfits/', ROOT);
const BODIES = new URL('public/assets/characters/', ROOT);
const OUT = new URL('public/assets/outfits/', ROOT);

// ----- glTF reading and writing -----

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const ARRAYS = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
function readGltf(url) {
  const json = JSON.parse(readFileSync(url, 'utf8'));
  const bin = readFileSync(new URL(json.buffers[0].uri, url));
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  /** Accessor as a Float32Array (normalized integers scaled to 0..1) or integer array. */
  const accessor = (index, asFloat = true) => {
    const a = json.accessors[index];
    const v = json.bufferViews[a.bufferView];
    const n = COMPONENTS[a.type];
    const Type = ARRAYS[a.componentType];
    const size = Type.BYTES_PER_ELEMENT;
    const stride = v.byteStride ?? n * size;
    const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = asFloat ? new Float32Array(a.count * n) : new Uint32Array(a.count * n);
    const max = { 5121: 255, 5123: 65535, 5120: 127, 5122: 32767 }[a.componentType] ?? 1;
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < n; k++) {
        const at = start + i * stride + k * size;
        let value;
        if (a.componentType === 5126) value = view.getFloat32(at, true);
        else if (a.componentType === 5121) value = view.getUint8(at);
        else if (a.componentType === 5123) value = view.getUint16(at, true);
        else if (a.componentType === 5125) value = view.getUint32(at, true);
        else if (a.componentType === 5120) value = view.getInt8(at);
        else value = view.getInt16(at, true);
        out[i * n + k] = a.normalized && asFloat ? value / max : value;
      }
    return out;
  };
  return { json, accessor };
}

/** A skinned primitive in plain arrays, with its skeleton's joint names and bind matrices. */
function readSkinned(url, meshFilter = () => true) {
  const { json, accessor } = readGltf(url);
  const skin = json.skins[0];
  const names = skin.joints.map((j) => json.nodes[j].name);
  const ibm = accessor(skin.inverseBindMatrices);
  const binds = names.map((_, k) => new THREE.Matrix4().fromArray(ibm, k * 16).invert());
  const meshes = [];
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    const mesh = json.meshes[node.mesh];
    if (!meshFilter(node.name, mesh.name)) continue;
    for (const p of mesh.primitives)
      meshes.push({
        name: node.name,
        position: accessor(p.attributes.POSITION),
        normal: accessor(p.attributes.NORMAL),
        uv: accessor(p.attributes.TEXCOORD_0),
        joints: accessor(p.attributes.JOINTS_0, false),
        weights: accessor(p.attributes.WEIGHTS_0),
        index: accessor(p.indices, false),
      });
  }
  return { json, names, binds, meshes };
}

// ----- small geometry helpers -----

const v3 = (a, i) => new THREE.Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
const put = (a, i, v) => {
  a[i * 3] = v.x;
  a[i * 3 + 1] = v.y;
  a[i * 3 + 2] = v.z;
};

/** A uniform grid over points, for neighbour queries. */
class Grid {
  constructor(points, cell) {
    this.points = points;
    this.cell = cell;
    this.map = new Map();
    for (let i = 0; i < points.length / 3; i++) {
      const key = this.key(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
      let list = this.map.get(key);
      if (!list) this.map.set(key, (list = []));
      list.push(i);
    }
  }
  key(x, y, z) {
    const c = this.cell;
    return `${Math.floor(x / c)},${Math.floor(y / c)},${Math.floor(z / c)}`;
  }
  /** Indices within `radius` of p, nearest first. */
  near(p, radius) {
    const c = this.cell,
      r = Math.ceil(radius / c);
    const cx = Math.floor(p.x / c),
      cy = Math.floor(p.y / c),
      cz = Math.floor(p.z / c);
    const found = [];
    for (let x = cx - r; x <= cx + r; x++)
      for (let y = cy - r; y <= cy + r; y++)
        for (let z = cz - r; z <= cz + r; z++) {
          const list = this.map.get(`${x},${y},${z}`);
          if (!list) continue;
          for (const i of list) {
            const dx = this.points[i * 3] - p.x,
              dy = this.points[i * 3 + 1] - p.y,
              dz = this.points[i * 3 + 2] - p.z;
            const d = dx * dx + dy * dy + dz * dz;
            if (d <= radius * radius) found.push([i, d]);
          }
        }
    found.sort((a, b) => a[1] - b[1]);
    return found;
  }
}

/** Neighbours of every vertex through the triangles, welding vertices at the same place. */
function adjacency(position, index) {
  const count = position.length / 3;
  const weld = new Map(),
    canonical = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const key = `${position[i * 3].toFixed(5)},${position[i * 3 + 1].toFixed(5)},${position[i * 3 + 2].toFixed(5)}`;
    if (!weld.has(key)) weld.set(key, i);
    canonical[i] = weld.get(key);
  }
  const sets = Array.from({ length: count }, () => new Set());
  for (let t = 0; t < index.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = canonical[index[t + k]],
        b = canonical[index[t + ((k + 1) % 3)]];
      sets[a].add(b);
      sets[b].add(a);
    }
  return { canonical, neighbours: sets.map((s) => [...s]) };
}

/** A surface to keep clear of: its points, normals and a grid over them. */
function surface(position, normal) {
  return { position, normal, grid: new Grid(position, 0.03) };
}
function mergeSurfaces(list) {
  const position = new Float32Array(list.reduce((n, s) => n + s.position.length, 0));
  const normal = new Float32Array(position.length);
  let at = 0;
  for (const s of list) {
    position.set(s.position, at);
    normal.set(s.normal, at);
    at += s.position.length;
  }
  return surface(position, normal);
}

/**
 * How far p is in front of a surface (negative: inside it), and the direction out,
 * from the nearest few surface points. null when nothing is close.
 */
function signedDistance(target, p, radius = 0.09) {
  const near = target.grid.near(p, radius).slice(0, 6);
  if (!near.length) return null;
  const point = new THREE.Vector3(),
    normal = new THREE.Vector3();
  let total = 0;
  for (const [i, d] of near) {
    const w = 1 / (d + 1e-5);
    point.addScaledVector(v3(target.position, i), w);
    normal.addScaledVector(v3(target.normal, i), w);
    total += w;
  }
  point.divideScalar(total);
  normal.normalize();
  const offset = p.clone().sub(point);
  const along = offset.dot(normal);
  const lateral = offset.addScaledVector(normal, -along).length();
  return { distance: along, normal, lateral, nearest: Math.sqrt(near[0][1]) };
}

// ----- 1. bone-wise transfer between skeletons -----

/** Limb bones turn and stretch to the game's bone; the rest follow their joint. */
const CHAIN = {};
for (const s of ['l', 'r'])
  Object.assign(CHAIN, {
    [`clavicle_${s}`]: `upperarm_${s}`,
    [`upperarm_${s}`]: `lowerarm_${s}`,
    [`lowerarm_${s}`]: `hand_${s}`,
    [`hand_${s}`]: `middle_01_${s}`,
    [`thigh_${s}`]: `calf_${s}`,
    [`calf_${s}`]: `foot_${s}`,
    [`foot_${s}`]: `ball_${s}`,
  });
const position = (m) => new THREE.Vector3().setFromMatrixPosition(m);

function transfers(part, body) {
  const bodyBind = new Map(body.names.map((n, k) => [n, body.binds[k]]));
  const partBind = new Map(part.names.map((n, k) => [n, part.binds[k]]));
  return part.names.map((name) => {
    const from = position(partBind.get(name)),
      to = position(bodyBind.get(name));
    const child = CHAIN[name];
    const matrix = new THREE.Matrix4().makeTranslation(to.x - from.x, to.y - from.y, to.z - from.z);
    if (!child || !partBind.has(child)) return matrix;
    const fromTail = position(partBind.get(child)),
      toTail = position(bodyBind.get(child));
    const a = fromTail.clone().sub(from),
      b = toTail.clone().sub(to);
    const stretch = THREE.MathUtils.clamp(b.length() / a.length(), 0.8, 1.25);
    a.normalize();
    b.normalize();
    // Scale along the bone (I + (s - 1) a aᵀ), turn onto the game's bone, then place.
    const s = stretch - 1;
    const scale = new THREE.Matrix4().set(
      1 + s * a.x * a.x, s * a.x * a.y, s * a.x * a.z, 0,
      s * a.y * a.x, 1 + s * a.y * a.y, s * a.y * a.z, 0,
      s * a.z * a.x, s * a.z * a.y, 1 + s * a.z * a.z, 0,
      0, 0, 0, 1,
    ); // prettier-ignore
    const turn = new THREE.Matrix4().makeRotationFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(a, b),
    );
    return new THREE.Matrix4()
      .makeTranslation(to.x, to.y, to.z)
      .multiply(turn)
      .multiply(scale)
      .multiply(new THREE.Matrix4().makeTranslation(-from.x, -from.y, -from.z));
  });
}

function transfer(mesh, part, body) {
  const maps = transfers(part, body);
  const normals = maps.map((m) => new THREE.Matrix3().getNormalMatrix(m));
  const count = mesh.position.length / 3;
  const out = new Float32Array(mesh.position.length),
    outNormal = new Float32Array(mesh.normal.length);
  const p = new THREE.Vector3(),
    n = new THREE.Vector3(),
    sum = new THREE.Vector3(),
    sumN = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    sum.set(0, 0, 0);
    sumN.set(0, 0, 0);
    let total = 0;
    for (let k = 0; k < 4; k++) {
      const w = mesh.weights[i * 4 + k];
      if (!w) continue;
      const j = mesh.joints[i * 4 + k];
      sum.addScaledVector(p.fromArray(mesh.position, i * 3).applyMatrix4(maps[j]), w);
      sumN.addScaledVector(n.fromArray(mesh.normal, i * 3).applyMatrix3(normals[j]), w);
      total += w;
    }
    put(out, i, sum.divideScalar(total || 1));
    put(outNormal, i, sumN.normalize());
  }
  return { ...mesh, position: out, normal: outNormal };
}

// ----- 2. clearance -----

/**
 * Push cloth vertices out to at least `gap` in front of `target`. The push is smoothed
 * over the cloth so it bends as fabric, then enforced once more exactly.
 */
function clear(mesh, target, gap, { smooth = 8, lateral = 0.05 } = {}) {
  const count = mesh.position.length / 3;
  const { canonical, neighbours } = adjacency(mesh.position, mesh.index);
  const push = new Float32Array(count * 3);
  const need = (i) => {
    const p = v3(mesh.position, i);
    const hit = signedDistance(target, p);
    if (!hit || hit.lateral > lateral || hit.distance >= gap) return null;
    // Far inside the body is a part meant to sit elsewhere (a strap end): leave it.
    if (hit.distance < -0.08) return null;
    return hit.normal.multiplyScalar(gap - hit.distance);
  };
  for (let i = 0; i < count; i++) {
    if (canonical[i] !== i) continue;
    const v = need(i);
    if (v) put(push, i, v);
  }
  // Spread each push over the cloth around it, so the fabric lifts smoothly.
  for (let pass = 0; pass < smooth; pass++) {
    const next = new Float32Array(push);
    for (let i = 0; i < count; i++) {
      if (canonical[i] !== i || !neighbours[i].length) continue;
      const mine = v3(push, i);
      const mean = new THREE.Vector3();
      for (const j of neighbours[i]) mean.add(v3(push, j));
      mean.divideScalar(neighbours[i].length);
      // Never smaller than what this vertex itself needs.
      if (mean.lengthSq() > mine.lengthSq() * 0.6) put(next, i, mine.lerp(mean, 0.5));
    }
    push.set(next);
  }
  const out = new Float32Array(mesh.position);
  for (let i = 0; i < count; i++) put(out, i, v3(out, i).add(v3(push, canonical[i])));
  // Exact pass: anything still too close moves straight out.
  for (let i = 0; i < count; i++) {
    if (canonical[i] !== i) continue;
    const hit = signedDistance(target, v3(out, i));
    if (hit && hit.lateral <= lateral && hit.distance < gap && hit.distance > -0.08)
      put(out, i, v3(out, i).addScaledVector(hit.normal, gap - hit.distance));
  }
  for (let i = 0; i < count; i++) if (canonical[i] !== i) put(out, i, v3(out, canonical[i]));
  return { ...mesh, position: out };
}

// ----- 3. re-binding -----

/**
 * Skin the cloth like the body beneath it: each vertex takes the blended weights of the
 * nearest body vertices. Cloth then bends exactly as the body does at every joint, so a
 * raised arm or a stride cannot push skin through a sleeve or a trouser leg.
 */
function weightsFromBody(mesh, body) {
  const b = body.mesh;
  const count = mesh.position.length / 3;
  const joints = new Uint32Array(count * 4),
    weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const p = v3(mesh.position, i);
    let near = [];
    for (let radius = 0.04; near.length < 4 && radius < 0.6; radius *= 2)
      near = body.vertexGrid.near(p, radius);
    const blend = new Map();
    const nearest = near.length ? near[0][1] : 0;
    for (const [j, d] of near.slice(0, 6)) {
      // Only the closest layer of the body counts (not the far side of a thin arm).
      if (d > nearest * 4 + 1e-4) continue;
      const w = 1 / (d + 1e-6);
      for (let k = 0; k < 4; k++) {
        const bw = b.weights[j * 4 + k];
        if (!bw) continue;
        const joint = b.joints[j * 4 + k];
        blend.set(joint, (blend.get(joint) ?? 0) + bw * w);
      }
    }
    const top = [...blend].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const total = top.reduce((s, [, w]) => s + w, 0) || 1;
    top.forEach(([joint, w], k) => {
      joints[i * 4 + k] = joint;
      weights[i * 4 + k] = w / total;
    });
  }
  return { ...mesh, joints, weights };
}

// ----- 4. what each part covers -----

/** Triangles of a mesh in a grid, for ray tests. */
class TriangleGrid {
  constructor(position, index, cell = 0.04) {
    this.position = position;
    this.index = index;
    this.cell = cell;
    this.map = new Map();
    for (let t = 0; t < index.length / 3; t++) {
      const lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < 3; k++)
        for (let c = 0; c < 3; c++) {
          const v = position[index[t * 3 + k] * 3 + c];
          lo[c] = Math.min(lo[c], v);
          hi[c] = Math.max(hi[c], v);
        }
      for (let x = Math.floor(lo[0] / cell); x <= Math.floor(hi[0] / cell); x++)
        for (let y = Math.floor(lo[1] / cell); y <= Math.floor(hi[1] / cell); y++)
          for (let z = Math.floor(lo[2] / cell); z <= Math.floor(hi[2] / cell); z++) {
            const key = `${x},${y},${z}`;
            let list = this.map.get(key);
            if (!list) this.map.set(key, (list = []));
            list.push(t);
          }
    }
  }
  /** Does the ray from `origin` along `direction` meet a triangle within `length`? */
  hits(origin, direction, length) {
    const seen = new Set();
    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      c = new THREE.Vector3(),
      point = new THREE.Vector3();
    const ray = new THREE.Ray(origin, direction);
    for (let s = 0; s <= length; s += this.cell * 0.5) {
      point.copy(origin).addScaledVector(direction, s);
      const key = `${Math.floor(point.x / this.cell)},${Math.floor(point.y / this.cell)},${Math.floor(point.z / this.cell)}`;
      for (const t of this.map.get(key) ?? []) {
        if (seen.has(t)) continue;
        seen.add(t);
        a.fromArray(this.position, this.index[t * 3] * 3);
        b.fromArray(this.position, this.index[t * 3 + 1] * 3);
        c.fromArray(this.position, this.index[t * 3 + 2] * 3);
        const hit = ray.intersectTriangle(a, b, c, false, point.clone());
        if (hit && hit.distanceTo(origin) <= length) return true;
      }
    }
    return false;
  }
}

/**
 * Poses to test coverage in: the bind pose and frames of real library clips, retargeted
 * onto the body exactly as the game does. Each pose is the skinning matrix of every joint.
 */
async function poses(bodyUrl) {
  if (!globalThis.ProgressEvent)
    Object.defineProperty(globalThis, 'ProgressEvent', { configurable: true, value: class {} });
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { retargetClips } = await import('../src/entities/RigAnimator.ts');
  const parse = async (url) => {
    const json = JSON.parse(readFileSync(url, 'utf8'));
    for (const buffer of json.buffers)
      buffer.uri = `data:application/octet-stream;base64,${readFileSync(new URL(buffer.uri, url)).toString('base64')}`;
    for (const material of json.materials ?? []) {
      for (const record of [material, material.pbrMetallicRoughness ?? {}])
        for (const key of Object.keys(record)) if (key.endsWith('Texture')) delete record[key];
    }
    json.images = [];
    json.textures = [];
    return new GLTFLoader().parseAsync(JSON.stringify(json), '');
  };
  const body = (await parse(bodyUrl)).scene;
  const library = await parse(new URL('public/assets/animations/universal.gltf', ROOT));
  const clips = retargetClips(library.scene, body, library.animations);
  let skinned;
  body.traverse((o) => {
    if (o.isSkinnedMesh && /superhero/i.test(o.name)) skinned = o;
  });
  const frames = [
    ['Idle_Loop', 0.4],
    ['Walk_Loop', 0.25],
    ['Jog_Fwd_Loop', 0.2],
    ['Jog_Fwd_Loop', 0.55],
    ['Sprint_Loop', 0.3],
    ['Pistol_Aim_Neutral', 0.3],
    ['Sitting_Idle_Loop', 0.5],
    ['Crouch_Idle_Loop', 0.5],
    ['Punch_Cross', 0.25],
    ['Driving_Loop', 0.5],
  ];
  const result = [];
  const capture = () => {
    body.updateMatrixWorld(true);
    const { bones, boneInverses } = skinned.skeleton;
    result.push(
      bones.map((bone, j) =>
        new THREE.Matrix4()
          .copy(skinned.bindMatrixInverse)
          .multiply(bone.matrixWorld)
          .multiply(boneInverses[j])
          .multiply(skinned.bindMatrix),
      ),
    );
  };
  capture();
  for (const [name, time] of frames) {
    const clip = clips.find((c) => c.name === name);
    const mixer = new THREE.AnimationMixer(body);
    mixer.clipAction(clip).play();
    mixer.update(time);
    capture();
    mixer.stopAllAction();
    mixer.uncacheRoot(body);
  }
  return result;
}

/** Positions and normals of a skinned mesh in one pose (linear blend skinning). */
function pose(mesh, matrices) {
  const count = mesh.position.length / 3;
  const position = new Float32Array(count * 3),
    normal = new Float32Array(count * 3);
  const p = new THREE.Vector3(),
    n = new THREE.Vector3(),
    sp = new THREE.Vector3(),
    sn = new THREE.Vector3(),
    m3 = new THREE.Matrix3();
  for (let i = 0; i < count; i++) {
    sp.set(0, 0, 0);
    sn.set(0, 0, 0);
    let total = 0;
    for (let k = 0; k < 4; k++) {
      const raw = mesh.weights[i * 4 + k];
      const w = mesh.weights instanceof Uint8Array ? raw / 255 : raw;
      if (!w) continue;
      const m = matrices[mesh.joints[i * 4 + k]];
      sp.addScaledVector(p.fromArray(mesh.position, i * 3).applyMatrix4(m), w);
      sn.addScaledVector(n.fromArray(mesh.normal, i * 3).applyMatrix3(m3.setFromMatrix4(m)), w);
      total += w;
    }
    put(position, i, sp.divideScalar(total || 1));
    put(normal, i, sn.normalize());
  }
  return { position, normal };
}

/**
 * Body triangles a part hides: those whose three corners have the part's cloth straight
 * out from them (a ray along the normal, started a little inside the skin, meets the cloth
 * within `reach`) in every test pose, less a ring at the edge of that area. A seam that
 * opens as the arms come down (a vest over separate sleeves) therefore keeps the skin
 * under it, instead of showing a hole. Footwear hides the whole foot below its rim.
 */
/** How far inside the skin the coverage rays start: skin can press that far through cloth. */
const INSET = 0.04;
function covered(body, cloth, matrices, reach = 0.1, below = -Infinity) {
  const count = body.position.length / 3;
  const under = new Uint8Array(count).fill(1);
  const origin = new THREE.Vector3(),
    direction = new THREE.Vector3();
  for (const matrix of matrices) {
    const posedBody = pose(body, matrix),
      posedCloth = pose(cloth, matrix);
    const grid = new TriangleGrid(posedCloth.position, cloth.index);
    for (let i = 0; i < count; i++) {
      if (!under[i] || body.position[i * 3 + 1] < below) continue;
      direction.fromArray(posedBody.normal, i * 3).normalize();
      origin.fromArray(posedBody.position, i * 3).addScaledVector(direction, -INSET);
      if (!grid.hits(origin, direction, reach + INSET)) under[i] = 0;
    }
  }
  // A lone vertex the cloth misses in some pose, with covered skin all round it, is a
  // fold pressing through rather than an opening: cover it too.
  const { canonical: weld, neighbours: around } = body.adjacency;
  for (let pass = 0; pass < 2; pass++) {
    const fill = [];
    for (let i = 0; i < count; i++) {
      const c = weld[i];
      if (under[c] || c !== i || !around[c].length) continue;
      if (around[c].every((j) => under[j])) fill.push(c);
    }
    for (const c of fill) under[c] = 1;
    for (let i = 0; i < count; i++) under[i] = under[weld[i]];
  }
  const triangles = body.index.length / 3;
  let hidden = new Uint8Array(triangles);
  for (let t = 0; t < triangles; t++)
    hidden[t] =
      under[body.index[t * 3]] && under[body.index[t * 3 + 1]] && under[body.index[t * 3 + 2]];
  // Erode by one ring: keep triangles that touch a visible one.
  const { canonical } = body.adjacency;
  const visibleCorner = new Uint8Array(count);
  for (let t = 0; t < triangles; t++)
    if (!hidden[t]) for (let k = 0; k < 3; k++) visibleCorner[canonical[body.index[t * 3 + k]]] = 1;
  const eroded = new Uint8Array(triangles);
  for (let t = 0; t < triangles; t++)
    eroded[t] =
      hidden[t] &&
      !visibleCorner[canonical[body.index[t * 3]]] &&
      !visibleCorner[canonical[body.index[t * 3 + 1]]] &&
      !visibleCorner[canonical[body.index[t * 3 + 2]]];
  hidden = eroded;
  const bits = new Uint8Array(Math.ceil(triangles / 8));
  let n = 0;
  for (let t = 0; t < triangles; t++)
    if (hidden[t]) {
      bits[t >> 3] |= 1 << (t & 7);
      n++;
    }
  return { bits, count: n };
}

// ----- the lab coat, made from the body -----

/** The farthest crossing of a ray with the triangles, or -1. */
function farthestHit(grid, origin, direction, length) {
  let best = -1;
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    point = new THREE.Vector3(),
    hit = new THREE.Vector3();
  const ray = new THREE.Ray(origin, direction);
  const seen = new Set();
  for (let s = 0; s <= length; s += grid.cell * 0.5) {
    point.copy(origin).addScaledVector(direction, s);
    const key = `${Math.floor(point.x / grid.cell)},${Math.floor(point.y / grid.cell)},${Math.floor(point.z / grid.cell)}`;
    for (const t of grid.map.get(key) ?? []) {
      if (seen.has(t)) continue;
      seen.add(t);
      a.fromArray(grid.position, grid.index[t * 3] * 3);
      b.fromArray(grid.position, grid.index[t * 3 + 1] * 3);
      c.fromArray(grid.position, grid.index[t * 3 + 2] * 3);
      if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
      const d = hit.distanceTo(origin);
      if (d <= length && d > best) best = d;
    }
  }
  return best;
}

/** Parts in one set of arrays, for clearance and coverage tests. */
function mergeCloth(list) {
  const total = list.reduce((n, c) => n + c.position.length / 3, 0);
  const out = {
    position: new Float32Array(total * 3),
    normal: new Float32Array(total * 3),
    joints: new Uint32Array(total * 4),
    weights: new Float32Array(total * 4),
    index: new Uint32Array(list.reduce((n, c) => n + c.index.length, 0)),
  };
  let at = 0,
    atIndex = 0;
  for (const c of list) {
    out.position.set(c.position, at * 3);
    out.normal.set(c.normal, at * 3);
    out.joints.set(c.joints, at * 4);
    out.weights.set(
      c.weights instanceof Uint8Array ? Float32Array.from(c.weights, (w) => w / 255) : c.weights,
      at * 4,
    );
    for (let k = 0; k < c.index.length; k++) out.index[atIndex + k] = c.index[k] + at;
    atIndex += c.index.length;
    at += c.position.length / 3;
  }
  return out;
}

/**
 * Raise a ring of radii (one per column round a vertical axis, 0 for none) to its convex
 * hull, as a band pulled tight round them would lie.
 */
function convexRow(radii) {
  const columns = radii.length;
  const angleOf = (c) => ((c + 0.5) / columns) * Math.PI * 2 - Math.PI;
  const points = [];
  for (let c = 0; c < columns; c++)
    if (radii[c] > 0)
      points.push([Math.sin(angleOf(c)) * radii[c], Math.cos(angleOf(c)) * radii[c]]);
  if (points.length < columns * 0.6) return;
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [],
    upper = [];
  for (const p of points) {
    while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop();
    lower.push(p);
  }
  for (const p of [...points].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  for (let c = 0; c < columns; c++) {
    if (!radii[c]) continue;
    const dx = Math.sin(angleOf(c)),
      dz = Math.cos(angleOf(c));
    let best = 0;
    for (let e = 0; e < hull.length; e++) {
      const a = hull[e],
        b = hull[(e + 1) % hull.length];
      const ex = b[0] - a[0],
        ez = b[1] - a[1];
      const det = dx * -ez - dz * -ex;
      if (Math.abs(det) < 1e-9) continue;
      const t = (a[0] * -ez - a[1] * -ex) / det;
      const s = (dx * a[1] - dz * a[0]) / det;
      if (t > 0 && s >= -1e-6 && s <= 1 + 1e-6) best = Math.max(best, t);
    }
    radii[c] = Math.max(radii[c], best);
  }
}

const smoothstep = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Dr. Krosto's lab coat, made from the body it goes on, over the shirt and trousers
 * beneath it:
 *
 *  - the upper coat is the body's torso and arms lifted off the skin and relaxed like a
 *    membrane, so it spans the hollows between muscles instead of tracing them, then hung
 *    straight down from the chest and shoulder blades as cloth falls;
 *  - the sleeves are round tubes around each arm, a little wider than its widest part;
 *  - the front opens in a V to the chest with lapels turned back, and a collar stands at
 *    the back of the neck;
 *  - the skirt hangs from the waist to the knees, open down the front, each side panel
 *    moving more with its thigh the lower it hangs.
 *
 * Every vertex is skinned like the body beneath it.
 */
function labCoat(body, fitted) {
  const b = body.mesh;
  const count = b.position.length / 3;
  const J = (name) => body.names.indexOf(name);
  const group = (re) => new Set(body.names.flatMap((n, k) => (re.test(n) ? [k] : [])));
  const weightOf = (i, set) => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (set.has(b.joints[i * 4 + k])) w += b.weights[i * 4 + k];
    return w;
  };
  const head = group(/^(Head|neck_01)$/);
  const hands = group(/^(hand|thumb|index|middle|ring|pinky)/);
  const legs = group(/^(thigh|calf|foot|ball)/);
  const arms = group(/^(upperarm|lowerarm)/);
  const at = (name) => position(body.binds[J(name)]);
  const pelvisY = at('pelvis').y,
    neckY = at('neck_01').y;
  const hip = pelvisY + 0.02;
  const vBottom = neckY - 0.2;
  const knee = at('calf_l').y;
  /** Half the width of the V-neck at a height. */
  const vHalf = (y) => 0.075 * smoothstep(vBottom, neckY - 0.03, y) + 0.012 * (y > vBottom);

  // The shirt and trousers worn under the coat: it has to clear them as well.
  const under = mergeCloth(['peasant-body', 'peasant-legs'].map((id) => fitted.get(id)));
  const underGrid = new TriangleGrid(under.position, under.index, 0.03);

  // 1. Which body vertices the upper coat grows from.
  const keep = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const x = b.position[i * 3],
      y = b.position[i * 3 + 1],
      z = b.position[i * 3 + 2];
    keep[i] =
      y > hip - 0.05 &&
      weightOf(i, head) < 0.45 &&
      weightOf(i, hands) < 0.3 &&
      weightOf(i, legs) < 0.6 &&
      !(z > 0 && y > vBottom && Math.abs(x) < vHalf(y))
        ? 1
        : 0;
  }
  const triangles = [];
  for (let t = 0; t < b.index.length; t += 3)
    if (keep[b.index[t]] && keep[b.index[t + 1]] && keep[b.index[t + 2]])
      triangles.push(b.index[t], b.index[t + 1], b.index[t + 2]);
  const map = new Int32Array(count).fill(-1),
    order = [];
  for (const i of triangles) if (map[i] < 0) map[i] = order.push(i) - 1;
  const n = order.length;
  const base = new Float32Array(n * 3),
    normal = new Float32Array(n * 3),
    arm = new Float32Array(n);
  order.forEach((i, k) => {
    put(base, k, v3(b.position, i));
    put(normal, k, v3(b.normal, i).normalize());
    arm[k] = weightOf(i, arms);
  });
  const index = Uint32Array.from(triangles, (i) => map[i]);
  const { canonical, neighbours } = adjacency(base, index);

  // 2. How far each vertex has to stand off the skin: clear of the shirt beneath, and
  //    no farther than cloth could hang.
  const low = new Float32Array(n),
    high = new Float32Array(n),
    lift = new Float32Array(n);
  const origin = new THREE.Vector3(),
    direction = new THREE.Vector3();
  for (let k = 0; k < n; k++) {
    if (canonical[k] !== k) continue;
    direction.fromArray(normal, k * 3);
    origin.fromArray(base, k * 3).addScaledVector(direction, -0.02);
    const shirt = farthestHit(underGrid, origin, direction, 0.12);
    low[k] = Math.max(arm[k] > 0.5 ? 0.016 : 0.02, shirt > 0 ? shirt - 0.02 + 0.013 : 0);
    // Less lift toward the arms: there it would swing far out as the arm comes down.
    high[k] = 0.07 - 0.048 * smoothstep(0, 0.3, arm[k]);
    lift[k] = low[k];
  }
  const point = (k, target) =>
    target.fromArray(base, k * 3).addScaledVector(v3(normal, k), lift[k]);
  const relax = (passes) => {
    const p = new THREE.Vector3(),
      mean = new THREE.Vector3(),
      q = new THREE.Vector3();
    for (let pass = 0; pass < passes; pass++) {
      const next = new Float32Array(lift);
      for (let k = 0; k < n; k++) {
        if (canonical[k] !== k || neighbours[k].length < 3) continue;
        mean.set(0, 0, 0);
        for (const j of neighbours[k]) mean.add(point(j, q));
        mean.divideScalar(neighbours[k].length);
        const along = mean.sub(p.fromArray(base, k * 3)).dot(v3(normal, k));
        next[k] = THREE.MathUtils.clamp(lift[k] + 0.8 * (along - lift[k]), low[k], high[k]);
      }
      for (let k = 0; k < n; k++) lift[k] = next[canonical[k]];
    }
  };
  // 3. A membrane over the hollows.
  relax(260);

  // 4. Hang the torso straight down from where it is widest: in rows of height and
  //    columns around the body, the coat may come in only slowly going down.
  const rows = 64,
    columns = 48,
    top = neckY + 0.05,
    bottom = hip - 0.06;
  const rowOf = (y) =>
    Math.max(0, Math.min(rows - 1, Math.floor(((top - y) / (top - bottom)) * rows)));
  const columnOf = (x, z) =>
    Math.floor(((Math.atan2(x, z) / (Math.PI * 2) + 0.5) * columns + columns) % columns);
  const p = new THREE.Vector3();
  const axis = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    if (arm[k] > 0.3) continue;
    axis[0] += base[k * 3];
    axis[1] += base[k * 3 + 2];
    axis[2]++;
  }
  const center = Array.from({ length: rows }, () => [axis[0] / axis[2], axis[1] / axis[2]]);
  for (let pass = 0; pass < 3; pass++) {
    const reach = Array.from({ length: rows }, () => new Float32Array(columns));
    const radial = (k) => {
      point(k, p);
      const c = center[rowOf(p.y)];
      return {
        r: Math.hypot(p.x - c[0], p.z - c[1]),
        row: rowOf(p.y),
        column: columnOf(p.x - c[0], p.z - c[1]),
      };
    };
    for (let k = 0; k < n; k++) {
      if (arm[k] > 0.3 || canonical[k] !== k) continue;
      const { r, row, column } = radial(k);
      reach[row][column] = Math.max(reach[row][column], r);
    }
    const rowHeight = (top - bottom) / rows;
    // Across each row the cloth spans the hollows (the spine, between the shoulder blades,
    // the breastbone) as a band pulled round the torso would: its outline is convex.
    for (let row = 0; row < rows; row++) {
      if (top - row * rowHeight > neckY - 0.06) continue;
      convexRow(reach[row]);
    }
    for (let row = 1; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        // Below the chest only: the shoulders and the neck follow the body.
        const y = top - row * rowHeight;
        if (y > neckY - 0.12) continue;
        reach[row][column] = Math.max(reach[row][column], reach[row - 1][column] - 0.1 * rowHeight);
      }
    for (let k = 0; k < n; k++) {
      if (arm[k] > 0.3 || canonical[k] !== k) continue;
      const { r, row, column } = radial(k);
      const want = reach[row][column] - 0.004;
      if (r >= want) continue;
      point(k, p);
      const c = center[row];
      const out = new THREE.Vector3(p.x - c[0], 0, p.z - c[1]).normalize();
      const facing = Math.max(0.35, out.dot(v3(normal, k)));
      low[k] = Math.min(high[k], lift[k] + (want - r) / facing);
    }
    relax(60);
  }

  // 5. Sleeves: round tubes about each arm, as wide as its widest part nearer the shoulder.
  const position_ = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) put(position_, k, point(k, p));
  for (const side of ['l', 'r']) {
    const shoulder = at(`upperarm_${side}`),
      wrist = at(`hand_${side}`);
    const axis = wrist.clone().sub(shoulder);
    const length = axis.length();
    axis.normalize();
    const bins = 40,
      reach = new Float32Array(bins);
    const binOf = (t) => Math.max(0, Math.min(bins - 1, Math.floor((t / length) * bins)));
    const mine = (k) => Math.sign(base[k * 3]) === Math.sign(shoulder.x) && arm[k] > 0.3;
    const local = (k) => {
      const offset = v3(position_, k).sub(shoulder);
      const t = offset.dot(axis);
      const r = offset.addScaledVector(axis, -t);
      return { t, r };
    };
    for (let k = 0; k < n; k++) {
      if (!mine(k)) continue;
      const offset = v3(base, k).sub(shoulder);
      const t = offset.dot(axis);
      if (t < 0.1) continue;
      const bin = binOf(t);
      reach[bin] = Math.max(reach[bin], offset.addScaledVector(axis, -t).length());
    }
    const first = reach.findIndex((r) => r > 0);
    for (let bin = 0; bin < first; bin++) reach[bin] = reach[first];
    for (let bin = 1; bin < bins; bin++)
      reach[bin] = Math.max(reach[bin], reach[bin - 1] - 0.3 * (length / bins));
    for (let pass = 0; pass < 2; pass++)
      for (let bin = 1; bin < bins - 1; bin++)
        reach[bin] = (reach[bin - 1] + reach[bin] * 2 + reach[bin + 1]) / 4;
    for (let k = 0; k < n; k++) {
      if (!mine(k)) continue;
      const { t, r } = local(k);
      if (t < 0) continue;
      if (!reach[binOf(t)]) continue;
      // Round, but never inside the vertex's own clearance (over the shirt's sleeve).
      const own = v3(base, k)
        .addScaledVector(v3(normal, k), low[k])
        .sub(shoulder)
        .addScaledVector(axis, -t)
        .length();
      const want = Math.max(reach[binOf(t)] + 0.016, own);
      const blend = smoothstep(0.3, 0.75, arm[k]) * smoothstep(-0.01, 0.07, t);
      const target = shoulder.clone().addScaledVector(axis, t).addScaledVector(r.normalize(), want);
      put(position_, k, v3(position_, k).lerp(target, blend));
    }
  }
  for (let k = 0; k < n; k++)
    if (canonical[k] !== k) put(position_, k, v3(position_, canonical[k]));

  // 6. Straighten the neckline: the cut follows the body's triangles, so it zigzags.
  const edges = new Map();
  for (let t = 0; t < index.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = canonical[index[t + e]],
        c = canonical[index[t + ((e + 1) % 3)]];
      const key = a < c ? `${a},${c}` : `${c},${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  const isNeck = (k) => {
    const y = base[k * 3 + 1];
    return y > vBottom - 0.02 && Math.abs(base[k * 3]) < 0.17 && arm[k] < 0.3;
  };
  const rim = new Map();
  for (const [key, uses] of edges) {
    if (uses !== 1) continue;
    const [a, c] = key.split(',').map(Number);
    if (!isNeck(a) || !isNeck(c)) continue;
    if (!rim.has(a)) rim.set(a, []);
    if (!rim.has(c)) rim.set(c, []);
    rim.get(a).push(c);
    rim.get(c).push(a);
  }
  for (let pass = 0; pass < 8; pass++) {
    const next = new Map();
    for (const [k, list] of rim) {
      if (list.length !== 2) continue;
      const mean = v3(position_, list[0]).add(v3(position_, list[1])).multiplyScalar(0.5);
      next.set(k, v3(position_, k).lerp(mean, 0.5));
    }
    for (const [k, v] of next) put(position_, k, v);
  }
  for (let k = 0; k < n; k++)
    if (canonical[k] !== k) put(position_, k, v3(position_, canonical[k]));

  // 7. The collar: a band turned down over the coat all round the neckline, lying on the
  //    shoulders at the back and turned back as lapels down the V. It follows the
  //    neckline smoothed and evenly resampled, not the body's triangle edges.
  const loop = [];
  {
    const start = [...rim.keys()].find((k) => rim.get(k).length === 2);
    let previous = -1,
      current = start;
    do {
      loop.push(current);
      const next = rim.get(current).find((k) => k !== previous && rim.get(k)?.length === 2);
      previous = current;
      current = next;
    } while (current !== undefined && current !== start && loop.length < 2000);
  }
  let path = loop.map((k) => v3(position_, k));
  for (let pass = 0; pass < 30; pass++)
    path = path.map((v, i) =>
      v
        .clone()
        .multiplyScalar(0.5)
        .addScaledVector(path[(i + path.length - 1) % path.length], 0.25)
        .addScaledVector(path[(i + 1) % path.length], 0.25),
    );
  const lengths = [0];
  for (let i = 1; i <= path.length; i++)
    lengths.push(lengths[i - 1] + path[i % path.length].distanceTo(path[i - 1]));
  const perimeter = lengths[path.length];
  const samples = 96;
  const nearestCoat = (v) => {
    let best = 0,
      bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const d = v.distanceToSquared(v3(position_, k));
      if (d < bestD) ((bestD = d), (best = k));
    }
    return best;
  };
  const collar = { position: [], source: [], index: [] };
  const neckCenter = at('neck_01');
  for (let s = 0; s < samples; s++) {
    const want = (s / samples) * perimeter;
    let i = 0;
    while (lengths[i + 1] < want) i++;
    const f = (want - lengths[i]) / (lengths[i + 1] - lengths[i] || 1);
    const point = path[i].clone().lerp(path[(i + 1) % path.length], f);
    const tangent = path[(i + 1) % path.length].clone().sub(path[i]).normalize();
    const k = nearestCoat(point);
    const surfaceNormal = v3(normal, k);
    // Across the band, along the coat, away from the opening.
    const across = surfaceNormal.clone().cross(tangent).normalize();
    const away = point.clone().sub(neckCenter);
    away.y = Math.min(away.y, 0);
    if (across.dot(away) < 0) across.negate();
    const front = point.z > neckCenter.z + 0.02;
    // Lapels narrow to nothing at the bottom of the V; the back collar is a little wider.
    const width = front ? 0.04 * smoothstep(vBottom + 0.005, vBottom + 0.07, point.y) : 0.036;
    const inner = point.clone().addScaledVector(surfaceNormal, 0.006);
    // Laid on the coat: the shoulders slope away under the band.
    const under_ = nearestCoat(point.clone().addScaledVector(across, width));
    const outer = v3(position_, under_)
      .lerp(point.clone().addScaledVector(across, width), 0.35)
      .addScaledVector(v3(normal, under_), 0.009);
    collar.position.push(...inner.toArray(), ...outer.toArray());
    collar.source.push(order[k], order[under_]);
  }
  for (let s = 0; s < samples; s++) {
    const a = s * 2,
      c = ((s + 1) % samples) * 2;
    collar.index.push(a, c, c + 1, a, c + 1, a + 1);
  }

  // 8. The skirt, from the waist to the knee.
  const skirtTop = hip + 0.06,
    hem = knee - 0.03;
  const hipCenter = new THREE.Vector2();
  {
    let total = 0;
    for (let i = 0; i < count; i++)
      if (Math.abs(b.position[i * 3 + 1] - hip) < 0.03) {
        hipCenter.x += b.position[i * 3];
        hipCenter.y += b.position[i * 3 + 2];
        total++;
      }
    hipCenter.divideScalar(total);
  }
  const clouds = [b.position, under.position, position_];
  const reachAt = (angle, lowY, highY, coatOnly) => {
    const dx = Math.sin(angle),
      dz = Math.cos(angle);
    let best = 0.08;
    clouds.forEach((cloud, which) => {
      if (coatOnly && which !== 2) return;
      for (let i = 0; i < cloud.length / 3; i++) {
        const y = cloud[i * 3 + 1];
        if (y < lowY || y > highY) continue;
        if (which === 0 && weightOf(i, arms) + weightOf(i, hands) > 0.3) continue;
        if (which === 2 && arm[i] > 0.3) continue;
        const x = cloud[i * 3] - hipCenter.x,
          z = cloud[i * 3 + 2] - hipCenter.y;
        const along = x * dx + z * dz;
        if (Math.abs(-x * dz + z * dx) < (coatOnly ? 0.025 : 0.04) && along > best) best = along;
      }
    });
    return best;
  };
  const skirtRows = 14,
    skirtColumns = 84;
  const opening = (t) => 0.04 + 0.13 * t;
  const angleOf = (c, t) => opening(t) + (c / skirtColumns) * (Math.PI * 2 - opening(t) * 2);
  const radii = [];
  for (let r = 0; r <= skirtRows; r++) {
    const t = r / skirtRows;
    const y = skirtTop + (hem - skirtTop) * t;
    const row = [];
    for (let c = 0; c <= skirtColumns; c++)
      row.push(
        // It starts on the upper coat itself, so no ledge shows at the waist.
        r === 0
          ? reachAt(angleOf(c, t), y - 0.02, y + 0.02, true) + 0.002
          : reachAt(angleOf(c, t), y - 0.04, y + 0.04, false) +
              0.006 +
              0.018 * smoothstep(0, 0.3, t) +
              0.02 * t +
              // Room over the thighs, which come up against the cloth in a stride.
              0.022 * Math.max(0, Math.cos(angleOf(c, t))) * smoothstep(0.1, 0.5, t),
      );
    if (r > 0)
      for (let c = 0; c <= skirtColumns; c++)
        row[c] = Math.max(row[c], radii[r - 1][c] - 0.12 * ((skirtTop - hem) / skirtRows));
    for (let pass = 0; pass < 4; pass++)
      for (let c = 0; c <= skirtColumns; c++)
        row[c] = (row[Math.max(0, c - 1)] + row[c] * 2 + row[Math.min(skirtColumns, c + 1)]) / 4;
    radii.push(row);
  }
  for (let pass = 0; pass < 3; pass++)
    for (let r = 1; r < skirtRows; r++)
      for (let c = 0; c <= skirtColumns; c++)
        radii[r][c] = Math.max(
          radii[r][c],
          (radii[r - 1][c] + radii[r][c] * 2 + radii[r + 1][c]) / 4,
        );
  const pelvis = J('pelvis'),
    thighL = J('thigh_l'),
    thighR = J('thigh_r');
  const leftSign = Math.sign(at('thigh_l').x);
  const skirt = { position: [], uv: [], joints: [], weights: [], index: [] };
  for (let r = 0; r <= skirtRows; r++) {
    const t = r / skirtRows;
    const y = skirtTop + (hem - skirtTop) * t;
    for (let c = 0; c <= skirtColumns; c++) {
      const angle = angleOf(c, t);
      // Cloth hanging from the waist falls in folds, deeper toward the hem and never inward,
      // where the legs are; none at the front edges, which are stitched flat.
      const edge = smoothstep(0, 0.35, Math.min(angle, Math.PI * 2 - angle) - opening(t));
      const fold =
        0.5 + 0.5 * Math.cos(angle * 11 + 0.9 * Math.sin(angle * 3) + 0.5 * Math.sin(t * 4));
      const radius =
        radii[r][c] * (1 + 0.05 * t * t) + 0.026 * fold * fold * edge * smoothstep(0.1, 0.9, t);
      const x = hipCenter.x + Math.sin(angle) * radius,
        z = hipCenter.y + Math.cos(angle) * radius;
      skirt.position.push(x, y, z);
      skirt.uv.push(angle / (Math.PI * 2), (y - hem) / (top - hem));
      const front = Math.max(0, Math.cos(angle));
      // Low down the panels go with the legs, as a coat with a back vent does, so they
      // neither let a stride through nor hang through a chair's seat.
      const leg = Math.min(0.9, smoothstep(-0.3 * front, 0.6, t) * (0.82 + 0.08 * front));
      const left = smoothstep(-0.06, 0.06, x * leftSign);
      skirt.joints.push(pelvis, thighL, thighR, 0);
      skirt.weights.push(1 - leg, leg * left, leg * (1 - left), 0);
    }
  }
  for (let r = 0; r < skirtRows; r++)
    for (let c = 0; c < skirtColumns; c++) {
      const a = r * (skirtColumns + 1) + c,
        d = a + skirtColumns + 1;
      skirt.index.push(a, d, a + 1, a + 1, d, d + 1);
    }

  // 9. One mesh: upper coat, collar and lapels, skirt.
  const collarCount = collar.position.length / 3,
    skirtCount = skirt.position.length / 3;
  const total = n + collarCount + skirtCount;
  const out = {
    position: new Float32Array(total * 3),
    normal: new Float32Array(total * 3),
    uv: new Float32Array(total * 2),
    joints: new Uint32Array(total * 4),
    weights: new Float32Array(total * 4),
    index: new Uint32Array(index.length + collar.index.length + skirt.index.length),
  };
  out.position.set(position_);
  out.position.set(collar.position, n * 3);
  out.position.set(skirt.position, (n + collarCount) * 3);
  const skinFrom = (k, i) => {
    for (let c = 0; c < 4; c++) {
      out.joints[k * 4 + c] = b.joints[i * 4 + c];
      out.weights[k * 4 + c] = b.weights[i * 4 + c];
    }
  };
  // Skin the upper coat like the body beneath, then smooth it across the cloth so it
  // bends as one piece instead of copying each muscle's bulge (the sleeves stay put).
  let skin = order.map((i) => {
    const m = new Map();
    for (let c = 0; c < 4; c++)
      if (b.weights[i * 4 + c] > 0) m.set(b.joints[i * 4 + c], b.weights[i * 4 + c]);
    return m;
  });
  for (let pass = 0; pass < 12; pass++) {
    const next = skin.slice();
    for (let k = 0; k < n; k++) {
      if (canonical[k] !== k || arm[k] > 0.6 || !neighbours[k].length) continue;
      const mean = new Map();
      for (const [joint, w] of skin[k]) mean.set(joint, 0.5 * w);
      const share = 0.5 / neighbours[k].length;
      for (const j of neighbours[k])
        for (const [joint, w] of skin[j]) mean.set(joint, (mean.get(joint) ?? 0) + share * w);
      next[k] = mean;
    }
    skin = next.map((_, k) => next[canonical[k]]);
  }
  const skinCoat = (k, m) => {
    const top4 = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top4.reduce((s, [, w]) => s + w, 0);
    for (let c = 0; c < 4; c++) {
      out.joints[k * 4 + c] = top4[c]?.[0] ?? 0;
      out.weights[k * 4 + c] = top4[c] ? top4[c][1] / sum : 0;
    }
  };
  skin.forEach((m, k) => skinCoat(k, m));
  collar.source.forEach((i, j) =>
    map[i] >= 0 ? skinCoat(n + j, skin[map[i]]) : skinFrom(n + j, i),
  );
  out.joints.set(skirt.joints, (n + collarCount) * 4);
  out.weights.set(skirt.weights, (n + collarCount) * 4);
  out.index.set(index);
  out.index.set(
    collar.index.map((i) => i + n),
    index.length,
  );
  out.index.set(
    skirt.index.map((i) => i + n + collarCount),
    index.length + collar.index.length,
  );
  // Cloth coordinates: around the body and up it (the texture puts buttons and pockets
  // where they belong); the sleeves and collar sample plain cloth.
  for (let k = 0; k < n + collarCount; k++) {
    const x = out.position[k * 3],
      y = out.position[k * 3 + 1],
      z = out.position[k * 3 + 2];
    const onArm = k < n ? arm[k] > 0.3 : false;
    if (onArm || k >= n) {
      out.uv[k * 2] = 0.9 + 0.04 * Math.abs(x);
      out.uv[k * 2 + 1] = 0.96 + 0.02 * z;
    } else {
      out.uv[k * 2] = Math.atan2(x - hipCenter.x, z - hipCenter.y) / (Math.PI * 2) + 0.5;
      out.uv[k * 2 + 1] = (y - hem) / (top - hem);
    }
  }
  out.uv.set(
    skirt.uv.map((v, k) => (k % 2 ? v : (v + 0.5) % 1)),
    (n + collarCount) * 2,
  );
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(out.position, 3));
  geometry.setIndex(new THREE.BufferAttribute(out.index, 1));
  geometry.computeVertexNormals();
  out.normal.set(geometry.getAttribute('normal').array);
  // The upper coat's seams (welded vertices) share one normal.
  const normals = out.normal;
  const sum = new Map();
  for (let k = 0; k < n; k++) {
    const c = canonical[k];
    const s = sum.get(c) ?? new THREE.Vector3();
    sum.set(c, s.add(v3(normals, k)));
  }
  for (let k = 0; k < n; k++) put(normals, k, sum.get(canonical[k]).clone().normalize());
  return out;
}

// ----- writing the fitted parts -----

const PARTS = {
  'peasant-arms': 'Peasant_Arms',
  'peasant-body': 'Peasant_Body',
  'peasant-legs': 'Peasant_Legs',
  'peasant-feet': 'Peasant_Feet',
  'ranger-arms': 'Ranger_Arms',
  'ranger-bracers': 'Ranger_Arms_Bracer',
  'ranger-body': 'Ranger_Body',
  'ranger-belts': 'Ranger_Body_Belts',
  'ranger-legs': 'Ranger_Legs',
  'ranger-boots': 'Ranger_Feet_Boots',
  'ranger-kneepads': { male: 'Ranger_Feet_KneePads', female: 'Ranger_Feet_Kneepads' },
  'ranger-pauldron': { male: 'Ranger_Acc_Pauldron', female: 'Ranger_Acc_Pauldrons' },
  'ranger-hood': 'Ranger_Head_Hood',
};
/** Accessories sit over other clothes, so they are cleared against those too. */
const OVER = {
  'ranger-bracers': ['ranger-arms'],
  'ranger-belts': ['ranger-body', 'ranger-legs'],
  'ranger-kneepads': ['ranger-legs', 'ranger-boots'],
  'ranger-pauldron': ['ranger-body', 'ranger-arms'],
  'ranger-hood': ['ranger-body'],
};
const GAPS = {
  'peasant-feet': 0.005,
  'ranger-boots': 0.005,
  'ranger-hood': 0.012,
};

function fitBody(gender) {
  const title = gender === 'male' ? 'Male' : 'Female';
  const file = new URL(`Superhero_${title}_FullBody.gltf`, BODIES);
  const read = readSkinned(file, (name) => /superhero/i.test(name));
  const mesh = read.meshes[0];
  const body = {
    ...read,
    mesh,
    surface: surface(mesh.position, mesh.normal),
  };
  body.mesh.adjacency = adjacency(mesh.position, mesh.index);
  body.vertexGrid = new Grid(mesh.position, 0.03);
  const fitted = new Map();
  for (const [id, files] of Object.entries(PARTS)) {
    const name = typeof files === 'string' ? files : files[gender];
    const part = readSkinned(new URL(`${title}_${name}.gltf`, SOURCE));
    let cloth = part.meshes[0];
    cloth = transfer(cloth, part, body);
    const under = (OVER[id] ?? []).map((other) => fitted.get(other)).filter(Boolean);
    const target = under.length
      ? mergeSurfaces([body.surface, ...under.map((u) => surface(u.position, u.normal))])
      : body.surface;
    cloth = clear(cloth, target, GAPS[id] ?? (under.length ? 0.006 : 0.009));
    cloth = weightsFromBody(cloth, body);
    fitted.set(id, cloth);
  }
  fitted.set('labcoat', labCoat(body, fitted));
  return { body, fitted, title };
}

function write({ body, fitted, title, matrices }) {
  const source = body.json;
  const chunks = [];
  let length = 0;
  const views = [],
    accessors = [];
  const add = (array, type, componentType, target, extra = {}) => {
    while (length % 4) {
      chunks.push(new Uint8Array(1));
      length++;
    }
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    views.push({
      buffer: 0,
      byteOffset: length,
      byteLength: bytes.byteLength,
      ...(target ? { target } : {}),
    });
    chunks.push(bytes);
    length += bytes.byteLength;
    accessors.push({
      bufferView: views.length - 1,
      componentType,
      count: array.length / COMPONENTS[type],
      type,
      ...extra,
    });
    return accessors.length - 1;
  };
  // The game skeleton, as in the body file: joints, root and the armature.
  const nodes = source.nodes.map((node) => {
    const copy = { ...node };
    delete copy.mesh;
    delete copy.skin;
    return copy;
  });
  const armature = nodes.findIndex((n) => n.name === 'Armature');
  nodes[armature].children = nodes[armature].children.filter(
    (c) => source.nodes[c].mesh === undefined,
  );
  const ibm = new Float32Array(body.binds.length * 16);
  body.binds.forEach((m, k) =>
    m
      .clone()
      .invert()
      .toArray(ibm, k * 16),
  );
  const skin = {
    joints: source.skins[0].joints,
    inverseBindMatrices: add(ibm, 'MAT4', 5126),
  };
  const meshes = [],
    materials = [{ name: 'Peasant' }, { name: 'Ranger' }, { name: 'Coat' }];
  const report = [];
  const covers = new Map();
  for (const [id, cloth] of fitted) {
    const count = cloth.position.length / 3;
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++)
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], cloth.position[i * 3 + k]);
        max[k] = Math.max(max[k], cloth.position[i * 3 + k]);
      }
    const joints = new Uint8Array(cloth.joints.length);
    joints.set(cloth.joints);
    let weights = cloth.weights;
    if (!(weights instanceof Uint8Array)) weights = rebindWeights(weights);
    const attributes = {
      POSITION: add(new Float32Array(cloth.position), 'VEC3', 5126, 34962, { min, max }),
      NORMAL: add(new Float32Array(cloth.normal), 'VEC3', 5126, 34962),
      TEXCOORD_0: add(new Float32Array(cloth.uv), 'VEC2', 5126, 34962),
      JOINTS_0: add(joints, 'VEC4', 5121, 34962),
      WEIGHTS_0: add(weights, 'VEC4', 5121, 34962, { normalized: true }),
    };
    const index = count > 65535 ? new Uint32Array(cloth.index) : new Uint16Array(cloth.index);
    const cover = covered(body.mesh, cloth, matrices, ...reachOf(id, max));
    covers.set(id, cover.bits);
    meshes.push({
      name: id,
      primitives: [
        {
          attributes,
          indices: add(index, 'SCALAR', count > 65535 ? 5125 : 5123, 34963),
          material: id === 'labcoat' ? 2 : id.startsWith('ranger') ? 1 : 0,
        },
      ],
      extras: { cover: Buffer.from(cover.bits).toString('base64') },
    });
    nodes.push({ name: id, mesh: meshes.length - 1, skin: 0 });
    nodes[armature].children.push(nodes.length - 1);
    report.push(`${id} ${count} vertices, hides ${cover.count} body triangles`);
  }
  // What each set of parts hides together: a vest and its sleeves take turns to cover the
  // armpit as the arms move, which neither does alone in every pose.
  const sets = {};
  for (const parts of PART_SETS) {
    const joint = parts.filter((id) => !SEPARATE.has(id));
    const bits = joint.length
      ? covered(body.mesh, mergeCloth(joint.map((id) => fitted.get(id))), matrices).bits
      : new Uint8Array(covers.values().next().value.length);
    for (const id of parts) if (SEPARATE.has(id)) covers.get(id).forEach((b, k) => (bits[k] |= b));
    sets[partSetKey(parts)] = Buffer.from(bits).toString('base64');
    report.push(`set ${partSetKey(parts)} hides ${bits.reduce((n, b) => n + popcount(b), 0)}`);
  }
  const bin = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  const json = {
    asset: { version: '2.0', generator: 'Solstice fit-outfits' },
    scene: 0,
    scenes: [{ nodes: [armature] }],
    nodes,
    skins: [skin],
    meshes,
    materials,
    accessors,
    bufferViews: views,
    buffers: [{ uri: `${title}.bin`, byteLength: bin.length }],
    extras: { bodyTriangles: body.mesh.index.length / 3, covers: sets },
  };
  writeFileSync(new URL(`${title}.gltf`, OUT), JSON.stringify(json));
  writeFileSync(new URL(`${title}.bin`, OUT), bin);
  console.log(`${title}:\n  ${report.join('\n  ')}`);
}

/** Footwear and the hood keep their own reach rules, so they are tested on their own. */
const SEPARATE = new Set(['peasant-feet', 'ranger-boots', 'ranger-hood']);
function reachOf(id, max) {
  if (id === 'ranger-hood') return [0.06];
  if (id === 'peasant-feet' || id === 'ranger-boots') return [0.1, max[1] - 0.09];
  return [0.1];
}
function popcount(b) {
  let n = 0;
  for (; b; b >>= 1) n += b & 1;
  return n;
}

function rebindWeights(weights) {
  const out = new Uint8Array(weights.length);
  for (let i = 0; i < weights.length / 4; i++) {
    let total = 0;
    for (let k = 0; k < 4; k++) total += weights[i * 4 + k];
    let left = 255;
    for (let k = 0; k < 4; k++) {
      const w = k === 3 ? left : Math.round((weights[i * 4 + k] / (total || 1)) * 255);
      out[i * 4 + k] = Math.max(0, Math.min(left, w));
      left -= out[i * 4 + k];
    }
  }
  return out;
}

for (const gender of process.env.FIT_ONLY ? [process.env.FIT_ONLY] : ['male', 'female']) {
  const fitted = fitBody(gender);
  const matrices = await poses(new URL(`Superhero_${fitted.title}_FullBody.gltf`, BODIES));
  write({ ...fitted, matrices });
}
