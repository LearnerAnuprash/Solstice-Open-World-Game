import * as THREE from 'three';
import { seededRandom } from '../core/math.js';
import { drawPictogram, type PictogramName } from '../ui/Pictograms.js';

/**
 * Browser-only texture painting. Facades combine a photographed wall surface with painted
 * windows; every window differs (blinds, curtains, lit rooms) so the repeat is not obvious.
 * Nothing here runs while the city geometry is generated, so simulations can build the
 * city without a canvas implementation.
 */
type Source = CanvasImageSource | null;

function canvas(width: number, height: number) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return { element, ctx: element.getContext('2d')! };
}
function finish(element: HTMLCanvasElement, color = true, repeat = true) {
  const texture = new THREE.CanvasTexture(element);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}
/** Tile a photograph so that `tile` pixels of canvas show one repeat of it. */
function tilePhoto(
  ctx: CanvasRenderingContext2D,
  photo: Source,
  tile: number,
  w: number,
  h: number,
) {
  if (!photo) return;
  for (let x = 0; x < w; x += tile)
    for (let y = 0; y < h; y += tile) ctx.drawImage(photo, x, y, tile, tile);
}

export interface FacadeStyle {
  /** Window grid cell size in meters (one bay wide, one floor tall). */
  bay: number;
  floor: number;
  /** Window opening as fractions of a cell. */
  window: { w: number; h: number; y: number };
  frame: string;
  wall: string;
  /** Pixels per photo repeat on the 256 px cell. */
  photoTile: number;
  sill?: boolean;
  shutters?: string;
  mullions?: 'cross' | 'vertical' | 'grid';
}
export const FACADE_STYLES = {
  redBrick: {
    bay: 3.2,
    floor: 3.4,
    window: { w: 0.42, h: 0.56, y: 0.2 },
    frame: '#e9e4d8',
    wall: '#8a4a3a',
    photoTile: 150,
    sill: true,
    mullions: 'cross',
  },
  paintedBrick: {
    bay: 3,
    floor: 3.3,
    window: { w: 0.46, h: 0.58, y: 0.18 },
    frame: '#1d2226',
    wall: '#d9d4c8',
    photoTile: 140,
    sill: true,
    mullions: 'vertical',
  },
  stucco: {
    bay: 3.6,
    floor: 3.3,
    window: { w: 0.4, h: 0.5, y: 0.22 },
    frame: '#f1ede3',
    wall: '#d8c3a2',
    photoTile: 256,
    shutters: '#4f7f86',
    mullions: 'cross',
  },
  concrete: {
    bay: 4,
    floor: 3.8,
    window: { w: 0.94, h: 0.46, y: 0.32 },
    frame: '#3b4247',
    wall: '#a7a49c',
    photoTile: 200,
    mullions: 'grid',
  },
  tiles: {
    bay: 3,
    floor: 3.5,
    window: { w: 0.6, h: 0.6, y: 0.2 },
    frame: '#2a2f33',
    wall: '#c9c3b6',
    photoTile: 180,
    mullions: 'vertical',
  },
} satisfies Record<string, FacadeStyle>;
export type FacadeName = keyof typeof FACADE_STYLES;

const CELL = 256,
  GRID = 4;
function glass(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rng: () => number,
) {
  const sky = ctx.createLinearGradient(x, y, x, y + h);
  const light = 0.75 + rng() * 0.25;
  sky.addColorStop(0, `rgb(${150 * light},${172 * light},${190 * light})`);
  sky.addColorStop(0.55, `rgb(${70 * light},${88 * light},${104 * light})`);
  sky.addColorStop(1, `rgb(${32 * light},${40 * light},${48 * light})`);
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, w, h);
}

