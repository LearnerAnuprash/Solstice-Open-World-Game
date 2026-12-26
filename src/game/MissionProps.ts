import { measure } from './HandsOn.js';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { MissionMark } from '../../shared/protocol.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { weaponModel } from '../entities/WeaponModel.js';
import { Kit, type Finish } from '../world/fair/Kit.js';
import { flaskMesh } from './Lab.js';
import { SNIPER, WEAPONS } from './Weapons.js';

type Prop = NonNullable<MissionMark['prop']>;
/** Too big, or too well bolted down, to go when the crew is done with it. */
export const STAYS: ReadonlySet<Prop> = new Set<Prop>([
  'panel',
  'machine',
  'podium',
  'lantern',
  'pump',
  'hatch',
  'transformer',
  'radio',
  'valve',
]);
const FLASKS = [0xff4f4f, 0x3fa9ff, 0x47e08a, 0xffc23d, 0xc070ff];
const STEEL = 0x8d959b,
  IRON = 0x4a5157,
  BLACK = 0x1c2023,
  RUBBER = 0x17191a,
  BRASS = 0xc79a3e,
  ALARM = 0xf0b81c,
  RED = 0xb3261e;

// ----- lettering: one small sheet for every label ----------------------------------------

const CELL = 256;
type Paint = (g: CanvasRenderingContext2D) => void;
const plate = (ground: string, ink: string, ...lines: string[]): Paint => {
  return (g) => {
    g.fillStyle = ground;
    g.fillRect(0, 0, CELL, CELL);
    g.strokeStyle = g.fillStyle = ink;
    g.lineWidth = 8;
    g.strokeRect(12, 12, CELL - 24, CELL - 24);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((line, i) => {
      let size = 64;
      do g.font = `bold ${(size -= 2)}px sans-serif`;
      while (g.measureText(line).width > CELL - 52);
      g.fillText(line, CELL / 2, CELL / 2 + (i - (lines.length - 1) / 2) * 62);
    });
  };
};
/** A transport diamond: its color, the sign in it and the class number. */
const diamond = (ground: string, ink: string, sign: string, word: string): Paint => {
  return (g) => {
    g.fillStyle = '#e8e6de';
    g.fillRect(0, 0, CELL, CELL);
    g.translate(CELL / 2, CELL / 2);
    g.rotate(Math.PI / 4);
    g.fillStyle = ground;
    g.fillRect(-82, -82, 164, 164);
    g.strokeStyle = ink;
    g.lineWidth = 5;
    g.strokeRect(-72, -72, 144, 144);
    g.rotate(-Math.PI / 4);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 78px sans-serif';
    g.fillText(sign, 0, -26);
    g.font = 'bold 22px sans-serif';
    g.fillText(word, 0, 34);
  };
};
const gauge: Paint = (g) => {
  g.fillStyle = '#f4f1e6';
  g.fillRect(0, 0, CELL, CELL);
  g.translate(CELL / 2, CELL / 2);
  for (let i = 0; i <= 10; i++) {
    g.save();
    g.rotate(-2.3 + i * 0.46);
    g.fillStyle = i > 7 ? '#b3261e' : '#1c2023';
    g.fillRect(-4, -108, 8, i % 5 ? 20 : 34);
    g.restore();
  }
  g.rotate(0.7);
  g.fillStyle = '#b3261e';
  g.fillRect(-4, -84, 8, 104);
  g.beginPath();
  g.arc(0, 0, 14, 0, 7);
  g.fill();
};
const screen: Paint = (g) => {
  g.fillStyle = '#04140c';
  g.fillRect(0, 0, CELL, CELL);
  g.strokeStyle = '#1f6b45';
  g.lineWidth = 2;
  for (let i = 32; i < CELL; i += 32) {
    g.strokeRect(i, -2, 0, CELL + 4);
    g.strokeRect(-2, i, CELL + 4, 0);
  }
  g.strokeStyle = '#7dffb0';
  g.lineWidth = 6;
  g.beginPath();
  for (let x = 0; x <= CELL; x += 4)
    g.lineTo(x, 128 + Math.sin(x * 0.09) * 46 * Math.sin(x * 0.021) + Math.sin(x * 0.4) * 9);
  g.stroke();
};
const page: Paint = (g) => {
  g.fillStyle = '#f3eedf';
  g.fillRect(0, 0, CELL, CELL);
  g.fillStyle = '#2b3138';
  g.font = 'bold 22px serif';
  g.fillText('CONFIDENTIAL', 26, 40);
  for (let i = 0; i < 11; i++) g.fillRect(26, 62 + i * 16, 120 + ((i * 53) % 84), 5);
  g.strokeStyle = '#b3261e';
  g.lineWidth = 5;
  g.strokeRect(148, 196, 84, 36);
};
const crest: Paint = (g) => {
  g.fillStyle = '#1b2a4d';
  g.fillRect(0, 0, CELL, CELL);
  g.translate(CELL / 2, CELL / 2);
  g.strokeStyle = g.fillStyle = '#d9a93a';
  g.lineWidth = 9;
  g.beginPath();
  g.arc(0, 0, 104, 0, 7);
  g.stroke();
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = i % 2 ? 36 : 84,
      a = (i / 16) * Math.PI * 2;
    g.lineTo(Math.sin(a) * r, -Math.cos(a) * r);
  }
  g.fill();
};
const LABELS = {
  solvent: plate('#e9ecec', '#174a8c', 'SOLVENT', 'BAY CITY', 'HOSPITAL'),
  flammable: diamond('#c8281e', '#ffffff', '♨', 'FLAMMABLE'),
  corrosive: diamond('#f4f4f0', '#15181a', '⚠', 'CORROSIVE'),
  acid: plate('#f5e9b8', '#7a1f12', 'ACID', 'HANDLE', 'WITH CARE'),
  evidence: plate('#f2d23c', '#15181a', 'POLICE', 'EVIDENCE', 'No. 4471'),
  volts: plate('#f0b81c', '#15181a', '⚡', 'DANGER', '11 000 V'),
  fuel: plate('#c8281e', '#ffffff', 'JET FUEL', 'A-1'),
  recorder: plate('#ff6a1f', '#ffffff', 'FLIGHT', 'RECORDER', 'DO NOT OPEN'),
  fragile: plate('#a9834f', '#33220f', 'FRAGILE', '↑ ↑'),
  roof: plate('#b3261e', '#ffffff', 'ROOF', 'ACCESS'),
  vantor: plate('#dfe6e2', '#1d5b3c', 'KROSTO', 'MARK IV'),
  gauge,
  screen,
  page,
  crest,
} satisfies Record<string, Paint>;
type Label = keyof typeof LABELS;
const NAMES = Object.keys(LABELS) as Label[];
let labels: Record<'paper' | 'bright', THREE.MeshStandardMaterial> | null = null;
function lettering() {
  if (labels) return labels;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL * 4;
  const g = canvas.getContext('2d')!;
  NAMES.forEach((name, i) => {
    g.save();
    g.translate((i % 4) * CELL, Math.floor(i / 4) * CELL);
    g.beginPath();
    g.rect(0, 0, CELL, CELL);
    g.clip();
    LABELS[name](g);
    g.restore();
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return (labels = {
    paper: new THREE.MeshStandardMaterial({ map, roughness: 0.6 }),
    bright: new THREE.MeshStandardMaterial({
      map,
      roughness: 0.3,
      emissive: 0xffffff,
      emissiveMap: map,
      emissiveIntensity: 0.8,
    }),
  });
}

/** A kit with what these need besides: broken edges, bolts and labels. */
class Bench extends Kit {
  readonly group = new THREE.Group();
  slab(
    w: number,
    h: number,
    d: number,
    color: number,
    x: number,
    y: number,
    z: number,
    finish: Finish = 'matt',
    edge = 0.012,
    turns: { rx?: number; ry?: number; rz?: number } = {},
  ) {
    const r = Math.min(edge, w / 2.1, h / 2.1, d / 2.1);
    this.add(new RoundedBoxGeometry(w, h, d, 2, r), color, { x, y, z, ...turns }, finish);
  }
  bolts(at: readonly (readonly [number, number, number])[], r = 0.012, color = 0xb9c0c4) {
    for (const [x, y, z] of at) this.cyl(r, r, r, color, x, y, z, 6, 'metal', { rx: Math.PI / 2 });
  }
  /** `round`: bent about an upright axis this far behind it. */
  label(
    name: Label,
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    { rx = 0, ry = 0, round = 0, disc = false, look = 'paper' as 'paper' | 'bright' } = {},
  ) {
    const i = NAMES.indexOf(name);
    const shape = disc
      ? new THREE.CircleGeometry(w / 2, 28)
      : new THREE.PlaneGeometry(w, h, round ? 10 : 1, 1);
    const { uv, position } = shape.attributes;
    for (let k = 0; k < uv!.count; k++)
      uv!.setXY(
        k,
        ((i % 4) + 0.02 + uv!.getX(k) * 0.96) / 4,
        1 - (Math.floor(i / 4) + 0.98 - uv!.getY(k) * 0.96) / 4,
      );
    if (round) {
      for (let k = 0; k < position!.count; k++) {
        const a = position!.getX(k) / round;
        position!.setXYZ(k, Math.sin(a) * round, position!.getY(k), (Math.cos(a) - 1) * round);
      }
      shape.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(shape, lettering()[look]);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, 0, 'YXZ');
    mesh.applyMatrix4(this.stack[this.stack.length - 1]!);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }
  /** A part that `settle` moves or lights: built in its own frame. */
  part(name: string, x: number, y: number, z: number, build: (kit: Kit) => void) {
    const kit = new Kit(),
      group = new THREE.Group();
    build(kit);
    kit.build(group, { name });
    group.name = name;
    group.position.set(x, y, z);
    this.group.add(group);
    return group;
  }
  /** Red until the work here is done, then green. */
  signal(x: number, y: number, z: number, r = 0.022) {
    this.cyl(r * 1.4, r * 1.4, 0.012, BLACK, x, y, z, 16, 'gloss', { rx: Math.PI / 2 });
    this.part('waiting', x, y, z + 0.008, (kit) => kit.ball(r, 0xff3524, 0, 0, 0, 'lamp', 0.8));
    this.part('ready', x, y, z + 0.008, (kit) => kit.ball(r, 0x35ff7a, 0, 0, 0, 'lamp', 0.8));
  }
  done(name: string) {
    this.group.name = name;
    this.build(this.group, { name });
    return this.group;
  }
}

// ----- the props -------------------------------------------------------------------------

/** A slatted packing crate with its battens, nails and stencil. */
function crate(b: Bench) {
  const W = 0.92,
    H = 0.7;
  b.box(W - 0.08, H - 0.08, W - 0.08, 0x2a1d10, 0, H / 2 + 0.05, 0);
  const tones = [0xa98455, 0x9c7647, 0xb28e60, 0x94703f, 0xa67f4d];
  for (let side = 0; side < 4; side++)
    b.in({ ry: (side * Math.PI) / 2 }, () => {
      for (let i = 0; i < 5; i++)
        b.slab(
          W - 0.02,
          H / 5 - 0.012,
          0.022,
          tones[(i * 3 + side) % 5]!,
          0,
          0.05 + (i + 0.5) * (H / 5),
          W / 2 - 0.032,
          'wood',
          0.004,
        );
      for (const x of [-1, 1]) {
        b.slab(
          0.1,
          H,
          0.026,
          tones[(side + 1) % 5]!,
          x * (W / 2 - 0.05),
          H / 2 + 0.05,
          W / 2 - 0.009,
          'wood',
          0.005,
        );
        for (let i = 0; i < 5; i++)
          for (const dx of [-0.02, 0.02])
            b.bead(
              0.006,
              0x3c3f42,
              x * (W / 2 - 0.05) + dx,
              0.05 + (i + 0.5) * (H / 5),
              W / 2 + 0.004,
              'metal',
              1,
            );
      }
      b.slab(
        0.09,
        Math.hypot(W - 0.2, H) * 0.96,
        0.02,
        tones[side]!,
        0,
        H / 2 + 0.05,
        W / 2 - 0.014,
        'wood',
        0.004,
        { rz: Math.atan2(W - 0.2, H) },
      );
    });
  for (let i = 0; i < 6; i++)
    b.slab(
      W / 6 - 0.01,
      0.024,
      W + 0.01,
      tones[(i * 2) % 5]!,
      -W / 2 + (i + 0.5) * (W / 6),
      H + 0.064,
      0,
      'wood',
      0.005,
    );
  for (const z of [-0.3, 0.3]) {
    b.slab(W + 0.02, 0.022, 0.08, tones[3]!, 0, H + 0.086, z, 'wood', 0.005);
    // Skids, so a fork gets under it.
    b.slab(W, 0.05, 0.09, tones[1]!, 0, 0.025, z, 'wood', 0.006);
  }
  // Steel strapping, tight round the middle.
  for (const x of [-0.2, 0.2]) {
    b.box(0.02, 0.003, W + 0.05, STEEL, x, H + 0.1, 0, {}, 'metal');
    for (const z of [-1, 1])
      b.box(0.02, H + 0.05, 0.003, STEEL, x, H / 2 + 0.07, z * (W / 2 + 0.021), {}, 'metal');
  }
  b.label('fragile', 0.24, 0.24, 0, 0.45, W / 2 + 0.024);
}
/** Its lid stands up behind it at `open`. */
function hardCase(b: Bench, w: number, h: number, d: number, color: number, finish: Finish) {
  b.slab(w, h, d, color, 0, h / 2, 0, finish, 0.03);
  // Ribs pressed into the shell, the parting line, and guarded corners.
  for (let i = -2; i <= 2; i++)
    for (const z of [-1, 1])
      b.slab(0.02, h * 0.8, 0.012, color, (i * w) / 6, h / 2, z * (d / 2 + 0.002), finish, 0.005);
  b.slab(w + 0.006, 0.02, d + 0.006, BLACK, 0, h * 0.62, 0, 'metal', 0.004);
  for (const x of [-1, 1])
    for (const y of [0.03, h - 0.03])
      for (const z of [-1, 1])
        b.ball(0.028, STEEL, x * (w / 2 - 0.02), y, z * (d / 2 - 0.02), 'metal');
  for (const x of [-0.3, 0.3]) {
    b.slab(0.06, 0.09, 0.016, STEEL, x * w, h * 0.62, d / 2 + 0.012, 'metal', 0.005);
    b.slab(0.035, 0.045, 0.012, 0xd5dadc, x * w, h * 0.6, d / 2 + 0.023, 'metal', 0.004);
  }
}
function handle(b: Bench, y: number, z: number, half = 0.08) {
  b.tube(
    [
      [-half, y, z],
      [-half * 0.95, y + 0.045, z],
      [-half * 0.6, y + 0.06, z],
      [half * 0.6, y + 0.06, z],
      [half * 0.95, y + 0.045, z],
      [half, y, z],
    ],
    0.011,
    BLACK,
    'gloss',
    24,
    false,
    10,
  );
}
function sheets(b: Bench, n: number, x: number, y: number, z: number) {
  for (let i = 0; i < n; i++)
    b.box(
      0.21,
      0.0016,
      0.297,
      i % 3 ? 0xefe9d8 : 0xe2dcc9,
      x + Math.sin(i * 5.1) * 0.012,
      y + i * 0.0022,
      z + Math.cos(i * 3.7) * 0.012,
      { ry: Math.sin(i * 2.3) * 0.12 },
    );
  b.label('page', 0.21, 0.297, x, y + n * 0.0022 + 0.002, z, { rx: -Math.PI / 2, ry: 0.08 });
}
/** A steel cabinet with a door, louvers, hinges and a lock, standing on a plinth. */
function cabinet(b: Bench, w: number, h: number, d: number, color: number) {
  b.slab(w + 0.06, 0.1, d + 0.06, 0x77756d, 0, 0.05, 0, 'stone', 0.01);
  b.slab(w, h, d, color, 0, h / 2 + 0.1, 0, 'gloss', 0.018);
  b.slab(w + 0.05, 0.035, d + 0.06, color, 0, h + 0.115, 0.01, 'gloss', 0.012, { rx: 0.03 });
  b.slab(w - 0.09, h - 0.12, 0.022, color, 0, h / 2 + 0.1, d / 2 + 0.008, 'gloss', 0.008);
  for (let i = 0; i < 7; i++)
    b.slab(w * 0.52, 0.008, 0.024, BLACK, 0, 0.24 + i * 0.032, d / 2 + 0.018, 'metal', 0.003, {
      rx: 0.6,
    });
  for (const y of [0.32, h - 0.1])
    b.cyl(0.013, 0.013, 0.1, STEEL, -w / 2 + 0.045, y, d / 2 + 0.022, 10, 'metal');
  b.slab(0.03, 0.15, 0.02, STEEL, w / 2 - 0.1, h * 0.56, d / 2 + 0.03, 'metal', 0.006);
  b.cyl(0.013, 0.013, 0.012, BRASS, w / 2 - 0.1, h * 0.49, d / 2 + 0.045, 12, 'metal', {
    rx: Math.PI / 2,
  });
}
function handwheel(kit: Kit, r: number, color: number) {
  kit.ring(r, 0.016, color, { rx: Math.PI / 2 }, 'gloss');
  kit.cyl(0.035, 0.035, 0.05, color, 0, 0, 0, 16, 'gloss', { rx: Math.PI / 2 });
  kit.cyl(0.014, 0.014, 0.07, STEEL, 0, 0, 0.004, 6, 'metal', { rx: Math.PI / 2 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    kit.bar([0, 0, 0], [Math.cos(a) * r, Math.sin(a) * r, 0], 0.011, color, 'gloss', 8);
  }
}
/** A pipe flange with its ring of bolts, across the line of the pipe (x). */
function flange(b: Bench, r: number, x: number, y: number, color: number) {
  for (const s of [-1, 1])
    b.cyl(r * 1.75, r * 1.75, 0.022, color, x + s * 0.013, y, 0, 28, 'gloss', { rz: Math.PI / 2 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.cyl(
      0.01,
      0.01,
      0.075,
      STEEL,
      x,
      y + Math.sin(a) * r * 1.42,
      Math.cos(a) * r * 1.42,
      6,
      'metal',
      { rz: Math.PI / 2 },
    );
  }
}

const BUILD: Record<Exclude<Prop, 'rifle' | 'flask'>, (b: Bench) => void> = {
  crate,
  case(b) {
    hardCase(b, 0.62, 0.44, 0.2, 0x2a2f34, 'gloss');
    handle(b, 0.44, 0);
  },
  papers(b) {
    // An open attaché case with folders in it, and what has been pulled out.
    b.slab(0.5, 0.075, 0.36, 0x4a2c1a, 0, 0.038, 0, 'gloss', 0.015);
    b.box(0.46, 0.004, 0.32, 0x8a6b4a, 0, 0.077, 0, {}, 'cloth');
    b.in({ y: 0.075, z: -0.18, rx: -0.3 }, () => {
      b.slab(0.5, 0.36, 0.05, 0x4a2c1a, 0, 0.18, -0.026, 'gloss', 0.015);
      b.box(0.46, 0.32, 0.004, 0x8a6b4a, 0, 0.18, 0.002, {}, 'cloth');
      b.slab(0.4, 0.13, 0.008, 0x7a5c3d, 0, 0.1, 0.008, 'cloth', 0.003);
    });
    for (const x of [-0.17, 0.17])
      b.slab(0.045, 0.03, 0.014, BRASS, x, 0.052, 0.184, 'metal', 0.004);
    b.in({ y: 0.052, z: 0.18, rx: Math.PI / 2 }, () => handle(b, 0, 0, 0.06));
    for (const [i, x] of [-0.12, 0.11].entries())
      b.slab(0.23, 0.014, 0.3, [0xc9a76a, 0xb8925a][i]!, x, 0.088 + i * 0.008, 0, 'matt', 0.004, {
        ry: i * 0.1 - 0.05,
      });
    sheets(b, 6, -0.1, 0.098, 0);
    sheets(b, 9, 0.52, 0.004, 0.08);
  },
  evidence(b) {
    // A sealed case, and the bags it was too full for.
    hardCase(b, 0.66, 0.34, 0.42, 0xa9b0b3, 'metal');
    b.in({ y: 0.17, z: 0.21, rx: Math.PI / 2 }, () => handle(b, 0.01, 0));
    b.label('evidence', 0.2, 0.2, 0, 0.342, 0, { rx: -Math.PI / 2 });
    b.box(0.05, 0.36, 0.002, 0xf2d23c, 0.17, 0.17, 0.226, {}, 'matt');
    for (const [x, z, turn] of [
      [-0.2, 0.42, 0.3],
      [0.06, 0.46, -0.4],
      [-0.06, 0.4, 1.2],
    ] as const)
      b.in({ x, z, ry: turn, y: turn > 1 ? 0.075 : 0 }, () => {
        b.add(
          new THREE.SphereGeometry(1, 20, 14),
          0xb9bcba,
          { y: 0.036, sx: 0.12, sy: 0.036, sz: 0.085 },
          'wet',
        );
        b.slab(0.23, 0.004, 0.035, 0xc6d4dc, 0, 0.036, 0.088, 'wet', 0.002);
        b.slab(0.23, 0.007, 0.012, RED, 0, 0.037, 0.084, 'gloss', 0.003);
      });
  },
  solvent(b) {
    // A steel drum: rolled hoops, chimes, bungs, and a hand pump in the larger one.
    const R = 0.29,
      H = 0.88,
      blue = 0x1f5c9e;
    const profile: [number, number][] = [
      [0, 0.02],
      [R - 0.012, 0.02],
      [R - 0.008, 0],
      [R + 0.006, 0],
      [R + 0.006, 0.02],
      [R, 0.03],
    ];
    for (const y of [H * 0.35, H * 0.66])
      profile.push([R, y - 0.03], [R + 0.013, y - 0.011], [R + 0.013, y + 0.011], [R, y + 0.03]);
    profile.push([R, H - 0.03], [R + 0.006, H - 0.02], [R + 0.006, H], [R - 0.008, H]);
    profile.push([R - 0.012, H - 0.018], [0, H - 0.018]);
    b.lathe(profile, blue, {}, 'gloss', 48);
    b.cyl(0.036, 0.036, 0.022, STEEL, 0.17, H - 0.008, 0.02, 8, 'metal');
    b.cyl(0.026, 0.026, 0.05, STEEL, -0.15, H + 0.005, 0, 16, 'metal');
    b.cyl(0.02, 0.02, 0.42, 0xc9ced1, -0.15, H + 0.22, 0, 16, 'metal');
    b.cyl(0.034, 0.034, 0.06, RED, -0.15, H + 0.4, 0, 20, 'gloss');
    b.tube(
      [
        [-0.15, H + 0.38, 0.02],
        [-0.15, H + 0.42, 0.1],
        [-0.14, H + 0.36, 0.2],
        [-0.12, H + 0.05, 0.33],
        [-0.1, H - 0.3, 0.33],
      ],
      0.013,
      RUBBER,
      'matt',
      30,
      false,
      10,
    );
    b.bar([-0.15, H + 0.43, 0], [0.09, H + 0.5, 0], 0.01, STEEL, 'metal', 10);
    b.cyl(0.017, 0.017, 0.11, BLACK, 0.12, H + 0.509, 0, 12, 'gloss', { rz: Math.PI / 2 - 0.28 });
    b.label('solvent', 0.26, 0.24, 0, H * 0.5, R + 0.0145, { round: R });
    b.label('flammable', 0.15, 0.15, 0.255, H * 0.5, 0.147, { round: R, ry: Math.PI / 3 });
  },
  acid(b) {
    // Two glass carboys, each bedded in a ribbed plastic basket.
    for (const [x, z, turn] of [
      [-0.2, 0, 0.1],
      [0.22, 0.05, -0.3],
    ] as const)
      b.in({ x, z, ry: turn }, () => {
        b.lathe(
          [
            [0, 0.03],
            [0.15, 0.035],
            [0.165, 0.08],
            [0.165, 0.29],
            [0.15, 0.36],
            [0.09, 0.42],
            [0.04, 0.45],
            [0.036, 0.51],
            [0.046, 0.515],
            [0.046, 0.53],
          ],
          0x5e3a12,
          {},
          'wet',
          36,
        );
        b.cyl(0.05, 0.053, 0.05, RED, 0, 0.545, 0, 20, 'gloss');
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          b.cyl(0.004, 0.004, 0.05, 0x8c1b15, Math.cos(a) * 0.05, 0.545, Math.sin(a) * 0.05, 5);
        }
        const blue = 0x2b5f9a;
        b.cyl(0.19, 0.185, 0.03, blue, 0, 0.018, 0, 36, 'gloss');
        for (const y of [0.13, 0.23, 0.32])
          b.ring(0.187, 0.009, blue, { y }, 'gloss', Math.PI * 2, 44);
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2;
          b.slab(
            0.02,
            0.31,
            0.008,
            blue,
            Math.sin(a) * 0.186,
            0.17,
            Math.cos(a) * 0.186,
            'gloss',
            0.003,
            { ry: a },
          );
        }
        for (const s of [-1, 1])
          b.tube(
            [
              [s * 0.187, 0.31, -0.06],
              [s * 0.215, 0.36, -0.035],
              [s * 0.215, 0.36, 0.035],
              [s * 0.187, 0.31, 0.06],
            ],
            0.009,
            blue,
            'gloss',
            16,
            false,
            8,
          );
      });
    b.label('corrosive', 0.15, 0.15, -0.18, 0.2, 0.198, { ry: 0.1 });
    b.label('acid', 0.15, 0.15, 0.162, 0.2, 0.24, { ry: -0.3 });
  },
  fuel(b) {
    // Pressed steel jerrycans: three handles, the X in the side, a cam-lever spout.
    for (const [x, z, turn, color] of [
      [-0.15, 0, 0.15, 0x55603a],
      [0.18, 0.06, -0.25, 0x8f2a1f],
    ] as const)
      b.in({ x, z, ry: turn }, () => {
        b.slab(0.16, 0.4, 0.33, color, 0, 0.2, 0, 'gloss', 0.045);
        b.slab(0.12, 0.05, 0.24, color, 0, 0.41, -0.03, 'gloss', 0.022);
        for (const s of [-1, 1]) {
          b.slab(0.006, 0.36, 0.006, IRON, 0, 0.2, s * 0.166, 'metal', 0.002);
          for (const lean of [-0.62, 0.62])
            b.slab(0.014, 0.36, 0.022, color, s * 0.079, 0.2, 0, 'gloss', 0.006, { rx: lean });
        }
        for (const hx of [-0.045, 0, 0.045])
          b.tube(
            [
              [hx, 0.42, -0.13],
              [hx, 0.475, -0.12],
              [hx, 0.485, -0.03],
              [hx, 0.475, 0.05],
              [hx, 0.42, 0.06],
            ],
            0.009,
            color,
            'gloss',
            22,
            false,
            8,
          );
        b.cyl(0.03, 0.034, 0.06, IRON, 0, 0.42, 0.125, 20, 'metal', { rx: 0.5 });
        b.cyl(0.036, 0.036, 0.022, STEEL, 0, 0.45, 0.142, 20, 'metal', { rx: 0.5 });
        b.bar([0, 0.465, 0.135], [0, 0.43, 0.175], 0.006, STEEL, 'metal', 8);
      });
    b.label('flammable', 0.13, 0.13, -0.127, 0.2, 0.169, { ry: 0.15 });
    b.label('fuel', 0.13, 0.13, 0.137, 0.2, 0.223, { ry: -0.25 });
  },
  chocks(b) {
    // Two pairs of yellow wheel chocks on their ropes.
    for (const z of [-0.26, 0.26]) {
      for (const s of [-1, 1]) {
        const wedge = new THREE.Shape();
        wedge.moveTo(0, 0);
        wedge.lineTo(0.26, 0);
        wedge.lineTo(0.25, 0.03);
        wedge.quadraticCurveTo(0.12, 0.06, 0.05, 0.17);
        wedge.lineTo(0.01, 0.17);
        const solid = new THREE.ExtrudeGeometry(wedge, {
          depth: 0.34,
          steps: 6,
          bevelEnabled: true,
          bevelSize: 0.008,
          bevelThickness: 0.008,
          bevelSegments: 2,
        });
        // Black bands painted round it.
        b.add(
          solid,
          (_x, _y, w) => (Math.floor(w / 0.0567) % 2 ? 0x1c2023 : ALARM),
          { x: s * 0.42, y: 0.01, z: z - s * 0.17, ry: s > 0 ? Math.PI : 0, sx: 1 },
          'matt',
          true,
        );
      }
      b.tube(
        [
          [-0.4, 0.12, z],
          [-0.2, 0.03, z + 0.05],
          [0, 0.012, z - 0.06],
          [0.2, 0.03, z + 0.03],
          [0.4, 0.12, z],
        ],
        0.012,
        0xcabf9e,
        'cloth',
        36,
        false,
        8,
      );
    }
  },
  panel(b) {
    cabinet(b, 0.9, 1.5, 0.42, 0x8e9894);
    b.label('volts', 0.2, 0.2, -0.16, 1.32, 0.233);
    b.slab(0.4, 0.26, 0.03, BLACK, 0.02, 1.0, 0.23, 'gloss', 0.01);
    b.label('screen', 0.2, 0.18, -0.07, 1.0, 0.247, { look: 'bright' });
    for (let i = 0; i < 6; i++)
      b.slab(
        0.022,
        0.022,
        0.014,
        i % 3 ? 0xd9dcd6 : RED,
        0.09 + (i % 3) * 0.04,
        1.05 - Math.floor(i / 3) * 0.05,
        0.25,
        'gloss',
        0.005,
      );
    b.signal(0.13, 0.93, 0.247);
  },
  pump(b) {
    // A fuel dispenser: meter, hose on its hook, and the nozzle.
    cabinet(b, 0.72, 1.35, 0.46, 0xd9d6cc);
    b.slab(0.74, 0.2, 0.48, RED, 0, 1.33, 0, 'gloss', 0.02);
    b.label('fuel', 0.2, 0.2, -0.19, 1.33, 0.243);
    b.slab(0.42, 0.24, 0.03, BLACK, 0, 1.08, 0.245, 'gloss', 0.01);
    b.label('gauge', 0.18, 0.18, -0.09, 1.08, 0.262, { disc: true, look: 'bright' });
    b.ring(0.092, 0.008, STEEL, { x: -0.09, y: 1.08, z: 0.262, rx: Math.PI / 2 }, 'metal');
    b.signal(0.1, 1.13, 0.262);
    b.tube(
      [
        [0.36, 1.2, 0],
        [0.5, 1.22, 0.03],
        [0.56, 0.9, 0.08],
        [0.52, 0.3, 0.12],
        [0.47, 0.12, 0.14],
        [0.42, 0.3, 0.16],
        [0.42, 0.72, 0.15],
      ],
      0.024,
      RUBBER,
      'matt',
      52,
      false,
      12,
    );
    b.slab(0.07, 0.16, 0.16, IRON, 0.39, 0.86, 0.1, 'metal', 0.01);
    b.in({ x: 0.43, y: 0.86, z: 0.15, rx: 0.3 }, () => {
      b.slab(0.035, 0.2, 0.05, 0x1f7a45, 0, 0, 0, 'gloss', 0.012);
      b.cyl(0.012, 0.014, 0.2, 0xc9ced1, 0, 0.16, -0.05, 14, 'metal', { rx: -0.6 });
      b.bar([0, -0.07, 0.05], [0, 0.07, 0.055], 0.006, BLACK, 'gloss', 8);
    });
  },
  hatch(b) {
    // A roof hatch: curb with flashing, a lid with ribs, hinges, and a keypad on a post.
    b.slab(1.1, 0.05, 1.1, 0x6d7276, 0, 0.025, 0, 'metal', 0.01);
    b.slab(0.94, 0.26, 0.94, 0x9aa19f, 0, 0.15, 0, 'plaster', 0.01);
    b.slab(1.02, 0.06, 1.02, 0x737c80, 0, 0.3, 0, 'gloss', 0.018);
    for (const x of [-0.3, 0, 0.3]) b.slab(0.05, 0.02, 0.9, 0x7f888c, x, 0.335, 0, 'gloss', 0.008);
    for (const x of [-0.32, 0.32])
      b.cyl(0.022, 0.022, 0.16, STEEL, x, 0.3, -0.53, 14, 'metal', { rz: Math.PI / 2 });
    b.in({ x: 0, y: 0.34, z: 0.36, ry: 0 }, () => handle(b, 0, 0, 0.11));
    b.label('roof', 0.24, 0.24, 0, 0.347, 0.05, { rx: -Math.PI / 2 });
    b.cyl(0.02, 0.02, 0.95, STEEL, 0.62, 0.48, 0.3, 14, 'metal');
    b.slab(0.2, 0.28, 0.07, IRON, 0.62, 1.02, 0.32, 'gloss', 0.012);
    for (let i = 0; i < 12; i++)
      b.slab(
        0.03,
        0.024,
        0.012,
        0xd9dcd6,
        0.58 + (i % 3) * 0.04,
        1.06 - Math.floor(i / 3) * 0.036,
        0.36,
        'gloss',
        0.004,
      );
    b.signal(0.62, 1.115, 0.357, 0.014);
  },
  transformer(b) {
    // An oil-filled transformer: cooling fins, three ribbed insulators, a control box.
    const grey = 0x7f8b86;
    b.slab(1.7, 0.12, 1.25, 0x8a877d, 0, 0.06, 0, 'stone', 0.015);
    b.slab(1.05, 1.05, 0.7, grey, 0, 0.68, -0.05, 'gloss', 0.03);
    b.slab(1.13, 0.05, 0.78, grey, 0, 1.23, -0.05, 'gloss', 0.012);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 9; i++)
        b.slab(0.17, 0.84, 0.018, grey, s * 0.62, 0.68, -0.34 + i * 0.072, 'gloss', 0.007);
      for (const y of [0.34, 1.02])
        b.cyl(0.03, 0.03, 0.62, grey, s * 0.6, y, -0.05, 14, 'gloss', { rx: Math.PI / 2 });
    }
    for (const x of [-0.34, 0, 0.34]) {
      const profile: [number, number][] = [[0.05, 0]];
      for (let i = 0; i < 6; i++)
        profile.push(
          [0.04, 0.02 + i * 0.07],
          [0.088 - i * 0.005, 0.035 + i * 0.07],
          [0.04, 0.058 + i * 0.07],
        );
      profile.push([0.03, 0.45], [0, 0.46]);
      b.lathe(profile, 0x6b2f1c, { x, y: 1.25, z: -0.05 }, 'wet', 28);
      b.cyl(0.016, 0.016, 0.1, BRASS, x, 1.74, -0.05, 12, 'metal');
      b.tube(
        [
          [x, 1.77, -0.05],
          [x, 1.86, -0.2],
          [x * 1.1, 1.7, -0.5],
          [x * 1.15, 0.9, -0.58],
          [x * 1.15, 0.1, -0.56],
        ],
        0.014,
        RUBBER,
        'matt',
        34,
        false,
        8,
      );
    }
    b.cyl(0.13, 0.13, 0.75, grey, 0, 1.5, -0.33, 28, 'gloss', { rz: Math.PI / 2 });
    b.slab(0.42, 0.56, 0.16, 0x99a39e, 0.18, 0.74, 0.38, 'gloss', 0.012);
    b.signal(0.3, 0.94, 0.465);
    b.part('lever', 0.12, 0.78, 0.47, (kit) => {
      kit.cyl(0.03, 0.03, 0.03, IRON, 0, 0, 0, 18, 'metal', { rx: Math.PI / 2 });
      kit.bar([0, 0, 0.012], [0, 0.17, 0.03], 0.011, STEEL, 'metal', 10);
      kit.ball(0.026, RED, 0, 0.18, 0.031, 'gloss');
    });
    b.label('volts', 0.26, 0.26, -0.28, 0.84, 0.3015);
  },
  radio(b) {
    // A field radio in its rack on a trestle table, with a handset and a whip antenna.
    const green = 0x4b5539;
    for (const x of [-0.5, 0.5])
      for (const s of [-1, 1])
        b.bar([x, 0, s * 0.27], [x, 0.7, s * -0.16], 0.016, 0x6c5a3a, 'wood', 8);
    b.slab(1.25, 0.035, 0.62, 0x8d6c41, 0, 0.72, 0, 'wood', 0.008);
    b.slab(0.72, 0.42, 0.4, green, -0.12, 0.955, -0.03, 'gloss', 0.02);
    for (const x of [-0.46, 0.22])
      b.in({ x, y: 0.95, z: 0.19, rz: Math.PI / 2 }, () => handle(b, 0, 0, 0.13));
    b.label('screen', 0.2, 0.15, -0.3, 1.04, 0.175, { look: 'bright' });
    b.label('gauge', 0.11, 0.11, -0.08, 1.05, 0.175, { disc: true, look: 'bright' });
    b.ring(0.057, 0.006, BLACK, { x: -0.08, y: 1.05, z: 0.175, rx: Math.PI / 2 }, 'gloss');
    for (let i = 0; i < 5; i++) {
      const x = -0.36 + i * 0.11;
      b.cyl(0.024, 0.027, 0.03, BLACK, x, 0.85, 0.185, 20, 'gloss', { rx: Math.PI / 2 });
      b.slab(0.005, 0.02, 0.005, 0xe8e6de, x, 0.862, 0.201, 'matt', 0.001);
    }
    for (let i = 0; i < 6; i++)
      b.slab(0.12, 0.006, 0.008, BLACK, 0.1, 0.99 + i * 0.02, 0.173, 'matt', 0.002);
    b.signal(0.13, 0.86, 0.175, 0.016);
    b.cyl(0.022, 0.026, 0.06, BLACK, 0.16, 1.19, -0.12, 14, 'gloss');
    b.cyl(0.003, 0.007, 1.5, BLACK, 0.16, 1.95, -0.12, 8, 'metal');
    b.in({ x: 0.42, y: 0.76, z: 0.08, ry: 0.5 }, () => {
      b.slab(0.05, 0.035, 0.2, BLACK, 0, 0.01, 0, 'gloss', 0.014);
      for (const z of [-0.08, 0.08]) b.cyl(0.03, 0.026, 0.03, BLACK, 0, -0.008, z, 18, 'gloss');
    });
    const cord: [number, number, number][] = [];
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      cord.push([
        0.24 + t * 0.15 + Math.sin(i * 1.3) * 0.012,
        0.755 + Math.cos(i * 1.3) * 0.012 + (1 - t) * 0.07,
        0.15 + Math.sin(t * Math.PI) * 0.06,
      ]);
    }
    b.tube(cord, 0.0035, RUBBER, 'matt', 180, false, 5);
  },
  valve(b) {
    // A gate valve on a pipe that comes up out of the ground and goes back into it.
    const paint = 0x3c7f5c,
      r = 0.085,
      y = 0.72;
    b.slab(1.5, 0.09, 0.6, 0x8a877d, 0, 0.045, 0, 'stone', 0.012);
    b.tube(
      [
        [-0.6, 0.05, 0],
        [-0.6, 0.45, 0],
        [-0.58, 0.64, 0],
        [-0.46, y, 0],
        [-0.2, y, 0],
      ],
      r,
      paint,
      'gloss',
      40,
      false,
      24,
    );
    b.tube(
      [
        [0.6, 0.05, 0],
        [0.6, 0.45, 0],
        [0.58, 0.64, 0],
        [0.46, y, 0],
        [0.2, y, 0],
      ],
      r,
      paint,
      'gloss',
      40,
      false,
      24,
    );
    b.cyl(r, r, 0.5, paint, 0, y, 0, 24, 'gloss', { rz: Math.PI / 2 });
    for (const x of [-0.24, 0.24]) flange(b, r, x, y, paint);
    b.ball(0.15, paint, 0, y, 0, 'gloss');
    b.cyl(0.1, 0.12, 0.12, paint, 0, y, 0.15, 24, 'gloss', { rx: Math.PI / 2 });
    b.cyl(0.018, 0.018, 0.2, STEEL, 0, y, 0.27, 14, 'metal', { rx: Math.PI / 2 });
    b.part('wheel', 0, y, 0.36, (kit) => handwheel(kit, 0.2, RED));
    b.cyl(0.013, 0.013, 0.2, BRASS, 0.4, y + 0.16, 0, 12, 'metal');
    b.cyl(0.08, 0.08, 0.05, BLACK, 0.4, y + 0.33, 0, 28, 'gloss', { rx: Math.PI / 2 });
    b.label('gauge', 0.14, 0.14, 0.4, y + 0.33, 0.027, { disc: true });
    b.signal(-0.4, y + 0.13, 0, 0.02);
  },
  cashbox(b) {
    // Deposit boxes pulled from the wall: one open and full, two more stacked behind.
    const box = (x: number, y: number, z: number, turn: number, open: boolean) =>
      b.in({ x, y, z, ry: turn }, () => {
        const w = 0.3,
          h = 0.13,
          d = 0.5;
        b.box(w, 0.006, d, STEEL, 0, 0.004, 0, {}, 'metal');
        for (const s of [-1, 1]) {
          b.box(0.006, h, d, STEEL, (s * w) / 2, h / 2, 0, {}, 'metal');
          b.box(w, h, 0.006, STEEL, 0, h / 2, (s * d) / 2, {}, 'metal');
        }
        b.slab(w - 0.02, h - 0.02, 0.012, 0xa9b0b3, 0, h / 2, d / 2 + 0.006, 'metal', 0.004);
        b.cyl(0.013, 0.013, 0.012, BRASS, 0.08, h / 2, d / 2 + 0.014, 14, 'metal', {
          rx: Math.PI / 2,
        });
        b.in({ y: h / 2, z: d / 2 + 0.012, x: -0.04, rx: Math.PI / 2 }, () =>
          handle(b, 0, 0, 0.035),
        );
        if (!open) return b.slab(w + 0.012, 0.012, d + 0.012, 0xa9b0b3, 0, h, 0, 'metal', 0.004);
        b.in({ y: h, z: -d / 2, rx: -1.9 }, () =>
          b.slab(w + 0.012, 0.01, d, 0xa9b0b3, 0, 0, d / 2, 'metal', 0.004),
        );
        for (let i = 0; i < 12; i++) {
          const at = {
            x: -0.07 + (i % 2) * 0.14,
            y: 0.03 + Math.floor(i / 6) * 0.036,
            z: -0.16 + (Math.floor(i / 2) % 3) * 0.13,
          };
          b.slab(0.125, 0.032, 0.066, 0x86a383, at.x, at.y, at.z, 'matt', 0.004);
          b.slab(0.03, 0.034, 0.068, 0xe8e2cc, at.x, at.y, at.z, 'matt', 0.003);
        }
        for (let i = 0; i < 5; i++)
          b.slab(0.05, 0.016, 0.1, 0xe0b04a, -0.08 + i * 0.04, 0.105, 0.19, 'metal', 0.005, {
            ry: 0.4 * Math.sin(i * 4),
          });
      });
    box(0, 0, 0.12, 0.15, true);
    box(-0.34, 0, -0.12, -0.2, false);
    box(-0.32, 0.145, -0.1, 0.12, false);
  },
  recorder(b) {
    // A flight recorder: the armored memory drum on its chassis, scorched and dented.
    const orange = 0xf0560f;
    b.slab(0.62, 0.05, 0.24, orange, 0, 0.045, 0, 'gloss', 0.01);
    b.slab(0.3, 0.17, 0.22, orange, 0.15, 0.15, 0, 'gloss', 0.014);
    b.cyl(0.095, 0.095, 0.2, orange, -0.15, 0.17, 0, 36, 'gloss', { rz: Math.PI / 2 });
    for (const x of [-0.24, -0.06]) {
      b.cyl(0.108, 0.108, 0.018, orange, x, 0.17, 0, 36, 'gloss', { rz: Math.PI / 2 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        b.cyl(
          0.007,
          0.007,
          0.03,
          STEEL,
          x,
          0.17 + Math.sin(a) * 0.098,
          Math.cos(a) * 0.098,
          6,
          'metal',
          {
            rz: Math.PI / 2,
          },
        );
      }
    }
    for (const x of [-0.28, 0.28])
      for (const z of [-0.09, 0.09]) b.cyl(0.018, 0.022, 0.03, RUBBER, x, 0.015, z, 14);
    b.cyl(0.028, 0.028, 0.13, 0xe8e6de, 0.15, 0.27, -0.05, 18, 'gloss', { rz: Math.PI / 2 });
    b.in({ x: 0.31, y: 0.15, ry: Math.PI / 2 }, () => handle(b, 0.02, 0.0, 0.06));
    for (const z of [-0.02, 0.015])
      b.box(0.3, 0.012, 0.002, 0xf4f4ee, 0.15, 0.22, 0.111 + z * 0, { rz: 0 }, 'matt');
    b.label('recorder', 0.13, 0.13, 0.1, 0.145, 0.1115);
    b.label('screen', 0.07, 0.05, 0.23, 0.15, 0.1115, { look: 'bright' });
    b.tube(
      [
        [0.3, 0.1, 0.05],
        [0.4, 0.06, 0.09],
        [0.46, 0.01, 0.02],
        [0.56, 0.01, 0.1],
      ],
      0.009,
      RUBBER,
      'matt',
      24,
      false,
      8,
    );
  },
  machine(b) {
    // Krosto's brewer on its trailer: two sight-glass tanks, a still, pump and controls.
    b.slab(2.6, 0.1, 1.6, IRON, 0, 0.42, 0, 'metal', 0.02);
    for (const z of [-0.7, 0.7]) b.slab(2.7, 0.12, 0.09, ALARM, 0, 0.38, z, 'gloss', 0.012);
    for (const x of [-0.75, 0.75])
      for (const z of [-0.82, 0.82]) {
        b.cyl(0.3, 0.3, 0.17, RUBBER, x, 0.3, z, 32, 'matt', { rx: Math.PI / 2 });
        b.cyl(0.17, 0.17, 0.18, 0xc9ced1, x, 0.3, z, 24, 'metal', { rx: Math.PI / 2 });
        b.cyl(0.05, 0.05, 0.2, IRON, x, 0.3, z, 16, 'metal', { rx: Math.PI / 2 });
      }
    b.bar([1.3, 0.4, 0], [1.95, 0.4, 0], 0.045, IRON, 'metal', 12);
    b.cyl(0.03, 0.03, 0.36, STEEL, 1.75, 0.2, 0, 14, 'metal');
    for (const x of [-0.78, 0.78]) {
      const top: [number, number][] = [
        [0, 0.5],
        [0.3, 0.52],
        [0.38, 0.6],
        [0.38, 1.6],
        [0.33, 1.74],
        [0.16, 1.83],
        [0.07, 1.86],
        [0.07, 1.94],
      ];
      b.lathe(top, 0xc3c9cb, { x }, 'metal', 40);
      for (const y of [0.68, 1.12, 1.54]) b.ring(0.385, 0.012, IRON, { x, y }, 'metal');
      // The brew behind its tall window, and the frame bolted round it.
      b.slab(0.17, 0.72, 0.05, IRON, x, 1.12, 0.37, 'metal', 0.02);
      b.slab(0.1, 0.62, 0.03, 0x2fbf74, x, 1.12, 0.387, 'lamp', 0.012);
      b.bolts(
        [-0.3, -0.1, 0.1, 0.3].flatMap((y) =>
          [-0.067, 0.067].map((dx) => [x + dx, 1.12 + y, 0.398] as const),
        ),
      );
    }
    b.tube(
      [
        [-0.78, 1.92, 0],
        [-0.76, 2.12, 0],
        [-0.5, 2.2, 0],
        [0.5, 2.2, 0],
        [0.76, 2.12, 0],
        [0.78, 1.92, 0],
      ],
      0.05,
      0xb86f42,
      'metal',
      50,
      false,
      16,
    );
    // A copper still in the middle, its coil going round and down.
    b.lathe(
      [
        [0, 0.47],
        [0.2, 0.48],
        [0.25, 0.58],
        [0.25, 0.8],
        [0.2, 0.98],
        [0.08, 1.1],
        [0.055, 1.4],
        [0.055, 2.2],
      ],
      0xb86f42,
      { z: -0.28 },
      'metal',
      36,
    );
    const coil: [number, number, number][] = [];
    for (let i = 0; i <= 72; i++) {
      const a = (i / 12) * Math.PI * 2;
      coil.push([Math.cos(a) * 0.15, 1.95 - i * 0.0105, -0.28 + Math.sin(a) * 0.15]);
    }
    b.tube(coil, 0.014, 0xc98352, 'metal', 260, false, 8);
    b.slab(0.62, 0.66, 0.34, 0x39434a, 0, 0.82, 0.42, 'gloss', 0.02);
    b.in({ y: 1.16, z: 0.42, rx: -0.5 }, () =>
      b.slab(0.62, 0.3, 0.05, 0x39434a, 0, 0.06, 0.06, 'gloss', 0.015),
    );
    b.label('screen', 0.2, 0.17, -0.15, 0.98, 0.592, { look: 'bright' });
    b.label('gauge', 0.13, 0.13, 0.07, 1.0, 0.592, { disc: true });
    b.label('gauge', 0.13, 0.13, 0.22, 1.0, 0.592, { disc: true });
    b.label('vantor', 0.17, 0.17, -0.16, 0.74, 0.592);
    for (const x of [0.07, 0.22])
      b.ring(0.067, 0.007, STEEL, { x, y: 1.0, z: 0.594, rx: Math.PI / 2 }, 'metal');
    for (let i = 0; i < 6; i++)
      b.cyl(
        0.018,
        0.02,
        0.022,
        [RED, 0x2f9d5c, ALARM][i % 3]!,
        0.05 + (i % 3) * 0.085,
        0.82 - Math.floor(i / 3) * 0.08,
        0.6,
        16,
        'gloss',
        { rx: Math.PI / 2 },
      );
    b.cyl(0.05, 0.05, 0.5, IRON, 1.15, 0.72, -0.45, 14, 'metal');
    b.part('beacon', 1.15, 1.02, -0.45, (kit) =>
      kit.cyl(0.06, 0.07, 0.11, 0xff8a1f, 0, 0, 0, 20, 'lamp'),
    );
  },
  lantern(b) {
    // A stone garden lantern: foot, waisted post, lamp house with paper windows, tiled cap.
    const stone = 0xa5a196;
    b.cyl(0.4, 0.46, 0.12, stone, 0, 0.06, 0, 6, 'stone');
    b.cyl(0.29, 0.38, 0.09, stone, 0, 0.165, 0, 6, 'stone');
    b.lathe(
      [
        [0.2, 0.2],
        [0.145, 0.27],
        [0.135, 0.52],
        [0.165, 0.56],
        [0.165, 0.61],
        [0.135, 0.65],
        [0.145, 0.9],
        [0.21, 0.99],
      ],
      stone,
      {},
      'stone',
      28,
    );
    b.cyl(0.4, 0.27, 0.12, stone, 0, 1.04, 0, 6, 'stone');
    b.cyl(0.37, 0.4, 0.04, stone, 0, 1.12, 0, 6, 'stone');
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.box(
        0.065,
        0.42,
        0.065,
        stone,
        Math.sin(a) * 0.27,
        1.34,
        Math.cos(a) * 0.27,
        { ry: a },
        'stone',
      );
      // Lattice across each window.
      b.in({ ry: a + Math.PI / 6 }, () => {
        for (const x of [-0.06, 0.06])
          b.box(0.012, 0.4, 0.012, 0x3a2418, x, 1.34, 0.236, {}, 'wood');
        for (const y of [1.24, 1.34, 1.44])
          b.box(0.24, 0.012, 0.012, 0x3a2418, 0, y, 0.237, {}, 'wood');
      });
    }
    const roof = 0x4b5552;
    const cap = new THREE.LatheGeometry(
      [
        [0.09, 0.34],
        [0.16, 0.22],
        [0.3, 0.11],
        [0.48, 0.05],
        [0.56, 0.075],
        [0.55, 0.03],
        [0.42, 0],
        [0.02, 0],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
      6,
    );
    b.add(cap, roof, { y: 1.55 }, 'stone', true);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2,
        s = Math.sin(a),
        c = Math.cos(a);
      b.tube(
        [
          [s * 0.1, 1.9, c * 0.1],
          [s * 0.17, 1.785, c * 0.17],
          [s * 0.31, 1.675, c * 0.31],
          [s * 0.49, 1.615, c * 0.49],
          [s * 0.6, 1.66, c * 0.6],
        ],
        0.022,
        roof,
        'stone',
        18,
        false,
        8,
      );
    }
    b.lathe(
      [
        [0.09, 0],
        [0.1, 0.03],
        [0.05, 0.05],
        [0.085, 0.11],
        [0.06, 0.18],
        [0, 0.25],
      ],
      stone,
      { y: 1.88 },
      'stone',
      20,
    );
    b.part('waiting', 0, 1.34, 0, (kit) =>
      kit.cyl(0.255, 0.255, 0.4, 0xd8c9a4, 0, 0, 0, 6, 'cloth'),
    );
    b.part('ready', 0, 1.34, 0, (kit) => kit.cyl(0.255, 0.255, 0.4, 0xffa040, 0, 0, 0, 6, 'lamp'));
  },
  podium(b) {
    // A carpeted stage, a paneled lectern with its crest and microphones, hanging banners.
    b.slab(15, 0.05, 6, 0x8f1d24, 0, 0.025, 0, 'cloth', 0.02);
    for (const z of [-2.86, 2.86]) b.box(14.7, 0.004, 0.07, 0xd9a93a, 0, 0.053, z, {}, 'cloth');
    for (const x of [-7.36, 7.36]) b.box(0.07, 0.004, 5.72, 0xd9a93a, x, 0.053, 0, {}, 'cloth');
    const oak = 0x6a4326;
    b.in({ z: 3.2 }, () => {
      b.slab(0.94, 0.09, 0.62, oak, 0, 0.095, 0, 'wood', 0.012);
      b.slab(0.78, 1.0, 0.46, oak, 0, 0.62, 0, 'wood', 0.012);
      b.slab(0.66, 0.84, 0.02, 0x5a3820, 0, 0.62, 0.235, 'wood', 0.008);
      for (const x of [-0.36, 0.36])
        b.slab(0.06, 1.0, 0.05, 0x7a5030, x, 0.62, 0.23, 'wood', 0.012);
      b.slab(0.9, 0.05, 0.6, 0x7a5030, 0, 1.14, 0, 'wood', 0.014);
      b.slab(0.86, 0.03, 0.54, 0x4a2c18, 0, 1.2, 0, 'wood', 0.01, { rx: -0.16 });
      b.label('crest', 0.42, 0.42, 0, 0.72, 0.249, { disc: true });
      b.ring(0.216, 0.014, 0xd9a93a, { y: 0.72, z: 0.247, rx: Math.PI / 2 }, 'metal');
      sheets(b, 4, 0, 1.217, -0.02);
      for (const s of [-1, 1]) {
        b.tube(
          [
            [s * 0.2, 1.2, 0.2],
            [s * 0.2, 1.36, 0.2],
            [s * 0.15, 1.47, 0.14],
            [s * 0.09, 1.51, 0.04],
          ],
          0.007,
          BLACK,
          'metal',
          26,
          false,
          8,
        );
        b.cyl(0.021, 0.017, 0.07, BLACK, s * 0.08, 1.515, 0.02, 16, 'cloth', { rx: 1.3 });
      }
    });
    for (let i = 0; i < 6; i++) {
      const x = -6.5 + i * 2.6,
        z = -2.7,
        cloth = i % 2 ? 0x1b2a4d : 0x8f1d24;
      b.lathe(
        [
          [0, 0.13],
          [0.09, 0.12],
          [0.24, 0.08],
          [0.26, 0.05],
        ],
        0xd9a93a,
        { x, z },
        'metal',
        28,
      );
      b.cyl(0.032, 0.032, 4.5, 0xd9a93a, x, 2.3, z, 16, 'metal');
      b.lathe(
        [
          [0, 0.24],
          [0.05, 0.12],
          [0.07, 0.06],
          [0.03, 0],
        ],
        0xd9a93a,
        { x, y: 4.53, z },
        'metal',
        18,
      );
      b.bar([x - 0.1, 4.36, z + 0.03], [x + 1.5, 4.36, z + 0.03], 0.02, 0xd9a93a, 'metal', 10);
      // It hangs in folds, deeper toward the hem.
      const rows: [number, number, number][][] = [];
      for (let r = 0; r <= 14; r++) {
        const t = r / 14,
          row: [number, number, number][] = [];
        for (let c = 0; c <= 30; c++) {
          const u = c / 30;
          const fold = Math.sin(u * 19 + i) * 0.045 + Math.sin(u * 7.3 + i * 2 + t) * 0.05;
          row.push([
            x + 0.05 + u * (1.42 - t * 0.06),
            4.35 - t * 2.75,
            z + 0.03 + fold * (0.25 + t),
          ]);
        }
        rows.push(row);
      }
      b.quads(rows, cloth, 'cloth');
      const hem = rows
        .slice(-2)
        .map((row) => row.map(([a, y, c]) => [a, y - 0.004, c + 0.006] as const));
      b.quads(hem, 0xd9a93a, 'cloth');
      b.label('crest', 0.62, 0.62, x + 0.74, 3.15, z + 0.14, { disc: true });
    }
  },
  wreck(b) {
    // A small airliner in three pieces, a wing torn off, on scorched ground.
    const skin = 0x9ea4a4,
      navy = 0x1b2a4d,
      R = 1.25;
    // Burnt earth, ragged at the rim, with the soil it threw up as it slid.
    const burnt = new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2);
    const rim = burnt.getAttribute('position');
    for (let i = 1; i < rim.count; i++) {
      const a = Math.atan2(rim.getZ(i), rim.getX(i));
      const out =
        1 + Math.sin(a * 5 + 1) * 0.09 + Math.sin(a * 13) * 0.05 + Math.sin(a * 29) * 0.03;
      rim.setXYZ(i, rim.getX(i) * out, 0, rim.getZ(i) * out);
    }
    b.add(burnt, 0x25211d, { y: 0.05, sx: 12, sz: 6.4 });
    for (let i = 0; i < 46; i++) {
      const a = i * 2.4 + Math.sin(i * 7) * 0.3,
        size = 0.07 + ((i * 5) % 7) * 0.025;
      b.add(new THREE.IcosahedronGeometry(size, 0), i % 3 ? 0x3b3026 : 0x2b2520, {
        x: Math.cos(a) * (11 + Math.sin(i * 3) * 1.4),
        y: size * 0.12,
        z: Math.sin(a) * (5.9 + Math.cos(i * 5) * 0.8),
        ry: i,
        sx: 1.5,
        sy: 0.55,
      });
    }
    const tint = new THREE.Color(),
      soot = new THREE.Color(0x1c1a18),
      mud = new THREE.Color(0x4d4031);
    /** A length of fuselage along x, its ends torn, with the ribs showing inside. */
    const hull = (long: number, x: number, z: number, yaw: number, roll: number, more = () => {}) =>
      b.in({ x, y: 0.85, z, ry: yaw, rx: roll, rz: 0.05 }, () => {
        const around = 48,
          along = 14;
        const torn = (c: number, end: number) =>
          end * (long / 2 + Math.sin(c * 2.1 + end) * 0.16 + Math.sin(c * 5.3 + x) * 0.13);
        const ring = (r: number) =>
          Array.from({ length: along + 1 }, (_, i) =>
            Array.from({ length: around + 1 }, (_, c) => {
              const a = ((c % around) / around) * Math.PI * 2,
                t = i / along,
                q = c % around;
              const px = torn(q, -1) * (1 - t) + torn(q, 1) * t;
              // Dented where it struck.
              const dent = 1 - 0.05 * Math.max(0, Math.sin(px * 1.7 + x) * Math.sin(a * 3 + z));
              return [px, Math.cos(a) * r * dent, Math.sin(a) * r * dent] as const;
            }),
          );
        // Its paint: a stripe, soot licking in from the torn ends, and mud up its belly.
        const paint = (x: number, y: number) => {
          const ragged = Math.sin(x * 4 + y * 7) * 0.22 + Math.sin(x * 11 - y * 5) * 0.12;
          tint.setHex(Math.abs(y + 0.18) < 0.09 ? navy : skin);
          tint.lerp(mud, THREE.MathUtils.clamp((-0.45 - y + ragged) * 1.4, 0, 0.8));
          tint.lerp(
            soot,
            THREE.MathUtils.clamp((Math.abs(x) - long / 2 + 1.1 + ragged) * 0.8, 0, 0.88),
          );
          return tint.getHex();
        };
        b.quads(
          ring(R).map((row) => [...row].reverse()),
          paint,
          'metal',
        );
        b.quads(ring(R - 0.05), 0x5e6a5a, 'matt');
        for (let i = 0; i * 0.62 < long - 0.5; i++)
          b.ring(
            R - 0.07,
            0.03,
            0x7d8a62,
            { x: -long / 2 + 0.3 + i * 0.62, rz: Math.PI / 2 },
            'metal',
            Math.PI * 2,
            24,
          );
        b.slab(long - 0.5, 0.05, 1.95, 0x54585a, 0, -0.62, 0, 'metal', 0.01);
        for (let i = 0; i < Math.floor((long - 0.8) / 0.9); i++)
          for (const side of [-1, 1]) {
            const wx = -long / 2 + 0.85 + i * 0.9;
            b.in({ x: wx, y: 0.3, z: side * (R * 0.972), rx: side * -0.24 }, () => {
              b.slab(0.36, 0.46, 0.03, 0xb4babc, 0, 0, 0, 'metal', 0.012);
              b.slab(0.27, 0.36, 0.036, 0x0d1216, 0, 0, side * 0.004, 'wet', 0.012);
            });
            // Seats, some of them still in their rows.
            if ((i * 7 + side) % 4)
              b.in({ x: wx, y: -0.6, z: side * 0.62 }, () => {
                b.slab(0.46, 0.13, 0.48, 0x2c4468, 0, 0.38, 0, 'cloth', 0.05);
                b.slab(0.13, 0.66, 0.46, 0x2c4468, -0.26, 0.7, 0, 'cloth', 0.05, { rz: 0.16 });
                b.slab(0.06, 0.32, 0.4, IRON, 0, 0.16, 0, 'metal');
              });
          }
        more();
      });
    hull(5, -9, 0, 0.35, 0.3, () => {
      b.add(
        new THREE.SphereGeometry(R, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(Math.PI / 2),
        skin,
        { x: -2.45, sx: 1.55 },
        'metal',
      );
      for (const [z, turn] of [
        [-0.72, -0.75],
        [-0.25, -0.25],
        [0.25, 0.25],
        [0.72, 0.75],
      ] as const)
        b.slab(0.05, 0.42, 0.42, 0x0d1216, -3.62 + Math.abs(z) * 0.5, 0.58, z, 'wet', 0.02, {
          ry: turn,
          rz: -0.75,
        });
    });
    hull(7, 0, 1.5, -0.15, -0.2);
    hull(5, 10, -2, 0.5, 0.45, () => {
      b.add(
        new THREE.CylinderGeometry(0.28, R, 3.2, 40, 6, true).rotateZ(-Math.PI / 2),
        skin,
        { x: 4 },
        'metal',
      );
      foil(3.1, 2.1, 1.1, navy, { x: 3.9, y: 0.8, rx: -Math.PI / 2 });
      for (const s of [-1, 1]) foil(2.4, 1.3, 0.7, skin, { x: 4.4, y: 0.4, z: s * 0.3, sz: s });
    });
    /** A tapering, swept wing running out along +z. */
    function foil(
      span: number,
      root: number,
      tip: number,
      color: number,
      place: Parameters<Kit['in']>[0],
    ) {
      const rows = Array.from({ length: 9 }, (_, i) => {
        const t = i / 8,
          chord = root + (tip - root) * t;
        return Array.from({ length: 21 }, (_, c) => {
          const a = (c / 20) * Math.PI * 2,
            along = (1 - Math.cos(a)) / 2;
          const thick =
            0.62 *
            (0.2969 * Math.sqrt(along) -
              0.126 * along -
              0.3516 * along ** 2 +
              0.2843 * along ** 3 -
              0.1036 * along ** 4);
          return [
            (along - 0.4) * chord + t * span * 0.35,
            Math.sign(Math.sin(a)) * thick * chord,
            t * span,
          ] as const;
        });
      });
      b.quads(rows, color, 'metal', place);
    }
    foil(9.5, 2.5, 1.3, skin, { x: 1.4, y: 0.5, z: 3.6, ry: 0.45, rx: 0.03, rz: 0.1 });
    // An engine on its side: cowl, intake lip, fan and cone.
    b.in({ x: -4.5, y: 0.68, z: 6, ry: 0.5, rz: 0.06 }, () => {
      b.add(
        new THREE.LatheGeometry(
          [
            [0.3, -1.25],
            [0.42, -1.0],
            [0.62, -0.4],
            [0.67, 0.4],
            [0.64, 0.85],
            [0.58, 0.93],
            [0.52, 0.86],
            [0.5, 0.5],
          ].map(([r, y]) => new THREE.Vector2(r, y)),
          40,
        ).rotateZ(-Math.PI / 2),
        0xb9bfc2,
        {},
        'metal',
      );
      b.cyl(0.5, 0.5, 0.03, 0x15181a, 0.42, 0, 0, 32, 'matt', { rz: Math.PI / 2 });
      for (let i = 0; i < 22; i++)
        b.in({ x: 0.52, rx: (i / 22) * Math.PI * 2 }, () =>
          b.slab(0.012, 0.36, 0.11, 0x7d868b, 0, 0.3, 0, 'metal', 0.004, { ry: 0.7 }),
        );
      b.add(
        new THREE.ConeGeometry(0.14, 0.3, 24).rotateZ(-Math.PI / 2),
        0x2a2f33,
        { x: 0.64 },
        'gloss',
      );
    });
    for (let i = 0; i < 34; i++) {
      const angle = i * 2.4,
        far = 3.5 + ((i * 7) % 11) * 0.95,
        size = 0.18 + (i % 5) * 0.13;
      const bent = [0, 1, 2, 3].map((r) =>
        [0, 1, 2, 3].map(
          (c) =>
            [
              (c / 3 - 0.5) * size * 1.6 + Math.sin(r * 3 + i) * 0.05,
              Math.sin(c * 1.3 + i) * size * 0.16 + Math.cos(r * 1.9 + i) * size * 0.12,
              (r / 3 - 0.5) * size + Math.sin(c * 4 + i) * 0.05,
            ] as const,
        ),
      );
      const place = {
        x: Math.cos(angle) * far,
        y: 0.1 + size * 0.12,
        z: Math.sin(angle) * far * 0.65,
        ry: angle,
      };
      b.quads(bent, i % 3 ? skin : 0x5d666b, 'metal', place);
      b.quads(
        bent.map((row) => [...row].reverse()),
        0x5e6a5a,
        'matt',
        place,
      );
    }
  },
};

