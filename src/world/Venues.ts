import * as THREE from 'three';
import type { City } from './City.js';
import { InteriorBuilder, type Rect } from './Interiors.js';
import { PRISM } from './Architecture.js';
import type { Position2D, Solid, Bounds } from '../core/types.js';

export interface Point3 {
  x: number;
  y: number;
  z: number;
}
export interface StaffSpot extends Point3 {
  role: 'clerk' | 'teller' | 'guard' | 'banker';
  angle: number;
  /** Gunsmiths keep a pistol under the counter. */
  armed?: boolean;
}
/** A walk-in place with gameplay hooks: who works there and where things happen. */
export interface Venue {
  id: string;
  kind: 'bank' | 'store' | 'pizzeria' | 'safehouse' | 'gunshop' | 'clothes' | 'lab';
  name: string;
  /** Map icon and street door position. */
  x: number;
  z: number;
  door: Point3;
  interior: Rect & { floor: number; ceiling: number };
  staff: StaffSpot[];
  /** Counter / keypad / bed: where the player presses E. */
  counter: Point3;
  vault?: {
    door: THREE.Group;
    hinge: Point3;
    collider: Bounds & { enabled: boolean };
    solid: Solid;
    cash: Point3[];
    keypad: Point3;
  };
  roof?: Point3;
  /** Mannequins in a clothes shop. */
  displays?: Display[];
  /** Dr. Krosto's lab. */
  lab?: LabLayout;
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
/** A 6.4 m run of shelf goods with the product label repeating every 1.2 m. */
const goods = (() => {
  const geometry = new THREE.BoxGeometry(0.42, 0.34, 6.4);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    if (face < 2) uv.setX(i, (uv.getX(i) * 6.4) / 1.2);
  }
  geometry.userData.keepUV = true;
  return geometry;
})();

