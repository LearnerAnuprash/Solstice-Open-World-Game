import * as THREE from 'three';
import { view } from '../../rendering/Simpler.js';
import { drawn } from '../../entities/ModelKit.js';
import { roof } from './Palace.js';
import { clothe, prepareSurfaces, type Layer } from './Surface.js';

/**
 * How a surface takes the light. All of the fair is drawn with these few materials, each
 * colored by its corners, so detail costs triangles and not draw calls.
 *  - matt: paint, wood, food
 *  - gloss: lacquer, chrome and brass
 *  - cloth: canopies and flags, seen from both sides and lit from within at night
 *  - glow: lit panels and neon, dark by day
 *  - sign: whatever is painted on the shared sheet of signs
 *  - brick, stone, plaster, wood, tile: what walls, floors and roofs are built of
 *  - silk: paper and silk lanterns, light from inside after dark
 *  - crust, dough, wet, china: food, and what it is served in
 *  - metal: bare or thinly painted steel; lamp: a small light that is always on
 *  - label, screen: printed matter and lit screens off the airport's sheet (see airport/Parts)
 */
export type Finish =
  | 'matt'
  | 'gloss'
  | 'cloth'
  | 'glow'
  | 'sign'
  | 'brick'
  | 'stone'
  | 'plaster'
  | 'wood'
  | 'tile'
  | 'silk'
  | 'crust'
  | 'dough'
  | 'wet'
  | 'china'
  | 'metal'
  | 'lamp'
  | 'label'
  | 'screen';
/** Finishes that take a picture or a pattern by the shape's own uv. */
const MAPPED: ReadonlySet<string> = new Set<Finish>(['sign', 'tile', 'label', 'screen']);

/** Lights and prints: they throw no shadow. */
const FLAT: ReadonlySet<string> = new Set<Finish>(['glow', 'silk', 'sign', 'label', 'screen']);

/** How far the lamps are up: 0 by day, 1 at night. */
export const lamps = { value: 0 };

function painted(
  options: THREE.MeshStandardMaterialParameters,
  day: number,
  night: number,
  layer: Layer | null = null,
) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, ...options });
  material.onBeforeCompile = (shader) => {
    if (layer) clothe(shader, layer, layer === 'tile');
    if (!night) return;
    // A surface lights up in its own color.
    shader.uniforms.lamps = lamps;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float lamps;')
      .replace(
        '#include <emissivemap_fragment>',
        `totalEmissiveRadiance += diffuseColor.rgb * mix(${day.toFixed(2)}, ${night.toFixed(2)}, lamps);`,
      );
  };
  material.customProgramCacheKey = () => `fair${day}/${night}/${layer}`;
  return material;
}
export const FINISHES: Record<Finish, THREE.MeshStandardMaterial> = {
  matt: painted({ roughness: 0.82 }, 0, 0.05, 'worn'),
  gloss: painted({ roughness: 0.34, metalness: 0.12 }, 0, 0.05, 'lacquer'),
  cloth: painted({ roughness: 0.92, side: THREE.DoubleSide }, 0, 0.3, 'weave'),
  glow: painted({ roughness: 0.4 }, 0.12, 1.5),
  sign: painted({ roughness: 0.55 }, 0.04, 0.6),
  brick: painted({ roughness: 0.92 }, 0, 0.05, 'brick'),
  stone: painted({ roughness: 0.8 }, 0, 0.05, 'stone'),
  plaster: painted({ roughness: 0.92 }, 0, 0.06, 'plaster'),
  wood: painted({ roughness: 0.62 }, 0, 0.06, 'wood'),
  tile: painted({ roughness: 0.3, metalness: 0.05, side: THREE.DoubleSide }, 0, 0.05, 'tile'),
  silk: painted({ roughness: 0.6, side: THREE.DoubleSide }, 0.16, 1.15, 'weave'),
  crust: painted({ roughness: 0.62 }, 0.03, 0.1, 'crust'),
  dough: painted({ roughness: 0.5 }, 0.05, 0.12, 'dough'),
  wet: painted({ roughness: 0.11 }, 0.05, 0.1, 'dough'),
  china: painted({ roughness: 0.12, side: THREE.DoubleSide }, 0.02, 0.06),
  metal: painted({ roughness: 0.42, metalness: 0.72 }, 0, 0, 'worn'),
  lamp: painted({ roughness: 0.4 }, 1.4, 1.4),
  label: painted({ roughness: 0.55, alphaTest: 0.4 }, 0, 0.04),
  screen: painted({ roughness: 0.25 }, 0.75, 0.95),
};

