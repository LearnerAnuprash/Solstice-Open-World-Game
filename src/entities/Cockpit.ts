import * as THREE from 'three';

/** Which interior a vehicle gets in the first-person camera. */
export type CabinKind = 'car' | 'van' | 'bike' | 'reference' | 'modeled';

/** The driver's eye, in the body's own (unscaled) coordinates; forward is -z. */
export const EYES: Record<CabinKind, THREE.Vector3> = {
  car: new THREE.Vector3(-0.42, 1.34, 0.2),
  van: new THREE.Vector3(-0.52, 1.98, -0.95),
  bike: new THREE.Vector3(0, 1.74, 0.05),
  reference: new THREE.Vector3(-0.37, 1.08, 0.12),
  // A modeled cabin's eye comes entirely from the model (Vehicle.eyeOffset).
  modeled: new THREE.Vector3(),
};

let shared: ReturnType<typeof createMaterials> | null = null;
function createMaterials() {
  return {
    dash: new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.85 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x2c3038, roughness: 0.6 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x25272c, roughness: 1 }),
    lining: new THREE.MeshStandardMaterial({ color: 0x8e8a83, roughness: 1 }),
    carpet: new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 1 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9aa3ab, metalness: 0.6, roughness: 0.42 }),
    badge: new THREE.MeshStandardMaterial({ color: 0x5c636b, roughness: 0.55 }),
    needle: new THREE.MeshBasicMaterial({ color: 0xff5a2a }),
    speed: gaugeFace(false),
    revs: gaugeFace(true),
  };
}

/** A dial face: ticks on a 270° arc, with a red band at the top of the rev counter. */
function gaugeFace(revs: boolean) {
  if (typeof document === 'undefined') return new THREE.MeshBasicMaterial({ color: 0x0b0d10 });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#0b0d10';
  g.beginPath();
  g.arc(64, 64, 63, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#3a3f47';
  g.lineWidth = 4;
  g.stroke();
  const start = Math.PI * 0.75,
    arc = Math.PI * 1.5;
  if (revs) {
    g.strokeStyle = '#d23b2a';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(64, 64, 50, start + arc * 0.8, start + arc);
    g.stroke();
  }
  const ticks = revs ? 8 : 12;
  for (let i = 0; i <= ticks * 2; i++) {
    const a = start + (arc * i) / (ticks * 2),
      major = i % 2 === 0;
    const inner = major ? 42 : 47;
    g.strokeStyle = major ? '#e8ecef' : '#8b939c';
    g.lineWidth = major ? 3 : 1.5;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * inner, 64 + Math.sin(a) * inner);
    g.lineTo(64 + Math.cos(a) * 54, 64 + Math.sin(a) * 54);
    g.stroke();
    if (major) {
      g.fillStyle = '#c9d0d6';
      g.font = 'bold 11px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(revs ? i / 2 : (i / 2) * 20), 64 + Math.cos(a) * 31, 64 + Math.sin(a) * 31);
    }
  }
  g.fillStyle = '#8b939c';
  g.font = '9px sans-serif';
  g.fillText(revs ? 'x1000' : 'km/h', 64, 92);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: texture });
}

/**
 * The driver's view of a cabin: dashboard, gauges with live needles, a steering wheel that
 * follows the steering input, pillars, roof lining, door cards and the passenger seat. It
 * is built in real meters and placed at positions given in body coordinates, so a body
 * squashed by its scale (supercars) still gets round dials and an upright wheel.
 */
