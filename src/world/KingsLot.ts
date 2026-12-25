import * as THREE from 'three';
import { LOT_WALLS } from '../../shared/npcs.js';
import { seededRandom } from '../core/math.js';
import type { City } from './City.js';

type Ctx = CanvasRenderingContext2D;
/** The top of the lot's asphalt, m. */
const FLOOR = 0.34;
/** The court's playing area, m: half its width and half its length (which runs along z). */
const WIDE = 7.5,
  LONG = 14;
const PX = 68;

const LOOKS = {
  brick: new THREE.MeshStandardMaterial({ color: 0x9a6a58, roughness: 0.95 }),
  asphalt: new THREE.MeshStandardMaterial({ color: 0x8b8e91, roughness: 0.97 }),
  paint: new THREE.MeshStandardMaterial({
    transparent: true,
    opacity: 0,
    roughness: 0.75,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  }),
  court: new THREE.MeshStandardMaterial({
    transparent: true,
    opacity: 0,
    roughness: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  }),
  link: new THREE.MeshStandardMaterial({
    color: 0xaab0b2,
    metalness: 0.5,
    roughness: 0.5,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  }),
  drum: new THREE.MeshStandardMaterial({ color: 0x5b3a2a, metalness: 0.35, roughness: 0.85 }),
  embers: new THREE.MeshStandardMaterial({
    color: 0x1a0a04,
    emissive: 0xff5a14,
    emissiveIntensity: 2.4,
  }),
  board: new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.5 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xc8461c, metalness: 0.4, roughness: 0.5 }),
  timber: new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.9 }),
  frame: new THREE.MeshStandardMaterial({ color: 0x6f5236, roughness: 0.9 }),
  crate: new THREE.MeshStandardMaterial({ color: 0x5a2f86, roughness: 0.6 }),
  black: new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.5, metalness: 0.2 }),
};
LOOKS.brick.userData.uv = { u: 2.4, v: 2.4 };
LOOKS.asphalt.userData.uv = { u: 4, v: 4 };
LOOKS.timber.userData.uv = LOOKS.frame.userData.uv = { u: 1.3, v: 1.3 };
LOOKS.link.userData.uv = { u: 0.28, v: 0.28 };
LOOKS.embers.userData.noShadow = true;

const PLANE = new THREE.PlaneGeometry(1, 1);
const kept = (geometry: THREE.BufferGeometry) => {
  geometry.userData.keepUV = true;
  return geometry;
};
/** Part of the painted sheet, as the texture coordinates of a flat panel. */
function panel(u0: number, v0: number, u1: number, v1: number) {
  const g = new THREE.PlaneGeometry(1, 1);
  g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v1, u1, v1, u0, v0, u1, v0], 2));
  return kept(g);
}

