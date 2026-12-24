import * as THREE from 'three';

/**
 * One sheet of invented packaging: every label, box front, poster and magazine cover in the
 * city's shops is a cell of it, so a whole shop's branded stock is drawn in a single call.
 */
const COLUMNS = 8,
  ROWS = 5,
  CELL = 192;

interface Label {
  word: string;
  back: string;
  band: string;
  ink: string;
  art: 'fizz' | 'wave' | 'sun' | 'leaf' | 'star' | 'bean' | 'fish' | 'moon';
}
const label = (
  word: string,
  back: string,
  band: string,
  ink: string,
  art: Label['art'],
): Label => ({ word, back, band, ink, art });

/** Rows of the sheet: soda cans, tins, boxes and bags, bottles, then posters and covers. */
const CANS = [
  label('ZINGO', '#d7263d', '#ffffff', '#d7263d', 'fizz'),
  label('KELPIE', '#0b6e8f', '#ffe066', '#0b3d4f', 'wave'),
  label('LIMELO', '#5aa62b', '#f4ffd6', '#2d5c10', 'sun'),
  label('NIGHTJAR', '#17151f', '#b14cff', '#ffffff', 'moon'),
  label('ORANJ', '#f07c12', '#fff2d9', '#b34700', 'sun'),
  label('POLAR 9', '#dfeaf2', '#1f5fae', '#ffffff', 'star'),
  label('GRAPELET', '#6a2c91', '#f4d9ff', '#4b1b6b', 'fizz'),
  label('GINGR', '#b9812e', '#3a2410', '#ffe9bd', 'leaf'),
];
const TINS = [
  label('BEANERY', '#1c6e5a', '#f7e7b4', '#1c4a3d', 'bean'),
  label('TOMATINO', '#c92a1e', '#f8f1dc', '#8e150c', 'leaf'),
  label('OLD GULL', '#2b5d8c', '#f3d36b', '#17324d', 'fish'),
  label('SWEETCORN', '#f1c232', '#2f6b2a', '#ffffff', 'sun'),
  label('PAWS', '#8d4b9c', '#ffd9a0', '#54245f', 'star'),
  label('SOUP No.4', '#f2ead3', '#b33a2b', '#ffffff', 'bean'),
  label('PEACHY', '#f7a072', '#fff4e3', '#a34718', 'sun'),
  label('MARINA', '#164a5b', '#e8f3ee', '#164a5b', 'fish'),
];
const BOXES = [
  label('PUFFINS', '#f4b41a', '#d7263d', '#ffffff', 'star'),
  label('HARBOR OATS', '#e9dcc0', '#28527a', '#ffffff', 'leaf'),
  label('GULL CRISPS', '#1e73be', '#ffd23f', '#143d66', 'fish'),
  label('CRUNCHLES', '#d6451b', '#ffe9b0', '#8a2508', 'sun'),
  label('MOON MINTS', '#123b4a', '#8ee3d0', '#123b4a', 'moon'),
  label('SUDSY', '#7ac4e8', '#ffffff', '#1d6a97', 'fizz'),
  label('TIDE TEA', '#3f7d4e', '#f0e6c4', '#2a5535', 'leaf'),
  label('CHOCO LOG', '#4a2614', '#f0a541', '#38190b', 'bean'),
];
const BOTTLES = [
  label('BAY WATER', '#cfe9f7', '#2f7fb8', '#ffffff', 'wave'),
  label('SUNPRESS', '#f79d1e', '#fff6de', '#c4560a', 'sun'),
  label('MILKMOON', '#f6f6f1', '#3d6fb0', '#ffffff', 'moon'),
  label('ROOTWELL', '#5b2d16', '#f2d9a5', '#4a210c', 'leaf'),
  label('GREENMILE', '#4c8c3f', '#e6f5cf', '#2c5a22', 'leaf'),
  label('HOT GULL', '#c62d1f', '#ffe15a', '#7d1409', 'fish'),
  label('ROSETTE', '#e58aa4', '#fff0f4', '#a63b5b', 'star'),
  label('BLUE BUOY', '#1d3f8f', '#cfe0ff', '#1d3f8f', 'wave'),
];
export type BrandRow = 'can' | 'tin' | 'box' | 'bottle' | 'print';
const ROW: Record<BrandRow, number> = { can: 0, tin: 1, box: 2, bottle: 3, print: 4 };
/** What is on the last row, cell by cell. */
export const PRINTS = {
  news: 0,
  waves: 1,
  target: 2,
  ammo: 3,
  fashion: 4,
  sale: 5,
  menu: 6,
  crate: 7,
} as const;

/** A cell's corner and size on the sheet, as texture coordinates. */
export function cellOf(row: BrandRow, column: number) {
  const inset = 1.5 / CELL;
  return {
    u: (column + inset) / COLUMNS,
    v: 1 - (ROW[row] + 1 - inset) / ROWS,
    w: (1 - inset * 2) / COLUMNS,
    h: (1 - inset * 2) / ROWS,
  };
}

