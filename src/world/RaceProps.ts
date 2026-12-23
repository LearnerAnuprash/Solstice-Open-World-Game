import * as THREE from 'three';
import type { City } from './City.js';
import type { Surface } from './Surfaces.js';
import { terrainHeight } from './Terrain.js';
import { ROUTE_COLORS } from './RaceTrack.js';
import {
  BRIDGE,
  FINISH_LINE,
  ROUTES,
  along,
  heading,
  routeOf,
  type Route,
  type RouteId,
} from '../../shared/race.js';

/**
 * What is brought out for a race and put away after it: arrows on the road, chevron boards
 * on the bends, stunt ramps with hoops to fly through, and flags where the crowds stand.
 * Only those racing see it, so the ramps are not in anybody else's way.
 */

/** A stunt ramp on the right-hand lane, with room to drive past on the left. */
export interface Ramp {
  route: RouteId;
  /** Where its foot is, in meters along the route. */
  at: number;
  /** How far right of the middle of the road (m). */
  side: number;
  width: number;
  length: number;
  rise: number;
}
export const RAMPS: readonly Ramp[] = [
  // The flat straight before the first climb, and the brow of the big hill on the way home.
  { route: 'coast', at: 440, side: 3.2, width: 5, length: 13, rise: 2.2 },
  { route: 'coast', at: 3650, side: 3.2, width: 5, length: 13, rise: 2 },
];
export interface Hoop {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  radius: number;
}
/** Where a crowd stands: along which route, on which side (right is 1), or on both. */
export interface CrowdSpot {
  route: RouteId;
  at: number;
  side: -1 | 0 | 1;
}
const bridge = routeOf('bridge'),
  cave = routeOf('cave'),
  coast = routeOf('coast');
/** Meters along a route to where it first comes within reach of a place. */
const reaches = (route: Route, x: number, z: number) => {
  let best = 0,
    nearest = Infinity;
  route.line.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < nearest) [nearest, best] = [d, i];
  });
  return route.s[best]!;
};
export const CROWD_SPOTS: readonly CrowdSpot[] = [
  { route: 'coast', at: 14, side: 0 },
  { route: 'coast', at: 478, side: 0 },
  { route: 'coast', at: 1000, side: -1 },
  { route: 'coast', at: coast.splits - 70, side: -1 },
  { route: 'coast', at: coast.splits + 560, side: -1 },
  { route: 'coast', at: coast.splits + 1150, side: 0 },
  { route: 'cave', at: cave.splits + 330, side: 0 },
  { route: 'cave', at: reaches(cave, 1540, 1488), side: 0 },
  { route: 'cave', at: reaches(cave, 1270, 1632), side: 0 },
  { route: 'bridge', at: reaches(bridge, 1625, BRIDGE.z), side: 0 },
  { route: 'bridge', at: reaches(bridge, 1468, BRIDGE.z), side: 0 },
  { route: 'bridge', at: bridge.splits + 960, side: 0 },
  { route: 'coast', at: 3700, side: 0 },
  { route: 'coast', at: 4180, side: 1 },
  { route: 'coast', at: coast.length - 12, side: 0 },
];
/** A place beside a route: `side` meters to the right of its middle. */
export function beside(route: Route, at: number, side: number) {
  const p = along(route.line, route.s, at),
    d = heading(route.line, route.s, at);
  return { x: p.x - d.z * side, z: p.z + d.x * side, dx: d.x, dz: d.z };
}

const UP = new THREE.Vector3(0, 1, 0);
/** Turn something modelled facing −z along the road, tipped to its slope. */
function lay(target: THREE.Matrix4, x: number, y: number, z: number, d: THREE.Vector3, size = 1) {
  const back = d.clone().negate();
  const right = new THREE.Vector3().crossVectors(UP, back).normalize();
  const up = new THREE.Vector3().crossVectors(back, right);
  return target
    .makeBasis(right, up, back)
    .scale(new THREE.Vector3(size, size, size))
    .setPosition(x, y, z);
}
/** A flat chevron, pointing −z. */
function chevron(width: number, depth: number, thick: number) {
  const shape = new THREE.Shape();
  shape.moveTo(0, depth / 2);
  shape.lineTo(width / 2, -depth / 2 + thick / 2);
  shape.lineTo(width / 2, -depth / 2 - thick / 2);
  shape.lineTo(0, depth / 2 - thick);
  shape.lineTo(-width / 2, -depth / 2 - thick / 2);
  shape.lineTo(-width / 2, -depth / 2 + thick / 2);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}