/** Neoclassical bank: portico, marble hall, teller line and a drillable vault. */
export function buildBank(city: City, cx: number, cz: number): Venue {
  const b = new InteriorBuilder(city),
    m = city.materials;
  const floor = 0.9,
    ceiling = floor + 8,
    roof = ceiling + 0.5;
  const hall = { minX: cx - 20, maxX: cx + 20, minZ: cz - 15, maxZ: cz + 15 };
  // Podium with front steps. Its low edges block cars and walkers except at the steps.
  const podium = { minX: cx - 23, maxX: cx + 23, minZ: cz - 26, maxZ: cz + 19 };
  b.block(podium.minX, podium.maxX, 0, floor - 0.06, podium.minZ, podium.maxZ, m.stone, false);
  b.slab(podium, floor, m.marble, null);
  const kerb = { minY: 0, maxY: floor - 0.3 };
  city.colliders.push(
    {
      ...kerb,
      minX: podium.minX - 0.3,
      maxX: podium.minX + 0.3,
      minZ: podium.minZ,
      maxZ: podium.maxZ,
    },
    {
      ...kerb,
      minX: podium.maxX - 0.3,
      maxX: podium.maxX + 0.3,
      minZ: podium.minZ,
      maxZ: podium.maxZ,
    },
    {
      ...kerb,
      minX: podium.minX,
      maxX: podium.maxX,
      minZ: podium.minZ - 0.3,
      maxZ: podium.minZ + 0.3,
    },
    { ...kerb, minX: podium.minX, maxX: cx - 12, minZ: podium.maxZ - 0.3, maxZ: podium.maxZ + 0.3 },
    { ...kerb, minX: cx + 12, maxX: podium.maxX, minZ: podium.maxZ - 0.3, maxZ: podium.maxZ + 0.3 },
  );
  b.flight(cx - 12, cx + 12, cz + 23.5, cz + 19, 0, floor, m.stone);
  // Hall walls: grand door at the front, vault opening at the back.
  const doorOpening = { from: cx - 2.6, to: cx + 2.6, bottom: floor, top: floor + 4.4 };
  b.wallX(hall.maxZ, hall.minX, hall.maxX, 0, roof, m.plaster, m.stone, 1, [doorOpening], 0.6);
  const vaultOpening = { from: cx - 1.6, to: cx + 1.6, bottom: floor, top: floor + 3.2 };
  b.wallX(hall.minZ, hall.minX, hall.maxX, 0, roof, m.plaster, m.stone, -1, [vaultOpening], 0.6);
  b.wallZ(hall.minX, hall.minZ, hall.maxZ, 0, roof, m.plaster, m.stone, -1, [], 0.6);
  b.wallZ(hall.maxX, hall.minZ, hall.maxZ, 0, roof, m.plaster, m.stone, 1, [], 0.6);
  b.slab(
    { minX: hall.minX - 1.5, maxX: hall.maxX + 1.5, minZ: hall.minZ - 1.5, maxZ: hall.maxZ + 4 },
    roof + 0.4,
    m.roofing,
    m.stone,
    [],
    0.9,
  );
  // Coffered ceiling panels and pendant lights.
  for (let x = -15; x <= 15; x += 7.5)
    for (let z = -10; z <= 10; z += 6.5) b.light(cx + x, ceiling, cz + z, 3.2, 1.1, m.lightPanel);
  city.batch.add(BOX, m.plaster, cx, ceiling + 0.25, cz, 40, 0.5, 30);
  // Portico columns and pediment.
  for (const dx of [-13, -8, -3, 3, 8, 13]) {
    city.batch.add(
      new THREE.CylinderGeometry(0.62, 0.72, ceiling - floor, 16),
      m.stone,
      cx + dx,
      floor + (ceiling - floor) / 2,
      cz + 17.4,
    );
    b.block(cx + dx - 0.9, cx + dx + 0.9, floor, floor + 0.4, cz + 16.5, cz + 18.3, m.stone);
    city.colliders.push({
      minX: cx + dx - 0.6,
      maxX: cx + dx + 0.6,
      minZ: cz + 16.8,
      maxZ: cz + 18,
    });
  }
  b.block(cx - 15, cx + 15, ceiling, ceiling + 1.6, cz + 15.3, cz + 19, m.stone, false);
  const pediment = PRISM.clone().rotateY(Math.PI / 2);
  city.batch.add(pediment, m.stone, cx, ceiling + 2.8, cz + 17.2, 30, 2.4, 1.8);
  pediment.dispose();
  // Teller counter with a gate at the east end; glass screens above it.
  const counterZ = cz - 5;
  b.block(cx - 17, cx + 11.5, floor, floor + 1.15, counterZ - 0.5, counterZ + 0.5, m.wood);
  b.block(
    cx - 17,
    cx + 11.5,
    floor + 1.15,
    floor + 1.22,
    counterZ - 0.65,
    counterZ + 0.65,
    m.marble,
    false,
  );
  city.batch.add(BOX, m.glass, cx - 2.75, floor + 2.1, counterZ, 28.5, 1.7, 0.05);
  b.block(cx - 17.2, cx - 16.8, floor, floor + 2.95, counterZ - 0.5, counterZ + 0.5, m.wood);
  // Side offices with glass fronts.
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? hall.minX : cx + 13,
      x1 = side < 0 ? cx - 13 : hall.maxX;
    const front = side < 0 ? x1 : x0;
    b.wallZ(
      front,
      cz + 3,
      cz + 14.7,
      floor,
      floor + 3.2,
      m.wood,
      null,
      1,
      [{ from: cz + 5, to: cz + 6.6, bottom: floor, top: floor + 2.6 }],
      0.12,
    );
    city.batch.add(BOX, m.glass, front, floor + 1.9, cz + 10.5, 0.06, 2.4, 7.5);
    b.wallX(cz + 3, x0, x1, floor, floor + 3.2, m.wood, null, 1, [], 0.12);
    const deskX = (x0 + x1) / 2;
    city.furniture.add({
      name: 'metal_office_desk',
      x: deskX,
      y: floor,
      z: cz + 9,
      angle: Math.PI,
      width: 1.7,
    });
    city.furniture.add({
      name: 'modern_arm_chair_01',
      x: deskX,
      y: floor,
      z: cz + 7.6,
      angle: 0,
      height: 0.95,
    });
    city.furniture.add({
      name: 'classic_laptop',
      x: deskX,
      y: floor + 0.75,
      z: cz + 9.1,
      angle: Math.PI,
      width: 0.42,
    });
    city.furniture.add({
      name: 'potted_plant_04',
      x: x0 + 1.2,
      y: floor,
      z: cz + 13.6,
      angle: 0,
      height: 1.2,
    });
    city.furniture.add({
      name: 'hanging_picture_frame_01',
      x: deskX,
      y: floor + 1.6,
      z: cz + 14.6,
      angle: Math.PI,
      height: 1.1,
    });
  }
  // Waiting area and plants.
  for (const dx of [-6, 6]) {
    city.furniture.add({
      name: 'Sofa_01',
      x: cx + dx,
      y: floor,
      z: cz + 6,
      angle: Math.PI,
      width: 2.2,
    });
    city.furniture.add({
      name: 'coffee_table_round_01',
      x: cx + dx,
      y: floor,
      z: cz + 4.4,
      angle: 0,
      width: 1.1,
    });
  }
  for (const dx of [-4.4, 4.4])
    city.furniture.add({
      name: 'potted_plant_04',
      x: cx + dx,
      y: floor,
      z: cz + 13.8,
      angle: dx,
      height: 1.5,
    });
  // Teller desks behind the counter.
  for (const dx of [-12, -5, 2, 9]) {
    city.furniture.add({
      name: 'metal_office_desk',
      x: cx + dx,
      y: floor,
      z: counterZ - 2.6,
      angle: 0,
      width: 1.6,
    });
    city.furniture.add({
      name: 'CashRegister_01',
      x: cx + dx,
      y: floor + 1.22,
      z: counterZ,
      angle: Math.PI,
      height: 0.4,
    });
  }
  city.furniture.add({
    name: 'wall_clock',
    x: cx,
    y: floor + 5.2,
    z: hall.maxZ - 0.35,
    angle: Math.PI,
    width: 1.4,
  });
  for (const [x, z, a] of [
    [hall.minX + 0.6, hall.maxZ - 0.6, Math.PI * 0.75],
    [hall.maxX - 0.6, hall.maxZ - 0.6, -Math.PI * 0.75],
    [hall.maxX - 0.6, hall.minZ + 0.6, -Math.PI * 0.25],
  ])
    city.furniture.add({ name: 'security_camera_01', x, y: floor + 6, z, angle: a, width: 0.5 });
  city.furniture.add({
    name: 'WetFloorSign_01',
    x: cx + 2.5,
    y: floor,
    z: cz + 12,
    angle: 0.4,
    height: 0.7,
  });
  // The vault room behind the hall.
  const vault = { minX: cx - 6, maxX: cx + 6, minZ: cz - 25, maxZ: hall.minZ };
  b.wallX(vault.minZ, vault.minX, vault.maxX, 0, floor + 4, m.vault, m.stone, -1, [], 0.8);
  b.wallZ(vault.minX, vault.minZ, vault.maxZ, 0, floor + 4, m.vault, m.stone, -1, [], 0.8);
  b.wallZ(vault.maxX, vault.minZ, vault.maxZ, 0, floor + 4, m.vault, m.stone, 1, [], 0.8);
  b.slab(
    { minX: vault.minX, maxX: vault.maxX, minZ: vault.minZ, maxZ: vault.maxZ - 0.3 },
    floor,
    m.vault,
    m.stone,
  );
  b.slab(
    { minX: vault.minX - 0.4, maxX: vault.maxX + 0.4, minZ: vault.minZ - 0.4, maxZ: vault.maxZ },
    floor + 4.4,
    m.roofing,
    m.stone,
    [],
    0.4,
  );
  city.batch.add(BOX, m.vault, cx, floor + 3.98, cz - 20, 12, 0.04, 10);
  b.light(cx, floor + 3.95, cz - 20, 5, 0.5, m.lightPanel);
  const cash: { x: number; y: number; z: number }[] = [];
  for (const side of [-1, 1]) {
    b.block(
      cx + side * 5.6 - 0.4,
      cx + side * 5.6 + 0.4,
      floor,
      floor + 2.4,
      cz - 24,
      cz - 16.5,
      m.metal,
    );
    for (const z of [-23, -20.5, -18]) cash.push({ x: cx + side * 4.7, y: floor + 1.1, z: cz + z });
  }
  b.block(cx - 1.4, cx + 1.4, floor, floor + 0.9, cz - 23.2, cz - 22, m.metal);
  b.room(vault, floor, floor + 4);
  // Round vault door, hinged on its west edge. Animated by the heist system.
  const door = new THREE.Group();
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(1.75, 1.75, 0.55, 40).rotateX(Math.PI / 2),
    m.vault,
  );
  disc.position.set(1.65, 0, 0);
  disc.castShadow = disc.receiveShadow = true;
  door.add(disc);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 8, 24), m.chrome);
  wheel.position.set(1.65, 0, 0.32);
  door.add(wheel);
  for (let s = 0; s < 4; s++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.07, 0.07), m.chrome);
    spoke.position.set(1.65, 0, 0.32);
    spoke.rotation.z = (s * Math.PI) / 4;
    door.add(spoke);
  }
  for (let bolt = 0; bolt < 12; bolt++) {
    const a = (bolt / 12) * Math.PI * 2;
    const pin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8).rotateX(Math.PI / 2),
      m.chrome,
    );
    pin.position.set(1.65 + Math.cos(a) * 1.45, Math.sin(a) * 1.45, 0.05);
    door.add(pin);
  }
  door.position.set(cx - 1.65, floor + 1.75, hall.minZ + 0.1);
  city.scene.add(door);
  const collider = {
    minX: cx - 1.6,
    maxX: cx + 1.6,
    minZ: hall.minZ - 0.4,
    maxZ: hall.minZ + 0.4,
    minY: floor - 0.1,
    maxY: floor + 3.3,
    enabled: true,
  };
  city.dynamicColliders.push(collider);
  const solid: Solid = {
    minX: cx - 1.6,
    maxX: cx + 1.6,
    minY: floor,
    maxY: floor + 3.3,
    minZ: hall.minZ - 0.4,
    maxZ: hall.minZ + 0.4,
    enabled: true,
  };
  city.solids.push(solid);
  b.room(hall, floor, ceiling);
  city.buildings.push({
    x: cx,
    z: cz - 5,
    width: 46,
    depth: 44,
    height: roof + 1,
    kind: 'bank',
    hollow: true,
  });
  const name = 'SOLSTICE BANK';
  city.addSign(name, '#f4e6ad', cx, ceiling + 0.8, cz + 19.05, 14, 1.3, 0);
  return {
    id: 'bank',
    kind: 'bank',
    name,
    x: cx,
    z: cz + 22,
    door: { x: cx, y: floor, z: hall.maxZ + 1 },
    interior: { ...hall, minZ: vault.minZ, floor, ceiling },
    staff: [
      { role: 'teller', x: cx - 12, y: floor, z: counterZ - 1.4, angle: Math.PI },
      { role: 'teller', x: cx - 5, y: floor, z: counterZ - 1.4, angle: Math.PI },
      { role: 'teller', x: cx + 2, y: floor, z: counterZ - 1.4, angle: Math.PI },
      { role: 'guard', x: cx - 4, y: floor, z: cz + 11.5, angle: Math.PI },
      { role: 'banker', x: cx + 16.5, y: floor, z: cz + 8.6, angle: Math.PI },
    ],
    counter: { x: cx + 9, y: floor, z: counterZ + 1.3 },
    vault: {
      door,
      hinge: { x: door.position.x, y: door.position.y, z: door.position.z },
      collider,
      solid,
      cash,
      keypad: { x: cx + 2.6, y: floor, z: hall.minZ + 1.2 },
    },
  };
}