/** Wall photo + windows (color, normal and night-emission maps). */
export function paintFacade(style: FacadeStyle, photo: Source, normal: Source, seed: number) {
  const rng = seededRandom(seed);
  const size = CELL * GRID;
  const color = canvas(size, size),
    bump = canvas(size, size),
    glow = canvas(size / 2, size / 2);
  color.ctx.fillStyle = style.wall;
  color.ctx.fillRect(0, 0, size, size);
  tilePhoto(color.ctx, photo, style.photoTile, size, size);
  bump.ctx.fillStyle = 'rgb(128,128,255)';
  bump.ctx.fillRect(0, 0, size, size);
  tilePhoto(bump.ctx, normal, style.photoTile, size, size);
  glow.ctx.fillStyle = '#000';
  glow.ctx.fillRect(0, 0, size / 2, size / 2);
  for (let row = 0; row < GRID; row++)
    for (let col = 0; col < GRID; col++) {
      const w = CELL * style.window.w,
        h = CELL * style.window.h;
      const x = col * CELL + (CELL - w) / 2,
        // Canvas y grows downward; the bottom of the cell is the floor line.
        y = row * CELL + CELL * (1 - style.window.y) - h;
      const c = color.ctx;
      if (style.sill) {
        c.fillStyle = '#cfc8b8';
        c.fillRect(x - 8, y + h, w + 16, 10);
        c.fillRect(x - 6, y - 12, w + 12, 12);
        bump.ctx.fillStyle = 'rgb(128,190,240)';
        bump.ctx.fillRect(x - 8, y + h, w + 16, 4);
      }
      if (style.shutters) {
        c.fillStyle = style.shutters;
        for (const side of [-1, 1]) {
          const sx = side < 0 ? x - w * 0.45 : x + w;
          c.fillRect(sx, y, w * 0.45, h);
          c.fillStyle = 'rgba(0,0,0,.25)';
          for (let ly = y + 6; ly < y + h; ly += 9) c.fillRect(sx + 3, ly, w * 0.45 - 6, 3);
          c.fillStyle = style.shutters;
        }
      }
      // Frame, glass and whatever is behind it.
      c.fillStyle = style.frame;
      c.fillRect(x - 5, y - 5, w + 10, h + 10);
      glass(c, x, y, w, h, rng);
      const interior = rng();
      const lit = interior > 0.62;
      if (interior < 0.3) {
        // Venetian blinds
        c.fillStyle = `rgba(${200 + rng() * 40},${195 + rng() * 40},${180 + rng() * 30},.55)`;
        const drop = h * (0.3 + rng() * 0.7);
        for (let by = y; by < y + drop; by += 6) c.fillRect(x, by, w, 3.5);
      } else if (interior < 0.55) {
        // Curtains drawn to the sides
        const fabric = ['#d9cfbd', '#c9b8a0', '#a8695a', '#7f8f8a', '#e6dccb', '#8e7a68'][
          Math.floor(rng() * 6)
        ];
        c.globalAlpha = 0.85;
        c.fillStyle = fabric;
        c.fillRect(x, y, w * (0.15 + rng() * 0.2), h);
        const right = w * (0.7 + rng() * 0.15);
        c.fillRect(x + right, y, w - right, h);
        c.globalAlpha = 1;
      }
      if (lit) {
        const warm = c.createLinearGradient(x, y, x, y + h);
        warm.addColorStop(0, 'rgba(255,214,160,.35)');
        warm.addColorStop(1, 'rgba(255,190,120,.12)');
        c.fillStyle = warm;
        c.fillRect(x, y, w, h);
        glow.ctx.fillStyle = rng() > 0.3 ? '#ffcf9d' : '#d9e7ff';
        glow.ctx.fillRect(x / 2, y / 2, w / 2, h / 2);
      }
      // Reflection streak
      c.fillStyle = 'rgba(255,255,255,.08)';
      c.beginPath();
      c.moveTo(x + w * 0.1, y + h);
      c.lineTo(x + w * 0.45, y);
      c.lineTo(x + w * 0.6, y);
      c.lineTo(x + w * 0.25, y + h);
      c.fill();
      c.fillStyle = style.frame;
      if (style.mullions === 'cross' || style.mullions === 'vertical')
        c.fillRect(x + w / 2 - 3, y, 6, h);
      if (style.mullions === 'cross') c.fillRect(x, y + h * 0.42, w, 5);
      if (style.mullions === 'grid')
        for (let m = 1; m < 4; m++) c.fillRect(x + (w * m) / 4 - 2, y, 4, h);
      // Recessed glass reads flat; the frame edges catch the light.
      const b = bump.ctx;
      b.fillStyle = 'rgb(128,128,255)';
      b.fillRect(x, y, w, h);
      b.fillStyle = 'rgb(70,128,230)';
      b.fillRect(x - 5, y - 5, 5, h + 10);
      b.fillStyle = 'rgb(186,128,230)';
      b.fillRect(x + w, y - 5, 5, h + 10);
      b.fillStyle = 'rgb(128,190,230)';
      b.fillRect(x - 5, y - 5, w + 10, 5);
    }
  return {
    map: finish(color.element),
    normalMap: finish(bump.element, false),
    emissiveMap: finish(glow.element),
  };
}

