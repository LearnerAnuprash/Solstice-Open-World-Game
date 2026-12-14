import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';

globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      this.onloadend?.();
    });
  }
};
mkdirSync('public/assets/weapons', { recursive: true });
for (const [name, length] of [
  ['Pistol_1', 0.32],
  ['AssaultRifle_1', 0.95],
  ['Shotgun_1', 1.1],
  ['SubmachineGun_1', 0.65],
  ['SniperRifle_1', 1.4],
]) {
  const source = `scripts/.reference-weapons/${name}`;
  const materials = new MTLLoader().parse(readFileSync(`${source}.mtl`, 'utf8'), '');
  const model = new OBJLoader()
    .setMaterials(materials)
    .parse(readFileSync(`${source}.obj`, 'utf8'));
  const box = new THREE.Box3().setFromObject(model);
  const scale = length / (box.max.x - box.min.x);
  // Original firearm grips sit at the origin; +X is the muzzle direction.
  const matrix = new THREE.Matrix4()
    .makeRotationY(Math.PI / 2)
    .scale(new THREE.Vector3(scale, scale, scale));
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.applyMatrix4(matrix);
    const convert = (original) =>
      new THREE.MeshStandardMaterial({
        name: original.name,
        color: original.color,
        metalness: original.name.includes('Wood') ? 0 : 0.65,
        roughness: 0.4,
      });
    object.material = Array.isArray(object.material)
      ? object.material.map(convert)
      : convert(object.material);
  });
  model.name = name;
  model.userData.muzzle = [0, (box.max.y - 0.1) * scale, -box.max.x * scale];
  const result = await new GLTFExporter().parseAsync(model, { binary: true });
  writeFileSync(`public/assets/weapons/${name}.glb`, Buffer.from(result));
}
rmSync('scripts/.reference-weapons', { recursive: true });
