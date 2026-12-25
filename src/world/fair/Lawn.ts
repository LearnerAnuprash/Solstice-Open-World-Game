import * as THREE from 'three';
import { FAIR } from '../../../shared/fair.js';
import type { WorldAssets } from '../../assets/WorldAssets.js';
import type { Kit } from './Kit.js';

/** How finely the lawns are mapped, m, and how far round the eye the blades stand, m. */
const CELL = 0.4,
  AROUND = 17,
  TUFTS = 9000,
  /** Blades start above this, so paths and mats laid on the grass are kept clear, m. */
  FLOOR = 0.052;
const WIDE = Math.ceil((FAIR.east - FAIR.west) / CELL),
  DEEP = Math.ceil((FAIR.south - FAIR.north) / CELL);

const blank = new THREE.DataTexture(new Uint8Array([120, 140, 80, 255]), 1, 1);
const photo = { value: blank as THREE.Texture };
/** What the turf looks like at a place, the same for the ground and the blades on it. */
const TURF = /* glsl */ `
  float turfNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)),
      dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + 1.0, vec2(127.1, 311.7)))) * 43758.5453);
    return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
  }
  vec3 turf(vec2 p) {
    float broad = turfNoise(p * 0.13) * 0.6 + turfNoise(p * 0.41) * 0.4;
    vec3 c = mix(vec3(0.085, 0.15, 0.035), vec3(0.16, 0.22, 0.055), broad);
    // Worn and dry in patches, and mown in stripes.
    c = mix(c, vec3(0.25, 0.23, 0.09), smoothstep(0.66, 0.95, turfNoise(p * 0.23 + 40.0)) * 0.7);
    return c * (0.93 + 0.14 * smoothstep(-0.15, 0.15, sin(p.x * 2.1)));
  }`;

