import * as THREE from 'three';
import { clamp, damp, forward } from '../core/math.js';
import type { Controls } from '../core/types.js';
import { Aircraft } from './Aircraft.js';
import { Gauges } from './Gauges.js';
import { ROTOR } from './Helicopter.js';
import type { Vehicle } from './Vehicle.js';

/** Sideways pull of the tilted rotor: livelier than gravity's 9.8, as games are. */
const PULL = 17;
const TILT = 0.4,
  BANK = 0.36,
  CLIMB = 10,
  SINK = 9;

/**
 * How the helicopter flies. The stick tilts the rotor and the tilt pulls it along; let go
 * and it levels, flares and comes to a hover by itself. Climb and descent hold a rate, and
 * near the ground the cushion of air under the rotor slows the last meters, so holding
 * the descend key at a hover always lands softly. Coming in fast does not.
 */
export class HelicopterFlight extends Aircraft {
  override readonly centre = 1.5;
  private readonly rotor: THREE.Object3D;
  private readonly tail: THREE.Object3D;
  private readonly stick: THREE.Object3D;
  private readonly disc: THREE.Mesh;
  private readonly tailDisc: THREE.Mesh;
  private readonly beacon: THREE.Object3D;
  private readonly strobe: THREE.Object3D;
  private readonly marks = new Map<string, THREE.Object3D>();
  private readonly gauges: Gauges;
  private time = 0;
  constructor(vehicle: Vehicle, model: THREE.Object3D) {
    super(vehicle);
    const find = (name: string) => model.getObjectByName(name)!;
    this.rotor = find('ROTOR');
    this.tail = find('TAIL_ROTOR');
    this.stick = find('STICK');
    this.disc = find('ROTOR_BLUR') as THREE.Mesh;
    this.tailDisc = find('TAIL_BLUR') as THREE.Mesh;
    this.beacon = find('BEACON');
    this.strobe = find('STROBE');
    // Each helicopter fades its own rotor discs.
    this.disc.material = this.tailDisc.material = (this.disc.material as THREE.Material).clone();
    model.traverse((o) => {
      if (/^EYE_\d$/.test(o.name)) this.marks.set(o.name, o);
    });
    this.gauges = new Gauges(find('INSTRUMENTS') as THREE.Mesh);
    // Not all parked at the same angle.
    this.rotor.rotation.y = vehicle.id * 0.7;
  }
  point(name: string, target: THREE.Vector3) {
    const mark = this.marks.get(name);
    return mark ? target.copy(mark.position) : target.set(0, 1.9, 0);
  }
  protected span() {
    return this.grounded ? 1.2 : ROTOR.radius * 0.62;
  }
  protected taxi(dt: number, input: Controls) {
    const v = this.vehicle;
    v.velocity.multiplyScalar(Math.exp(-dt * 6));
    this.turn = damp(this.turn, 0, 8, dt);
    if (this.lift(input) > 0 && this.ready && this.condition > 0) {
      this.grounded = false;
      v.verticalSpeed = 1.2;
    }
  }
  protected steer(dt: number, input: Controls) {
    const v = this.vehicle;
    const f = forward(v.angle),
      rx = Math.cos(v.angle),
      rz = -Math.sin(v.angle);
    let along = v.velocity.x * f.x + v.velocity.y * f.z,
      across = v.velocity.x * rx + v.velocity.y * rz;
    const lifting = clamp((this.power - 0.45) / 0.45, 0, 1);
    const fast = Math.min(1, Math.abs(along) / 32);
    const manned = !input.idle && this.condition > 0;
    const slide = manned ? clamp(input.slide ?? 0, -1, 1) : 0;
    const steer = manned ? input.steer : 0;
    const throttle = manned ? input.throttle : 0;
    // The stick: held, it tilts that far; let go, it flares off whatever speed is left.
    const pitch = throttle
      ? throttle > 0
        ? -TILT * throttle
        : -TILT * 0.8 * throttle
      : clamp(along * 0.02, -0.24, 0.24);
    const roll = slide
      ? slide * BANK
      : steer * fast * BANK * 1.15 + clamp(across * 0.03, -0.2, 0.2) * (1 - Math.abs(steer) * 0.6);
    this.pitch = damp(this.pitch, pitch, 2.4, dt);
    this.roll = damp(this.roll, roll, 2.6, dt);
    if (this.condition <= 0) this.turn = damp(this.turn, 3.4, 0.8, dt);
    else this.turn = damp(this.turn, steer * (1.3 - 0.55 * fast), 3.2, dt);
    along +=
      (-Math.tan(this.pitch) * PULL * lifting - along * (0.05 + 0.0009 * Math.abs(along))) * dt;
    across +=
      (-Math.tan(this.roll) * PULL * lifting - across * (0.35 + 0.004 * Math.abs(across))) * dt;
    v.velocity.set(f.x * along + rx * across, f.z * along + rz * across);
    // Collective: a rate of climb, held against gravity as far as the rotor turns.
    const lift = manned ? this.lift(input) : 0;
    let rate = lift > 0 ? CLIMB : lift < 0 ? -SINK : 0;
    if (lift < 0 && v.velocity.length() < 14)
      rate = -Math.min(SINK, 1.3 + Math.max(0, this.height) * 0.75);
    v.verticalSpeed += (rate - v.verticalSpeed) * 1.9 * lifting * dt;
    v.verticalSpeed -= 14 * (1 - lifting) * dt;
    // Falling, the air through the rotor keeps it turning a little.
    v.verticalSpeed = Math.max(v.verticalSpeed, -38);
  }
  protected override settles() {
    const v = this.vehicle;
    if (this.lift({ throttle: 0, steer: 0, boost: this.lastControls.lift < 0, brake: false }) >= 0)
      if (v.velocity.length() > 5) {
        // Skidding along the ground: scrape and bounce rather than stick.
        v.velocity.multiplyScalar(0.94);
        v.verticalSpeed = 0.6;
        return false;
      }
    return true;
  }
  animate(dt: number) {
    const v = this.vehicle;
    this.time += dt;
    // Left alone it winds down.
    if (v.parked && !v.controlled) this.power = Math.max(0, this.power - dt / 7);
    const { power } = this;
    this.rotor.rotation.y -= power * 31 * dt;
    this.tail.rotation.x += power * 57 * dt;
    const blur = clamp((power - 0.35) / 0.5, 0, 1);
    this.disc.visible = this.tailDisc.visible = blur > 0;
    (this.disc.material as THREE.MeshStandardMaterial).opacity = blur * 0.8;
    // The rotor tips toward where it pulls, before the body follows.
    const { throttle, slide, steer } = this.lastControls;
    const flying = v.controlled ? 1 : 0;
    this.stick.rotation.x = damp(this.stick.rotation.x, -throttle * 0.2 * flying, 9, dt);
    this.stick.rotation.z = damp(this.stick.rotation.z, (slide || steer) * 0.2 * flying, 9, dt);
    this.rotor.rotation.x = damp(this.rotor.rotation.x, -throttle * 0.05 * flying, 5, dt);
    const lit = power > 0.05;
    this.beacon.visible = lit && this.time % 1.1 < 0.12;
    this.strobe.visible = lit && this.time % 1.5 < 0.06;
    this.gauges.update(dt, v.controlled && v.mesh.visible, {
      speed: Math.abs(v.speed),
      altitude: v.position.y,
      height: this.height,
      climb: v.verticalSpeed,
      heading: v.angle,
      pitch: this.pitch,
      roll: this.roll,
      power,
      condition: this.condition,
    });
  }
}