/** A 24-hour corner store: glass front, aisles, coolers and a clerk at the register. */
export function buildStore(city: City, cx: number, cz: number, name: string, id: string): Venue {
  const b = new InteriorBuilder(city),
    m = city.materials;
  const floor = 0.12,
    ceiling = 4.2,
    top = 5.4;
  const area = { minX: cx - 10, maxX: cx + 10, minZ: cz - 7, maxZ: cz + 7 };
  b.slab(area, floor, m.terrazzo, null);
  const door = { from: cx + 3.6, to: cx + 6, bottom: floor, top: floor + 2.7 };
  // Glass shopfront: a low base, mullions and panes. The panes stop bullets but not light.
  b.wallX(area.maxZ, area.minX, area.maxX, 0, top, m.plaster, m.facadeStore, 1, [
    { from: area.minX + 0.5, to: cx + 3.6, bottom: 0.7, top: 3.4 },
    door,
    { from: cx + 6, to: area.maxX - 0.5, bottom: 0.7, top: 3.4 },
  ]);
  city.batch.add(
    BOX,
    m.glass,
    (area.minX + 0.5 + cx + 3.6) / 2,
    2.05,
    area.maxZ,
    cx + 3.1 - area.minX,
    2.7,
    0.06,
  );
  city.batch.add(
    BOX,
    m.glass,
    (cx + 6 + area.maxX - 0.5) / 2,
    2.05,
    area.maxZ,
    area.maxX - 0.5 - cx - 6,
    2.7,
    0.06,
  );
  for (const [from, to] of [
    [area.minX + 0.5, cx + 3.6],
    [cx + 6, area.maxX - 0.5],
  ])
    city.colliders.push({
      minX: from,
      maxX: to,
      minZ: area.maxZ - 0.15,
      maxZ: area.maxZ + 0.15,
      minY: 0,
      maxY: 3.4,
    });
  b.wallX(area.minZ, area.minX, area.maxX, 0, top, m.plaster, m.facadeStore, -1);
  b.wallZ(area.minX, area.minZ, area.maxZ, 0, top, m.plaster, m.facadeStore, -1);
  b.wallZ(area.maxX, area.minZ, area.maxZ, 0, top, m.plaster, m.facadeStore, 1);
  b.slab(
    { minX: area.minX - 0.3, maxX: area.maxX + 0.3, minZ: area.minZ - 0.3, maxZ: area.maxZ + 0.3 },
    top,
    m.roofing,
    m.ceiling,
    [],
    1.2,
  );
  for (let x = -6; x <= 6; x += 4) b.light(cx + x, ceiling, cz, 0.5, 9, m.lightPanel);
  // Counter and register beside the door; the clerk stands between it and the window.
  b.block(cx - 1, cx + 3, floor, floor + 1.05, cz + 3.8, cz + 4.6, m.wood);
  b.block(cx - 1.1, cx + 3.1, floor + 1.05, floor + 1.1, cz + 3.7, cz + 4.7, m.marble, false);
  city.furniture.add({
    name: 'CashRegister_01',
    x: cx + 1,
    y: floor + 1.1,
    z: cz + 4.2,
    angle: Math.PI,
    height: 0.38,
  });
  city.furniture.add({
    name: 'utility_box_01',
    x: cx - 0.4,
    y: floor,
    z: cz + 6.2,
    angle: Math.PI,
    height: 1.1,
  });
  // Aisles of gondola shelving stocked with goods.
  for (const x of [-7.5, -4.5, -1.5]) {
    const sx = cx + x;
    b.block(sx - 0.5, sx + 0.5, floor, floor + 0.15, cz - 5, cz + 1.4, m.metal);
    b.block(sx - 0.04, sx + 0.04, floor, floor + 1.9, cz - 5, cz + 1.4, m.metal);
    for (const shelfY of [0.15, 0.7, 1.25]) {
      city.batch.add(BOX, m.metal, sx, floor + shelfY + 0.02, cz - 1.8, 0.95, 0.04, 6.4);
      for (const side of [-1, 1])
        city.batch.add(
          goods,
          m.products,
          sx + side * 0.25,
          floor + shelfY + 0.19,
          cz - 1.8,
          1,
          1,
          1,
        );
    }
  }
  // Glowing drinks coolers along the back wall.
  b.block(area.minX + 0.4, cx + 4, floor, floor + 2.3, area.minZ + 0.3, area.minZ + 1.2, m.metal);
  city.batch.add(
    BOX,
    m.cooler,
    (area.minX + 0.4 + cx + 4) / 2,
    floor + 1.2,
    area.minZ + 1.22,
    cx + 3.4 - area.minX,
    1.9,
    0.04,
  );
  city.furniture.add({
    name: 'WetFloorSign_01',
    x: cx + 6,
    y: floor,
    z: cz - 3,
    angle: 0.8,
    height: 0.65,
  });
  city.furniture.add({
    name: 'security_camera_01',
    x: area.maxX - 0.5,
    y: 3.6,
    z: area.minZ + 0.5,
    angle: -Math.PI * 0.25,
    width: 0.45,
  });
  city.furniture.add({
    name: 'wooden_crate_01',
    x: cx + 8.3,
    y: floor,
    z: cz - 5.6,
    angle: 0.2,
    width: 0.9,
  });
  city.furniture.add({
    name: 'Barrel_01',
    x: cx + 8.6,
    y: floor,
    z: cz - 4.1,
    angle: 0,
    height: 0.95,
  });
  b.room(area, floor, ceiling);
  city.buildings.push({
    x: cx,
    z: cz,
    width: 20,
    depth: 14,
    height: top,
    kind: 'store',
    hollow: true,
  });
  city.addSign(name, '#ffcf6e', cx, 4.6, area.maxZ + 0.32, 10, 1.1, 0);
  // Awning over the door.
  city.batch.add(BOX, m.awning, cx + 4.8, 3.3, area.maxZ + 0.9, 3.6, 0.12, 1.8, 0);
  return {
    id,
    kind: 'store',
    name,
    x: cx + 4.8,
    z: area.maxZ + 3,
    door: { x: cx + 4.8, y: floor, z: area.maxZ + 0.8 },
    interior: { ...area, floor, ceiling },
    staff: [{ role: 'clerk', x: cx + 1, y: floor, z: cz + 5.5, angle: 0 }],
    counter: { x: cx + 1, y: floor, z: cz + 2.8 },
  };
}

/**
 * Bay City Arms: a narrow gun shop. Barred windows either side of the door, a glass
 * counter across the room and the gunsmith in front of a wall of rifles.
 */
