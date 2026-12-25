import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { drawn } from '../../entities/ModelKit.js';
import { FINISHES, type Finish, type Kit, type Place } from '../fair/Kit.js';

/**
 * What the airport's things are put together from: `still` holds what shows from across the
 * apron, `fine` (its `finer` kit) the small parts drawn only from nearby.
 */
export interface Kits {
  still: Kit;
  fine: Kit;
}
export const NAVY = 0x1f3f66,
  TEAL = 0x23877f,
  WHITE = 0xe9ecec,
  STEEL = 0x9aa2a7,
  DARK = 0x33393e,
  BLACK = 0x17191b,
  RUBBER = 0x1b1d1f,
  YELLOW = 0xe0a51f,
  RED = 0xb52c22,
  TIMBER = 0xb08a5c;

// ----- the sheet of labels -----------------------------------------------------------------

type G = CanvasRenderingContext2D;
type Draw = (g: G, w: number, h: number) => void;
const SHEET = 2048,
  TALL = 2304;
const prints = new Map<string, { x: number; y: number; w: number; h: number; draw: Draw }>();
/** Rows the labels stand in, each as high as the first one put there. */
const shelves: { y: number; h: number; x: number }[] = [];
function place(name: string, w: number, h: number, draw: Draw) {
  let cell = prints.get(name);
  if (!cell) {
    let shelf = shelves.find((s) => s.h >= h && s.h <= h * 1.5 && s.x + w <= SHEET);
    if (!shelf) {
      const last = shelves.at(-1);
      shelves.push((shelf = { y: last ? last.y + last.h : 0, h, x: 0 }));
      if (shelf.y + h > TALL) throw new Error('The sheet of airport labels is full.');
    }
    prints.set(name, (cell = { x: shelf.x, y: shelf.y, w, h, draw }));
    shelf.x += w;
  }
  return cell;
}
/** Lay a shape's own uv (0 to 1) onto a label of `px` by `py` pixels. */
export function printed<T extends THREE.BufferGeometry>(
  geometry: T,
  name: string,
  px: number,
  py: number,
  draw: Draw,
) {
  const { x, y, w, h } = place(name, px, py, draw);
  const uv = geometry.attributes.uv!;
  const put = (t: number, from: number, size: number) => from + 1 + t * (size - 2);
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, put(uv.getX(i), x, w) / SHEET, 1 - put(1 - uv.getY(i), y, h) / TALL);
  return geometry;
}
/** Something printed, `w` by `h` meters, facing +z before it is turned; `lit` for a screen. */
export function print(
  kit: Kit,
  name: string,
  [px, py]: readonly [number, number],
  w: number,
  h: number,
  draw: Draw,
  at: Place = {},
  lit = false,
) {
  const plane = printed(new THREE.PlaneGeometry(w, h), name, px, py, draw);
  kit.add(plane, 0xffffff, at, lit ? 'screen' : 'label');
}
export function paintLabels() {
  const map = drawn(SHEET, TALL, (g) => {
    for (const { x, y, w, h, draw } of prints.values()) {
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      g.translate(x, y);
      draw(g, w, h);
      g.restore();
    }
  });
  for (const finish of ['label', 'screen'] as const) {
    FINISHES[finish].map = map;
    FINISHES[finish].needsUpdate = true;
  }
}
const FACE = '"Helvetica Neue", Arial, system-ui, sans-serif';
export function write(
  g: G,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  { align = 'center', bold = true, room = Infinity } = {} as {
    align?: CanvasTextAlign;
    bold?: boolean;
    room?: number;
  },
) {
  g.textAlign = align;
  g.textBaseline = 'middle';
  const face = (px: number) => `${bold ? 700 : 400} ${px}px ${FACE}`;
  g.font = face(size);
  const wide = g.measureText(text)?.width ?? 0;
  if (wide > room) g.font = face((size * room) / wide);
  g.fillStyle = color;
  g.fillText(text, x, y);
}
export const fill = (g: G, color: string, x: number, y: number, w: number, h: number) => {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
};
/** A plain plate with lines of text on it. */
export const plate =
  (ground: string, ink: string, ...lines: string[]): Draw =>
  (g, w, h) => {
    fill(g, ground, 0, 0, w, h);
    const size = Math.min((h / lines.length) * 0.66, h * 0.6);
    lines.forEach((line, i) =>
      write(g, line, w / 2, (h * (i + 0.53)) / lines.length, size, ink, { room: w * 0.9 }),
    );
  };

