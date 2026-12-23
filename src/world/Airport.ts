import * as THREE from 'three';
import type { City } from './City.js';
import { AIRPORT } from '../../shared/airport.js';
import { InteriorBuilder, type Opening } from './Interiors.js';
import { addLadder } from './Ladders.js';

/**
 * Bay City International, on its island in the bay: runway and taxiways with their
 * markings and lights, the terminal (walked through from the kerb to the gates), the
 * control tower, two open hangars, helipads, the fuel farm and the fenced cargo yard.
 * Everything stands on level ground at `Y` (see `bay` in Terrain).
 */
const Y = AIRPORT.elevation;
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 24);
const DISC = new THREE.CylinderGeometry(1, 1, 1, 40);

type Mat = THREE.Material;
type Route = [number, number][];

const plain = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });
const glow = (color: number, power = 2.2) => {
  const result = plain(color, { emissive: color, emissiveIntensity: power });
  result.userData.noShadow = true;
  return result;
};

/** Seven-segment strokes of the runway numbers: which of the bars each digit uses. */
const SEGMENTS: Record<string, string> = { 1: 'bc', 3: 'abgcd', 6: 'afgedc', 8: 'abcdefg' };

class AirportBuilder {
  private readonly m: City['materials'];
  private readonly in: InteriorBuilder;
  private readonly red = plain(0xc2372e);
  private readonly white = plain(0xeef1f2, { roughness: 0.35 });
  private readonly grey = plain(0x9aa4ab, { metalness: 0.4 });
  private readonly navy = plain(0x1f3f66, { roughness: 0.4 });
  private readonly teal = plain(0x2aa39a, { roughness: 0.4 });
  private readonly rubber = plain(0x1b1d1f, { roughness: 0.95 });
  private readonly window = plain(0x1c2a35, { metalness: 0.6, roughness: 0.15 });
  private readonly lights = {
    white: glow(0xfff2cf),
    blue: glow(0x3a6bff),
    green: glow(0x3dff7a),
    red: glow(0xff3b30),
  };
  constructor(private readonly city: City) {
    this.m = city.materials;
    this.in = new InteriorBuilder(city, city.airfield);
  }
  build(): Route[] {
    this.causeway();
    this.runway();
    this.apron();
    this.terminal();
    this.tower();
    for (const [i, hangar] of AIRPORT.hangars.entries()) this.hangar(hangar, i + 1);
    this.fuelFarm();
    this.cargoYard();
    this.fences();
    const { terminal } = AIRPORT;
    this.airliner(terminal.minX - 42, 0, this.navy);
    this.airliner(terminal.minX - 42, 62, this.teal);
    this.groundEquipment();
    const { causeway, frontage, gates } = AIRPORT;
    const junction: [number, number] = [frontage.x, causeway.z];
    return [
      [[causeway.fromX, causeway.z], [-800, causeway.z], junction],
      [junction, [frontage.x, gates[0].z], [frontage.x, frontage.fromZ]],
      [junction, [frontage.x, gates[1].z], [frontage.x, frontage.toZ]],
      ...gates.map(({ z }): Route => [
        [frontage.x, z],
        [-1050, z],
        [AIRPORT.apron.maxX - 6, z],
      ]),
    ];
  }
  // ----- pieces ------------------------------------------------------------------------

