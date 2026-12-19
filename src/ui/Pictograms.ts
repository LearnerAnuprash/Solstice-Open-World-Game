/**
 * Small drawn icons for the map, its legend and the shop signs: a cross for the hospital,
 * a bowl and chopsticks for a noodle bar, scissors for a barber. Each is drawn in one color
 * inside a square of `size` pixels centered on (x, y), so it reads on any badge.
 */
export type PictogramName =
  | 'you'
  | 'marker'
  | 'job'
  | 'crew'
  | 'player'
  | 'hospital'
  | 'bank'
  | 'police'
  | 'school'
  | 'store'
  | 'gunshop'
  | 'clothes'
  | 'lab'
  | 'safehouse'
  | 'village'
  | 'noodles'
  | 'pharmacy'
  | 'barber'
  | 'laundromat'
  | 'taqueria'
  | 'coffee'
  | 'books'
  | 'hardware'
  | 'motel'
  | 'club'
  | 'arcade'
  | 'surf'
  | 'boutique'
  | 'ladder'
  | 'stairs'
  | 'peak';

type Pen = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

/** Each icon is drawn in a unit square from -1 to 1, y down. */
const DRAW: Record<PictogramName, (c: Pen) => void> = {
  you(c) {
    c.beginPath();
    c.moveTo(0, -0.9);
    c.lineTo(0.65, 0.75);
    c.lineTo(0, 0.4);
    c.lineTo(-0.65, 0.75);
    c.closePath();
    c.fill();
  },
  marker(c) {
    c.fillRect(-0.55, -0.85, 0.16, 1.7);
    c.beginPath();
    c.moveTo(-0.4, -0.85);
    c.lineTo(0.7, -0.5);
    c.lineTo(-0.4, -0.12);
    c.closePath();
    c.fill();
  },
  job(c) {
    c.fillRect(-0.15, -0.85, 0.3, 1.1);
    c.beginPath();
    c.arc(0, 0.62, 0.18, 0, TAU);
    c.fill();
  },
  crew(c) {
    star(c, 0.95, 0.4);
  },
  player(c) {
    c.beginPath();
    c.arc(0, -0.5, 0.32, 0, TAU);
    c.fill();
    c.beginPath();
    c.moveTo(-0.62, 0.85);
    c.quadraticCurveTo(-0.6, -0.05, 0, -0.05);
    c.quadraticCurveTo(0.6, -0.05, 0.62, 0.85);
    c.closePath();
    c.fill();
  },
  hospital(c) {
    c.fillRect(-0.24, -0.8, 0.48, 1.6);
    c.fillRect(-0.8, -0.24, 1.6, 0.48);
  },
  bank(c) {
    c.beginPath();
    c.moveTo(-0.9, -0.38);
    c.lineTo(0, -0.9);
    c.lineTo(0.9, -0.38);
    c.closePath();
    c.fill();
    for (const x of [-0.6, -0.2, 0.2, 0.6]) c.fillRect(x - 0.09, -0.28, 0.18, 0.86);
    c.fillRect(-0.92, 0.62, 1.84, 0.24);
  },
  police(c) {
    c.beginPath();
    c.moveTo(0, -0.92);
    c.lineTo(0.78, -0.62);
    c.quadraticCurveTo(0.78, 0.5, 0, 0.92);
    c.quadraticCurveTo(-0.78, 0.5, -0.78, -0.62);
    c.closePath();
    c.fill();
    knockout(c, () => star(c, 0.42, 0.18, 0, -0.02));
  },
  school(c) {
    c.beginPath();
    c.moveTo(0, -0.7);
    c.lineTo(0.95, -0.25);
    c.lineTo(0, 0.2);
    c.lineTo(-0.95, -0.25);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(-0.55, 0);
    c.lineTo(-0.55, 0.45);
    c.quadraticCurveTo(0, 0.8, 0.55, 0.45);
    c.lineTo(0.55, 0);
    c.lineTo(0, 0.26);
    c.closePath();
    c.fill();
    c.lineWidth = 0.1;
    c.beginPath();
    c.moveTo(0.85, -0.2);
    c.lineTo(0.85, 0.55);
    c.stroke();
  },
  store(c) {
    c.beginPath();
    c.moveTo(-0.7, -0.3);
    c.lineTo(0.7, -0.3);
    c.lineTo(0.58, 0.85);
    c.lineTo(-0.58, 0.85);
    c.closePath();
    c.fill();
    c.lineWidth = 0.16;
    c.beginPath();
    c.arc(0, -0.3, 0.38, Math.PI, 0);
    c.stroke();
  },
  gunshop(c) {
    c.lineWidth = 0.16;
    c.beginPath();
    c.arc(0, 0, 0.58, 0, TAU);
    c.stroke();
    for (const [x, y] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ]) {
      c.beginPath();
      c.moveTo(x * 0.95, y * 0.95);
      c.lineTo(x * 0.3, y * 0.3);
      c.stroke();
    }
    c.beginPath();
    c.arc(0, 0, 0.12, 0, TAU);
    c.fill();
  },
  clothes(c) {
    c.beginPath();
    c.moveTo(-0.3, -0.8);
    c.quadraticCurveTo(0, -0.55, 0.3, -0.8);
    c.lineTo(0.92, -0.45);
    c.lineTo(0.66, 0.02);
    c.lineTo(0.45, -0.08);
    c.lineTo(0.45, 0.85);
    c.lineTo(-0.45, 0.85);
    c.lineTo(-0.45, -0.08);
    c.lineTo(-0.66, 0.02);
    c.lineTo(-0.92, -0.45);
    c.closePath();
    c.fill();
  },
  lab(c) {
    c.beginPath();
    c.moveTo(-0.22, -0.85);
    c.lineTo(0.22, -0.85);
    c.lineTo(0.22, -0.25);
    c.lineTo(0.75, 0.7);
    c.quadraticCurveTo(0.8, 0.88, 0.6, 0.88);
    c.lineTo(-0.6, 0.88);
    c.quadraticCurveTo(-0.8, 0.88, -0.75, 0.7);
    c.lineTo(-0.22, -0.25);
    c.closePath();
    c.fill();
    knockout(c, () => {
      c.beginPath();
      c.arc(0.1, 0.5, 0.13, 0, TAU);
      c.arc(-0.25, 0.62, 0.08, 0, TAU);
      c.fill();
    });
  },
  safehouse(c) {
    c.beginPath();
    c.moveTo(0, -0.9);
    c.lineTo(0.92, -0.05);
    c.lineTo(0.68, -0.05);
    c.lineTo(0.68, 0.85);
    c.lineTo(-0.68, 0.85);
    c.lineTo(-0.68, -0.05);
    c.lineTo(-0.92, -0.05);
    c.closePath();
    c.fill();
    knockout(c, () => c.fillRect(-0.18, 0.3, 0.36, 0.56));
  },
  village(c) {
    c.lineWidth = 0.17;
    c.lineCap = 'round';
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(-0.75 * s, -0.75);
      c.lineTo(0.55 * s, 0.55);
      c.stroke();
      c.beginPath();
      c.moveTo(0.25 * s, 0.75);
      c.lineTo(0.75 * s, 0.25);
      c.stroke();
    }
  },
  noodles(c) {
    c.beginPath();
    c.moveTo(-0.9, -0.05);
    c.lineTo(0.9, -0.05);
    c.quadraticCurveTo(0.85, 0.75, 0, 0.78);
    c.quadraticCurveTo(-0.85, 0.75, -0.9, -0.05);
    c.fill();
    c.fillRect(-0.32, 0.72, 0.64, 0.14);
    c.lineWidth = 0.11;
    c.lineCap = 'round';
    for (const x of [0.05, 0.3]) {
      c.beginPath();
      c.moveTo(x - 0.15, -0.2);
      c.lineTo(x + 0.45, -0.92);
      c.stroke();
    }
    c.lineWidth = 0.09;
    c.beginPath();
    c.moveTo(-0.55, -0.15);
    c.bezierCurveTo(-0.5, -0.5, -0.25, -0.5, -0.25, -0.15);
    c.stroke();
  },
  pharmacy(c) {
    c.save();
    c.rotate(-Math.PI / 4);
    roundRect(c, -0.36, -0.9, 0.72, 1.8, 0.36);
    c.fill();
    knockout(c, () => {
      roundRect(c, -0.24, -0.78, 0.48, 0.74, 0.24);
      c.fill();
    });
    c.restore();
  },
  barber(c) {
    c.lineWidth = 0.15;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.arc(0.42 * s, 0.55, 0.26, 0, TAU);
      c.stroke();
      c.beginPath();
      c.moveTo(0.3 * s, 0.32);
      c.lineTo(-0.38 * s, -0.9);
      c.lineTo(-0.12 * s, -0.88);
      c.lineTo(0.12 * s, 0.3);
      c.closePath();
      c.fill();
    }
  },
  laundromat(c) {
    roundRect(c, -0.78, -0.88, 1.56, 1.76, 0.2);
    c.fill();
    knockout(c, () => {
      c.beginPath();
      c.arc(0, 0.12, 0.5, 0, TAU);
      c.fill();
      c.fillRect(-0.62, -0.72, 0.3, 0.14);
    });
    c.beginPath();
    c.arc(0, 0.12, 0.3, 0.2, Math.PI - 0.2);
    c.fill();
  },
  taqueria(c) {
    c.beginPath();
    c.arc(0, 0.35, 0.92, Math.PI, 0);
    c.closePath();
    c.fill();
    knockout(c, () => {
      c.beginPath();
      c.arc(0, 0.35, 0.68, Math.PI, 0);
      c.closePath();
      c.fill();
    });
    for (const [x, r] of [
      [-0.38, 0.2],
      [0, 0.26],
      [0.38, 0.2],
    ]) {
      c.beginPath();
      c.arc(x, 0.15, r, Math.PI, 0);
      c.fill();
    }
  },
  coffee(c) {
    c.beginPath();
    c.moveTo(-0.75, -0.15);
    c.lineTo(0.5, -0.15);
    c.lineTo(0.42, 0.65);
    c.quadraticCurveTo(-0.12, 0.85, -0.67, 0.65);
    c.closePath();
    c.fill();
    c.lineWidth = 0.14;
    c.beginPath();
    c.arc(0.58, 0.2, 0.24, -Math.PI / 2, Math.PI / 2);
    c.stroke();
    c.lineWidth = 0.1;
    c.lineCap = 'round';
    for (const x of [-0.4, -0.1, 0.2]) {
      c.beginPath();
      c.moveTo(x, -0.35);
      c.bezierCurveTo(x - 0.15, -0.55, x + 0.15, -0.7, x, -0.92);
      c.stroke();
    }
  },
  books(c) {
    c.beginPath();
    c.moveTo(0, -0.55);
    c.quadraticCurveTo(-0.45, -0.85, -0.95, -0.7);
    c.lineTo(-0.95, 0.65);
    c.quadraticCurveTo(-0.45, 0.5, 0, 0.8);
    c.quadraticCurveTo(0.45, 0.5, 0.95, 0.65);
    c.lineTo(0.95, -0.7);
    c.quadraticCurveTo(0.45, -0.85, 0, -0.55);
    c.closePath();
    c.fill();
    knockout(c, () => c.fillRect(-0.04, -0.5, 0.08, 1.2));
  },
  hardware(c) {
    c.save();
    c.rotate(-Math.PI / 4);
    c.fillRect(-0.12, -0.35, 0.24, 1.25);
    roundRect(c, -0.6, -0.85, 1.2, 0.5, 0.08);
    c.fill();
    c.restore();
  },
  motel(c) {
    c.fillRect(-0.9, -0.65, 0.18, 1.4);
    c.fillRect(-0.9, 0.1, 1.8, 0.42);
    c.fillRect(0.72, 0.1, 0.18, 0.65);
    roundRect(c, -0.65, -0.22, 0.55, 0.3, 0.12);
    c.fill();
    roundRect(c, 0, -0.18, 0.9, 0.26, 0.08);
    c.fill();
  },
  club(c) {
    c.beginPath();
    c.ellipse(-0.42, 0.55, 0.32, 0.24, -0.4, 0, TAU);
    c.ellipse(0.5, 0.35, 0.32, 0.24, -0.4, 0, TAU);
    c.fill();
    c.fillRect(-0.18, -0.75, 0.15, 1.3);
    c.fillRect(0.74, -0.95, 0.15, 1.3);
    c.beginPath();
    c.moveTo(-0.18, -0.75);
    c.lineTo(0.89, -0.95);
    c.lineTo(0.89, -0.62);
    c.lineTo(-0.18, -0.42);
    c.closePath();
    c.fill();
  },
  arcade(c) {
    roundRect(c, -0.85, 0.3, 1.7, 0.55, 0.14);
    c.fill();
    c.fillRect(-0.08, -0.4, 0.16, 0.75);
    c.beginPath();
    c.arc(0, -0.55, 0.3, 0, TAU);
    c.fill();
    knockout(c, () => {
      c.beginPath();
      c.arc(0.48, 0.57, 0.12, 0, TAU);
      c.fill();
    });
  },
  surf(c) {
    c.save();
    c.rotate(Math.PI / 5);
    c.beginPath();
    c.ellipse(0, 0, 0.34, 0.98, 0, 0, TAU);
    c.fill();
    knockout(c, () => c.fillRect(-0.03, -0.8, 0.06, 1.6));
    c.restore();
  },
  boutique(c) {
    c.lineWidth = 0.12;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(0, -0.66, 0.2, Math.PI, Math.PI * 2.4);
    c.stroke();
    c.beginPath();
    c.moveTo(0, -0.38);
    c.lineTo(0.92, 0.35);
    c.lineTo(-0.92, 0.35);
    c.closePath();
    c.stroke();
    c.beginPath();
    c.moveTo(-0.5, 0.35);
    c.lineTo(-0.7, 0.9);
    c.lineTo(0.7, 0.9);
    c.lineTo(0.5, 0.35);
    c.closePath();
    c.fill();
  },
  ladder(c) {
    c.fillRect(-0.55, -0.95, 0.16, 1.9);
    c.fillRect(0.39, -0.95, 0.16, 1.9);
    for (let y = -0.65; y < 0.9; y += 0.42) c.fillRect(-0.5, y, 1, 0.12);
  },
  stairs(c) {
    c.beginPath();
    c.moveTo(-0.9, 0.85);
    c.lineTo(-0.9, 0.4);
    c.lineTo(-0.3, 0.4);
    c.lineTo(-0.3, -0.1);
    c.lineTo(0.3, -0.1);
    c.lineTo(0.3, -0.6);
    c.lineTo(0.9, -0.6);
    c.lineTo(0.9, 0.85);
    c.closePath();
    c.fill();
  },
  peak(c) {
    c.beginPath();
    c.moveTo(-0.95, 0.75);
    c.lineTo(-0.2, -0.75);
    c.lineTo(0.2, -0.1);
    c.lineTo(0.45, -0.45);
    c.lineTo(0.95, 0.75);
    c.closePath();
    c.fill();
  },
};