/** Curtain wall: tinted glass panels, spandrels at each slab and aluminium mullions. */
export function paintCurtainWall(tint: [number, number, number], seed: number) {
  const rng = seededRandom(seed);
  const size = 1024,
    cols = 8,
    rows = 4,
    cw = size / cols,
    ch = size / rows;
  const color = canvas(size, size),
    glow = canvas(size / 2, size / 2);
  glow.ctx.fillStyle = '#000';
  glow.ctx.fillRect(0, 0, size / 2, size / 2);
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const x = col * cw,
        y = row * ch,
        shade = 0.82 + rng() * 0.3;
      const g = color.ctx.createLinearGradient(x, y, x + cw * 0.4, y + ch);
      g.addColorStop(
        0,
        `rgb(${tint[0] * shade * 1.25},${tint[1] * shade * 1.25},${tint[2] * shade * 1.25})`,
      );
      g.addColorStop(
        1,
        `rgb(${tint[0] * shade * 0.7},${tint[1] * shade * 0.7},${tint[2] * shade * 0.7})`,
      );
      color.ctx.fillStyle = g;
      color.ctx.fillRect(x, y, cw, ch);
      if (rng() > 0.55) {
        // Office ceilings and desk partitions faintly visible through the glass.
        color.ctx.fillStyle = 'rgba(220,230,235,.10)';
        color.ctx.fillRect(x, y + ch * 0.12, cw, ch * 0.05);
        if (rng() > 0.5) {
          glow.ctx.fillStyle = rng() > 0.4 ? '#e8f1ff' : '#ffd9a8';
          glow.ctx.fillRect(x / 2, (y + ch * 0.12) / 2, cw / 2, (ch * 0.7) / 2);
        }
      }
      // Spandrel band hides the floor slab.
      color.ctx.fillStyle = `rgba(${tint[0] * 0.45},${tint[1] * 0.45},${tint[2] * 0.45},.92)`;
      color.ctx.fillRect(x, y + ch * 0.82, cw, ch * 0.18);
      color.ctx.fillStyle = '#b9c1c6';
      color.ctx.fillRect(x, y, 4, ch);
      color.ctx.fillRect(x, y + ch * 0.82, cw, 4);
    }
  return { map: finish(color.element), emissiveMap: finish(glow.element) };
}

/** Ground-floor shop windows with displays behind the glass, four 3.2 m bays wide. */
export function paintStorefront(seed: number) {
  const rng = seededRandom(seed);
  const { element, ctx } = canvas(1024, 368);
  const glowCanvas = canvas(512, 184);
  ctx.fillStyle = '#2b3135';
  ctx.fillRect(0, 0, 1024, 368);
  glowCanvas.ctx.fillStyle = '#000';
  glowCanvas.ctx.fillRect(0, 0, 512, 184);
  for (let bay = 0; bay < 4; bay++) {
    const x = bay * 256;
    const door = bay === 1 || (bay === 3 && rng() > 0.5);
    // Shop window: warm interior, shelves and goods silhouettes.
    const g = ctx.createLinearGradient(0, 70, 0, 340);
    g.addColorStop(0, '#d9c7a5');
    g.addColorStop(1, '#6d5c48');
    ctx.fillStyle = g;
    ctx.fillRect(x + 14, 74, 228, 268);
    for (let shelf = 0; shelf < 4; shelf++) {
      ctx.fillStyle = '#5c4c3d';
      ctx.fillRect(x + 20, 120 + shelf * 55, 216, 5);
      for (let item = 0; item < 9; item++) {
        ctx.fillStyle = `hsl(${Math.floor(rng() * 360)},${40 + rng() * 40}%,${35 + rng() * 30}%)`;
        const ih = 14 + rng() * 26;
        ctx.fillRect(x + 24 + item * 24, 120 + shelf * 55 - ih, 16, ih);
      }
    }
    if (door) {
      ctx.fillStyle = '#1d2328';
      ctx.fillRect(x + 80, 96, 96, 246);
      ctx.fillStyle = 'rgba(160,190,205,.5)';
      ctx.fillRect(x + 88, 104, 80, 230);
      ctx.fillStyle = '#c0c6c9';
      ctx.fillRect(x + 158, 210, 6, 36);
    }
    // Glass reflection and frame.
    ctx.fillStyle = 'rgba(255,255,255,.09)';
    ctx.fillRect(x + 30, 74, 40, 268);
    ctx.strokeStyle = '#15191c';
    ctx.lineWidth = 10;
    ctx.strokeRect(x + 14, 74, 228, 268);
    glowCanvas.ctx.fillStyle = 'rgba(255,214,160,.75)';
    glowCanvas.ctx.fillRect((x + 14) / 2, 37, 114, 134);
  }
  // Fascia band where signs hang.
  ctx.fillStyle = '#20272b';
  ctx.fillRect(0, 0, 1024, 62);
  ctx.fillStyle = '#4b555b';
  ctx.fillRect(0, 342, 1024, 26);
  return { map: finish(element), emissiveMap: finish(glowCanvas.element) };
}