export function buildGunShop(city: City, cx: number, cz: number, name: string, id: string): Venue {
  const b = new InteriorBuilder(city),
    m = city.materials;
  const floor = 0.12,
    ceiling = 3.9,
    top = 4.9;
  const area = { minX: cx - 6, maxX: cx + 6, minZ: cz - 5.5, maxZ: cz + 5.5 };
  b.slab(area, floor, m.concreteFloor, null);
  const door = { from: cx - 1.2, to: cx + 1.2, bottom: floor, top: floor + 2.6 };
  const windows = [
    { from: area.minX + 0.9, to: cx - 2.1, bottom: 0.95, top: 2.9 },
    { from: cx + 2.1, to: area.maxX - 0.9, bottom: 0.95, top: 2.9 },
  ];
  b.wallX(area.maxZ, area.minX, area.maxX, 0, top, m.plaster, m.facadeStore, 1, [
    windows[0],
    door,
    windows[1],
  ]);
  for (const pane of windows) {
    const mid = (pane.from + pane.to) / 2,
      width = pane.to - pane.from;
    city.batch.add(BOX, m.glass, mid, 1.92, area.maxZ, width, 1.95, 0.06);
    // Security bars over the glass.
    for (let x = pane.from + 0.25; x < pane.to; x += 0.35)
      city.batch.add(BOX, m.dark, x, 1.92, area.maxZ + 0.1, 0.035, 1.95, 0.035);
    city.colliders.push({
      minX: pane.from,
      maxX: pane.to,
      minZ: area.maxZ - 0.15,
      maxZ: area.maxZ + 0.15,
      minY: 0,
      maxY: 2.9,
    });
  }
  b.wallX(area.minZ, area.minX, area.maxX, 0, top, m.plaster, m.facadeStore, -1);
  b.wallZ(area.minX, area.minZ, area.maxZ, 0, top, m.plaster, m.facadeStore, -1);
  b.wallZ(area.maxX, area.minZ, area.maxZ, 0, top, m.plaster, m.facadeStore, 1);
  b.slab(
    { minX: area.minX - 0.3, maxX: area.maxX + 0.3, minZ: area.minZ - 0.3, maxZ: area.maxZ + 0.3 },
    top,
    m.roofing,
    m.ceiling,
    [],
    1,
  );
  for (const x of [-3, 3]) b.light(cx + x, ceiling, cz, 0.45, 7, m.lightPanel);
  // The glass counter, and the gunsmith's side of it.
  const counterZ = cz - 1.6;
  b.block(cx - 4.2, cx + 4.2, floor, floor + 1.02, counterZ - 0.4, counterZ + 0.4, m.dark);
  b.block(
    cx - 4.25,
    cx + 4.25,
    floor + 1.02,
    floor + 1.08,
    counterZ - 0.45,
    counterZ + 0.45,
    m.glass,
    false,
  );
  // The gun wall: a dark board with rifles and pistols racked on it.
  const wallZ = area.minZ + 0.3;
  city.batch.add(BOX, m.wood, cx, floor + 2.1, wallZ, 10.4, 2.8, 0.08);
  for (const [row, y] of [0.75, 1.55, 2.35].entries())
    for (let k = -4; k <= 4; k += row === 2 ? 1.6 : 2) {
      const x = cx + k + (row === 1 ? 0.5 : 0);
      if (x > area.maxX - 1.2) continue;
      const length = row === 2 ? 0.55 : 1.25;
      city.batch.add(BOX, m.dark, x, floor + y + 0.6, wallZ + 0.08, length, 0.09, 0.06);
      city.batch.add(
        BOX,
        m.dark,
        x + length * 0.38,
        floor + y + 0.5,
        wallZ + 0.08,
        0.28,
        0.22,
        0.06,
      );
      city.batch.add(BOX, m.metal, x, floor + y + 0.38, wallZ + 0.06, length + 0.2, 0.04, 0.12);
    }
  city.furniture.add({
    name: 'security_camera_01',
    x: area.maxX - 0.5,
    y: 3.4,
    z: area.minZ + 0.5,
    angle: -Math.PI * 0.25,
    width: 0.45,
  });
  city.furniture.add({
    name: 'wooden_crate_01',
    x: area.minX + 0.9,
    y: floor,
    z: cz + 3.6,
    angle: 0.2,
    width: 0.9,
  });
  b.room(area, floor, ceiling);
  city.buildings.push({
    x: cx,
    z: cz,
    width: 12,
    depth: 11,
    height: top,
    kind: 'store',
    hollow: true,
  });
  city.addSign(name, '#ff9a5c', cx, 4.35, area.maxZ + 0.32, 9.5, 1, 0);
  city.batch.add(BOX, m.awning, cx, 3.15, area.maxZ + 0.8, 3.2, 0.12, 1.6, 0);
  return {
    id,
    kind: 'gunshop',
    name,
    x: cx,
    z: area.maxZ + 3,
    door: { x: cx, y: floor, z: area.maxZ + 0.8 },
    interior: { ...area, floor, ceiling },
    staff: [{ role: 'clerk', x: cx, y: floor, z: counterZ - 1.2, angle: Math.PI, armed: true }],
    counter: { x: cx, y: floor, z: counterZ + 1.1 },
  };
}

/**
 * The village gunsmith: an open-air stall under a canvas roof, its counter facing the
 * road. `facing` is the side the customer stands on (+1 / -1 in x or z). Its colliders
 * are small, so the server's creatures (which walk around houses, see VILLAGE_WALLS)
 * need no list of them.
 */
export function buildGunStall(
  city: City,
  x: number,
  z: number,
  facing: { x: number; z: number },
  name: string,
  id: string,
): Venue {
  const m = city.materials;
  const y = city.groundAt(x, z, 60);
  // Local frame: `out` points at the customer, `side` runs along the counter.
  const out = facing,
    side = { x: -facing.z, z: facing.x };
  const at = (along: number, depth: number) => ({
    x: x + side.x * along + out.x * depth,
    z: z + side.z * along + out.z * depth,
  });
  const rotation = Math.atan2(out.x, out.z);
  const cloth = new THREE.MeshStandardMaterial({ color: 0x9c3b2a, roughness: 0.95 });
  // Counter of planks, and the posts that hold the canvas.
  const counter = at(0, 0.9);
  city.batch.add(BOX, m.planks, counter.x, y + 0.52, counter.z, 2.4, 1.04, 0.6, rotation);
  city.batch.add(BOX, m.wood, counter.x, y + 1.07, counter.z, 2.55, 0.06, 0.72, rotation);
  const alongX = Math.abs(out.z) > 0.5;
  city.colliders.push(
    alongX
      ? {
          minX: counter.x - 1.2,
          maxX: counter.x + 1.2,
          minZ: counter.z - 0.3,
          maxZ: counter.z + 0.3,
        }
      : {
          minX: counter.x - 0.3,
          maxX: counter.x + 0.3,
          minZ: counter.z - 1.2,
          maxZ: counter.z + 1.2,
        },
  );
  for (const [along, depth] of [
    [-1.6, 1.3],
    [1.6, 1.3],
    [-1.6, -1.8],
    [1.6, -1.8],
  ]) {
    const post = at(along, depth);
    const tall = depth > 0 ? 3 : 2.5;
    city.batch.add(BOX, m.wood, post.x, y + tall / 2, post.z, 0.14, tall, 0.14, rotation);
    city.colliders.push({
      minX: post.x - 0.07,
      maxX: post.x + 0.07,
      minZ: post.z - 0.07,
      maxZ: post.z + 0.07,
    });
  }
  // Canvas roof, sloping back from the counter.
  const roof = new THREE.BoxGeometry(3.7, 0.05, 3.6);
  const roofCenter = at(0, -0.25);
  const slope = new THREE.Group();
  slope.position.set(roofCenter.x, y + 2.78, roofCenter.z);
  slope.rotation.set(0, rotation, 0, 'YXZ');
  const canvas = new THREE.Mesh(roof, cloth);
  canvas.rotation.x = 0.14;
  canvas.castShadow = canvas.receiveShadow = true;
  slope.add(canvas);
  city.scene.add(slope);
  // A rack of long guns behind the gunsmith.
  const rack = at(0, -1.75);
  city.batch.add(BOX, m.wood, rack.x, y + 1.2, rack.z, 2.6, 1.6, 0.08, rotation);
  for (let k = -1; k <= 1; k += 0.5) {
    const gun = at(k, -1.68);
    city.batch.add(BOX, m.dark, gun.x, y + 1.25, gun.z, 0.07, 1.15, 0.05, rotation);
  }
  const sign = at(0, 1.32);
  city.addSign(name, '#ffd08a', sign.x, y + 3.25, sign.z, 3.2, 0.55, rotation);
  const stand = at(0, 1.9);
  return {
    id,
    kind: 'gunshop',
    name,
    x: stand.x,
    z: stand.z,
    door: { x: stand.x, y, z: stand.z },
    interior: {
      minX: x - 3.5,
      maxX: x + 3.5,
      minZ: z - 3.5,
      maxZ: z + 3.5,
      floor: y,
      ceiling: y + 3,
    },
    staff: [{ role: 'clerk', ...at(0, -0.9), y, angle: rotation + Math.PI, armed: true }],
    counter: { ...at(0, 1.9), y },
  };
}

/** A mannequin's spot in a shop, and the outfit it wears. */
export interface Display extends Point3 {
  angle: number;
  outfit: string;
}
/** A place to stand (or sit), facing `angle`, reached by way of `via`. */
export interface LabSpot extends Point3 {
  angle: number;
  via?: Point3;
}
/** Where Dr. Krosto works, eats and thinks, and where his lab's kit stands. */
export interface LabLayout {
  /** He stands here facing the bench to mix. */
  bench: LabSpot;
  /** He sits here, at the pizza table. */
  seat: LabSpot;
  /** In front of the fume hood, and at the whiteboard. */
  hood: LabSpot;
  board: LabSpot;
  /** The aisle he walks through between them. */
  aisle: Point3;
  /** The beaker he pours into, and the pizza box. */
  beaker: Point3;
  pizza: Point3;
  /** Kit-of-parts models from the Sci-Fi Essentials Kit: name, place, turn. */
  props: { name: string; x: number; y: number; z: number; angle: number; scale?: number }[];
  /** The bench's and the pizza table's working tops. */
  benchTop: Point3;
  tableTop: Point3;
  shelfTops: Point3[];
}

