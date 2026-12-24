import * as THREE from 'three';
import type { Avatar, SeatPose } from './Avatar.js';
import type { HorseRig } from './Horse.js';
import type { BikeRig } from './SportBike.js';
import type { Vehicle } from './Vehicle.js';

/** A passenger's gun: where it points, relative to the bike or aircraft, and what it is doing. */
export interface SeatAim {
  /** Radians round from straight ahead, positive to the left. */
  yaw: number;
  /** Radians up from level. */
  pitch: number;
  armed: boolean;
  aiming: boolean;
  /** The firing pose's strength, from 1 at the shot down to 0. */
  attack: number;
}

const eye = new THREE.Vector3(),
  head = new THREE.Vector3(),
  hips = new THREE.Vector3(),
  spot = new THREE.Vector3(),
  pole = new THREE.Vector3(),
  fingers = new THREE.Vector3(),
  palm = new THREE.Vector3(),
  turn = new THREE.Quaternion(),
  bodyTurn = new THREE.Quaternion();
/**
 * Sit someone in a vehicle: seat 0 is the driver's (a motorcycle's saddle), 1 the front
 * passenger's (the pillion, behind a rider), 2 and 3 the back. They ride on the body, so
 * they lean into corners and pitch under braking with it. A pillion passenger may carry a
 * gun (`aim`) and turn in the seat to point it.
 */
export function seatOccupant(
  avatar: Avatar,
  vehicle: Vehicle,
  seat: number,
  dt: number,
  aim?: SeatAim | null,
) {
  if (avatar.root.parent !== vehicle.body) vehicle.body.add(avatar.root);
  avatar.root.rotation.set(0, 0, 0);
  if (vehicle.bike) {
    ride(avatar, vehicle, vehicle.bike, seat, dt, aim);
    return;
  }
  if (vehicle.horse) {
    mount(avatar, vehicle, vehicle.horse, seat, dt, aim);
    return;
  }
  // Down inside a tank nobody sees the driver.
  if (vehicle.armor) avatar.root.visible = seat > 0;
  if (vehicle.air || vehicle.armor) {
    aboard(avatar, vehicle, seat, dt, aim);
    return;
  }
  avatar.seat(seat ? 'passenger' : 'driver', dt);
  // Eyes where the cabin's eyes are, hips no lower than a seat cushion.
  vehicle.seatEye(seat, eye);
  // The ambulance's cab sits over the front wheels; its seats are further back.
  if (vehicle.kind === 'ambulance') eye.z += 1;
  avatar.jointPosition('Head', head);
  avatar.jointPosition('pelvis', hips);
  avatar.root.position.set(
    eye.x - head.x,
    Math.max(eye.y - head.y - 0.09, 0.25 - hips.y),
    eye.z - head.z + 0.07,
  );
}

/**
 * In an aircraft's seat: the pilot with a hand on the stick, passengers at ease or turned
 * in the seat to shoot out of the open doors.
 */
function aboard(avatar: Avatar, vehicle: Vehicle, seat: number, dt: number, aim?: SeatAim | null) {
  const armed = seat > 0 && !!aim?.armed;
  avatar.seat(
    seat ? 'passenger' : 'driver',
    dt,
    armed && aim ? { armed: true, aiming: aim.aiming, attack: aim.attack, pitch: aim.pitch } : {},
  );
  vehicle.seatEye(seat, eye);
  avatar.jointPosition('Head', head);
  avatar.root.position.set(eye.x - head.x, eye.y - head.y - 0.09, eye.z - head.z + 0.07);
  if (armed && aim) point(avatar, vehicle, aim);
}
/** Round in the seat toward the target, the spine sharing the twist; the head looks on. */
function point(avatar: Avatar, vehicle: Vehicle, aim: SeatAim) {
  const twist = THREE.MathUtils.clamp(aim.yaw, -MAX_TWIST, MAX_TWIST);
  for (const [joint, share] of TWIST) avatar.turn(joint, twist * share, 'y');
  avatar.turn('neck_01', THREE.MathUtils.clamp((aim.yaw - twist) * 0.6, -0.9, 0.9), 'y');
  // Then the barrel brought exactly onto the aim, level with the road or up and down.
  const heading = vehicle.angle + aim.yaw,
    level = Math.cos(aim.pitch);
  avatar.aimGun(
    spot.set(-Math.sin(heading) * level, Math.sin(aim.pitch), -Math.cos(heading) * level),
  );
}

/** How far each rider has put a foot down, 0 on the peg to 1 on the road. */
const footDown = new WeakMap<Avatar, number>();
/** How far the spine turns a gun round, joint by joint, and the most it can. */
const TWIST: [joint: string, share: number][] = [
  ['spine_01', 0.3],
  ['spine_02', 0.35],
  ['spine_03', 0.35],
];
const MAX_TWIST = 2.1;

/**
 * Astride a sport bike: hips on the saddle, hands on the grips (they turn with the bars),
 * feet on the pegs, and the left foot down on the road when stopped. The pillion holds
 * the rider's waist, or turns in the seat to aim a gun.
 */