// ----- shapes ----------------------------------------------------------------------------

const rounded = new Map<string, THREE.BufferGeometry>();
/** A box with its edges taken off: moulded and pressed things are never sharp. */
export function soft(
  kit: Kit,
  w: number,
  h: number,
  d: number,
  r: number,
  color: number,
  at: Place = {},
  finish: Finish = 'gloss',
) {
  const key = `${w}|${h}|${d}|${r}`;
  let shape = rounded.get(key);
  if (!shape) rounded.set(key, (shape = new RoundedBoxGeometry(w, h, d, 1, r)));
  kit.add(shape, color, at, finish);
}
/** An outline of [z, y] points pushed `length` along x, in the middle of its place. */
export function extrude(
  kit: Kit,
  points: readonly (readonly [number, number])[],
  length: number,
  color: number,
  at: Place = {},
  finish: Finish = 'matt',
) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false })
    .translate(0, 0, -length / 2)
    .rotateY(Math.PI / 2);
  kit.add(geometry, color, at, finish);
}
/**
 * Profiled steel sheet, facing +z, its foot in the middle of its place: flat pans and raised
 * ribs with the folds between them, dirtier toward the ground.
 */
export function sheet(
  kit: Kit,
  length: number,
  height: number,
  color: number,
  at: Place = {},
  { pitch = 0.5, deep = 0.05, dirt = 0.72, finish = 'gloss' as Finish } = {},
) {
  const count = Math.max(1, Math.round(length / pitch)),
    step = length / count;
  const line: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const x = -length / 2 + i * step;
    line.push([x, 0], [x + step * 0.5, 0], [x + step * 0.58, deep], [x + step * 0.92, deep]);
  }
  line.push([length / 2, 0]);
  const levels = dirt < 1 ? [0, Math.min(0.8, height / 2), height] : [0, height];
  const position: number[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [xa, za] = line[i]!,
      [xb, zb] = line[i + 1]!;
    for (let k = 0; k + 1 < levels.length; k++) {
      const [lo, hi] = [levels[k]!, levels[k + 1]!];
      position.push(xa, lo, za, xb, lo, zb, xa, hi, za, xa, hi, za, xb, lo, zb, xb, hi, zb);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.computeVertexNormals();
  const clean = new THREE.Color(color),
    foot = clean.clone().multiplyScalar(dirt).getHex();
  kit.add(geometry, dirt < 1 ? (_x, y) => (y < 0.01 ? foot : color) : color, at, finish);
}
/** A steel section standing `h` high: two flanges and the web between them. */
export function column(kit: Kit, h: number, x: number, z: number, color: number, turned = false) {
  kit.in({ x, z, ry: turned ? Math.PI / 2 : 0 }, () => {
    for (const side of [-1, 1]) kit.box(0.3, h, 0.035, color, 0, h / 2, side * 0.17, {}, 'metal');
    kit.box(0.03, h, 0.32, color, 0, h / 2, 0, {}, 'metal');
    kit.box(0.46, 0.04, 0.5, color, 0, 0.06, 0, {}, 'metal');
  });
}
/** Black and yellow, along x. */
export function hazard(kit: Kit, length: number, h: number, at: Place) {
  const count = Math.max(2, Math.round(length / 0.22) & ~1);
  kit.in(at, () => {
    const w = length / count,
      lean = h * 0.8;
    kit.box(length, h, 0.012, YELLOW, 0, 0, 0, {}, 'gloss');
    for (let i = 0; i < count; i += 2) {
      const x = -length / 2 + (i + 0.5) * w,
        right = Math.min(length / 2, x + w / 2 + lean / 2);
      kit.quads(
        [
          [
            [x - w / 2, -h / 2, 0.008],
            [Math.min(length / 2, x - w / 2 + lean / 2), h / 2, 0.008],
          ],
          [
            [x + w / 2, -h / 2, 0.008],
            [right, h / 2, 0.008],
          ],
        ],
        BLACK,
        'gloss',
      );
    }
  });
}
/** A wheel standing on the ground at its place, turning about its own x. */
export function wheel(kit: Kit, r: number, width: number, at: Place = {}, hub = STEEL) {
  kit.in({ ...at, y: (at.y ?? 0) + r, rz: Math.PI / 2 }, () => {
    kit.lathe(
      [
        [r * 0.52, -width / 2],
        [r * 0.86, -width / 2],
        [r * 0.98, -width * 0.32],
        [r, 0],
        [r * 0.98, width * 0.32],
        [r * 0.86, width / 2],
        [r * 0.52, width / 2],
      ],
      RUBBER,
      {},
      'matt',
      20,
    );
    for (const side of [-1, 1]) {
      kit.cyl(r * 0.53, r * 0.53, 0.02, hub, 0, side * width * 0.4, 0, 16, 'metal');
      kit.cyl(r * 0.2, r * 0.24, 0.06, hub, 0, side * width * 0.44, 0, 10, 'metal');
    }
  });
}
/** A travelling case: a ribbed shell on wheels with its handle, lying or standing. */
export function suitcase(kit: Kit, color: number, at: Place = {}, size = 1) {
  kit.in({ ...at, sx: size, sy: size, sz: size }, () => {
    soft(kit, 0.48, 0.66, 0.27, 0.06, color, { y: 0.39 });
    for (let k = -2; k <= 2; k++)
      for (const side of [-1, 1])
        soft(kit, 0.03, 0.52, 0.02, 0.008, color, { x: k * 0.08, y: 0.39, z: side * 0.137 });
    kit.box(0.486, 0.66, 0.012, BLACK, 0, 0.39, 0, {}, 'matt');
    soft(kit, 0.16, 0.03, 0.035, 0.01, BLACK, { y: 0.745 });
    for (const x of [-0.18, 0.18])
      for (const z of [-0.09, 0.09]) kit.bead(0.032, BLACK, x, 0.032, z);
    kit.box(0.05, 0.1, 0.004, 0xf4f1e6, 0.12, 0.66, 0.139, { rz: 0.2 });
  });
}
/** A soft holdall with its two straps. */
export function holdall(kit: Kit, color: number, at: Place = {}) {
  kit.in(at, () => {
    kit.cyl(0.17, 0.17, 0.62, color, 0, 0.17, 0, 14, 'cloth', { rz: Math.PI / 2 });
    for (const x of [-0.31, 0.31]) kit.ball(0.168, color, x, 0.17, 0, 'cloth', 1);
    for (const z of [-0.06, 0.06])
      kit.tube(
        [
          [-0.16, 0.3, z],
          [-0.12, 0.42, z * 0.5],
          [0.12, 0.42, z * 0.5],
          [0.16, 0.3, z],
        ],
        0.012,
        BLACK,
        'matt',
        12,
      );
    for (const x of [-0.16, 0.16])
      kit.ring(0.174, 0.008, BLACK, { x, y: 0.17, rz: Math.PI / 2 }, 'matt', Math.PI * 2, 14);
  });
}
/** A wooden packing case, `s` meters each way: boards, battens and a stencil. */
export function crate({ still, fine }: Kits, s: number, at: Place, mark: string) {
  still.in(at, () => {
    still.box(s - 0.08, s - 0.06, s - 0.08, 0xa07c50, 0, s / 2, 0, {}, 'wood');
    const batten = 0xb8925f,
      b = Math.min(0.14, s * 0.1);
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        still.box(b, s, b, batten, (x * (s - b)) / 2, s / 2, (z * (s - b)) / 2, {}, 'wood');
    for (const y of [b / 2, s - b / 2])
      for (const side of [-1, 1]) {
        still.box(s - b, b, 0.04, batten, 0, y, side * (s / 2 - 0.02), {}, 'wood');
        still.box(0.04, b, s - b, batten, side * (s / 2 - 0.02), y, 0, {}, 'wood');
      }
    const lean = Math.atan2(s - 2 * b, s - b);
    for (const side of [-1, 1])
      still.box(
        Math.hypot(s - 2 * b, s - b) - b * 0.4,
        b * 0.8,
        0.03,
        batten,
        0,
        s / 2,
        side * (s / 2 - 0.02),
        { rz: lean * side },
        'wood',
      );
    still.box(s - 0.02, 0.03, s - 0.02, 0xaa8555, 0, s - 0.015, 0, {}, 'wood');
    for (let k = 1; k < 6; k++)
      fine.box(0.012, 0.006, s - 0.04, 0x4c3821, -s / 2 + (k * s) / 6, s + 0.001, 0);
    for (const side of [-1, 1])
      print(
        fine,
        `crate ${mark}`,
        [256, 128],
        s * 0.5,
        s * 0.25,
        plate('#a98456', '#3a2a18', mark, 'HANDLE WITH CARE'),
        { x: side * (s / 2 + 0.002), y: s * 0.56, ry: (side * Math.PI) / 2 },
      );
  });
}
/** A steel drum with its rolling hoops and bungs. */
export function drum({ still, fine }: Kits, color: number, at: Place) {
  still.in(at, () => {
    still.lathe(
      [
        [0, 0.01],
        [0.29, 0.01],
        [0.3, 0.03],
        [0.285, 0.05],
        [0.285, 0.28],
        [0.3, 0.3],
        [0.285, 0.32],
        [0.285, 0.57],
        [0.3, 0.59],
        [0.285, 0.61],
        [0.285, 0.85],
        [0.3, 0.88],
        [0.285, 0.88],
        [0.275, 0.855],
        [0, 0.855],
      ],
      color,
      {},
      'metal',
      20,
    );
    fine.cyl(0.035, 0.035, 0.03, STEEL, 0.17, 0.865, 0, 10, 'metal');
    fine.cyl(0.02, 0.02, 0.03, STEEL, -0.18, 0.865, 0.03, 8, 'metal');
  });
}
/** A fire extinguisher on its bracket, its back to -z. */
export function extinguisher(kit: Kit, at: Place) {
  kit.in(at, () => {
    kit.lathe(
      [
        [0, 0],
        [0.075, 0],
        [0.08, 0.02],
        [0.08, 0.4],
        [0.055, 0.47],
        [0.025, 0.5],
        [0.025, 0.53],
        [0, 0.53],
      ],
      0xc3241b,
      { z: 0.1 },
      'gloss',
      16,
    );
    kit.box(0.03, 0.03, 0.16, BLACK, 0, 0.56, 0.12, { rx: -0.2 });
    kit.box(0.03, 0.02, 0.15, BLACK, 0, 0.6, 0.12, { rx: 0.1 });
    kit.tube(
      [
        [0, 0.54, 0.08],
        [0.1, 0.5, 0.09],
        [0.11, 0.3, 0.1],
        [0.09, 0.14, 0.12],
      ],
      0.012,
      BLACK,
      'matt',
      12,
    );
    print(kit, 'extinguisher', [64, 64], 0.2, 0.2, extinguisherSign, { y: 0.95, z: 0.012 });
    print(kit, 'dry powder', [64, 64], 0.1, 0.13, plate('#f2efe6', '#a11f18', 'ABC', 'POWDER'), {
      y: 0.26,
      z: 0.182,
    });
  });
}
const extinguisherSign: Draw = (g, w, h) => {
  fill(g, '#c3241b', 0, 0, w, h);
  fill(g, '#ffffff', w * 0.38, h * 0.32, w * 0.24, h * 0.5);
  fill(g, '#ffffff', w * 0.45, h * 0.18, w * 0.1, h * 0.16);
  fill(g, '#ffffff', w * 0.45, h * 0.18, w * 0.3, h * 0.06);
};
/** A handrail along points on a floor: posts, a top rail and a knee rail. */
export function rail(
  kit: Kit,
  points: readonly (readonly [number, number, number])[],
  color = STEEL,
  h = 1.1,
) {
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i]!, points[i + 1]!];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      posts = Math.max(1, Math.round(long / 1.5));
    for (const up of [h, h * 0.52])
      kit.bar([a[0], a[1] + up, a[2]], [b[0], b[1] + up, b[2]], 0.022, color, 'metal');
    for (let k = 0; k <= posts; k++) {
      const t = k / posts,
        x = a[0] + (b[0] - a[0]) * t,
        y = a[1] + (b[1] - a[1]) * t,
        z = a[2] + (b[2] - a[2]) * t;
      kit.bar([x, y, z], [x, y + h, z], 0.022, color, 'metal');
    }
  }
}