/**
 * A clothes shop: two display windows with mannequins either side of the door, rails of
 * clothes along the walls, a pair of fitting rooms and a counter at the back. The
 * mannequins wear the outfits for sale (see Boutique), so the window shows the stock.
 */
export function buildClothesShop(
  city: City,
  cx: number,
  cz: number,
  name: string,
  id: string,
): Venue {
  const b = new InteriorBuilder(city),
    m = city.materials;
  const floor = 0.12,
    ceiling = 4.1,
    top = 5.1;
  const area = { minX: cx - 8, maxX: cx + 8, minZ: cz - 6, maxZ: cz + 6 };
  b.slab(area, floor, m.parquet, null);
  const door = { from: cx - 1.3, to: cx + 1.3, bottom: floor, top: floor + 2.7 };
  const windows = [
    { from: area.minX + 0.6, to: cx - 2.0, bottom: 0.6, top: 3.3 },
    { from: cx + 2.0, to: area.maxX - 0.6, bottom: 0.6, top: 3.3 },
  ];
  b.wallX(area.maxZ, area.minX, area.maxX, 0, top, m.plaster, m.facadeStore, 1, [
    windows[0],
    door,
    windows[1],
  ]);
  for (const pane of windows) {
    const mid = (pane.from + pane.to) / 2,
      width = pane.to - pane.from;
    city.batch.add(BOX, m.glass, mid, 1.95, area.maxZ, width, 2.7, 0.06);
    city.colliders.push({
      minX: pane.from,
      maxX: pane.to,
      minZ: area.maxZ - 0.15,
      maxZ: area.maxZ + 0.15,
      minY: 0,
      maxY: 3.3,
    });
    // The window's display plinth.
    b.block(pane.from, pane.to, floor, floor + 0.45, area.maxZ - 1.9, area.maxZ - 0.2, m.white);
  }
  b.wallX(area.minZ, area.minX, area.maxX, 0, top, m.plaster, m.facadeStore, -1);
  b.wallZ(area.minX, area.minZ, area.maxZ, 0, top, m.plaster, m.facadeStore, -1);
  b.wallZ(area.maxX, area.minZ, area.maxZ, 0, top, m.plaster, m.facadeStore, 1);
  b.slab(
    { minX: area.minX - 0.3, maxX: area.maxX + 0.3, minZ: area.minZ - 0.3, maxZ: area.maxZ + 0.3 },
    top,
    m.roofing,
    m.ceiling,
    [],
    1,
  );
  for (const x of [-4.5, 0, 4.5])
    for (const z of [-2.5, 2]) b.light(cx + x, ceiling, cz + z, 2.2, 0.5, m.lightPanel);
  // Rails of clothes along both side walls: a chrome bar and garments hung from it.
  const garments = [0xd8cba8, 0x3b5f8a, 0x23232a, 0x5c6b3a, 0xb89a6a, 0xc8a24a, 0xf1f2ee];
  const cloth = garments.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.92 }));
  for (const side of [-1, 1]) {
    const x = cx + side * 7.35;
    for (const [from, to] of [
      [-4.6, -0.6],
      [0.2, 3.0],
    ]) {
      city.batch.add(BOX, m.chrome, x, floor + 1.72, cz + (from + to) / 2, 0.05, 0.05, to - from);
      for (const end of [from, to])
        city.batch.add(BOX, m.chrome, x - side * 0.25, floor + 0.86, cz + end, 0.04, 1.72, 0.04);
      city.colliders.push({
        minX: x - 0.3,
        maxX: x + 0.3,
        minZ: cz + from,
        maxZ: cz + to,
        minY: 0,
        maxY: floor + 1.8,
      });
      for (let z = from + 0.2, k = 0; z < to - 0.1; z += 0.27, k++) {
        const long = (k * 7 + Math.round(z * 10)) % 3 === 0;
        city.batch.add(
          BOX,
          cloth[(k + (side > 0 ? 3 : 0)) % cloth.length],
          x,
          floor + (long ? 1.05 : 1.25),
          cz + z,
          0.5,
          long ? 1.25 : 0.85,
          0.07,
        );
      }
    }
  }
  // Two fitting rooms at the back left: walls and curtains.
  for (const k of [0, 1]) {
    const x0 = area.minX + 0.2 + k * 1.7;
    b.block(x0 + 1.55, x0 + 1.65, floor, floor + 2.4, area.minZ + 0.2, area.minZ + 1.9, m.white);
    city.batch.add(BOX, m.awning, x0 + 0.8, floor + 1.3, area.minZ + 1.9, 1.5, 2.2, 0.04);
  }
  // The counter and a tall mirror behind it.
  const counterZ = cz - 3.2;
  b.block(cx + 1, cx + 5.2, floor, floor + 1.0, counterZ - 0.4, counterZ + 0.4, m.wood);
  b.block(
    cx + 0.95,
    cx + 5.25,
    floor + 1.0,
    floor + 1.05,
    counterZ - 0.45,
    counterZ + 0.45,
    m.marble,
    false,
  );
  city.batch.add(BOX, m.chrome, cx + 3.1, floor + 1.9, area.minZ + 0.2, 3.4, 2.4, 0.05);
  // Round platforms for the mannequins on the floor.
  const plinth = new THREE.CylinderGeometry(0.55, 0.6, 0.22, 24);
  const floorSpots = [
    [-2.6, 0.6],
    [0, -0.4],
    [2.6, 0.6],
  ];
  for (const [x, z] of floorSpots) {
    city.batch.add(plinth, m.white, cx + x, floor + 0.11, cz + z, 1, 1, 1);
    city.colliders.push({
      minX: cx + x - 0.5,
      maxX: cx + x + 0.5,
      minZ: cz + z - 0.5,
      maxZ: cz + z + 0.5,
      minY: 0,
      maxY: 2,
    });
  }
  b.room(area, floor, ceiling);
  city.buildings.push({
    x: cx,
    z: cz,
    width: 16,
    depth: 12,
    height: top,
    kind: 'store',
    hollow: true,
  });
  city.addSign(name, '#ffd1e8', cx, 4.55, area.maxZ + 0.32, 11, 1.1, 0);
  city.batch.add(BOX, m.awning, cx, 3.35, area.maxZ + 0.8, 3.4, 0.12, 1.6, 0);
  // Mannequins face the street from the windows, and the door from the floor.
  const window = floor + 0.45;
  const displays: Display[] = [
    { x: cx - 6.2, y: window, z: area.maxZ - 1.05, angle: Math.PI, outfit: 'woodland' },
    { x: cx - 3.6, y: window, z: area.maxZ - 1.05, angle: Math.PI, outfit: 'nightstalker' },
    { x: cx + 3.6, y: window, z: area.maxZ - 1.05, angle: Math.PI, outfit: 'labcoat' },
    { x: cx + 6.2, y: window, z: area.maxZ - 1.05, angle: Math.PI, outfit: 'warden' },
    ...floorSpots.map(([x, z], k) => ({
      x: cx + x,
      y: floor + 0.22,
      z: cz + z,
      angle: Math.PI + (k - 1) * 0.5,
      outfit: ['olive', 'wanderer', 'desert'][k],
    })),
  ];
  return {
    id,
    kind: 'clothes',
    name,
    x: cx,
    z: area.maxZ + 3,
    door: { x: cx, y: floor, z: area.maxZ + 0.8 },
    interior: { ...area, floor, ceiling },
    staff: [{ role: 'clerk', x: cx + 3.1, y: floor, z: counterZ - 1.1, angle: Math.PI }],
    counter: { x: cx + 3.1, y: floor, z: counterZ + 1.1 },
    displays,
  };
}

