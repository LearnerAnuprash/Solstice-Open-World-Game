import * as THREE from 'three';
import type { Appearance } from '../core/Appearance.js';
import type { Avatar } from './Avatar.js';

/** The gunsmiths: silver-bearded, in a leather apron with their tools in it. */
export const GUNSMITH: Appearance = {
  body: 'male',
  complexion: 'light',
  hair: 'bald',
  hairColor: 'silver',
  beard: true,
  outfit: 'tunic',
};
/** A leather apron, belted, with a pocket of tools: worn over whatever they have on. */
export function apron(avatar: Avatar) {
  sewn ??= sew();
  avatar.wearOnChest(sewn.clone());
}
/** Made once; every apron after shares its shapes and leather. */
let sewn: THREE.Group | null = null;
function sew() {
  const leather = new THREE.MeshStandardMaterial({
    color: 0x5a3820,
    roughness: 0.62,
    side: THREE.DoubleSide,
  });
  const edge = new THREE.MeshStandardMaterial({ color: 0x33200f, roughness: 0.7 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb9c0c5, roughness: 0.3, metalness: 0.8 });
  const red = new THREE.MeshStandardMaterial({ color: 0xb2382f, roughness: 0.5 });
  const root = new THREE.Group();
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };
  // A bib and a skirt, each a piece of a tube round the front of the body.
  const wrap = (top: number, bottom: number, height: number, half: number) =>
    new THREE.CylinderGeometry(top, bottom, height, 18, 3, true, -half, half * 2);
  const bib = add(wrap(0.205, 0.2, 0.32, 0.72), leather, 0, 1.26, -0.03);
  bib.scale.z = 1.02;
  add(wrap(0.205, 0.265, 0.52, 1.25), leather, 0, 0.85, -0.03);
  add(new THREE.CylinderGeometry(0.212, 0.212, 0.045, 24, 1, true), edge, 0, 1.095, -0.03);
  add(new THREE.BoxGeometry(0.05, 0.05, 0.014), steel, 0, 1.095, 0.183);
  const pocket = add(wrap(0.232, 0.242, 0.15, 0.4), edge, 0, 0.9, -0.028);
  pocket.scale.z = 1.01;
  for (const [x, material] of [
    [-0.05, red],
    [0, steel],
    [0.045, steel],
  ] as const)
    add(new THREE.CylinderGeometry(0.009, 0.009, 0.13, 8), material, x, 0.99, 0.2);
  for (const side of [-1, 1]) {
    const strap = add(new THREE.BoxGeometry(0.026, 0.2, 0.01), edge, side * 0.1, 1.48, 0.13);
    strap.rotation.x = -0.55;
  }
  return root;
}