// ----- the sheet of signs ----------------------------------------------------------------

const SHEET = 4096,
  TALL = 4096,
  CELL_W = 512,
  CELL_H = 128,
  ACROSS = SHEET / CELL_W;
type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
const cells = new Map<string, { at: number; tall: number; draw: Draw }>();
let used = 0;
/**
 * Room on the sheet for a picture: `tall` cells of 4 to 1 under each other in one column.
 * The same name always gets the same place.
 */
export function onSheet(name: string, draw: Draw, tall = 1) {
  let cell = cells.get(name);
  if (!cell) {
    const rows = TALL / CELL_H;
    let row = used % rows;
    if (row + tall > rows) used += rows - row;
    row = used % rows;
    cells.set(name, (cell = { at: used, tall, draw }));
    used += tall;
    if (used > rows * ACROSS) throw new Error('The sheet of fair signs is full.');
  }
  const row = cell.at % (TALL / CELL_H),
    column = Math.floor(cell.at / (TALL / CELL_H));
  const inset = 1.5 / SHEET;
  return {
    u0: (column * CELL_W) / SHEET + inset,
    u1: ((column + 1) * CELL_W) / SHEET - inset,
    v0: 1 - ((row + cell.tall) * CELL_H) / TALL + inset,
    v1: 1 - (row * CELL_H) / TALL - inset,
  };
}
/** Paint every sign asked for so far. Without a page (in tests) signs stay blank. */
export function paintSheet() {
  prepareSurfaces();
  const map = drawn(SHEET, TALL, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, SHEET, TALL);
    for (const { at, tall, draw } of cells.values()) {
      const rows = TALL / CELL_H;
      g.save();
      g.beginPath();
      const x = Math.floor(at / rows) * CELL_W,
        y = (at % rows) * CELL_H;
      g.rect(x, y, CELL_W, CELL_H * tall);
      g.clip();
      g.translate(x, y);
      draw(g, CELL_W, CELL_H * tall);
      g.restore();
    }
  });
  if (!map) return;
  FINISHES.sign.map?.dispose();
  FINISHES.sign.map = map;
  FINISHES.sign.needsUpdate = true;
}
/** Fairground lettering: a bold face with a thick outline and a drop shadow, fitted to width. */
export function lettering(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  width: number,
  fill: string,
  edge: string,
) {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const face = (px: number) => `900 ${px}px "Arial Black", "Trebuchet MS", system-ui, sans-serif`;
  g.font = face(size);
  const wide = g.measureText(text)?.width ?? 0;
  if (wide > width) g.font = face((size * width) / wide);
  g.lineWidth = size * 0.24;
  g.strokeStyle = 'rgba(0,0,0,.35)';
  g.strokeText(text, x + size * 0.05, y + size * 0.08);
  g.strokeStyle = edge;
  g.strokeText(text, x, y);
  g.fillStyle = fill;
  g.fillText(text, x, y);
}
/** What the boards say, in the characters painted over the English. */
const HANZI: Record<string, string> = {
  'LANTERN CITY': '灯 城 大 庙 会',
  TICKETS: '售票处',
  PRIZES: '奖品',
  FIREWORKS: '烟花爆竹',
  "CHILDREN'S PARK": '儿童乐园',
  'PHOTO WALL': '照片墙',
  'PHOTO BOOTH': '照相馆',
  'SUGAR HAWS': '冰糖葫芦',
  'CREPE MASTER': '煎饼果子',
  'DRAGON BASKET': '小笼汤包',
  'CLOUD BUNS': '鲜肉包子',
  'FIRE ALLEY': '羊肉串',
  'LONG LIFE NOODLES': '长寿面',
  'MOON PALACE': '月饼',
  'SUGAR PAINTER': '糖画',
  'PEONY CLOUD': '花式棉花糖',
  'THE TEA HOUSE': '茶馆',
  'BALLOON SHOOT': '射气球',
  'RING TOSS': '套圈',
  'TIN CAN ALLEY': '打罐子',
  'HOOP DREAMS': '投篮',
  'HIGH STRIKER': '大力士',
  'WHACK-A-MOUSE': '打地鼠',
  'HOOK A DUCK': '钓鸭子',
  'WHEEL OF FORTUNE': '幸运大转盘',
  'HOO HEY HOW': '鱼虾蟹',
  'TIN HORSE DERBY': '赛马',
  COLUMBUS: '海盗船',
  'THUNDER DROP': '跳楼机',
  'THE JADE DRAGON': '翡翠神龙',
  'PAGODA SLIDE': '宝塔滑梯',
  'WALL OF DEATH': '飞车走壁',
  'DODGEM PALACE': '碰碰车',
  'MOON WHEEL': '月轮',
  'JADE CAROUSEL': '旋转木马',
  'LANTERN CHAIRS': '飞椅',
  'PORCELAIN CUPS': '青花杯',
  'BOUNCY CASTLE': '蹦蹦床',
};
const BRUSH = '"Kaiti SC", KaiTi, STKaiti, "Noto Serif CJK SC", "Songti SC", SimSun, serif';
/** A lacquered name board: a gilt fret round it, characters over the name. */
export function board(
  text: string,
  ground: string,
  fill = '#f6cf6a',
  edge = '#2a0f0a',
  characters = HANZI[text],
): Draw {
  return (g, w, h) => {
    g.fillStyle = ground;
    g.fillRect(0, 0, w, h);
    // Brushed lacquer: darker toward the edges, fine streaks along it.
    const shade = g.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, 'rgba(255,220,180,.12)');
    shade.addColorStop(0.5, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,.34)');
    g.fillStyle = shade;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = i % 2 ? 'rgba(0,0,0,.05)' : 'rgba(255,230,200,.035)';
      g.fillRect(0, (i * 37) % h, w, 1);
    }
    g.strokeStyle = '#d9a637';
    g.lineWidth = h * 0.045;
    g.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h * 0.9);
    g.lineWidth = h * 0.014;
    g.strokeRect(h * 0.11, h * 0.11, w - h * 0.22, h * 0.78);
    // Key fret in the corners.
    for (const [x, y, sx, sy] of [
      [0.11, 0.11, 1, 1],
      [w / h - 0.11, 0.11, -1, 1],
      [0.11, 0.89, 1, -1],
      [w / h - 0.11, 0.89, -1, -1],
    ] as const) {
      g.beginPath();
      [
        [0.2, 0],
        [0.2, 0.15],
        [0.07, 0.15],
        [0.07, 0.07],
        [0.13, 0.07],
        [0.13, 0.1],
      ].forEach(([a, b], i) => {
        const px = (x + a! * sx) * h,
          py = (y + b! * sy) * h;
        if (i) g.lineTo(px, py);
        else g.moveTo(px, py);
      });
      g.lineWidth = h * 0.02;
      g.stroke();
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const write = (what: string, font: string, size: number, y: number) => {
      g.font = `${size}px ${font}`;
      const wide = g.measureText(what)?.width ?? 0;
      const room = w - h * 0.62;
      if (wide > room) g.font = `${(size * room) / wide}px ${font}`;
      g.fillStyle = edge;
      g.fillText(what, w / 2 + h * 0.012, y + h * 0.018);
      g.fillStyle = fill;
      g.fillText(what, w / 2, y);
    };
    if (!characters) return write(text, 'Georgia, "Times New Roman", serif', h * 0.48, h * 0.53);
    write(characters, BRUSH, h * 0.47, h * 0.4);
    write(text, 'Georgia, "Times New Roman", serif', h * 0.22, h * 0.76);
  };
}
/** Characters down a hanging banner. */
export function banner(characters: string, ground = '#a11a1a', ink = '#f4cf72'): Draw {
  return (g, w, h) => {
    g.fillStyle = ground;
    g.fillRect(0, 0, w, h);
    g.save();
    // The cell lies on its side: the banner hangs from its right edge.
    g.translate(w, 0);
    g.rotate(Math.PI / 2);
    g.strokeStyle = ink;
    g.lineWidth = h * 0.04;
    g.strokeRect(h * 0.07, h * 0.07, h * 0.86, w - h * 0.14);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const all = [...characters];
    const size = Math.min(h * 0.62, (w - h * 0.4) / all.length);
    g.font = `${size}px ${BRUSH}`;
    all.forEach((c, i) => g.fillText(c, h / 2, h * 0.2 + ((i + 0.5) / all.length) * (w - h * 0.4)));
    g.restore();
  };
}