/** Striped canvas awning fabric. */
export function paintAwning(colors: [string, string]) {
  const { element, ctx } = canvas(256, 64);
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = colors[(x / 32) % 2];
    ctx.fillRect(x, 0, 32, 64);
  }
  ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.fillRect(0, 56, 256, 8);
  return finish(element);
}

/** A leaf cluster card: many small leaves around twigs, alpha-cut. */
export function paintFoliage(kind: 'broadleaf' | 'needles' | 'palm' | 'shrub', seed: number) {
  const rng = seededRandom(seed);
  const size = 512;
  const { element, ctx } = canvas(size, size);
  ctx.clearRect(0, 0, size, size);
  const palette =
    kind === 'needles'
      ? [
          [52, 82, 52],
          [38, 66, 44],
          [70, 98, 60],
        ]
      : kind === 'palm'
        ? [
            [86, 122, 58],
            [64, 104, 48],
            [110, 138, 70],
          ]
        : kind === 'shrub'
          ? [
              [72, 104, 52],
              [56, 90, 46],
              [98, 120, 62],
            ]
          : [
              [74, 112, 56],
              [58, 96, 48],
              [96, 130, 66],
              [120, 140, 70],
            ];
  const leafColor = (light = 1) => {
    const [r, g, b] = palette[Math.floor(rng() * palette.length)];
    const v = (0.75 + rng() * 0.45) * light;
    return `rgb(${r * v},${g * v},${b * v})`;
  };
  if (kind === 'palm') {
    // Pinnate frond: a curved rachis with leaflets on both sides.
    ctx.strokeStyle = '#6d6a3e';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(256, 500);
    ctx.quadraticCurveTo(250, 250, 256, 12);
    ctx.stroke();
    for (let t = 0.04; t < 0.98; t += 0.018) {
      const y = 500 - t * 488,
        reach = Math.sin(t * Math.PI) * 230 + 18;
      for (const side of [-1, 1]) {
        ctx.strokeStyle = leafColor();
        ctx.lineWidth = 7 - t * 4;
        ctx.beginPath();
        ctx.moveTo(256, y);
        ctx.quadraticCurveTo(256 + side * reach * 0.6, y - 10, 256 + side * reach, y + 26 + t * 20);
        ctx.stroke();
      }
    }
  } else if (kind === 'needles') {
    // Fir/pine spray: branchlets with dense needle tufts, drooping toward the tips.
    ctx.strokeStyle = '#4a3a2c';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(256, 500);
    ctx.lineTo(256, 40);
    ctx.stroke();
    for (let i = 0; i < 26; i++) {
      const y = 480 - i * 17,
        side = i % 2 ? 1 : -1,
        reach = (230 - i * 6) * (0.75 + rng() * 0.3);
      const ex = 256 + side * reach,
        ey = y - 30 + rng() * 20;
      for (let n = 0; n < 60; n++) {
        const t = n / 60,
          px = 256 + (ex - 256) * t,
          py = y + (ey - y) * t;
        ctx.strokeStyle = leafColor();
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        const a = (rng() - 0.5) * 2.6 - Math.PI / 2,
          l = 10 + rng() * 16;
        ctx.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l + 6);
        ctx.stroke();
      }
    }
  } else {
    // Broadleaf cluster: twigs radiating from the bottom with ovate leaves.
    const count = kind === 'shrub' ? 420 : 340;
    ctx.strokeStyle = '#4b3b2d';
    ctx.lineWidth = 4;
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (rng() - 0.5) * 2.2;
      ctx.beginPath();
      ctx.moveTo(256, 500);
      ctx.lineTo(256 + Math.cos(a) * 220, 500 + Math.sin(a) * 300);
      ctx.stroke();
    }
    for (let i = 0; i < count; i++) {
      // Leaves cluster in a rounded crown; darker inside, lighter at the rim.
      const a = rng() * Math.PI * 2,
        r = Math.sqrt(rng()) * 225;
      const x = 256 + Math.cos(a) * r,
        y = 250 + Math.sin(a) * r * 0.92;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rng() * Math.PI * 2);
      ctx.fillStyle = leafColor(0.75 + (r / 225) * 0.4);
      const l = kind === 'shrub' ? 12 + rng() * 8 : 15 + rng() * 11;
      ctx.beginPath();
      ctx.ellipse(0, 0, l, l * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,50,20,.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-l, 0);
      ctx.lineTo(l, 0);
      ctx.stroke();
      ctx.restore();
    }
  }
  const texture = finish(element, true, false);
  texture.premultiplyAlpha = false;
  return texture;
}

