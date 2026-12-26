import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { UNIFORMS } from '../../shared/outfits.js';
import { angleDelta, clamp } from '../core/math.js';
import { Avatar } from '../entities/Avatar.js';
import { seatOccupant } from '../entities/Seats.js';
import type { Vehicle } from '../entities/Vehicle.js';
import type { City } from '../world/City.js';
import { glasses, KROSTO_LOOKS } from './Lab.js';
import { boundChair, CHAIR } from './MissionProps.js';

/** Where whoever brings them is. */
export interface Lead {
  x: number;
  y: number;
  z: number;
  angle: number;
}
/** What they are doing: tied up somewhere, walking behind someone, or in a car's seat. */
export type Escorted =
  | { held: { x: number; z: number; angle: number } }
  | { waits: { x: number; z: number } }
  | { follows: Lead }
  | { rides: Vehicle; seat: number };

/** How far behind they walk, when they set off after you, and their best speed (m, m/s). */
const BEHIND = 1.3,
  SLACK = 0.4,
  FASTEST = 12.5;

/** Dr. Krosto, being brought home: bound to a chair, then a step behind, then in the car. */
export class Escort {
  private readonly avatar: Avatar;
  private readonly chair = boundChair();
  private readonly at = new THREE.Vector3();
  private angle = 0;
  private speed = 0;
  private placed = false;
  private bound = false;
  private time = 0;
  private readonly spot = new THREE.Vector3();
  private readonly pole = new THREE.Vector3();
  constructor(
    assets: ReferenceAssets,
    private readonly scene: THREE.Scene,
    private readonly city: Pick<City, 'groundAt'>,
  ) {
    this.avatar = new Avatar(assets, KROSTO_LOOKS, UNIFORMS.doctor);
    this.avatar.wearOnHead(glasses(this.avatar.eyeBox()));
    this.chair.visible = false;
    scene.add(this.avatar.root, this.chair);
  }
  update(dt: number, now: Escorted) {
    this.time += dt;
    const { avatar } = this;
    if ('rides' in now) {
      this.placed = false;
      avatar.root.visible = !!now.rides.referenceModel;
      seatOccupant(avatar, now.rides, now.seat, dt);
      return;
    }
    avatar.root.visible = true;
    if (avatar.root.parent !== this.scene) this.scene.add(avatar.root);
    if ('held' in now) return this.sit(dt, now.held);
    // Still tied up until somebody gets to them.
    const { position } = this.chair;
    if (
      'waits' in now &&
      this.bound &&
      Math.hypot(now.waits.x - position.x, now.waits.z - position.z) < 0.5
    )
      return this.sit(dt, { x: position.x, z: position.z, angle: this.chair.rotation.y });
    this.bound = false;
    const rope = this.chair.getObjectByName('rope');
    if (rope) rope.visible = false;
    if ('waits' in now) {
      // Where the chair stood, or where whoever brought them fell.
      const { x, z } = now.waits;
      if (!this.placed || Math.hypot(x - this.at.x, z - this.at.z) > 2.5)
        this.at.set(x, this.city.groundAt(x, z, 1.8), z);
      this.speed = 0;
    } else this.follow(dt, now.follows);
    this.placed = true;
    avatar.root.position.copy(this.at);
    avatar.root.rotation.set(0, this.angle, 0);
    avatar.pose(0, this.speed, false, 0, false, dt, {
      walk: 'Walk_Formal_Loop',
      clip: 'waits' in now ? 'Crouch_Idle_Loop' : 'Idle_Loop',
    });
  }
  private follow(dt: number, lead: Lead) {
    const x = lead.x + Math.sin(lead.angle) * BEHIND,
      z = lead.z + Math.cos(lead.angle) * BEHIND;
    let dx = x - this.at.x,
      dz = z - this.at.z;
    // Out of a car, or put somewhere else with whoever they are with.
    if (!this.placed || Math.hypot(dx, dz) > 25) {
      this.at.set(x, lead.y, z);
      this.angle = lead.angle;
      this.speed = dx = dz = 0;
    }
    const gap = Math.hypot(dx, dz);
    // Standing about they are left in peace until you have really gone somewhere.
    const want = gap > (this.speed > 0.2 ? SLACK * 0.5 : SLACK) ? clamp(gap * 3.2, 1, FASTEST) : 0;
    this.speed += (want - this.speed) * Math.min(1, dt * 9);
    if (!want && this.speed < 0.15) this.speed = 0;
    const step = Math.min(gap, this.speed * dt);
    if (gap > 0.01) {
      this.at.x += (dx / gap) * step;
      this.at.z += (dz / gap) * step;
    }
    this.at.y = this.city.groundAt(this.at.x, this.at.z, lead.y + 0.5);
    const face = this.speed > 0.4 ? Math.atan2(-dx, -dz) : lead.angle;
    this.angle += angleDelta(this.angle, face) * Math.min(1, dt * 8);
  }
  /** In the chair, wrists behind its back, trying the knots now and then. */
  private sit(dt: number, { x, z, angle }: { x: number; z: number; angle: number }) {
    const { avatar, chair } = this;
    const floor = this.city.groundAt(x, z, 1.8);
    chair.visible = this.bound = true;
    chair.position.set(x, floor, z);
    chair.rotation.y = angle;
    avatar.root.position.set(x, floor, z);
    avatar.root.rotation.set(0, angle, 0);
    avatar.pose(0, 0, false, 0, false, dt, { clip: 'Sitting_Idle_Loop' });
    // The clip sits somewhere of its own: bring the hips over the seat.
    avatar.jointPosition('pelvis', this.spot);
    avatar.root.position.y += CHAIR.seat + 0.09 - this.spot.y;
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    const back = CHAIR.hips - this.spot.z,
      across = -this.spot.x;
    avatar.root.position.x += cos * across + sin * back;
    avatar.root.position.z += -sin * across + cos * back;
    const struggle = Math.max(0, Math.sin(this.time * 0.7)) ** 6;
    const tug = Math.sin(this.time * 17) * 0.05 * struggle;
    avatar.turn('spine_02', tug * 1.4, 'y');
    avatar.turn('Head', Math.sin(this.time * 0.9) * 0.45 + tug * 2, 'y');
    avatar.root.updateWorldMatrix(true, true);
    for (const side of ['l', 'r'] as const) {
      const way = side === 'r' ? 1 : -1;
      chair.updateWorldMatrix(true, false);
      chair.localToWorld(this.spot.set(way * 0.07 + tug * 0.4, CHAIR.wrists, CHAIR.behind));
      this.pole.set(cos * way + sin * 0.8, -0.4, -sin * way + cos * 0.8);
      avatar.reach(side, this.spot, this.pole);
    }
    this.at.set(x, floor, z);
    this.angle = angle;
    this.placed = true;
  }
  dispose() {
    this.chair.removeFromParent();
    this.avatar.root.removeFromParent();
    this.avatar.dispose();
  }
}