/** Seconds, shared by every flame. */
const clock = { value: 0 };
/** Tongues of fire that always face the camera, drawn by the shader alone. */
function flames(spots: readonly (readonly [number, number, number])[]) {
  const quad = new THREE.PlaneGeometry(1.15, 1.7).translate(0, 0.7, 0);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: clock },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      varying float vSeed;
      void main() {
        vec4 foot = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        vec2 look = normalize( cameraPosition.xz - foot.xz );
        vec3 at = foot.xyz + vec3( look.y, 0.0, -look.x ) * position.x + vec3( 0.0, position.y, 0.0 );
        vAt = uv;
        vSeed = foot.x * 1.7 + foot.z;
        gl_Position = projectionMatrix * viewMatrix * vec4( at, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying float vSeed;
      uniform float time;
      float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
      float noise( vec2 p ) {
        vec2 i = floor( p ), f = fract( p );
        f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ),
          mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
      }
      void main() {
        float t = time * 1.5 + vSeed;
        vec2 p = vec2( ( vAt.x - 0.5 ) * 2.0, vAt.y );
        p.x += ( noise( vec2( p.y * 2.5 - t * 1.6, vSeed ) ) - 0.5 ) * p.y * 0.9;
        float n = noise( vec2( p.x * 3.5 + vSeed, p.y * 3.0 - t * 2.6 ) ) * 0.65
          + noise( vec2( p.x * 8.0, p.y * 6.5 - t * 4.4 ) ) * 0.35;
        float body = 1.0 - abs( p.x ) / mix( 0.95, 0.2, pow( p.y, 0.9 ) );
        float heat = body * 0.9 + ( n - 0.62 ) * ( 0.7 + p.y * 1.5 ) - p.y * 0.25;
        heat *= smoothstep( 0.0, 0.08, vAt.y ) * smoothstep( 1.0, 0.8, vAt.y );
        float a = smoothstep( 0.02, 0.4, heat );
        vec3 color = mix( vec3( 0.9, 0.12, 0.01 ), vec3( 1.0, 0.42, 0.05 ), smoothstep( 0.05, 0.4, heat ) );
        color = mix( color, vec3( 1.0, 0.82, 0.38 ), smoothstep( 0.4, 0.85, heat ) );
        gl_FragColor = vec4( color * 1.9, a );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(quad, material, spots.length);
  const at = new THREE.Matrix4();
  spots.forEach(([x, y, z], i) => mesh.setMatrixAt(i, at.makeTranslation(x, y, z)));
  mesh.computeBoundingSphere();
  mesh.name = 'Barrel fires';
  return mesh;
}

/** How dark it is, 0 to 1: the fires light the ground only then. */
const dusk = { value: 0 };
export const darken = (night: number) => {
  dusk.value = night;
};
/** The light of the fires on the ground about them. */
function glow(spots: readonly (readonly [number, number, number])[]) {
  const disc = new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    uniforms: { time: clock, dusk },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      varying float vSeed;
      void main() {
        vAt = uv * 2.0 - 1.0;
        vSeed = instanceMatrix[3].x;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying float vSeed;
      uniform float time, dusk;
      void main() {
        float t = time * 7.0 + vSeed;
        float flicker = 0.82 + 0.1 * sin( t ) + 0.08 * sin( t * 2.3 + 1.0 );
        float fall = max( 0.0, 1.0 - length( vAt ) );
        gl_FragColor = vec4( vec3( 1.0, 0.36, 0.08 ) * fall * fall * flicker * dusk * 0.5, 1.0 );
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(disc, material, spots.length);
  const at = new THREE.Matrix4();
  spots.forEach(([x, , z], i) => mesh.setMatrixAt(i, at.makeTranslation(x, FLOOR + 0.02, z)));
  mesh.computeBoundingSphere();
  mesh.name = 'Barrel firelight';
  return mesh;
}

/** A hoop at one end of the court, facing its middle: pole, arm, board, rim and chain net. */
function hoop(city: City, x: number, z: number, way: 1 | -1) {
  const m = city.materials;
  const add = (g: THREE.BufferGeometry, mat: THREE.Material, y: number, dz: number, dx = 0) =>
    city.batch.add(g, mat, x + dx, FLOOR + y, z + dz * way, 1, 1, way, 0);
  // The pole stands behind the line and leans its board out over the court.
  add(new THREE.CylinderGeometry(0.085, 0.1, 3.3, 16), m.metal!, 1.65, 0);
  add(new THREE.CylinderGeometry(0.2, 0.24, 0.08, 16), m.metal!, 0.04, 0);
  const arm = new THREE.CylinderGeometry(0.055, 0.055, 1.55, 12).rotateX(Math.PI / 2 - 0.28);
  add(arm, m.metal!, 3.38, 0.72);
  add(new THREE.BoxGeometry(0.9, 0.05, 0.05), m.metal!, 3.35, 1.42);
  add(new THREE.BoxGeometry(0.05, 0.85, 0.05), m.metal!, 3.35, 1.42);
  add(new THREE.BoxGeometry(1.8, 1.05, 0.045), LOOKS.board, 3.42, 1.47);
  // The board's edge and its shooting square.
  const line = (w: number, h: number, dx: number, y: number, mat: THREE.Material = LOOKS.rim) =>
    add(new THREE.BoxGeometry(w, h, 0.012), mat, y, 1.497, dx);
  for (const s of [-1, 1]) {
    line(0.05, 1.05, s * 0.875, 3.42);
    line(1.8, 0.05, 0, 3.42 + s * 0.5);
    line(0.05, 0.45, s * 0.295, 3.3);
    line(0.64, 0.05, 0, 3.3 + s * 0.22);
  }
  const RIM = 0.23,
    out = 1.5 + 0.15 + RIM;
  add(new THREE.TorusGeometry(RIM, 0.011, 8, 32).rotateX(Math.PI / 2), LOOKS.rim, 3.05, out);
  add(new THREE.BoxGeometry(0.14, 0.12, 0.17), LOOKS.rim, 3.03, 1.57);
  // Chain, crossing over itself on the way down.
  const strands = 12,
    rows = 5,
    points: THREE.Vector3[] = [];
  const knot = (i: number, row: number) => {
    const a = ((i + (row % 2) / 2) / strands) * Math.PI * 2,
      r = RIM - 0.085 * Math.sin((row / rows) * Math.PI * 0.62);
    return new THREE.Vector3(Math.cos(a) * r, -row * 0.085, Math.sin(a) * r);
  };
  for (let row = 0; row < rows; row++)
    for (let i = 0; i < strands; i++)
      for (const side of [0, 1]) {
        const next = row % 2 ? i + side : i - side;
        points.push(knot(i, row), knot(next, row + 1));
      }
  for (let i = 0; i < points.length; i += 2) {
    const a = points[i]!,
      b = points[i + 1]!,
      way3 = b.clone().sub(a);
    const link = new THREE.CylinderGeometry(0.004, 0.004, way3.length(), 4)
      .applyQuaternion(
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way3.normalize()),
      )
      .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    city.detail.add(link, m.chrome!, x, FLOOR + 3.05, z + out * way);
  }
  city.solid(x, z, 0.22, 0.22);
}

/** Chain link on posts, with a rail along the top. Seen and shot through, not walked through. */
function chainLink(city: City, x0: number, z0: number, x1: number, z1: number) {
  const m = city.materials,
    TALL = 3.2;
  const length = Math.hypot(x1 - x0, z1 - z0),
    along = x1 !== x0,
    cx = (x0 + x1) / 2,
    cz = (z0 + z1) / 2,
    turn = along ? 0 : Math.PI / 2;
  const posts = Math.round(length / 3);
  const post = new THREE.CylinderGeometry(0.038, 0.038, 1, 10),
    cap = new THREE.SphereGeometry(0.05, 10, 6);
  for (let k = 0; k <= posts; k++) {
    const px = x0 + ((x1 - x0) * k) / posts,
      pz = z0 + ((z1 - z0) * k) / posts;
    city.batch.add(post, m.metal!, px, FLOOR + TALL / 2, pz, 1, TALL, 1);
    city.batch.add(cap, m.metal!, px, FLOOR + TALL, pz);
  }
  const rail = new THREE.CylinderGeometry(0.026, 0.026, 1, 8).rotateZ(Math.PI / 2);
  for (const y of [0.12, TALL - 0.06])
    city.batch.add(rail, m.metal!, cx, FLOOR + y, cz, length, 1, 1, turn);
  city.batch.add(PLANE, LOOKS.link, cx, FLOOR + TALL / 2, cz, length, TALL - 0.1, 1, turn);
}

/** An oil drum with its ribs, burning at the top. */
function barrel(city: City, x: number, z: number) {
  const rings: [number, number][] = [
    [0.0, 0],
    [0.4, 0],
    [0.42, 0.03],
  ];
  for (const h of [0.33, 0.66]) rings.push([0.41, h - 0.05], [0.435, h], [0.41, h + 0.05]);
  rings.push([0.41, 0.95], [0.435, 0.97], [0.435, 1], [0.39, 1], [0.385, 0.8]);
  const shell = new THREE.LatheGeometry(
    rings.map(([r, y]) => new THREE.Vector2(r, y * 1.15)),
    28,
  );
  city.batch.add(shell, LOOKS.drum, x, FLOOR, z);
  // Coals, and boards sticking out of them.
  city.batch.add(
    new THREE.CircleGeometry(0.385, 20).rotateX(-Math.PI / 2),
    LOOKS.embers,
    x,
    FLOOR + 1.0,
    z,
  );
  for (let i = 0; i < 4; i++)
    city.batch.add(
      new THREE.BoxGeometry(0.07, 0.75, 0.03),
      city.materials.wood!,
      x + Math.cos(i * 1.7) * 0.2,
      FLOOR + 1.15,
      z + Math.sin(i * 1.7) * 0.2,
      1,
      1,
      1,
      i * 1.7,
      -0.32,
    );
  return [x, FLOOR + 0.95, z] as const;
}

/** A pallet of three boards by five, `y` up. */
function pallet(city: City, x: number, y: number, z: number, turn: number) {
  const wood = LOOKS.timber;
  const c = Math.cos(turn),
    s = Math.sin(turn);
  const put = (dx: number, dy: number, dz: number, w: number, h: number, d: number) =>
    city.box(x + dx * c + dz * s, y + dy, z - dx * s + dz * c, w, h, d, wood, turn);
  for (const dz of [-0.45, 0, 0.45]) put(0, 0.07, dz, 1.2, 0.1, 0.09);
  for (let i = 0; i < 6; i++) put(-0.54 + i * 0.216, 0.132, 0, 0.14, 0.022, 1);
}

/** The Purple Kings' lot: a street court under a painted wall, burning barrels, old couches. */
export function buildKingsLot(city: City, x: number, z: number) {
  const m = city.materials;
  const [wall, ...rest] = LOT_WALLS;
  city.slab(x, 0.31, z, 70, 0.06, 70, LOOKS.asphalt);
  city.batch.add(
    kept(new THREE.PlaneGeometry(WIDE * 2 + 1, LONG * 2 + 1).rotateX(-Math.PI / 2)),
    LOOKS.court,
    x,
    FLOOR + 0.012,
    z,
  );
  hoop(city, x, z - LONG - 0.35, 1);
  hoop(city, x, z + LONG + 0.35, -1);
  // The wall along the back: brick between piers, a plinth and a coping.
  const tall = 5,
    wx = x + 36;
  city.box(wx, tall / 2, z, 0.7, tall, 72, LOOKS.brick);
  city.box(wx, 0.55, z, 0.86, 0.6, 72, m.concreteFloor!);
  city.box(wx, tall + 0.07, z, 1.05, 0.16, 72.2, m.concreteFloor!);
  for (const k of [0, 1, 2, 5, 6, 7, 8])
    city.box(wx, tall / 2, z - 35.6 + k * 8.9, 1, tall, 0.7, LOOKS.brick);
  const [minX, maxX, minZ, maxZ] = wall!;
  city.colliders.push({ minX, maxX, minZ, maxZ });
  city.solids.push({ minX, maxX, minZ, maxZ, minY: 0, maxY: tall });
  const spray = (part: THREE.BufferGeometry, dz: number, y: number, w: number, h: number) =>
    city.batch.add(part, LOOKS.paint, wx - 0.362, y, z + dz, w, h, 1, -Math.PI / 2);
  // Between the piers: the crew's name over three bays, a crown, and tags on the rest.
  const third = 1 / 3;
  for (let i = 0; i < 3; i++)
    spray(panel(i * third, 0.5, (i + 1) * third, 1), -13.35 + i * 8.9, 2.75, 8.9, 4.45);
  spray(panel(0, 0, 0.5, 0.5), 13.35, 2.7, 7.6, 3.9);
  for (const [dz, u, v, w] of [
    [-31.2, 0.5, 0.25, 4.6],
    [-24.4, 0.75, 0, 4.4],
    [-20.2, 0.5, 0, 3.4],
    [6.4, 0.75, 0.25, 2.8],
    [20.3, 0.5, 0, 4],
    [24.3, 0.75, 0.25, 2.4],
    [31.4, 0.5, 0.25, 4.4],
  ] as const)
    spray(panel(u, v, u + 0.25, v + 0.25), dz, 1.9 + (Math.abs(dz) % 1), w, w * 0.5);
  // Chain link along the two streets, open in the middle of each.
  for (const side of [-1, 1]) {
    chainLink(city, x + side * 8, z - 35, x + side * 34, z - 35);
    chainLink(city, x - 35, z + side * 8, x - 35, z + side * 34);
  }
  // The server's Kings keep out of the same walls (see LOT_WALLS): fires, fence and cover.
  const fires: (readonly [number, number, number])[] = [];
  const rng = seededRandom(616);
  for (const [x0, x1, z0, z1, low] of rest) {
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2,
      w = x1 - x0,
      d = z1 - z0;
    if (Math.max(w, d) > 20) {
      city.colliders.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: -1, maxY: 3.5 });
    } else if (low) {
      city.colliders.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
      fires.push(barrel(city, cx, cz));
    } else {
      // Crates stacked on pallets, high enough to hide behind.
      const top = FLOOR + 2.15;
      city.colliders.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: -1, maxY: top });
      city.solids.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: 0, maxY: top });
      const across = Math.round(w / 1.05),
        deep = Math.round(d / 1.05);
      for (let i = 0; i < across; i++)
        for (let j = 0; j < deep; j++) {
          const px = x0 + ((i + 0.5) * w) / across,
            pz = z0 + ((j + 0.5) * d) / deep;
          pallet(city, px, FLOOR, pz, 0);
          for (let k = 0; k < 2; k++)
            crate(city, px, FLOOR + 0.145 + k * 0.99, pz, 0.98, (rng() - 0.5) * 0.05);
        }
    }
  }
  const fire = new THREE.Group().add(flames(fires), glow(fires));
  city.scene.add(fire);
  city.nearby.push({ object: fire, x, z, range: 260 });
  // Somewhere to sit, by the wall: couches round a pallet table, a boombox on a crate.
  const put = (name: string, dx: number, dz: number, angle: number, size: object) =>
    city.furniture.add({ name, x: x + dx, y: FLOOR, z: z + dz, angle, ...size } as Parameters<
      City['furniture']['add']
    >[0]);
  put('sofa_03', 32.6, -5, -Math.PI / 2, { width: 2.1 });
  put('Sofa_01', 30.2, -1.6, Math.PI + 0.12, { width: 2.2 });
  put('modern_arm_chair_01', 29.8, -8.2, 0.35, { width: 0.95 });
  put('Barrel_01', 33.4, 27, 0, { height: 0.95 });
  put('Barrel_01', 32.4, 27.7, 1.2, { height: 0.95 });
  put('wooden_crate_01', -22, 26, 0.4, { width: 1 });
  for (let k = 0; k < 2; k++) pallet(city, x + 30.2, FLOOR + k * 0.145, z - 5, 0.08 + k * 0.05);
  const bottle = new THREE.LatheGeometry(
    [
      [0, 0],
      [0.032, 0],
      [0.034, 0.02],
      [0.034, 0.13],
      [0.014, 0.19],
      [0.013, 0.24],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    12,
  );
  for (let i = 0; i < 7; i++)
    city.detail.add(bottle, m.glass!, x + 29.8 + rng() * 0.8, FLOOR + 0.29, z - 5.35 + rng() * 0.7);
  milkCrate(city, x + 33.6, FLOOR, z - 7.4);
  milkCrate(city, x + 33.62, FLOOR + 0.29, z - 7.38);
  boombox(city, x + 33.6, FLOOR + 0.58, z - 7.4);
}

