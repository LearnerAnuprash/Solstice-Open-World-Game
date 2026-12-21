import * as THREE from 'three';
import { damp } from '../core/math.js';
import type { Vehicle } from './Vehicle.js';

/** Which door: −1 the driver's (left), 1 the front passenger's. */
export type Side = -1 | 1;

/** The part of a body that swings, in the body's own frame. */
interface Cut {
  z0: number;
  z1: number;
  y0: number;
  y1: number;
  /** Half the body's width, and the height the windows start at. */
  half: number;
  belt: number;
}
interface Pieces {
  body: THREE.BufferGeometry;
  doors: Record<Side, THREE.BufferGeometry | null>;
}
interface Door {
  hinge: THREE.Group;
  open: number;
  goal: number;
  /** Seconds until it swings shut by itself, or null to stay as it is. */
  shut: number | null;
}

const eye = new THREE.Vector3();
/** Where the front doors are: around the driver's seat, from the sill to under the roof. */
function doorCut(vehicle: Vehicle): Cut {
  vehicle.seatEye(0, eye);
  if (vehicle.kind === 'ambulance') eye.z += 1;
  return {
    // Most of a front door is ahead of the driver's eyes.
    z0: eye.z - 0.92,
    z1: eye.z + 0.2,
    y0: 0.3,
    y1: eye.y + (vehicle.kind === 'ambulance' ? 0.35 : 0.13),
    half: vehicle.halfWidth,
    belt: eye.y - 0.26,
  };
}

type Vertex = number[];
/** Split a polygon by a plane on one coordinate: what is beyond `at`, and the rest. */
function split(polygon: Vertex[], axis: number, at: number, above: boolean) {
  const keep: Vertex[] = [],
    rest: Vertex[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length];
    const da = above ? a[axis] - at : at - a[axis],
      db = above ? b[axis] - at : at - b[axis];
    (da >= 0 ? keep : rest).push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      const cut = a.map((v, k) => v + (b[k] - v) * t);
      keep.push(cut);
      rest.push(cut);
    }
  }
  return { keep, rest };
}

/**
 * Cut the front doors out of one mesh of a car's body. The models are closed shells with no
 * doors of their own, so the panel, its trim and its window are cut along the door's edges:
 * triangles across an edge are split there, and everything keeps its own paint and texture.
 */
function cutMesh(source: THREE.BufferGeometry, place: THREE.Matrix4, cut: Cut): Pieces | null {
  const position = source.attributes.position;
  const names = Object.keys(source.attributes);
  const sizes = names.map((name) => source.attributes[name].itemSize);
  // Every vertex as one row: its place in the body's frame first, then all its attributes.
  const row = (index: number): Vertex => {
    const out: Vertex = [0, 0, 0];
    point.fromBufferAttribute(position, index).applyMatrix4(place);
    point.toArray(out);
    names.forEach((name, n) => {
      const attribute = source.attributes[name];
      for (let k = 0; k < sizes[n]; k++) out.push(attribute.getComponent(index, k));
    });
    return out;
  };
  const index = source.index;
  const count = index ? index.count : position.count;
  const at = (i: number) => (index ? index.getX(i) : i);
  const kept: number[] = [];
  const rest: Vertex[] = [];
  const doors: Record<Side, Vertex[]> = { [-1]: [], [1]: [] };
  const fan = (polygon: Vertex[], into: Vertex[]) => {
    for (let k = 1; k + 1 < polygon.length; k++) into.push(polygon[0], polygon[k], polygon[k + 1]);
  };
  const corner = [point.clone(), point.clone(), point.clone()];
  for (let i = 0; i + 2 < count; i += 3) {
    const ids = [at(i), at(i + 1), at(i + 2)];
    ids.forEach((id, k) => corner[k].fromBufferAttribute(position, id).applyMatrix4(place));
    const [a, b, c] = corner;
    const x = (a.x + b.x + c.x) / 3,
      y = (a.y + b.y + c.y) / 3;
    // Only the outer skin swings; the side windows lean in toward the roof.
    const skin = cut.half * (y > cut.belt ? 0.5 : 0.74);
    if (
      Math.abs(x) < skin ||
      Math.max(a.z, b.z, c.z) <= cut.z0 ||
      Math.min(a.z, b.z, c.z) >= cut.z1 ||
      Math.max(a.y, b.y, c.y) <= cut.y0 ||
      Math.min(a.y, b.y, c.y) >= cut.y1
    ) {
      kept.push(...ids);
      continue;
    }
    let polygon = ids.map(row);
    for (const [axis, edge, above] of [
      [2, cut.z0, true],
      [2, cut.z1, false],
      [1, cut.y0, true],
      [1, cut.y1, false],
    ] as const) {
      const parts = split(polygon, axis, edge, above);
      fan(parts.rest, rest);
      polygon = parts.keep;
      if (polygon.length < 3) break;
    }
    if (polygon.length >= 3) fan(polygon, doors[x < 0 ? -1 : 1]);
  }
  if (!doors[-1].length && !doors[1].length) return null;
  const build = (vertices: Vertex[], original: boolean) => {
    const geometry = new THREE.BufferGeometry();
    const before = original ? position.count : 0;
    let offset = 3;
    names.forEach((name, n) => {
      const attribute = source.attributes[name],
        size = sizes[n];
      const values = new Float32Array((before + vertices.length) * size);
      for (let v = 0; v < before; v++)
        for (let k = 0; k < size; k++) values[v * size + k] = attribute.getComponent(v, k);
      vertices.forEach((vertex, v) => {
        for (let k = 0; k < size; k++) values[(before + v) * size + k] = vertex[offset + k];
      });
      geometry.setAttribute(name, new THREE.BufferAttribute(values, size));
      offset += size;
    });
    if (original) geometry.setIndex([...kept, ...vertices.map((_, v) => before + v)]);
    geometry.computeBoundingSphere();
    return geometry;
  };
  return {
    body: build(rest, true),
    doors: {
      [-1]: doors[-1].length ? build(doors[-1], false) : null,
      [1]: doors[1].length ? build(doors[1], false) : null,
    },
  };
}
const point = new THREE.Vector3();

