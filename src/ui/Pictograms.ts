/**
 * Small drawn icons for the map, its legend and the venue signs: a cross for the hospital,
 * a slice for the pizzeria, a cabin for the one in the meadows. Each is drawn in one color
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
  | 'pizza'
  | 'gunshop'
  | 'clothes'
  | 'lab'
  | 'safehouse'
  | 'village'
  | 'peak'
  | 'airport'
  | 'fair'
  | 'cabin'
  | 'lookout'
  | 'swords'
  | 'flag'
  | 'bow'
  | 'skull'
  | 'plane'
  | 'truck'
  | 'flask';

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
  /** Two blades crossed. */
  swords(c) {
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      c.rotate(-Math.PI / 4);
      c.beginPath();
      c.moveTo(0, -1.12);
      c.lineTo(0.12, -0.9);
      c.lineTo(0.12, 0.38);
      c.lineTo(-0.12, 0.38);
      c.lineTo(-0.12, -0.9);
      c.closePath();
      c.fill();
      c.fillRect(-0.36, 0.42, 0.72, 0.15);
      c.fillRect(-0.09, 0.6, 0.18, 0.36);
      c.restore();
    }
  },
  /** A checkered flag. */
  flag(c) {
    c.fillRect(-0.75, -0.85, 0.14, 1.7);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++)
        if ((i + j) % 2 === 0) c.fillRect(-0.58 + i * 0.36, -0.8 + j * 0.32, 0.36, 0.32);
    c.fillRect(-0.58, -0.84, 1.44, 0.07);
    c.fillRect(-0.58, 0.14, 1.44, 0.07);
    c.fillRect(0.8, -0.84, 0.07, 1.05);
  },
  bow(c) {
    c.lineWidth = 0.17;
    c.beginPath();
    c.arc(-0.35, 0, 0.85, -Math.PI * 0.42, Math.PI * 0.42);
    c.closePath();
    c.stroke();
    c.beginPath();
    c.moveTo(-0.85, 0);
    c.lineTo(0.9, 0);
    c.moveTo(0.6, -0.25);
    c.lineTo(0.92, 0);
    c.lineTo(0.6, 0.25);
    c.stroke();
  },
  skull(c) {
    c.beginPath();
    c.arc(0, -0.18, 0.66, Math.PI * 0.86, Math.PI * 0.14);
    c.lineTo(0.38, 0.8);
    c.lineTo(-0.38, 0.8);
    c.closePath();
    c.arc(-0.26, -0.1, 0.19, 0, TAU, true);
    c.arc(0.26, -0.1, 0.19, 0, TAU, true);
    c.fill('evenodd');
  },
  plane(c) {
    c.beginPath();
    c.moveTo(0, -0.95);
    c.lineTo(0.14, -0.6);
    c.lineTo(0.14, -0.2);
    c.lineTo(0.95, 0.28);
    c.lineTo(0.95, 0.46);
    c.lineTo(0.14, 0.22);
    c.lineTo(0.1, 0.62);
    c.lineTo(0.36, 0.84);
    c.lineTo(0.36, 0.95);
    c.lineTo(-0.36, 0.95);
    c.lineTo(-0.36, 0.84);
    c.lineTo(-0.1, 0.62);
    c.lineTo(-0.14, 0.22);
    c.lineTo(-0.95, 0.46);
    c.lineTo(-0.95, 0.28);
    c.lineTo(-0.14, -0.2);
    c.lineTo(-0.14, -0.6);
    c.closePath();
    c.fill();
  },
  truck(c) {
    c.fillRect(-0.95, -0.5, 1.2, 0.85);
    c.beginPath();
    c.moveTo(0.32, -0.2);
    c.lineTo(0.68, -0.2);
    c.lineTo(0.95, 0.08);
    c.lineTo(0.95, 0.35);
    c.lineTo(0.32, 0.35);
    c.closePath();
    c.fill();
    for (const x of [-0.55, 0.6]) {
      c.beginPath();
      c.arc(x, 0.45, 0.2, 0, TAU);
      c.fill();
    }
  },
  flask(c) {
    c.fillRect(-0.3, -0.92, 0.6, 0.14);
    c.beginPath();
    c.moveTo(-0.2, -0.78);
    c.lineTo(0.2, -0.78);
    c.lineTo(0.2, -0.2);
    c.lineTo(0.75, 0.75);
    c.quadraticCurveTo(0.78, 0.92, 0.6, 0.92);
    c.lineTo(-0.6, 0.92);
    c.quadraticCurveTo(-0.78, 0.92, -0.75, 0.75);
    c.lineTo(-0.2, -0.2);
    c.closePath();
    c.fill();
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
  /** An airliner from above, climbing to the right. */
  airport(c) {
    c.save();
    c.rotate(Math.PI / 4);
    c.beginPath();
    for (const side of [1, -1]) {
      const points = [
        [0, -1],
        [0.13, -0.8],
        [0.14, -0.3],
        [0.95, 0.25],
        [0.95, 0.45],
        [0.14, 0.2],
        [0.1, 0.65],
        [0.38, 0.86],
        [0.38, 1],
        [0, 0.9],
      ];
      points.forEach(([x, y], i) => (i ? c.lineTo(x! * side, y!) : c.moveTo(x! * side, y!)));
      c.closePath();
    }
    c.fill();
    c.restore();
  },
  /** A big wheel on its stand. */
  fair(c) {
    c.lineWidth = 0.15;
    c.beginPath();
    c.arc(0, -0.15, 0.66, 0, TAU);
    c.stroke();
    c.lineWidth = 0.09;
    c.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI;
      c.moveTo(Math.cos(a) * 0.66, -0.15 + Math.sin(a) * 0.66);
      c.lineTo(-Math.cos(a) * 0.66, -0.15 - Math.sin(a) * 0.66);
    }
    c.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      c.beginPath();
      c.arc(Math.cos(a) * 0.76, -0.15 + Math.sin(a) * 0.76, 0.16, 0, TAU);
      c.fill();
    }
    c.lineWidth = 0.15;
    c.beginPath();
    c.moveTo(-0.55, 0.98);
    c.lineTo(0, -0.15);
    c.lineTo(0.55, 0.98);
    c.stroke();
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
  /** A log cabin: a pitched roof over a wall of logs. */
  /** A slice, point down, the crust along the top and three rounds of topping showing through. */
  pizza(c) {
    c.beginPath();
    c.moveTo(0, 0.92);
    c.lineTo(-0.82, -0.45);
    c.quadraticCurveTo(0, -1.02, 0.82, -0.45);
    c.closePath();
    c.fill();
    knockout(c, () => {
      c.lineWidth = 0.09;
      c.beginPath();
      c.moveTo(-0.7, -0.3);
      c.quadraticCurveTo(0, -0.78, 0.7, -0.3);
      c.stroke();
      c.beginPath();
      for (const [x, y, r] of [
        [-0.26, -0.12, 0.15],
        [0.24, -0.05, 0.13],
        [0, 0.42, 0.12],
      ]) {
        c.moveTo(x + r, y);
        c.arc(x, y, r, 0, TAU);
      }
      c.fill();
    });
  },
  cabin(c) {
    c.beginPath();
    c.moveTo(-0.95, -0.05);
    c.lineTo(0, -0.85);
    c.lineTo(0.95, -0.05);
    c.closePath();
    c.fill();
    c.fillRect(-0.72, -0.05, 1.44, 0.85);
    knockout(c, () => {
      for (const y of [0.18, 0.42]) c.fillRect(-0.72, y, 1.44, 0.07);
      c.fillRect(-0.16, 0.3, 0.32, 0.5);
    });
  },
  /** A fire lookout: a room with a hipped roof on tall braced legs. */
  lookout(c) {
    c.beginPath();
    c.moveTo(-0.7, -0.55);
    c.lineTo(0, -0.95);
    c.lineTo(0.7, -0.55);
    c.closePath();
    c.fill();
    c.fillRect(-0.5, -0.55, 1, 0.45);
    c.lineWidth = 0.13;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-0.42, -0.1);
    c.lineTo(-0.62, 0.92);
    c.moveTo(0.42, -0.1);
    c.lineTo(0.62, 0.92);
    c.moveTo(-0.5, 0.3);
    c.lineTo(0.55, 0.75);
    c.moveTo(0.5, 0.3);
    c.lineTo(-0.55, 0.75);
    c.stroke();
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
/** Cut a shape out of what is drawn so far, so the badge shows through. */
function knockout(c: Pen, draw: () => void) {
  c.save();
  c.globalCompositeOperation = 'destination-out';
  draw();
  c.restore();
}

/** Drawn icons, kept by name, pixel size and color: the maps draw the same few every frame. */
const drawn = new Map<string, HTMLCanvasElement>();
/** More than the maps ever need at once; past it the cache starts over. */
const MAX_DRAWN = 256;

/**
 * Draw an icon. It is drawn on a layer of its own first, so that the holes cut in it show
 * whatever is underneath, and at the canvas's own pixel density, so it stays crisp. Each
 * layer is kept, so an icon is only traced once per size and color.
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
  ctx.drawImage(layerFor(name, s, color), x - size / 2, y - size / 2, size, size);
}

function layerFor(name: PictogramName, s: number, color: string) {
  const key = `${name}|${s}|${color}`;
  let layer = drawn.get(key);
  if (layer) return layer;
  if (drawn.size >= MAX_DRAWN) drawn.clear();
  layer = document.createElement('canvas');
  layer.width = layer.height = s;
  const c = layer.getContext('2d');
  if (!c) return layer;
  c.setTransform(s / 2, 0, 0, s / 2, s / 2, s / 2);
  c.fillStyle = c.strokeStyle = color;
  c.lineCap = 'butt';
  c.lineJoin = 'miter';
  DRAW[name](c);
  drawn.set(key, layer);
  return layer;
}
