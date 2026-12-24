import * as THREE from 'three';
import { plainer } from '../rendering/Simpler.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { crowdAppearance } from '../core/Appearance.js';
import type { Position2D } from '../core/types.js';
import { UNIFORMS } from '../../shared/outfits.js';
import { routeOf } from '../../shared/race.js';
import { terrainHeight } from '../world/Terrain.js';
import { beside, CROWD_SPOTS } from '../world/RaceProps.js';
import { Avatar } from './Avatar.js';

/** How many people line the road, half of them cheerleaders, by graphics quality. */
const SIZE = { high: 16, medium: 14, low: 8 };
/** They are drawn only this near (m), and move at full rate nearer still. */
const SHOWN = 230,
  LIVELY = 70;
/** A crowd is only sent on to the next place once the driver is this far past it (m). */
const LEFT_BEHIND = 45;

interface Fan {
  avatar: Avatar;
  cheers: boolean;
  x: number;
  z: number;
  /** Which way they face, and how far they have hopped back from a car. */
  angle: number;
  back: number;
  beat: number;
}

/** A pompom: strips of foil standing out every way from the hand. */
function pompom() {
  const strips: THREE.BufferGeometry[] = [];
  const out = new THREE.Vector3(),
    turn = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 70; i++) {
    // Evenly over a ball, on a golden spiral.
    const y = 1 - (2 * (i + 0.5)) / 70,
      r = Math.sqrt(1 - y * y),
      a = i * 2.39996;
    out.set(Math.cos(a) * r, y, Math.sin(a) * r);
    turn.setFromUnitVectors(up, out);
    strips.push(
      new THREE.PlaneGeometry(0.035, 0.19).translate(0, 0.09, 0).rotateY(i).applyQuaternion(turn),
    );
  }
  return mergeGeometries(strips)!;
}

/**
 * The cheerleaders and spectators of a race. There is one crowd, and it is always at the
 * next place along the road where people stand, so the whole course is lined for the cost
 * of a few people.
 */
