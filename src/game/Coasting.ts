import type { Vehicle, VehicleWorld } from '../entities/Vehicle.js';

/** Nobody's foot on anything. */
const NEUTRAL = Object.freeze({ throttle: 0, steer: 0, boost: false, brake: false });
/** Slow enough to call stopped (m/s), and the longest a car may roll (s). */
const STOPPED = 0.35,
  LONGEST = 30;

/**
 * Cars whose driver jumped out: they roll on under the same physics as when driven, wander
 * a little with nobody at the wheel, and stop when the road or a wall has had enough.
 */
export class Coasting {
  private readonly rolling: { car: Vehicle; time: number; news: number; drift: number }[] = [];
  /** Share where it is with the other players. */
  onRoll: ((car: Vehicle) => void) | null = null;
  /** An aircraft nobody was flying came down. */
  onWreck: ((car: Vehicle) => void) | null = null;
  constructor(
    private readonly world: VehicleWorld,
    /** Bump into other cars; true if it did. */
    private readonly collide: (car: Vehicle) => boolean,
    private readonly crashed: (car: Vehicle) => void,
  ) {}
  get cars(): readonly Vehicle[] {
    return this.rolling.map((item) => item.car);
  }
  release(car: Vehicle) {
    car.coasting = true;
    car.controlled = false;
    car.parked = false;
    // The wheel comes back toward straight, not quite all the way.
    this.rolling.push({ car, time: 0, news: 0, drift: car.steering * 0.35 });
  }
  /** Someone is at the wheel again (or it went away). */
  retake(car: Vehicle) {
    const index = this.rolling.findIndex((item) => item.car === car);
    if (index >= 0) this.rolling.splice(index, 1);
    car.coasting = false;
  }
  update(dt: number) {
    for (const item of [...this.rolling]) {
      const { car } = item;
      item.time += dt;
      item.news -= dt;
      const hit = car.update(dt, { ...NEUTRAL, steer: item.drift, idle: true }, this.world);
      // Left in gear with nobody on the pedal, it drags to a stop.
      const drag = (1.1 + Math.abs(car.speed) * 0.05) * dt;
      car.speed = Math.sign(car.speed) * Math.max(0, Math.abs(car.speed) - drag);
      if ((this.collide(car) || hit) && car.collisionCooldown <= 0) {
        this.crashed(car);
        car.collisionCooldown = 0.5;
      }
      const stopped =
        car.air?.wrecked || (Math.abs(car.speed) < STOPPED && !car.airborne) || item.time > LONGEST;
      if (stopped) {
        car.stop();
        car.parked = true;
        this.retake(car);
        if (car.air?.wrecked) this.onWreck?.(car);
      }
      if (stopped || item.news <= 0) {
        item.news = 0.12;
        this.onRoll?.(car);
      }
    }
  }
}
