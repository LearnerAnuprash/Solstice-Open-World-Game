import type { Vehicle } from '../entities/Vehicle.js';
import type { Controls } from '../core/types.js';
import { along, heading, type Route } from '../../shared/race.js';

/** Speeds are planned to be shed at this rate before a bend (m/s²). */
const BRAKING = 24;
/** How far ahead bends are looked for (m). */
const SIGHT = 130;

/**
 * Someone at the wheel in a race: looks ahead, brakes for the bends and keeps to the middle
 * of the road. Drives the computer's cars in a practice race, and every car over every way
 * round in the tests.
 */
export class RaceDriver {
  /** How far along the route they are (m), and how far from its middle. */
  at = 0;
  aside = 0;
  private index = 0;
  private readonly corner: number[];
  constructor(
    readonly route: Route,
    private readonly car: Vehicle,
    /** `care`: the share of the car's grip used in bends; `pace`: the most speed used. */
    private readonly style: { care?: number; pace?: number; boost?: boolean } = {},
  ) {
    const { line } = route;
    const { care = 0.8 } = style;
    this.corner = line.map((p, i) => {
      const a = line[i - 2],
        b = line[i + 2];
      // The line's two ends bend nowhere.
      if (!a || !b) return Infinity;
      const turn = Math.atan2(b.x - p.x, b.z - p.z) - Math.atan2(p.x - a.x, p.z - a.z);
      const bend = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
      const radius = bend < 1e-3 ? 1e4 : Math.hypot(b.x - a.x, b.z - a.z) / 2 / bend;
      // As fast as the car can go round it: speed over radius within its rate of turn.
      const k = care * car.specs.handling * radius;
      return (-1 + Math.sqrt(1 + 4 * 0.016 * k)) / (2 * 0.016);
    });
  }
  /** Start (or start again) from a distance along the route. */
  from(at: number) {
    this.index = Math.max(
      0,
      this.route.s.findIndex((d) => d >= at),
    );
    this.at = this.route.s[this.index]!;
  }
  /** Where they are now, and what they do about it. */
  drive(): Controls {
    const { car } = this;
    const { line, s } = this.route;
    // The nearest point of the line, looking only onwards.
    let best = Infinity;
    const first = Math.max(0, this.index - 3),
      last = Math.min(line.length, this.index + 12);
    for (let i = first; i < last; i++) {
      const d = Math.hypot(line[i]!.x - car.position.x, line[i]!.z - car.position.z);
      if (d < best) [best, this.index] = [d, i];
    }
    this.at = s[this.index]!;
    this.aside = best;
    const speed = Math.abs(car.speed);
    const reach = this.at + 7 + speed * 0.42;
    const aim = { ...along(line, s, reach) };
    // Through the finish, not up to it.
    const over = reach - this.route.length;
    if (over > 0) {
      const way = heading(line, s, this.route.length);
      aim.x += way.x * over;
      aim.z += way.z * over;
    }
    const want = Math.atan2(-(aim.x - car.position.x), -(aim.z - car.position.z));
    const off = Math.atan2(Math.sin(want - car.angle), Math.cos(want - car.angle));
    let limit = this.style.pace ?? Infinity;
    for (let i = this.index; i < line.length && s[i]! - this.at < SIGHT; i++)
      limit = Math.min(
        limit,
        Math.sqrt(this.corner[i]! ** 2 + 2 * BRAKING * Math.max(0, s[i]! - this.at - 6)),
      );
    const slow = speed > limit + 1;
    return {
      throttle: slow ? -1 : speed < limit ? 1 : 0,
      steer: Math.max(-1, Math.min(1, off * 3.2)),
      boost: !!this.style.boost && !slow && limit > speed + 12 && Math.abs(off) < 0.08,
      brake: false,
    };
  }
}