  private box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: Mat,
    turn = 0,
    tilt = 0,
  ) {
    this.city.airfield.add(BOX, mat, x, y, z, w, h, d, turn, tilt);
  }
  /** Something solid: it stops people, cars, aircraft and bullets, up to its own top. */
  private solid(x: number, z: number, w: number, d: number, bottom: number, top: number) {
    const area = { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 };
    this.city.colliders.push({ ...area, minY: bottom, maxY: top });
    this.city.solids.push({ ...area, minY: bottom, maxY: top });
  }
  private block(x: number, y: number, z: number, w: number, h: number, d: number, mat: Mat) {
    this.box(x, y, z, w, h, d, mat);
    this.solid(x, z, w, d, y - h / 2, y + h / 2);
  }
  /** Paving or paint, flat on the ground, in pieces short enough to light and cull well. */
  private lay(x: number, z: number, w: number, d: number, mat: Mat, rise: number) {
    const long = 80,
      nx = Math.max(1, Math.round(w / long)),
      nz = Math.max(1, Math.round(d / long));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++)
        this.box(
          x - w / 2 + ((i + 0.5) * w) / nx,
          Y + rise - 0.02,
          z - d / 2 + ((j + 0.5) * d) / nz,
          w / nx,
          0.04,
          d / nz,
          mat,
        );
  }
  private paint(x: number, z: number, w: number, d: number, yellow = false) {
    this.lay(x, z, w, d, yellow ? this.m.paintYellow! : this.m.paint!, 0.075);
  }
  private lamp(x: number, z: number, light: Mat) {
    this.box(x, Y + 0.14, z, 0.16, 0.24, 0.16, this.m.dark!);
    this.box(x, Y + 0.3, z, 0.2, 0.1, 0.2, light);
  }
  /** A floodlight mast over the apron. */
  private mast(x: number, z: number, facing: 1 | -1) {
    this.box(x, Y + 9, z, 0.35, 18, 0.35, this.m.metal!);
    this.solid(x, z, 0.4, 0.4, Y, Y + 18);
    this.box(x, Y + 18, z, 0.5, 0.3, 5, this.m.metal!);
    for (const k of [-2, -0.7, 0.7, 2])
      this.box(x + facing * 0.35, Y + 17.9, z + k, 0.3, 0.5, 0.9, this.lights.white);
  }
  // ----- the way in ----------------------------------------------------------------------

  private causeway() {
    const { causeway, island } = AIRPORT;
    // Across the promenade, flush with its paving.
    this.city.box(-604, 0.18, causeway.z, 60, 0.04, 12, this.m.runway!);
    for (let x = island.maxX + 8; x < -650; x += 8)
      for (const side of [-1, 1]) {
        const z = causeway.z + side * causeway.half;
        const y = this.city.groundHeight(x, z);
        this.box(x, y + 0.45, z, 0.18, 0.9, 0.18, this.m.metal!);
        this.box(x + 4, y + 0.72, z, 8, 0.28, 0.08, this.m.chrome!);
        this.solid(x + 4, z, 8, 0.2, y - 1, y + 0.95);
        if ((x - island.maxX - 8) % 40 === 0) {
          this.box(x, y + 4, z, 0.16, 8, 0.16, this.m.metal!);
          this.box(x, y + 8, z - side * 1.4, 0.14, 0.12, 3, this.m.metal!);
          this.box(x, y + 7.92, z - side * 2.6, 0.3, 0.1, 0.9, this.lights.white);
        }
      }
    // The arch over the road as it reaches the island.
    const x = island.maxX + 2;
    for (const side of [-1, 1]) this.block(x, Y + 4.5, side * 9.5, 0.8, 9, 0.8, this.m.metal!);
    this.city.addSign('BAY CITY INTERNATIONAL', '#a9d4ff', x, Y + 8, 0, 18, 2, Math.PI / 2);
  }
  // ----- where aircraft move ---------------------------------------------------------------

  private runway() {
    const { runway: r, taxiway: t, links } = AIRPORT;
    const length = r.toZ - r.fromZ,
      middle = (r.fromZ + r.toZ) / 2;
    this.lay(r.x, middle, r.width, length, this.m.runway!, 0.035);
    // Shoulders, side stripes and the center line.
    for (const side of [-1, 1]) this.paint(r.x + side * (r.width / 2 - 1.2), middle, 0.9, length);
    for (let z = r.fromZ + 70; z < r.toZ - 90; z += 50) this.paint(r.x, z + 15, 0.9, 30);
    for (const [end, inward] of [
      [r.fromZ, 1],
      [r.toZ, -1],
    ] as const) {
      // Threshold bars, the number read by whoever lands over them, touchdown and aim marks.
      for (let k = 0; k < 12; k++)
        this.paint(r.x + (k < 6 ? -1 : 1) * (2.4 + (k % 6) * 2.9), end + inward * 16, 1.7, 22);
      this.number(inward > 0 ? '18' : '36', r.x, end + inward * 42, inward);
      for (const side of [-1, 1]) {
        this.paint(r.x + side * 7, end + inward * 190, 5, 40);
        for (const step of [110, 270])
          for (const k of [0, 1.9, 3.8])
            this.paint(r.x + side * (5.5 + k), end + inward * step, 1.2, 20);
      }
      for (let x = -18; x <= 18; x += 4) {
        this.lamp(r.x + x, end - inward * 1.5, this.lights.green);
        this.lamp(r.x + x, end - inward * 3, this.lights.red);
      }
      // Approach lights out over the shore, and the slope lights beside the aim marks.
      for (let k = 1; k <= 5; k++)
        for (const x of [-2, 0, 2])
          this.lamp(r.x + x, end - inward * (4 + k * 8), this.lights.white);
      for (const k of [0, 1, 2, 3])
        this.lamp(
          r.x - inward * (r.width / 2 + 8 + k * 3),
          end + inward * 190,
          k < 2 ? this.lights.white : this.lights.red,
        );
    }
    for (let z = r.fromZ; z <= r.toZ; z += 40)
      for (const side of [-1, 1]) this.lamp(r.x + side * (r.width / 2 + 1.5), z, this.lights.white);
    // The taxiway beside it, and the links between them.
    const taxiMiddle = (t.fromZ + t.toZ) / 2;
    this.lay(t.x, taxiMiddle, t.width, t.toZ - t.fromZ, this.m.runway!, 0.03);
    this.paint(t.x, taxiMiddle, 0.35, t.toZ - t.fromZ, true);
    for (let z = t.fromZ; z <= t.toZ; z += 40)
      if (!links.some((link) => Math.abs(link - z) < 14))
        this.lamp(t.x - t.width / 2 - 1.2, z, this.lights.blue);
    for (const z of links) {
      const from = r.x + r.width / 2,
        to = t.x - t.width / 2;
      this.lay((from + to) / 2, z, to - from, t.width, this.m.runway!, 0.03);
      this.paint((from + t.x) / 2, z, t.x - from, 0.35, true);
      // The holding position: two solid lines, two dashed.
      for (const k of [0, 0.7]) this.paint(from + 16 + k, z, 0.3, t.width - 1, true);
      for (const k of [1.4, 2.1])
        for (let d = -7; d <= 7; d += 2.8) this.paint(from + 16 + k, z + d, 0.3, 1.5, true);
      for (const side of [-1, 1])
        for (let x = from + 6; x < to; x += 12)
          this.lamp(x, z + side * (t.width / 2 + 1.2), this.lights.blue);
      const sign = this.city.sharedSign('18-36', '#ffffff');
      this.box(from + 18, Y + 0.8, z - t.width / 2 - 4, 0.25, 1, 3, sign);
      this.solid(from + 18, z - t.width / 2 - 4, 0.3, 3, Y, Y + 1.3);
    }
    this.windsock(r.x + 48, 40);
  }
  /** A number painted on the runway, upright to whoever is flying `inward` over it. */
  private number(text: string, x: number, z: number, inward: number) {
    const w = 6,
      h = 14,
      bar = 1.4;
    // Rightward for a pilot heading in +z is -x.
    const right = -inward;
    [...text].forEach((digit, i) => {
      const cx = x + right * (i ? 5.5 : -5.5);
      const at: Record<string, [number, number, number, number]> = {
        a: [0, h / 2 - bar / 2, w, bar],
        g: [0, 0, w, bar],
        d: [0, -h / 2 + bar / 2, w, bar],
        b: [w / 2 - bar / 2, h / 4, bar, h / 2],
        c: [w / 2 - bar / 2, -h / 4, bar, h / 2],
        f: [-w / 2 + bar / 2, h / 4, bar, h / 2],
        e: [-w / 2 + bar / 2, -h / 4, bar, h / 2],
      };
      for (const segment of SEGMENTS[digit]!) {
        const [dx, dz, sw, sd] = at[segment]!;
        this.paint(cx + right * dx, z + inward * dz, sw, sd);
      }
    });
  }
  private windsock(x: number, z: number) {
    this.box(x, Y + 3, z, 0.12, 6, 0.12, this.white);
    this.solid(x, z, 0.3, 0.3, Y, Y + 6);
    for (let k = 0; k < 5; k++) {
      const r = 0.45 - k * 0.055;
      this.city.airfield.add(
        CYLINDER,
        k % 2 ? this.white : this.red,
        x + 0.5 + k * 0.62,
        Y + 5.75 - k * 0.07,
        z,
        r,
        0.62,
        r,
        0,
        Math.PI / 2 - 0.12,
      );
    }
  }
  private apron() {
    const { apron: a, helipads, hangars } = AIRPORT;
    const slab = (minX: number, maxX: number, minZ: number, maxZ: number) =>
      this.lay(
        (minX + maxX) / 2,
        (minZ + maxZ) / 2,
        maxX - minX,
        maxZ - minZ,
        this.m.tarmac!,
        0.03,
      );
    slab(a.minX - 8, a.maxX, a.minZ, a.maxZ);
    slab(a.minX - 8, hangars[0].x - hangars[0].depth / 2, a.maxZ, 510);
    slab(a.minX - 8, -1120, -480, a.minZ);
    // Lead-in lines to the gates and to each hangar.
    for (const z of [0, 62]) {
      this.paint(-1165, z, 80, 0.35, true);
      this.paint(-1108, z, 0.35, 8);
      for (const side of [-1, 1]) this.paint(-1120, z + side * 24, 50, 0.3);
    }
    for (const h of hangars) this.paint(-1175, h.z, 78, 0.35, true);
    this.paint(AIRPORT.taxiway.x + 16, 20, 0.35, 620, true);
    for (const pad of helipads) {
      this.city.airfield.add(DISC, this.m.paint!, pad.x, Y + 0.06, pad.z, 11, 0.04, 11);
      this.city.airfield.add(DISC, this.m.runway!, pad.x, Y + 0.07, pad.z, 10.3, 0.05, 10.3);
      this.box(pad.x, Y + 0.11, pad.z - 2.6, 9, 0.03, 1.3, this.m.paint!);
      this.box(pad.x, Y + 0.11, pad.z + 2.6, 9, 0.03, 1.3, this.m.paint!);
      this.box(pad.x, Y + 0.11, pad.z, 1.3, 0.03, 4.4, this.m.paint!);
      for (let k = 0; k < 8; k++) {
        const angle = (k * Math.PI) / 4;
        this.lamp(
          pad.x + Math.cos(angle) * 11.6,
          pad.z + Math.sin(angle) * 11.6,
          this.lights.green,
        );
      }
    }
    for (const z of [-280, -110, 130, 330]) this.mast(a.maxX + 2, z, -1);
  }
  // ----- buildings -------------------------------------------------------------------------

  private terminal() {
    const { minX, maxX, minZ, maxZ } = AIRPORT.terminal;
    const { m } = this;
    const cx = (minX + maxX) / 2,
      cz = (minZ + maxZ) / 2,
      floor = Y + 0.12,
      top = Y + 12;
    this.in.slab({ minX, maxX, minZ, maxZ }, floor, m.terrazzo!, null);
    // Doors opposite one another, so there is a straight way through; windows between.
    const doors = [-20, 30, 80];
    const wall = (x: number, outside: 1 | -1) => {
      const openings: Opening[] = doors.map((z) => ({
        from: z - 3,
        to: z + 3,
        bottom: Y,
        top: Y + 3.6,
      }));
      const panes: [number, number][] = [];
      for (let z = minZ + 3; z < maxZ - 8; z += 10) panes.push([z, z + 8]);
      for (const [from, to] of panes) {
        const clear = doors.every((d) => to < d - 3.4 || from > d + 3.4);
        const bottom = clear ? Y + 1 : Y + 4.4;
        openings.push({ from, to, bottom, top: Y + 10.4 });
        this.box(x, (bottom + Y + 10.4) / 2, (from + to) / 2, 0.08, Y + 10.4 - bottom, 8, m.glass!);
        this.city.colliders.push({
          minX: x - 0.1,
          maxX: x + 0.1,
          minZ: from,
          maxZ: to,
          minY: bottom,
          maxY: Y + 10.4,
        });
        for (const f of [2.66, 5.33])
          this.box(x, (bottom + Y + 10.4) / 2, from + f, 0.14, Y + 10.4 - bottom, 0.1, m.metal!);
      }
      // Panes over a doorway share its columns, so the wall is built in two storeys.
      const low = openings.filter((o) => o.bottom < Y + 4);
      const high = openings.map((o) => ({ ...o, bottom: Math.max(o.bottom, Y + 4.4) }));
      this.in.wallZ(
        x,
        minZ,
        maxZ,
        Y,
        Y + 4.4,
        m.plaster!,
        this.white,
        outside,
        low.map((o) => ({ ...o, top: Math.min(o.top, Y + 4.4) })),
      );
      this.in.wallZ(
        x,
        minZ,
        maxZ,
        Y + 4.4,
        top,
        m.plaster!,
        this.white,
        outside,
        high.filter((o) => o.top > Y + 4.4),
      );
    };
    wall(maxX, 1);
    wall(minX, -1);
    this.in.wallX(minZ, minX, maxX, Y, top, m.plaster!, this.white, -1);
    this.in.wallX(maxZ, minX, maxX, Y, top, m.plaster!, this.white, 1);
    // The roof: a deck to stand on, a parapet, and a swept canopy over the kerb.
    this.in.slab({ minX, maxX, minZ, maxZ }, top + 0.3, m.roofing!, m.ceiling!);
    for (const [x, z, w, d] of [
      [minX, cz, 0.3, maxZ - minZ],
      [maxX, cz, 0.3, maxZ - minZ],
      [cx, minZ, maxX - minX, 0.3],
      [cx, maxZ, maxX - minX, 0.3],
    ] as const)
      this.block(x, top + 0.8, z, w, 1, d, this.white);
    for (let z = minZ + 20; z < maxZ; z += 30) {
      this.block(cx, top + 1, z, 5, 1.4, 3.4, this.grey);
      this.box(cx, top + 1.75, z, 4, 0.1, 2.4, m.dark!);
    }
    this.box(maxX + 5, Y + 5.2, cz, 11, 0.3, maxZ - minZ - 10, this.navy, 0, 0.07);
    for (let z = minZ + 12; z < maxZ; z += 21) {
      this.box(maxX + 9, Y + 2.7, z, 0.35, 5.4, 0.35, m.chrome!);
      this.solid(maxX + 9, z, 0.4, 0.4, Y, Y + 5.4);
    }
    this.lay(maxX + 6, cz, 12, maxZ - minZ, m.pavement!, 0.05);
    this.city.addSign('DEPARTURES', '#a9d4ff', maxX + 0.3, Y + 9.6, -5, 22, 2.2, Math.PI / 2);
    this.city.addSign('ARRIVALS', '#ffd08a', maxX + 0.3, Y + 9.6, 65, 18, 2.2, Math.PI / 2);
    addLadder(this.city, {
      x: cx,
      z: minZ - 0.65,
      nx: 0,
      nz: -1,
      bottom: Y,
      top: top + 1.3,
      standoff: 0.5,
      over: 1.5,
      caged: true,
      exit: { x: cx, y: top + 0.3, z: minZ + 1.4 },
      name: 'service ladder',
    });
    this.city.rooms.push({ minX, maxX, minZ, maxZ, floor, ceiling: top });
    this.terminalHall(floor, top, doors);
  }
  /** Check-in, security, seats, the board and the belts. */
  private terminalHall(floor: number, top: number, doors: number[]) {
    const { minX, maxX, minZ, maxZ } = AIRPORT.terminal;
    const { m } = this;
    const cx = (minX + maxX) / 2;
    for (let z = minZ + 10; z < maxZ; z += 20)
      for (const x of [minX + 11, maxX - 11]) {
        this.box(x, (floor + top) / 2, z, 0.7, top - floor, 0.7, this.white);
        this.solid(x, z, 0.7, 0.7, floor, top);
      }
    for (let z = minZ + 10; z < maxZ; z += 10)
      for (const x of [minX + 8, cx, maxX - 8])
        this.in.light(x, top - 0.1, z, 1.2, 5, m.lightPanel!);
    // Check-in islands on the kerb side, each desk with its screen, scale and belt.
    for (const [island, z] of [-3, 55].entries()) {
      for (let k = 0; k < 6; k++) {
        const dz = z - 10 + k * 4;
        this.block(maxX - 10, floor + 0.55, dz, 0.9, 1.1, 2.4, this.navy);
        this.box(maxX - 10, floor + 1.13, dz, 1.1, 0.06, 2.6, m.marble!);
        this.box(maxX - 10.2, floor + 1.45, dz - 0.4, 0.06, 0.45, 0.7, m.screen!);
        this.block(maxX - 10, floor + 0.25, dz + 2, 1.2, 0.5, 1.2, m.chrome!);
        this.box(maxX - 10.4, floor + 3.2, dz, 0.12, 0.7, 2.2, m.screen!);
      }
      this.block(maxX - 11.6, floor + 0.3, z, 1, 0.6, 24, this.rubber);
      this.box(maxX - 10.4, floor + 4, z, 0.3, 0.8, 25, this.navy);
      this.city.addSign(
        island ? 'SOLAIR  B' : 'SOLAIR  A',
        '#7de0c2',
        maxX - 10.2,
        floor + 4,
        z,
        7,
        0.7,
        Math.PI / 2,
      );
    }
    // Security: a glass line across the hall with an arch at each way through.
    for (let z = minZ + 1; z < maxZ - 1; z += 4) {
      const lane = doors.some((d) => Math.abs(d - z - 2) < 5);
      if (lane) continue;
      this.box(cx, floor + 1.2, z + 2, 0.08, 2.4, 4, m.glass!);
      this.solid(cx, z + 2, 0.12, 4, floor, floor + 2.4);
    }
    for (const z of doors) {
      for (const side of [-1, 1]) {
        this.box(cx, floor + 1.2, z + side * 0.9, 0.7, 2.4, 0.2, this.grey);
        this.solid(cx, z + side * 0.9, 0.7, 0.2, floor, floor + 2.4);
        // The X-ray machine and its rollers.
        this.block(cx, floor + 0.7, z + side * 2.6, 2.2, 1.4, 1.2, this.white);
        this.box(cx + 2, floor + 0.75, z + side * 2.6, 1.8, 0.08, 1, m.chrome!);
      }
      this.box(cx, floor + 2.5, z, 0.7, 0.25, 2, this.grey);
      this.box(cx + 0.36, floor + 2.5, z, 0.02, 0.1, 0.5, this.lights.green);
    }
    // Rows of seats by the gates, back to back.
    for (let z = minZ + 8; z < maxZ - 4; z += 6) {
      if (doors.some((d) => Math.abs(d - z) < 5)) continue;
      for (const side of [-1, 1]) {
        const x = minX + 7 + side * 0.45;
        for (let k = 0; k < 4; k++) {
          this.box(x, floor + 0.45, z - 1.5 + k, 0.62, 0.1, 0.8, this.teal);
          this.box(x - side * 0.3, floor + 0.8, z - 1.5 + k, 0.1, 0.7, 0.8, this.teal);
        }
        this.box(x, floor + 0.2, z, 0.1, 0.4, 3.6, m.chrome!);
      }
      this.solid(minX + 7, z, 1.6, 4, floor, floor + 0.95);
    }
    for (const [i, z] of doors.entries())
      this.city.addSign(
        `GATE ${i + 1}`,
        '#ffd08a',
        minX + 0.35,
        floor + 4.6,
        z,
        5,
        0.9,
        Math.PI / 2,
      );
    // The departures board, hung over the middle.
    this.box(cx + 4, floor + 6.4, 30, 0.4, 3.4, 16, m.dark!);
    [
      'SOLAIR 104   KESTREL     ON TIME',
      'SOLAIR 212   RED MESA    BOARDING',
      'SOLAIR 330   PORT AMARO  DELAYED',
      'SOLAIR 418   CORVANE     GATE 2',
    ].forEach((line, i) =>
      this.city.addSign(
        line,
        i === 2 ? '#ff9f6b' : '#ffe08a',
        cx + 4.22,
        floor + 7.6 - i * 0.78,
        30,
        15,
        0.66,
        Math.PI / 2,
      ),
    );
    for (const dz of [-7, 7]) this.box(cx + 4, floor + 9.8, 30 + dz, 0.08, 3.6, 0.08, m.metal!);
    // The kiosk, and a baggage belt with a few bags still going round.
    this.block(maxX - 5, floor + 0.55, maxZ - 9, 3, 1.1, 6, m.wood!);
    this.box(maxX - 5, floor + 3, maxZ - 9, 3.6, 0.25, 6.8, m.awning!);
    this.city.addSign('BAY BEANS', '#ffe1a8', maxX - 3, floor + 2.5, maxZ - 9, 4, 0.7, Math.PI / 2);
    this.block(minX + 12, floor + 0.25, maxZ - 9, 7, 0.5, 11, this.rubber);
    this.block(minX + 12, floor + 0.7, maxZ - 9, 3.4, 1.4, 7.6, this.grey);
    [this.red, this.navy, this.teal, m.wood!].forEach((mat, i) =>
      this.box(minX + 9.4 + (i % 2) * 5.2, floor + 0.78, maxZ - 12 + i * 2, 0.5, 0.56, 0.8, mat, i),
    );
    for (const z of [minZ + 4, 10, 52])
      this.city.furniture.add({
        name: 'potted_plant_04',
        x: maxX - 3,
        y: floor,
        z,
        angle: z,
        height: 1.5,
      });
  }
  private tower() {
    const { x, z } = AIRPORT.tower;
    const { m } = this;
    const deck = Y + 34;
    this.box(x, (Y + deck) / 2, z, 7, deck - Y, 7, this.city.facades.concrete);
    this.solid(x, z, 7, 7, Y, deck);
    for (const side of [-1, 1])
      this.box(x + side * 3.6, (Y + deck) / 2, z, 0.25, deck - Y, 2, this.navy);
    this.box(x, Y + 2, z, 13, 4, 13, this.city.facades.concrete);
    this.solid(x, z, 13, 13, Y, Y + 4);
    this.city.surfaces.add({
      minX: x - 6.5,
      maxX: x + 6.5,
      minZ: z - 6.5,
      maxZ: z + 6.5,
      y: Y + 4,
    });
    // The balcony, round the glass cab, with a rail to shoot over.
    this.in.slab(
      { minX: x - 8, maxX: x + 8, minZ: z - 8, maxZ: z + 8 },
      deck + 0.3,
      m.concreteFloor!,
      this.white,
    );
    for (const side of [-1, 1])
      for (const h of [0.55, 1.1]) {
        this.box(x + side * 7.9, deck + 0.3 + h, z, 0.07, 0.07, 16, m.chrome!);
        this.box(x, deck + 0.3 + h, z + side * 7.9, 16, 0.07, 0.07, m.chrome!);
      }
    for (const side of [-1, 1]) {
      for (let k = -8; k <= 8; k += 2) {
        this.box(x + side * 7.9, deck + 0.85, z + k * 0.985, 0.06, 1.1, 0.06, m.chrome!);
        this.box(x + k * 0.985, deck + 0.85, z + side * 7.9, 0.06, 1.1, 0.06, m.chrome!);
      }
      for (const [w, d, dx, dz] of [
        [0.1, 16, 7.95, 0],
        [16, 0.1, 0, 7.95],
      ] as const)
        this.city.colliders.push({
          minX: x + side * dx - w / 2,
          maxX: x + side * dx + w / 2,
          minZ: z + side * dz - d / 2,
          maxZ: z + side * dz + d / 2,
          minY: deck,
          maxY: deck + 1.4,
        });
    }
    this.box(x, deck + 0.9, z, 11, 1.2, 11, this.white);
    this.box(x, deck + 3, z, 10.6, 3, 10.6, this.window);
    this.solid(x, z, 11, 11, deck, deck + 5);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        this.box(x + sx * 5.3, deck + 3, z + sz * 5.3, 0.3, 3, 0.3, this.white);
    this.box(x, deck + 4.8, z, 12.6, 0.6, 12.6, this.white);
    this.box(x, deck + 5.6, z, 4, 1, 4, this.grey);
    // Radar, aerials and the red lamp aircraft steer clear of.
    this.box(x, deck + 7.4, z, 6.5, 1.1, 0.4, this.red, 0.6);
    this.box(x, deck + 6.6, z, 0.3, 1.4, 0.3, m.metal!);
    for (const [dx, dz, h] of [
      [-4, -4, 5],
      [4, -3, 7],
      [3, 4, 4],
    ] as const)
      this.box(x + dx, deck + 5 + h / 2, z + dz, 0.08, h, 0.08, m.metal!);
    this.box(x + 4, deck + 12.1, z - 3, 0.35, 0.35, 0.35, this.lights.red);
    // The lift: from the door at the foot to the balcony.
    const door = z + 6.56;
    this.box(x, Y + 1.2, door, 1.5, 2.4, 0.12, m.metal!);
    this.city.addSign('TOWER', '#a9d4ff', x, Y + 2.9, door + 0.06, 3, 0.6, 0);
    this.box(x, deck + 1.4, z + 5.56, 1.2, 2.2, 0.12, m.metal!);
    this.city.lifts.push({
      bottom: { x, y: Y, z: z + 7.6, angle: 0 },
      top: { x, y: deck + 0.3, z: z + 6.5, angle: Math.PI },
      name: 'control tower',
      prompts: { up: 'Take the lift up the tower', down: 'Take the lift down' },
    });
  }
  /** A vaulted hall, its whole west side open. */
  private hangar({ x, z, width, depth, height }: (typeof AIRPORT.hangars)[number], number: number) {
    const { m } = this;
    const minX = x - depth / 2,
      maxX = x + depth / 2,
      minZ = z - width / 2,
      maxZ = z + width / 2,
      eaves = Y + height - 5;
    this.lay(x, z, depth, width, m.concreteFloor!, 0.04);
    for (const side of [minZ, maxZ])
      this.block(x, (Y + eaves) / 2, side, depth, eaves - Y, 0.5, m.corrugated!);
    this.block(maxX, (Y + eaves) / 2, z, 0.5, eaves - Y, width, m.corrugated!);
    // The vault: a shell with some thickness, its gable at the back, ribs inside.
    const rise = 5,
      arch = vault(width / 2, rise, 0.5);
    this.city.airfield.add(arch, m.corrugated!, x, eaves, z, depth + 2, 1, 1);
    const rib = vault(width / 2 - 0.5, rise - 0.4, 0.35);
    for (let k = 0; k <= 6; k++)
      this.city.airfield.add(rib, m.metal!, minX + 1 + (k * (depth - 2)) / 6, eaves, z, 0.35, 1, 1);
    this.city.airfield.add(gable(width / 2, rise), m.corrugated!, maxX, eaves, z, 0.4, 1, 1);
    this.city.colliders.push({ minX, maxX, minZ, maxZ, minY: eaves + 2.6, maxY: eaves + rise });
    this.city.solids.push({ minX, maxX, minZ, maxZ, minY: eaves + 3.6, maxY: eaves + rise });
    this.city.rooms.push({ minX, maxX, minZ, maxZ, floor: Y, ceiling: eaves + 2 });
    // The doors, slid back to either side of the opening.
    for (const side of [-1, 1])
      for (const k of [0, 1])
        this.block(
          minX - 0.4 - k * 0.5,
          (Y + eaves) / 2,
          z + side * (width / 2 + 2.5 - k * 1.4),
          0.35,
          eaves - Y,
          6,
          this.navy,
        );
    this.city.addSign(`HANGAR ${number}`, '#a9d4ff', minX - 1.1, eaves + 2, z, 12, 2, -Math.PI / 2);
    for (let k = 0; k < 4; k++)
      for (const dz of [-14, 0, 14])
        this.box(minX + 7 + k * 12.5, eaves + 2.4, z + dz, 1.6, 0.25, 3, m.lightPanel!);
    // Along the back wall: benches, tool chests, shelves; staging and crates at the side.
    for (let k = 0; k < 3; k++) {
      const bz = minZ + 9 + k * 9;
      this.block(maxX - 1.4, Y + 0.95, bz, 1.4, 0.12, 5, m.wood!);
      for (const dz of [-2.2, 2.2])
        this.box(maxX - 1.4, Y + 0.45, bz + dz, 1.2, 0.9, 0.12, m.metal!);
      this.block(maxX - 1.2, Y + 0.6, bz + 4.3, 1, 1.2, 1.6, this.red);
      this.box(maxX - 0.4, Y + 2.2, bz, 0.08, 1.4, 4.6, m.dark!);
      this.city.furniture.add({
        name: 'steel_frame_shelves_01',
        x: maxX - 1,
        y: Y,
        z: maxZ - 5 - k * 3,
        angle: -Math.PI / 2,
        height: 2.2,
      });
    }
    const sx = maxX - 9,
      sz = maxZ - 4;
    this.box(sx, Y + 2.9, sz, 6, 0.12, 2.4, m.planks!);
    this.city.surfaces.add({
      minX: sx - 3,
      maxX: sx + 3,
      minZ: sz - 1.2,
      maxZ: sz + 1.2,
      y: Y + 3,
    });
    for (const dx of [-2.9, 0, 2.9])
      for (const dz of [-1.1, 1.1]) this.box(sx + dx, Y + 1.9, sz + dz, 0.08, 3.8, 0.08, m.metal!);
    this.in.flightX(sx - 7.6, sx - 3, sz - 1.2, sz + 1.2, Y, Y + 3, m.metal!);
    for (const [dx, dz, s] of [
      [6, 3, 1.6],
      [8, 3.2, 1.3],
      [6.4, 5.2, 1.2],
    ] as const)
      this.block(minX + dx, Y + s / 2, minZ + dz, s, s, s, m.planks!);
  }
  private fuelFarm() {
    const { x, z } = AIRPORT.fuel;
    for (const dx of [-12, 12])
      for (const dz of [-13, 13]) {
        const tx = x + dx,
          tz = z + dz;
        this.city.airfield.add(CYLINDER, this.white, tx, Y + 4, tz, 6.5, 8, 6.5);
        this.city.airfield.add(CYLINDER, this.grey, tx, Y + 8.1, tz, 6.6, 0.25, 6.6);
        this.city.airfield.add(CYLINDER, this.red, tx, Y + 6.4, tz, 6.54, 0.7, 6.54);
        // Round enough for a car: a cross of two boxes rather than one square.
        this.solid(tx, tz, 12.6, 6, Y, Y + 8.2);
        this.solid(tx, tz, 6, 12.6, Y, Y + 8.2);
        this.box(x + dx / 2, Y + 0.5, tz, 8, 0.25, 0.25, this.m.yellow!);
      }
    this.box(x, Y + 0.5, z, 0.3, 0.3, 28, this.m.yellow!);
    this.block(x, Y + 0.9, z, 2, 1.8, 3, this.red);
    this.city.addSign('AVIATION FUEL', '#ff9f6b', x + 19, Y + 3, z, 8, 1.2, Math.PI / 2);
    for (const dz of [-3.5, 3.5]) this.box(x + 19, Y + 1.5, z + dz, 0.15, 3, 0.15, this.m.metal!);
  }
  /** Containers in rows, stacked two and three high, under a gantry. */
  private cargoYard() {
    const { minX, maxX, minZ, maxZ } = AIRPORT.cargo;
    this.lay((minX + maxX) / 2, (minZ + maxZ) / 2, maxX - minX, maxZ - minZ, this.m.tarmac!, 0.03);
    const paints = [0xa3412f, 0x2f5f8a, 0x3f7a4d, 0xc08a2e, 0x6d7278].map((c) =>
      plain(c, { roughness: 0.75, metalness: 0.2 }),
    );
    let n = 0;
    for (const x of [minX + 9, minX + 25, minX + 41, minX + 57])
      for (const z of [minZ + 14, minZ + 40, minZ + 92, minZ + 118, minZ + 144]) {
        const high = 1 + ((n * 7) % 3);
        for (let k = 0; k < high; k++) {
          const mat = paints[(n + k * 2) % paints.length]!;
          this.box(x, Y + 1.35 + k * 2.65, z, 2.5, 2.6, 12, mat);
          for (let r = -5; r <= 5; r += 1)
            this.box(x, Y + 1.35 + k * 2.65, z + r, 2.58, 2.3, 0.14, mat);
        }
        this.solid(x, z, 2.6, 12, Y, Y + high * 2.65);
        this.city.surfaces.add({
          minX: x - 1.3,
          maxX: x + 1.3,
          minZ: z - 6,
          maxZ: z + 6,
          y: Y + high * 2.65,
        });
        n++;
      }
    // The gantry over the clear middle, where a plane is loaded.
    const gz = minZ + 66;
    for (const x of [minX + 6, maxX - 6]) {
      for (const dz of [-5, 5]) this.block(x, Y + 6, gz + dz, 0.8, 12, 0.8, this.m.yellow!);
      this.box(x, Y + 11.6, gz, 0.7, 0.8, 11, this.m.yellow!);
    }
    this.box((minX + maxX) / 2, Y + 12.4, gz, maxX - minX - 8, 1.1, 1.4, this.m.yellow!);
    this.box((minX + maxX) / 2 + 8, Y + 11.4, gz, 2.4, 1.2, 2.2, this.red);
  }
  private fence(x0: number, z0: number, x1: number, z1: number) {
    const length = Math.hypot(x1 - x0, z1 - z0),
      along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    const posts = Math.max(1, Math.round(length / 5));
    for (let k = 0; k <= posts; k++)
      this.box(
        x0 + ((x1 - x0) * k) / posts,
        Y + 1.4,
        z0 + ((z1 - z0) * k) / posts,
        0.1,
        2.8,
        0.1,
        this.m.metal!,
      );
    for (const h of [0.25, 0.9, 1.55, 2.2, 2.75])
      this.box(cx, Y + h, cz, along ? length : 0.05, 0.05, along ? 0.05 : length, this.m.metal!);
    // Chain link: bullets and sight pass, people and cars do not.
    this.city.colliders.push({
      minX: Math.min(x0, x1) - 0.1,
      maxX: Math.max(x0, x1) + 0.1,
      minZ: Math.min(z0, z1) - 0.1,
      maxZ: Math.max(z0, z1) + 0.1,
      minY: Y - 1,
      maxY: Y + 2.8,
    });
  }
  private fences() {
    const { gates, terminal: t, cargo: c, island } = AIRPORT;
    const x = gates[0].x,
      open = 11;
    this.fence(x, island.minZ + 10, x, gates[0].z - open);
    this.fence(x, gates[0].z + open, x, t.minZ - 1);
    this.fence(x, t.minZ - 1, t.maxX, t.minZ - 1);
    this.fence(t.maxX, t.maxZ + 1, x, t.maxZ + 1);
    this.fence(x, t.maxZ + 1, x, gates[1].z - open);
    this.fence(x, gates[1].z + open, x, island.maxZ - 10);
    // The cargo yard, open to the helipads through one gate on its west side.
    const middle = (c.minZ + c.maxZ) / 2 - 14;
    this.fence(c.minX, c.minZ, c.maxX, c.minZ);
    this.fence(c.minX, c.maxZ, c.maxX, c.maxZ);
    this.fence(c.maxX, c.minZ, c.maxX, c.maxZ);
    this.fence(c.minX, c.minZ, c.minX, middle - 14);
    this.fence(c.minX, middle + 14, c.minX, c.maxZ);
    // A guard's box and a lifted barrier at each gate from the road.
    for (const gate of gates) {
      this.block(gate.x + 3, Y + 1.4, gate.z - 9, 2.2, 2.8, 2.2, this.white);
      this.box(gate.x + 3, Y + 2, gate.z - 9, 2.3, 0.9, 2.3, this.window);
      this.box(gate.x + 3, Y + 2.95, gate.z - 9, 2.8, 0.2, 2.8, this.navy);
      this.box(gate.x, Y + 0.6, gate.z - 7.4, 0.4, 1.2, 0.4, this.m.yellow!);
      for (let k = 0; k < 6; k++)
        this.box(
          gate.x,
          Y + 1.5 + k * 1.1,
          gate.z - 7.4,
          0.12,
          1.1,
          0.16,
          k % 2 ? this.red : this.white,
        );
    }
  }
  /** An airliner at its gate, nose to the terminal, with the bridge out to its door. */
  private airliner(x: number, z: number, livery: Mat) {
    const axis = Y + 4.1,
      radius = 1.95;
    const add = (
      geometry: THREE.BufferGeometry,
      mat: Mat,
      dx = 0,
      dy = 0,
      dz = 0,
      sx = 1,
      sy = 1,
      sz = 1,
    ) => this.city.airfield.add(geometry, mat, x + dx, axis + dy, z + dz, sx, sy, sz);
    add(AIRLINER.body, this.white);
    add(AIRLINER.belly, livery);
    add(AIRLINER.wing, this.grey, -1, -1.1, 1.4);
    add(AIRLINER.otherWing, this.grey, -1, -1.1, -1.4);
    add(AIRLINER.tail, this.grey, -15.4, 0.7, 0.4);
    add(AIRLINER.otherTail, this.grey, -15.4, 0.7, -0.4);
    add(AIRLINER.fin, livery, -14.6, 1.4);
    for (const side of [-1, 1]) {
      add(AIRLINER.engine, this.white, 0.6, -2.3, side * 6.1);
      add(AIRLINER.intake, this.m.dark!, 0.6, -2.3, side * 6.1);
      this.box(x - 0.6, axis - 1.5, z + side * 6.1, 2.4, 0.9, 0.25, this.grey);
      this.solid(x + 0.4, z + side * 6.1, 4.2, 2, Y + 0.6, Y + 3);
      for (let k = 0; k < 22; k++)
        this.box(x + 10.4 - k * 1.05, axis + 0.55, z + side * 1.9, 0.34, 0.46, 0.09, this.window);
      this.box(x + 12.2, axis + 0.1, z + side * 1.86, 0.95, 1.9, 0.1, this.grey);
      this.box(x + 14.9, axis + 0.85, z + side * 0.75, 1.1, 0.55, 0.9, this.window, side * -0.45);
      this.box(x - 2.4, Y + 1.5, z + side * 2.7, 0.3, 2.4, 0.3, this.m.metal!);
      for (const dx of [-0.75, 0.75]) this.wheel(x - 2.4 + dx, z + side * 2.7, 0.62, 0.7);
    }
    this.box(x + 12.4, Y + 1.3, z, 0.22, 2, 0.22, this.m.metal!);
    this.wheel(x + 12.4, z, 0.45, 0.55);
    // Wheels to walk round; the body overhead stops cars' roofs, aircraft and bullets.
    for (const [dx, dz] of [
      [-2.4, 2.7],
      [-2.4, -2.7],
      [12.4, 0],
    ] as const)
      this.solid(x + dx, z + dz, 2, 1, Y, Y + 2.6);
    this.solid(x, z, 34, radius * 2, axis - radius, axis + radius);
    this.solid(x - 15, z, 4, 0.6, axis, axis + 7.2);
    this.solid(x - 3.4, z, 5, 30, axis - 1.5, axis - 0.7);
    this.jetBridge(x + 12.2, z - 1.9, axis - 1);
  }
  private wheel(x: number, z: number, radius: number, width: number) {
    this.city.airfield.add(WHEEL, this.rubber, x, Y + radius, z, radius, radius, width);
    this.city.airfield.add(
      WHEEL,
      this.grey,
      x,
      Y + radius,
      z,
      radius * 0.5,
      radius * 0.5,
      width * 1.06,
    );
  }
  /** From the terminal's upper wall to the aircraft's forward door. */
  private jetBridge(doorX: number, doorZ: number, height: number) {
    const wall = AIRPORT.terminal.minX,
      z = doorZ - 3.2;
    const length = wall - doorX;
    this.box(doorX + length / 2 + 0.6, height + 1.25, z, length + 1.2, 2.5, 2.4, this.white);
    this.box(doorX + length / 2 + 0.6, height + 1.5, z, length - 0.6, 0.8, 2.46, this.window);
    this.solid(doorX + length / 2 + 0.6, z, length + 1.2, 2.4, height, height + 2.5);
    this.box(doorX, height + 1.25, doorZ - 1, 2.6, 2.6, 2.4, this.grey);
    this.solid(doorX, doorZ - 1, 2.6, 2.4, height, height + 2.6);
    this.box(doorX + 4, (Y + height) / 2, z, 0.7, height - Y, 0.7, this.m.metal!);
    this.solid(doorX + 4, z, 0.9, 2.2, Y, height);
    for (const dz of [-0.9, 0.9]) this.wheel(doorX + 4, z + dz, 0.5, 0.4);
  }
  /** Baggage trains, a stair truck, cones and fire extinguishers about the gates. */
  private groundEquipment() {
    for (const [x, z] of [
      [-1096, 32],
      [-1096, 92],
    ] as const) {
      this.block(x, Y + 0.75, z, 1.5, 0.9, 2.6, this.m.yellow!);
      this.box(x, Y + 1.7, z + 0.4, 1.3, 1, 0.08, this.window);
      for (let k = 1; k <= 3; k++) {
        const cz = z - k * 3.6;
        this.block(x, Y + 0.6, cz, 1.6, 0.18, 2.8, this.grey);
        this.box(x, Y + 2, cz, 1.6, 0.08, 2.8, this.grey);
        [this.red, this.navy, this.teal].forEach((mat, i) =>
          this.box(x - 0.3 + (i % 2) * 0.55, Y + 0.98, cz - 0.9 + i * 0.85, 0.5, 0.56, 0.75, mat),
        );
        for (const dx of [-0.7, 0.7])
          for (const dz of [-1.3, 1.3])
            this.box(x + dx, Y + 1.3, cz + dz, 0.06, 1.4, 0.06, this.grey);
      }
    }
    // A stair truck, parked out of the way.
    this.in.flight(-1102, -1099.6, 118, 112, Y + 0.6, Y + 3.6, this.grey);
    this.block(-1100.8, Y + 0.9, 121, 2.4, 1.4, 3, this.white);
    const cone = new THREE.ConeGeometry(0.22, 0.7, 10);
    for (const [x, z] of [
      [-1137, 17],
      [-1137, -17],
      [-1137, 45],
      [-1137, 79],
      [-1101, -7],
      [-1101, 55],
    ] as const) {
      this.city.airfield.add(cone, this.m.coral!, x, Y + 0.4, z);
      this.box(x, Y + 0.06, z, 0.5, 0.06, 0.5, this.m.coral!);
    }
  }
}