// ----- shapes ----------------------------------------------------------------------------

interface Bucket {
  /** What it is made of: how large each part is, and where its triangles are in the list. */
  parts: { size: number; from: number; count: number }[];
  position: number[];
  normal: number[];
  color: number[];
  uv: number[];
  index: number[];
}
export interface Place {
  x?: number;
  y?: number;
  z?: number;
  /** Turns, applied in the order x, y, z of an Euler angle ('YXZ': heading first). */
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}
export interface Bulb {
  x: number;
  y: number;
  z: number;
  color: number;
  /** Its place in the chase, 0 to 1, and how large it is, m. */
  phase: number;
  size: number;
}
const matrix = new THREE.Matrix4(),
  whole = new THREE.Matrix4(),
  turn = new THREE.Quaternion(),
  euler = new THREE.Euler(0, 0, 0, 'YXZ'),
  at = new THREE.Vector3(),
  scale = new THREE.Vector3(),
  point = new THREE.Vector3(),
  other = new THREE.Vector3(),
  up = new THREE.Vector3(0, 1, 0),
  normals = new THREE.Matrix3(),
  extent = new THREE.Box3(),
  tint = new THREE.Color();
const shapes = new Map<string, THREE.BufferGeometry>();
const shape = (key: string, make: () => THREE.BufferGeometry) => {
  let found = shapes.get(key);
  if (!found) shapes.set(key, (found = make()));
  return found;
};

