import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Position2D } from '../core/types.js';
/**
 * World-space texture mapping for photographed surfaces: `u` and `v` are meters per
 * texture repeat. With `align`, each piece starts its pattern at its own corner, so a
 * facade with windows begins with a whole window bay at every building edge.
 */
export interface WorldUV {
  u: number;
  v: number;
  align?: boolean;
  /** Height where the vertical pattern starts, e.g. the first upper-floor line. */
  vOffset?: number;
}
export function worldUV(geometry: THREE.BufferGeometry, { u, v, align, vOffset = 0 }: WorldUV) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const position = geometry.attributes.position,
    normal = geometry.attributes.normal;
  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) - (align ? box.min.x : 0),
      y = position.getY(i),
      z = position.getZ(i) - (align ? box.min.z : 0);
    const nx = normal.getX(i),
      ny = normal.getY(i),
      nz = normal.getZ(i);
    if (Math.abs(ny) > 0.7) {
      uvs[i * 2] = x / u;
      uvs[i * 2 + 1] = z / u;
    } else {
      // Distance along the face from the viewer's left, so walls are never mirrored and
      // slanted walls keep their proportions.
      const length = Math.hypot(nx, nz) || 1;
      uvs[i * 2] = (x * nz - z * nx) / length / u;
      uvs[i * 2 + 1] = (y - vOffset) / v;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}
/** Side of the square cells that shadow casters are merged into. */
export const SHADOW_CHUNK = 120;
const mergeNormal = new THREE.Matrix3();
const chunkOf = (x: number, z: number) =>
  `${Math.floor(x / SHADOW_CHUNK)},${Math.floor(z / SHADOW_CHUNK)}`;
export const SHADOW_PROXY = new THREE.MeshBasicMaterial({ color: 0x000000 });

/** A mesh that only casts shadows, switched on near the player. */
export interface ShadowCaster {
  mesh: THREE.Mesh;
  x: number;
  z: number;
}
/** Make a mesh draw nothing for the camera but render fully into shadow maps. */
export function shadowOnly(mesh: THREE.Mesh) {
  const geometry = mesh.geometry;
  mesh.onBeforeRender = () => geometry.setDrawRange(0, 0);
  mesh.onBeforeShadow = () => geometry.setDrawRange(0, Infinity);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.visible = false;
  return mesh;
}

/**
 * The same few shapes (a unit box, a cylinder) are placed thousands of times: copied (and
 * unrolled, without an index) once, and again only if the shape itself has been changed.
 */
const shapes = new WeakMap<
  THREE.BufferGeometry,
  { version: number; shape: THREE.BufferGeometry }
>();
function shapeOf(geometry: THREE.BufferGeometry) {
  const version =
    (geometry.attributes.position as THREE.BufferAttribute).version +
    (geometry.index?.version ?? 0);
  const known = shapes.get(geometry);
  if (known && known.version === version) return known.shape;
  const shape = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  shapes.set(geometry, { version, shape });
  return shape;
}

/**
 * Once static geometry is on the graphics card nothing reads it back (it is never
 * raycast, and a lost context means reloading the game), so the copy kept in memory is
 * let go after upload. The bounds used for culling are worked out first.
 */
function release(geometry: THREE.BufferGeometry) {
  geometry.computeBoundingSphere();
  const drop = function (this: { array: unknown }) {
    this.array = null;
  };
  for (const attribute of Object.values(geometry.attributes))
    (attribute as THREE.BufferAttribute).onUpload(drop);
  geometry.index?.onUpload(drop);
  return geometry;
}

export interface BatchOptions {
  /**
   * Split by square cells of this side as well as by material: for scenery that is only
   * drawn near the player (shop fittings, ladders, the rocks of the far ranges).
   */
  chunk?: number;
  /** Where the cells start, so that they line up with the city's blocks. */
  origin?: number;
  /** How near the player a cell is drawn, from its edge. */
  range?: number;
  /** Cells cast their own shadows (only those in the sun's shadow box are drawn into it). */
  shadows?: boolean;
}
/** A shape moved into place, and where that is. */
interface Piece {
  geometry: THREE.BufferGeometry;
  x: number;
  z: number;
}
/** A material with more triangles than this over the whole map is drawn by area. */
const HEAVY = 2500;
/** Side of those areas, m. */
const AREA = 700;
/**
 * What one draw call each should hold. Most materials are light enough to be one piece
 * wherever they are; the heavy ones are cut up, so what is behind the camera is left out.
 */