/** Packaged goods for store shelves: a row of colorful product faces. */
export function paintProducts(seed: number) {
  const rng = seededRandom(seed);
  const { element, ctx } = canvas(512, 128);
  ctx.fillStyle = '#2a2724';
  ctx.fillRect(0, 0, 512, 128);
  const palette = [
    '#c8312b',
    '#e7b43a',
    '#2f6fae',
    '#f2efe6',
    '#3c8d4f',
    '#e07a2e',
    '#6b3f8f',
    '#1d2a3a',
    '#d9d2c3',
  ];
  // Products are faced in runs of the same item, the way shelves are stocked.
  for (let x = 2; x < 510;) {
    const kind = rng();
    const color = palette[Math.floor(rng() * palette.length)];
    const accent = palette[Math.floor(rng() * palette.length)];
    const w = kind < 0.4 ? 22 + rng() * 14 : kind < 0.75 ? 12 + rng() * 6 : 16 + rng() * 8;
    const h = kind < 0.4 ? 70 + rng() * 40 : kind < 0.75 ? 80 + rng() * 30 : 50 + rng() * 20;
    const run = 2 + Math.floor(rng() * 4);
    for (let k = 0; k < run && x < 510; k++, x += w + 1.5) {
      const top = 128 - h;
      if (kind < 0.4) {
        // Cereal-style box with a panel and logo band.
        ctx.fillStyle = color;
        ctx.fillRect(x, top, w, h);
        ctx.fillStyle = accent;
        ctx.fillRect(x + 2, top + h * 0.18, w - 4, h * 0.2);
        ctx.fillStyle = 'rgba(255,255,255,.7)';
        ctx.fillRect(x + 3, top + h * 0.55, w - 6, h * 0.25);
      } else if (kind < 0.75) {
        // Bottle: shoulders, cap and a wrap label.
        ctx.fillStyle = color;
        ctx.fillRect(x + 1, top + h * 0.22, w - 2, h * 0.78);
        ctx.fillRect(x + w * 0.32, top + 4, w * 0.36, h * 0.24);
        ctx.fillStyle = '#1b1b1b';
        ctx.fillRect(x + w * 0.3, top, w * 0.4, 5);
        ctx.fillStyle = accent;
        ctx.fillRect(x + 1, top + h * 0.5, w - 2, h * 0.22);
      } else {
        // Cans stacked two high.
        for (const level of [0, 1]) {
          const ch = h / 2 - 1;
          const cy = 128 - (level + 1) * (ch + 1);
          ctx.fillStyle = color;
          ctx.fillRect(x, cy, w, ch);
          ctx.fillStyle = '#b9bcbf';
          ctx.fillRect(x, cy, w, 2);
          ctx.fillStyle = accent;
          ctx.fillRect(x, cy + ch * 0.35, w, ch * 0.3);
        }
      }
      // Cylindrical shading.
      const shade = ctx.createLinearGradient(x, 0, x + w, 0);
      shade.addColorStop(0, 'rgba(0,0,0,.28)');
      shade.addColorStop(0.35, 'rgba(255,255,255,.08)');
      shade.addColorStop(1, 'rgba(0,0,0,.32)');
      ctx.fillStyle = shade;
      ctx.fillRect(x, top, w, h);
    }
    x += 3;
  }
  return finish(element);
}