export class RaceCrowd {
  private readonly fans: Fan[] = [];
  private assets: ReferenceAssets | null = null;
  private spot = -1;
  private time = 0;
  private readonly hand = new THREE.Vector3();
  private readonly pole = new THREE.Vector3();
  private readonly foil = [0xffd23a, 0xffffff].map(
    (color) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.35,
        metalness: 0.3,
        side: THREE.DoubleSide,
      }),
  );
  private pompom: THREE.BufferGeometry | null = null;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly quality: () => keyof typeof SIZE,
  ) {}
  useReference(assets: ReferenceAssets) {
    this.assets = assets;
  }
  get count() {
    return this.fans.filter((f) => f.avatar.root.visible).length;
  }
  /** One more person each call until all are there, so that no frame has to build them all. */
  private gather() {
    const i = this.fans.length;
    if (!this.assets || i >= SIZE[this.quality()]) return;
    const cheers = i % 4 < 2;
    const looks = crowdAppearance(i * 3 + 1);
    const avatar = new Avatar(
      this.assets,
      cheers ? { ...looks, body: i % 8 === 1 ? 'male' : 'female', beard: false } : looks,
      cheers ? UNIFORMS.cheer : null,
    );
    if (cheers) {
      this.pompom ??= pompom();
      for (const side of ['l', 'r'] as const)
        avatar.hold(side, new THREE.Mesh(this.pompom, this.foil[side === 'l' ? 0 : 1]));
    }
    avatar.setShadows(false);
    avatar.root.visible = false;
    this.scene.add(avatar.root);
    this.fans.push({ avatar, cheers, x: 0, z: 0, angle: 0, back: 0, beat: i * 0.37 });
    if (this.spot >= 0) this.stand(this.spot);
  }
  /** Line both sides (or the one) of a place: cheerleaders in the middle, the rest beside. */
  private stand(index: number) {
    this.spot = index;
    const { route, at, side } = CROWD_SPOTS[index]!;
    this.fans.forEach((fan, i) => {
      const across = side || (i % 2 ? 1 : -1);
      const row = side ? i : Math.floor(i / 2);
      // 0, 1, −1, 2, −2… along the road, everyone a little out of line.
      const place = (row % 2 ? 1 : -1) * Math.ceil(row / 2) * (side ? 1.15 : 1.5);
      const p = beside(routeOf(route), at + place, across * (8.6 + ((i * 7) % 5) * 0.22));
      fan.x = p.x;
      fan.z = p.z;
      fan.back = 0;
      // Facing the road: a figure at angle a looks along (−sin a, −cos a).
      const lx = p.dz * across,
        lz = -p.dx * across;
      fan.angle = Math.atan2(-lx, -lz);
      fan.avatar.root.rotation.y = fan.angle;
    });
  }
  /** Be at the nearest place ahead of the driver, and cheer. Returns how loud, 0 to 1. */
  update(dt: number, p: Position2D, vx: number, vz: number, cars: readonly Position2D[]) {
    this.time += dt;
    this.gather();
    let best = this.spot,
      nearest = Infinity;
    const speed = Math.hypot(vx, vz);
    CROWD_SPOTS.forEach((spot, i) => {
      const q = beside(routeOf(spot.route), spot.at, 0);
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      // One already passed only counts while it is still close by.
      const behind = speed > 3 && (q.x - p.x) * vx + (q.z - p.z) * vz < 0;
      const score = behind && d > LEFT_BEHIND ? d + 2000 : d;
      if (score < nearest) [nearest, best] = [score, i];
    });
    if (best !== this.spot) this.stand(best);
    for (const fan of this.fans) this.cheer(fan, dt, p, cars);
    return Math.max(0, 1 - nearest / 90);
  }
  private cheer(fan: Fan, dt: number, p: Position2D, cars: readonly Position2D[]) {
    const { avatar } = fan;
    const distance = Math.hypot(fan.x - p.x, fan.z - p.z);
    avatar.root.visible = distance < SHOWN;
    if (!avatar.root.visible) return;
    avatar.setPlain(plainer(distance, avatar.isPlain));
    // Out of the way of a car coming off the road at them.
    const close = Math.min(...cars.map((c) => Math.hypot(c.x - fan.x, c.z - fan.z)), distance);
    const wanted = close < 6 ? 5 : 0;
    fan.back += (wanted - fan.back) * Math.min(1, dt * (wanted ? 9 : 1.5));
    const x = fan.x + Math.sin(fan.angle) * fan.back,
      z = fan.z + Math.cos(fan.angle) * fan.back;
    const t = this.time * (fan.cheers ? 7 : 5) + fan.beat * (fan.cheers ? 0.6 : 9);
    const hop = Math.max(0, Math.sin(t)) * (fan.cheers ? 0.16 : 0.09);
    avatar.root.position.set(x, terrainHeight(x, z) + hop, z);
    // Far off, a pose held now and then is enough.
    if (distance > LIVELY && Math.floor(this.time * 12 + fan.beat) % 3) return;
    avatar.pose(0, 0, false, 0, false, distance > LIVELY ? dt * 3 : dt, {
      clip: fan.cheers ? 'Dance_Loop' : 'Idle_Loop',
    });
    avatar.root.updateWorldMatrix(true, false);
    for (const [side, sign] of [
      ['l', -1],
      ['r', 1],
    ] as const) {
      // Cheerleaders punch the air by turns, the pompoms wide apart; the rest wave.
      const lift = fan.cheers
        ? 1.55 + 0.42 * Math.sin(t / 2 + (sign > 0 ? Math.PI : 0))
        : 1.75 + 0.1 * Math.sin(t);
      const wide = fan.cheers ? 0.5 : 0.36 + 0.12 * Math.sin(t * 1.3 + fan.beat);
      avatar.root.localToWorld(this.hand.set(sign * wide, lift, -0.18));
      this.pole.set(sign, -0.4, 0.2).transformDirection(avatar.root.matrixWorld);
      avatar.reach(side, this.hand, this.pole, fan.cheers || fan.beat % 1 < 0.7 ? 1 : 0);
    }
  }
  hide() {
    this.spot = -1;
    for (const fan of this.fans) fan.avatar.root.visible = false;
  }
}
