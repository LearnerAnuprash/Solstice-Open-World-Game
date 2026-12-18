import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ReferenceAssets } from '../src/assets/ReferenceAssets.js';
import { Avatar } from '../src/entities/Avatar.js';
import { Vehicle } from '../src/entities/Vehicle.js';
import { DEFAULT_APPEARANCE, HAIRSTYLES, normalizeAppearance } from '../src/core/Appearance.js';
import { SaveStore } from '../src/core/SaveStore.js';

const directory = resolve('public/assets/characters');
// These tests parse the real mesh/bone buffers. Image decoding is left to browser tests.
async function model(name: string) {
  const json = JSON.parse(readFileSync(resolve(directory, `${name}.gltf`), 'utf8'));
  json.buffers.forEach((buffer: { uri: string }) => {
    buffer.uri = `data:application/octet-stream;base64,${readFileSync(resolve(directory, buffer.uri)).toString('base64')}`;
  });
  for (const material of json.materials) {
    delete material.normalTexture;
    delete material.pbrMetallicRoughness.baseColorTexture;
    delete material.pbrMetallicRoughness.metallicRoughnessTexture;
  }
  json.images = [];
  json.textures = [];
  const gltf = await new GLTFLoader().parseAsync(JSON.stringify(json), '');
  return gltf.scene;
}
let assets: ReferenceAssets;
test.beforeAll(async () => {
  if (!globalThis.ProgressEvent)
    Object.defineProperty(globalThis, 'ProgressEvent', { configurable: true, value: class {} });
  assets = new ReferenceAssets();
  assets.characters.set('male', await model('Superhero_Male_FullBody'));
  assets.characters.set('female', await model('Superhero_Female_FullBody'));
  for (const hair of [
    'Hair_Buzzed',
    'Hair_BuzzedFemale',
    'Hair_Buns',
    'Hair_Long',
    'Hair_SimpleParted',
    'Hair_Beard',
  ])
    assets.hairstyles.set(hair, await model(hair));
  for (const body of ['male', 'female'])
    for (const complexion of ['light', 'dark'])
      assets.skinTextures.set(`${body}:${complexion}`, new THREE.Texture());
  const data = readFileSync('public/assets/vehicles/audi-r8.glb');
  const audi = (
    await new GLTFLoader().parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      '',
    )
  ).scene;
  assets.vehicles.set('sports', audi);
});

function updateBones(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (object instanceof THREE.SkinnedMesh) object.skeleton.update();
  });
}

test('every packaged model buffer and texture resolves locally, including corrected aliases', () => {
  let models = 0;
  for (const name of readdirSync(directory).filter((name) => name.endsWith('.gltf'))) {
    const json = JSON.parse(readFileSync(resolve(directory, name), 'utf8'));
    for (const resource of [...json.buffers, ...json.images]) {
      expect(resource.uri).not.toMatch(/https?:|\.\./);
      expect(existsSync(resolve(directory, resource.uri)), `${name}: ${resource.uri}`).toBe(true);
    }
    for (const mesh of json.meshes)
      for (const primitive of mesh.primitives)
        expect(json.accessors[primitive.attributes.POSITION].count).toBeGreaterThan(100);
    models++;
  }
  expect(models).toBe(8);
  expect(readFileSync(resolve(directory, 'LICENSE.txt'), 'utf8')).toContain('CC0');
});

test('real character rigs animate independently and every hair/body combination stays at head height', () => {
  const one = new Avatar(assets, { ...DEFAULT_APPEARANCE });
  const two = new Avatar(assets, { ...DEFAULT_APPEARANCE });
  const before = two.root.getObjectByName('thigh_l')!.quaternion.clone();
  one.pose(Math.PI / 2, 8, true);
  updateBones(one.root);
  expect(two.root.getObjectByName('thigh_l')!.quaternion.equals(before)).toBe(true);
  expect(one.root.getObjectByName('thigh_l')!.quaternion.equals(before)).toBe(false);
  for (const body of ['male', 'female'] as const)
    for (const hair of HAIRSTYLES) {
      one.setAppearance({ ...DEFAULT_APPEARANCE, body, hair, beard: true });
      updateBones(one.root);
      const bounds = new THREE.Box3().setFromObject(one.root, true);
      expect(bounds.min.y).toBeGreaterThan(-0.08);
      expect(bounds.max.y).toBeGreaterThan(1.7);
      expect(bounds.max.y).toBeLessThan(2.1);
      expect(bounds.max.x - bounds.min.x).toBeLessThan(1.2); // lowered arms, not a T-pose
      one.root.traverse((object) => {
        if (object instanceof THREE.Mesh && object.name.startsWith('Hair_')) {
          const hairBounds = new THREE.Box3().setFromObject(object, true);
          expect(hairBounds.min.y).toBeGreaterThan(1.35);
          expect(hairBounds.max.y).toBeLessThan(2.1);
        }
      });
    }
  one.dispose();
  two.pose(1, 6);
  updateBones(two.root);
  expect(new THREE.Box3().setFromObject(two.root, true).max.y).toBeGreaterThan(1.7);
  two.dispose();
});

