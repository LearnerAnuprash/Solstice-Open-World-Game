import type * as THREE from 'three';
import type { Character } from '../entities/Character.js';
import type { Beast } from '../../shared/wildlife.js';
import { element, setText } from '../ui/dom.js';
import { Waymark } from '../world/Waymark.js';
import { terrainHeight } from '../world/Terrain.js';
import { countdown, dollars } from '../core/format.js';
import { CREW_COLOR } from './CrewPlay.js';
import type { Prompt } from './Heists.js';
import { BOW } from './Weapons.js';
import { CONTRACT, HUNT_START, OLD_SCAR, tally, type Tally } from '../../shared/hunt.js';

export interface HuntWorld {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly character: Character;
  readonly solo: boolean;
  /** Standing, with nothing else going on. */
  readonly onFoot: boolean;
  /** Bring back what has been hunted out, so there is something to hunt. */
  restock(kind: 'deer' | 'lion', at: { x: number; z: number }, coat?: string): void;
  begun(): void;
  ended(passed: boolean, detail: string): void;
}
const REACH = 5;

/** Sable's hunting contract, for someone playing alone: a bow, three deer and one old lion. */
export class HuntDay {
  private so: Tally | null = null;
  private left = 0;
  private readonly marker: Waymark;
  constructor(private readonly world: HuntWorld) {
    this.marker = new Waymark(world.scene);
  }
  get active() {
    return this.so !== null;
  }
  private get near() {
    if (!this.world.solo || this.active || !this.world.onFoot) return false;
    const p = this.world.character.position;
    return Math.hypot(p.x - HUNT_START.x, p.z - HUNT_START.z) < REACH;
  }
  prompt(): Prompt | null {
    if (this.near)
      return {
        key: 'E',
        text: `Take the hunting contract · ${CONTRACT.deer} deer and Old Scar · ${dollars(CONTRACT.cash)}`,
      };
    return null;
  }
  /** What there is left to do, in the crew missions' corner of the screen. */
  private show(so: Tally) {
    const deer = so.deer < CONTRACT.deer;
    setText(element('coop-title'), 'THE LONG HUNT');
    setText(
      element('coop-objective'),
      deer
        ? 'Hunt three deer with the bow. Shots and running feet scare them off'
        : 'Find Old Scar, the lion with the dark mane, and bring him down',
    );
    setText(element('coop-step'), `STEP ${deer ? 1 : 2} / 2`);
    setText(element('coop-progress'), deer ? `${so.deer} / ${CONTRACT.deer} deer` : '0 / 1 lion');
    setText(element('coop-timer'), countdown(this.left));
    element('coop-bar').style.width = `${(so.deer / (CONTRACT.deer + 1)) * 100}%`;
  }
  private panel(on: boolean) {
    for (const id of ['coop', 'coop-progress-row', 'coop-timer-row'])
      element(id).classList.toggle('hidden', !on);
  }
  /** Where it goes on now. */
  get target() {
    const { so } = this;
    if (!so) return null;
    return so.deer < CONTRACT.deer ? CONTRACT.herd : CONTRACT.pride;
  }
  interact() {
    if (!this.near) return false;
    this.so = { deer: 0, scar: false };
    this.left = CONTRACT.seconds;
    this.world.character.arsenal.lend(BOW);
    this.world.restock('deer', CONTRACT.herd);
    this.panel(true);
    this.world.begun();
    return true;
  }
  felled(beast: Pick<Beast, 'kind' | 'coat'>) {
    if (!this.so) return;
    this.so = tally(this.so, beast);
    if (this.so.scar) return this.end(true, 'The farms can leave their gates open tonight.');
    if (this.so.deer < CONTRACT.deer) this.world.restock('deer', CONTRACT.herd);
    else this.world.restock('lion', CONTRACT.pride, OLD_SCAR);
  }
  private end(passed: boolean, detail: string) {
    this.so = null;
    this.panel(false);
    this.world.character.arsenal.giveBack();
    this.world.ended(passed, detail);
  }
  update(dt: number) {
    const { world } = this;
    if (this.so) {
      this.left -= dt;
      this.show(this.so);
      if (world.character.vitals.dead) this.end(false, 'The savanna won this time.');
      else if (this.left <= 0) this.end(false, 'The light went before you were done.');
    }
    if (world.solo && !this.active)
      this.marker.show(
        { ...HUNT_START, y: terrainHeight(HUNT_START.x, HUNT_START.z) },
        {
          icon: 'bow',
          color: CREW_COLOR,
          title: 'The Long Hunt',
          detail: 'A hunting contract, on your own',
          radius: 3,
        },
      );
    else this.marker.hide();
    this.marker.update(dt, world.camera);
  }
}