function star(c: Pen, outer: number, inner: number, x = 0, y = 0) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? inner : outer,
      a = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = x + Math.cos(a) * r,
      py = y + Math.sin(a) * r;
    if (i) c.lineTo(px, py);
    else c.moveTo(px, py);
  }
  c.closePath();
  c.fill();
}
function roundRect(c: Pen, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
/** Cut a shape out of what is drawn so far, so the badge shows through. */
function knockout(c: Pen, draw: () => void) {
  c.save();
  c.globalCompositeOperation = 'destination-out';
  draw();
  c.restore();
}

/**
 * Draw an icon. It is drawn on a layer of its own first, so that the holes cut in it show
 * whatever is underneath, and at the canvas's own pixel density, so it stays crisp.
 */
export function drawPictogram(
  ctx: CanvasRenderingContext2D,
  name: PictogramName,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  const density = Math.max(1, Math.abs(ctx.getTransform?.().a ?? 1));
  const s = Math.max(4, Math.ceil(size * density));
  const layer = scratch(s);
  const c = layer.getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, s + 2, s + 2);
  c.setTransform(s / 2, 0, 0, s / 2, s / 2, s / 2);
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = c.strokeStyle = color;
  c.lineCap = 'butt';
  c.lineJoin = 'miter';
  DRAW[name](c);
  ctx.drawImage(layer, 0, 0, s, s, x - size / 2, y - size / 2, size, size);
}
let pad: HTMLCanvasElement | null = null;
function scratch(size: number) {
  if (!pad) pad = document.createElement('canvas');
  if (pad.width < size || pad.height < size) pad.width = pad.height = Math.max(size, 64);
  return pad;
}
