import * as THREE from 'three';
import { angleDelta, clamp, damp } from '../core/math.js';
import type { Input } from '../core/Input.js';
import type { Vehicle } from '../entities/Vehicle.js';
import type { Character } from '../entities/Character.js';
import type { City } from '../world/City.js';

/** What C cycles through, on foot and behind the wheel. */
export const CAMERA_MODES = ['Close camera', 'Far camera', 'First person'] as const;

export class ChaseCamera {
  mode = 0;
  angle = 0;
  private readonly target = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly ray = new THREE.Ray();
  private readonly eye = new THREE.Vector3();
  private readonly headOffset = new THREE.Vector3();
  /** Camera position relative to the car, eased so it never trails further at speed. */
  private readonly offset = new THREE.Vector3();
  private readonly bodyTurn = new THREE.Quaternion();
  private readonly lookTurn = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  /** The vehicle whose interior is currently shown. */
  private seated: Vehicle | null = null;
  private initialized = false;
  constructor(readonly camera: THREE.PerspectiveCamera) {}
  get firstPerson() {
    return this.mode === 2;
  }
  cycle() {
    this.mode = (this.mode + 1) % CAMERA_MODES.length;
    this.initialized = false;
  }
  snap() {
    this.initialized = false;
  }
  private seat(vehicle: Vehicle | null) {
    if (this.seated === vehicle) return;
    this.seated?.setSeatView(false);
    vehicle?.setSeatView(true);
    this.seated = vehicle;
  }
  update(
    dt: number,
    vehicle: Vehicle | null,
    character: Character,
    input: Input,
    city: City,
    welcome: boolean,
    starter: Vehicle,
    /** Riding as a passenger: the first-person seat is the one beside the driver. */
    passenger = false,
  ) {
    if (welcome) {
      this.seat(null);
      character.setFirstPerson(false);
      this.desired.set(starter.position.x - 8, 4.2, starter.position.z + 11);
      this.target.set(starter.position.x + 1.8, 1.35, starter.position.z - 7);
      this.camera.position.copy(this.desired);
      this.camera.lookAt(this.target);
      this.initialized = false;
      return;
    }
    const focus = vehicle ? vehicle.position : character.position;
    const heading = vehicle ? vehicle.angle : this.angle;
    if (vehicle) this.angle += angleDelta(this.angle, heading) * (1 - Math.exp(-dt * 4));
    if (!input.dragging && !input.locked)
      input.orbit = damp(input.orbit, 0, vehicle && Math.abs(vehicle.speed) > 2 ? 2.5 : 0, dt);
    const viewAngle = this.angle + input.orbit;
    this.seat(vehicle && this.firstPerson ? vehicle : null);
    if (!vehicle) {
      const aiming = character.aiming;
      const scoped = aiming && character.arsenal.slot === 5;
      const firstPerson = this.firstPerson && !character.vitals.dead;
      character.setFirstPerson(firstPerson);
      const pitch = input.pitch - character.recoil;
      this.forward.set(
        -Math.sin(viewAngle) * Math.cos(pitch),
        -Math.sin(pitch),
        -Math.cos(viewAngle) * Math.cos(pitch),
      );
      if (firstPerson) {
        // Follow the posed head, smoothed a little so footsteps don't shake the view.
        character.eye(this.eye).sub(character.position);
        if (!this.initialized) this.headOffset.copy(this.eye);
        else this.headOffset.lerp(this.eye, 1 - Math.exp(-dt * 18));
        this.camera.position.copy(character.position).add(this.headOffset);
        this.initialized = true;
      } else {
        const far = this.mode === 1;
        this.target.copy(character.position).add(new THREE.Vector3(0, 1.3, 0));
        this.desired
          .copy(this.target)
          .addScaledVector(this.forward, scoped ? -0.22 : aiming ? -1.65 : far ? -4.8 : -3.2);
        // Shoulder offset keeps the character away from the center of the sight.
        if (!scoped)
          this.desired.add(
            new THREE.Vector3(Math.cos(viewAngle), 0, -Math.sin(viewAngle)).multiplyScalar(
              aiming ? 0.62 : far ? 0.65 : 0.55,
            ),
          );
        // Indoors the camera tucks in under the ceiling so walls and upper floors stay clear.
        const room = city.roomAt(
          character.position.x,
          character.position.y - 0.3,
          character.position.z,
        );
        if (room && !scoped) {
          const indoor = Math.min(this.target.distanceTo(this.desired), aiming ? 1.65 : 2.9);
          this.desired.copy(this.target).addScaledVector(this.forward, -indoor);
          this.desired.add(
            new THREE.Vector3(Math.cos(viewAngle), 0, -Math.sin(viewAngle)).multiplyScalar(0.5),
          );
          this.desired.y = Math.min(this.desired.y, room.ceiling - 0.35);
        }
        const distance = this.target.distanceTo(this.desired);
        this.ray.set(this.target, this.desired.clone().sub(this.target).normalize());
        const blocked = city.rayDistance(this.target, this.ray.direction, distance, 0.3);
        const clearDistance = blocked < distance ? Math.max(0.2, blocked - 0.2) : distance;
        this.ray.at(clearDistance, this.desired);
        this.desired.y = Math.max(
          this.desired.y,
          city.groundAt(this.desired.x, this.desired.z, character.position.y - 0.3) + 0.45,
        );
        if (!this.initialized || clearDistance < distance - 0.1)
          this.camera.position.copy(this.desired);
        else this.camera.position.lerp(this.desired, 1 - Math.exp(-dt * 16));
        this.initialized = true;
      }
      this.target.copy(this.camera.position).addScaledVector(this.forward, 100);
      this.camera.lookAt(this.target);
      this.camera.fov = damp(
        this.camera.fov,
        aiming ? character.arsenal.weapon.aimFov : firstPerson ? 72 : 60,
        14,
        dt,
      );
      this.camera.updateProjectionMatrix();
      // A scope should never show the inside of the player's head.
      character.mesh.visible = !scoped && !character.vitals.dead;
      return;
    }
    // A little extra field of view sells speed; much more makes the car shrink away.
    const speedFov = Math.min(7, Math.abs(vehicle.speed) * 0.1) + (vehicle.boosting ? 3 : 0);
    if (this.firstPerson) {
      // The driver's seat: locked to the body (so it pitches and rolls with the car), with
      // the mouse free to look around until the car picks up speed again.
      vehicle.eye(this.camera.position, passenger);
      vehicle.body.getWorldQuaternion(this.bodyTurn);
      const look = clamp((input.pitch - 0.22) * 0.9 + 0.06, -0.55, 0.75);
      this.lookTurn.setFromEuler(this.euler.set(-look, input.orbit, 0));
      this.camera.quaternion.copy(this.bodyTurn).multiply(this.lookTurn);
      vehicle.updateCockpit(dt);
      this.camera.fov = damp(this.camera.fov, 70 + speedFov * 0.6, 3, dt);
      this.camera.updateProjectionMatrix();
      this.initialized = false;
      return;
    }
    const far = this.mode === 1;
    const van = vehicle.kind === 'ambulance';
    const distance = Math.max(far ? 7 : 4.3, vehicle.length * (far ? 1.95 : 1.22) + 0.6);
    const height = (far ? 3.0 : 1.75) + (van ? 1.1 : 0);
    this.desired.set(
      focus.x + Math.sin(viewAngle) * distance,
      Math.max(0.65, focus.y + height + (input.pitch - 0.1) * distance * 0.8),
      focus.z + Math.cos(viewAngle) * distance,
    );
    city.resolve(this.desired, 0.6);
    this.desired.y = Math.max(
      this.desired.y,
      city.groundHeight(this.desired.x, this.desired.z) + 0.7,
    );
    this.target.set(
      focus.x - Math.sin(viewAngle) * 4,
      focus.y + (van ? 1.7 : 1.15),
      focus.z - Math.cos(viewAngle) * 4,
    );
    // Ease the camera's offset from the car, not its world position: a world-space lag grows
    // with speed (v / rate meters behind), which made fast cars look tiny and far away.
    this.desired.sub(focus);
    if (!this.initialized) {
      this.offset.copy(this.desired);
      this.initialized = true;
    } else this.offset.lerp(this.desired, 1 - Math.exp(-dt * 7));
    this.camera.position.copy(focus).add(this.offset);
    this.camera.lookAt(this.target);
    this.camera.fov = damp(this.camera.fov, 58 + speedFov, 3, dt);
    this.camera.updateProjectionMatrix();
  }
}
