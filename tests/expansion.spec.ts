import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { readModel } from './helpers/reference.js';
import { ReferenceAssets, GUN_MODELS, VILLAGE_MODELS } from '../src/assets/ReferenceAssets.js';
import { Escort } from '../src/game/Escort.js';
import { Avatar } from '../src/entities/Avatar.js';
import { Character } from '../src/entities/Character.js';
import { Monsters } from '../src/entities/Monsters.js';
import { DEFAULT_APPEARANCE } from '../src/core/Appearance.js';
import { Arsenal, FISTS } from '../src/game/Weapons.js';
import { Progression } from '../src/game/Progression.js';
import { Combat } from '../src/game/Combat.js';
import { VILLAGES } from '../src/world/Terrain.js';
import { rockGeometry } from '../src/world/Region.js';
import type { City } from '../src/world/City.js';
import type { Pedestrians } from '../src/entities/Pedestrians.js';
import { buildMedievalVillages } from '../src/world/MedievalVillage.js';
import { CAMERA_MODES, ChaseCamera } from '../src/rendering/ChaseCamera.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { Input } from '../src/core/Input.js';
import { SaveStore } from '../src/core/SaveStore.js';
import { fakeCity } from './helpers/city.js';

let assets: ReferenceAssets;
test.beforeAll(async () => {
  assets = new ReferenceAssets();
  for (const body of ['male', 'female'] as const)
    assets.characters.set(
      body,
      (
        await readModel(
          `public/assets/characters/Superhero_${body === 'male' ? 'Male' : 'Female'}_FullBody.gltf`,
        )
      ).scene,
    );
  const animation = await readModel('public/assets/animations/universal.gltf');
  assets.animationSource = animation.scene;
  assets.animations = animation.animations;
  for (const name of GUN_MODELS) {
    const scene = (await readModel(`public/assets/weapons/${name}.glb`)).scene;
    scene.userData.muzzle = scene.getObjectByName(name)!.userData.muzzle;
    assets.weapons.set(name, scene);
  }
  for (const name of VILLAGE_MODELS)
    assets.village.set(name, (await readModel(`public/assets/village/${name}.gltf`)).scene);
  for (const name of ['Imp', 'Puglin'])
    assets.monsters.set(name, (await readModel(`public/assets/monsters/${name}.glb`)).scene);
});
const emptyCity = () => fakeCity();
const emptyCrowd = { walkers: [], hit: () => false } as unknown as Pedestrians;
const controls = () =>
  Object.assign(Object.create(Input.prototype) as Input, {
    keys: new Set<string>(),
    orbit: 0,
    pitch: 0.15,
    zoom: 0,
    aiming: false,
    locked: false,
    dragging: false,
    firing: false,
  });
const bounds = (root: THREE.Object3D) => {
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (object instanceof THREE.SkinnedMesh) object.skeleton.update();
  });
  return new THREE.Box3().setFromObject(root, true);
};

test('expansion assets resolve locally and retain 43 real animation clips', () => {
  for (const folder of ['animations', 'village'])
    for (const file of readdirSync(`public/assets/${folder}`).filter((name) =>
      name.endsWith('.gltf'),
    )) {
      const json = JSON.parse(readFileSync(`public/assets/${folder}/${file}`, 'utf8'));
      for (const dependency of [...(json.buffers ?? []), ...(json.images ?? [])])
        expect(existsSync(resolve(`public/assets/${folder}`, dependency.uri)), dependency.uri).toBe(
          true,
        );
    }
  expect(assets.animations).toHaveLength(43);
  expect(
    assets.animations.find((clip) => clip.name === 'Sword_Attack')!.tracks.length,
  ).toBeGreaterThan(40);
  expect(assets.village.size).toBe(16);
  expect(assets.weapons.size).toBe(5);
});

