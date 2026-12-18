import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { Avatar } from '../entities/Avatar.js';
import type { Display, Venue } from '../world/Venues.js';

/** Mannequins are drawn only this near (m), and cast shadows nearer still. */
const SHOWN = 70,
  SHADOWED = 24;

/**
 * The clothes shops' mannequins: plastic figures in the outfits for sale, posed once and
 * left standing in the windows and on the floor, so the stock shows from the street.
 */
export class Boutique {
  private readonly figures: { avatar: Avatar; spot: Display; shadowed: boolean }[] = [];
  constructor(
    private readonly scene: THREE.Scene,
    private readonly venues: readonly Venue[],
  ) {}
  useReference(assets: ReferenceAssets) {
    if (this.figures.length) return;
    let k = 0;
    for (const venue of this.venues)
      for (const spot of venue.displays ?? []) {
        const avatar = new Avatar(assets, {
          body: k++ % 2 ? 'female' : 'male',
          complexion: 'light',
          hair: 'bald',
          hairColor: 'black',
          beard: false,
          outfit: spot.outfit,
        });
        avatar.mannequin();
        // A relaxed stance, posed once and held.
        avatar.pose(0, 0, false, 0, false, 0.4, { clip: 'Idle_Loop', still: true });
        avatar.root.position.set(spot.x, spot.y, spot.z);
        avatar.root.rotation.y = spot.angle;
        avatar.setShadows(false);
        this.scene.add(avatar.root);
        this.figures.push({ avatar, spot, shadowed: false });
      }
  }
  update(player: { x: number; z: number }) {
    for (const figure of this.figures) {
      const distance = Math.hypot(player.x - figure.spot.x, player.z - figure.spot.z);
      figure.avatar.root.visible = distance < SHOWN;
      const shadowed = distance < SHADOWED;
      if (shadowed !== figure.shadowed) {
        figure.shadowed = shadowed;
        figure.avatar.setShadows(shadowed);
      }
    }
  }
  get count() {
    return this.figures.length;
  }
}