/** A steel laboratory trolley with a flask in its clamp over a burner. */
function flaskStand(b: Bench, color: number) {
  for (const x of [-0.31, 0.31])
    for (const z of [-0.2, 0.2]) {
      b.cyl(0.013, 0.013, 0.74, 0xc9ced1, x, 0.45, z, 12, 'metal');
      b.cyl(0.035, 0.035, 0.026, RUBBER, x, 0.04, z, 18, 'matt', { rz: Math.PI / 2 });
    }
  for (const y of [0.3, 0.8]) {
    b.slab(0.7, 0.022, 0.48, 0xb9c0c4, 0, y, 0, 'metal', 0.008);
    for (const z of [-0.24, 0.24])
      b.slab(0.7, 0.045, 0.012, 0xc9ced1, 0, y + 0.018, z, 'metal', 0.005);
  }
  b.slab(0.22, 0.02, 0.15, IRON, -0.12, 0.822, -0.1, 'metal', 0.006);
  b.cyl(0.008, 0.008, 0.62, STEEL, -0.2, 1.13, -0.12, 12, 'metal');
  b.bar([-0.21, 1.25, -0.12], [-0.045, 1.25, -0.012], 0.007, STEEL, 'metal', 8);
  b.ring(0.045, 0.007, STEEL, { y: 1.25 }, 'metal');
  b.cyl(0.045, 0.055, 0.02, IRON, 0, 0.821, 0, 20, 'metal');
  b.cyl(0.013, 0.013, 0.07, BRASS, 0, 0.86, 0, 14, 'metal');
  b.cyl(0.0, 0.012, 0.05, 0x5aa8ff, 0, 0.92, 0, 12, 'lamp');
  // On the shelf: a rack of tubes in the same color, and a wash bottle.
  b.slab(0.3, 0.012, 0.08, 0x9a7444, -0.12, 0.4, 0.02, 'wood', 0.004);
  b.slab(0.3, 0.012, 0.08, 0x9a7444, -0.12, 0.325, 0.02, 'wood', 0.004);
  for (let i = 0; i < 6; i++) {
    b.cyl(0.012, 0.012, 0.06, color, -0.245 + i * 0.05, 0.37, 0.02, 12, 'wet');
    b.cyl(0.0125, 0.0125, 0.05, 0xdfe9ec, -0.245 + i * 0.05, 0.425, 0.02, 12, 'wet');
  }
  b.lathe(
    [
      [0, 0.312],
      [0.045, 0.312],
      [0.047, 0.42],
      [0.02, 0.46],
      [0.018, 0.49],
      [0, 0.49],
    ],
    0xe9edf0,
    { x: 0.19, z: 0.02 },
    'wet',
    22,
  );
}