/** The ground under the grass: a photograph of turf at two sizes, tinted from place to place. */
export const TURF_GROUND = new THREE.MeshStandardMaterial({ roughness: 1 });
TURF_GROUND.onBeforeCompile = (shader) => {
  shader.uniforms.turfPhoto = photo;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vTurf;')
    .replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvTurf = (modelMatrix * vec4(transformed, 1.0)).xz;',
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>\nvarying vec2 vTurf;\nuniform sampler2D turfPhoto;\n${TURF}`,
    )
    .replace(
      '#include <map_fragment>',
      `vec3 close = texture2D(turfPhoto, vTurf * 0.55).rgb;
       vec3 wide = texture2D(turfPhoto, mat2(0.8, 0.6, -0.6, 0.8) * vTurf * 0.13).rgb;
       float grain = dot(mix(close, wide, 0.4), vec3(0.3, 0.6, 0.1));
       diffuseColor.rgb = turf(vTurf) * clamp(0.2 + grain * 2.7, 0.35, 1.3);`,
    );
};
TURF_GROUND.customProgramCacheKey = () => 'turf';

/** Three blades of grass from one root, bent outwards. */
function tuft() {
  const position: number[] = [],
    index: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + 0.3,
      lean = 0.35 + (i % 3) * 0.2,
      h = 1 - (i % 3) * 0.17,
      w = 0.075;
    const c = Math.cos(a),
      s = Math.sin(a),
      n = position.length / 3;
    const ox = Math.cos(a * 2.3) * 0.22,
      oz = Math.sin(a * 2.3) * 0.22;
    for (const [t, half] of [
      [0, w],
      [0.55, w * 0.75],
    ] as const)
      for (const side of [-1, 1])
        position.push(
          ox + c * lean * t * t - s * half * side,
          h * t,
          oz + s * lean * t * t + c * half * side,
        );
    position.push(ox + c * lean, h, oz + s * lean);
    index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3, n + 2, n + 3, n + 4);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  // Lit like the ground they stand on, so they never glitter.
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      position.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  geometry.setIndex(index);
  const spot = new Float32Array(TUFTS * 4);
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < spot.length; i++) spot[i] = random();
  geometry.setAttribute('spot', new THREE.InstancedBufferAttribute(spot, 4));
  geometry.instanceCount = TUFTS;
  return geometry;
}

/**
 * Real blades on the lawns near the eye. One patch of tufts, wrapped round the camera in the
 * shader: a map of where grass grows lays flat whatever falls on a path, a pond or a stall.
 */
export class Lawn {
  readonly mesh: THREE.Mesh;
  private readonly eye = { value: new THREE.Vector2() };
  private readonly time = { value: 0 };
  readonly map: Uint8Array;
  constructor(
    plan: readonly { x: number; z: number; w: number; d: number; kind: string }[],
    kit: Kit,
  ) {
    const map = (this.map = new Uint8Array(WIDE * DEEP));
    const fill = (x0: number, z0: number, x1: number, z1: number, value: number) => {
      const col = (v: number) => Math.round((v - FAIR.west) / CELL),
        row = (v: number) => Math.round((v - FAIR.north) / CELL);
      for (let k = Math.max(0, row(z0)); k < Math.min(DEEP, row(z1)); k++)
        for (let i = Math.max(0, col(x0)); i < Math.min(WIDE, col(x1)); i++)
          map[k * WIDE + i] = value;
    };
    for (const kind of ['lawn', 'water'])
      for (const p of plan)
        if (p.kind === kind) {
          const m = kind === 'water' ? 0.4 : -0.2;
          const x = p.x - FAIR.x,
            z = p.z - FAIR.z;
          fill(
            x - p.w / 2 - m,
            z - p.d / 2 - m,
            x + p.w / 2 + m,
            z + p.d / 2 + m,
            kind === 'lawn' ? 255 : 0,
          );
        }
    // Whatever lies on the grass or stands in it.
    kit.eachTriangle((a, b, c) => {
      const low = Math.min(a.y, b.y, c.y);
      if (low > 0.5 || Math.max(a.y, b.y, c.y) < FLOOR) return;
      const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
      const x0 = Math.floor((Math.min(a.x, b.x, c.x) - FAIR.west) / CELL),
        x1 = Math.floor((Math.max(a.x, b.x, c.x) - FAIR.west) / CELL),
        z0 = Math.floor((Math.min(a.z, b.z, c.z) - FAIR.north) / CELL),
        z1 = Math.floor((Math.max(a.z, b.z, c.z) - FAIR.north) / CELL);
      for (let k = Math.max(0, z0); k <= Math.min(DEEP - 1, z1); k++)
        for (let i = Math.max(0, x0); i <= Math.min(WIDE - 1, x1); i++) {
          if (!map[k * WIDE + i]) continue;
          const x = FAIR.west + (i + 0.5) * CELL,
            z = FAIR.north + (k + 0.5) * CELL;
          if ((x1 > x0 || z1 > z0) && Math.abs(area) > 0.05) {
            const u = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / area,
              v = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / area;
            if (u < 0 || v < 0 || u + v > 1) continue;
          }
          map[k * WIDE + i] = 0;
        }
    });
    const where = new THREE.DataTexture(map, WIDE, DEEP, THREE.RedFormat);
    where.needsUpdate = true;
    const material = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { grows: { value: where }, eye: this.eye, windy: this.time });
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute vec4 spot;
           uniform sampler2D grows;
           uniform vec2 eye;
           uniform float windy;
           varying vec3 vBlade;
           ${TURF}`,
        )
        .replace(
          '#include <begin_vertex>',
          `const float size = ${(AROUND * 2).toFixed(1)};
           vec2 root = eye + (fract(spot.xy - eye / size) - 0.5) * size;
           vec2 on = (root - vec2(${FAIR.west.toFixed(1)}, ${FAIR.north.toFixed(1)})) / vec2(${(WIDE * CELL).toFixed(2)}, ${(DEEP * CELL).toFixed(2)});
           float grown = step(0.5, texture2D(grows, on).r) * step(abs(on.x - 0.5), 0.5) * step(abs(on.y - 0.5), 0.5);
           grown *= smoothstep(${AROUND.toFixed(1)}, ${(AROUND * 0.6).toFixed(1)}, distance(root, eye));
           float tall = grown * (0.05 + spot.z * 0.075);
           float turn = spot.w * 6.283;
           mat2 r = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
           vec3 transformed = vec3(0.0);
           transformed.xz = root + r * position.xz * 0.11 * grown;
           transformed.y = 0.05 + position.y * tall;
           transformed.xz += vec2(1.0, 0.4) * sin(windy * 1.7 + root.x * 0.6 + root.y * 0.35 + spot.w) * 0.016 * position.y * position.y;
           vBlade = turf(root + vec2(${FAIR.x.toFixed(1)}, ${FAIR.z.toFixed(1)})) * mix(0.6, 1.4, position.y) * (0.8 + spot.w * 0.45);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vBlade;')
        // Both sides of a blade face the sky.
        .replace(
          '#include <normal_fragment_begin>',
          'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
        );
    };
    material.customProgramCacheKey = () => 'blades';
    this.mesh = new THREE.Mesh(tuft(), material);
    this.mesh.name = 'Fair grass';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }
  static prepare(assets: WorldAssets) {
    photo.value = assets.texture('leafy_grass') ?? blank;
  }
  /** Is there grass at a place in the fair's own frame? */
  at(x: number, z: number) {
    const i = Math.floor((x - FAIR.west) / CELL),
      k = Math.floor((z - FAIR.north) / CELL);
    return i >= 0 && k >= 0 && i < WIDE && k < DEEP && this.map[k * WIDE + i]! > 0;
  }
  update(x: number, y: number, z: number, clock: number) {
    // Not drawn at all where no lawn is near.
    this.mesh.visible = y < 14 && this.near(x, z);
    this.eye.value.set(x, z);
    this.time.value = clock % 1000;
  }
  private near(x: number, z: number) {
    for (let dx = -AROUND; dx <= AROUND; dx += AROUND / 3)
      for (let dz = -AROUND; dz <= AROUND; dz += AROUND / 3)
        if (this.at(x + dx, z + dz)) return true;
    return false;
  }
}