export class Cockpit {
  readonly group = new THREE.Group();
  private wheel: THREE.Object3D | null = null;
  private speedNeedle: THREE.Object3D | null = null;
  private revNeedle: THREE.Object3D | null = null;
  private revs = 0;
  private readonly scale: THREE.Vector3;
  private readonly m: ReturnType<typeof createMaterials>;
  constructor(kind: CabinKind, bodyScale: THREE.Vector3) {
    this.m = shared ??= createMaterials();
    this.scale = bodyScale.clone();
    this.group.scale.set(1 / bodyScale.x, 1 / bodyScale.y, 1 / bodyScale.z);
    this.group.name = 'Cockpit';
    if (kind === 'car') this.car();
    else if (kind === 'van') this.van();
    else if (kind === 'bike') this.bike();
    else if (kind === 'reference') this.reference();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) object.castShadow = object.receiveShadow = false;
    });
  }
  /** Body coordinates to the group's real-meter frame. */
  private at(x: number, y: number, z: number) {
    return new THREE.Vector3(x * this.scale.x, y * this.scale.y, z * this.scale.z);
  }
  private block(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    tilt = 0,
  ) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.copy(this.at(x, y, z));
    mesh.rotation.x = tilt;
    this.group.add(mesh);
    return mesh;
  }
  /** A bar between two points given in body coordinates. */
  private strut(from: [number, number, number], to: [number, number, number], thickness: number) {
    const a = this.at(...from),
      b = this.at(...to);
    const length = a.distanceTo(b);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(thickness, thickness, length), this.m.trim);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize());
    this.group.add(mesh);
  }
  private dial(x: number, y: number, z: number, radius: number, tilt: number, revs: boolean) {
    const pivot = new THREE.Group();
    pivot.position.copy(this.at(x, y, z));
    pivot.rotation.x = tilt;
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 28),
      revs ? this.m.revs : this.m.speed,
    );
    const bezel = new THREE.Mesh(
      new THREE.TorusGeometry(radius, radius * 0.08, 6, 28),
      this.m.metal,
    );
    const needle = new THREE.Group();
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 0.07, radius * 0.82, 0.003),
      this.m.needle,
    );
    blade.position.set(0, radius * 0.36, 0.004);
    needle.add(blade);
    pivot.add(face, bezel, needle);
    this.group.add(pivot);
    if (revs) this.revNeedle = needle;
    else this.speedNeedle = needle;
  }
  private steeringWheel(x: number, y: number, z: number, radius: number, tilt: number) {
    const pivot = new THREE.Group();
    pivot.position.copy(this.at(x, y, z));
    pivot.rotation.x = tilt;
    const wheel = new THREE.Group();
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(radius, 0.021, 8, 32), this.m.dash));
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.9, 0.035, 0.02), this.m.trim);
    spoke.position.y = -0.015;
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.04, radius * 0.9, 0.02), this.m.trim);
    lower.position.y = -radius * 0.5;
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.06, 0.05, 16).rotateX(Math.PI / 2),
      this.m.dash,
    );
    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.018, 12), this.m.badge);
    badge.position.z = 0.026;
    wheel.add(spoke, lower, hub, badge);
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.045, 0.24, 10).rotateX(Math.PI / 2),
      this.m.dash,
    );
    column.position.z = -0.13;
    pivot.add(wheel, column);
    this.group.add(pivot);
    this.wheel = wheel;
  }
  private seat(x: number, y: number, z: number, width: number) {
    this.block(width, 0.12, 0.5, x, y, z, this.m.seat);
    this.block(width, 0.62, 0.12, x, y + 0.34, z + 0.28, this.m.seat, -0.14);
    this.block(width * 0.55, 0.2, 0.1, x, y + 0.74, z + 0.33, this.m.seat, -0.14);
  }
  private car() {
    const m = this.m;
    this.block(1.7, 0.02, 2.0, 0, 0.95, -0.2, m.carpet);
    // The dash reaches back past the hood block's rear face, which would otherwise show
    // as a band of paint across its lower half.
    this.block(1.78, 0.28, 0.6, 0, 1.0, -0.8, m.dash);
    this.block(0.46, 0.05, 0.2, -0.42, 1.2, -0.58, m.dash);
    this.dial(-0.5, 1.1, -0.49, 0.058, -0.2, false);
    this.dial(-0.34, 1.1, -0.49, 0.058, -0.2, true);
    this.steeringWheel(-0.42, 0.98, -0.34, 0.175, -0.45);
    for (const side of [-1, 1]) {
      this.strut([side * 0.88, 1.0, -1.12], [side * 0.76, 1.57, -0.68], 0.075);
      this.strut([side * 0.86, 1.0, 0.62], [side * 0.76, 1.57, 0.6], 0.09);
      this.block(0.06, 0.4, 2.0, side * 0.92, 0.86, -0.05, m.trim);
    }
    this.block(1.5, 0.08, 0.1, 0, 1.54, -0.68, m.trim);
    this.block(1.52, 0.03, 1.5, 0, 1.555, 0.08, m.lining);
    this.block(0.24, 0.2, 0.95, 0, 0.98, -0.3, m.dash);
    this.block(0.03, 0.12, 0.03, 0, 1.12, -0.05, m.metal);
    this.block(0.06, 0.05, 0.06, 0, 1.19, -0.05, m.dash);
    this.block(0.25, 0.07, 0.03, 0, 1.47, -0.7, m.dash);
    this.seat(0.42, 0.98, 0.2, 0.52);
  }
  private van() {
    const m = this.m;
    this.block(2.0, 0.02, 1.8, 0, 0.92, -1.35, m.carpet);
    this.block(2.0, 0.24, 0.5, 0, 1.42, -1.98, m.dash);
    this.block(0.5, 0.05, 0.22, -0.52, 1.6, -1.8, m.dash);
    this.dial(-0.6, 1.5, -1.715, 0.065, -0.3, false);
    this.dial(-0.44, 1.5, -1.715, 0.065, -0.3, true);
    this.steeringWheel(-0.52, 1.42, -1.5, 0.2, -0.85);
    for (const side of [-1, 1]) {
      this.strut([side * 1.0, 1.55, -2.22], [side * 0.98, 2.17, -2.15], 0.09);
      this.block(0.06, 0.6, 1.7, side * 1.02, 1.25, -1.35, m.trim);
    }
    this.block(2.0, 0.1, 0.12, 0, 2.15, -2.2, m.trim);
    this.block(2.06, 0.03, 1.8, 0, 2.18, -1.35, m.lining);
    this.block(0.4, 0.3, 0.6, 0, 1.05, -1.4, m.dash);
    this.seat(0.52, 1.35, -0.95, 0.55);
  }
  private bike() {
    this.block(0.2, 0.12, 0.1, 0, 1.38, -0.86, this.m.dash);
    // Headlight bucket: from the saddle only the back of the lamp shows.
    this.block(0.27, 0.26, 0.14, 0, 1.13, -1.06, this.m.dash);
    this.dial(0, 1.46, -0.84, 0.07, -0.7, false);
  }
  private reference() {
    // The licensed model has a textured cabin; only the live dials are added.
    this.dial(-0.43, 0.93, -0.62, 0.05, -0.25, false);
    this.dial(-0.31, 0.93, -0.62, 0.05, -0.25, true);
  }
  /** Turn the wheel with the steering and move the needles with the speed. */
  update(dt: number, steering: number, speed: number, top: number, boosting: boolean) {
    if (this.wheel) this.wheel.rotation.z = steering * 2.3;
    const fraction = Math.min(1.25, Math.abs(speed) / top);
    // 270° sweeps 0-240 km/h; the game's m/s become km/h on the dial.
    if (this.speedNeedle)
      this.speedNeedle.rotation.z =
        Math.PI * 0.75 - Math.min(1, (Math.abs(speed) * 3.6) / 240) * Math.PI * 1.5;
    // Revs climb through five gears and drop back at each shift.
    const gear = Math.min(4, Math.floor(fraction * 5));
    const target =
      Math.abs(speed) < 0.5 ? 0.11 : 0.3 + 0.6 * (fraction * 5 - gear) + (boosting ? 0.08 : 0);
    this.revs += (Math.min(1, target) - this.revs) * Math.min(1, dt * 8);
    if (this.revNeedle) this.revNeedle.rotation.z = Math.PI * 0.75 - this.revs * Math.PI * 1.5;
  }
}