const made = new Map<string, THREE.Group>();
function template(prop: Prop, index: number, assets: ReferenceAssets | null) {
  const b = new Bench();
  if (prop === 'flask') {
    const color = FLASKS[index % FLASKS.length]!;
    flaskStand(b, color);
    const flask = flaskMesh('round', color);
    flask.scale.setScalar(2.3);
    flask.position.y = 0.95;
    b.group.add(flask);
  } else if (prop === 'rifle') {
    crate(b);
    b.slab(0.86, 0.05, 0.3, 0x25282b, 0, 0.83, 0, 'cloth', 0.02);
    const gun = weaponModel(WEAPONS[SNIPER]!, assets);
    gun.position.set(-0.25, 0.89, 0);
    gun.rotation.set(0, Math.PI / 2, Math.PI / 2, 'YXZ');
    b.group.add(gun);
  } else BUILD[prop](b);
  const whole = b.done(prop);
  measure(whole);
  return whole;
}
/**
 * What stands at a mark. Each is modelled once; every place that needs one gets a copy that
 * shares its shapes, so there is nothing to dispose of when a mission ends.
 */
export function missionProp(prop: Prop, index: number, assets: ReferenceAssets | null) {
  const key = prop === 'flask' ? `${prop}${index % FLASKS.length}` : prop;
  let first = made.get(key);
  if (!first) {
    first = template(prop, index, assets);
    // Before the models have loaded there is only a stand-in gun.
    if (prop !== 'rifle' || assets) made.set(key, first);
  }
  const copy = first.clone();
  settle(copy, false, 0);
  return copy;
}
/** Of the chair they tie people to, in its own frame (facing −z): where the body goes on it. */
export const CHAIR = { seat: 0.46, hips: 0.05, wrists: 0.62, behind: 0.3 };
let chair: THREE.Group | null = null;
/** A steel canteen chair, with rope round whoever sits in it (the part named `rope`). */
export function boundChair() {
  if (chair) return chair.clone();
  const b = new Bench();
  const { seat } = CHAIR;
  const tube = 0x59646b,
    ply = 0x9a6b3c;
  b.slab(0.42, 0.022, 0.42, ply, 0, seat - 0.011, 0, 'wood', 0.01);
  b.in({ y: 0.82, z: 0.235, rx: 0.12 }, () => b.slab(0.4, 0.2, 0.018, ply, 0, 0, 0, 'wood', 0.008));
  for (const s of [-1, 1]) {
    b.bar([s * 0.2, 0.01, 0.24], [s * 0.18, seat - 0.02, 0.17], 0.012, tube, 'metal', 10);
    b.bar([s * 0.18, seat - 0.02, 0.17], [s * 0.18, 0.93, 0.26], 0.012, tube, 'metal', 10);
    b.bar([s * 0.2, 0.01, -0.21], [s * 0.18, seat - 0.02, -0.17], 0.012, tube, 'metal', 10);
    b.bar([s * 0.18, seat - 0.03, -0.17], [s * 0.18, seat - 0.03, 0.17], 0.01, tube, 'metal', 8);
    b.bar([s * 0.19, 0.2, -0.19], [s * 0.19, 0.2, 0.205], 0.008, tube, 'metal', 8);
    for (const z of [-0.21, 0.24]) b.cyl(0.017, 0.019, 0.03, RUBBER, s * 0.2, 0.015, z, 12, 'matt');
  }
  for (const z of [-0.17, 0.17])
    b.bar([-0.18, seat - 0.03, z], [0.18, seat - 0.03, z], 0.01, tube, 'metal', 8);
  b.part('rope', 0, 0, 0, (kit) => {
    // Four turns round chest and backrest, none quite level, and a hitch behind.
    for (let i = 0; i < 4; i++) {
      const turn: [number, number, number][] = [];
      for (let k = 0; k <= 28; k++) {
        const a = (k / 28) * Math.PI * 2;
        turn.push([
          Math.cos(a) * 0.29,
          0.86 + i * 0.03 + Math.sin(a + i * 1.7) * 0.012,
          0.03 + Math.sin(a) * 0.25,
        ]);
      }
      kit.tube(turn, 0.0105, 0xc2a36b, 'cloth', 56);
    }
    kit.ball(0.028, 0xb2935c, 0, 0.9, 0.285, 'cloth');
    kit.tube(
      [
        [0.01, 0.89, 0.29],
        [0.05, 0.76, 0.31],
        [0.03, 0.62, 0.32],
      ],
      0.0095,
      0xc2a36b,
      'cloth',
      20,
    );
  });
  return (chair = b.done('chair')).clone();
}
/** Half the width of the spray boom (m), and where it hangs under a helicopter. */
export const BOOM = { half: 3.1, y: 0.3, z: 0.62 };
let boom: THREE.Group | null = null;
/** A crop sprayer's boom and belly tank, in the frame of the helicopter it hangs from. */
export function sprayBoom() {
  if (boom) return boom.clone();
  const b = new Bench();
  const { half, y, z } = BOOM;
  // The tank, strapped up between the skids.
  b.in({ y: 0.36, z: -0.35, rx: Math.PI / 2 }, () => {
    b.lathe(
      [
        [0, -0.72],
        [0.16, -0.68],
        [0.25, -0.56],
        [0.27, -0.4],
        [0.27, 0.4],
        [0.25, 0.56],
        [0.16, 0.68],
        [0, 0.72],
      ],
      0xe3e6df,
      {},
      'gloss',
      36,
    );
    for (const at of [-0.36, 0.36]) b.ring(0.276, 0.016, IRON, { y: at, rx: Math.PI / 2 }, 'metal');
  });
  b.label('corrosive', 0.2, 0.2, 0.272, 0.36, -0.35, { ry: Math.PI / 2 });
  b.bar([-half, y, z], [half, y, z], 0.022, STEEL, 'metal', 12);
  b.bar([0, 0.36, 0.3], [0, y, z], 0.026, BLACK, 'matt', 10);
  for (const s of [-1, 1]) {
    // Braced out from the skids.
    b.bar([s * 1.1, 0.07, 0.3], [s * 1.6, y, z], 0.012, STEEL, 'metal', 8);
    b.bar([s * 1.1, 0.07, 1], [s * 2.3, y, z], 0.012, STEEL, 'metal', 8);
    b.ball(0.034, RED, s * half, y, z, 'gloss');
    for (let i = 0; i < 9; i++) {
      const x = s * (0.32 + i * 0.33);
      b.cyl(0.013, 0.013, 0.07, BRASS, x, y - 0.05, z, 10, 'metal');
      b.cyl(0.02, 0.012, 0.035, BLACK, x, y - 0.095, z, 12, 'matt');
    }
  }
  return (boom = b.done('boom')).clone();
}
/** Show whether the work at it is done: lamps change over, wheels and levers go round. */
export function settle(prop: THREE.Object3D, done: boolean, dt: number) {
  for (const child of prop.children) {
    if (child.name === 'waiting') child.visible = !done;
    else if (child.name === 'ready') child.visible = done;
    else if (child.name === 'wheel' && done)
      child.rotation.z = Math.max(-9, child.rotation.z - dt * 7);
    else if (child.name === 'lever')
      child.rotation.z += ((done ? -2.6 : 0) - child.rotation.z) * Math.min(1, dt * 9);
  }
}
/** One of each, to be drawn while loading. */
export function everyProp(assets: ReferenceAssets | null) {
  const group = new THREE.Group();
  for (const prop of [...Object.keys(BUILD), 'rifle', 'flask'] as Prop[])
    group.add(missionProp(prop, 0, assets));
  return group;
}