/** Parts up to these sizes, m, can be left out of a mesh seen from afar. */
const SMALL = [0.12, 0.25, 0.5, 1, 1.6];
/** A bucket's triangles with its largest parts first, noting where each size of part ends. */
function largestFirst(bucket: Bucket, finish: Finish, geometry: THREE.BufferGeometry) {
  // A roof is all small tiles: without them there is no roof.
  if (finish === 'tile') return bucket.index;
  bucket.parts.sort((a, b) => b.size - a.size);
  const index: number[] = [];
  const cuts = SMALL.map(() => 0);
  for (const { size, from, count } of bucket.parts) {
    for (let i = from; i < from + count; i++) index.push(bucket.index[i]!);
    SMALL.forEach((small, k) => {
      if (size > small) cuts[k] = index.length;
    });
  }
  geometry.userData.cuts = cuts;
  return index;
}
/**
 * Draw a mesh from a kit without the parts too small to see, `away` meters from its middle:
 * what covers less than about two pixels.
 */
export function thin(mesh: THREE.Mesh, away: number) {
  const { geometry } = mesh;
  const cuts = geometry.userData.cuts as number[] | undefined;
  if (!cuts) return;
  const unseen = ((away - geometry.boundingSphere!.radius) / view.reach) * 0.002;
  let count = Infinity;
  for (let k = 0; k < SMALL.length && SMALL[k]! <= unseen; k++) count = cuts[k]!;
  geometry.drawRange.count = count;
}
/** Which of `SMALL` is too small to leave a mark on the sun's shadow map (11 cm a pixel). */
const SHADELESS = 1;
/** Leave a mesh's smallest parts out of its shadow, unless it is a small thing itself. */
export function plainShadow(mesh: THREE.Mesh) {
  const { geometry } = mesh;
  const cuts = geometry.userData.cuts as number[] | undefined;
  if (!cuts || !mesh.castShadow || geometry.boundingSphere!.radius < 1) return;
  let seen = Infinity;
  mesh.onBeforeShadow = () => {
    seen = geometry.drawRange.count;
    geometry.drawRange.count = Math.min(seen, cuts[SHADELESS]!);
  };
  mesh.onAfterShadow = () => (geometry.drawRange.count = seen);
}
/**
 * Shapes painted and put together. Everything static is cut up in cells of `cell` meters,
 * so what is behind the camera or far away is left out.
 */