/** Width and depth (m) of the Sci-Fi Essentials Kit's furniture, as modelled. */
const KIT_FOOTPRINT: Record<string, [number, number]> = {
  Prop_Desk_L: [2.22, 2.22],
  Prop_Desk_Medium: [2.84, 1.03],
  Prop_Desk_Small: [2.06, 1.03],
  Prop_Locker: [0.98, 0.5],
  Prop_Shelves_WideTall: [1.98, 0.54],
  Prop_Shelves_ThinTall: [1.37, 0.54],
  Prop_Shelves_WideShort: [1.98, 0.54],
  Prop_Barrel1: [0.72, 0.65],
  Prop_Barrel2_Closed: [0.54, 0.54],
  Prop_Crate: [1.57, 1.5],
  Prop_Chest: [1.84, 0.98],
};

/** A periodic table poster: rows of coloured cells, the way they hang in every lab. */
function periodicTable() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 300;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f4f2ea';
  g.fillRect(0, 0, 512, 300);
  g.fillStyle = '#23324a';
  g.font = 'bold 22px sans-serif';
  g.fillText('PERIODIC TABLE OF THE ELEMENTS', 70, 30);
  const colors = [
    '#f28b82',
    '#fbbc04',
    '#fff475',
    '#ccff90',
    '#a7ffeb',
    '#cbf0f8',
    '#aecbfa',
    '#d7aefb',
  ];
  // Columns per row of the table's familiar shape.
  const rows = [
    [0, 17],
    [0, 1, 12, 13, 14, 15, 16, 17],
    [0, 1, 12, 13, 14, 15, 16, 17],
    [...Array(18).keys()],
    [...Array(18).keys()],
    [...Array(18).keys()],
    [...Array(18).keys()],
  ];
  rows.forEach((columns, row) => {
    for (const column of columns) {
      g.fillStyle = colors[Math.min(colors.length - 1, Math.floor(column / 2.3))];
      g.fillRect(14 + column * 27.4, 46 + row * 34, 25, 31);
    }
  });
  for (let k = 0; k < 15; k++) {
    g.fillStyle = k % 2 ? '#f6c7a8' : '#e7d3f5';
    g.fillRect(96 + k * 27.4, 46 + 7.4 * 34, 25, 18);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 });
}

/** A whiteboard covered in Dr. Krosto's working: formulas, arrows and a pizza. */
function whiteboard() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f7f8f6';
  g.fillRect(0, 0, 512, 256);
  g.lineWidth = 3;
  g.lineCap = 'round';
  g.font = 'bold 26px "Comic Sans MS", cursive, sans-serif';
  g.fillStyle = '#1d3c8f';
  g.fillText('C₆H₁₂O₆ + ??? → ★', 22, 44);
  g.fillStyle = '#b3241d';
  g.fillText('PIZZA = FUEL', 300, 110);
  g.fillStyle = '#1e6b33';
  g.fillText('ΔG < 0 !!', 30, 120);
  g.fillStyle = '#1d3c8f';
  g.font = 'bold 20px "Comic Sans MS", cursive, sans-serif';
  g.fillText('batch #47 — green, fizzy, smells of basil', 22, 200);
  g.strokeStyle = '#1d3c8f';
  g.beginPath();
  g.moveTo(200, 112);
  g.quadraticCurveTo(250, 70, 292, 102);
  g.stroke();
  // A pizza with one slice missing.
  g.strokeStyle = '#b3241d';
  g.beginPath();
  g.arc(440, 190, 38, 0.6, Math.PI * 2);
  g.lineTo(440, 190);
  g.closePath();
  g.stroke();
  for (const [x, y] of [
    [428, 178],
    [452, 202],
    [432, 208],
  ]) {
    g.beginPath();
    g.arc(x, y, 5, 0, Math.PI * 2);
    g.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.4 });
}

/**
 * Krosto Labs: a white-tiled laboratory in the warehouse district. The building, the
 * fume hood and the whiteboard are built here; the kit (benches, shelves, lockers,
 * barrels) comes from the Sci-Fi Essentials Kit and the glassware and pizza are made
 * by the Lab once models have loaded (see LabLayout).
 */
