import * as THREE from 'three';
import type { City } from './City.js';
import { terrainHeight } from './Terrain.js';

export type Crop = 'maize' | 'wheat';
export interface Field {
  x: number;
  z: number;
  /** Along the rows, and across them, m. */
  w: number;
  d: number;
  crop: Crop;
}
/** Plants are drawn in full to here, and plainer on to the haze, m. */
const NEAR = 75,
  FAR = 900;
const ROW = { maize: 1.6, wheat: 0.8 },
  APART = { maize: 0.42, wheat: 0.4 };

/** Blades and stems gathered into one shape, colored by corner. */
class Sprig {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly index: number[] = [];
  /**
   * A strip through `points`, as wide as each says, lying across `side`. Its normals lean up,
   * so both faces of a leaf are lit as leaves in the open are.
   */
  strip(points: readonly (readonly [THREE.Vector3, number, number])[], side: THREE.Vector3) {
    const start = this.position.length / 3;
    const color = new THREE.Color();
    points.forEach(([p, width, hex], i) => {
      color.setHex(hex);
      for (const k of [-0.5, 0.5]) {
        this.position.push(p.x + side.x * width * k, p.y, p.z + side.z * width * k);
        this.normal.push(side.x * k * 0.9, 0.85, side.z * k * 0.9);
        this.color.push(color.r, color.g, color.b);
      }
      if (i) {
        const n = start + i * 2;
        this.index.push(n - 2, n - 1, n, n, n - 1, n + 1);
      }
    });
  }
  build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setIndex(this.index);
    return geometry;
  }
}
const across = (a: number) => new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));

/** Knee-high maize: a stalk with leaves that rise, arch over and hang to a point. */
function maize(fine: boolean) {
  const sprig = new Sprig();
  const leaves = fine ? 9 : 4,
    bits = fine ? 5 : 2;
  for (const a of fine ? [0, Math.PI / 2] : [0.8])
    sprig.strip(
      [
        [new THREE.Vector3(0, -0.06, 0), 0.034, 0x7d8a45],
        [new THREE.Vector3(0, 0.62, 0), 0.02, 0x7fa044],
      ],
      across(a),
    );
  for (let i = 0; i < leaves; i++) {
    const t = i / (leaves - 1),
      a = i * Math.PI + (i % 3) * 0.5 - 0.4,
      root = 0.08 + t * 0.52,
      reach = 0.42 - Math.abs(t - 0.45) * 0.34,
      rise = 0.2 + t * 0.16,
      width = (fine ? 0.062 : 0.12) * (1 - t * 0.25);
    const points: [THREE.Vector3, number, number][] = [];
    for (let k = 0; k <= bits; k++) {
      const s = k / bits;
      const y = root + rise * Math.sin(s * 2.5) - s * s * (0.26 - t * 0.12);
      points.push([
        new THREE.Vector3(Math.cos(a) * reach * s, y, Math.sin(a) * reach * s),
        width * (s < 0.25 ? 0.55 + s * 1.8 : 1 - ((s - 0.25) / 0.75) ** 2 * 0.96),
        t > 0.7 ? 0x7da345 : i < 2 ? 0x8a8a45 : 0x4f7c30,
      ]);
    }
    sprig.strip(points, across(a));
  }
  return sprig.build();
}
/** A tuft of ripe wheat: thin stems, and heavy ears bending over at their tops. */
function wheat(fine: boolean) {
  const sprig = new Sprig();
  const stems = fine ? 9 : 3;
  for (let i = 0; i < stems; i++) {
    const a = i * 2.4,
      r = 0.04 + (i / stems) * 0.17,
      x = Math.cos(a) * r,
      z = Math.sin(a) * r,
      h = 0.66 + (i % 4) * 0.06,
      thick = fine ? 1 : 2.6;
    const bend = (s: number, y: number) =>
      new THREE.Vector3(x + Math.cos(a) * s, y, z + Math.sin(a) * s);
    sprig.strip(
      [
        [bend(0, -0.05), 0.012 * thick, 0x9a8a48],
        [bend(0.03, h * 0.6), 0.01 * thick, 0xb79c50],
        [bend(0.07, h), 0.012 * thick, 0xc9a858],
        [bend(0.095, h + 0.05), 0.034 * thick, 0xd3b062],
        [bend(0.15, h + 0.09), 0.03 * thick, 0xd9b96c],
        [bend(0.21, h + 0.08), 0.004, 0xe0c684],
      ],
      across(a + 0.6),
    );
    if (fine && i % 2)
      sprig.strip(
        [
          [bend(0.02, h * 0.35), 0.014, 0xa8934c],
          [bend(0.12, h * 0.55), 0.012, 0xb39c54],
          [bend(0.22, h * 0.42), 0.002, 0xbfa660],
        ],
        across(a),
      );
  }
  return sprig.build();
}

/** Soil in ridges along the rows, lying on the ground however it falls. */
function soil(field: Field) {
  const { x, z, w, d } = field;
  const rows = Math.round(d / 0.4),
    cols = Math.round(w / 2);
  const geometry = new THREE.PlaneGeometry(w, d, cols, rows).rotateX(-Math.PI / 2);
  const at = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const row = Math.floor(i / (cols + 1));
    const edge = row === 0 || row === rows;
    const ridge = edge ? -0.05 : Math.cos((row / 4) * Math.PI * 2) * 0.05 + 0.09;
    at.setY(i, terrainHeight(x + at.getX(i), z + at.getZ(i)) + ridge);
  }
  geometry.computeVertexNormals();
  return geometry;
}
const jitter = (n: number) => {
  const s = Math.sin(n * 91.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Plant a field: its soil, and rows of maize or wheat standing on it. */
export function plantField(city: City, field: Field) {
  const { x, z, w, d, crop } = field;
  city.sown.push(field);
  city.batch.add(soil(field), city.materials.dirt, x, 0, z);
  const spots: THREE.Matrix4[] = [],
    tints: THREE.Color[] = [];
  const turn = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    size = new THREE.Vector3();
  let n = 0;
  for (let r = -d / 2 + ROW[crop]; r < d / 2 - 0.4; r += ROW[crop])
    for (let c = -w / 2 + 0.6; c < w / 2 - 0.4; c += APART[crop]) {
      n++;
      // A seed here and there never came up.
      if (jitter(n) < 0.04) continue;
      const px = x + c + (jitter(n + 0.3) - 0.5) * 0.16,
        pz = z + r + (jitter(n + 0.6) - 0.5) * 0.14;
      const grown = 0.8 + jitter(n + 0.9) * 0.45;
      spots.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(px, terrainHeight(px, pz) + 0.08, pz),
          turn.setFromAxisAngle(up, jitter(n + 0.45) * Math.PI * 2),
          size.set(1, grown, 1),
        ),
      );
      tints.push(new THREE.Color().setScalar(0.78 + jitter(n + 0.2) * 0.4));
    }
  const shape = crop === 'maize' ? maize : wheat;
  for (const fine of [true, false]) {
    const mesh = new THREE.InstancedMesh(shape(fine), city.materials.crop, spots.length);
    spots.forEach((spot, i) => {
      mesh.setMatrixAt(i, spot);
      mesh.setColorAt(i, tints[i]!);
    });
    mesh.name = fine ? 'Crop' : 'Crop far off';
    mesh.receiveShadow = true;
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    mesh.computeBoundingSphere();
    city.scene.add(mesh);
    city.nearby.push({ object: mesh, x, z, range: fine ? NEAR : FAR, beyond: fine ? 0 : NEAR });
  }
}