export class Kit {
  private readonly buckets = new Map<string, Bucket>();
  readonly bulbs: Bulb[] = [];
  protected readonly stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  /** Holds the small parts, drawn only from nearby, and always stands in the same frame. */
  private detail: Kit | null = null;
  constructor(private readonly cell = 0) {}
  /** A kit for the details of what is built here: it follows wherever this one builds. */
  finer(cell = 0) {
    return (this.detail = new Kit(cell));
  }
  /** Build something in a frame of its own: at a place, turned. */
  in(place: Place, build: () => void) {
    this.enter(place);
    this.detail?.enter(place);
    build();
    this.stack.pop();
    this.detail?.stack.pop();
  }
  private enter(place: Place) {
    this.stack.push(this.stack[this.stack.length - 1]!.clone().multiply(this.frame(place)));
  }
  private frame({ x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 }: Place) {
    turn.setFromEuler(euler.set(rx, ry, rz));
    return matrix.compose(at.set(x, y, z), turn, scale.set(sx, sy, sz));
  }
  /** Every triangle built so far, before `build` lets go of them. */
  eachTriangle(visit: (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => void) {
    const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
    for (const { position, index } of this.buckets.values())
      for (let i = 0; i < index.length; i += 3) {
        corners.forEach((corner, k) => corner.fromArray(position, index[i + k]! * 3));
        visit(...corners);
      }
  }
  /** `color` may be a function of the corner, for stripes and shading. */
  add(
    geometry: THREE.BufferGeometry,
    color: number | ((x: number, y: number, z: number) => number),
    place: Place = {},
    finish: Finish = 'matt',
    sharp = false,
  ) {
    whole.multiplyMatrices(this.stack[this.stack.length - 1]!, this.frame(place));
    this.put(sharp && geometry.index ? geometry.toNonIndexed() : geometry, color, finish, sharp);
  }
  private put(
    geometry: THREE.BufferGeometry,
    color: number | ((x: number, y: number, z: number) => number),
    finish: Finish,
    sharp = false,
  ) {
    const e = whole.elements;
    const key = this.cell
      ? `${finish}|${Math.floor(e[12]! / this.cell)},${Math.floor(e[14]! / this.cell)}`
      : finish;
    let bucket = this.buckets.get(key);
    if (!bucket)
      this.buckets.set(
        key,
        (bucket = { parts: [], position: [], normal: [], color: [], uv: [], index: [] }),
      );
    const { position, normal, uv } = geometry.attributes,
      index = geometry.index;
    const first = bucket.position.length / 3,
      flipped = whole.determinant() < 0;
    normals.getNormalMatrix(whole);
    if (typeof color === 'number') tint.setHex(color);
    extent.makeEmpty();
    for (let i = 0; i < position!.count; i++) {
      point.fromBufferAttribute(position!, i);
      if (typeof color !== 'number') {
        // Sharp: a face is one color, that of its middle, so stripes keep their edges.
        if (!sharp) tint.setHex(color(point.x, point.y, point.z));
        else if (i % 3 === 0) {
          const mid = (axis: 'getX' | 'getY' | 'getZ') =>
            (position![axis](i) + position![axis](i + 1) + position![axis](i + 2)) / 3;
          tint.setHex(color(mid('getX'), mid('getY'), mid('getZ')));
        }
      }
      point.applyMatrix4(whole);
      extent.expandByPoint(point);
      bucket.position.push(point.x, point.y, point.z);
      point.fromBufferAttribute(normal!, i).applyMatrix3(normals).normalize();
      bucket.normal.push(point.x, point.y, point.z);
      bucket.color.push(tint.r, tint.g, tint.b);
      if (MAPPED.has(finish)) bucket.uv.push(uv?.getX(i) ?? 0, uv?.getY(i) ?? 0);
    }
    const count = index?.count ?? position!.count;
    const size = extent.isEmpty() ? 0 : extent.getSize(point).length();
    bucket.parts.push({ size, from: bucket.index.length, count });
    for (let i = 0; i < count; i += 3) {
      const a = first + (index ? index.getX(i) : i),
        b = first + (index ? index.getX(i + 1) : i + 1),
        c = first + (index ? index.getX(i + 2) : i + 2);
      if (flipped) bucket.index.push(a, c, b);
      else bucket.index.push(a, b, c);
    }
  }
  box(
    w: number,
    h: number,
    d: number,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    turns: Omit<Place, 'x' | 'y' | 'z'> = {},
    finish: Finish = 'matt',
  ) {
    const box = shape('box', () => new THREE.BoxGeometry(1, 1, 1));
    this.add(box, color, { x, y, z, ...turns, sx: w, sy: h, sz: d }, finish);
  }
  /** Upright; `top` and `bottom` are radii. */
  cyl(
    top: number,
    bottom: number,
    h: number,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    sides = 12,
    finish: Finish = 'matt',
    turns: Omit<Place, 'x' | 'y' | 'z'> = {},
  ) {
    const key = `cyl${(top / Math.max(top, bottom)).toFixed(3)}/${(bottom / Math.max(top, bottom)).toFixed(3)}/${sides}`;
    const r = Math.max(top, bottom);
    const geometry = shape(key, () => new THREE.CylinderGeometry(top / r, bottom / r, 1, sides));
    this.add(geometry, color, { x, y, z, ...turns, sx: r, sy: h, sz: r }, finish);
  }
  ball(r: number, color: number, x = 0, y = 0, z = 0, finish: Finish = 'matt', squash = 1) {
    const geometry = shape('ball', () => new THREE.SphereGeometry(1, 14, 10));
    this.add(geometry, color, { x, y, z, sx: r, sy: r * squash, sz: r }, finish);
  }
  /** A small round thing, seen from arm's length at most: far fewer corners. */
  bead(r: number, color: number, x = 0, y = 0, z = 0, finish: Finish = 'matt', squash = 1) {
    const geometry = shape('bead', () => new THREE.SphereGeometry(1, 7, 5));
    this.add(geometry, color, { x, y, z, sx: r, sy: r * squash, sz: r }, finish);
  }
  /** A ring lying flat (its axis up) unless turned. */
  ring(
    r: number,
    tube: number,
    color: number,
    place: Place = {},
    finish: Finish = 'matt',
    arc = Math.PI * 2,
    steps = 40,
  ) {
    const key = `ring${(tube / r).toFixed(4)}/${arc.toFixed(3)}/${steps}`;
    const geometry = shape(key, () =>
      new THREE.TorusGeometry(1, tube / r, 6, steps, arc).rotateX(-Math.PI / 2),
    );
    this.add(geometry, color, { ...place, sx: r, sy: r, sz: r }, finish);
  }
  /** A straight bar between two points. */
  bar(
    from: readonly [number, number, number],
    to: readonly [number, number, number],
    r: number,
    color: number,
    finish: Finish = 'matt',
    sides = 6,
  ) {
    other.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const length = other.length();
    if (length < 1e-4) return;
    turn.setFromUnitVectors(up, other.divideScalar(length));
    at.set((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2);
    matrix.compose(at, turn, scale.set(r, length, r));
    whole.multiplyMatrices(this.stack[this.stack.length - 1]!, matrix);
    this.put(
      shape(`bar${sides}`, () => new THREE.CylinderGeometry(1, 1, 1, sides, 1, true)),
      color,
      finish,
    );
  }
  /** A profile of [radius, height] turned round the upright axis. */
  lathe(
    profile: readonly (readonly [number, number])[],
    color: number | ((x: number, y: number, z: number) => number),
    place: Place = {},
    finish: Finish = 'matt',
    sides = 24,
  ) {
    const geometry = new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      sides,
    );
    this.add(geometry, color, place, finish, typeof color !== 'number');
  }
  /** A round bar bent through points. */
  tube(
    points: readonly (readonly [number, number, number])[],
    r: number,
    color: number,
    finish: Finish = 'matt',
    steps = points.length * 5,
    closed = false,
    sides = 6,
  ) {
    const curve = new THREE.CatmullRomCurve3(
      points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      closed,
    );
    this.add(new THREE.TubeGeometry(curve, steps, r, sides, closed), color, {}, finish);
  }
  /** A little tiled roof on whatever stands under it: glazed in the first of its colors. */
  canopy(w: number, d: number, rise: number, colors: readonly [number, number], y: number) {
    roof(this, w, d, y, rise, { tile: colors[0], sweep: 0.3, roll: 0.3 });
  }
  /** One rounded tongue of a valance, hanging `drop` below the edge between two points. */
  scallop(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    drop: number,
    color: number,
  ) {
    const rows: [number, number, number][][] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4,
        x = a[0] + (b[0] - a[0]) * t,
        z = a[2] + (b[2] - a[2]) * t,
        y = a[1] + (b[1] - a[1]) * t;
      rows.push([
        [x, y, z],
        [x, y - drop * (0.55 + 0.45 * Math.sin(Math.PI * t)), z],
      ]);
    }
    this.quads(rows, color, 'cloth');
  }
  /** A strip of quads through pairs of points. */
  quads(
    rows: readonly (readonly (readonly [number, number, number])[])[],
    color: number | ((x: number, y: number, z: number) => number),
    finish: Finish = 'matt',
    place: Place = {},
    uv?: readonly number[],
  ) {
    const position: number[] = [],
      index: number[] = [];
    const across = rows[0]!.length;
    for (const row of rows) for (const p of row) position.push(...p);
    for (let r = 0; r + 1 < rows.length; r++)
      for (let c = 0; c + 1 < across; c++) {
        const i = r * across + c;
        index.push(i, i + across, i + 1, i + 1, i + across, i + across + 1);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    if (uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    this.add(geometry, color, place, finish);
  }
  /** Something painted on the sheet, `w` by `h` m, facing +z before it is turned. */
  sign(name: string, draw: Draw, w: number, h: number, place: Place = {}, tall = 1) {
    const { u0, u1, v0, v1 } = onSheet(name, draw, tall);
    const plane = new THREE.PlaneGeometry(w, h);
    const uv = plane.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
    this.add(plane, 0xffffff, place, 'sign');
  }
  /** A signboard: the painting, a box behind it, and bulbs chasing round the edge. */
  marquee(name: string, draw: Draw, w: number, h: number, place: Place, bulbs = 0.32, tall = 1) {
    this.in(place, () => {
      this.box(w + 0.2, h + 0.2, 0.12, 0x2a1410, 0, 0, -0.07, {}, 'gloss');
      this.sign(name, draw, w, h, { z: 0.005 }, tall);
      this.sign(name, draw, w, h, { z: -0.135, ry: Math.PI }, tall);
      if (!bulbs) return;
      const around = 2 * (w + h),
        count = Math.round(around / (bulbs * 1.6));
      for (let i = 0; i < count; i++) {
        let s = (i / count) * around;
        let x = -w / 2,
          y = h / 2;
        if (s < w) x += s;
        else if ((s -= w) < h) [x, y] = [w / 2, h / 2 - s];
        else if ((s -= h) < w) [x, y] = [w / 2 - s, -h / 2];
        else y = -h / 2 + (s - w);
        this.bulb(x, y, 0.05, 0xffdf8a, (i % 3) / 3, 0.09);
      }
    });
  }
  /** A light bulb: a glass bead by day, a glowing point at night. */
  bulb(x: number, y: number, z: number, color = 0xffd98a, phase = 0, size = 0.12) {
    point.set(x, y, z).applyMatrix4(this.stack[this.stack.length - 1]!);
    this.bulbs.push({ x: point.x, y: point.y, z: point.z, color, phase, size });
  }
  /** Bulbs (and the wire they hang from) sagging between two points. */
  string(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    sag: number,
    colors: readonly number[],
    gap = 0.75,
    size = 0.15,
  ) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const count = Math.max(2, Math.round(length / gap));
    const on = (t: number): [number, number, number] => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t),
      a[2] + (b[2] - a[2]) * t,
    ];
    const pieces = Math.min(10, Math.ceil(length / 2));
    for (let i = 0; i < pieces; i++)
      this.bar(on(i / pieces), on((i + 1) / pieces), 0.012, 0x20242a, 'matt', 3);
    for (let i = 1; i < count; i++) {
      const [x, y, z] = on(i / count);
      this.bulb(x, y - 0.07, z, colors[i % colors.length], (i % 4) / 4, size);
    }
  }
  /** Little flags on a line. */
  bunting(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    sag: number,
    colors: readonly number[],
  ) {
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const count = Math.max(3, Math.round(length / 0.62));
    const on = (t: number): [number, number, number] => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t),
      a[2] + (b[2] - a[2]) * t,
    ];
    for (let i = 0; i < count; i++) {
      const p = on((i + 0.1) / count),
        q = on((i + 0.9) / count);
      const flap = 0.05 * Math.sin(i * 2.4);
      const tip: [number, number, number] = [
        (p[0] + q[0]) / 2 + flap,
        (p[1] + q[1]) / 2 - 0.42,
        (p[2] + q[2]) / 2 + flap,
      ];
      this.quads(
        [
          [p, q],
          [tip, tip],
        ],
        colors[i % colors.length]!,
        'cloth',
      );
    }
    const pieces = Math.min(10, Math.ceil(length / 2));
    for (let i = 0; i < pieces; i++)
      this.bar(on(i / pieces), on((i + 1) / pieces), 0.01, 0xe9e2d0, 'matt', 3);
  }
  /** The meshes, put into `parent`; the bulbs too, as one cloud of points. */
  build(parent: THREE.Object3D, { shadows = true, name = 'Fair' } = {}) {
    const meshes: THREE.Mesh[] = [];
    for (const [key, bucket] of this.buckets) {
      const finish = key.split('|')[0] as Finish;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(bucket.position, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.normal, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(bucket.color, 3));
      if (MAPPED.has(finish))
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uv, 2));
      geometry.setIndex(largestFirst(bucket, finish, geometry));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, FINISHES[finish]);
      mesh.name = `${name} ${key}`;
      mesh.castShadow = shadows && !FLAT.has(finish);
      mesh.receiveShadow = true;
      plainShadow(mesh);
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.buckets.clear();
    if (this.bulbs.length) parent.add(bulbCloud(this.bulbs));
    return meshes;
  }
  /** Triangles so far, for tests of how heavy it is. */
  get triangles() {
    let sum = 0;
    for (const bucket of this.buckets.values()) sum += bucket.index.length / 3;
    return sum;
  }
}

