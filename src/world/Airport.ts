import * as THREE from 'three';
import type { City } from './City.js';
import { AIRPORT, DESERT_STRIP, FREIGHT, FREIGHT_SIZE } from '../../shared/airport.js';
import { InteriorBuilder, type Opening } from './Interiors.js';
import { addLadder } from './Ladders.js';
import { Kit } from './fair/Kit.js';
import { airliner, jetBridge } from './airport/Airliner.js';
import * as hall from './airport/Hall.js';
import { terminalCrowd } from './airport/Travellers.js';
import * as hangar from './airport/Hangar.js';
import { bushStrip, windsock } from './airport/Strip.js';
import * as yard from './airport/Yard.js';
import {
  BLACK,
  DARK,
  NAVY,
  STEEL,
  WHITE,
  YELLOW,
  chainLink,
  floors,
  paintLabels,
  plate,
  print,
  rail,
  soft,
} from './airport/Parts.js';

/**
 * Bay City International, on its island in the bay: runway and taxiways with their
 * markings and lights, the terminal (walked through from the kerb to the gates), the
 * control tower, two open hangars, helipads, the fuel farm and the fenced cargo yard.
 * This lays it out, with what stops people and cars; `airport/` models what stands there.
 * Everything stands on level ground at `Y` (see `bay` in Terrain).
 */
