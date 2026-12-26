import * as THREE from 'three';
import { clamp, damp, forward } from '../core/math.js';
import type { Controls } from '../core/types.js';
import { Aircraft } from './Aircraft.js';
import { Gauges } from './Gauges.js';
import { HALF_SPAN } from './Plane.js';
import type { Vehicle } from './Vehicle.js';

/** Air speeds (m/s): where the wings begin to give out, where they carry it all. */
export const STALL = 27,
  ROTATE = 33;
const THRUST = 9.5,
  DRAG = 0.00108,
  BANK = 0.95,
  NOSE_UP = 0.42,
  NOSE_DOWN = 0.46;

/**
 * How the plane flies. The throttle stays where it is put; the wings carry it once it is
 * fast enough, and give out below that. Banking turns it, the nose sets its climb, and
 * with the keys let go it levels itself. The wheels fold away once it is well clear of
 * the ground and come down again low and slow.
 */
export class PlaneFlight extends Aircraft {
  override readonly centre = 0.7;
  protected override readonly rise = 2.6;
  protected override readonly warmup = 2.4;
  /** The throttle's place, 0 to 1. */
  lever = 0;
  /** Along the nose, through the air (m/s). */
  airspeed = 0;
  /** 1 wheels down, 0 folded away. */
  gear = 1;
  stalled = false;
  private readonly parts = new Map<string, THREE.Object3D>();
  private readonly gauges: Gauges;
  private time = 0;
  constructor(vehicle: Vehicle, model: THREE.Object3D) {
    super(vehicle);
    model.traverse((o) => {
      if (/^[A-Z]+(_[A-Z\d])?$/.test(o.name)) this.parts.set(o.name, o);
    });
    const blur = this.part('BLUR_L') as THREE.Mesh;
    blur.material = (this.part('BLUR_R') as THREE.Mesh).material = (
      blur.material as THREE.Material
    ).clone();
    this.gauges = new Gauges(this.part('INSTRUMENTS') as THREE.Mesh);
  }
  private part(name: string) {
    return this.parts.get(name)!;
  }
  point(name: string, target: THREE.Vector3) {
    const mark = this.parts.get(name);
    return mark ? target.copy(mark.position) : target.set(0, 2.2, 0);
  }
  override reset() {
    super.reset();
    this.lever = this.airspeed = 0;
    this.gear = 1;
    this.stalled = false;
  }
  override effort() {
    return this.vehicle.controlled ? this.lever : this.grounded ? 0.2 : 0.7;
  }
  override status() {
    const lever = `THR ${Math.round(this.lever * 100)}%`;
    if (this.grounded) return this.ready ? lever : super.status();
    return this.stalled ? `STALL · NOSE DOWN · ${lever}` : `${lever} · ${super.status()}`;
  }
  protected span() {
    return this.grounded ? 2.6 : HALF_SPAN * 0.85;
  }
  private work(dt: number, input: Controls) {
    if (input.idle || this.condition <= 0) this.lever = 0;
    else this.lever = clamp(this.lever + input.throttle * dt * 0.75, 0, 1);
    return this.ready ? this.lever * THRUST : 0;
  }
  protected taxi(dt: number, input: Controls) {
    const v = this.vehicle,
      f = forward(v.angle);
    let speed = v.velocity.x * f.x + v.velocity.y * f.z;
    speed += (this.work(dt, input) - DRAG * speed * Math.abs(speed)) * dt;
    // Rolling resistance, and the brakes once the throttle is shut.
    const braking = input.idle || (input.throttle < 0 && this.lever === 0) ? 11 : 0.5;
    speed = Math.sign(speed) * Math.max(0, Math.abs(speed) - braking * dt);
    this.airspeed = speed;
    this.turn = damp(
      this.turn,
      (input.steer * 0.75 * clamp(speed / 5, -1, 1)) / (1 + Math.abs(speed) * 0.06),
      6,
      dt,
    );
    v.velocity.set(f.x * speed, f.z * speed);
    this.gear = 1;
    this.stalled = false;
    const up = this.lift(input) > 0;
    if ((up && speed > ROTATE - 3) || speed > ROTATE + 19) {
      this.grounded = false;
      v.verticalSpeed = 2.5;
      this.pitch = Math.max(this.pitch, 0.08);
    }
  }
  protected steer(dt: number, input: Controls) {
    const v = this.vehicle;
    const manned = !input.idle && this.condition > 0;
    const thrust = this.work(dt, input);
    const steer = manned ? input.steer : 0,
      rudder = manned ? (input.slide ?? 0) : 0,
      lift = manned ? this.lift(input) : 0;
    this.airspeed = Math.max(
      0,
      this.airspeed +
        (thrust -
          (DRAG + this.gear * 0.0006) * this.airspeed * this.airspeed -
          9.8 * Math.sin(this.pitch)) *
          dt,
    );
    const s = this.airspeed;
    this.stalled = s < STALL;
    const carried = clamp((s - 16) / (ROTATE - 16), 0, 1);
    const authority = clamp(s / 40, 0.25, 1);
    // The nose: held up or down, level when let go, dropping by itself in a stall.
    let pitch = lift > 0 ? NOSE_UP : lift < 0 ? -NOSE_DOWN : 0;
    if (this.stalled) pitch = Math.min(pitch, -0.3);
    if (!manned) pitch = -0.32;
    // Near the ground and slow, it holds itself off for a gentler touch.
    if (manned && lift < 0 && this.gear > 0.9 && this.height < 14 && s < 55)
      pitch = -0.05 - this.height * 0.012;
    this.pitch = damp(this.pitch, pitch, 1.7 * authority, dt);
    this.roll = damp(this.roll, steer * BANK * (this.height < 6 ? 0.35 : 1), 1.9 * authority, dt);
    this.turn = damp(
      this.turn,
      (Math.tan(this.roll) * 21) / Math.max(s, 24) + rudder * 0.22,
      4,
      dt,
    );
    const f = forward(v.angle),
      along = s * Math.cos(this.pitch);
    v.velocity.x = damp(v.velocity.x, f.x * along, 3.2, dt);
    v.velocity.y = damp(v.velocity.y, f.z * along, 3.2, dt);
    const sink = (1 - carried) * 22;
    v.verticalSpeed = damp(v.verticalSpeed, s * Math.sin(this.pitch) - sink, 2.6, dt);
    const down = this.height < 45 && s < 62;
    const fold = this.height > 22 && s > 40 && !(down && v.verticalSpeed < 0);
    this.gear = clamp(this.gear + (fold ? -dt : down ? dt : 0) / 1.8, 0, 1);
  }
  protected override landing(into: number) {
    const v = this.vehicle;
    // Wheels take a firm touch; without them, or a wing or the nose first, it breaks.
    let hard = false;
    if (into > 5.5) hard = this.hurt(into + 1);
    if (this.gear < 0.8) {
      this.damage(38);
      hard = true;
    }
    if (Math.abs(this.roll) > 0.5 || this.pitch < -0.34) {
      this.damage(60);
      hard = true;
    }
    if (this.condition > 0) this.airspeed = v.velocity.length();
    return hard;
  }
  animate(dt: number) {
    const v = this.vehicle;
    this.time += dt;
    if (v.parked && !v.controlled) this.power = Math.max(0, this.power - dt / 4);
    if (!v.controlled && !v.coasting) {
      // Someone else's: its wheels follow from how high and how fast it is.
      const wanted = this.grounded || (this.height < 45 && Math.abs(v.speed) < 62) ? 1 : 0;
      this.gear = clamp(
        this.gear +
          Math.sign(wanted - this.gear) * Math.min(dt / 1.8, Math.abs(wanted - this.gear)),
        0,
        1,
      );
    }
    const { power, gear } = this;
    const spin = power * (20 + (v.controlled ? this.lever : 0.6) * 26) * dt;
    this.part('PROP_L').rotation.z += spin;
    this.part('PROP_R').rotation.z += spin;
    const blur = clamp((power - 0.3) / 0.5, 0, 1);
    for (const side of ['L', 'R']) {
      const disc = this.part(`BLUR_${side}`) as THREE.Mesh;
      disc.visible = blur > 0;
      (disc.material as THREE.MeshStandardMaterial).opacity = blur * 0.7;
      const leg = this.part(`GEAR_${side}`);
      leg.rotation.x = (1 - gear) * 1.72;
      leg.visible = gear > 0.02;
    }
    const nose = this.part('GEAR_N');
    nose.rotation.x = (1 - gear) * 1.72;
    nose.visible = gear > 0.02;
    const { steer, slide, lift } = this.lastControls;
    const live = v.controlled ? 1 : 0;
    // Others' ailerons are judged from the bank they are holding.
    const bank = live ? steer : clamp(this.roll, -1, 1) * 0.5;
    const ease = (name: string, axis: 'x' | 'y' | 'z', to: number) => {
      const part = this.part(name);
      part.rotation[axis] = damp(part.rotation[axis], to, 9, dt);
    };
    ease('AILERON_L', 'x', -bank * 0.36);
    ease('AILERON_R', 'x', bank * 0.36);
    ease('ELEVATOR', 'x', -lift * live * 0.38);
    ease('RUDDER', 'y', (this.grounded ? steer : slide) * live * 0.4);
    const flaps = gear * (this.grounded ? 0.25 : 0.55);
    ease('FLAP_L', 'x', flaps);
    ease('FLAP_R', 'x', flaps);
    ease('STICK', 'z', 0);
    this.part('STICK').position.z = damp(
      this.part('STICK').position.z,
      -2.1 + lift * live * 0.07,
      9,
      dt,
    );
    const lit = power > 0.05;
    this.part('BEACON').visible = lit && this.time % 1.2 < 0.12;
    this.part('STROBE').visible = lit && this.time % 1.4 < 0.06;
    this.gauges.update(dt, v.controlled && v.mesh.visible, {
      speed: Math.abs(v.speed),
      altitude: v.position.y,
      height: this.height,
      climb: v.verticalSpeed,
      heading: v.angle,
      pitch: this.pitch,
      roll: this.roll,
      power: this.ready ? this.lever : power,
      condition: this.condition,
    });
  }
}