// ----- floors ------------------------------------------------------------------------------

const noise = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** Speckle and soft blotches over a color, wrapping round so that it repeats unseen. */
function mottle(g: G, size: number, ground: string, seed: number, blotches: number) {
  const next = noise(seed);
  fill(g, ground, 0, 0, size, size);
  for (let i = 0; i < blotches; i++) {
    const x = next() * size,
      y = next() * size,
      r = size * (0.04 + next() * 0.13),
      tone = next() > 0.5 ? '255,250,240' : '30,32,36';
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) {
        if (x + dx + r < 0 || x + dx - r > size || y + dy + r < 0 || y + dy - r > size) continue;
        const spot = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        spot.addColorStop(0, `rgba(${tone},.07)`);
        spot.addColorStop(1, `rgba(${tone},0)`);
        g.fillStyle = spot;
        g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
  }
  for (let i = 0; i < size * 14; i++) {
    g.fillStyle = next() > 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.09)';
    g.fillRect(next() * size, next() * size, 1 + next() * 1.6, 1 + next() * 1.6);
  }
  return next;
}
const floor = (
  meters: number,
  roughness: number,
  draw: (g: G, size: number) => void,
  flat = false,
) => {
  const size = 1024;
  const map = drawn(size, size, (g) => draw(g, size));
  if (map) {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
  }
  const material = new THREE.MeshStandardMaterial({ map, roughness });
  material.userData.uv = { u: meters, v: meters };
  if (flat)
    Object.assign(material, {
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    });
  return material;
};
function joints(g: G, size: number, count: number, width: number, color: string, lip: string) {
  for (let i = 0; i < count; i++) {
    const p = ((i + 0.5) * size) / count;
    fill(g, lip, p - width, 0, width * 2.6, size);
    fill(g, lip, 0, p - width, size, width * 2.6);
  }
  for (let i = 0; i < count; i++) {
    const p = ((i + 0.5) * size) / count;
    fill(g, color, p - width / 2, 0, width, size);
    fill(g, color, 0, p - width / 2, size, width);
  }
}
/** The airport's own floors: the apron's slabs, sealed hangar concrete, the terminal's terrazzo. */
export const floors = () => ({
  apron: floor(
    15,
    0.95,
    (g, size) => {
      const next = mottle(g, size, '#85837c', 71, 90);
      // Slabs poured on different days are not quite the same color.
      for (const [x, y, tone] of [
        [0, 0, 'rgba(0,0,0,.05)'],
        [1, 1, 'rgba(255,250,235,.06)'],
      ] as const)
        for (const dx of [-0.25, 0.75])
          for (const dy of [-0.25, 0.75])
            fill(g, tone, (x / 2 + dx) * size, (y / 2 + dy) * size, size / 2, size / 2);
      joints(g, size, 2, 4, '#4b4a46', 'rgba(60,58,52,.2)');
      for (let i = 0; i < 9; i++) {
        const x = next() * size,
          y = next() * size,
          r = 8 + next() * 26;
        const oil = g.createRadialGradient(x, y, 0, x, y, r);
        oil.addColorStop(0, 'rgba(28,26,24,.34)');
        oil.addColorStop(0.6, 'rgba(28,26,24,.16)');
        oil.addColorStop(1, 'rgba(28,26,24,0)');
        g.fillStyle = oil;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      g.strokeStyle = 'rgba(50,48,44,.35)';
      g.lineWidth = 1.2;
      for (let i = 0; i < 5; i++) {
        let x = next() * size,
          y = next() * size;
        g.beginPath();
        g.moveTo(x, y);
        for (let k = 0; k < 14; k++)
          g.lineTo((x += (next() - 0.4) * 24), (y += (next() - 0.4) * 24));
        g.stroke();
      }
    },
    true,
  ),
  sealed: floor(12, 0.42, (g, size) => {
    const next = mottle(g, size, '#747978', 29, 120);
    joints(g, size, 2, 2, '#55595a', 'rgba(40,44,46,.1)');
    // Tyre marks and drips.
    for (let i = 0; i < 7; i++) {
      g.strokeStyle = 'rgba(25,26,28,.1)';
      g.lineWidth = 9 + next() * 7;
      g.beginPath();
      const y = next() * size;
      g.moveTo(-20, y);
      g.quadraticCurveTo(size / 2, y + (next() - 0.5) * 240, size + 20, y);
      g.stroke();
    }
    for (let i = 0; i < 26; i++) {
      g.fillStyle = 'rgba(26,24,20,.22)';
      g.beginPath();
      g.arc(next() * size, next() * size, 2 + next() * 7, 0, 7);
      g.fill();
    }
  }),
  hall: floor(4.8, 0.5, (g, size) => {
    const next = mottle(g, size, '#94918a', 53, 30);
    const chips = ['#737069', '#b9b6ad', '#5b6062', '#a5947a', '#857d70'];
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = chips[Math.floor(next() * chips.length)]!;
      const x = next() * size,
        y = next() * size,
        r = 1.2 + next() * 3;
      g.beginPath();
      g.moveTo(x - r, y);
      g.lineTo(x, y - r * (0.5 + next()));
      g.lineTo(x + r, y + r * 0.4);
      g.lineTo(x - r * 0.2, y + r);
      g.fill();
    }
    joints(g, size, 4, 2, '#6a675f', 'rgba(0,0,0,.04)');
  }),
});
/** Chain link: the wires, and nothing between them. */
export function chainLink() {
  const size = 128;
  const map = drawn(size, size, (g) => {
    g.lineWidth = 7;
    g.lineCap = 'round';
    for (const [color, off] of [
      ['#5c6468', 2],
      ['#c3cacd', 0],
    ] as const) {
      g.strokeStyle = color;
      for (const k of [-1, 0, 1]) {
        g.beginPath();
        g.moveTo(k * size + off, off);
        g.lineTo((k + 1) * size + off, size + off);
        g.moveTo((k + 1) * size + off, off);
        g.lineTo(k * size + off, size + off);
        g.stroke();
      }
    }
  });
  if (map) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const material = new THREE.MeshStandardMaterial({
    map,
    transparent: true,
    alphaTest: 0.08,
    depthWrite: false,
    side: THREE.DoubleSide,
    roughness: 0.5,
    metalness: 0.4,
  });
  material.userData.uv = { u: 0.12, v: 0.12 };
  return material;
}
