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
}
/** A walk-in place with gameplay hooks: who works there and where things happen. */
export interface Venue {
  id: string;
  kind: 'bank' | 'store' | 'safehouse';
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
 * The player's safehouse: a six-storey brick walk-up. Switchback stairs climb every
 * floor to the roof. The third floor is furnished; the bed saves and heals. The roof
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