test('the imported supercar replaces the body and four wheels without changing driving physics', () => {
  const car = new Vehicle(new THREE.Scene(), 0, 0x7ac9bb, { x: 0, z: 0 });
  car.useModel(assets.car!);
  expect(car.name).toBe('VARENNE AXIS');
  expect(car.referenceModel).toBe(true);
  expect(car.wheels).toHaveLength(4);
  expect(car.wheels.every((wheel) => wheel.name.startsWith('WHEEL_'))).toBe(true);
  const bounds = new THREE.Box3().setFromObject(car.body, true);
  expect(bounds.max.z - bounds.min.z).toBeCloseTo(4.7, 1);
  expect(bounds.max.y - bounds.min.y).toBeLessThan(1.6);
  car.speed = 20;
  car.animate(0.1);
  expect(Math.abs(car.wheels[0].rotation.x)).toBeGreaterThan(1);
  let vertices = 0;
  car.mesh.traverse((object) => {
    if (object instanceof THREE.Mesh) vertices += object.geometry.attributes.position.count;
  });
  expect(vertices).toBeGreaterThan(15000);
});

test('appearance survives storage reload and malformed fields fall back independently', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  try {
    const save = new SaveStore();
    save.write({
      appearance: {
        body: 'female',
        complexion: 'dark',
        hair: 'buns',
        hairColor: 'auburn',
        beard: false,
        outfit: 'scout',
      },
    });
    expect(new SaveStore().data.appearance).toEqual(save.data.appearance);
    // An outfit that was never bought is taken off on load; a bought one stays on.
    save.write({ appearance: { ...save.data.appearance, outfit: 'warden' } });
    expect(new SaveStore().data.appearance.outfit).toBe(DEFAULT_APPEARANCE.outfit);
    save.write({ outfits: ['warden', 'not-an-outfit'] });
    expect(new SaveStore().data.outfits).toEqual(['warden']);
    expect(new SaveStore().data.appearance.outfit).toBe('warden');
    expect(
      normalizeAppearance({
        body: 'female',
        hair: '<script>',
        hairColor: '__proto__',
        complexion: 5,
        beard: 'true',
        outfit: '../../etc',
      }),
    ).toEqual({ ...DEFAULT_APPEARANCE, body: 'female' });
    values.set('solstice.save.v1', JSON.stringify({ quality: 'low' }));
    expect(new SaveStore().data.appearance).toEqual(DEFAULT_APPEARANCE);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

// Optional local diagnostic: export posed triangles for CPU-only visual inspection.
test('posed reference surfaces remain finite', () => {
  const avatar = new Avatar(assets, { ...DEFAULT_APPEARANCE, body: 'female', hair: 'long' });
  avatar.root.rotation.y = Math.PI;
  avatar.pose(0, 0);
  updateBones(avatar.root);
  const surfaces: { name: string; vertices: number[][]; indices: number[] }[] = [];
  avatar.root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const point = new THREE.Vector3(),
      vertices = [];
    for (let i = 0; i < object.geometry.attributes.position.count; i++) {
      object.getVertexPosition(i, point).applyMatrix4(object.matrixWorld);
      expect(Number.isFinite(point.x + point.y + point.z)).toBe(true);
      vertices.push(point.toArray());
    }
    surfaces.push({
      name: object.name,
      vertices,
      indices: object.geometry.index
        ? Array.from(object.geometry.index.array)
        : Array.from({ length: vertices.length }, (_, i) => i),
    });
  });
  if (process.env.SOLSTICE_EXPORT_POSE)
    writeFileSync('/tmp/solstice-avatar-surfaces.json', JSON.stringify(surfaces));
  avatar.dispose();
});