test('library animation retargets both character bodies without moving the physics root or stretching limbs', () => {
  for (const body of ['male', 'female'] as const) {
    const avatar = new Avatar(assets, { ...DEFAULT_APPEARANCE, body, hair: 'bald' });
    const untouched = new Avatar(assets, { ...DEFAULT_APPEARANCE, body, hair: 'bald' });
    const original = untouched.root.getObjectByName('thigh_l')!.quaternion.clone();
    for (const speed of [0, 1.5, 6.5, 11]) {
      for (let i = 0; i < 40; i++) avatar.pose(i / 10, speed, false, 0, false, 1 / 60);
      const box = bounds(avatar.root);
      expect(box.min.y).toBeGreaterThan(-0.3);
      expect(box.max.y).toBeLessThan(2.35);
      expect(box.getSize(new THREE.Vector3()).length()).toBeLessThan(3);
      expect(avatar.root.position.length()).toBe(0);
    }
    expect(avatar.animator!.current).toBe('Sprint_Loop');
    expect(untouched.root.getObjectByName('thigh_l')!.quaternion.equals(original)).toBe(true);
    avatar.dispose();
    untouched.dispose();
  }
});

test('all weapons stay attached to the animated hand and reference gun geometry survives switching', () => {
  const character = new Character(new THREE.Scene());
  character.arsenal.level = 4;
  for (const slot of [0, 1, 2, 3, 4, 5, 6]) character.arsenal.buy(slot);
  character.useReference(assets, { ...DEFAULT_APPEARANCE, hair: 'bald' });
  const input = controls();
  input.aiming = true;
  for (const slot of [1, 2, 3, 4, 5, 6, 7, 8, 0, FISTS, 2]) {
    character.equip(slot);
    for (let i = 0; i < 30; i++) character.update(1 / 60, input, emptyCity(), 0);
    expect(character.weaponMesh.parent!.name).toBe('hand_r');
    const grip = character.weaponMesh.getWorldPosition(new THREE.Vector3());
    const hand = character.weaponMesh.parent!.getWorldPosition(new THREE.Vector3());
    expect(grip.distanceTo(hand)).toBeLessThan(0.1);
    expect(bounds(character.mesh).max.y).toBeLessThan(3.8);
    expect(Number.isFinite(character.muzzlePosition(new THREE.Vector3()).length())).toBe(true);
    if (slot > 0 && slot < 6) expect(character.weaponMesh.children[0].userData.owned).toBe(false);
  }
  // At neutral aim the actual barrel points forward, rather than across the player's body.
  const direction = new THREE.Vector3(0, 0, -1).transformDirection(
    character.weaponMesh.matrixWorld,
  );
  expect(direction.z).toBeLessThan(-0.9);
  expect(assets.weapons.get('SniperRifle_1')!.userData.muzzle[2]).toBeLessThan(-0.9);
});

