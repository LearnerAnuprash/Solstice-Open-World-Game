import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { weaponModel } from '../entities/WeaponModel.js';
import type { Venue } from '../world/Venues.js';
import { WEAPONS } from './Weapons.js';

/** The guns on show are drawn only this near their shop (m). */
const SHOWN = 45;

/** The gun shops' walls and cases, hung with the very models the player buys. */
export class Armoury {
  private readonly shops: { root: THREE.Group; x: number; z: number }[] = [];
  constructor(
    private readonly scene: THREE.Scene,
    private readonly venues: readonly Venue[],
  ) {}
  useReference(assets: ReferenceAssets) {
    if (this.shops.length) return;
    for (const venue of this.venues) {
      if (!venue.arms) continue;
      const root = new THREE.Group();
      const models = new Map<number, THREE.Group | THREE.Object3D>();
      for (const spot of venue.arms) {
        let model = models.get(spot.slot);
        if (!model) models.set(spot.slot, (model = weaponModel(WEAPONS[spot.slot]!, assets)));
        const gun = new THREE.Group();
        const copy = model.clone(true);
        // About its own middle, so that it hangs where it is told to.
        const middle = new THREE.Box3().setFromObject(copy).getCenter(new THREE.Vector3());
        copy.position.sub(middle);
        const laid = new THREE.Group();
        laid.add(copy);
        laid.rotation.z = spot.lay ?? 0;
        gun.add(laid);
        gun.position.set(spot.x, spot.y, spot.z);
        gun.rotation.y = spot.angle;
        gun.scale.setScalar(spot.scale ?? 1);
        root.add(gun);
      }
      root.traverse((object) => {
        object.castShadow = false;
        object.receiveShadow = true;
        object.updateMatrix();
        object.matrixAutoUpdate = false;
      });
      root.visible = false;
      this.scene.add(root);
      root.updateMatrixWorld(true);
      this.shops.push({ root, x: venue.x, z: venue.z });
    }
  }
  update(player: { x: number; z: number }) {
    for (const { root, x, z } of this.shops)
      root.visible = Math.hypot(player.x - x, player.z - z) < SHOWN;
  }
}
