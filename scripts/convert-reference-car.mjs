// Bake the supplied FBX transforms and merge by surface; retain real wheel pivots.
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';

globalThis.window = { URL };
globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((data) => {
      this.result = data;
      this.onloadend?.();
    });
  }
  readAsDataURL(blob) {
    blob.arrayBuffer().then((data) => {
      this.result = `data:${blob.type};base64,${Buffer.from(data).toString('base64')}`;
      this.onloadend?.();
    });
  }
};
const manager = new THREE.LoadingManager();
manager.addHandler(/.*/, {
  setPath() {
    return this;
  },
  load() {
    return new THREE.Texture();
  },
});
const input = new URL('./.reference-car.fbx', import.meta.url);
const bytes = readFileSync(input);
const source = new FBXLoader(manager).parse(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  '',
);
source.updateMatrixWorld(true);
const bounds = new THREE.Box3().setFromObject(source),
  scale = 4.7 / (bounds.max.z - bounds.min.z);
const transform = new THREE.Matrix4().makeScale(scale, scale, scale);
transform.setPosition(0, -bounds.min.y * scale, 0);
const materials = {
  paint: new THREE.MeshStandardMaterial({
    name: 'paint',
    color: 0xeeeeee,
    metalness: 0.65,
    roughness: 0.24,
  }),
  trim: new THREE.MeshStandardMaterial({
    name: 'trim',
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.25,
    roughness: 0.65,
  }),
  metal: new THREE.MeshStandardMaterial({
    name: 'metal',
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.85,
    roughness: 0.26,
  }),
  rubber: new THREE.MeshStandardMaterial({
    name: 'rubber',
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.95,
  }),
  glass: new THREE.MeshStandardMaterial({
    name: 'glass',
    color: 0x334956,
    metalness: 0.15,
    roughness: 0.15,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  }),
  headlight: new THREE.MeshStandardMaterial({
    name: 'headlight',
    color: 0xfff4de,
    emissive: 0xffebbf,
    emissiveIntensity: 1.5,
  }),
  taillight: new THREE.MeshStandardMaterial({
    name: 'taillight',
    color: 0xe22e36,
    emissive: 0xdd2222,
    emissiveIntensity: 1.2,
  }),
  interior: new THREE.MeshStandardMaterial({ name: 'interior', color: 0xffffff, roughness: 0.8 }),
  grille: new THREE.MeshStandardMaterial({ name: 'grille', color: 0x333333, roughness: 0.7 }),
};
const groups = new Map(),
  pivots = new Map();
source.traverse((mesh) => {
  if (!mesh.isMesh) return;
  const wheel = /wheel_/i.test(mesh.name) ? mesh.name.toUpperCase().replace('PP_', '') : 'BODY';
  if (wheel !== 'BODY')
    pivots.set(wheel, mesh.getWorldPosition(new THREE.Vector3()).applyMatrix4(transform));
  const geometry = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone())
    .applyMatrix4(mesh.matrixWorld)
    .applyMatrix4(transform);
  const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const ranges = geometry.groups.length
    ? geometry.groups
    : [{ start: 0, count: geometry.attributes.position.count, materialIndex: 0 }];
  for (const range of ranges) {
    const original = list[range.materialIndex],
      name = mesh.name,
      brightness = original.color.getHSL({}).l;
    let category = wheel !== 'BODY' ? (brightness < 0.08 ? 'rubber' : 'metal') : 'trim';
    if (wheel === 'BODY') {
      if ((name === 'PP_Body' && range.materialIndex === 0) || name === 'PP_FuelLid')
        category = 'paint';
      else if (/Window_Glass|Windshield|Glasscover/.test(name)) category = 'glass';
      else if (/HeadLight_LED|HeadLight_DRLs|Headlight_Beams/.test(name)) category = 'headlight';
      else if (
        /TailLight_LED|TailLight_Brakes|Back_Reflectors/.test(name) ||
        name === 'PP_TailLight'
      )
        category = 'taillight';
      else if (name === 'PP_Interior') category = 'interior';
      else if (name === 'PP_Grill_Base') category = 'grille';
      else if (/Engine_Cylinders|Exhaust|ORVM/.test(name)) category = 'metal';
    }
    const part = new THREE.BufferGeometry();
    for (const attrName of ['position', 'normal', 'uv']) {
      const attr = geometry.attributes[attrName];
      if (attr)
        part.setAttribute(
          attrName,
          new THREE.Float32BufferAttribute(
            attr.array.slice(
              range.start * attr.itemSize,
              (range.start + range.count) * attr.itemSize,
            ),
            attr.itemSize,
          ),
        );
    }
    const colors = new Float32Array(range.count * 3);
    for (let i = 0; i < range.count; i++) original.color.toArray(colors, i * 3);
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (wheel !== 'BODY') {
      const p = pivots.get(wheel);
      part.translate(-p.x, -p.y, -p.z);
    }
    const key = `${wheel}:${category}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(part);
  }
  geometry.dispose();
});
const car = new THREE.Group();
car.name = 'Audi_R8_Pink_Planet';
const parents = new Map();
for (const [key, parts] of groups) {
  const [part, surface] = key.split(':');
  if (!parents.has(part)) {
    const group = new THREE.Group();
    group.name = part;
    if (pivots.has(part)) group.position.copy(pivots.get(part));
    parents.set(part, group);
    car.add(group);
  }
  const geometry = mergeVertices(mergeGeometries(parts));
  const mesh = new THREE.Mesh(geometry, materials[surface]);
  mesh.name = `${part}_${surface}`;
  parents.get(part).add(mesh);
  parts.forEach((p) => p.dispose());
}
car.userData.source = 'Assets_Reference/PP SuperCar01 AUDI R8.zip';
const result = await new GLTFExporter().parseAsync(car, { binary: true });
writeFileSync(
  new URL('../public/assets/vehicles/audi-r8.glb', import.meta.url),
  Buffer.from(result),
);
unlinkSync(input);
console.log(
  `Converted Audi R8: ${(result.byteLength / 1024).toFixed(0)} KiB, four animated wheels.`,
);
