import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { City } from '../world/City.js';
import type { HomeSite } from '../world/Homes.js';
import type { Prompt } from './Heists.js';
import { HOME_PRICE, type HomeOwner } from '../../shared/homes.js';
import { dollars, titleCase } from '../core/format.js';

/** How near a sign, a door or a bed something can be done there (m). */
const REACH = 2.4;
/** How long a first E waits for the second that buys the house (s). */
const CONFIRM = 5;
/** The door swings this far open (rad), inward. */
const OPEN = 1.45;

/** One board of the signs' shared canvas: 512 × 192 pixels, in a column of sixteen. */
const BOARD = { width: 512, height: 192 };

/**
 * The houses of Solstice Heights at play: who owns which (the server keeps it online, the
 * save solo), the boards by the pavement (FOR SALE, or the owner's name), buying one with
 * a confirming second E, the owner's front door swinging open as they come up the steps,
 * and resting in the bed upstairs.
 */
export class HomeSales {
  private owners = new Map<string, string>();
  private doors = new Map<string, THREE.Object3D>();
  private readonly angles = new Map<string, number>();
  private canvas: HTMLCanvasElement | null = null;
  private texture: THREE.CanvasTexture | null = null;
  /** The lot a first E was pressed at, and when, for the second that confirms. */
  private pending: { lot: string; at: number } | null = null;
  /** Called to buy: solo pays at once, online asks the server. */
  onBuy: ((site: HomeSite) => void) | null = null;
  onRest: (() => void) | null = null;
  /** The player's own house changed: bought just now (`bought`), or known after joining. */
  onHome: ((site: HomeSite | null, bought: boolean) => void) | null = null;
  constructor(
    private readonly city: City,
    /** This player's name: owners are known by name. */
    private name: () => string,
  ) {}
  get sites() {
    return this.city.homes;
  }
  /** The player's own house, if they have one. */
  get mine(): HomeSite | null {
    const me = this.name();
    return this.sites.find((site) => this.owners.get(site.lot.id) === me) ?? null;
  }
  /** Everyone's houses, as the server (or the save) has them; `fresh` when just bought. */
  setOwners(owners: readonly HomeOwner[], fresh = false) {
    const before = this.mine;
    this.owners = new Map(owners.map((entry) => [entry.lot, entry.owner]));
    for (const site of this.sites)
      site.doorway.enabled = this.owners.get(site.lot.id) !== this.name();
    this.paintBoards();
    const after = this.mine;
    if (after !== before) this.onHome?.(after, fresh);
  }
  ownerOf(site: HomeSite) {
    return this.owners.get(site.lot.id) ?? null;
  }
  /** The door leaves, once the house model has loaded. */
  useDoors(doors: Map<string, THREE.Object3D>) {
    this.doors = doors;
    for (const [lot, door] of doors) {
      door.userData.closed = door.rotation.y;
      this.angles.set(lot, 0);
    }
  }
  /** Boards on posts by every lot's pavement: two draws for all sixteen. */
  buildSigns(scene: THREE.Scene) {
    const canvas = document.createElement('canvas');
    canvas.width = BOARD.width;
    canvas.height = BOARD.height * this.sites.length;
    this.canvas = canvas;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const boards: THREE.BufferGeometry[] = [],
      posts: THREE.BufferGeometry[] = [];
    this.sites.forEach((site, i) => {
      const { x, y, z, angle } = site.sign;
      const board = new THREE.BoxGeometry(1.4, 0.525, 0.05);
      // Only the street face shows the painted board; the rest is its edge color.
      const uv = board.attributes.uv as THREE.BufferAttribute;
      const top = 1 - i / this.sites.length,
        bottom = 1 - (i + 1) / this.sites.length;
      for (let k = 0; k < uv.count; k++) {
        const face = Math.floor(k / 4);
        if (face === 4) uv.setXY(k, uv.getX(k), bottom + uv.getY(k) * (top - bottom));
        else uv.setXY(k, 0.98, top - 0.01);
      }
      board.rotateY(angle).translate(x, y + 1.25, z);
      boards.push(board);
      for (const side of [-0.6, 0.6])
        posts.push(
          new THREE.BoxGeometry(0.07, 1.5, 0.07)
            .translate(side, 0.75, -0.04)
            .rotateY(angle)
            .translate(x, y, z),
        );
    });
    const signs = new THREE.Mesh(
      mergeGeometries(boards)!,
      new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.6 }),
    );
    const wood = new THREE.Mesh(
      mergeGeometries(posts)!,
      new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.7 }),
    );
    for (const mesh of [signs, wood]) {
      mesh.castShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.name = 'Home signs';
      scene.add(mesh);
    }
    this.paintBoards();
  }
  /** FOR SALE and the price, or the number and the owner's name. */
  private paintBoards() {
    const canvas = this.canvas;
    if (!canvas || !this.texture) return;
    const g = canvas.getContext('2d')!;
    this.sites.forEach((site, i) => {
      const y = i * BOARD.height;
      const owner = this.ownerOf(site);
      g.fillStyle = owner ? '#f6f1e4' : '#b8332a';
      g.fillRect(0, y, BOARD.width, BOARD.height);
      g.strokeStyle = owner ? '#3b4a3f' : '#f6f1e4';
      g.lineWidth = 8;
      g.strokeRect(10, y + 10, BOARD.width - 20, BOARD.height - 20);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = owner ? '#24302a' : '#ffffff';
      g.font = "700 64px 'Jost Variable', Jost, sans-serif";
      g.fillText(owner ? `No. ${site.lot.number}` : 'FOR SALE', BOARD.width / 2, y + 70);
      g.font = "500 40px 'Jost Variable', Jost, sans-serif";
      g.fillText(
        owner ? titleCase(owner).slice(0, 20) : `${dollars(HOME_PRICE)} · No. ${site.lot.number}`,
        BOARD.width / 2,
        y + 138,
      );
    });
    this.texture.needsUpdate = true;
  }
  /** The site whose sign or front door the player is at. */
  private siteAt(position: THREE.Vector3) {
    for (const site of this.sites)
      for (const spot of [site.sign, site.door])
        if (
          Math.hypot(position.x - spot.x, position.z - spot.z) < REACH &&
          Math.abs(position.y - spot.y) < 2
        )
          return site;
    return null;
  }
  private atBed(position: THREE.Vector3, site: HomeSite | null) {
    return (
      !!site &&
      Math.hypot(position.x - site.bed.x, position.z - site.bed.z) < REACH &&
      Math.abs(position.y - site.bed.y) < 1.5
    );
  }
  /** Swing owners' doors, and say what E would do here. */
  update(dt: number, position: THREE.Vector3, onFoot: boolean, elapsed: number): Prompt | null {
    const mine = this.mine;
    for (const [lot, door] of this.doors) {
      const site = this.sites.find((s) => s.lot.id === lot)!;
      const open =
        !!mine &&
        mine === site &&
        Math.hypot(position.x - site.hinge.x, position.z - site.hinge.z) < 3.6;
      const angle = this.angles.get(lot) ?? 0;
      const next = angle + ((open ? OPEN : 0) - angle) * Math.min(1, dt * 5);
      if (Math.abs(next - angle) < 1e-4) continue;
      this.angles.set(lot, next);
      door.rotation.y = (door.userData.closed as number) + next;
    }
    if (this.pending && elapsed - this.pending.at > CONFIRM) this.pending = null;
    if (!onFoot) return null;
    if (this.atBed(position, mine)) return { text: 'Rest · restore health', key: 'E' };
    const site = this.siteAt(position);
    if (!site) return null;
    const owner = this.ownerOf(site);
    const address = `${site.lot.number} Solstice Heights`;
    if (owner === this.name()) return { text: `${address} · your house` };
    if (owner) return { text: `${address} · ${titleCase(owner)}'s house` };
    if (mine) return { text: `${address} · for sale · you have No. ${mine.lot.number}` };
    if (this.pending?.lot === site.lot.id)
      return { text: `Press E again to buy ${address} for ${dollars(HOME_PRICE)}`, key: 'E' };
    return { text: `Buy ${address} · ${dollars(HOME_PRICE)}`, key: 'E' };
  }
  /** E: rest at home, or buy the house here (a second E within a few seconds confirms). */
  interact(position: THREE.Vector3, elapsed: number, cash: number, notify: (text: string) => void) {
    const mine = this.mine;
    if (this.atBed(position, mine)) {
      this.onRest?.();
      return true;
    }
    const site = this.siteAt(position);
    if (!site || this.ownerOf(site) || mine) return !!site;
    if (this.pending?.lot !== site.lot.id) {
      this.pending = { lot: site.lot.id, at: elapsed };
      return true;
    }
    this.pending = null;
    if (cash < HOME_PRICE) {
      notify(`${dollars(HOME_PRICE)} buys a house here. Come back when you have it.`);
      return true;
    }
    this.onBuy?.(site);
    return true;
  }
}