test('only bought weapons and earned swords come to hand, and rounds follow the magazine rules', () => {
  const arsenal = new Arsenal(),
    progress = new Progression();
  // A new player has their fists and nothing else.
  expect(arsenal.slot).toBe(FISTS);
  expect(arsenal.available).toEqual([FISTS]);
  expect(arsenal.equip(1)).toBe(false);
  expect(arsenal.cycle(1)).toBe(FISTS);
  // A bought gun comes empty; bought rounds fill its magazine first, then are spare.
  expect(arsenal.buy(1)).toBe(true);
  expect(arsenal.buy(1)).toBe(false);
  expect([arsenal.ammo[1], arsenal.reserve[1]]).toEqual([0, 0]);
  expect(arsenal.addAmmo(1, 24)).toBe(24);
  expect([arsenal.ammo[1], arsenal.reserve[1]]).toEqual([12, 12]);
  arsenal.buy(6);
  arsenal.addAmmo(6, 1);
  expect(arsenal.available).toEqual([FISTS, 1, 6]);
  arsenal.equip(6);
  expect(arsenal.cycle(1)).toBe(FISTS);
  expect(arsenal.cycle(-1)).toBe(6);
  expect(arsenal.equip(7)).toBe(false);
  expect(arsenal.equip(NaN)).toBe(false);
  // Swords are earned by level, never bought.
  progress.award(100);
  arsenal.level = progress.level;
  expect(arsenal.cycle(1)).toBe(7);
  expect(arsenal.cycle(1)).toBe(FISTS);
  progress.award(380);
  arsenal.level = progress.level;
  expect(progress.level).toBe(4);
  expect(arsenal.equip(8)).toBe(true);
  arsenal.buy(5);
  arsenal.addAmmo(5, 5);
  arsenal.equip(5);
  expect(arsenal.update(2, true)).toBe(true);
  expect(arsenal.update(2, true)).toBe(false);
  arsenal.update(0.1, false);
  expect(arsenal.update(0.1, true)).toBe(true);
  expect(arsenal.ammo[5]).toBe(3);
  // The bazooka fires its one rocket, then clicks dry: there is nothing spare to load.
  arsenal.equip(6);
  arsenal.update(2, false);
  expect(arsenal.update(0.1, true)).toBe(true);
  expect(arsenal.ammo[6]).toBe(0);
  arsenal.update(2, false);
  expect(arsenal.update(0.1, true)).toBe(false);
  expect(arsenal.dry).toBe(true);
  expect(arsenal.reloading).toBe(0);
  // Two rockets from the shop: one goes straight into the empty launcher, one is spare,
  // and once that one is fired the next pull reloads.
  expect(arsenal.addAmmo(6, 2)).toBe(2);
  expect([arsenal.ammo[6], arsenal.reserve[6]]).toEqual([1, 1]);
  arsenal.update(2, false);
  expect(arsenal.update(0.1, true)).toBe(true);
  arsenal.update(2, false);
  expect(arsenal.update(0.1, true)).toBe(false);
  expect(arsenal.reloading).toBeGreaterThan(0);
  // Saved as rounds per weapon; a save cannot grant swords, unknown slots or extra rounds.
  const saved = arsenal.loadout();
  expect(saved.weapons).toEqual([1, 5, 6]);
  const restored = new Arsenal();
  restored.apply(saved);
  expect(restored.rounds(6)).toBe(arsenal.rounds(6));
  restored.apply({ weapons: [7, 99, 1], ammo: [0, 9999] });
  expect([...restored.owned]).toEqual([1]);
  expect(restored.rounds(1)).toBe(132);
});

test('medieval modules assemble into instanced houses at terrain height', () => {
  const scene = new THREE.Scene();
  const city = {
    scene,
    villageLots: VILLAGES.map((village, index) => ({
      ...village,
      width: index ? 6 : 4,
      floors: index ? 2 : 1,
      scale: 1.45,
    })),
  } as unknown as City;
  buildMedievalVillages(city, assets);
  expect(scene.children.length).toBeGreaterThan(10);
  expect(scene.children.length).toBeLessThan(100);
  let instances = 0;
  scene.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) {
      instances += object.count;
      expect(object.geometry.attributes.position.count).toBeGreaterThan(3);
      expect(Number.isFinite(object.boundingSphere!.radius)).toBe(true);
    }
  });
  expect(instances).toBeGreaterThan(80);
  const box = bounds(scene);
  expect(box.min.y).toBeGreaterThan(23);
  expect(box.max.y).toBeLessThan(70);
});

test('village monsters pursue, telegraph attacks, take damage, award XP once and respawn away from players', () => {
  const scene = new THREE.Scene(),
    city = emptyCity();
  let xp = 0;
  const monsters = new Monsters(
    scene,
    city,
    (amount) => {
      xp += amount;
    },
    () => 0.75,
  );
  monsters.populate(assets);
  expect(monsters.creatures).toHaveLength(16);
  const creature = monsters.creatures[0],
    character = new Character(scene);
  for (let i = 1; i < monsters.creatures.length; i++) monsters.creatures[i].position.x += 500;
  character.position.copy(creature.position).add(new THREE.Vector3(0, 0.3, 1.8));
  monsters.update(1 / 60, character, character.position, null);
  expect(creature.windup).toBeGreaterThan(0);
  expect(character.vitals.health).toBe(100);
  for (let i = 0; i < 40; i++) {
    character.vitals.update(1 / 60, false);
    monsters.update(1 / 60, character, character.position, null);
  }
  expect(character.vitals.health).toBeLessThan(100);
  const monsterBox = bounds(creature.root);
  expect(monsterBox.getSize(new THREE.Vector3()).length()).toBeLessThan(4);
  monsters.hit(0, 1000);
  monsters.hit(0, 1000);
  expect(xp).toBe(creature.xp);
  monsters.update(46, character, character.position, null);
  expect(creature.health).toBe(0);
  character.position.x += 200;
  monsters.update(1 / 60, character, character.position, null);
  expect(creature.health).toBe(creature.maxHealth);
});

