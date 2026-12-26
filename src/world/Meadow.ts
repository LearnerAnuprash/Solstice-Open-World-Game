import { DESERT_STRIP } from '../../shared/airport.js';
import * as THREE from 'three';
import { inFair } from '../../shared/fair.js';
import type { City } from './City.js';
import { landColor, patches } from './Land.js';
import { nearPoints } from './Region.js';
import { SNOW_LINE, biomeAt, terrainHeight, type Biome } from './Terrain.js';

/** One clump of grass to a cell (m), in a square of cells that follows the player. */
const CELL = 0.62,
  SIDE = 92,
  /** Where the last blades fade into the painted ground, m. */
  REACH = (SIDE * CELL) / 2 - 1.5,
  /** Out to here every clump stands, then fewer and fewer. */
  FULL = 0.5,
  /** Half a country road, with its verge. */
  VERGE = 7.4;

/** How thick grass grows in each country (0 to 1), how tall (m), and how dry it is. */
const GROWTH: Record<Biome, readonly [thick: number, tall: number, dry: number]> = {
  countryside: [0.95, 0.3, 0.25],
  forest: [0.72, 0.32, 0.45],
  highlands: [0.6, 0.2, 0.8],
  mountains: [0.22, 0.16, 0.7],
  desert: [0.07, 0.3, 1],
  coast: [0, 0, 0],
  city: [0, 0, 0],
};

/** Ten blades from one root, each bent its own way. `position.y` runs 0 to 1. */
function clump() {
  const position: number[] = [],
    index: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = i * 2.4 + 0.4,
      c = Math.cos(a),
      s = Math.sin(a);
    const lean = 0.2 + (i % 3) * 0.17,
      h = 1 - (i % 4) * 0.13,
      half = 0.015 + (i % 2) * 0.006;
    const ox = Math.cos(i * 1.9) * (0.05 + i * 0.03),
      oz = Math.sin(i * 1.9) * (0.05 + i * 0.03);
    const n = position.length / 3;
    for (const [t, w] of [
      [0, half],
      [0.5, half * 0.8],
    ] as const)
      for (const side of [-1, 1])
        position.push(
          ox + c * lean * t * t - s * w * side,
          h * t,
          oz + s * lean * t * t + c * w * side,
        );
    position.push(ox + c * lean, h, oz + s * lean);
    index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3, n + 2, n + 3, n + 4);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  // Lit as the ground is, so a field reads as one surface and never glitters.
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      position.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  geometry.setIndex(index);
  return geometry;
}
/** The graded dirt of the desert strip, where nothing grows. */
const onDirt = (x: number, z: number) =>
  Math.abs(x - DESERT_STRIP.x) < DESERT_STRIP.long / 2 + 1 &&
  Math.abs(z - DESERT_STRIP.z) < DESERT_STRIP.half;