/** A round roof: `half` meters either side, `rise` high in the middle, a unit long in x. */
function vault(half: number, rise: number, thickness: number) {
  const shape = new THREE.Shape();
  const steps = 18;
  const at = (k: number, out: number) => {
    const t = (k / steps) * 2 - 1;
    return [t * (half + out), rise * (1 - t * t) + out] as const;
  };
  shape.moveTo(...at(0, thickness));
  for (let k = 1; k <= steps; k++) shape.lineTo(...at(k, thickness));
  for (let k = steps; k >= 0; k--) shape.lineTo(...at(k, 0));
  return extrudeAlongX(shape);
}
function gable(half: number, rise: number) {
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  for (let k = 0; k <= 18; k++) {
    const t = (k / 18) * 2 - 1;
    shape.lineTo(t * half, rise * (1 - t * t));
  }
  return extrudeAlongX(shape);
}
/** A flat shape (across, up) pushed one unit along x, centered. */
function extrudeAlongX(shape: THREE.Shape) {
  return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 })
    .translate(0, 0, -0.5)
    .rotateY(-Math.PI / 2);
}

/** Discs standing up, turning about z. */
const WHEEL = new THREE.CylinderGeometry(1, 1, 1, 18).rotateX(Math.PI / 2);
/** A swept flying surface out along z (either way): root and tip chords, and how far the tip trails. */
function surface(span: number, root: number, tip: number, sweep: number, thick: number) {
  const shape = new THREE.Shape();
  shape.moveTo(root / 2, 0);
  shape.lineTo(tip / 2 - sweep, span);
  shape.lineTo(-tip / 2 - sweep, span);
  shape.lineTo(-root / 2, 0);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: true,
    bevelSize: 0.12,
    bevelThickness: 0.08,
    bevelSegments: 1,
  })
    .translate(0, 0, -thick / 2)
    .rotateX(Math.PI / 2);
}
const tube = (profile: [number, number][], segments = 24) =>
  new THREE.LatheGeometry(
    profile.map(([along, r]) => new THREE.Vector2(r, along)),
    segments,
  ).rotateZ(-Math.PI / 2);