test('sniper shots hit creatures at range and buildings stop both bullets and splash damage', () => {
  const scene = new THREE.Scene(),
    city = emptyCity();
  let xp = 0;
  const monsters = new Monsters(scene, city, (amount) => {
    xp += amount;
  });
  monsters.populate(assets);
  for (const creature of monsters.creatures) {
    creature.health = 0;
    creature.position.x = 500;
  }
  const creature = monsters.creatures[0];
  creature.health = 80;
  creature.position.set(0, 0, -100);
  const character = new Character(scene);
  character.position.set(0, 0.3, 0);
  character.arsenal.buy(5);
  character.arsenal.buy(6);
  character.equip(5);
  character.aiming = true;
  const camera = new THREE.PerspectiveCamera(16, 1, 0.1, 1000);
  camera.position.set(0, 1.5, 5);
  camera.lookAt(0, 0.9, -100);
  camera.updateMatrixWorld();
  const combat = new Combat(scene);
  city.buildings.push({ x: 0, z: -20, width: 10, depth: 2, height: 10 });
  expect(combat.fire(character, camera, emptyCrowd, city, monsters)).toBe(0);
  expect(creature.health).toBe(80);
  city.buildings.length = 0;
  expect(combat.fire(character, camera, emptyCrowd, city, monsters)).toBe(1);
  expect(creature.health).toBe(0);
  expect(xp).toBe(creature.xp);
  creature.health = 80;
  creature.position.set(0, 0, -9);
  city.buildings.push({ x: 0, z: -7, width: 12, depth: 1, height: 10 });
  character.equip(6);
  camera.lookAt(0, 0.9, -9);
  camera.updateMatrixWorld();
  combat.fire(character, camera, emptyCrowd, city, monsters);
  expect(combat.activeRockets).toBe(1);
  for (let i = 0; i < 60; i++) combat.update(1 / 60);
  expect(combat.activeRockets).toBe(0);
  expect(creature.health).toBe(80);
  city.buildings.length = 0;
  combat.fire(character, camera, emptyCrowd, city, monsters);
  for (let i = 0; i < 60; i++) combat.update(1 / 60);
  expect(creature.health).toBe(0);
});

test('aiming camera smoothly scopes, restores view, and is blocked by nearby buildings', () => {
  const scene = new THREE.Scene(),
    character = new Character(scene),
    camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000),
    chase = new ChaseCamera(camera),
    input = controls(),
    city = emptyCity();
  character.position.set(0, 0.3, 0);
  character.arsenal.buy(5);
  character.equip(5);
  character.aiming = true;
  for (let i = 0; i < 90; i++) chase.update(1 / 60, null, character, input, city, false, null!);
  expect(camera.fov).toBeCloseTo(16);
  expect(character.mesh.visible).toBe(false);
  character.aiming = false;
  for (let i = 0; i < 90; i++) chase.update(1 / 60, null, character, input, city, false, null!);
  expect(camera.fov).toBeCloseTo(60);
  expect(character.mesh.visible).toBe(true);
  // The default view sits close over the shoulder.
  expect(camera.position.z).toBeGreaterThan(2.6);
  expect(camera.position.z).toBeLessThan(3.6);
  city.buildings.push({ x: 0, z: 2, width: 10, depth: 1, height: 10 });
  chase.update(1 / 60, null, character, input, city, false, null!);
  expect(camera.position.z).toBeLessThan(1.5);
});