const inGap = (x: number, z: number) =>
  Math.abs(z - BRIDGE.z) < 9 && x > BRIDGE.far - 3 && x < BRIDGE.lip + 3;

export class RaceProps {
  readonly group = new THREE.Group();
  readonly hoops: Hoop[] = [];
  private readonly surfaces: Surface[] = [];
  private readonly rings: THREE.Mesh[] = [];
  constructor(private readonly city: City) {
    this.group.name = 'Race props';
    this.group.visible = false;
    this.arrows();
    this.boards();
    for (const ramp of RAMPS) this.ramp(ramp);
    this.flags();
    city.scene.add(this.group);
  }
  /** Bring everything out, or put it away. */
  show(on: boolean) {
    this.group.visible = on;
    for (const surface of this.surfaces) surface.enabled = on;
  }
  update(time: number) {
    this.rings.forEach((ring, i) => {
      const material = ring.material as THREE.MeshBasicMaterial;
      material.color.setHSL((time * 0.12 + i * 0.3) % 1, 0.95, 0.6);
    });
  }
  /** The road's own height, on the bridge as well as off it. */
  private road(x: number, z: number) {
    return this.city.groundAt(x, z, Math.abs(z - BRIDGE.z) < 7 ? BRIDGE.y : terrainHeight(x, z));
  }
  /** Each route's stretch that is drawn for it: all of the coast, the others on their own. */
  private *points(step: number) {
    for (const route of ROUTES) {
      const own = route !== coast;
      for (
        let at = own ? route.splits + 34 : 24;
        at < (own ? route.merges - 6 : route.length);
        at += step
      )
        yield { route, at };
    }
  }
  private arrows() {
    const places = [...this.points(26)].filter(({ route, at }) => {
      const p = along(route.line, route.s, at);
      return !inGap(p.x, p.z);
    });
    const mesh = new THREE.InstancedMesh(
      chevron(3.6, 2.6, 1.1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
      places.length,
    );
    const matrix = new THREE.Matrix4(),
      color = new THREE.Color(),
      ahead = new THREE.Vector3();
    places.forEach(({ route, at }, i) => {
      const p = along(route.line, route.s, at),
        d = heading(route.line, route.s, at);
      const rise =
        this.road(p.x + d.x * 1.4, p.z + d.z * 1.4) - this.road(p.x - d.x * 1.4, p.z - d.z * 1.4);
      ahead.set(d.x, rise / 2.8, d.z).normalize();
      mesh.setMatrixAt(i, lay(matrix, p.x, this.road(p.x, p.z) + 0.16, p.z, ahead));
      const shared = route === coast && (at < route.splits || at > route.merges + 130);
      mesh.setColorAt(i, color.set(shared ? '#fff2a8' : ROUTE_COLORS[route.id]));
    });
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }
  /** Boards on the outside of every bend, pointing round it. */
  private boards() {
    const places: { x: number; z: number; dx: number; dz: number; left: boolean }[] = [];
    for (const { route, at } of this.points(13)) {
      const a = heading(route.line, route.s, at - 14),
        b = heading(route.line, route.s, at + 14);
      const turn = a.x * b.z - a.z * b.x;
      // A bend of less than about 150 m in radius.
      if (Math.abs(turn) < 0.185) continue;
      const left = turn < 0;
      const spot = beside(route, at, left ? 9 : -9);
      const crowded = ROUTES.some((r) =>
        r.line.some((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < 7.6),
      );
      const probe = { x: spot.x, z: spot.z };
      if (crowded || this.city.resolve(probe, 1.2, 0, 0, terrainHeight(spot.x, spot.z))) continue;
      places.push({ ...spot, left });
    }
    const arrow = chevron(1.1, 0.9, 0.5);
    // Two chevrons to a board, pointing right (the left-hand ones are turned over).
    const face = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    const back = new THREE.MeshStandardMaterial({ color: 0xc8202c, roughness: 0.7 });
    const panel = new THREE.InstancedMesh(
      new THREE.BoxGeometry(2.6, 1.3, 0.1),
      back,
      places.length,
    );
    const marks = new THREE.InstancedMesh(arrow, face, places.length * 2);
    const post = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.12, 1.1, 0.12),
      this.city.materials.metal,
      places.length,
    );
    const place = new THREE.Matrix4(),
      part = new THREE.Matrix4();
    places.forEach((b, i) => {
      const y = terrainHeight(b.x, b.z);
      // Its face (+z) toward whoever drives at it; their right is its own +x.
      place.makeRotationY(Math.atan2(-b.dx, -b.dz)).setPosition(b.x, y + 1.5, b.z);
      panel.setMatrixAt(i, place);
      post.setMatrixAt(i, part.makeTranslation(b.x, y + 0.5, b.z));
      for (const k of [0, 1]) {
        part
          .makeRotationZ(b.left ? Math.PI / 2 : -Math.PI / 2)
          .setPosition(k ? 0.62 : -0.62, 0, 0.07);
        marks.setMatrixAt(i * 2 + k, part.premultiply(place));
      }
    });
    for (const mesh of [panel, marks, post]) {
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }
  private ramp(ramp: Ramp) {
    const route = routeOf(ramp.route);
    const foot = beside(route, ramp.at, ramp.side);
    const { length, rise, width } = ramp;
    const { dx, dz } = foot;
    // Along the ramp from its foot, and right of its middle.
    const where = (x: number, z: number) => ({
      a: (x - foot.x) * dx + (z - foot.z) * dz,
      b: -(x - foot.x) * dz + (z - foot.z) * dx,
    });
    const at = (a: number, b: number) => ({
      x: foot.x + dx * a - dz * b,
      z: foot.z + dz * a + dx * b,
    });
    const corners = [
      at(0, -width / 2),
      at(0, width / 2),
      at(length, -width / 2),
      at(length, width / 2),
    ];
    const surface = this.city.surfaces.add({
      minX: Math.min(...corners.map((c) => c.x)),
      maxX: Math.max(...corners.map((c) => c.x)),
      minZ: Math.min(...corners.map((c) => c.z)),
      maxZ: Math.max(...corners.map((c) => c.z)),
      y: 0,
      enabled: false,
      height: (x, z) => {
        const { a, b } = where(x, z);
        if (a < 0 || a > length || Math.abs(b) > width / 2) return -Infinity;
        return terrainHeight(x, z) + 0.06 + (rise * a) / length;
      },
    });
    this.surfaces.push(surface);
    // The deck in stripes across, on two side walls.
    const stripes = 10;
    for (const odd of [0, 1]) {
      const position: number[] = [];
      const quad = (p: number[][]) => {
        for (const k of [0, 1, 2, 0, 2, 3]) position.push(...p[k]!);
      };
      const top = (a: number, b: number) => {
        const p = at(a, b);
        return [p.x, terrainHeight(p.x, p.z) + 0.08 + (rise * a) / length, p.z];
      };
      const base = (a: number, b: number) => {
        const p = at(a, b);
        return [p.x, terrainHeight(p.x, p.z) - 0.1, p.z];
      };
      for (let k = odd; k < stripes; k += 2) {
        const a = (length * k) / stripes,
          c = (length * (k + 1)) / stripes;
        quad([top(a, -width / 2), top(a, width / 2), top(c, width / 2), top(c, -width / 2)]);
        for (const b of [-width / 2, width / 2])
          quad([base(a, b), top(a, b), top(c, b), base(c, b)]);
      }
      if (odd)
        quad([
          base(length, -width / 2),
          top(length, -width / 2),
          top(length, width / 2),
          base(length, width / 2),
        ]);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          color: odd ? 0xffffff : 0xe8452c,
          roughness: 0.7,
          side: THREE.DoubleSide,
        }),
      );
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    // A hoop where a car going well is at the top of its flight.
    const c = at(length + 17, 0);
    const lip = at(length, 0);
    const hoop: Hoop = {
      ...c,
      y: terrainHeight(lip.x, lip.z) + rise + 1.9,
      dx,
      dz,
      radius: 3.3,
    };
    this.hoops.push(hoop);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(hoop.radius, 0.2, 10, 40),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    ring.position.set(hoop.x, hoop.y, hoop.z);
    ring.rotation.y = Math.atan2(dx, dz);
    this.rings.push(ring);
    this.group.add(ring);
  }
  /** Tall flags either end of each crowd, and bunting at the finish. */
  private flags() {
    const pole = new THREE.CylinderGeometry(0.05, 0.06, 5, 6).translate(0, 2.5, 0);
    const cloth = new THREE.PlaneGeometry(0.95, 3.2, 1, 1).translate(0.52, 3.25, 0);
    const at: { x: number; z: number; turn: number }[] = [];
    for (const spot of CROWD_SPOTS)
      for (const side of spot.side ? [spot.side] : [-1, 1])
        for (const d of [-7.5, 7.5]) {
          const p = beside(routeOf(spot.route), spot.at + d, side * 10.6);
          at.push({ x: p.x, z: p.z, turn: Math.atan2(-p.dx, -p.dz) });
        }
    const poles = new THREE.InstancedMesh(pole, this.city.materials.white, at.length);
    const cloths = new THREE.InstancedMesh(
      cloth,
      new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }),
      at.length,
    );
    const matrix = new THREE.Matrix4(),
      color = new THREE.Color();
    at.forEach((f, i) => {
      matrix.makeRotationY(f.turn).setPosition(f.x, terrainHeight(f.x, f.z) - 0.1, f.z);
      poles.setMatrixAt(i, matrix);
      cloths.setMatrixAt(i, matrix);
      cloths.setColorAt(i, color.set(['#e8452c', '#ffc83d', '#2f9be0', '#5cc45a'][i % 4]!));
    });
    for (const mesh of [poles, cloths]) {
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }
  /** Confetti falling over the line, thrown when someone finishes. */
  private confetti: {
    mesh: THREE.InstancedMesh;
    bits: { p: THREE.Vector3; v: THREE.Vector3; r: number }[];
    left: number;
  } | null = null;
  celebrate() {
    if (!this.confetti) {
      const count = 220;
      const mesh = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(0.16, 0.24),
        new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
        count,
      );
      const color = new THREE.Color();
      for (let i = 0; i < count; i++) mesh.setColorAt(i, color.setHSL(Math.random(), 0.9, 0.6));
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.confetti = {
        mesh,
        bits: Array.from({ length: count }, () => ({
          p: new THREE.Vector3(),
          v: new THREE.Vector3(),
          r: 0,
        })),
        left: 0,
      };
    }
    const { x, z, dx, dz } = FINISH_LINE;
    const y = terrainHeight(x, z);
    for (const bit of this.confetti.bits) {
      const across = (Math.random() - 0.5) * 18;
      bit.p.set(x - dz * across, y + 5 + Math.random() * 4, z + dx * across);
      bit.v.set((Math.random() - 0.5) * 7, 3 + Math.random() * 7, (Math.random() - 0.5) * 7);
      bit.r = Math.random() * 6;
    }
    this.confetti.left = 7;
    this.confetti.mesh.visible = true;
  }
  drift(dt: number) {
    const confetti = this.confetti;
    if (!confetti?.mesh.visible) return;
    confetti.left -= dt;
    if (confetti.left <= 0) {
      confetti.mesh.visible = false;
      return;
    }
    const matrix = new THREE.Matrix4(),
      turn = new THREE.Euler();
    confetti.bits.forEach((bit, i) => {
      // Paper: it soon falls at a steady flutter.
      bit.v.y = Math.max(-1.9, bit.v.y - 9 * dt);
      bit.v.x *= 1 - dt;
      bit.v.z *= 1 - dt;
      bit.p.addScaledVector(bit.v, dt);
      bit.r += dt * 5;
      matrix.makeRotationFromEuler(turn.set(bit.r, bit.r * 0.7, i)).setPosition(bit.p);
      confetti.mesh.setMatrixAt(i, matrix);
    });
    confetti.mesh.instanceMatrix.needsUpdate = true;
  }
}