function art(g: CanvasRenderingContext2D, kind: Label['art'], x: number, y: number, r: number) {
  g.beginPath();
  if (kind === 'fizz') {
    for (const [dx, dy, s] of [
      [-0.5, 0.3, 0.35],
      [0.2, 0.45, 0.25],
      [0.45, -0.1, 0.4],
      [-0.2, -0.45, 0.28],
    ] as const) {
      g.moveTo(x + dx * r + s * r, y + dy * r);
      g.arc(x + dx * r, y + dy * r, s * r, 0, 7);
    }
  } else if (kind === 'sun') {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2,
        s = i % 2 ? r * 0.62 : r;
      g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
    }
  } else if (kind === 'star') {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2,
        s = i % 2 ? r * 0.44 : r;
      g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
    }
  } else if (kind === 'moon') {
    g.arc(x, y, r * 0.85, 0.6, 5.2);
    g.quadraticCurveTo(x - r * 0.1, y, x + r * 0.7, y + r * 0.48);
  } else if (kind === 'wave') {
    g.moveTo(x - r, y + r * 0.6);
    g.bezierCurveTo(x - r * 0.7, y - r, x + r * 0.5, y - r, x + r * 0.55, y);
    g.bezierCurveTo(x + r * 0.2, y - r * 0.4, x - r * 0.1, y + r * 0.2, x + r, y + r * 0.6);
  } else if (kind === 'fish') {
    g.ellipse(x - r * 0.15, y, r * 0.7, r * 0.4, 0, 0, 7);
    g.moveTo(x + r * 0.4, y);
    g.lineTo(x + r, y - r * 0.45);
    g.lineTo(x + r, y + r * 0.45);
  } else if (kind === 'leaf') {
    g.moveTo(x - r * 0.8, y + r * 0.7);
    g.quadraticCurveTo(x - r * 0.9, y - r * 0.7, x + r * 0.8, y - r * 0.8);
    g.quadraticCurveTo(x + r * 0.7, y + r * 0.8, x - r * 0.8, y + r * 0.7);
  } else {
    g.ellipse(x - r * 0.3, y - r * 0.1, r * 0.55, r * 0.36, 0.6, 0, 7);
    g.ellipse(x + r * 0.35, y + r * 0.3, r * 0.5, r * 0.32, -0.5, 0, 7);
  }
  g.fill();
}
/** Words made as large as fit the width. */
function fit(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  let size = h;
  g.font = `800 ${size}px 'Jost Variable', Jost, sans-serif`;
  const wide = g.measureText(text).width;
  if (wide > w) size = Math.floor((size * w) / wide);
  g.font = `800 ${size}px 'Jost Variable', Jost, sans-serif`;
  g.fillText(text, x, y);
}
/** A label drawn on `faces` sides of a cell: twice round a can or bottle, once on a box. */
function paintLabel(g: CanvasRenderingContext2D, l: Label, x: number, y: number, faces: number) {
  g.fillStyle = l.back;
  g.fillRect(x, y, CELL, CELL);
  const w = CELL / faces;
  for (let i = 0; i < faces; i++) {
    const cx = x + w * (i + 0.5);
    g.save();
    g.beginPath();
    g.rect(x + w * i, y, w, CELL);
    g.clip();
    g.fillStyle = l.band;
    g.globalAlpha = 0.22;
    art(g, l.art, cx, y + CELL * 0.76, w * 0.62);
    g.globalAlpha = 1;
    g.beginPath();
    g.moveTo(cx - w, y + CELL * 0.42);
    g.lineTo(cx + w, y + CELL * 0.26);
    g.lineTo(cx + w, y + CELL * 0.54);
    g.lineTo(cx - w, y + CELL * 0.7);
    g.fill();
    art(g, l.art, cx, y + CELL * 0.18, w * 0.17);
    g.fillStyle = l.ink;
    g.translate(cx, y + CELL * 0.48);
    g.rotate(-0.16 * (faces > 1 ? 1.4 : 0.85));
    fit(g, l.word, 0, 0, w * 0.86, CELL * (faces > 1 ? 0.2 : 0.23));
    g.restore();
    g.fillStyle = l.band;
    fit(g, faces > 1 ? '330 ML' : 'NET 400 G', cx, y + CELL * 0.93, w * 0.5, 13);
  }
}
/** The sheet itself; painted once, when textures can be drawn. */
export function paintBrands() {
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS * CELL;
  canvas.height = ROWS * CELL;
  const g = canvas.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  [CANS, TINS, BOXES, BOTTLES].forEach((row, r) =>
    row.forEach((l, c) => paintLabel(g, l, c * CELL, r * CELL, r === 2 ? 1 : 2)),
  );
  const y = 4 * CELL;
  const panel = (index: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(index * CELL, y, CELL, CELL);
    return index * CELL;
  };
  // A newspaper.
  let x = panel(PRINTS.news, '#efeadd');
  g.fillStyle = '#1d1d1d';
  fit(g, 'BAY COURIER', x + 96, y + 22, 172, 30);
  g.fillRect(x + 10, y + 40, 172, 2);
  fit(g, 'SKIES CLEAR OVER KESTREL', x + 96, y + 56, 170, 18);
  g.fillStyle = '#7f8f9c';
  g.fillRect(x + 12, y + 72, 100, 62);
  g.fillStyle = '#c9c2b0';
  for (let i = 0; i < 9; i++) g.fillRect(x + 120, y + 74 + i * 7, 60, 3);
  for (let i = 0; i < 6; i++) g.fillRect(x + 12, y + 142 + i * 8, 168, 3);
  // A surfing magazine.
  x = panel(PRINTS.waves, '#1f9fc4');
  g.fillStyle = '#ffd34d';
  art(g, 'sun', x + 136, y + 74, 30);
  g.fillStyle = '#0d5870';
  art(g, 'wave', x + 90, y + 138, 84);
  g.fillStyle = '#ffffff';
  fit(g, 'SWELL', x + 96, y + 30, 172, 52);
  fit(g, 'THE LONG BOARD ISSUE', x + 96, y + 178, 160, 14);
  // A paper target.
  x = panel(PRINTS.target, '#f1ece0');
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i > 2 ? (i % 2 ? '#1c1c1c' : '#3a3a3a') : i % 2 ? '#f1ece0' : '#cfc8b8';
    g.beginPath();
    g.arc(x + 96, y + 96, 84 - i * 15, 0, 7);
    g.fill();
  }
  g.fillStyle = '#d7263d';
  g.beginPath();
  g.arc(x + 96, y + 96, 7, 0, 7);
  g.fill();
  g.fillStyle = '#ffffff';
  for (const [dx, dy] of [
    [6, -14],
    [-13, 3],
    [17, 10],
    [-3, 21],
  ])
    g.fillRect(x + 94 + dx!, y + 94 + dy!, 5, 5);
  // An ammunition box.
  x = panel(PRINTS.ammo, '#2f3a24');
  g.fillStyle = '#e0a526';
  g.fillRect(x, y + 26, CELL, 74);
  g.fillStyle = '#1d2415';
  fit(g, 'IRONWELL', x + 96, y + 52, 170, 42);
  fit(g, '50 CARTRIDGES', x + 96, y + 84, 150, 17);
  for (let i = 0; i < 5; i++) {
    g.fillStyle = '#c98f3a';
    g.fillRect(x + 36 + i * 26, y + 130, 14, 44);
    g.fillStyle = '#b4602c';
    g.beginPath();
    g.ellipse(x + 43 + i * 26, y + 130, 7, 16, 0, Math.PI, 0);
    g.fill();
  }
  // A fashion poster: a coat in three shapes against a low sun.
  x = panel(PRINTS.fashion, '#e9c7a6');
  g.fillStyle = '#d9713f';
  g.beginPath();
  g.arc(x + 118, y + 70, 42, 0, 7);
  g.fill();
  g.fillStyle = '#26282e';
  g.beginPath();
  g.moveTo(x + 74, y + 58);
  g.lineTo(x + 104, y + 58);
  g.lineTo(x + 128, y + 192);
  g.lineTo(x + 48, y + 192);
  g.fill();
  g.beginPath();
  g.arc(x + 89, y + 42, 14, 0, 7);
  g.fill();
  g.fillStyle = '#26282e';
  fit(g, 'AUTUMN', x + 96, y + 20, 160, 22);
  // Sale.
  x = panel(PRINTS.sale, '#c81f35');
  g.fillStyle = '#ffffff';
  fit(g, 'NEW IN', x + 96, y + 74, 160, 58);
  fit(g, 'THIS WEEK', x + 96, y + 128, 140, 26);
  // A menu board.
  x = panel(PRINTS.menu, '#22312b');
  g.fillStyle = '#f5e9c9';
  fit(g, 'HOT & FRESH', x + 96, y + 26, 160, 28);
  g.font = "600 15px 'Jost Variable', Jost, sans-serif";
  for (const [i, [dish, cost]] of (
    [
      ['Coffee', '$2'],
      ['Slush', '$3'],
      ['Hot dog', '$4'],
      ['Doughnut', '$2'],
      ['Soup', '$5'],
    ] as const
  ).entries()) {
    g.textAlign = 'left';
    g.fillText(dish, x + 22, y + 62 + i * 25);
    g.textAlign = 'right';
    g.fillText(cost, x + 170, y + 62 + i * 25);
  }
  g.textAlign = 'center';
  // A stencilled crate side.
  x = panel(PRINTS.crate, '#5d6340');
  g.fillStyle = '#4c5133';
  for (let i = 1; i < 4; i++) g.fillRect(x, y + i * 48 - 2, CELL, 4);
  g.fillStyle = '#d9d3a8';
  fit(g, 'LOT 47', x + 96, y + 72, 130, 38);
  fit(g, 'HANDLE WITH CARE', x + 96, y + 120, 160, 18);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