test('C cycles close, far and first-person views on foot and from the driver seat', () => {
  const scene = new THREE.Scene(),
    character = new Character(scene),
    camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000),
    chase = new ChaseCamera(camera),
    input = controls(),
    city = emptyCity();
  character.position.set(0, 0.3, 0);
  const settle = (vehicle: Vehicle | null) => {
    for (let i = 0; i < 90; i++)
      chase.update(1 / 60, vehicle, character, input, city, false, null!);
  };
  settle(null);
  const close = camera.position.z;
  chase.cycle();
  settle(null);
  expect(CAMERA_MODES[chase.mode]).toBe('Far camera');
  expect(camera.position.z).toBeGreaterThan(close + 1);
  chase.cycle();
  settle(null);
  expect(chase.firstPerson).toBe(true);
  expect(character.firstPerson).toBe(true);
  // At head height, just in front of the face, looking where the player looks.
  expect(Math.hypot(camera.position.x, camera.position.z)).toBeLessThan(0.3);
  expect(camera.position.y).toBeGreaterThan(1.4);
  expect(camera.getWorldDirection(new THREE.Vector3()).z).toBeLessThan(-0.9);

  const car = new Vehicle(scene, 1, 0xff0000, { x: 0, z: 0 }, 0, 'police');
  settle(car);
  const seat = car.mesh.worldToLocal(camera.position.clone());
  // Driver's side, under the roof, between the dash and the back of the cabin.
  expect(seat.x).toBeLessThan(-0.2);
  expect(seat.y).toBeGreaterThan(1.1);
  expect(seat.y).toBeLessThan(1.57);
  expect(Math.abs(seat.z)).toBeLessThan(0.5);
  expect(car.mesh.getObjectByName('Cockpit')?.visible).toBe(true);
  expect(camera.getWorldDirection(new THREE.Vector3()).z).toBeLessThan(-0.9);
  // The wheel follows the steering.
  car.steering = 0.5;
  settle(car);
  let turned = false;
  car.mesh.getObjectByName('Cockpit')!.traverse((object) => {
    if (Math.abs(object.rotation.z - 0.5 * 2.3) < 1e-6) turned = true;
  });
  expect(turned).toBe(true);

  chase.cycle();
  settle(car);
  expect(chase.mode).toBe(0);
  expect(car.mesh.getObjectByName('Cockpit')?.visible).toBe(false);
  const behind = car.mesh.worldToLocal(camera.position.clone());
  expect(behind.z).toBeGreaterThan(4.5);
  expect(behind.z).toBeLessThan(8);
});

