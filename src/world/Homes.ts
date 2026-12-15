import * as THREE from 'three';
import type { City } from './City.js';
import type { Solid } from '../core/types.js';
import { InteriorBuilder } from './Interiors.js';
import {
  HOME_PLOTS,
  HOUSE,
  SUBURB,
  homeDesk,
  homeDoor,
  GARAGE,
  garageFront,
  garageKeypad,
  garageRect,
  homeInterior,
  homeWardrobe,
  type HomePlot,
} from '../../shared/homes.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const SIDING = [0xe9e1cf, 0xb9d3d8, 0xf0c9b4, 0xc9d6b6, 0xd8c6e4, 0xf1e3a8];
const ROOFS = [0x4a5560, 0x7b4b3a, 0x3f4f46, 0x5a4a6a];

/** One house: its door can lock, and its name plate repaints when the owner changes. */
export interface House {
  plot: HomePlot;
  door: THREE.Mesh;
  collider: { enabled: boolean };
  solid: Solid;
  sign: THREE.Mesh;
  owner: string | null;
  open: number;
}

function paintPlate(text: string, owned: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = owned ? '#132029' : '#2b2f33';
  ctx.fillRect(0, 0, 1024, 192);
  ctx.strokeStyle = owned ? '#c1ee80' : '#7b858c';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 164);
  ctx.fillStyle = owned ? '#f4f1de' : '#b9c1c6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 92;
  ctx.font = `800 ${size}px Arial`;
  while (ctx.measureText(text).width > 920 && size > 40) ctx.font = `800 ${(size -= 4)}px Arial`;
  ctx.fillText(text, 512, 100);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Solstice Heights: two rows of single-storey houses along an avenue east of downtown.
 * Every house is walk-in: an open-plan room with a bed, a desk with the laptop used to
 * save, a wardrobe, a sofa and a kitchen. The front door only opens for the owner.
 */