function areas(pieces: readonly Piece[]) {
  let corners = 0;
  for (const { geometry } of pieces) corners += geometry.attributes.position!.count;
  if (corners < HEAVY * 3) return [pieces.map((piece) => piece.geometry)];
  const cells = new Map<string, THREE.BufferGeometry[]>();
  for (const { geometry, x, z } of pieces) {
    // Downtown falls into four areas around its middle.
    const key = `${Math.floor(x / AREA)},${Math.floor(z / AREA)}`;
    const cell = cells.get(key);
    if (cell) cell.push(geometry);
    else cells.set(key, [geometry]);
  }
  return [...cells.values()];
}
/** Where one shape goes, kept until its cell is built. */
interface Placement {
  shape: THREE.BufferGeometry;
  material: THREE.Material;
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotationY: number;
  rotationZ: number;
  keepUV: boolean;
}
/** A cell of a chunked batch: what goes in it, and its meshes while it is built. */
interface Cell {
  key: string;
  x: number;
  z: number;
  half: number;
  placements: Placement[];
  meshes: THREE.Mesh[] | null;
  shown: boolean;
  /** What is still to be made of a cell being got ready ahead of the player. */
  slices: Slice[] | null;
  ready: THREE.Mesh[];
}
/** As much of one material as goes to the graphics card at once. */
interface Slice {
  material: THREE.Material;
  placements: Placement[];
}
/** Corners in a slice, about: a millisecond or two of work. */
const SLICE = 24000,
  /** How far beyond its range a cell is got ready, m. */
  AHEAD = 60;

/**
 * Merge static scenery by material: one draw per material for the camera. Shadows are
 * cast by separate per-cell meshes that merge every opaque material together, so the
 * sun's shadow pass only draws the few cells around the player, a draw call each.
 *
 * With `chunk`, scenery is kept by cell instead, and a cell's meshes are only built once
 * the player comes within range of it, and let go of again once they are well past: the
 * fittings of hundreds of shops are never all in memory at once.
 */