/** The door's lining: the same panel seen from the inside, plain and dark. */
const lining = new THREE.MeshStandardMaterial({
  color: 0x24262a,
  roughness: 0.9,
  side: THREE.BackSide,
});

/**
 * Car doors that open. A car's doors are cut the first time someone walks up to it (each
 * model only once: cars of a kind share the pieces) and look the same as before when shut.
 */
export class CarDoors {
  /** What each mesh of a model was cut into; null for one the doors do not touch. */
  private readonly pieces = new Map<THREE.BufferGeometry, Pieces | null>();
  private readonly fitted = new WeakMap<Vehicle, Record<Side, Door>>();
  private readonly moving = new Set<Vehicle>();
  /** Doors were opened or shut, for the sound. */
  onSwing: ((vehicle: Vehicle, open: boolean) => void) | null = null;
  /** Cut this car's doors, ready to open. A motorcycle has none. */
  prepare(vehicle: Vehicle): Record<Side, Door> | null {
    if (vehicle.kind === 'motorcycle' || !vehicle.referenceModel) return null;
    const known = this.fitted.get(vehicle);
    if (known) return known;
    const cut = doorCut(vehicle);
    const hinge = (side: Side): Door => {
      const group = new THREE.Group();
      group.position.set(side * cut.half * 0.93, 0, cut.z0);
      vehicle.body.add(group);
      return { hinge: group, open: 0, goal: 0, shut: null };
    };
    const doors: Record<Side, Door> = { [-1]: hinge(-1), [1]: hinge(1) };
    vehicle.body.updateWorldMatrix(true, true);
    const inverse = vehicle.body.matrixWorld.clone().invert();
    const meshes: THREE.Mesh[] = [];
    vehicle.body.traverse((object) => {
      if (object instanceof THREE.Mesh && !(object instanceof THREE.SkinnedMesh))
        meshes.push(object);
    });
    for (const mesh of meshes) {
      // Someone sitting inside, the dashboard and the lights on the roof are not the body.
      if (vehicle.emergencyLights.includes(mesh) || !vehicle.isBodywork(mesh)) continue;
      const place = inverse.clone().multiply(mesh.matrixWorld);
      let pieces = this.pieces.get(mesh.geometry);
      if (pieces === undefined) {
        pieces = cutMesh(mesh.geometry, place, cut);
        this.pieces.set(mesh.geometry, pieces);
      }
      if (!pieces) continue;
      mesh.geometry = pieces.body;
      for (const side of [-1, 1] as const) {
        const geometry = pieces.doors[side];
        if (!geometry) continue;
        const material = mesh.material as THREE.Material;
        for (const skin of material.transparent ? [material] : [material, lining]) {
          const panel = new THREE.Mesh(geometry, skin);
          panel.castShadow = panel.receiveShadow = skin === material;
          panel.matrixAutoUpdate = false;
          panel.matrix
            .makeTranslation(
              -doors[side].hinge.position.x,
              -doors[side].hinge.position.y,
              -doors[side].hinge.position.z,
            )
            .multiply(place);
          doors[side].hinge.add(panel);
        }
      }
    }
    this.fitted.set(vehicle, doors);
    return doors;
  }
  /** Open or shut a door; `seconds` shuts an opened one by itself after that long. */
  swing(vehicle: Vehicle, side: Side, open: boolean, seconds: number | null = null) {
    const door = this.prepare(vehicle)?.[side];
    if (!door) return;
    if (open !== door.goal > 0) this.onSwing?.(vehicle, open);
    door.goal = open ? 1 : 0;
    door.shut = open ? seconds : null;
    this.moving.add(vehicle);
  }
  /** How far open a door is, 0 to 1. */
  openness(vehicle: Vehicle, side: Side) {
    return this.fitted.get(vehicle)?.[side].open ?? 0;
  }
  update(dt: number) {
    for (const vehicle of this.moving) {
      const doors = this.fitted.get(vehicle);
      let still = true;
      for (const side of [-1, 1] as const) {
        const door = doors?.[side];
        if (!door) continue;
        if (door.shut !== null && (door.shut -= dt) <= 0) this.swing(vehicle, side, false);
        // Driving off with a door open slams it.
        if (door.goal && Math.abs(vehicle.speed) > 7 && door.shut === null)
          this.swing(vehicle, side, false);
        door.open = damp(door.open, door.goal, door.goal ? 9 : 13, dt);
        if (Math.abs(door.open - door.goal) < 0.004) door.open = door.goal;
        door.hinge.rotation.y = side * door.open * 1.12;
        if (door.open || door.goal) still = false;
      }
      if (still) this.moving.delete(vehicle);
    }
  }
}
