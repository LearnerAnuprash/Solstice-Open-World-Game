import * as THREE from 'three';
import { angleDelta, clamp, damp } from '../core/math.js';
import { LEVEL_VIEW, type Input } from '../core/Input.js';
import type { Vehicle } from '../entities/Vehicle.js';
import type { Character } from '../entities/Character.js';
import type { City } from '../world/City.js';

/** What C cycles through, on foot and behind the wheel. */
export const CAMERA_MODES = ['Close camera', 'Far camera', 'First person'] as const;

/** Seconds the camera takes to move over between walking and driving. */
const GLIDE = 0.6;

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
  /**
   * A scoped rifle drifts with the shooter's breathing, a slow figure of eight. Holding
   * Shift holds the breath and steadies it for a few seconds; after that the lungs give
   * out and the drift is worse until they recover. `breath` is what is left, 0 to 1.
   */
  breath = 1;
  holdingBreath = false;
  private swayTime = 0;
  private readonly sway = { x: 0, y: 0 };
  private updateSway(dt: number, scoped: boolean, hold: boolean) {
    this.swayTime += dt;
    this.holdingBreath = scoped && hold && this.breath > 0;
    this.breath = this.holdingBreath
      ? Math.max(0, this.breath - dt / 4)
      : Math.min(1, this.breath + dt / (this.breath < 0.05 ? 5 : 2.5));
    const strength = !scoped ? 0 : this.holdingBreath ? 0.12 : this.breath < 0.3 ? 1.8 : 1;
    const t = this.swayTime * 0.85;
    const amplitude = 0.0055 * strength;
    this.sway.x = damp(
      this.sway.x,
      Math.sin(t) * amplitude + Math.sin(t * 2.7 + 1) * amplitude * 0.2,
      6,
      dt,
    );
    this.sway.y = damp(this.sway.y, Math.sin(t * 2) * amplitude * 0.5, 6, dt);
  }
  /** Shake from blows landed and taken, 0 to 1, dying away by itself. */
  private trauma = 0;
  /** The view jumps in by `degrees` and eases back: a blow or a shot that counted. */
  punch(degrees: number) {
    this.camera.fov = Math.max(12, this.camera.fov - degrees);
  }
  shake(amount: number) {
    this.trauma = Math.min(1, this.trauma + amount);
  }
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
    this.gliding = 0;
  }
  /** Seconds left of a move from one kind of view to another, and where it began. */
  private gliding = 0;
  private readonly glideFrom = new THREE.Quaternion();
  private carry = false;
  /** Move over from wherever the camera is now, instead of cutting: in or out of a car. */
  glide() {
    this.gliding = GLIDE;
    this.glideFrom.copy(this.camera.quaternion);
    this.carry = true;
  }
  /** Turn from the old view to the new one while gliding. */
  private blend(dt: number) {
    if (this.gliding <= 0) return;
    this.gliding = Math.max(0, this.gliding - dt);
    const t = 1 - this.gliding / GLIDE;
    this.glideTo.copy(this.camera.quaternion);
    this.camera.quaternion.slerpQuaternions(this.glideFrom, this.glideTo, t * t * (3 - 2 * t));
  }
  private readonly glideTo = new THREE.Quaternion();
  /**
   * Riding pillion with a gun: over the passenger's right shoulder like the aim on foot,
   * free to turn all the way round while the bike goes on underneath. The view is kept
   * relative to the bike, so it never trails behind at speed.
   */
  private gunnerView(
    dt: number,
    vehicle: Vehicle,
    character: Character,
    input: Input,
    city: City,
    viewAngle: number,
    speedFov: number,
    tank = false,
  ) {
    const aiming = tank ? input.aiming : character.aiming;
    const scoped = !tank && aiming && character.arsenal.slot === 5;
    this.updateSway(dt, scoped && !character.vitals.dead, input.boost);
    const pitch = input.pitch - character.recoil + this.sway.y;
    const aimAngle = viewAngle + this.sway.x;
    this.forward.set(
      -Math.sin(aimAngle) * Math.cos(pitch),
      -Math.sin(pitch),
      -Math.cos(aimAngle) * Math.cos(pitch),
    );
    const focus = vehicle.position;
    // Driving a tank: behind the turret, or, up close, along the gun's own sight.
    const driving = tank && !!vehicle.armor;
    if (driving) {
      this.target.copy(focus);
      this.target.y += 2.7;
    } else {
      vehicle.eye(this.target, true);
      this.target.y -= 0.12;
    }
    const back = driving ? (this.firstPerson ? -0.05 : aiming ? -5 : -9.5) : aiming ? -1.7 : -3.3;
    this.desired.copy(this.target).addScaledVector(this.forward, scoped ? -0.05 : back);
    if (!scoped) {
      this.desired.x += Math.cos(viewAngle) * (aiming ? 0.55 : 0.5);
      this.desired.z -= Math.sin(viewAngle) * (aiming ? 0.55 : 0.5);
      this.desired.y += aiming ? 0.12 : 0.4;
    }
    const distance = this.target.distanceTo(this.desired);
    this.ray.set(this.target, this.desired.clone().sub(this.target).normalize());
    const blocked = city.rayDistance(this.target, this.ray.direction, distance, 0.3);
    const clear = blocked < distance ? Math.max(0.2, blocked - 0.2) : distance;
    this.ray.at(clear, this.desired);
    this.desired.y = Math.max(
      this.desired.y,
      city.groundAt(this.desired.x, this.desired.z, focus.y) + 0.45,
    );
    this.desired.sub(focus);
    if (!this.initialized || clear < distance - 0.1 || scoped) this.offset.copy(this.desired);
    else this.offset.lerp(this.desired, 1 - Math.exp(-dt * 16));
    this.initialized = true;
    this.camera.position.copy(focus).add(this.offset);
    this.camera.lookAt(this.eye.copy(this.camera.position).addScaledVector(this.forward, 100));
    this.camera.fov = damp(
      this.camera.fov,
      aiming ? (tank ? 34 : character.arsenal.weapon.aimFov) : 60 + speedFov * 0.5,
      14,
      dt,
    );
    this.camera.updateProjectionMatrix();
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
    /** On a bike's pillion or in an aircraft with a gun: the view looks over their shoulder, anywhere. */
    gunner = false,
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
    if (!input.dragging && !input.locked && !gunner)
      input.orbit = damp(input.orbit, 0, vehicle && Math.abs(vehicle.speed) > 2 ? 2.5 : 0, dt);
    const viewAngle = this.angle + input.orbit;
    this.seat(vehicle && this.firstPerson ? vehicle : null);
    if (!vehicle) {
      const aiming = character.aiming;
      const scoped = aiming && character.arsenal.slot === 5;
      const firstPerson = this.firstPerson && !character.vitals.dead;
      character.setFirstPerson(firstPerson);
      this.updateSway(dt, scoped && !character.vitals.dead, input.boost);
      const pitch = input.pitch - character.recoil + this.sway.y;
      const aimAngle = viewAngle + this.sway.x;
      this.forward.set(
        -Math.sin(aimAngle) * Math.cos(pitch),
        -Math.sin(pitch),
        -Math.cos(aimAngle) * Math.cos(pitch),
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
        this.target.copy(character.position).add(new THREE.Vector3(0, 1.45, 0));
        this.desired
          .copy(this.target)
          .addScaledVector(
            this.forward,
            scoped
              ? -0.22
              : aiming
                ? -1.65
                : character.dive
                  ? -5 - character.dive.open * 6
                  : far
                    ? -4.8
                    : -3.2,
          );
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
      this.blend(dt);
      if (this.trauma > 0) {
        // A jolt that dies away: squared, so small knocks stay small.
        this.trauma = Math.max(0, this.trauma - dt * 1.8);
        const k = this.trauma * this.trauma,
          t = this.swayTime * 37;
        this.camera.rotateX(Math.sin(t) * 0.014 * k);
        this.camera.rotateY(Math.sin(t * 1.3 + 1) * 0.014 * k);
        this.camera.rotateZ(Math.sin(t * 0.7 + 2) * 0.022 * k);
      }
      this.camera.fov = damp(
        this.camera.fov,
        aiming ? character.arsenal.weapon.aimFov : firstPerson ? 72 : 60,
        14,
        dt,
      );
      this.camera.updateProjectionMatrix();
      // A scope should never show the inside of the player's head.
      character.mesh.visible = !scoped || character.vitals.dead;
      return;
    }
    // A little extra field of view sells speed; much more makes the car shrink away.
    const speedFov = Math.min(7, Math.abs(vehicle.speed) * 0.1) + (vehicle.boosting ? 3 : 0);
    const tank = gunner && !!vehicle.armor && !passenger;
    if (gunner && (tank || !this.firstPerson)) {
      this.gunnerView(dt, vehicle, character, input, city, viewAngle, speedFov, tank);
      return;
    }
    if (this.firstPerson) {
      // The driver's seat: locked to the body (so it pitches and rolls with the car), with
      // the mouse free to look around until the car picks up speed again.
      vehicle.eye(this.camera.position, passenger);
      vehicle.body.getWorldQuaternion(this.bodyTurn);
      const look = clamp((input.pitch - LEVEL_VIEW) * 0.9 + 0.06, -0.55, 0.75);
      this.lookTurn.setFromEuler(this.euler.set(-look, input.orbit, 0));
      this.camera.quaternion.copy(this.bodyTurn).multiply(this.lookTurn);
      vehicle.updateCockpit(dt);
      this.camera.fov = damp(this.camera.fov, 70 + speedFov * 0.6, 3, dt);
      this.camera.updateProjectionMatrix();
      this.initialized = false;
      return;
    }
    const far = this.mode === 1;
    const { air } = vehicle;
    const van = vehicle.kind === 'ambulance';
    const distance = Math.max(far ? 7 : 4.3, vehicle.length * (far ? 1.95 : 1.22) + 0.6);
    const height = air ? (far ? 5.6 : 4) : (far ? 3.0 : 1.75) + (van ? 1.1 : 0);
    this.desired.set(
      focus.x + Math.sin(viewAngle) * distance,
      Math.max(0.65, focus.y + height + (input.pitch - LEVEL_VIEW + 0.12) * distance * 0.8),
      focus.z + Math.cos(viewAngle) * distance,
    );
    if (air) {
      // Over the rooftops walls only matter where they stand between the two.
      this.eye.copy(focus).setY(focus.y + 2);
      this.forward.subVectors(this.desired, this.eye);
      const reach = this.forward.length();
      const clear = city.rayDistance(this.eye, this.forward.normalize(), reach, 0.4);
      if (clear < reach)
        this.desired.copy(this.eye).addScaledVector(this.forward, Math.max(1, clear - 0.4));
    } else city.resolve(this.desired, 0.6);
    this.desired.y = Math.max(
      this.desired.y,
      city.groundHeight(this.desired.x, this.desired.z) + 0.7,
    );
    this.target.set(
      focus.x - Math.sin(viewAngle) * 4,
      focus.y + (air ? 2 : van ? 1.7 : 1.15),
      focus.z - Math.cos(viewAngle) * 4,
    );
    // Ease the camera's offset from the car, not its world position: a world-space lag grows
    // with speed (v / rate meters behind), which made fast cars look tiny and far away.
    this.desired.sub(focus);
    if (this.carry) {
      this.carry = false;
      this.offset.copy(this.camera.position).sub(focus);
      this.initialized = true;
    }
    if (!this.initialized) {
      this.offset.copy(this.desired);
      this.initialized = true;
    } else this.offset.lerp(this.desired, 1 - Math.exp(-dt * 7));
    this.camera.position.copy(focus).add(this.offset);
    this.camera.lookAt(this.target);
    this.blend(dt);
    this.camera.fov = damp(this.camera.fov, 58 + speedFov, 3, dt);
    this.camera.updateProjectionMatrix();
  }
}
