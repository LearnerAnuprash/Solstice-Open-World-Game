import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import type { Weapon } from '../game/Weapons.js';
import { bowModel, restBow } from './Bow.js';

export function weaponModel(weapon: Weapon, assets: ReferenceAssets | null) {
  if (weapon.model && assets?.weapons.has(weapon.model)) {
    const source = assets.weapons.get(weapon.model)!;
    const model = source.clone(true);
    model.userData = { ...source.userData, owned: false };
    return model;
  }
  if (weapon.kind === 'bow') {
    const bow = bowModel();
    restBow(bow);
    return bow;
  }
  const root = new THREE.Group();
  root.userData.owned = true;
  // Bare hands: nothing to hold.
  if (weapon.kind === 'fists') return root;
  const metal = new THREE.MeshStandardMaterial({ color: 0x536069, metalness: 0.8, roughness: 0.3 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe8bc62, metalness: 0.75, roughness: 0.3 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  };
  if (weapon.kind === 'rocket') {
    const olive = new THREE.MeshStandardMaterial({
      color: 0x626c3a,
      metalness: 0.4,
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
    add(
      new THREE.CylinderGeometry(0.115, 0.115, 1.25, 12, 1, true).rotateX(Math.PI / 2),
      olive,
      0,
      0.16,
      -0.18,
    );
    for (const z of [-0.82, 0.45])
      add(new THREE.TorusGeometry(0.118, 0.024, 6, 12), metal, 0, 0.16, z);
    add(new THREE.BoxGeometry(0.08, 0.24, 0.12), metal, 0, -0.02, 0);
    add(new THREE.BoxGeometry(0.07, 0.13, 0.05), metal, 0, 0.32, -0.42);
    root.userData.muzzle = [0, 0.16, -0.86];
  } else if (weapon.kind === 'sword') {
    const enchanted = weapon.level > 2;
    const blade = new THREE.MeshStandardMaterial({
      color: enchanted ? 0x93f6ff : 0xd3e0e4,
      metalness: 0.75,
      roughness: 0.2,
      emissive: enchanted ? 0x45c9ef : 0x000000,
      emissiveIntensity: 0.65,
    });
    const shape = new THREE.Shape();
    shape.moveTo(-0.065, 0.18);
    shape.lineTo(-0.065, 1.05);
    shape.lineTo(0, 1.32);
    shape.lineTo(0.065, 1.05);
    shape.lineTo(0.065, 0.18);
    shape.closePath();
    add(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.025,
        bevelEnabled: true,
        bevelSize: 0.014,
        bevelThickness: 0.008,
        bevelSegments: 1,
        steps: 1,
      }),
      blade,
      0,
      0,
      -0.0125,
    );
    add(new THREE.BoxGeometry(0.4, 0.06, 0.07), gold, 0, 0.16);
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 8), metal, 0, 0);
    add(new THREE.IcosahedronGeometry(0.065, 0), gold, 0, -0.17);
    if (enchanted)
      for (let y = 0.35; y < 1; y += 0.14)
        add(new THREE.OctahedronGeometry(0.035), gold, 0, y, 0.04);
  } else if (weapon.kind === 'melee') {
    for (let x = -0.075; x <= 0.075; x += 0.05)
      add(new THREE.TorusGeometry(0.027, 0.012, 5, 8), gold, x, 0.02, -0.03);
  } else {
    // CPU simulation tests may omit assets; the real game requires every imported firearm.
    add(new THREE.BoxGeometry(0.08, 0.1, 0.4), metal, 0, 0.1, -0.16);
    root.userData.muzzle = [0, 0.1, -0.4];
  }
  return root;
}

export function releaseWeapon(root: THREE.Group) {
  for (const model of root.children)
    if (model.userData.owned) {
      const materials = new Set<THREE.Material>();
      model.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          for (const material of Array.isArray(object.material)
            ? object.material
            : [object.material])
            materials.add(material);
        }
      });
      materials.forEach((material) => material.dispose());
    }
  root.clear();
}