export function buildLab(city: City, cx: number, cz: number, name: string, id: string): Venue {
  const b = new InteriorBuilder(city),
    m = city.materials;
  const floor = 0.12,
    ceiling = 4.3,
    top = 5.3;
  const area = { minX: cx - 10, maxX: cx + 10, minZ: cz - 7, maxZ: cz + 7 };
  b.slab(area, floor, m.terrazzo, null);
  const door = { from: cx - 1.3, to: cx + 1.3, bottom: floor, top: floor + 2.7 };
  const windows = [
    { from: area.minX + 1.2, to: cx - 2.4, bottom: 1.1, top: 3.2 },
    { from: cx + 2.4, to: area.maxX - 1.2, bottom: 1.1, top: 3.2 },
  ];
  b.wallX(area.maxZ, area.minX, area.maxX, 0, top, m.white, m.facadeBrick, 1, [
    windows[0],
    door,
    windows[1],
  ]);
  for (const pane of windows) {
    city.batch.add(
      BOX,
      m.glass,
      (pane.from + pane.to) / 2,
      2.15,
      area.maxZ,
      pane.to - pane.from,
      2.1,
      0.06,
    );
    city.colliders.push({
      minX: pane.from,
      maxX: pane.to,
      minZ: area.maxZ - 0.15,
      maxZ: area.maxZ + 0.15,
      minY: 0,
      maxY: 3.2,
    });
  }
  b.wallX(area.minZ, area.minX, area.maxX, 0, top, m.white, m.facadeBrick, -1);
  b.wallZ(area.minX, area.minZ, area.maxZ, 0, top, m.white, m.facadeBrick, -1);
  b.wallZ(area.maxX, area.minZ, area.maxZ, 0, top, m.white, m.facadeBrick, 1);
  b.slab(
    { minX: area.minX - 0.3, maxX: area.maxX + 0.3, minZ: area.minZ - 0.3, maxZ: area.maxZ + 0.3 },
    top,
    m.roofing,
    m.ceiling,
    [],
    1,
  );
  for (const x of [-6, -2, 2, 6])
    for (const z of [-3.5, 1.5]) b.light(cx + x, ceiling, cz + z, 0.5, 2.6, m.lightPanel);
  // A tiled dado round the walls.
  const tile = new THREE.MeshStandardMaterial({ color: 0xd9e7e6, roughness: 0.35 });
  city.batch.add(BOX, tile, cx, floor + 0.6, area.minZ + 0.1, 20, 1.2, 0.03);
  city.batch.add(BOX, tile, area.minX + 0.1, floor + 0.6, cz, 0.03, 1.2, 14);
  city.batch.add(BOX, tile, area.maxX - 0.1, floor + 0.6, cz, 0.03, 1.2, 14);
  // The fume hood against the back wall: cabinet, glass sash, extractor above.
  const hoodX = cx + 1.5,
    hoodZ = area.minZ + 0.55;
  b.block(hoodX - 1.2, hoodX + 1.2, floor, floor + 0.92, hoodZ - 0.45, hoodZ + 0.45, m.white);
  city.batch.add(BOX, m.dark, hoodX, floor + 0.94, hoodZ, 2.4, 0.04, 0.9);
  city.batch.add(BOX, m.white, hoodX - 1.17, floor + 1.7, hoodZ, 0.06, 1.55, 0.9);
  city.batch.add(BOX, m.white, hoodX + 1.17, floor + 1.7, hoodZ, 0.06, 1.55, 0.9);
  city.batch.add(BOX, m.white, hoodX, floor + 2.75, hoodZ - 0.05, 2.4, 0.55, 1.0);
  city.batch.add(BOX, m.glass, hoodX, floor + 1.75, hoodZ + 0.43, 2.28, 1.2, 0.03);
  city.batch.add(BOX, m.metal, hoodX, floor + 3.6, hoodZ - 0.2, 0.5, 1.4, 0.5);
  city.batch.add(BOX, m.cyan, hoodX, floor + 2.46, hoodZ + 0.44, 2.2, 0.05, 0.02);
  // The whiteboard on the left wall, a periodic table on the right, the lab's name lit up
  // on the back wall and hazard stripes round the bench.
  city.batch.add(BOX, whiteboard(), area.minX + 0.08, floor + 1.75, cz + 3.6, 0.03, 1.3, 2.6);
  city.batch.add(BOX, periodicTable(), area.maxX - 0.08, floor + 1.9, cz + 3.4, 0.03, 1.2, 2.1);
  city.addSign(name, '#9df1de', cx - 3.5, floor + 3.3, area.minZ + 0.14, 5.2, 0.75, 0);
  for (const [x, z, w, d] of [
    [cx - 3.5, cz - 2.05, 3.6, 0.1],
    [cx - 5.25, cz - 3.0, 0.1, 2.0],
    [cx - 1.75, cz - 3.0, 0.1, 2.0],
  ])
    city.batch.add(BOX, m.yellow, x, floor + 0.006, z, w, 0.012, d);
  city.batch.add(BOX, m.chrome, area.minX + 0.1, floor + 1.06, cz + 3.6, 0.1, 0.04, 2.6);
  b.room(area, floor, ceiling);
  city.buildings.push({
    x: cx,
    z: cz,
    width: 20,
    depth: 14,
    height: top,
    kind: 'store',
    hollow: true,
  });
  city.addSign(name, '#9df1de', cx, 4.7, area.maxZ + 0.32, 10, 1.1, 0);
  // Biohazard-yellow stripes by the door.
  for (const side of [-1, 1])
    city.batch.add(BOX, m.yellow, cx + side * 1.55, floor + 1.4, area.maxZ + 0.17, 0.12, 2.8, 0.04);
  const benchTop = { x: cx - 3.5, y: floor + 0.94, z: cz - 3.3 };
  const tableTop = { x: cx + 6, y: floor + 0.94, z: cz + 3.85 };
  const chairZ = cz + 5.1;
  const lab: LabLayout = {
    bench: { x: cx - 3.5, y: floor, z: cz - 2.5, angle: 0 },
    seat: {
      x: cx + 6,
      y: floor,
      z: chairZ - 0.22,
      angle: 0,
      via: { x: cx + 4.2, y: floor, z: chairZ - 0.3 },
    },
    hood: { x: hoodX, y: floor, z: hoodZ + 1.0, angle: 0 },
    board: { x: area.minX + 1.1, y: floor, z: cz + 3.6, angle: Math.PI / 2 },
    aisle: { x: cx + 1.2, y: floor, z: cz + 0.8 },
    beaker: { x: benchTop.x, y: benchTop.y, z: benchTop.z + 0.36 },
    pizza: { x: tableTop.x - 0.15, y: tableTop.y, z: tableTop.z - 0.05 },
    benchTop,
    tableTop,
    shelfTops: [
      { x: area.minX + 0.4, y: floor + 1.21, z: cz - 3.0 },
      { x: area.minX + 0.4, y: floor + 1.21, z: cz - 0.8 },
    ],
    props: [
      { name: 'Prop_Desk_Medium', x: benchTop.x, y: floor, z: benchTop.z, angle: 0 },
      { name: 'Prop_Desk_L', x: area.minX + 1.9, y: floor, z: area.minZ + 1.5, angle: Math.PI / 2 },
      { name: 'Prop_Desk_Small', x: tableTop.x, y: floor, z: tableTop.z, angle: 0 },
      // The kit's chair faces -z.
      { name: 'Prop_Chair', x: cx + 6, y: floor, z: chairZ, angle: 0 },
      { name: 'Prop_Chair', x: cx - 1.4, y: floor, z: cz - 1.9, angle: 0.9 },
      {
        name: 'Prop_Shelves_WideShort',
        x: area.minX + 0.4,
        y: floor,
        z: cz - 3.0,
        angle: Math.PI / 2,
      },
      {
        name: 'Prop_Shelves_WideShort',
        x: area.minX + 0.4,
        y: floor,
        z: cz - 0.8,
        angle: Math.PI / 2,
      },
      { name: 'Prop_Shelves_WideTall', x: cx - 6.2, y: floor, z: area.minZ + 0.35, angle: 0 },
      { name: 'Prop_Shelves_ThinTall', x: cx + 4.3, y: floor, z: area.minZ + 0.35, angle: 0 },
      { name: 'Prop_Locker', x: area.maxX - 0.35, y: floor, z: cz - 1.6, angle: -Math.PI / 2 },
      { name: 'Prop_Locker', x: area.maxX - 0.35, y: floor, z: cz - 0.6, angle: -Math.PI / 2 },
      { name: 'Prop_Locker', x: area.maxX - 0.35, y: floor, z: cz + 0.4, angle: -Math.PI / 2 },
      { name: 'Prop_Barrel1', x: area.maxX - 0.8, y: floor, z: area.minZ + 0.8, angle: 0.4 },
      { name: 'Prop_Barrel2_Closed', x: area.maxX - 1.6, y: floor, z: area.minZ + 0.6, angle: 1.2 },
      { name: 'Prop_Barrel2_Closed', x: area.maxX - 0.7, y: floor, z: area.minZ + 1.7, angle: 2 },
      { name: 'Prop_Crate', x: cx + 6.4, y: floor, z: area.minZ + 1.0, angle: 0.1 },
      { name: 'Prop_Chest', x: area.maxX - 1.3, y: floor, z: cz + 2.4, angle: -Math.PI / 2 },
      { name: 'Prop_HealthPack', x: cx - 2.4, y: floor + 1.5, z: area.maxZ - 0.25, angle: Math.PI },
      { name: 'Prop_Mug', x: tableTop.x + 0.6, y: tableTop.y, z: tableTop.z + 0.1, angle: 0.5 },
      { name: 'Prop_Mug', x: benchTop.x + 1.1, y: benchTop.y, z: benchTop.z + 0.2, angle: 2 },
      {
        name: 'Prop_HealthPack_Tube',
        x: benchTop.x - 1.1,
        y: benchTop.y,
        z: benchTop.z - 0.2,
        angle: 0,
      },
      { name: 'Prop_SatelliteDish', x: cx + 6, y: top + 0.2, z: cz - 3, angle: 0.6, scale: 0.8 },
    ],
  };
  // The kit's furniture is solid; chairs and things on tables are not.
  for (const prop of lab.props) {
    const size = KIT_FOOTPRINT[prop.name];
    if (!size || prop.y > floor + 0.5) continue;
    const across = Math.abs(Math.sin(prop.angle)) > 0.7;
    const w = (across ? size[1] : size[0]) / 2,
      d = (across ? size[0] : size[1]) / 2;
    city.colliders.push({
      minX: prop.x - w,
      maxX: prop.x + w,
      minZ: prop.z - d,
      maxZ: prop.z + d,
      minY: 0,
      maxY: floor + 1.2,
    });
  }
  return {
    id,
    kind: 'lab',
    name,
    x: cx,
    z: area.maxZ + 3,
    door: { x: cx, y: floor, z: area.maxZ + 0.8 },
    interior: { ...area, floor, ceiling },
    staff: [],
    counter: { x: lab.bench.x, y: floor, z: lab.bench.z + 1.2 },
    lab,
  };
}

/**
 * The player's safehouse: a six-storey brick walk-up. Switchback stairs climb every
 * floor to the roof. The third floor is furnished; the bed heals. The roof
 * parapet is low enough to jump over, which is a long way down.
 */