test('XP persists with legacy and malformed saves falling back safely', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let stored = '';
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (_key: string, value: string) => {
        stored = value;
      },
    },
  });
  try {
    new SaveStore().write({ xp: 480 });
    expect(new Progression(new SaveStore().data.xp).level).toBe(4);
    stored = '{"xp":-99}';
    expect(new SaveStore().data.xp).toBe(0);
    stored = '{"xp":"900"}';
    expect(new SaveStore().data.xp).toBe(0);
    stored = '{"quality":"low"}';
    expect(new SaveStore().data.xp).toBe(0);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('mouse button chords keep aiming while firing, clear on blur, and wheel selects without zoom', () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window'),
    originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const surface = Object.assign(new EventTarget(), { setPointerCapture() {} });
  const documentTarget = Object.assign(new EventTarget(), {
    getElementById: () => surface,
    activeElement: null,
    pointerLockElement: null,
  });
  const windowTarget = new EventTarget();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: windowTarget });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: documentTarget });
  const dispatch = (
    target: EventTarget,
    name: string,
    properties: Record<string, number | string | boolean>,
  ) => target.dispatchEvent(Object.assign(new Event(name, { cancelable: true }), properties));
  try {
    const actions: string[] = [];
    let active = true;
    const input = new Input(
      (action) => actions.push(action),
      () => active,
      () => {},
    );
    dispatch(surface, 'mousedown', { button: 2 });
    dispatch(surface, 'mousedown', { button: 0 });
    expect(input.aiming).toBe(true);
    expect(input.firing).toBe(true);
    dispatch(windowTarget, 'mouseup', { button: 0 });
    expect(input.aiming).toBe(true);
    // Let go before any frame saw it: the click still counts, for one frame.
    expect(input.firing).toBe(true);
    input.settle();
    expect(input.firing).toBe(false);
    dispatch(surface, 'mousedown', { button: 0 });
    input.settle();
    expect(input.firing).toBe(true);
    dispatch(windowTarget, 'mouseup', { button: 0 });
    expect(input.firing).toBe(false);
    dispatch(surface, 'wheel', { deltaY: 120 });
    expect(actions).toEqual(['weaponNext']);
    expect(input.zoom).toBe(0);
    dispatch(windowTarget, 'keydown', { code: 'Digit9', repeat: false });
    expect(actions.at(-1)).toBe('weapon9');
    dispatch(windowTarget, 'blur', {});
    expect(input.aiming).toBe(false);
    expect(input.firing).toBe(false);
    expect(input.keys.size).toBe(0);
    active = false;
    dispatch(surface, 'mousedown', { button: 2 });
    expect(input.aiming).toBe(false);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('somebody being brought home sits bound, then keeps up behind whoever fetched them', () => {
  const g = new Proxy({} as Record<string, unknown>, {
    get: (_, key) =>
      key === 'measureText'
        ? () => ({ width: 10 })
        : key === 'getImageData'
          ? () => ({ data: new Uint8ClampedArray(4) })
          : () => {},
    set: () => true,
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ width: 0, height: 0, getContext: () => g }) },
  });
  try {
    const scene = new THREE.Scene();
    const escort = new Escort(assets, scene, { groundAt: () => 2 });
    const [body, chair] = scene.children as [THREE.Object3D, THREE.Object3D];
    const seat = { x: 10, z: -4, angle: Math.PI / 2 };
    const hips = new THREE.Vector3();
    const pelvis = () => {
      scene.updateMatrixWorld(true);
      return body.getObjectByName('pelvis')!.getWorldPosition(hips);
    };
    for (let i = 0; i < 40; i++) escort.update(1 / 30, { held: seat });
    expect(chair.visible).toBe(true);
    expect(Math.hypot(pelvis().x - 10, hips.z + 4)).toBeLessThan(0.15);
    expect(hips.y).toBeGreaterThan(2.45);
    expect(hips.y).toBeLessThan(2.7);
    // Nobody has reached them: still tied up, though the place is clear.
    escort.update(1 / 30, { waits: { x: 10, z: -4 } });
    expect(chair.getObjectByName('rope')!.visible).toBe(true);
    const lead = { x: 10, y: 2, z: -5.5, angle: 0 };
    let last = body.position.clone(),
      most = 0;
    const walk = (frames: number, speed: number) => {
      for (let i = 0; i < frames; i++) {
        lead.z -= speed / 60;
        escort.update(1 / 60, { follows: lead });
        most = Math.max(most, body.position.distanceTo(last) * 60);
        last = body.position.clone();
      }
    };
    escort.update(1 / 60, { follows: lead });
    last = body.position.clone();
    walk(120, 7.8);
    expect(chair.getObjectByName('rope')!.visible).toBe(false);
    expect(Math.hypot(body.position.x - lead.x, body.position.z - lead.z)).toBeLessThan(5);
    expect(most).toBeLessThan(13);
    // And stands still once there.
    walk(120, 0);
    const rest = body.position.clone();
    walk(30, 0);
    expect(body.position.distanceTo(rest)).toBeLessThan(0.01);
    expect(Math.abs(body.position.z - lead.z)).toBeGreaterThan(0.8);
    expect(Math.abs(body.position.z - lead.z)).toBeLessThan(2);
    escort.dispose();
    expect(scene.children).toHaveLength(0);
  } finally {
    Reflect.deleteProperty(globalThis, 'document');
  }
});

test('boulders are whole: no torn edges, and solid well below the ground', () => {
  for (const seed of [11, 12, 13]) {
    const geometry = rockGeometry(seed);
    const at = geometry.attributes.position!;
    // Every edge is shared by exactly two triangles.
    const edges = new Map<string, number>();
    const key = (i: number) => [at.getX(i), at.getY(i), at.getZ(i)].map((n) => n.toFixed(4)).join();
    for (let i = 0; i < at.count; i += 3)
      for (const [a, b] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ] as const) {
        const edge = [key(i + a), key(i + b)].sort().join('|');
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
      }
    expect([...edges.values()].every((n) => n === 2)).toBe(true);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.min.y).toBeLessThan(-0.6);
    expect(geometry.boundingBox!.max.y).toBeGreaterThan(0.5);
  }
});