const hash = (i: number, j: number, k: number) => {
  const n = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

/**
 * Grass standing in the meadows and woods around the player. Every cell of the country has
 * its own clump, or none, worked out from where it is, so it is the same grass on coming
 * back; only the cells newly in reach are worked out, and all of it is one draw call.
 */
export class Meadow {
  readonly mesh: THREE.Mesh;
  range = 1;
  private readonly spot: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  /** The cell each place in the buffers stands for. */
  private readonly cells = new Int32Array(SIDE * SIDE * 2).fill(1 << 30);
  private readonly eye = { value: new THREE.Vector4() };
  private readonly time = { value: 0 };
  private readonly onRoad: (x: number, z: number, clearance: number) => boolean;
  private readonly color = new THREE.Color();
  private readonly land = [0, 0, 0];
  private readonly probe = { x: 0, z: 0 };
  constructor(private readonly city: City) {
    this.onRoad = nearPoints(() => city.countryRoads);
    const geometry = clump();
    this.spot = new THREE.InstancedBufferAttribute(new Float32Array(SIDE * SIDE * 4), 4);
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(SIDE * SIDE * 4), 4);
    this.spot.setUsage(THREE.DynamicDrawUsage);
    this.tint.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('spot', this.spot);
    geometry.setAttribute('tint', this.tint);
    geometry.instanceCount = SIDE * SIDE;
    const material = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { eye: this.eye, windy: this.time });
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute vec4 spot;
           attribute vec4 tint;
           uniform vec4 eye;
           uniform float windy;
           varying vec3 vBlade;`,
        )
        .replace(
          '#include <begin_vertex>',
          `float gap = distance(spot.xz, eye.xy);
           float turn = fract(spot.x * 3.7 + spot.z * 5.3) * 6.283;
           // Thinned out with distance, each at a gap of its own.
           float last = eye.w * mix(${FULL.toFixed(2)}, 1.0, fract(turn * 7.7));
           float tall = spot.w * (1.0 - smoothstep(last * 0.86, last, gap));
           float spread = step(0.001, tall) * (0.55 + spot.w * 1.1);
           mat2 r = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
           vec3 transformed;
           transformed.xz = r * position.xz * spread;
           transformed.y = position.y * tall - 0.05;
           float bend = position.y * position.y * tall;
           float gust = sin(windy * 1.3 + spot.x * 0.21 + spot.z * 0.13) * 0.5 + 0.5;
           transformed.xz += vec2(0.8, 0.35) * bend * (gust * 0.35 + sin(windy * 4.1 + turn) * 0.08);
           // Trodden aside by whoever walks through.
           vec2 off = spot.xz - eye.xy;
           float trod = (1.0 - smoothstep(0.15, 0.75, gap)) * step(abs(spot.y - eye.z), 1.2);
           transformed.xz += normalize(off + 0.001) * trod * position.y * 0.3;
           transformed.y *= 1.0 - trod * 0.55;
           transformed += spot.xyz;
           float tip = smoothstep(0.86, 1.0, position.y) * step(1.0, tint.a);
           vec3 petal = tint.a < 1.5 ? vec3(0.8, 0.77, 0.68) : tint.a < 2.5 ? vec3(0.75, 0.5, 0.05) : vec3(0.32, 0.2, 0.55);
           vBlade = mix(tint.rgb * mix(0.55, 1.25, position.y), petal, tip);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vBlade;')
        .replace(
          '#include <normal_fragment_begin>',
          'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
        );
    };
    material.customProgramCacheKey = () => 'meadow';
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'Meadow';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }
  /** How tall the grass of a cell is, m (0 for none), and its color in `this.color`. */
  private grow(i: number, j: number, x: number, z: number) {
    // Each looks up its country a little way off, so borders are ragged and not a line.
    const biome = biomeAt({
      x: x + (hash(i, j, 1) - 0.5) * 90,
      z: z + (hash(i, j, 2) - 0.5) * 90,
    });
    const [thick, most, dry] = GROWTH[biome];
    if (!thick) return 0;
    // Lantern City has lawns of its own.
    if (inFair({ x, z }, 3)) return 0;
    const patch = patches(x / 13, z / 13);
    if (hash(i, j, 3) > thick * (0.35 + patch * 1.3)) return 0;
    const y = terrainHeight(x, z);
    if (y < 0.6 || y > SNOW_LINE - 40) return 0;
    // Bare rock where it is steep.
    if (Math.hypot(terrainHeight(x + 1, z) - y, terrainHeight(x, z + 1) - y) > 0.42) return 0;
    if (this.onRoad(x, z, VERGE) || onDirt(x, z)) return 0;
    if (this.city.groundAt(x, z, y, 1) > y + 0.02) return 0;
    if (this.city.sown.some((f) => Math.abs(x - f.x) < f.w / 2 && Math.abs(z - f.z) < f.d / 2))
      return 0;
    this.probe.x = x;
    this.probe.z = z;
    if (this.city.collision.resolve(this.probe, 0.15, y)) return 0;
    landColor(x, z, this.land);
    const [r, g, b] = this.land as [number, number, number];
    this.color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    const straw = Math.min(1, dry * (0.35 + patches(x / 30 + 9, z / 30) * 1.1));
    this.color.r = Math.max(this.color.r * 0.5 + 0.05, this.color.g * 0.45) + straw * 0.12;
    this.color.g = this.color.g * 0.62 + 0.045 + straw * 0.05;
    // Green blades have little blue in them; dead ones are pale and nearly gray.
    this.color.b = Math.min(this.color.b * 0.36 + 0.01, this.color.g * 0.36);
    this.color.b += (this.color.g * 0.66 - this.color.b) * straw;
    this.color.multiplyScalar(0.72 + hash(i, j, 4) * 0.45);
    return most * (0.45 + patch * 0.9) * (0.7 + hash(i, j, 5) * 0.6);
  }
  /** Where grass stands now, for the tests. */
  *standing() {
    for (let n = 0; n < SIDE * SIDE; n++)
      if (this.spot.getW(n) > 0)
        yield { x: this.spot.getX(n), z: this.spot.getZ(n), tall: this.spot.getW(n) };
  }
  /** Follow the player; `up` is how high the camera is over the ground. */
  update(p: { x: number; y: number; z: number }, up: number, clock: number) {
    this.mesh.visible = this.range > 0 && up < 30 && this.open(p);
    if (!this.mesh.visible) return;
    this.eye.value.set(p.x, p.z, p.y, REACH * this.range);
    this.time.value = clock % 1000;
    const ci = Math.floor(p.x / CELL),
      cj = Math.floor(p.z / CELL),
      half = SIDE / 2;
    const wrap = (n: number) => ((n % SIDE) + SIDE) % SIDE;
    let first = Infinity,
      last = -1;
    for (let j = cj - half; j < cj + half; j++)
      for (let i = ci - half; i < ci + half; i++) {
        const n = wrap(j) * SIDE + wrap(i);
        if (this.cells[n * 2] === i && this.cells[n * 2 + 1] === j) continue;
        this.cells[n * 2] = i;
        this.cells[n * 2 + 1] = j;
        const x = (i + 0.1 + hash(i, j, 6) * 0.8) * CELL,
          z = (j + 0.1 + hash(i, j, 7) * 0.8) * CELL;
        const tall = this.grow(i, j, x, z);
        this.spot.setXYZW(n, x, tall ? terrainHeight(x, z) : 0, z, tall);
        if (tall) {
          const { r, g, b } = this.color;
          const flower = hash(i, j, 8);
          this.tint.setXYZW(n, r, g, b, flower > 0.965 ? 1 + Math.floor(hash(i, j, 9) * 3) : 0);
        }
        first = Math.min(first, n);
        last = Math.max(last, n);
      }
    if (last < 0) return;
    for (const attribute of [this.spot, this.tint]) attribute.needsUpdate = true;
  }
  /** Out of town: anywhere grass may stand within reach. */
  private open({ x, z }: { x: number; z: number }) {
    for (const dx of [-REACH, 0, REACH])
      for (const dz of [-REACH, 0, REACH])
        if (GROWTH[biomeAt({ x: x + dx, z: z + dz })][0]) return true;
    return false;
  }
}
