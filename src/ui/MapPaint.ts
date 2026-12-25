import type { City } from '../world/City.js';
import { FAIR } from '../../shared/fair.js';
import { AIRPORT, SEA_LEVEL } from '../../shared/airport.js';
import type { Plan } from '../world/fair/Grounds.js';
import { NORTH_GATE } from '../world/fair/OldTown.js';
import { ROADS } from '../core/config.js';
import { landColor, patches } from '../world/Land.js';
import { SNOW_LINE, VILLAGES, WORLD, terrainHeight } from '../world/Terrain.js';

/** Meters of world to a pixel of the painted land. */
const CELL = 8;
/** What lies beyond the painted land: deep water, and the haze at the edge of the map. */
export const BEYOND = '#16394a';
const DEEP = [22, 57, 74],
  SHALLOW = [74, 134, 142],
  SAND = [196, 180, 142];
/** Towns: the tone the built-up blocks sit on. */
const PAVED = [104, 116, 112];
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The land under the map, painted once: every kind of country fading into the next, relief
 * lit from the north-west with a contour every 50 m, woods where the trees really stand,
 * the sea deepening from its beaches, and the edge of the world lost in haze.
 */
export function paintLand(canvas: HTMLCanvasElement, city: City) {
  const cols = Math.ceil((WORLD.maxX - WORLD.minX) / CELL),
    rows = Math.ceil((WORLD.maxZ - WORLD.minZ) / CELL);
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(cols, rows);
  const woods = woodland(city, cols, rows);
  // Heights at the terrain's own corners, smoothed between them so no triangles show.
  const step = WORLD.step / CELL,
    gw = Math.ceil(cols / step) + 3,
    gh = Math.ceil(rows / step) + 3;
  const heights = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++)
      heights[j * gw + i] = terrainHeight(WORLD.minX + i * WORLD.step, WORLD.minZ + j * WORLD.step);
  const field = new Float32Array((cols + 1) * (rows + 1));
  for (let pz = 0; pz <= rows; pz++)
    for (let px = 0; px <= cols; px++) {
      const gx = (px + 0.5) / step,
        gz = (pz + 0.5) / step;
      const i = Math.min(gw - 2, Math.floor(gx)),
        j = Math.min(gh - 2, Math.floor(gz));
      const u = gx - i,
        v = gz - j;
      const k = j * gw + i;
      field[pz * (cols + 1) + px] =
        (heights[k]! * (1 - u) + heights[k + 1]! * u) * (1 - v) +
        (heights[k + gw]! * (1 - u) + heights[k + gw + 1]! * u) * v;
    }
  const at = (px: number, pz: number) =>
    field[Math.min(rows, Math.max(0, pz)) * (cols + 1) + Math.min(cols, Math.max(0, px))]!;
  const color = [0, 0, 0];
  for (let pz = 0; pz < rows; pz++)
    for (let px = 0; px < cols; px++) {
      const x = WORLD.minX + (px + 0.5) * CELL,
        z = WORLD.minZ + (pz + 0.5) * CELL;
      const y = at(px, pz);
      const k = (pz * cols + px) * 4;
      // Slopes over 32 m: fine enough for every hill, too broad for the mesh to show.
      const east = (at(px + 2, pz) - at(px - 2, pz)) / (CELL * 4),
        south = (at(px, pz + 2) - at(px, pz - 2)) / (CELL * 4);
      if (y < SEA_LEVEL) {
        const depth = SEA_LEVEL - y;
        const t = Math.pow(smooth(0, 6.5, depth), 0.7);
        const swell = (patches(x / 260, z / 90) - 0.5) * 7;
        for (let c = 0; c < 3; c++)
          color[c] = SHALLOW[c]! + (DEEP[c]! - SHALLOW[c]!) * t + swell * (1 - t);
      } else {
        landColor(x, z, color);
        // Meadow and scrub, field to field.
        const mottle = 0.93 + patches(x / 130, z / 130) * 0.14;
        const dark = woods[pz * cols + px]!;
        const town = 1 - smooth(600, 700, Math.max(Math.abs(x), Math.abs(z)));
        const beach = x < -560 ? 1 - smooth(0.2, 2.4, y - SEA_LEVEL) : 0;
        const steep = smooth(0.35, 0.95, Math.hypot(east, south));
        const light =
          1 + Math.max(-0.42, Math.min(0.32, (east + south) * 0.62)) + smooth(60, 330, y) * 0.06;
        const snow = smooth(SNOW_LINE - 45, SNOW_LINE + 55, y) * (1 - steep * 0.55);
        const level = y / 50;
        const slope = Math.max(0.02, Math.hypot(east, south));
        // A contour is as wide on the page wherever it runs.
        const off = Math.abs(level - Math.round(level)) * 50;
        const contour = y > 20 ? (1 - smooth(0, slope * CELL * 1.1, off)) * 0.11 : 0;
        for (let c = 0; c < 3; c++) {
          let v = color[c]! * mottle;
          v += ([58, 92, 66][c]! - v) * dark * 0.62;
          v += ([132, 126, 118][c]! - v) * steep * 0.55;
          v += (SAND[c]! - v) * beach;
          v += (PAVED[c]! - v) * town * 0.85;
          v *= light * (1 - contour);
          v += ([236, 242, 247][c]! * (0.62 + light * 0.38) - v) * snow;
          color[c] = v;
        }
      }
      // Inland, the last of the country goes into haze rather than stopping at a line.
      const edge = Math.min(WORLD.maxX - x, z - WORLD.minZ, WORLD.maxZ - z, x - WORLD.minX);
      const haze = 1 - smooth(0, 260, edge);
      for (let c = 0; c < 3; c++)
        image.data[k + c] = Math.max(0, Math.min(255, color[c]! + (DEEP[c]! - color[c]!) * haze));
      image.data[k + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
}
/** How wooded each pixel is, from the trees that stand there: 0 open ground to 1 forest. */
function woodland(city: City, cols: number, rows: number) {
  let field = new Float32Array(cols * rows);
  const weight = { broadleaf: 1, conifer: 0.9, palm: 0.35, shrub: 0.12, cactus: 0 } as const;
  for (const [species, list] of city.vegetation.placements) {
    const share = weight[species as keyof typeof weight] ?? 0;
    if (!share) continue;
    for (const p of list) {
      const i = Math.floor((p.x - WORLD.minX) / CELL),
        j = Math.floor((p.z - WORLD.minZ) / CELL);
      if (i >= 0 && j >= 0 && i < cols && j < rows) field[j * cols + i]! += share * p.scale;
    }
  }
  // Crowns spread and overlap: two soft passes each way.
  for (let pass = 0; pass < 2; pass++)
    for (const [stride, limit] of [
      [1, cols],
      [cols, rows],
    ] as const) {
      const next = new Float32Array(field.length);
      for (let k = 0; k < field.length; k++) {
        const place = stride === 1 ? k % cols : Math.floor(k / cols);
        let sum = 0;
        for (let d = -2; d <= 2; d++)
          if (place + d >= 0 && place + d < limit) sum += field[k + d * stride]!;
        next[k] = sum / 5;
      }
      field = next;
    }
  return field.map((v) => 1 - Math.exp(-v * 9));
}

/** The town's plan, drawn into a picture once and laid over the land at any zoom. */
export function drawPlan(ctx: CanvasRenderingContext2D, city: City, zoom: number) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const line = (points: readonly { x: number; z: number }[]) => {
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
  };
  // Every road twice: a dark casing first, so that crossings join instead of overlapping.
  const roads = [
    ...city.raceTracks.map((road) => ({ road, width: 9, color: '#a88f69' })),
    ...city.countryRoads.map((road) => ({ road, width: 12, color: '#ded3b4' })),
  ];
  const wide = (width: number) => Math.max(width, 2.6 / zoom);
  ctx.strokeStyle = '#33403d99';
  for (const { road, width } of roads) {
    line(road);
    ctx.lineWidth = wide(width) + Math.max(3, 1.4 / zoom);
    ctx.stroke();
  }
  for (const { road, width, color } of roads) {
    line(road);
    ctx.strokeStyle = color;
    ctx.lineWidth = wide(width);
    ctx.stroke();
  }
  const { runway, taxiway, apron, links } = AIRPORT;
  ctx.fillStyle = '#9aa5a0';
  ctx.fillRect(apron.minX, apron.minZ, apron.maxX - apron.minX, apron.maxZ - apron.minZ);
  ctx.fillStyle = '#7f8b8a';
  for (const z of links) ctx.fillRect(runway.x + 20, z - 9, taxiway.x - runway.x - 20, 18);
  for (const { x, width, fromZ, toZ } of [taxiway, runway]) {
    ctx.fillStyle = width > 30 ? '#4a5657' : '#7f8b8a';
    ctx.fillRect(x - width / 2, fromZ, width, toZ - fromZ);
  }
  if (zoom > 0.25) {
    ctx.strokeStyle = '#e9eeea';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([30, 22]);
    line([
      { x: runway.x, z: runway.fromZ + 40 },
      { x: runway.x, z: runway.toZ - 40 },
    ]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Downtown: streets are what is left between the blocks.
  ctx.fillStyle = '#d9d3bf';
  for (const road of ROADS) {
    ctx.fillRect(-620, road - 9, 1240, 18);
    ctx.fillRect(road - 9, -620, 18, 1240);
  }
  ctx.fillStyle = '#d6c79f';
  ctx.beginPath();
  ctx.roundRect(-642, -625, 24, 1250, 8);
  ctx.fill();
  const near = zoom > 0.16;
  for (const block of city.blocks) {
    ctx.fillStyle = block.park ? '#7fa072' : '#8d9a96';
    ctx.beginPath();
    ctx.roundRect(block.x - 57, block.z - 57, 114, 114, 5);
    ctx.fill();
  }
  if (near)
    for (const building of city.buildings) {
      const { x, z, width, depth, height } = building;
      const left = x - width / 2,
        top = z - depth / 2;
      const throwOff = Math.min(9, 1.5 + height * 0.09);
      // Shadow away from the same north-west light as the hills, longer for a taller one.
      ctx.fillStyle = '#26333640';
      ctx.fillRect(left + throwOff, top + throwOff, width, depth);
    }
  for (const building of city.buildings) {
    const { x, z, width, depth, height } = building;
    const tone = Math.round(92 + Math.min(1, height / 90) * 74);
    ctx.fillStyle = `rgb(${tone - 14} ${tone} ${tone + 2})`;
    ctx.fillRect(x - width / 2, z - depth / 2, width, depth);
  }
  if (city.fair) lanternCity(ctx, city.fair.plan, zoom);
  for (const village of VILLAGES) {
    ctx.strokeStyle = '#8a4f86aa';
    ctx.lineWidth = 1.6 / zoom;
    ctx.setLineDash([7 / zoom, 5 / zoom]);
    ctx.beginPath();
    ctx.arc(village.x, village.z, 135, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
/** The walled city of the fair: its walls and gates, the canal, the gardens and every roof. */
function lanternCity(ctx: CanvasRenderingContext2D, plan: readonly Plan[], zoom: number) {
  const { x, z, west, east, north, south, gate } = FAIR;
  ctx.fillStyle = '#cfc5ae';
  ctx.fillRect(x + west, z + north, east - west, south - north);
  if (zoom > 0.16)
    for (const { x: cx, z: cz, w, d, kind } of plan) {
      ctx.fillStyle = kind === 'water' ? '#4a8f92' : kind === 'lawn' ? '#7fa072' : '#a8503c';
      ctx.fillRect(cx - w / 2, cz - d / 2, w, d);
    }
  ctx.strokeStyle = '#6f3a30';
  ctx.lineWidth = Math.max(4, 2.2 / zoom);
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(x + west, gate.z + gate.half);
  ctx.lineTo(x + west, z + south);
  ctx.lineTo(x + east, z + south);
  ctx.lineTo(x + east, z + north);
  ctx.lineTo(x + NORTH_GATE.x + NORTH_GATE.half, z + north);
  ctx.moveTo(x + NORTH_GATE.x - NORTH_GATE.half, z + north);
  ctx.lineTo(x + west, z + north);
  ctx.lineTo(x + west, gate.z - gate.half);
  ctx.stroke();
}