function ride(
  avatar: Avatar,
  vehicle: Vehicle,
  bike: BikeRig,
  seat: number,
  dt: number,
  aim?: SeatAim | null,
) {
  const pillion = seat > 0;
  const armed = pillion && !!aim?.armed;
  const pose: SeatPose = pillion ? 'pillion' : 'bike';
  avatar.seat(
    pose,
    dt,
    armed && aim ? { armed: true, aiming: aim.aiming, attack: aim.attack, pitch: aim.pitch } : {},
  );
  avatar.jointPosition('pelvis', hips);
  bike.point(pillion ? 'SEAT_PILLION' : 'SEAT_RIDER', spot);
  avatar.root.position.set(spot.x - hips.x, spot.y - hips.y, spot.z - hips.z);
  // Offsets and directions in the bike's own frame, turned into the world's.
  vehicle.body.getWorldQuaternion(bodyTurn);
  const own = (x: number, y: number, z: number, target: THREE.Vector3) =>
    target.set(x, y, z).applyQuaternion(bodyTurn);
  if (armed && aim) point(avatar, vehicle, aim);
  // Feet: the rider's knees in against the tank, the pillion's out round the rider.
  const stopped = !pillion && Math.abs(vehicle.speed) < 1 && !vehicle.airborne;
  const down = THREE.MathUtils.damp(footDown.get(avatar) ?? 0, stopped ? 1 : 0, 6, dt);
  footDown.set(avatar, down);
  for (const [side, sign] of [
    ['l', -1],
    ['r', 1],
  ] as const) {
    const S = side.toUpperCase();
    bike.world(pillion ? `PILLION_PEG_${S}` : `PEG_${S}`, spot);
    // The ball of the foot on the peg: the ankle a little above and behind it.
    spot.add(own(0, 0.06, 0.05, pole));
    if (side === 'l' && down > 0.01) {
      bike.world('FOOT_L', eye);
      eye.add(own(0, 0.08, 0, pole));
      spot.lerp(eye, down);
    }
    avatar.plant(side, spot, own(sign * (pillion ? 0.6 : 0.3), 0.15, -1, pole));
  }
  // Hands: on the grips, or round the rider's waist; an armed pillion's are on the gun.
  if (armed) return;
  for (const [side, sign] of [
    ['l', -1],
    ['r', 1],
  ] as const) {
    const S = side.toUpperCase();
    if (pillion) {
      bike.world(`HOLD_${S}`, spot);
      avatar.reach(side, spot, own(sign, -0.7, 0.3, pole));
      avatar.aimHand(side, own(-sign * 0.35, -0.1, -1, fingers), own(-sign, 0, -0.2, palm));
      continue;
    }
    bike.world(`GRIP_${S}`, spot);
    // The wrist sits just behind and above the grip it closes round.
    spot.add(own(0, 0.025, 0.06, pole));
    avatar.reach(side, spot, own(sign, -0.8, 0.25, pole));
    // Fingers over the top of the grip and round it, palm down, turned with the bars.
    turn.setFromAxisAngle(own(0, 1, 0, pole), bike.steer.rotation.y);
    avatar.aimHand(
      side,
      own(sign * 0.3, -0.35, -1, fingers).applyQuaternion(turn),
      own(-sign * 0.15, -1, 0.1, palm).applyQuaternion(turn),
    );
  }
}

/**
 * On horseback: hips in the saddle and moving with its back, heels in the stirrups and the
 * reins in hand; rising to a trot and leaning up its neck at a gallop. Whoever rides behind
 * sits on its croup and holds on round the rider's waist, or turns to aim.
 */
function mount(
  avatar: Avatar,
  vehicle: Vehicle,
  horse: HorseRig,
  seat: number,
  dt: number,
  aim?: SeatAim | null,
) {
  const behind = seat > 0;
  const armed = behind && !!aim?.armed;
  avatar.seat(
    behind ? 'behind' : 'saddle',
    dt,
    armed && aim ? { armed: true, aiming: aim.aiming, attack: aim.attack, pitch: aim.pitch } : {},
  );
  const lean = horse.crouch * (behind ? 0.3 : 1);
  if (!armed) {
    avatar.turn('spine_01', -0.42 * lean);
    avatar.turn('spine_02', -0.2 * lean);
    avatar.turn('neck_01', 0.3 * lean);
    avatar.turn('Head', 0.25 * lean);
  }
  avatar.jointPosition('pelvis', hips);
  horse.point(behind ? 'SEAT_PILLION' : 'SEAT_RIDER', spot);
  avatar.root.position.set(
    spot.x - hips.x,
    spot.y - hips.y + (behind ? 0 : horse.post),
    spot.z - hips.z,
  );
  vehicle.body.getWorldQuaternion(bodyTurn);
  const own = (x: number, y: number, z: number, target: THREE.Vector3) =>
    target.set(x, y, z).applyQuaternion(bodyTurn);
  if (armed && aim) point(avatar, vehicle, aim);
  for (const [side, sign] of [
    ['l', -1],
    ['r', 1],
  ] as const) {
    const S = side === 'l' ? 'L' : 'R';
    horse.world(behind ? `FOOT_${S}` : `STIRRUP_${S}`, spot);
    // The ball of the foot in the iron: the ankle over and a little behind it.
    spot.add(own(0, 0.07, 0.06, pole));
    avatar.plant(side, spot, own(sign * 0.75, 0.25, -1, pole));
    if (armed) continue;
    if (behind) {
      horse.world(`HOLD_${S}`, spot);
      avatar.reach(side, spot, own(sign, -0.7, 0.3, pole));
      avatar.aimHand(side, own(-sign * 0.5, -0.1, -1, fingers), own(-sign, 0, -0.2, palm));
      continue;
    }
    horse.world(`REIN_${S}`, spot);
    spot.add(own(0, 0.02, 0.07, pole));
    avatar.reach(side, spot, own(sign, -0.8, 0.35, pole));
    avatar.aimHand(side, own(-sign * 0.15, -0.2, -1, fingers), own(-sign, -0.15, 0, palm));
  }
}
