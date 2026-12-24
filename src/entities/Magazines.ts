import * as THREE from 'three';
import { WEAPONS } from '../game/Weapons.js';
import { arrowModel } from './Bow.js';

const steel = () =>
  new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.38, metalness: 0.75 });
const brass = () =>
  new THREE.MeshStandardMaterial({ color: 0xd3a24a, roughness: 0.25, metalness: 0.9 });
const copper = () =>
  new THREE.MeshStandardMaterial({ color: 0xb56a3a, roughness: 0.3, metalness: 0.85 });

/** A cartridge standing on its base: case, shoulder and bullet. */
function round(radius: number, length: number, shell: THREE.Material, tip: THREE.Material) {
  const group = new THREE.Group();
  const put = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    group.add(mesh);
  };
  put(new THREE.CylinderGeometry(radius, radius, length * 0.62, 14), shell, length * 0.31);
  put(new THREE.CylinderGeometry(radius * 0.8, radius, length * 0.08, 14), shell, length * 0.66);
  put(
    new THREE.CylinderGeometry(radius * 0.12, radius * 0.78, length * 0.3, 14),
    tip,
    length * 0.85,
  );
  return group;
}
/** One magazine of a weapon as it is sold, about a third of a meter tall for the stand. */
export function magazineModel(slot: number) {
  const root = new THREE.Group();
  const weapon = WEAPONS[slot];
  if (!weapon?.magazine) return root;
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    turn = 0,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.z = turn;
    root.add(mesh);
    return mesh;
  };
  if (weapon.kind === 'bow') {
    // A sheaf of ten, tied with a cord.
    const cord = new THREE.MeshStandardMaterial({ color: 0x4a2f1d, roughness: 0.9 });
    for (let i = 0; i < 10; i++) {
      const arrow = arrowModel();
      const a = i * 2.4,
        r = 0.011 * Math.sqrt(i);
      arrow.rotation.x = -Math.PI / 2;
      arrow.position.set(Math.cos(a) * r * 1.4, 0.8, Math.sin(a) * r * 1.4);
      root.add(arrow);
    }
    const tie = add(new THREE.CylinderGeometry(0.052, 0.052, 0.03, 16), cord, 0, 0.42);
    tie.scale.set(1, 1, 1);
    root.scale.setScalar(0.7);
    return root;
  }
  if (weapon.kind === 'rocket') {
    const olive = new THREE.MeshStandardMaterial({ color: 0x5d6a35, roughness: 0.55 });
    const band = new THREE.MeshStandardMaterial({ color: 0xe0a526, roughness: 0.5 });
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 20), olive, 0, 0.21);
    add(new THREE.CylinderGeometry(0.075, 0.05, 0.05, 20), olive, 0, 0.385);
    add(new THREE.CylinderGeometry(0.012, 0.075, 0.17, 20), olive, 0, 0.495);
    add(new THREE.CylinderGeometry(0.0765, 0.0765, 0.018, 20), band, 0, 0.405);
    for (let i = 0; i < 4; i++) {
      const fin = add(new THREE.BoxGeometry(0.09, 0.09, 0.006), steel(), 0, 0.075);
      fin.rotation.y = (i * Math.PI) / 2;
      fin.translateX(0.07);
    }
    return root;
  }
  if (weapon.pellets > 1) {
    // Shells standing in their open box.
    const red = new THREE.MeshStandardMaterial({ color: 0xb3221c, roughness: 0.45 });
    const card = new THREE.MeshStandardMaterial({ color: 0x2f3a24, roughness: 0.8 });
    const gold = brass();
    add(new THREE.BoxGeometry(0.34, 0.1, 0.23), card, 0, 0.05);
    for (let i = 0; i < 6; i++) {
      const x = -0.11 + (i % 3) * 0.11,
        z = i < 3 ? -0.055 : 0.055;
      add(new THREE.CylinderGeometry(0.043, 0.043, 0.06, 18), gold, x, 0.11, z);
      add(new THREE.CylinderGeometry(0.041, 0.041, 0.15, 18), red, x, 0.21, z);
    }
    return root;
  }
  const dark = steel(),
    shell = brass(),
    tip = copper();
  const long = slot === 5,
    pistol = slot === 1;
  const wide = pistol ? 0.075 : 0.085,
    deep = pistol ? 0.11 : long ? 0.21 : 0.15;
  const tall = pistol ? 0.3 : long ? 0.2 : 0.4;
  // A rifle's magazine curves: short sections, each leaning a little further.
  const sections = pistol || long ? 1 : 6;
  let z = 0;
  for (let i = 0; i < sections; i++) {
    const h = tall / sections;
    const lean = sections > 1 ? (sections - 1 - i) * 0.055 : 0;
    const part = add(
      new THREE.BoxGeometry(wide, h + 0.012, deep),
      dark,
      0,
      h * (i + 0.5) + 0.02,
      0,
    );
    part.rotation.x = slot === 4 ? 0 : lean;
    z -= slot === 4 ? 0 : Math.sin(lean) * h;
    part.position.z = -z;
  }
  const top = -z;
  add(new THREE.BoxGeometry(wide + 0.02, 0.025, deep + 0.025), dark, 0, 0.012, 0);
  for (let i = 0; i < 4; i++)
    add(
      new THREE.BoxGeometry(wide + 0.006, 0.008, deep * 0.6),
      shell,
      0,
      0.07 + (i * tall) / 6,
      top * ((i + 1) / 7),
    );
  // The top round, lying in the lips, and two more stood beside it.
  const calibre = pistol || slot === 4 ? 0.026 : 0.021,
    reach = pistol || slot === 4 ? 0.1 : long ? 0.23 : 0.17;
  const loaded = round(calibre, reach, shell, tip);
  loaded.rotation.x = Math.PI / 2;
  loaded.position.set(0, tall + 0.035, top - reach / 2);
  root.add(loaded);
  for (const [x, dz] of [
    [0.11, 0.04],
    [0.155, -0.02],
  ] as const) {
    const loose = round(calibre, reach, shell, tip);
    loose.position.set(x, 0, dz);
    root.add(loose);
  }
  return root;
}