export function buildApartment(city: City, cx: number, cz: number): Venue {
  const b = new InteriorBuilder(city),
    m = city.materials;
  const level = 4,
    floors = 6,
    roofY = floors * level;
  const area = { minX: cx - 12, maxX: cx + 12, minZ: cz - 10, maxZ: cz + 10 };
  // Stair shaft against the west wall: landing at the back, flights side by side.
  const sx0 = area.minX + 0.3,
    sx1 = sx0 + 5,
    mid = sx0 + 2.5;
  const landingZ = area.minZ + 0.3,
    flightBack = landingZ + 2,
    flightFront = flightBack + 4,
    stripFront = flightFront + 2;
  const hole = { minX: sx0, maxX: sx1, minZ: landingZ, maxZ: flightFront };
  const door = { from: cx - 1.3, to: cx + 1.3, bottom: 0, top: 3 };
  b.wallX(
    area.maxZ,
    area.minX,
    area.maxX,
    0,
    roofY + 1.1,
    m.plaster,
    m.facadeBrick,
    1,
    [door],
    0.4,
  );
  b.wallX(area.minZ, area.minX, area.maxX, 0, roofY + 1.1, m.plaster, m.facadeBrick, -1, [], 0.4);
  b.wallZ(area.minX, area.minZ, area.maxZ, 0, roofY + 1.1, m.plaster, m.facadeBrick, -1, [], 0.4);
  b.wallZ(area.maxX, area.minZ, area.maxZ, 0, roofY + 1.1, m.plaster, m.facadeBrick, 1, [], 0.4);
  for (let k = 0; k <= floors; k++) {
    const y = k * level + (k === 0 ? 0.08 : 0);
    const top =
      k === 0 ? m.terrazzo : k === floors ? m.roofing : k === 2 ? m.parquet : m.concreteFloor;
    b.slab(
      {
        minX: area.minX + 0.2,
        maxX: area.maxX - 0.2,
        minZ: area.minZ + 0.2,
        maxZ: area.maxZ - 0.2,
      },
      y,
      top,
      k === 0 ? null : m.ceiling,
      k === 0 ? [] : [hole],
    );
    if (k < floors) {
      b.flight(sx0, mid, flightFront, flightBack, y, y + level / 2, m.stair);
      b.slab(
        { minX: sx0, maxX: sx1, minZ: landingZ, maxZ: flightBack },
        y + level / 2,
        m.stair,
        m.ceiling,
      );
      b.flight(mid, sx1, flightBack, flightFront, y + level / 2, y + level, m.stair);
      b.room({ ...area }, y, y + level - 0.3);
      for (let x = -4; x <= 8; x += 6)
        b.light(cx + x, (k + 1) * level - 0.3, cz, 1.2, 1.2, m.lightPanel);
    }
  }
  // A closet fills the low space under the first upper flight.
  b.block(mid, sx1, 0, 1.9, flightBack, flightFront - 1.2, m.plaster);
  b.block(sx0, mid, roofY, roofY + 1, flightFront - 0.05, flightFront + 0.05, m.metal);
  // Divider between flights and the shaft's east wall run the full height.
  b.wallZ(mid, flightBack, flightFront, 0, roofY + 3, m.plaster, null, 1, [], 0.15);
  b.wallZ(sx1, landingZ, flightFront, 0, roofY + 3, m.plaster, null, 1, [], 0.15);
  for (let k = 0; k < floors; k++)
    city.batch.add(
      BOX,
      m.metal,
      sx1 - 0.08,
      k * level + 1,
      (flightBack + flightFront) / 2,
      0.05,
      0.06,
      4,
    );
  // Rooftop: stair bulkhead with a door, water tank and condensers.
  b.wallX(landingZ - 0.15, sx0, sx1, roofY, roofY + 3, m.plaster, m.facadeBrick, -1);
  b.wallZ(sx0 - 0.15, landingZ, stripFront, roofY, roofY + 3, m.plaster, m.facadeBrick, -1);
  b.wallX(stripFront, sx0, sx1 + 0.15, roofY, roofY + 3, m.plaster, m.facadeBrick, 1, [
    { from: mid, to: sx1, bottom: roofY, top: roofY + 2.4 },
  ]);
  b.slab(
    { minX: sx0 - 0.3, maxX: sx1 + 0.3, minZ: landingZ - 0.3, maxZ: stripFront + 0.3 },
    roofY + 3.2,
    m.roofing,
    m.ceiling,
  );
  // Parapet: 1 m high, so a running jump clears it.
  for (const [x0, x1, z0, z1] of [
    [area.minX, area.maxX, area.maxZ - 0.4, area.maxZ],
    [area.minX, area.maxX, area.minZ, area.minZ + 0.4],
    [area.minX, area.minX + 0.4, area.minZ, area.maxZ],
    [area.maxX - 0.4, area.maxX, area.minZ, area.maxZ],
  ])
    b.block(x0, x1, roofY, roofY + 1.1, z0, z1, m.stone);
  city.waterTank(cx + 6, roofY, cz - 4, 1.6);
  for (const [x, z] of [
    [cx + 1, cz + 6],
    [cx + 3, cz + 6],
    [cx + 5, cz + 6],
  ])
    city.furniture.add({
      name: 'exterior_aircon_unit',
      x,
      y: roofY,
      z,
      angle: Math.PI,
      height: 1.1,
    });
  // Lobby.
  city.furniture.add({ name: 'Sofa_01', x: cx + 6, y: 0.08, z: cz + 7, angle: Math.PI, width: 2 });
  city.furniture.add({
    name: 'potted_plant_04',
    x: cx + 3,
    y: 0.08,
    z: cz + 8.8,
    angle: 0,
    height: 1.3,
  });
  b.block(cx + 10.2, cx + 11.7, 0, 2.2, cz - 2, cz + 2, m.metal);
  // Third-floor safehouse loft.
  const f = 2 * level;
  city.furniture.add({
    name: 'vintage_day_bed',
    x: cx + 9,
    y: f,
    z: cz - 7.6,
    angle: 0,
    width: 2.1,
  });
  city.furniture.add({
    name: 'side_table_01',
    x: cx + 10.9,
    y: f,
    z: cz - 8.6,
    angle: 0,
    height: 0.55,
  });
  city.furniture.add({ name: 'sofa_03', x: cx + 3, y: f, z: cz + 3, angle: Math.PI, width: 2.7 });
  city.furniture.add({
    name: 'coffee_table_round_01',
    x: cx + 3,
    y: f,
    z: cz + 1.2,
    angle: 0,
    width: 1.2,
  });
  city.furniture.add({
    name: 'Television_01',
    x: cx + 3,
    y: f + 0.55,
    z: cz - 1.8,
    angle: 0,
    width: 0.75,
  });
  city.furniture.add({
    name: 'side_table_01',
    x: cx + 3,
    y: f,
    z: cz - 1.8,
    angle: 0,
    height: 0.55,
  });
  city.furniture.add({
    name: 'wooden_bookshelf_worn',
    x: cx + 11.4,
    y: f,
    z: cz + 4,
    angle: -Math.PI / 2,
    height: 2.1,
  });
  city.furniture.add({
    name: 'modern_arm_chair_01',
    x: cx + 6.5,
    y: f,
    z: cz + 1.5,
    angle: -Math.PI / 2,
    height: 0.95,
  });
  city.furniture.add({
    name: 'potted_plant_04',
    x: cx - 4,
    y: f,
    z: cz + 9,
    angle: 0,
    height: 1.2,
  });
  city.furniture.add({
    name: 'hanging_picture_frame_01',
    x: cx + 3,
    y: f + 1.7,
    z: cz + 9.75,
    angle: Math.PI,
    height: 0.9,
  });
  b.block(cx - 5, cx + 0.5, f, f + 0.95, cz - 9.7, cz - 8.9, m.wood);
  // Vacant floors under renovation.
  for (const k of [1, 3, 4, 5]) {
    city.furniture.add({
      name: 'wooden_crate_01',
      x: cx + 4 + k,
      y: k * level,
      z: cz - 6,
      angle: k,
      width: 1,
    });
    city.furniture.add({
      name: 'Barrel_01',
      x: cx + 8,
      y: k * level,
      z: cz + 6 - k,
      angle: 0,
      height: 0.95,
    });
  }
  city.buildings.push({
    x: cx,
    z: cz,
    width: 24,
    depth: 20,
    height: roofY + 1,
    kind: 'apartment',
    hollow: true,
  });
  city.addSign('THE MERIDIAN', '#d9f2ff', cx, 3.6, area.maxZ + 0.25, 6, 0.8, 0);
  return {
    id: 'safehouse',
    kind: 'safehouse',
    name: 'The Meridian',
    x: cx,
    z: area.maxZ + 3,
    door: { x: cx, y: 0.08, z: area.maxZ + 0.6 },
    interior: { ...area, floor: 0, ceiling: roofY },
    staff: [],
    counter: { x: cx + 9, y: f, z: cz - 6.2 },
    roof: { x: cx + 6, y: roofY, z: cz + 2 },
  };
}

export const venueDistance = (venue: Venue, p: Position2D) =>
  Math.hypot(venue.x - p.x, venue.z - p.z);