/**
 * Large lettered sign on a dark panel, `width` by `height` pixels to match the board it
 * goes on. With `icon`, the shop's logo leads: a lit badge with its pictogram cut in.
 */
export function paintSign(
  text: string,
  color: string,
  background = '#14191d',
  width = 1024,
  height = 192,
  icon?: PictogramName,
) {
  const { element, ctx } = canvas(width, height);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  // A thin lit border, like a sign box's edge.
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = Math.max(3, height * 0.035);
  ctx.strokeRect(height * 0.06, height * 0.08, width - height * 0.12, height * 0.84);
  ctx.globalAlpha = 1;
  let left = 30;
  if (icon) {
    const r = height * 0.36,
      cx = height * 0.12 + r + 8,
      cy = height / 2;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    drawPictogram(ctx, icon, cx, cy, r * 1.25, background);
    left = cx + r + height * 0.12;
  }
  ctx.fillStyle = color;
  ctx.font = `800 ${Math.floor(height * 0.52)}px Arial`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const room = width - left - 30;
  ctx.fillText(text, left + room / 2, height / 2 + 4, room);
  return finish(element, true, false);
}

/** Black and white floor tiles, two by two to a repeat. */
export function paintChecker() {
  const { element, ctx } = canvas(256, 256);
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#1d1f22' : '#ece8df';
      ctx.fillRect(i * 128, j * 128, 128, 128);
    }
  ctx.strokeStyle = 'rgba(0,0,0,.18)';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, 256, 256);
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();
  return finish(element);
}

/** A shelf's worth of book spines: heights, colors and bands vary along the row. */
export function paintBooks(seed: number) {
  const rng = seededRandom(seed);
  const { element, ctx } = canvas(512, 180);
  ctx.fillStyle = '#2a1d14';
  ctx.fillRect(0, 0, 512, 180);
  const colors = [
    '#7a2a24',
    '#23466b',
    '#2f5a3a',
    '#c9a24a',
    '#5b3a6b',
    '#d8cfbf',
    '#1d2328',
    '#8a5a2b',
  ];
  for (let x = 1; x < 510;) {
    const w = 9 + rng() * 14,
      h = 120 + rng() * 55;
    const color = colors[Math.floor(rng() * colors.length)];
    ctx.fillStyle = color;
    ctx.fillRect(x, 180 - h, w, h);
    ctx.fillStyle = 'rgba(255,230,170,.55)';
    ctx.fillRect(x + 1, 180 - h + h * 0.15, w - 2, 3);
    ctx.fillRect(x + 1, 180 - h * 0.25, w - 2, 3);
    const shade = ctx.createLinearGradient(x, 0, x + w, 0);
    shade.addColorStop(0, 'rgba(0,0,0,.35)');
    shade.addColorStop(0.4, 'rgba(255,255,255,.1)');
    shade.addColorStop(1, 'rgba(0,0,0,.4)');
    ctx.fillStyle = shade;
    ctx.fillRect(x, 180 - h, w, h);
    x += w + 1;
    // Now and then a book leans or a gap is left.
    if (rng() > 0.9) x += 6 + rng() * 10;
  }
  return finish(element);
}

/** The barber's pole: red, white and blue stripes winding round it. */
export function paintBarberPole() {
  const { element, ctx } = canvas(128, 256);
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(0, 0, 128, 256);
  const stripes = ['#c8302a', '#f4f1ea', '#244a9a', '#f4f1ea'];
  for (let k = -8; k < 16; k++) {
    ctx.fillStyle = stripes[((k % 4) + 4) % 4];
    ctx.beginPath();
    ctx.moveTo(0, k * 32);
    ctx.lineTo(128, k * 32 + 128);
    ctx.lineTo(128, k * 32 + 160);
    ctx.lineTo(0, k * 32 + 32);
    ctx.closePath();
    ctx.fill();
  }
  return finish(element);
}