/** A wooden crate: boards on a frame, `size` across. */
function crate(city: City, x: number, y: number, z: number, size: number, turn: number) {
  const wood = LOOKS.timber,
    frame = LOOKS.frame;
  const c = Math.cos(turn),
    s = Math.sin(turn),
    h = size / 2;
  const put = (
    dx: number,
    dy: number,
    dz: number,
    w: number,
    tall: number,
    d: number,
    mat = wood,
  ) => city.box(x + dx * c + dz * s, y + dy, z - dx * s + dz * c, w, tall, d, mat, turn);
  put(0, h, 0, size - 0.07, size - 0.03, size - 0.07);
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      put(a * (h - 0.045), h, b * (h - 0.045), 0.09, size, 0.09, frame);
      // Battens round the top and the bottom of each side.
      put(0, h + b * (h - 0.05), a * (h - 0.02), size, 0.1, 0.045, frame);
      put(a * (h - 0.02), h + b * (h - 0.05), 0, 0.045, 0.1, size, frame);
    }
    // A brace across.
    for (const side of [0, 1]) {
      const long = Math.hypot(size - 0.18, size - 0.2);
      const off = h - 0.022;
      city.batch.add(
        new THREE.BoxGeometry(long, 0.09, 0.03),
        frame,
        x + (side ? a * off * c : a * off * s),
        y + h,
        z + (side ? -a * off * s : a * off * c),
        1,
        1,
        1,
        turn + (side ? Math.PI / 2 : 0),
        0.78,
      );
    }
  }
}
function milkCrate(city: City, x: number, y: number, z: number) {
  for (const s of [-1, 1])
    for (let row = 0; row < 4; row++) {
      const h = y + 0.03 + row * 0.075;
      city.detail.add(new THREE.BoxGeometry(0.34, 0.03, 0.02), LOOKS.crate, x, h, z + s * 0.16);
      city.detail.add(new THREE.BoxGeometry(0.02, 0.03, 0.34), LOOKS.crate, x + s * 0.16, h, z);
    }
  for (let i = -2; i <= 2; i++)
    for (const s of [-1, 1]) {
      const bar = new THREE.BoxGeometry(0.022, 0.27, 0.022);
      city.detail.add(bar, LOOKS.crate, x + i * 0.08, y + 0.135, z + s * 0.16);
      city.detail.add(bar, LOOKS.crate, x + s * 0.16, y + 0.135, z + i * 0.08);
    }
  city.detail.add(new THREE.BoxGeometry(0.33, 0.012, 0.33), LOOKS.crate, x, y + 0.27, z);
}
/** Two speakers and a tape deck, facing the couches. */
function boombox(city: City, x: number, y: number, z: number) {
  const { black } = LOOKS,
    { chrome, metal } = city.materials;
  const turn = -Math.PI / 2;
  const put = (g: THREE.BufferGeometry, mat: THREE.Material, side: number, up: number, out = 0) =>
    city.detail.add(g, mat, x - out, y + up, z + side, 1, 1, 1, turn);
  put(new THREE.BoxGeometry(0.62, 0.27, 0.15), black, 0, 0.135);
  for (const s of [-0.2, 0.2]) {
    put(new THREE.TorusGeometry(0.088, 0.008, 8, 28), chrome!, s, 0.12, 0.078);
    put(new THREE.CircleGeometry(0.085, 24), metal!, s, 0.12, 0.077);
    put(new THREE.SphereGeometry(0.028, 12, 8), black, s, 0.12, 0.074);
  }
  put(new THREE.BoxGeometry(0.17, 0.1, 0.012), chrome!, 0, 0.09, 0.077);
  put(new THREE.BoxGeometry(0.56, 0.03, 0.012), chrome!, 0, 0.24, 0.077);
  for (const s of [-0.24, 0.24]) put(new THREE.BoxGeometry(0.02, 0.09, 0.02), chrome!, s, 0.31);
  put(new THREE.BoxGeometry(0.5, 0.022, 0.026), chrome!, 0, 0.355);
}
/** Keep the fires burning. */
export const burn = (dt: number) => {
  clock.value = (clock.value + dt) % 600;
};