const Y = AIRPORT.elevation;
const BOX = new THREE.BoxGeometry(1, 1, 1);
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
  private readonly white = plain(0xeef1f2, { roughness: 0.35 });
  private readonly grey = plain(0x9aa4ab, { metalness: 0.4 });
  /** The terminal's walls inside. */
  private readonly lime = plain(0xcfcbc0, { roughness: 0.9 });
  private readonly floors = floors();
  private readonly link = chainLink();
  private readonly still = new Kit(120);
  private readonly fine = this.still.finer(40);
  private readonly kits = { still: this.still, fine: this.fine };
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
    this.airliner(terminal.minX - 42, 0, 0x1f3f66);
    this.airliner(terminal.minX - 42, 62, 0x23877f);
    this.groundEquipment();
    this.desertStrip();
    this.finish();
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
  /** Far from here, but built of the same things: the strip the airport's missions fly to. */
  private desertStrip() {
    const { x, z, stores } = DESERT_STRIP;
    const y = this.city.groundAt(x, z);
    const { long, half } = DESERT_STRIP;
    for (let k = -2; k <= 2; k++) {
      const cx = x + (k * long) / 5;
      this.box(cx, y + 0.02, z, long / 5, 0.04, half * 1.72, this.m.graded!);
    }
    // White cloth pegged out at both ends, and in dashes down the middle.
    for (const end of [-1, 1])
      for (let k = -3; k <= 3; k++)
        this.box(x + end * (long / 2 - 8), y + 0.05, z + k * 2.6, 9, 0.02, 1.2, this.m.paint!);
    for (let dx = -60; dx <= 60; dx += 20)
      this.box(x + dx, y + 0.05, z, 7, 0.02, 0.5, this.m.paint!);
    // No cactus on it, nor on the way in.
    for (let dx = -150; dx <= 150; dx += 20) this.city.clearPlants(x + dx, z, 24);
    for (const b of DESERT_STRIP.shelter)
      this.solid(b.x, b.z, b.w, b.d, y, y + (b.low ? 1.1 : 2.6));
    this.still.in({ x, y, z }, () =>
      bushStrip(
        this.kits,
        DESERT_STRIP,
        (dx, dz, w, d, h) => this.solid(x + dx, z + dz, w, d, y, y + h),
        stores.map((s) => ({ x: s.x - x, z: s.z - z })),
      ),
    );
  }
  /** Put the models in: the big things from afar, the small ones by the cell from nearby. */
  private finish() {
    const group = new THREE.Group();
    group.name = 'Airport';
    for (const [kit, range, shadows] of [
      [this.still, 1100, true],
      [this.fine, 60, false],
    ] as const)
      for (const mesh of kit.build(group, { shadows, name: 'Airport' })) {
        const { center, radius } = mesh.geometry.boundingSphere!;
        mesh.matrixAutoUpdate = false;
        mesh.visible = false;
        this.city.nearby.push({ object: mesh, x: center.x, z: center.z, range: range + radius });
      }
    this.city.scene.add(group);
    paintLabels();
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
  private mast(x: number, z: number, facing: 1 | -1) {
    yard.mast(this.kits, { x, y: Y, z }, facing);
    this.solid(x, z, 0.4, 0.4, Y, Y + 18);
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
    windsock(this.kits, { x: r.x + 48, y: Y, z: 40 });
    this.solid(r.x + 48, 40, 0.4, 0.4, Y, Y + 6);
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
  private apron() {
    const { apron: a, helipads, hangars } = AIRPORT;
    const slab = (minX: number, maxX: number, minZ: number, maxZ: number) =>
      this.lay(
        (minX + maxX) / 2,
        (minZ + maxZ) / 2,
        maxX - minX,
        maxZ - minZ,
        this.floors.apron,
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
    this.in.slab({ minX, maxX, minZ, maxZ }, floor, this.floors.hall, null);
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
        this.lime,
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
        this.lime,
        this.white,
        outside,
        high.filter((o) => o.top > Y + 4.4),
      );
    };
    wall(maxX, 1);
    wall(minX, -1);
    this.in.wallX(minZ, minX, maxX, Y, top, this.lime, this.white, -1);
    this.in.wallX(maxZ, minX, maxX, Y, top, this.lime, this.white, 1);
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
      yard.rooftop(this.kits, { x: cx, y: top + 0.3, z });
      this.solid(cx, z, 5, 3.4, top + 0.3, top + 1.7);
    }
    this.canopy();
    this.lay(maxX + 6, cz, 12, maxZ - minZ, m.pavement!, 0.05);
    for (const [text, z, wide] of [
      ['DEPARTURES', -5, 16],
      ['ARRIVALS', 65, 12],
    ] as const)
      this.still.in({ x: maxX + 0.4, y: Y + 9.9, z, ry: Math.PI / 2 }, () => {
        soft(this.still, wide + 0.3, 2.1, 0.24, 0.04, DARK, { z: -0.13 }, 'metal');
        print(this.still, text, [512, 60], wide, 1.86, plate('#1f3f66', '#f2f4f4', text), {}, true);
      });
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
    this.city.gatherings.push(terminalCrowd());
  }
  /** The roof over the kerb on its forked columns, and what waits under it. */
  private canopy() {
    const { minZ, maxZ, maxX } = AIRPORT.terminal;
    const { still, fine } = this;
    const long = maxZ - minZ - 10,
      cz = (minZ + maxZ) / 2;
    const at = (x: number) => 5.55 + (x - 5) * 0.07;
    still.in({ x: maxX, y: Y, z: cz }, () => {
      still.box(11, 0.1, long, NAVY, 5, at(5), 0, { rz: 0.07 }, 'gloss');
      still.box(10.9, 0.05, long - 0.1, 0xb08a5c, 5, at(5) - 0.28, 0, { rz: 0.07 }, 'wood');
      still.box(0.14, 0.5, long + 0.1, WHITE, 10.5, at(10.5) - 0.1, 0, {}, 'gloss');
      for (let z = -long / 2; z <= long / 2 + 0.1; z += 5)
        still.box(11, 0.22, 0.16, WHITE, 5, at(5) - 0.13, z, { rz: 0.07 }, 'gloss');
      for (let z = -long / 2 + 2.5; z < long / 2; z += 5)
        for (const x of [3, 7.5])
          still.box(0.5, 0.03, 1.4, 0xfff0d0, x, at(x) - 0.33, z, { rz: 0.07 }, 'glow');
    });
    for (let z = minZ + 12; z < maxZ; z += 21) {
      still.in({ x: maxX + 9, y: Y, z }, () => {
        still.cyl(0.17, 0.2, 3.4, WHITE, 0, 1.7, 0, 18, 'gloss');
        still.cyl(0.32, 0.34, 0.14, DARK, 0, 0.1, 0, 18, 'metal');
        for (const s of [-1, 1]) {
          still.bar([0, 3.3, 0], [-0.4, 5.5, s * 3.4], 0.1, WHITE, 'gloss', 12);
          still.bar([0, 3.3, 0], [-5, 5.2, s * 1.4], 0.08, WHITE, 'gloss', 12);
        }
      });
      this.solid(maxX + 9, z, 0.4, 0.4, Y, Y + 5.4);
    }
    // Bollards along the kerb, benches, trolleys and bins by the doors.
    for (let z = minZ + 3; z < maxZ - 2; z += 3) {
      still.cyl(0.09, 0.1, 0.9, STEEL, maxX + 11.4, Y + 0.5, z, 12, 'metal');
      fine.cyl(0.092, 0.092, 0.08, 0xf2f1ea, maxX + 11.4, Y + 0.82, z, 12, 'gloss');
    }
    for (const z of [-34, 8, 56]) {
      hall.trolleys(this.kits, { x: maxX + 1.2, y: Y + 0.06, z, ry: 0 }, 9);
      this.solid(maxX + 1.2, z + 1.1, 0.7, 3.4, Y, Y + 1);
      hall.bins(this.kits, { x: maxX + 0.7, y: Y + 0.06, z: z - 3, ry: Math.PI / 2 });
      this.solid(maxX + 0.7, z - 3, 0.5, 1.4, Y, Y + 1.1);
      still.in({ x: maxX + 1.4, y: Y + 0.06, z: z - 7, ry: Math.PI / 2 }, () => {
        for (let k = 0; k < 4; k++)
          soft(still, 2.4, 0.045, 0.1, 0.012, 0xa87a4c, { y: 0.46, z: -0.18 + k * 0.12 }, 'wood');
        for (const x of [-0.95, 0.95]) still.box(0.08, 0.44, 0.46, DARK, x, 0.22, 0, {}, 'metal');
      });
      this.solid(maxX + 1.4, z - 7, 0.5, 2.4, Y, Y + 0.5);
    }
  }
  /** Check-in, security, seats, the board and the belts. */
  private terminalHall(floor: number, top: number, doors: number[]) {
    const { minX, maxX, minZ, maxZ } = AIRPORT.terminal;
    const { m, kits, still, fine } = this;
    const cx = (minX + maxX) / 2,
      quarter = Math.PI / 2;
    const at = (x: number, z: number, ry = 0) => ({ x, y: floor, z, ry });
    const wall = (x: number, z: number, w: number, d: number, h: number) =>
      this.solid(x, z, w, d, floor, floor + h);
    for (let z = minZ + 10; z < maxZ; z += 20)
      for (const x of [minX + 11, maxX - 14]) {
        hall.pillar(kits, at(x, z), top - floor);
        wall(x, z, 0.7, 0.7, top - floor);
      }
    const lights = [minX + 8, cx, maxX - 8];
    for (let z = minZ + 10; z < maxZ; z += 10)
      for (const x of lights) this.in.light(x, top - 0.1, z, 1.2, 5, m.lightPanel!);
    // The ceiling: long timber slats, open where the lights are.
    for (let x = minX + 0.8; x < maxX; x += 0.8)
      if (lights.every((l) => Math.abs(l - x) > 0.85))
        for (let z = minZ + 15; z < maxZ; z += 30)
          still.box(0.07, 0.28, 29.98, 0xb8935f, x, top - 0.36, z, {}, 'matt');
    // Check-in islands on the kerb side, each desk with its screen, scale and belt.
    for (const [island, z] of [-3, 55].entries()) {
      for (let k = 0; k < 6; k++) {
        const dz = z - 8 + k * 4;
        hall.checkIn(kits, at(maxX - 10, dz, quarter), island * 6 + k + 1);
        wall(maxX - 10, dz, 0.9, 2.4, 1.1);
        wall(maxX - 10, dz - 2, 1.2, 1.2, 0.5);
      }
      hall.belt(kits, at(maxX - 11.8, z, quarter), 24);
      wall(maxX - 11.8, z, 1, 24, 0.6);
      still.in({ x: maxX - 10.4, y: floor + 4.2, z, ry: quarter }, () => {
        soft(still, 25, 0.8, 0.3, 0.04, NAVY);
        print(
          still,
          `solair ${island}`,
          [384, 40],
          6.4,
          0.66,
          plate('#1f3f66', '#f6d98a', `SOLAIR  CHECK-IN  ${island ? 'B' : 'A'}`),
          { z: 0.153 },
          true,
        );
        for (const x of [-12, -4, 4, 12])
          still.bar([x, 0.4, 0], [x, top - floor - 4.2, 0], 0.03, STEEL, 'metal');
      });
      // The lines for it: walked round, not through.
      for (const [from, to, off] of hall.queue(kits, at(maxX - 7.7, z, quarter), 16, 3))
        this.city.colliders.push({
          minX: maxX - 7.7 + off - 0.05,
          maxX: maxX - 7.7 + off + 0.05,
          minZ: z - to,
          maxZ: z - from,
          minY: floor,
          maxY: floor + 1,
        });
    }
    // Security: a glass line across the hall with an arch at each way through.
    for (let z = minZ + 1; z < maxZ - 1; z += 4) {
      const lane = doors.some((d) => Math.abs(d - z - 2) < 5);
      if (lane) continue;
      this.box(cx, floor + 1.25, z + 2, 0.05, 2.2, 3.9, m.glass!);
      still.box(0.12, 0.16, 4, STEEL, cx, floor + 0.08, z + 2, {}, 'metal');
      still.box(0.08, 0.06, 4, STEEL, cx, floor + 2.38, z + 2, {}, 'metal');
      for (const d of [0, 4]) still.box(0.1, 2.4, 0.08, STEEL, cx, floor + 1.2, z + d, {}, 'metal');
      wall(cx, z + 2, 0.12, 4, 2.4);
    }
    for (const z of doors) {
      hall.arch(kits, at(cx, z));
      for (const side of [-1, 1]) {
        wall(cx, z + side * 0.9, 0.7, 0.2, 2.4);
        hall.scanner(kits, at(cx, z + side * 2.6, side > 0 ? Math.PI : 0));
        wall(cx, z + side * 2.6, 2.2, 1.2, 1.4);
        wall(cx, z + side * 2.6, 5.4, 0.95, 0.76);
      }
      hall.hanging(
        kits,
        { x: cx + 3.4, y: floor + 3.5, z: z + (z === 30 ? 6 : 0), ry: quarter },
        'SECURITY   GATES 1-3',
        4.4,
        top - floor - 3.5,
      );
    }
    // Rows of seats by the gates, back to back.
    for (let z = minZ + 8; z < maxZ - 14; z += 6) {
      if (doors.some((d) => Math.abs(d - z) < 5)) continue;
      hall.seats(kits, at(minX + 7, z, quarter));
      wall(minX + 7, z, 1.6, 4, 0.95);
    }
    for (const [i, z] of doors.entries()) {
      hall.hanging(
        kits,
        { x: minX + 2.6, y: floor + 3.9, z, ry: quarter },
        `GATE ${i + 1}`,
        2.6,
        top - floor - 3.9,
        '#1f3f66',
        '#ffffff',
      );
      hall.gateDesk(kits, at(minX + 1.6, z + 4.4, quarter), i + 1);
      wall(minX + 1.6, z + 4.4, 0.7, 1.3, 1.1);
    }
    // The departures board, hung over the middle and read from both sides.
    still.in({ x: cx + 4, y: floor + 6.6, z: 30, ry: quarter }, () => {
      soft(still, 16.4, 4.3, 0.4, 0.05, BLACK, {}, 'metal');
      for (const ry of [0, Math.PI])
        print(
          still,
          'departures',
          [1400, 364],
          16,
          4.1,
          hall.departures,
          { z: ry ? -0.205 : 0.205, ry },
          true,
        );
      for (const x of [-7, 7])
        still.bar([x, 2.1, 0], [x, top - floor - 6.6, 0], 0.05, STEEL, 'metal');
    });
    // The café and its tables, and baggage reclaim going round.
    hall.cafe(kits, at(maxX - 5, maxZ - 9, -quarter), 6, 3);
    wall(maxX - 5, maxZ - 9, 3, 6, 1.1);
    for (const dz of [-13.5, -9.5, -5.5]) {
      hall.bistro(kits, at(maxX - 9.2, maxZ + dz, dz));
      wall(maxX - 9.2, maxZ + dz, 0.6, 0.6, 1.05);
    }
    const [bx, bz, radius, long] = [minX + 12, maxZ - 9, 1.7, 6];
    const carousel = new hall.Carousel(radius, long);
    carousel.group.position.set(bx, floor, bz);
    carousel.group.rotation.y = quarter;
    this.city.scene.add(carousel.group);
    this.city.moving.push(carousel);
    this.city.nearby.push({ object: carousel.group, x: bx, z: bz, range: 85 });
    hall.Carousel.housing(kits, at(bx, bz, quarter), radius, long, 1);
    wall(bx, bz, 4.9, long, 0.5);
    wall(bx, bz, 3.4, long + 4.8, 0.5);
    wall(bx, bz, 2.2, long + 2.2, 1.05);
    hall.hanging(
      kits,
      { x: bx, y: floor + 4.6, z: bz, ry: quarter },
      'BAGGAGE RECLAIM',
      4.4,
      top - floor - 4.6,
    );
    // Shops in the north wall, machines and posters along the south one.
    for (const [x, name, ground] of [
      [minX + 10, 'SOLAIR DUTY FREE', '#1f3f66'],
      [maxX - 9, 'HARBOUR NEWS', '#8c2f27'],
    ] as const) {
      hall.shopfront(kits, at(x, minZ + 0.25), 10, name, ground);
      wall(x, minZ + 0.9, 10.3, 1.4, 4.2);
      wall(x + 3.7, minZ + 1.8, 1.6, 0.6, 1);
      hall.poster(kits, { x: x - 3, y: floor + 8, z: minZ + 0.35 }, x > cx ? 0 : 1);
      hall.poster(kits, { x: x + 3, y: floor + 8, z: minZ + 0.35 }, x > cx ? 2 : 3);
    }
    for (const [i, x] of [cx + 4, cx + 5.1, cx - 3].entries()) {
      hall.vending(kits, at(x, maxZ - 0.7, Math.PI), i);
      wall(x, maxZ - 0.7, 1, 0.8, 2);
    }
    for (const [i, x] of [minX + 12, cx + 4.5, maxX - 6].entries())
      hall.poster(kits, { x, y: floor + 5.4, z: maxZ - 0.35, ry: Math.PI }, i + 1);
    for (const [x, z, ry] of [
      [maxX - 0.7, -28, -quarter],
      [maxX - 0.7, 38, -quarter],
      [minX + 0.7, 40, quarter],
      [cx - 0.6, minZ + 15, -quarter],
    ] as const) {
      hall.bins(kits, at(x, z, ry));
      wall(x, z, 0.5, 1.4, 1.05);
    }
    hall.trolleys(kits, at(minX + 17, maxZ - 13, 0), 8);
    wall(minX + 17, maxZ - 12, 0.7, 3.2, 1);
    // Clocks over the security line.
    fine.in({ x: cx, y: floor + 3.1, z: 55, ry: quarter }, () => {
      for (const s of [1, -1])
        fine.cyl(0.3, 0.3, 0.05, s > 0 ? BLACK : WHITE, 0, 0, s * 0.02, 24, 'gloss', {
          rx: quarter,
        });
    });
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
    const { still, fine } = this;
    // A shaft cast in lifts, chamfered at its corners, with a slot of glass up each face.
    still.in({ x, y: Y, z }, () => {
      const tall = deck - Y;
      for (const ry of [0, Math.PI / 2])
        still.box(5.6, tall, 7, 0xcdcac1, 0, tall / 2, 0, { ry }, 'plaster');
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          still.box(
            1.0,
            tall,
            1.0,
            0xcdcac1,
            sx * 2.8,
            tall / 2,
            sz * 2.8,
            { ry: Math.PI / 4 },
            'plaster',
          );
      for (let k = 0; k < 4; k++)
        still.in({ ry: (k * Math.PI) / 2 }, () => {
          for (let y = 6.4; y < tall; y += 3.4)
            still.box(5.62, 0.05, 0.02, 0x8f8c84, 0, y, 3.5, {}, 'matt');
          still.box(1.5, tall - 6, 0.06, NAVY, 0, tall / 2 + 2.4, 3.5, {}, 'gloss');
          for (let y = 5.6; y < tall - 2; y += 3.4) {
            still.box(1.1, 2.7, 0.1, 0x26343e, 0, y + 1.4, 3.5, {}, 'china');
            still.box(1.2, 0.1, 0.16, STEEL, 0, y, 3.52, {}, 'metal');
          }
        });
      // The house at its foot.
      still.box(13, 4, 13, 0xd9d6cd, 0, 2, 0, {}, 'plaster');
      still.box(13.3, 0.4, 13.3, WHITE, 0, 3.98, 0, {}, 'gloss');
      still.box(13.1, 0.5, 13.1, 0x77746d, 0, 0.25, 0, {}, 'stone');
      for (let k = 0; k < 4; k++)
        still.in({ ry: (k * Math.PI) / 2 }, () => {
          for (const wx of k ? [-4.4, -1.5, 1.5, 4.4] : [-4.4, 4.4]) {
            still.box(2.2, 1.5, 0.08, 0x26343e, wx, 2.2, 6.5, {}, 'china');
            for (const e of [-1.12, 0, 1.12])
              still.box(0.07, 1.56, 0.14, WHITE, wx + e, 2.2, 6.52, {}, 'gloss');
            for (const y of [1.42, 2.98])
              still.box(2.4, 0.08, 0.2, WHITE, wx, y, 6.54, {}, 'gloss');
          }
        });
    });
    this.solid(x, z, 7, 7, Y, deck);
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
    yard.towerCab(this.kits, { x, y: deck + 0.3, z }, (turn, wide) => {
      // Canted glass, seen from both sides.
      const [low, high, sill, head] = [wide * 0.468, wide * 0.532, 1.4, 4.25];
      const corner = (u: number, up: number): [number, number, number] => {
        const out = up ? high : low;
        return [
          Math.cos(turn) * u * out + Math.sin(turn) * out,
          up ? head : sill,
          -Math.sin(turn) * u * out + Math.cos(turn) * out,
        ];
      };
      const [a, b, c, d] = [corner(-1, 0), corner(1, 0), corner(1, 1), corner(-1, 1)];
      const pane = new THREE.BufferGeometry();
      pane.setAttribute(
        'position',
        new THREE.Float32BufferAttribute([a, b, c, a, c, d, a, c, b, a, d, c].flat(), 3),
      );
      pane.setAttribute('uv', new THREE.Float32BufferAttribute(new Array<number>(24).fill(0), 2));
      pane.computeVertexNormals();
      this.city.airfield.add(pane, m.glass!, x, deck + 0.3, z);
    });
    this.solid(x, z, 11, 11, deck, deck + 5);
    // The lift: from the door at the foot to the balcony.
    const door = z + 6.56;
    const lift = (kit: Kit) => {
      kit.box(1.9, 2.5, 0.16, DARK, 0, 1.25, 0, {}, 'metal');
      for (const s of [-1, 1])
        kit.box(0.74, 2.3, 0.05, 0xb9c0c4, s * 0.38, 1.17, 0.08, {}, 'metal');
      kit.box(0.02, 2.3, 0.06, BLACK, 0, 1.17, 0.085);
      soft(kit, 0.16, 0.34, 0.05, 0.015, STEEL, { x: 1.15, y: 1.2, z: 0.02 }, 'metal');
      for (const y of [1.14, 1.27])
        kit.cyl(0.03, 0.03, 0.02, 0xffd98a, 1.15, y, 0.05, 12, 'lamp', { rx: Math.PI / 2 });
    };
    still.in({ x, y: Y, z: door }, () => {
      lift(still);
      soft(still, 4, 0.18, 1.8, 0.04, NAVY, { y: 3, z: 0.8 });
      for (const s of [-1, 1])
        still.bar([s * 1.8, 0, 1.5], [s * 1.8, 3, 1.5], 0.05, STEEL, 'metal', 10);
      print(
        fine,
        'tower',
        [256, 48],
        2.4,
        0.45,
        plate('#1f3f66', '#ffffff', 'CONTROL TOWER'),
        { y: 3.34, z: 1.5 },
        true,
      );
    });
    still.in({ x, y: deck + 0.3, z: z + 5.42 }, () => {
      soft(still, 2.2, 2.7, 0.7, 0.04, WHITE, { y: 1.35, z: -0.4 });
      lift(still);
    });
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
    this.lay(x, z, depth, width, this.floors.sealed, 0.04);
    const { still, kits } = this;
    const tall = eaves - Y,
      rise = 5;
    for (const side of [minZ, maxZ]) {
      this.solid(x, side, depth, 0.5, Y, eaves);
      const { bottom, top } = hangar.WINDOWS;
      this.box(x, Y + (bottom + top) / 2, side, depth, top - bottom, 0.05, m.glass!);
    }
    this.solid(maxX, z, 0.5, width, Y, eaves);
    still.in({ x, y: Y, z }, () => {
      hangar.hangarShell(kits, { depth, width, eaves: tall, rise });
      hangar.hangarStores(
        kits,
        (dx, dz, w, d, h) => this.solid(x + dx, z + dz, w, d, Y, Y + h),
        number,
      );
      // The vault: a shell with some thickness, seamed on top, its gable at the back.
      still.add(hangar.vault(width / 2, rise, 0.5), 0xaeb6b8, { y: tall, sx: depth + 2 }, 'metal');
      const seam = hangar.vault(width / 2 + 0.5, rise + 0.02, 0.06);
      for (let k = 0; k <= 36; k++)
        still.add(
          seam,
          0x8b959a,
          { x: -depth / 2 - 0.8 + (k * (depth + 1.6)) / 36, y: tall + 0.5, sx: 0.06 },
          'metal',
        );
      still.add(
        hangar.gable(width / 2, rise),
        0xb9c0c2,
        { x: depth / 2, y: tall, sx: 0.4 },
        'metal',
      );
    });
    this.city.colliders.push({ minX, maxX, minZ, maxZ, minY: eaves + 2.6, maxY: eaves + rise });
    this.city.solids.push({ minX, maxX, minZ, maxZ, minY: eaves + 3.6, maxY: eaves + rise });
    this.city.rooms.push({ minX, maxX, minZ, maxZ, floor: Y, ceiling: eaves + 2 });
    // The doors, slid back to either side of the opening, on the rails they run along.
    for (const side of [-1, 1])
      for (const k of [0, 1]) {
        const dx = minX - 0.4 - k * 0.5,
          dz = z + side * (width / 2 + 2.5 - k * 1.4);
        hangar.doorLeaf(kits, 6, tall, { x: dx, y: Y, z: dz, ry: Math.PI / 2 }, `${number}`);
        this.solid(dx, dz, 0.35, 6, Y, eaves);
        still.box(0.08, 0.02, width + 11, DARK, dx, Y + 0.055, z, {}, 'metal');
        still.box(0.4, 0.3, width + 11, DARK, dx, eaves + 0.16, z, {}, 'metal');
      }
    hangar.hangarName(kits, { x: minX - 1.35, y: eaves + 2, z, ry: -Math.PI / 2 }, number);
    // Along the back wall: benches and tool chests, shelves; staging and crates at the side.
    for (let k = 0; k < 3; k++) {
      const bz = minZ + 9 + k * 9;
      hangar.bench(kits, { x: maxX - 1.4, y: Y + 0.02, z: bz, ry: -Math.PI / 2 }, k);
      this.solid(maxX - 1.4, bz, 1.4, 5, Y, Y + 1.01);
      hangar.toolChest(kits, { x: maxX - 1.2, y: Y + 0.02, z: bz + 4.3, ry: -Math.PI / 2 });
      this.solid(maxX - 1.2, bz + 4.3, 1, 1.6, Y, Y + 1.2);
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
    hangar.staging(kits, { x: sx, y: Y, z: sz }, 3, 4.6);
    this.city.surfaces.add({
      minX: sx - 3,
      maxX: sx + 3,
      minZ: sz - 1.2,
      maxZ: sz + 1.2,
      y: Y + 3,
    });
    this.in.flightX(sx - 7.6, sx - 3, sz - 1.2, sz + 1.2, Y, Y + 3, m.metal!);
    const cases = [
      [6, 3, 1.6],
      [8, 3.2, 1.3],
      [6.4, 5.2, 1.2],
    ] as const;
    still.in({ y: Y + 0.02 }, () => hangar.crates(kits, { x: minX, z: minZ }, cases));
    for (const [dx, dz, s] of cases) this.solid(minX + dx, minZ + dz, s, s, Y, Y + s);
  }
  private fuelFarm() {
    const { x, z } = AIRPORT.fuel;
    for (const dx of [-12, 12])
      for (const dz of [-13, 13]) {
        const tx = x + dx,
          tz = z + dz;
        const n = (dx > 0 ? 2 : 1) + (dz > 0 ? 2 : 0);
        yard.tank(this.kits, { x: tx, y: Y, z: tz, ry: n * 1.3 }, 6.4, 8, n);
        yard.pipe(
          this.kits,
          [
            [tx - Math.sign(dx) * 5.9, Y + 0.55, tz],
            [x + Math.sign(dx) * 0.6, Y + 0.55, tz],
          ],
          0.13,
          YELLOW,
        );
        yard.valve(this.kits, x + Math.sign(dx) * 3.4, Y + 0.55, tz, 0.14);
        // Round enough for a car: a cross of two boxes rather than one square.
        this.solid(tx, tz, 12.6, 6, Y, Y + 8.2);
        this.solid(tx, tz, 6, 12.6, Y, Y + 8.2);
      }
    for (const side of [-1, 1]) {
      yard.pipe(
        this.kits,
        [
          [x + side * 0.6, Y + 0.55, z + side * -13],
          [x + side * 0.6, Y + 0.55, z + side * 13],
        ],
        0.13,
        YELLOW,
      );
      yard.valve(this.kits, x + side * 0.6, Y + 0.55, z + side * 6, 0.14, true);
    }
    this.lay(x, z + 4, 42, 52, this.floors.apron, 0.03);
    yard.pumpSkid(this.kits, { x, y: Y, z });
    this.solid(x, z, 2, 3, Y, Y + 1.8);
    yard.bowser(this.kits, { x: x + 12, y: Y + 0.02, z: z + 27, ry: Math.PI / 2 });
    this.solid(x + 12.1, z + 27, 9.1, 2.5, Y, Y + 3);
    const { still } = this;
    still.in({ x: x + 19.5, y: Y, z, ry: Math.PI / 2 }, () => {
      for (const s of [-3.4, 3.4]) still.bar([s, 0, 0], [s, 3.7, 0], 0.06, STEEL, 'metal', 10);
      print(
        still,
        'fuel farm',
        [512, 128],
        7,
        1.75,
        plate('#c3241b', '#ffffff', 'AVIATION FUEL', 'NO SMOKING  NO NAKED LIGHTS'),
        {
          y: 2.75,
          z: 0.08,
        },
      );
      soft(still, 7.1, 1.85, 0.08, 0.02, STEEL, { y: 2.75, z: 0.03 }, 'metal');
    });
  }
  /** Containers in rows, stacked two and three high, under a gantry. */
  private cargoYard() {
    const { minX, maxX, minZ, maxZ } = AIRPORT.cargo;
    this.lay(
      (minX + maxX) / 2,
      (minZ + maxZ) / 2,
      maxX - minX,
      maxZ - minZ,
      this.floors.apron,
      0.03,
    );
    const lines = [
      [0x9c3b2a, 'BAYLINE'],
      [0x2b5a86, 'NORTHWAKE'],
      [0x3a7048, 'VERDANT'],
      [0xb98327, 'SOLAIR CARGO'],
      [0x666c72, 'KESTREL'],
    ] as const;
    let n = 0;
    for (const x of [minX + 9, minX + 25, minX + 41, minX + 57])
      for (const z of [minZ + 14, minZ + 40, minZ + 92, minZ + 118, minZ + 144]) {
        const high = 1 + ((n * 7) % 3);
        for (let k = 0; k < high; k++) {
          const [color, line] = lines[(n + k * 2) % lines.length]!;
          const turned = (n + k) % 2 ? Math.PI : 0;
          yard.container(
            this.kits,
            { x, y: Y + 0.03 + k * 2.62, z, ry: turned },
            color,
            line,
            (n * 3 + k) % 6,
          );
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
    for (const x of [minX + 6, maxX - 6])
      for (const dz of [-5, 5]) this.solid(x, gz + dz, 0.8, 0.8, Y, Y + 12);
    yard.gantry(this.kits, { x: (minX + maxX) / 2, y: Y, z: gz }, (maxX - minX) / 2 - 6, 8);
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
        Y + 1.64,
        z0 + ((z1 - z0) * k) / posts,
        0.08,
        3.28,
        0.08,
        this.m.metal!,
      );
    for (const h of [0.12, 2.75])
      this.box(cx, Y + h, cz, along ? length : 0.05, 0.05, along ? 0.05 : length, this.m.metal!);
    this.box(cx, Y + 1.43, cz, along ? length : 0.01, 2.6, along ? 0.01 : length, this.link);
    // Three strands of wire over it.
    for (const h of [2.95, 3.1, 3.25])
      this.box(cx, Y + h, cz, along ? length : 0.012, 0.012, along ? 0.012 : length, this.m.metal!);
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
      yard.gatehouse(this.kits, { x: gate.x + 3, y: Y, z: gate.z - 9 });
      this.box(gate.x + 3, Y + 1.8, gate.z - 9, 2.1, 1.3, 2.1, this.m.glass!);
      this.solid(gate.x + 3, gate.z - 9, 2.2, 2.2, Y, Y + 2.8);
      yard.barrier(this.kits, { x: gate.x, y: Y, z: gate.z - 7.4 });
      this.solid(gate.x, gate.z - 7.4, 0.42, 0.42, Y, Y + 1.1);
    }
  }
  /** An airliner at its gate, nose to the terminal, with the bridge out to its door. */
  private airliner(x: number, z: number, livery: number) {
    const axis = Y + 4.1,
      radius = 1.95;
    airliner(this.kits, { x, y: axis, z }, livery);
    for (const side of [-1, 1]) this.solid(x + 0.4, z + side * 6.1, 4.2, 2, Y + 0.6, Y + 3);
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
  /** From the terminal's upper wall to the aircraft's forward door. */
  private jetBridge(doorX: number, doorZ: number, height: number) {
    const wall = AIRPORT.terminal.minX,
      z = doorZ - 3.2;
    const length = wall - doorX;
    jetBridge(this.kits, { x: wall, y: height, z }, length, height - Y, doorZ - z);
    this.solid(doorX + length / 2 + 0.6, z, length + 1.2, 2.4, height, height + 2.5);
    this.solid(doorX, doorZ - 1, 2.6, 2.4, height, height + 2.6);
    this.solid(doorX + 4, z, 0.9, 3.2, Y, height);
  }
  /** Baggage trains, a stair truck, cones and fire extinguishers about the gates. */
  private groundEquipment() {
    for (const [n, { x, z, low }] of FREIGHT.entries()) {
      (low ? yard.netted : yard.freight)(this.kits, { x, y: Y + 0.02, z }, n);
      this.solid(x, z, FREIGHT_SIZE.x, FREIGHT_SIZE.z, Y, Y + (low ? 1.22 : 2.22));
    }
    for (const [x, z] of [
      [-1096, 32],
      [-1096, 92],
    ] as const) {
      yard.tug(this.kits, { x, y: Y + 0.02, z, ry: Math.PI });
      this.solid(x, z, 1.5, 2.6, Y, Y + 1.2);
      for (let k = 1; k <= 3; k++) {
        const cz = z - k * 3.75;
        yard.cart(this.kits, { x, y: Y + 0.02, z: cz, ry: Math.PI }, k);
        this.solid(x, cz, 1.6, 2.8, Y, Y + 2.1);
      }
    }
    // A stair truck, parked out of the way: up the steps to the landing over its cab.
    const { still } = this;
    this.in.flight(-1102, -1099.6, 112, 118.6, Y, Y + 3.1, this.grey);
    this.city.surfaces.add({ minX: -1102, maxX: -1099.6, minZ: 118.6, maxZ: 120.6, y: Y + 3.1 });
    yard.stairTruck(this.kits, { x: -1100.8, y: Y + 0.02, z: 120.8 });
    this.solid(-1100.8, 121, 2.4, 3.1, Y, Y + 2.1);
    still.box(2.4, 0.1, 2, STEEL, -1100.8, Y + 3.04, 119.6, {}, 'metal');
    for (const x of [-1102, -1099.6]) {
      rail(
        still,
        [
          [x, Y + 0.1, 112.2],
          [x, Y + 3.1, 118.6],
          [x, Y + 3.1, 120.6],
        ],
        YELLOW,
      );
      still.bar([x, Y + 0.05, 112], [x, Y + 2.95, 118.6], 0.09, DARK, 'metal', 4);
      still.bar([x, Y + 0.8, 119.4], [x, Y + 3, 120.4], 0.06, DARK, 'metal');
    }
    for (const [x, z] of [
      [-1137, 17],
      [-1137, -17],
      [-1137, 45],
      [-1137, 79],
      [-1101, -7],
      [-1101, 55],
    ] as const)
      yard.cone(this.still, { x, y: Y + 0.02, z });
  }
}

/** Put the airport on its island; returns the roads that lead to it, to be laid. */
export function buildAirport(city: City): Route[] {
  return new AirportBuilder(city).build();
}
