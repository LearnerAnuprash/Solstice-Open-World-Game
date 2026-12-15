import * as THREE from 'three';
import type { Avatar, SeatPose } from './Avatar.js';
import { Vehicle } from './Vehicle.js';

const eye = new THREE.Vector3(),
  head = new THREE.Vector3(),
  hips = new THREE.Vector3();
/**
 * Sit someone in a vehicle: seat 0 is the driver's (a motorcycle's saddle), 1 the front
 * passenger's (the pillion, behind a rider), 2 and 3 the back. They ride on the body, so
 * they lean into corners and pitch under braking with it.
 */
export function seatOccupant(avatar: Avatar, vehicle: Vehicle, seat: number, dt: number) {
  const bike = vehicle.kind === 'motorcycle';
  const pose: SeatPose = bike ? (seat ? 'pillion' : 'bike') : seat ? 'passenger' : 'driver';
  if (avatar.root.parent !== vehicle.body) vehicle.body.add(avatar.root);
  avatar.root.rotation.set(0, 0, 0);
  avatar.seat(pose, dt);
  if (bike) {
    const saddle = Vehicle.SADDLE;
    avatar.root.position.set(saddle.x, saddle.y + (seat ? 0.1 : 0), saddle.z + (seat ? 0.55 : 0));
    return;
  }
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