// ----- bulbs -----------------------------------------------------------------------------

export const bulbTime = { value: 0 };
const bulbScale = { value: 600 };
/** How many pixels a meter is at one meter from the camera; set before drawing. */
export const setBulbScale = (pixels: number) => (bulbScale.value = pixels);
const BULBS = new THREE.ShaderMaterial({
  uniforms: { lamps, time: bulbTime, pixels: bulbScale },
  vertexShader: `
    attribute vec3 tint; attribute float phase; attribute float size;
    uniform float lamps; uniform float time; uniform float pixels;
    varying vec3 vTint; varying float vLit;
    void main(){
      vec4 at=modelViewMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*at;
      // Every third or fourth lamp dims in turn, so light seems to run along the string.
      float chase=fract(time*.9-phase);
      float on=.45+.55*smoothstep(0.,.12,chase)*smoothstep(.72,.5,chase);
      vLit=lamps*on;
      vTint=tint;
      float wide=size*mix(.55,2.6,lamps);
      float want=wide*pixels/max(.1,-at.z);
      // Too small to draw is drawn fainter instead, so that far strings do not sparkle.
      gl_PointSize=clamp(want,1.6,90.);
      vLit*=clamp(want/1.6,.12,1.);
    }`,
  fragmentShader: `
    varying vec3 vTint; varying float vLit; uniform float lamps;
    void main(){
      float d=length(gl_PointCoord-.5)*2.;
      if(d>1.)discard;
      float core=smoothstep(.42,.12,d),halo=pow(1.-d,2.6);
      // By day a bead of colored glass; at night the lamp and its halo.
      float glass=smoothstep(1.,.8,d)*(1.-lamps)*.85;
      vec3 light=vTint*(halo*.7+core*1.6)*vLit*1.5+vec3(1.)*core*vLit*.8;
      vec3 bead=vTint*(.55+.45*smoothstep(.5,0.,length(gl_PointCoord-vec2(.38,.34))));
      gl_FragColor=vec4(bead*glass+light,glass);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
});
export function bulbCloud(bulbs: readonly Bulb[]) {
  const geometry = new THREE.BufferGeometry();
  const color = new THREE.Color();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      bulbs.flatMap((b) => [b.x, b.y, b.z]),
      3,
    ),
  );
  geometry.setAttribute(
    'tint',
    new THREE.Float32BufferAttribute(
      bulbs.flatMap((b) => color.setHex(b.color).toArray()),
      3,
    ),
  );
  geometry.setAttribute(
    'phase',
    new THREE.Float32BufferAttribute(
      bulbs.map((b) => b.phase),
      1,
    ),
  );
  geometry.setAttribute(
    'size',
    new THREE.Float32BufferAttribute(
      bulbs.map((b) => b.size),
      1,
    ),
  );
  geometry.computeBoundingSphere();
  const points = new THREE.Points(geometry, BULBS);
  points.name = 'Fair bulbs';
  return points;
}