export class StaticBatch {
  groups: Map<THREE.Material, Piece[]>;
  readonly shadows = new Map<string, THREE.BufferGeometry[]>();
  readonly casters: ShadowCaster[] = [];
  private readonly cells = new Map<string, Cell>();
  private scene: THREE.Scene | null = null;
  /** Cells just out of range, to be got ready. */
  private readonly coming: { cell: Cell; distance: number }[] = [];
  matrix: THREE.Matrix4;
  quaternion: THREE.Quaternion;
  private readonly euler = new THREE.Euler();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  constructor(readonly options: BatchOptions = {}) {
    this.groups = new Map();
    this.matrix = new THREE.Matrix4();
    this.quaternion = new THREE.Quaternion();
  }
  add(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = 1,
    sz = 1,
    rotationY = 0,
    rotationZ = 0,
  ) {
    // Three's primitives mix indexed and non-indexed geometry. Normalize before
    // batching so boxes, palm fronds, and tree crowns can share one material.
    const shape = shapeOf(geometry),
      keepUV = !!geometry.userData.keepUV;
    const chunk = this.options.chunk;
    if (chunk) {
      const origin = this.options.origin ?? 0;
      const cx = Math.floor((x - origin) / chunk),
        cz = Math.floor((z - origin) / chunk);
      const key = `${cx},${cz}`;
      let cell = this.cells.get(key);
      if (!cell) {
        cell = {
          key,
          x: origin + (cx + 0.5) * chunk,
          z: origin + (cz + 0.5) * chunk,
          half: chunk / 2,
          placements: [],
          meshes: null,
          shown: false,
          slices: null,
          ready: [],
        };
        this.cells.set(key, cell);
      }
      cell.placements.push({ shape, material, x, y, z, sx, sy, sz, rotationY, rotationZ, keepUV });
      return;
    }
    const copy = this.place(shape, material, x, y, z, sx, sy, sz, rotationY, rotationZ, keepUV);
    if (!this.groups.has(material)) this.groups.set(material, []);
    this.groups.get(material)!.push({ geometry: copy, x, z });
    if (!material.userData.noShadow && !material.transparent) {
      const caster = new THREE.BufferGeometry();
      caster.setAttribute('position', copy.getAttribute('position'));
      const key = chunkOf(x, z);
      if (!this.shadows.has(key)) this.shadows.set(key, []);
      this.shadows.get(key)!.push(caster);
    }
  }
  /** A copy of a shape moved, turned and scaled into place, with its world texture mapping. */
  private place(
    shape: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rotationY: number,
    rotationZ: number,
    keepUV: boolean,
  ) {
    const copy = shape.clone();
    this.quaternion.setFromEuler(this.euler.set(0, rotationY, rotationZ));
    this.matrix.compose(this.position.set(x, y, z), this.quaternion, this.scale.set(sx, sy, sz));
    copy.applyMatrix4(this.matrix);
    const uv = material.userData.uv as WorldUV | undefined;
    if (uv && !keepUV) worldUV(copy, uv);
    return copy;
  }
  build(scene: THREE.Scene) {
    this.scene = scene;
    for (const [material, pieces] of this.groups)
      for (const geometries of areas(pieces)) {
        const merged = mergeGeometries(geometries);
        if (!merged)
          throw new Error(`Could not merge static geometry for material ${material.id}.`);
        const mesh = new THREE.Mesh(release(merged), material);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        scene.add(mesh);
        geometries.forEach((geometry) => geometry.dispose());
      }
    for (const [key, geometries] of this.shadows) {
      const merged = mergeGeometries(geometries);
      if (!merged) continue;
      const caster = shadowOnly(new THREE.Mesh(release(merged), SHADOW_PROXY));
      caster.name = `Shadow caster ${key}`;
      caster.matrixAutoUpdate = false;
      scene.add(caster);
      const [cx, cz] = key.split(',').map(Number);
      this.casters.push({
        mesh: caster,
        x: (cx + 0.5) * SHADOW_CHUNK,
        z: (cz + 0.5) * SHADOW_CHUNK,
      });
    }
    this.groups.clear();
    this.shadows.clear();
  }
  /**
   * Chunked: draw the cells within range of `focus`, building those that have come into
   * range, and let go of those a cell or more beyond it.
   */
  show(focus: Position2D) {
    const range = this.options.range ?? Infinity,
      keep = range + (this.options.chunk ?? 0);
    this.coming.length = 0;
    for (const cell of this.cells.values()) {
      const dx = Math.max(0, Math.abs(focus.x - cell.x) - cell.half),
        dz = Math.max(0, Math.abs(focus.z - cell.z) - cell.half);
      const distance = Math.hypot(dx, dz);
      if (distance < range) {
        if (!cell.meshes) this.buildCell(cell);
        if (!cell.shown) for (const mesh of cell.meshes!) mesh.visible = true;
        cell.shown = true;
      } else if (distance > Math.max(keep, range + AHEAD)) {
        if (cell.meshes || cell.slices) this.dropCell(cell);
      } else if (!cell.meshes) {
        if (distance < range + AHEAD) this.coming.push({ cell, distance });
      } else if (cell.shown) {
        for (const mesh of cell.meshes) mesh.visible = false;
        cell.shown = false;
      }
    }
  }
  /**
   * Make one slice of the nearest cell that is coming into range, and draw it once so that
   * it is on the graphics card by the time it is seen. Once a frame; whether there was one.
   */
  advance() {
    let next: Cell | null = null,
      nearest = Infinity;
    for (const { cell, distance } of this.coming)
      if (!cell.meshes && distance < nearest) {
        next = cell;
        nearest = distance;
      }
    if (!next) return false;
    const cell = next;
    cell.slices ??= this.slice(cell);
    const slice = cell.slices.pop();
    if (slice) {
      const mesh = this.makeSlice(cell, slice);
      mesh.visible = true;
      mesh.frustumCulled = false;
      mesh.onAfterRender = () => {
        mesh.onAfterRender = () => {};
        mesh.frustumCulled = true;
        mesh.visible = cell.shown;
      };
    }
    if (!cell.slices.length) {
      cell.meshes = cell.ready;
      cell.slices = null;
      cell.ready = [];
    }
    return true;
  }
  /** How many cells are built just now, and how many there are. */
  get cellCount() {
    let built = 0;
    for (const cell of this.cells.values()) if (cell.meshes) built++;
    return { built, total: this.cells.size };
  }
  /** What a cell is made of, by material, the big ones in several pieces. */
  private slice(cell: Cell) {
    const slices: Slice[] = [],
      open = new Map<THREE.Material, { slice: Slice; corners: number }>();
    for (const p of cell.placements) {
      let entry = open.get(p.material);
      if (!entry || entry.corners > SLICE) {
        entry = { slice: { material: p.material, placements: [] }, corners: 0 };
        open.set(p.material, entry);
        slices.push(entry.slice);
      }
      entry.slice.placements.push(p);
      entry.corners += p.shape.attributes.position.count;
    }
    return slices;
  }
  private makeSlice(cell: Cell, { material, placements }: Slice) {
    const mesh = new THREE.Mesh(release(this.merge(material, placements)), material);
    mesh.name = `Detail ${cell.key}`;
    mesh.castShadow =
      !!this.options.shadows && !material.userData.noShadow && !material.transparent;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    this.scene?.add(mesh);
    cell.ready.push(mesh);
    return mesh;
  }
  /** All that is left of a cell, now. */
  private buildCell(cell: Cell) {
    for (const slice of cell.slices ?? this.slice(cell)) this.makeSlice(cell, slice);
    cell.meshes = cell.ready;
    cell.slices = null;
    cell.ready = [];
    cell.shown = false;
  }
  /**
   * One material's shapes in a cell, each moved into place, written straight into one
   * geometry (the same result as placing copies and merging them, without the copies:
   * cells are built while the player moves).
   */
  private merge(material: THREE.Material, placements: Placement[]) {
    const map = material.userData.uv as WorldUV | undefined;
    const first = placements[0].shape;
    const names = Object.keys(first.attributes);
    if (map && !names.includes('uv')) names.push('uv');
    let count = 0;
    for (const p of placements) count += p.shape.attributes.position.count;
    const arrays = new Map<string, { array: Float32Array; size: number }>();
    for (const name of names) {
      const size = name === 'uv' ? 2 : first.attributes[name].itemSize;
      arrays.set(name, { array: new Float32Array(count * size), size });
    }
    const point = this.position,
      normalMatrix = mergeNormal;
    let offset = 0;
    for (const p of placements) {
      const shape = p.shape,
        n = shape.attributes.position.count;
      this.quaternion.setFromEuler(this.euler.set(0, p.rotationY, p.rotationZ));
      this.matrix.compose(
        point.set(p.x, p.y, p.z),
        this.quaternion,
        this.scale.set(p.sx, p.sy, p.sz),
      );
      normalMatrix.getNormalMatrix(this.matrix);
      const position = arrays.get('position')!.array;
      const source = shape.attributes.position;
      let minX = Infinity,
        minZ = Infinity;
      for (let i = 0; i < n; i++) {
        point.fromBufferAttribute(source, i).applyMatrix4(this.matrix);
        const k = (offset + i) * 3;
        position[k] = point.x;
        position[k + 1] = point.y;
        position[k + 2] = point.z;
        if (point.x < minX) minX = point.x;
        if (point.z < minZ) minZ = point.z;
      }
      const normals = shape.attributes.normal;
      const normal = arrays.get('normal')?.array;
      if (normal && normals)
        for (let i = 0; i < n; i++) {
          point.fromBufferAttribute(normals, i).applyMatrix3(normalMatrix).normalize();
          const k = (offset + i) * 3;
          normal[k] = point.x;
          normal[k + 1] = point.y;
          normal[k + 2] = point.z;
        }
      for (const [name, { array, size }] of arrays) {
        if (name === 'position' || name === 'normal') continue;
        if (name === 'uv' && map && !p.keepUV) {
          const { u, v, align, vOffset = 0 } = map;
          for (let i = 0; i < n; i++) {
            const k = offset + i;
            const x = position[k * 3] - (align ? minX : 0),
              y = position[k * 3 + 1],
              z = position[k * 3 + 2] - (align ? minZ : 0);
            const nx = normal ? normal[k * 3] : 0,
              ny = normal ? normal[k * 3 + 1] : 1,
              nz = normal ? normal[k * 3 + 2] : 0;
            if (Math.abs(ny) > 0.7) {
              array[k * 2] = x / u;
              array[k * 2 + 1] = z / u;
            } else {
              const length = Math.hypot(nx, nz) || 1;
              array[k * 2] = (x * nz - z * nx) / length / u;
              array[k * 2 + 1] = (y - vOffset) / v;
            }
          }
          continue;
        }
        const from = shape.attributes[name];
        if (!from) continue;
        for (let i = 0; i < n; i++)
          for (let c = 0; c < size; c++) array[(offset + i) * size + c] = from.getComponent(i, c);
      }
      offset += n;
    }
    const geometry = new THREE.BufferGeometry();
    for (const [name, { array, size }] of arrays)
      geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
    return geometry;
  }
  private dropCell(cell: Cell) {
    for (const mesh of [...(cell.meshes ?? []), ...cell.ready]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    cell.meshes = null;
    cell.slices = null;
    cell.ready = [];
    cell.shown = false;
  }
}