export class Neighborhood {
  readonly houses: House[] = [];
  private readonly plateMaterials: THREE.MeshStandardMaterial[] = [];
  /** Plates are painted once the page can draw text (like the city's other signs). */
  private painted = false;
  private readonly city: City;
  constructor(city: City) {
    this.city = city;
    const b = new InteriorBuilder(city),
      m = city.materials;
    const material = (
      color: number,
      roughness = 0.85,
      extra: THREE.MeshStandardMaterialParameters = {},
    ) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
    const sidings = SIDING.map((c) => material(c));
    const roofs = ROOFS.map((c) => material(c, 0.9));
    const trim = material(0xf6f4ee, 0.6);
    const doorMaterial = material(0x6b3f2a, 0.55);
    const lawn = material(0x6f9a4a, 1);
    const fabric = [material(0x3d5a80, 0.95), material(0x9a4d4d, 0.95), material(0x51705a, 0.95)];
    const linen = material(0xf2efe6, 0.9);
    const screen = material(0x0f1b22, 0.3, { emissive: 0x6fd0ff, emissiveIntensity: 1.4 });
    const counter = material(0xd9d4c7, 0.4);
    const rug = material(0xb98f5c, 1);
    const keypad = material(0x0f1b22, 0.3, { emissive: 0xffb347, emissiveIntensity: 1.6 });
    city.reserved.push({ x: SUBURB.x, z: SUBURB.z, radius: SUBURB.radius });
    // Entrance arch where the avenue leaves the city.
    city.addSign(
      SUBURB.name,
      '#c1ee80',
      SUBURB.street.fromX + 24,
      7.6,
      SUBURB.street.z,
      16,
      2,
      Math.PI / 2,
    );
    for (const side of [-1, 1])
      b.block(
        SUBURB.street.fromX + 23.7,
        SUBURB.street.fromX + 24.3,
        0,
        8.4,
        SUBURB.street.z + side * 8.3 - 0.3,
        SUBURB.street.z + side * 8.3 + 0.3,
        m.metal,
      );
    for (const plot of HOME_PLOTS) {
      const f = plot.facing;
      const x0 = plot.x - HOUSE.width / 2,
        x1 = plot.x + HOUSE.width / 2;
      const front = plot.z + (f * HOUSE.depth) / 2,
        back = plot.z - (f * HOUSE.depth) / 2;
      const zMin = Math.min(front, back),
        zMax = Math.max(front, back);
      const floor = SUBURB.elevation + HOUSE.floor,
        top = floor + HOUSE.height;
      const siding = sidings[plot.id % sidings.length];
      const door = homeDoor(plot);
      const half = HOUSE.door / 2;
      const windowsFront = [
        { from: plot.x - 5, to: plot.x - 2.2, bottom: floor + 1, top: floor + 2.4 },
        { from: door.x - half, to: door.x + half, bottom: floor - 0.1, top: floor + 2.4 },
      ];
      const windowBack = [
        { from: plot.x - 1.5, to: plot.x + 1.5, bottom: floor + 1, top: floor + 2.4 },
      ];
      const windowSide = [
        { from: plot.z - 1.2, to: plot.z + 1.2, bottom: floor + 1, top: floor + 2.4 },
      ];
      // Lot: lawn, a path to the street, and the garage with its driveway.
      city.box(plot.x + 2, SUBURB.elevation + 0.02, plot.z + f * 3, 30, 0.04, 22, lawn);
      city.box(door.x, SUBURB.elevation + 0.05, front + f * 5.5, 1.6, 0.05, 11, m.pavement);
      this.garage(plot, b, siding, roofs[plot.id % roofs.length], trim, keypad);
      b.slab(
        { minX: x0, maxX: x1, minZ: zMin, maxZ: zMax },
        floor,
        m.parquet,
        null,
        [],
        HOUSE.floor,
      );
      b.wallX(front, x0, x1, floor, top, m.plaster, siding, f, windowsFront, HOUSE.wall);
      b.wallX(back, x0, x1, floor, top, m.plaster, siding, -f as 1 | -1, windowBack, HOUSE.wall);
      b.wallZ(x0, zMin, zMax, floor, top, m.plaster, siding, -1, windowSide, HOUSE.wall);
      b.wallZ(x1, zMin, zMax, floor, top, m.plaster, siding, 1, windowSide, HOUSE.wall);
      // Glass in the window openings; it does not collide.
      for (const w of [windowsFront[0]])
        b.block(w.from, w.to, w.bottom, w.top, front - 0.03, front + 0.03, m.glass, false);
      b.block(
        windowBack[0].from,
        windowBack[0].to,
        floor + 1,
        floor + 2.4,
        back - 0.03,
        back + 0.03,
        m.glass,
        false,
      );
      for (const x of [x0, x1])
        b.block(
          x - 0.03,
          x + 0.03,
          floor + 1,
          floor + 2.4,
          plot.z - 1.2,
          plot.z + 1.2,
          m.glass,
          false,
        );
      // Roof: a slab with an overhang, and a low hipped cap that reads as a pitched roof.
      const roof = roofs[plot.id % roofs.length];
      b.slab(
        { minX: x0 - 0.5, maxX: x1 + 0.5, minZ: zMin - 0.5, maxZ: zMax + 0.5 },
        top + 0.25,
        roof,
        m.ceiling,
        [],
        0.25,
      );
      for (let step = 0; step < 3; step++) {
        const inset = 1 + step * 1.6;
        city.box(
          plot.x,
          top + 0.45 + step * 0.4,
          plot.z,
          HOUSE.width + 1 - inset * 2,
          0.4,
          HOUSE.depth + 1 - inset * 2,
          roof,
        );
      }
      b.room(homeInterior(plot), floor, top);
      b.light(plot.x - 3, top, plot.z, 1.2, 1.2, m.lightPanel);
      b.light(plot.x + 3, top, plot.z, 1.2, 1.2, m.lightPanel);
      // Porch step and door frame.
      city.box(door.x, SUBURB.elevation + 0.1, front + f * 0.7, HOUSE.door + 0.8, 0.2, 1.2, trim);
      // Furniture, laid out relative to the back wall so both rows mirror correctly.
      const desk = homeDesk(plot);
      b.block(desk.x - 0.9, desk.x + 0.9, floor, floor + 0.76, desk.z - 0.4, desk.z + 0.4, m.wood);
      city.box(desk.x, floor + 0.9, desk.z - f * 0.1, 0.62, 0.38, 0.04, screen);
      city.box(desk.x, floor + 0.775, desk.z + f * 0.12, 0.6, 0.02, 0.4, m.dark);
      b.block(
        desk.x - 0.3,
        desk.x + 0.3,
        floor,
        floor + 0.5,
        desk.z + f * 0.8 - 0.25,
        desk.z + f * 0.8 + 0.25,
        m.dark,
      );
      const bedX = plot.x - 0.6,
        bedZ = back + f * 1.4;
      b.block(bedX - 1, bedX + 1, floor, floor + 0.5, bedZ - 1.1, bedZ + 1.1, m.wood);
      city.box(bedX, floor + 0.6, bedZ + f * 0.25, 1.9, 0.2, 1.6, fabric[plot.id % fabric.length]);
      city.box(bedX, floor + 0.65, bedZ - f * 0.75, 1.6, 0.18, 0.45, linen);
      const wardrobe = homeWardrobe(plot);
      b.block(
        wardrobe.x - 0.4,
        wardrobe.x + 0.4,
        floor,
        floor + 2.2,
        wardrobe.z - 0.9,
        wardrobe.z + 0.9,
        m.wood,
      );
      const sofaZ = plot.z + f * 2.4;
      b.block(
        plot.x - 4.8,
        plot.x - 2.4,
        floor,
        floor + 0.45,
        sofaZ - 0.45,
        sofaZ + 0.45,
        fabric[(plot.id + 1) % 3],
      );
      b.block(
        plot.x - 4.8,
        plot.x - 2.4,
        floor,
        floor + 0.85,
        sofaZ + f * 0.35 - 0.12,
        sofaZ + f * 0.35 + 0.12,
        fabric[(plot.id + 1) % 3],
      );
      city.box(plot.x - 3.6, floor + 0.01, plot.z + f * 0.6, 3.2, 0.02, 2.2, rug);
      b.block(
        plot.x + 3.6,
        plot.x + 6.6,
        floor,
        floor + 0.92,
        back + f * 0.3,
        back + f * 0.95,
        counter,
      );
      // The door: hinged at the edge of its opening, it swings in when the owner is near.
      const panel = new THREE.Mesh(BOX, doorMaterial);
      panel.scale.set(HOUSE.door - 0.04, 2.46, 0.08);
      panel.position.set(HOUSE.door / 2 - 0.02, 0, 0);
      panel.castShadow = true;
      const hinge = new THREE.Group();
      hinge.position.set(door.x - half, floor + 1.25, front - f * 0.05);
      hinge.add(panel);
      hinge.userData.facing = f;
      city.scene.add(hinge);
      const collider = {
        minX: door.x - half,
        maxX: door.x + half,
        minZ: front - 0.25,
        maxZ: front + 0.25,
        minY: floor - 0.2,
        maxY: floor + 2.5,
        enabled: true,
      };
      city.dynamicColliders.push(collider);
      const solid: Solid = {
        minX: door.x - half,
        maxX: door.x + half,
        minY: floor,
        maxY: floor + 2.5,
        minZ: front - 0.2,
        maxZ: front + 0.2,
        enabled: true,
      };
      city.solids.push(solid);
      // Name plate above the door, facing the street.
      const plate = new THREE.MeshStandardMaterial({
        roughness: 0.5,
        emissive: 0xffffff,
        emissiveIntensity: 0.5,
      });
      this.plateMaterials.push(plate);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.79), plate);
      sign.position.set(plot.x - 1, floor + 2.95, front + f * 0.17);
      sign.rotation.y = f > 0 ? 0 : Math.PI;
      city.scene.add(sign);
      // A mailbox by the path.
      city.box(door.x + 1.6, SUBURB.elevation + 0.6, front + f * 10.4, 0.12, 1.2, 0.12, m.metal);
      city.box(
        door.x + 1.6,
        SUBURB.elevation + 1.28,
        front + f * 10.4,
        0.36,
        0.3,
        0.5,
        roofs[(plot.id + 2) % roofs.length],
      );
      const house: House = { plot, door: panel, collider, solid, sign, owner: null, open: 0 };
      this.houses.push(house);
      this.setOwner(plot.id, null);
    }
  }
  /**
   * Three open bays beside the house, a driveway out to the avenue and a keypad post. The
   * walls collide; the floor is flush so cars roll straight in.
   */
  private garage(
    plot: HomePlot,
    b: InteriorBuilder,
    siding: THREE.Material,
    roof: THREE.Material,
    trim: THREE.Material,
    keypad: THREE.Material,
  ) {
    const m = this.city.materials;
    const f = plot.facing;
    const r = garageRect(plot);
    const front = garageFront(plot),
      back = front - f * GARAGE.depth;
    const ground = SUBURB.elevation,
      top = ground + GARAGE.height;
    const cx = (r.minX + r.maxX) / 2,
      cz = (r.minZ + r.maxZ) / 2,
      width = r.maxX - r.minX;
    this.city.box(cx, ground + 0.03, cz, width, 0.04, GARAGE.depth, m.concreteFloor);
    // Driveway from the open front to the avenue.
    const apron = 14 - 3.8;
    this.city.box(cx, ground + 0.05, front + (f * apron) / 2, width, 0.06, apron, m.concreteFloor);
    for (let bay = 1; bay < GARAGE.bays; bay++)
      this.city.box(
        r.minX + bay * GARAGE.bay,
        ground + 0.06,
        cz,
        0.12,
        0.01,
        GARAGE.depth - 0.8,
        trim,
      );
    b.wallX(back, r.minX, r.maxX, ground, top, m.plaster, siding, -f as 1 | -1, [], GARAGE.wall);
    b.wallZ(r.minX, r.minZ, r.maxZ, ground, top, m.plaster, siding, -1, [], GARAGE.wall);
    b.wallZ(r.maxX, r.minZ, r.maxZ, ground, top, m.plaster, siding, 1, [], GARAGE.wall);
    // The rolled-up door over the opening: high enough for every car, so it does not collide.
    b.block(r.minX, r.maxX, top - 0.5, top, front - 0.2, front + 0.2, trim, false);
    b.slab(
      { minX: r.minX - 0.35, maxX: r.maxX + 0.35, minZ: r.minZ - 0.35, maxZ: r.maxZ + 0.35 },
      top + 0.2,
      roof,
      m.ceiling,
      [],
      0.2,
    );
    b.light(cx, top, cz, 1.4, 1.4, m.lightPanel);
    // The keypad post: walk up to it to manage the garage.
    const pad = garageKeypad(plot);
    b.block(pad.x - 0.08, pad.x + 0.08, ground, ground + 1.05, pad.z - 0.08, pad.z + 0.08, m.metal);
    this.city.box(pad.x, ground + 1.15, pad.z, 0.34, 0.26, 0.12, m.metal);
    this.city.box(pad.x, ground + 1.15, pad.z + f * 0.065, 0.26, 0.18, 0.01, keypad);
  }
  /** Repaint a house's name plate: "MAYA'S HOUSE", or "AVAILABLE" when nobody lives there. */
  setOwner(plotId: number, name: string | null) {
    const house = this.houses[plotId];
    if (!house || (house.owner === name && house.sign.userData.painted)) return;
    house.owner = name;
    if (!this.painted) return;
    house.sign.userData.painted = true;
    const material = house.sign.material as THREE.MeshStandardMaterial;
    material.map?.dispose();
    const texture = paintPlate(name ? `${name.toUpperCase()}'S HOUSE` : 'AVAILABLE', !!name);
    material.map = texture;
    material.emissiveMap = texture;
    material.needsUpdate = true;
  }
  /** Paint every name plate; called when the city is dressed after loading. */
  paint() {
    this.painted = true;
    for (const house of this.houses) {
      house.sign.userData.painted = false;
      this.setOwner(house.plot.id, house.owner);
    }
  }
  /**
   * Doors open for their owner standing close by, and stay shut and solid for everyone
   * else. `home` is the local player's plot (-1 when they have none).
   */
  update(dt: number, home: number, x: number, z: number) {
    for (const house of this.houses) {
      const door = homeDoor(house.plot);
      const near = Math.hypot(x - door.x, z - door.z) < 3.2;
      const unlocked = house.plot.id === home;
      const target = unlocked && near ? 1 : 0;
      house.open +=
        Math.sign(target - house.open) * Math.min(Math.abs(target - house.open), dt * 3);
      house.door.parent!.rotation.y = house.plot.facing * house.open * 1.45;
      // Once the owner is inside or at the door, the doorway is passable.
      house.collider.enabled = house.solid.enabled = !(unlocked && house.open > 0.35);
    }
  }
  /** The locked house the player is standing at, for a prompt. */
  lockedDoorNear(home: number, x: number, z: number) {
    for (const house of this.houses) {
      if (house.plot.id === home) continue;
      const door = homeDoor(house.plot);
      if (Math.hypot(x - door.x, z - door.z) < 2.6) return house;
    }
    return null;
  }
}
