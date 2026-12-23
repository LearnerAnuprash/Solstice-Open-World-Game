import {
  BRIDGE,
  ROUTES,
  RaceTracker,
  along,
  heading,
  routeOf,
  type Gate,
  type RacePoint,
  type Route,
  type RouteId,
} from '../../shared/race.js';

/** What to tell a driver who has gone astray. */
export type Astray = 'wrong-way' | 'missed' | 'off-track' | null;

/** Heading back the way they came for this long is no longer just a spin (s). */
const TURNED = 0.7;
/** Off the road by this much (m), for this long (s), is lost. */
const STRAY = 38,
  STRAYED = 1.6;
/** Where nobody is put back down: from the run-up to the bridge to well past its gap. */
const BRIDGE_ZONE = { from: 1690, to: BRIDGE.west - 6 };

/** Meters along each route of its gates, in order, for judging one missed. */
const gateAt = (route: Route, gate: Gate) => {
  let best = 0,
    nearest = Infinity;
  route.line.forEach((p, i) => {
    const d = Math.hypot(p.x - gate.x, p.z - gate.z);
    if (d < nearest) [nearest, best] = [d, i];
  });
  return route.s[best]!;
};

/**
 * Follows one driver round the course: which way they took, how far they have come, whether
 * they are heading back the wrong way, and where to put them back on the road.
 */
export class RaceGuide {
  readonly tracker = new RaceTracker();
  /** The route being driven, as far as it can be told, and how far along it (m). */
  route: Route = ROUTES[0]!;
  at = 0;
  astray: Astray = null;
  /** The furthest along the route they have been while on the road. */
  private best = 0;
  private from: RacePoint | null = null;
  private turned = 0;
  private strayed = 0;
  /** The gates as they were when the server last agreed. */
  private readonly confirmed = new RaceTracker();
  /** The server's count of gates has been behind this game's for so long (s). */
  private behind = 0;

  /** The ways still open: all three until a gate past the split settles it. */
  get open(): readonly Route[] {
    const { stage, route } = this.tracker;
    if (route) return [routeOf(route)];
    return stage === 0 ? [ROUTES[0]!] : ROUTES;
  }
  /** The next gate on the route being driven. */
  get gate(): Gate | null {
    const next = this.tracker.next();
    return (next.find((n) => n.route === this.route.id) ?? next[0])?.gate ?? null;
  }
  /** Move the driver on. Returns true when they went through a gate. */
  update(dt: number, p: RacePoint, vx: number, vz: number): boolean {
    const passed = !!this.from && this.tracker.advance(this.from, p) !== null;
    this.from = { x: p.x, z: p.z };
    if (this.tracker.finished) {
      this.astray = null;
      return passed;
    }
    // The nearest road that is open to them, and the nearest point of it.
    let nearest = Infinity;
    for (const route of this.open) {
      const last = route === this.route ? this.at : null;
      let index = 0,
        distance = Infinity;
      for (let i = 0; i < route.line.length; i++) {
        const q = route.line[i]!;
        // Where roads run close, stay on the stretch being driven.
        const jump = last === null ? 0 : Math.max(0, Math.abs(route.s[i]! - last) - 60) * 0.1;
        const d = Math.hypot(q.x - p.x, q.z - p.z) + jump;
        if (d < distance) [distance, index] = [d, i];
      }
      // The ways share the road up to the split: only a clear difference is a choice.
      if (distance < nearest - (route === this.route || nearest === Infinity ? 0 : 3)) {
        nearest = distance;
        this.route = route;
        this.at = route.s[index]!;
      }
    }
    const gate = this.gate;
    const goal = gate ? gateAt(this.route, gate) : this.route.length;
    if (nearest < 9 && this.at > this.best && this.at < goal + 25) this.best = this.at;
    if (passed) this.best = Math.max(this.best, Math.min(this.at, goal));
    const way = heading(this.route.line, this.route.s, this.at);
    const speed = Math.hypot(vx, vz);
    const back = speed > 4 && vx * way.x + vz * way.z < -0.35 * speed && nearest < STRAY;
    // Counted no further than a moment past the limit, so that turning round clears it at once.
    this.turned = back
      ? Math.min(TURNED + 0.25, this.turned + dt)
      : Math.max(0, this.turned - dt * 3);
    this.strayed = nearest > STRAY ? this.strayed + dt : 0;
    this.astray =
      this.turned > TURNED
        ? 'wrong-way'
        : this.at > goal + 25 && nearest < STRAY
          ? 'missed'
          : this.strayed > STRAYED
            ? 'off-track'
            : null;
    return passed;
  }
  /**
   * Keep to the server's count, which is the one that matters: a gate it has not heard of
   * after a while was not passed, and has to be driven through again.
   */
  agree(dt: number, passed: number) {
    if (passed === this.tracker.passed) this.confirmed.copy(this.tracker);
    this.behind = passed < this.tracker.passed ? this.behind + dt : 0;
    if (this.behind < 2.5 || this.confirmed.passed !== passed) return;
    this.behind = 0;
    this.tracker.copy(this.confirmed);
  }
  /** Where to put the car back: the last bit of road it was on, facing down it. */
  spot(): RacePoint & { angle: number } {
    const gate = this.gate;
    const { line, s } = this.route;
    let at = Math.min(this.best, gate ? gateAt(this.route, gate) : this.best) - 10;
    const id: RouteId = this.route.id;
    if (id === 'bridge') {
      const p = along(line, s, at);
      if (p.x < BRIDGE_ZONE.from && p.x > BRIDGE_ZONE.to && Math.abs(p.z - BRIDGE.z) < 12)
        at = s[line.findIndex((q) => Math.abs(q.z - BRIDGE.z) < 3 && q.x < BRIDGE_ZONE.from)]!;
    }
    at = Math.max(4, at);
    const p = along(line, s, at),
      d = heading(line, s, at);
    return { ...p, angle: Math.atan2(-d.x, -d.z) };
  }
  /** The car was moved, not driven: nothing in between counts. */
  moved(p: RacePoint) {
    this.from = { x: p.x, z: p.z };
    this.turned = this.strayed = 0;
    this.astray = null;
  }
}