// ----- painting --------------------------------------------------------------------------

function sheet(width: number, height: number, draw: (g: Ctx) => void, color = true) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
/** Dots of overspray round a point. */
function mist(
  g: Ctx,
  rng: () => number,
  x: number,
  y: number,
  r: number,
  color: string,
  n: number,
) {
  g.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2,
      d = r * Math.sqrt(-Math.log(1 - rng() * 0.98)) * 0.5;
    g.globalAlpha = 0.15 + rng() * 0.5;
    g.beginPath();
    g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.6 + rng() * 1.8, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}
function drip(g: Ctx, rng: () => number, x: number, y: number, long: number, color: string) {
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = 3 + rng() * 3;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + (rng() - 0.5) * 2, y + long);
  g.stroke();
  g.beginPath();
  g.arc(x, y + long, g.lineWidth * 0.8, 0, Math.PI * 2);
  g.fill();
}
/** Fat overlapping letters with a cast block, an outline, a halo and shine. */
function piece(g: Ctx, rng: () => number, text: string, cx: number, cy: number, size: number) {
  g.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const step = [...text].map((letter) => g.measureText(letter).width * 0.93);
  const total = step.reduce((sum, w) => sum + w, 0);
  let at = cx - total / 2;
  const letters = [...text].map((letter, i) => {
    const place = {
      letter,
      x: at + step[i]! / 2,
      y: cy + Math.sin(i * 2.1) * size * 0.06,
      turn: Math.sin(i * 1.9 + 0.6) * 0.1,
      lean: Math.sin(i * 2.7) * 0.12,
      tall: 1.12 + Math.cos(i * 1.4) * 0.12,
    };
    at += step[i]!;
    return place;
  });
  const each = (draw: (letter: string, i: number) => void, dx = 0, dy = 0) =>
    letters.forEach((l, i) => {
      g.save();
      g.translate(l.x + dx, l.y + dy);
      g.rotate(l.turn);
      g.transform(1, 0, l.lean, l.tall, 0, 0);
      g.textAlign = 'center';
      draw(l.letter, i);
      g.restore();
    });
  const outline = (color: string, width: number) => (letter: string) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.strokeText(letter, 0, 0);
  };
  for (let i = 0; i < 26; i++)
    mist(g, rng, cx + (rng() - 0.5) * total, cy + (rng() - 0.5) * size, size * 0.4, '#48c6c0', 90);
  each(outline('#eee6fb', size * 0.24));
  // The block of the letters, going back to the lower right.
  for (let d = size * 0.13; d > 0; d -= 2)
    each(outline(d > size * 0.07 ? '#1b0d2c' : '#33154f', size * 0.13), d, d * 0.8);
  each(outline('#140a1f', size * 0.13));
  each((letter) => {
    const fill = g.createLinearGradient(0, -size * 0.45, 0, size * 0.45);
    fill.addColorStop(0, '#f3a9ff');
    fill.addColorStop(0.45, '#a13fe0');
    fill.addColorStop(0.55, '#7a22c4');
    fill.addColorStop(1, '#2fd0c8');
    g.fillStyle = fill;
    g.fillText(letter, 0, 0);
  });
  // Shine along the upper left edges only.
  each((letter) => {
    g.save();
    g.beginPath();
    g.rect(-size, -size * 0.42, size * 2, size * 0.3);
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,.85)';
    g.lineWidth = size * 0.018;
    g.strokeText(letter, size * 0.022, size * 0.03);
    g.restore();
  });
  for (let i = 0; i < 9; i++)
    drip(
      g,
      rng,
      cx + (rng() - 0.5) * total * 0.9,
      cy + size * 0.5,
      size * (0.06 + rng() * 0.16),
      i % 2 ? '#1b0d2c' : '#7a22c4',
    );
}
function crown(g: Ctx, x: number, y: number, w: number, fill: string, edge: string) {
  const h = w * 0.62;
  g.beginPath();
  g.moveTo(x - w / 2, y + h / 2);
  for (const [px, py] of [
    [-0.58, -0.3],
    [-0.27, 0.1],
    [0, -0.62],
    [0.27, 0.1],
    [0.58, -0.3],
    [0.5, 0.5],
  ] as const)
    g.lineTo(x + px * w, y + py * h);
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = w * 0.07;
  g.strokeStyle = edge;
  g.stroke();
  g.fillStyle = fill;
  g.fill();
  for (const [px, py] of [
    [-0.58, -0.36],
    [0, -0.7],
    [0.58, -0.36],
  ] as const) {
    g.beginPath();
    g.arc(x + px * w, y + py * h, w * 0.055, 0, Math.PI * 2);
    g.stroke();
    g.fill();
  }
}
function tag(
  g: Ctx,
  rng: () => number,
  text: string,
  x: number,
  y: number,
  w: number,
  color: string,
) {
  g.save();
  g.translate(x, y);
  g.rotate(-0.09);
  g.transform(1, 0, -0.22, 1, 0, 0);
  g.font = `700 ${w * 0.27}px "Segoe Script", "Brush Script MT", "Comic Sans MS", cursive`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = w * 0.022;
  g.lineJoin = g.lineCap = 'round';
  g.strokeText(text, 0, 0, w * 0.86);
  g.fillText(text, 0, 0, w * 0.86);
  // One long stroke under it, as if the hand never stopped.
  g.beginPath();
  g.moveTo(-w * 0.4, w * 0.15);
  g.bezierCurveTo(-w * 0.1, w * 0.1, w * 0.2, w * 0.22, w * 0.42, w * 0.1);
  g.stroke();
  g.restore();
  mist(g, rng, x, y, w * 0.4, color, 160);
  for (let i = 0; i < 3; i++)
    drip(g, rng, x + (rng() - 0.5) * w * 0.6, y + w * 0.1, w * (0.03 + rng() * 0.08), color);
}
/** Wear: scratches and flakes where the wall or the ground shows through again. */
function wear(g: Ctx, rng: () => number, w: number, h: number, flakes: number) {
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  for (let i = 0; i < flakes; i++) {
    g.globalAlpha = 0.25 + rng() * 0.6;
    g.beginPath();
    g.ellipse(rng() * w, rng() * h, 0.5 + rng() * rng() * 5, 0.5 + rng() * 2.4, rng() * 3, 0, 7);
    g.fill();
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

function paintWall() {
  const rng = seededRandom(66),
    W = 3072,
    H = 1536;
  return sheet(W, H, (g) => {
    const half = H / 2;
    piece(g, rng, 'KINGS', W * 0.5, half * 0.54, 440);
    crown(g, W * 0.1, half * 0.42, 300, '#f2c230', '#1b0d2c');
    crown(g, W * 0.905, half * 0.42, 300, '#f2c230', '#1b0d2c');
    // Below, on the left: a crown over the street's name.
    crown(g, W * 0.25, half * 1.3, 420, '#a13fe0', '#efe4ff');
    g.save();
    g.textAlign = 'center';
    g.font = '900 170px "Arial Black", Impact, sans-serif';
    g.lineJoin = 'round';
    g.lineWidth = 34;
    g.strokeStyle = '#efe4ff';
    g.strokeText('PH 6TH ST', W * 0.25, half * 1.83, W * 0.44);
    g.fillStyle = '#22103a';
    g.fillText('PH 6TH ST', W * 0.25, half * 1.83, W * 0.44);
    g.restore();
    mist(g, rng, W * 0.25, half * 1.5, 380, '#a13fe0', 900);
    ['Kingz', 'eastside', 'r3gal', 'sixth'].forEach((text, i) =>
      tag(
        g,
        rng,
        text,
        W * (0.625 + (i % 2) * 0.25),
        half + half * (0.25 + Math.floor(i / 2) * 0.5),
        W * 0.22,
        ['#ece6da', '#8f3fd0', '#24b6ae', '#17131c'][i]!,
      ),
    );
    wear(g, rng, W, H, 9000);
  });
}
function paintCourt() {
  const rng = seededRandom(23),
    W = (WIDE * 2 + 1) * PX,
    H = (LONG * 2 + 1) * PX;
  return sheet(W, H, (g) => {
    g.translate(W / 2, H / 2);
    g.scale(PX, PX);
    g.lineWidth = 0.06;
    g.strokeStyle = '#e4e0d4';
    const circle = (y: number, r: number, from = 0, to = Math.PI * 2) => {
      g.beginPath();
      g.arc(0, y, r, from, to);
      g.stroke();
    };
    g.fillStyle = 'rgba(38,92,92,.62)';
    g.fillRect(-WIDE, -LONG, WIDE * 2, LONG * 2);
    g.fillStyle = 'rgba(88,42,130,.85)';
    g.beginPath();
    g.arc(0, 0, 1.8, 0, Math.PI * 2);
    g.fill();
    for (const s of [-1, 1]) {
      g.save();
      g.scale(1, s);
      g.fillRect(-2.45, -LONG, 4.9, 5.8);
      g.strokeRect(-2.45, -LONG, 4.9, 5.8);
      circle(-LONG + 5.8, 1.8, 0, Math.PI);
      // The three-point line: straight by the sides, then round the basket.
      const basket = -LONG + 1.575,
        side = 6.6,
        bend = Math.sqrt(6.75 ** 2 - side ** 2),
        a = Math.atan2(bend, side);
      g.beginPath();
      g.moveTo(side, -LONG);
      g.lineTo(side, basket + bend);
      g.arc(0, basket, 6.75, a, Math.PI - a);
      g.lineTo(-side, -LONG);
      g.stroke();
      g.restore();
    }
    g.strokeRect(-WIDE, -LONG, WIDE * 2, LONG * 2);
    g.beginPath();
    g.moveTo(-WIDE, 0);
    g.lineTo(WIDE, 0);
    g.stroke();
    circle(0, 1.8);
    crown(g, 0, 0.05, 1.9, '#d9b02c', '#22103a');
    g.setTransform(1, 0, 0, 1, 0, 0);
    // Sun and rain have taken it unevenly.
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 240; i++) {
      const fx = rng() * W,
        fy = rng() * H,
        r = 40 + rng() * 170;
      const fade = g.createRadialGradient(fx, fy, 0, fx, fy, r);
      fade.addColorStop(0, `rgba(0,0,0,${(0.05 + rng() * 0.13).toFixed(3)})`);
      fade.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = fade;
      g.fillRect(fx - r, fy - r, r * 2, r * 2);
    }
    g.globalCompositeOperation = 'source-over';
    // Worn through most where the play is, under the baskets.
    wear(g, rng, W, H, 26000);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 5200; i++) {
      const end = rng() > 0.5 ? 1 : -1,
        d = (rng() + rng() + rng()) / 3;
      g.globalAlpha = rng() * 0.5;
      g.beginPath();
      g.ellipse(
        W / 2 + (rng() - 0.5) * W * 0.7 * (0.4 + d),
        H / 2 + end * (H / 2 - PX * 0.7 - d * PX * 6),
        2 + rng() * 9,
        1 + rng() * 5,
        rng() * 3,
        0,
        7,
      );
      g.fill();
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  });
}
/** Four diamonds of wire each way. */
function paintLink() {
  const S = 256;
  const texture = sheet(S, S, (g) => {
    g.fillStyle = 'rgba(255,255,255,.004)';
    g.fillRect(0, 0, S, S);
    const step = S / 4;
    for (const [color, off, width] of [
      ['#5d6264', 1.5, 9],
      ['#ffffff', 0, 6],
    ] as const) {
      g.strokeStyle = color;
      g.lineWidth = width;
      for (let k = -S; k <= S * 2; k += step)
        for (const way of [1, -1]) {
          g.beginPath();
          g.moveTo(k + off, off);
          g.lineTo(k + way * S + off, S + off);
          g.stroke();
        }
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}
/** Rust, soot at the rim and what is left of the paint, round a drum. */
function paintDrum() {
  const rng = seededRandom(9);
  return sheet(512, 256, (g) => {
    g.fillStyle = '#7a4a30';
    g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 2600; i++) {
      g.globalAlpha = 0.1 + rng() * 0.35;
      g.fillStyle = ['#a85a2c', '#4a2a1c', '#38505c', '#c07a42', '#2a1c16'][Math.floor(rng() * 5)]!;
      g.beginPath();
      g.ellipse(rng() * 512, rng() * 256, 1 + rng() * 12, 1 + rng() * 7, rng() * 3, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
    const soot = g.createLinearGradient(0, 0, 0, 256);
    soot.addColorStop(0, 'rgba(10,8,7,.95)');
    soot.addColorStop(0.35, 'rgba(14,10,8,.55)');
    soot.addColorStop(1, 'rgba(20,14,10,0)');
    g.fillStyle = soot;
    g.fillRect(0, 0, 512, 256);
  });
}
/** Paint it all, once there is a page; the photographs are given by `apply`. */
export function dressKingsLot(
  apply: (
    material: THREE.MeshStandardMaterial,
    name: 'large_red_bricks' | 'asphalt_02' | 'brown_planks_05',
    relief: number,
  ) => void,
) {
  apply(LOOKS.brick, 'large_red_bricks', 0.9);
  apply(LOOKS.asphalt, 'asphalt_02', 0.5);
  apply(LOOKS.timber, 'brown_planks_05', 0);
  apply(LOOKS.frame, 'brown_planks_05', 0);
  LOOKS.timber.color.setHex(0xb08d66);
  LOOKS.frame.color.setHex(0x86653f);
  LOOKS.brick.color.setHex(0xcbbcb2);
  LOOKS.asphalt.color.setHex(0xa4a7ab);
  LOOKS.paint.map = paintWall();
  LOOKS.court.map = paintCourt();
  LOOKS.link.map = paintLink();
  LOOKS.drum.map = paintDrum();
  LOOKS.drum.color.setHex(0xffffff);
  for (const look of [LOOKS.paint, LOOKS.court, LOOKS.link]) look.opacity = 1;
  for (const look of Object.values(LOOKS)) look.needsUpdate = true;
}
