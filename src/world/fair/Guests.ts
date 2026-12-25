import * as THREE from 'three';
import type { FairPose } from '../../../shared/fair.js';
import type { Avatar } from '../../entities/Avatar.js';
import type { Fairground } from './Fairground.js';
import { carryIt, handTo, holdOn, sitIn } from './FairCrowd.js';
import { BITE } from './Grip.js';
import { Kit } from './Kit.js';
import { DODGEM_COLORS, dodgemCar, wallBike } from './MoreRides.js';
import { handheld, type Held } from './Treats.js';

interface Guest {
  avatar: Avatar;
  grip: THREE.Group;
  shown: string;
  held: Held | null;
  /** The motorcycle or dodgem car they came in. */
  machine: { ride: string; group: THREE.Group } | null;
  seat: string;
  /** When the bite they are taking began, on this game's clock; −1 between bites. */
  since: number;
}
const tilt = new THREE.Euler(0, 0, 0, 'YXZ'),
  offset = new THREE.Vector3();

/** Other players at the fair: on their rides, with what they bought in their hands. */
export class Guests {
  private readonly guests = new Map<string, Guest>();
  constructor(private readonly fair: Fairground) {}
  private guest(id: string, avatar: Avatar) {
    let guest = this.guests.get(id);
    if (guest?.avatar !== avatar) {
      if (guest) this.drop(id);
      guest = {
        avatar,
        grip: new THREE.Group(),
        shown: '',
        held: null,
        machine: null,
        seat: '',
        since: -1,
      };
      avatar.hold('r', guest.grip);
      this.guests.set(id, guest);
    }
    return guest;
  }
  /** Seats that are taken on a ride. */
  taken(ride: string) {
    const seats: number[] = [];
    for (const { seat } of this.guests.values())
      if (seat.startsWith(`${ride}/`)) seats.push(Number(seat.slice(ride.length + 1)));
    return seats;
  }
  /** Put someone on their ride: true when this has posed the whole body. */
  ride(
    id: string,
    avatar: Avatar,
    pose: FairPose | undefined,
    at: THREE.Vector3,
    angle: number,
    dt: number,
    clock: number,
  ) {
    if (!pose && !this.guests.has(id)) return false;
    const guest = this.guest(id, avatar);
    guest.seat = pose?.ride ? `${pose.ride}/${pose.seat ?? 0}` : '';
    if (guest.machine && guest.machine.ride !== pose?.ride) {
      guest.machine.group.removeFromParent();
      guest.machine = null;
    }
    this.fill(guest, pose, clock);
    if (!pose?.ride) return false;
    guest.grip.visible = false;
    const ride = this.fair.ride(pose.ride);
    const { root } = avatar;
    if (ride.info.load !== undefined) {
      const seat = ride.seats[pose.seat ?? 0];
      if (!seat) return false;
      sitIn(avatar, seat);
      avatar.seat('passenger', dt);
      holdOn(avatar, ride.hold, ride.thrill, clock, true);
      return true;
    }
    root.quaternion.setFromEuler(tilt.set(pose.pitch ?? 0, angle, pose.roll ?? 0));
    root.position.copy(at).add(offset.set(0, -0.28, 0).applyQuaternion(root.quaternion));
    if (pose.ride === 'castle') return false;
    avatar.seat('passenger', dt);
    if (pose.ride === 'slide') {
      root.updateWorldMatrix(true, false);
      for (const side of ['l', 'r'] as const) handTo(avatar, side, 0.38, 1.4, -0.25);
      return true;
    }
    holdOn(avatar, pose.ride === 'swings' ? 'chains' : 'wheel', 0, clock, false);
    if (pose.ride === 'swings') return true;
    const wall = pose.ride === 'wall';
    if (!guest.machine) {
      const group = new THREE.Group();
      const kit = new Kit();
      if (wall) wallBike(kit, 0x3f8fd8);
      else dodgemCar(kit, DODGEM_COLORS[id.charCodeAt(0) % DODGEM_COLORS.length]);
      kit.build(group, { name: 'Guest ride' });
      root.parent!.add(group);
      guest.machine = { ride: pose.ride, group };
    }
    const { group } = guest.machine;
    group.quaternion.copy(root.quaternion);
    group.position
      .copy(root.position)
      .sub(offset.set(0, wall ? 0.36 : 0.2, wall ? 0.36 : 0.28).applyQuaternion(root.quaternion));
    return true;
  }
  /** After an ordinary pose: the hand held up with what is in it. */
  carry(id: string, avatar: Avatar, pose: FairPose | undefined, angle: number) {
    const guest = this.guests.get(id);
    if (!guest?.held || !pose?.carry || pose.ride) return;
    const now = performance.now() / 1000;
    if (!pose.chewing) guest.since = -1;
    else if (guest.since < 0) guest.since = now;
    const t = guest.since < 0 || now - guest.since > BITE.length ? -1 : now - guest.since;
    carryIt(avatar, guest.grip, pose.carry, pose.bite ?? 0, t, angle);
  }
  private fill(guest: Guest, pose: FairPose | undefined, clock: number) {
    const what = pose?.carry ? `${pose.carry}/${pose.bite ?? 0}` : '';
    if (what !== guest.shown) {
      guest.shown = what;
      guest.grip.clear();
      guest.held = pose?.carry ? handheld(pose.carry, pose.bite ?? 0) : null;
      if (guest.held) guest.grip.add(guest.held.group);
    }
    guest.grip.visible = true;
    guest.held?.update?.(clock % 1000);
  }
  drop(id: string) {
    const guest = this.guests.get(id);
    guest?.machine?.group.removeFromParent();
    guest?.grip.removeFromParent();
    this.guests.delete(id);
  }
}