const AIRLINER = {
  body: tube([
    [-18.5, 0.12],
    [-17, 0.55],
    [-13, 1.3],
    [-9, 1.8],
    [-6, 1.95],
    [11.5, 1.95],
    [13.5, 1.82],
    [15.2, 1.45],
    [16.4, 0.95],
    [17.2, 0.4],
    [17.45, 0.02],
  ]),
  /** Set a little lower than the body, so its underside shows: the livery's stripe. */
  belly: tube([
    [-12, 1.2],
    [-8, 1.7],
    [-6, 1.9],
    [11, 1.9],
    [13, 1.72],
  ]).translate(0, -0.25, 0),
  wing: surface(15, 6.4, 1.9, 6, 0.32),
  otherWing: surface(-15, 6.4, 1.9, 6, 0.32),
  tail: surface(5.6, 2.9, 1.3, 2.4, 0.2),
  otherTail: surface(-5.6, 2.9, 1.3, 2.4, 0.2),
  fin: surface(5.6, 4.2, 1.9, 3.2, 0.28).rotateX(-Math.PI / 2),
  engine: tube([
    [-2.1, 0.5],
    [-1.6, 0.78],
    [0.6, 1.02],
    [1.8, 1],
    [2.05, 0.9],
    [1.8, 0.8],
    [0.8, 0.8],
  ]),
  intake: tube([
    [0.8, 0.8],
    [0.82, 0.3],
    [1.4, 0.02],
  ]),
};

/** Put the airport on its island; returns the roads that lead to it, to be laid. */
export function buildAirport(city: City): Route[] {
  return new AirportBuilder(city).build();
}
