import * as THREE from 'three';

/** The dragon's rails: points round the circuit, from the ride's own middle, the station first. */
const POINTS: readonly (readonly [number, number, number])[] = [
  [-24, 1.6, -21],
  [-12, 1.6, -21],
  [0, 1.6, -21],
  [12, 1.9, -20.5],
  [22, 4.2, -17],
  [26.5, 8, -8],
  [27, 12.6, 4],
  [25.5, 16, 15],
  [19, 16.4, 23.5],
  [9, 13.4, 27],
  [-3, 5, 27],
  [-14, 2.2, 25.5],
  [-23, 6.6, 20],
  [-26.5, 10.6, 9],
  [-20.5, 9.6, 0],
  [-10, 5, -1],
  [-1, 2.4, 5],
  [7, 4.4, 12.5],
  [14.5, 6.8, 7.5],
  [12, 5.4, -3],
  [2, 3, -9.5],
  [-11, 4.2, -11],
  [-22, 4.6, -9.5],
  [-29.5, 3, -13],
  [-30.5, 1.8, -19],
];
/** Where the train stands to load, and where the chain takes it and lets it go (share of the way). */
export interface TrackPoint {
  position: THREE.Vector3;
  forward: THREE.Vector3;
  up: THREE.Vector3;
}
const STEPS = 720;
/**
 * The circuit, worked out once: a point every step with its banking, and how far along the
 * train is at each moment: hauled up the lift by a chain, then by gravity alone.
 */
export class Track {
  readonly curve = new THREE.CatmullRomCurve3(
    POINTS.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    true,
    'centripetal',
  );
  readonly length: number;
  readonly points: TrackPoint[] = [];
  /** Distance covered at each fiftieth of a second. */
  private readonly run: number[] = [];
  /** How long once round takes by itself, s. */
  readonly natural: number;
  constructor() {
    this.curve.arcLengthDivisions = 1200;
    this.length = this.curve.getLength();
    const spots = Array.from({ length: STEPS }, (_, i) => this.curve.getPointAt(i / STEPS));
    const step = this.length / STEPS;
    const raw = spots.map((p, i) => {
      const a = spots[(i + STEPS - 4) % STEPS]!,
        b = spots[(i + 4) % STEPS]!;
      const inward = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5).sub(p);
      inward.y = 0;
      // Curvature (1/m) sets how far it banks, up to about 55 degrees.
      return inward.multiplyScalar(2 / (4 * step) ** 2);
    });
    const speeds = this.speeds(spots, step);
    for (let i = 0; i < STEPS; i++) {
      const forward = new THREE.Vector3()
        .subVectors(spots[(i + 1) % STEPS]!, spots[(i + STEPS - 1) % STEPS]!)
        .normalize();
      const lean = new THREE.Vector3();
      for (let k = -14; k <= 14; k++) lean.add(raw[(i + k + STEPS) % STEPS]!);
      lean.multiplyScalar(1 / 29);
      const v = Math.min(speeds[i]!, 13);
      lean.multiplyScalar((v * v) / 9.8);
      if (lean.length() > 1.4) lean.setLength(1.4);
      const up = new THREE.Vector3(0, 1, 0).add(lean);
      up.addScaledVector(forward, -up.dot(forward)).normalize();
      this.points.push({ position: spots[i]!, forward, up });
    }
    let s = 0;
    const dt = 1 / 50;
    while (s < this.length && this.run.length < 6000) {
      this.run.push(s);
      s += Math.max(0.7, speeds[Math.min(STEPS - 1, Math.floor((s / this.length) * STEPS))]!) * dt;
    }
    this.run.push(this.length);
    this.natural = (this.run.length - 1) * dt;
  }
  private speeds(spots: readonly THREE.Vector3[], step: number) {
    const top = spots.reduce((best, p, i) => (p.y > spots[best]!.y ? i : best), 0);
    const speeds: number[] = [];
    let v = 3;
    for (let i = 0; i < STEPS; i++) {
      const left = (STEPS - i) * step;
      if (i <= top) v = Math.min(4.6, 1.2 + i * step * 0.35);
      else {
        // Down the hill it keeps what it falls, less a little to the wheels and the air.
        const drop = spots[i - 1]!.y - spots[i]!.y;
        v = Math.sqrt(Math.max(9, v * v + 2 * 9.8 * drop - (0.16 + v * v * 0.0016) * step));
      }
      // The brakes into the station.
      speeds.push(left < 17 ? Math.min(v, Math.sqrt(1 + left * 2.4)) : v);
    }
    return speeds;
  }
  /** How far round the front of the train is, `u` (0 to 1) of the way through its run, m. */
  at(u: number) {
    const f = Math.min(1, Math.max(0, u)) * (this.run.length - 1),
      i = Math.floor(f);
    const a = this.run[i]!,
      b = this.run[Math.min(this.run.length - 1, i + 1)]!;
    return a + (b - a) * (f - i);
  }
  /** The frame of the rails `s` m round. */
  frame(s: number, position: THREE.Vector3, turn: THREE.Quaternion) {
    const f = ((((s / this.length) % 1) + 1) % 1) * STEPS,
      i = Math.floor(f) % STEPS,
      t = f - Math.floor(f);
    const a = this.points[i]!,
      b = this.points[(i + 1) % STEPS]!;
    position.lerpVectors(a.position, b.position, t);
    z.lerpVectors(a.forward, b.forward, t).negate().normalize();
    y.lerpVectors(a.up, b.up, t);
    x.crossVectors(y, z).normalize();
    y.crossVectors(z, x);
    turn.setFromRotationMatrix(basis.makeBasis(x, y, z));
  }
}
const x = new THREE.Vector3(),
  y = new THREE.Vector3(),
  z = new THREE.Vector3(),
  basis = new THREE.Matrix4();
