import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  loft,
  merge,
  mirrored,
  plate,
  rod,
  roundedRect,
  slice,
  spun,
  sweep,
  type P2,
  type Section,
} from './SportBikeShapes.js';

/**
 * The sport bike, built in code: a litre-class superbike with a twin-spar frame, an
 * inline four, upside-down forks, twin floating discs, a short underslung exhaust and
 * sharp, layered fairings. No maker's name or badge appears anywhere on it.
 *
 * The body's frame matches the cars': metres, forward is −z, the ground is y = 0 and the
 * middle of the wheelbase is z = 0. The steering head, fork, bars and front wheel turn
 * together about the raked steering axis; both wheels spin; the side stand swings down
 * when it is parked. Named markers tell riders where to sit, hold on and put their feet.
 */

export const BIKE_LIME = 0x5cc417;
const FRONT_AXLE = new THREE.Vector3(0, 0.3, -0.715);
const REAR_AXLE = new THREE.Vector3(0, 0.318, 0.725);
/** The top of the steering axis, at the top yoke, and the axis's rake back from vertical. */
const HEAD = new THREE.Vector3(0, 0.88, -0.43);
const RAKE = 0.419;
export const FRONT_RADIUS = 0.3;
export const REAR_RADIUS = 0.318;
const RIM = 0.2159;

type Part = 'body' | 'steer' | 'front' | 'rear' | 'stand';
type Paint = keyof ReturnType<typeof createMaterials>;
/** Materials whose parts are big enough to throw a useful shadow. */
const SHADOWED: readonly Paint[] = ['paint', 'black', 'matte', 'frame', 'engine', 'rubber', 'seat'];

function texture(size: number, height: number, pixel: (x: number, y: number) => number) {
  const data = new Uint8Array(size * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < size; x++) {
      const v = Math.round(Math.max(0, Math.min(1, pixel(x, y))) * 255);
      data.set([v, v, v, 255], (y * size + x) * 4);
    }
  const t = new THREE.DataTexture(data, size, height);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
/** Sport-tyre grooves: short sweeps out from the centre toward each shoulder. */
function treadTexture() {
  return texture(512, 64, (x, y) => {
    const v = y / 63;
    const side = v < 0.5 ? -1 : 1;
    const from = Math.abs(v - 0.5) * 2;
    if (from < 0.18 || from > 0.72) return 0.75;
    // Each groove runs diagonally; alternate sides are offset by half a pitch.
    const pitch = 512 / 18;
    const u = (x + (side > 0 ? pitch / 2 : 0) + from * pitch * 1.4) % pitch;
    return u < 2.4 ? 0.05 : 0.75;
  });
}
/** A 2×2 twill weave, for the exhaust's carbon cap. */
function weaveTexture() {
  const t = texture(64, 64, (x, y) => {
    const cell = (Math.floor((x + y) / 8) + Math.floor((x - y + 64) / 8)) % 2;
    const along = cell ? (x % 8) / 8 : (y % 8) / 8;
    return 0.25 + 0.5 * Math.sin(along * Math.PI);
  });
  t.repeat.set(4, 4);
  return t;
}
/** The number plate: made up, like the city it belongs to. */
function plateTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f3f1e7';
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#1c1c1c';
  g.lineWidth = 6;
  g.strokeRect(6, 6, 244, 116);
  g.fillStyle = '#16181c';
  g.font = 'bold 30px sans-serif';
  g.textAlign = 'center';
  g.fillText('BAY CITY', 128, 44);
  g.font = 'bold 50px sans-serif';
  g.fillText('7K·210', 128, 104);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createMaterials() {
  const plateMap = plateTexture();
  return {
    paint: new THREE.MeshPhysicalMaterial({
      name: 'paint',
      color: BIKE_LIME,
      metalness: 0.3,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
    }),
    black: new THREE.MeshPhysicalMaterial({
      color: 0x0b0c0e,
      metalness: 0.15,
      roughness: 0.32,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    }),
    white: new THREE.MeshPhysicalMaterial({
      color: 0xeeeeea,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
    }),
    matte: new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.85, metalness: 0.05 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.42, metalness: 0.7 }),
    engine: new THREE.MeshStandardMaterial({ color: 0x2c2e33, roughness: 0.5, metalness: 0.6 }),
    alu: new THREE.MeshStandardMaterial({ color: 0xc6cacf, roughness: 0.28, metalness: 0.95 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.06, metalness: 1 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd6a234, roughness: 0.26, metalness: 0.92 }),
    disc: new THREE.MeshStandardMaterial({ color: 0xa5aaaf, roughness: 0.36, metalness: 0.95 }),
    titanium: new THREE.MeshStandardMaterial({ color: 0xa08e78, roughness: 0.3, metalness: 0.92 }),
    carbon: new THREE.MeshPhysicalMaterial({
      color: 0x34363a,
      map: weaveTexture(),
      roughness: 0.38,
      metalness: 0.25,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0x1a1b1d,
      roughness: 0.9,
      bumpMap: treadTexture(),
      bumpScale: 3,
    }),
    seat: new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.76, metalness: 0.02 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x1c2a33,
      roughness: 0.04,
      metalness: 0.1,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    lamp: new THREE.MeshStandardMaterial({
      color: 0xf2f7ff,
      emissive: 0xe6f0ff,
      emissiveIntensity: 2.6,
      roughness: 0.15,
    }),
    brake: new THREE.MeshStandardMaterial({
      name: 'brake',
      color: 0xff3a3a,
      emissive: 0xff1414,
      emissiveIntensity: 0.9,
      roughness: 0.25,
    }),
    amber: new THREE.MeshStandardMaterial({
      color: 0xffa51f,
      emissive: 0xff7a00,
      emissiveIntensity: 0.25,
      roughness: 0.25,
    }),
    plate: new THREE.MeshStandardMaterial({ color: 0xffffff, map: plateMap, roughness: 0.5 }),
    screen: new THREE.MeshStandardMaterial({
      name: 'screen',
      color: 0x080b0e,
      emissive: 0x2d7d9a,
      emissiveIntensity: 0.3,
      roughness: 0.12,
    }),
  };
}
let shared: ReturnType<typeof createMaterials> | null = null;
const materials = () => (shared ??= createMaterials());

/** Parts collected by what they belong to and what they are made of, merged at the end. */
class Kit {
  readonly parts = new Map<Part, Map<Paint, THREE.BufferGeometry[]>>();
  add(part: Part, paint: Paint, ...geometry: THREE.BufferGeometry[]) {
    let byPaint = this.parts.get(part);
    if (!byPaint) this.parts.set(part, (byPaint = new Map()));
    const list = byPaint.get(paint) ?? [];
    list.push(...geometry);
    byPaint.set(paint, list);
  }
  meshes(part: Part) {
    const m = materials();
    const out: THREE.Mesh[] = [];
    for (const [paint, list] of this.parts.get(part) ?? []) {
      const mesh = new THREE.Mesh(merge(list), m[paint]);
      mesh.name = paint === 'screen' ? 'DASH' : paint;
      mesh.castShadow = SHADOWED.includes(paint);
      mesh.receiveShadow = paint !== 'glass';
      out.push(mesh);
    }
    return out;
  }
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sides = [-1, 1] as const;
/** A rounded box centred at (x, y, z). */
function block(w: number, h: number, d: number, x: number, y: number, z: number, r = 0.01) {
  return new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2, h / 2, d / 2) * 0.999).translate(
    x,
    y,
    z,
  );
}
/** A plain box, for parts too small to show a rounded edge. */
function box(w: number, h: number, d: number, x: number, y: number, z: number) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}
/** A cylinder along x from x0 to x1. */
function axle(r: number, x0: number, x1: number, y: number, z: number, segments = 16) {
  return new THREE.CylinderGeometry(r, r, Math.abs(x1 - x0), segments)
    .rotateZ(Math.PI / 2)
    .translate((x0 + x1) / 2, y, z);
}
function tube(points: THREE.Vector3[], r: number, segments = 24, radial = 8) {
  return new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5),
    segments,
    r,
    radial,
    false,
  );
}
// ----- wheels --------------------------------------------------------------------------

/** A tyre's cross-section as (radius, across) from bead to bead over the rounded crown. */
function tyre(radius: number, width: number, rimWidth: number) {
  const h = width / 2,
    rho = h * 1.08,
    crown = 1.08;
  const r0 = radius - rho;
  const edge = r0 + rho * Math.cos(crown);
  const out: P2[] = [
    [RIM + 0.003, -rimWidth / 2 - 0.004],
    [RIM + 0.018, -h * 0.9],
    [RIM + (edge - RIM) * 0.55, -h * 1.0],
    [edge - 0.006, -rho * Math.sin(crown) - 0.002],
  ];
  for (let k = 0; k <= 16; k++) {
    const a = -crown + (2 * crown * k) / 16;
    out.push([r0 + rho * Math.cos(a), rho * Math.sin(a)]);
  }
  out.push(
    [edge - 0.006, rho * Math.sin(crown) + 0.002],
    [RIM + (edge - RIM) * 0.55, h * 1.0],
    [RIM + 0.018, h * 0.9],
    [RIM + 0.003, rimWidth / 2 + 0.004],
  );
  return out;
}
/** A cast wheel: rim, five split spokes, hub. Built round the x axis at the origin. */
function wheel(
  kit: Kit,
  part: Part,
  radius: number,
  width: number,
  rimWidth: number,
  hubWidth: number,
) {
  kit.add(part, 'rubber', spun(tyre(radius, width, rimWidth), 56));
  const hw = rimWidth / 2;
  // The rim's section, anticlockwise so it faces out: bead seat, flange, well, flange.
  const rim: P2[] = [
    [RIM + 0.002, -hw + 0.004],
    [RIM + 0.002, hw - 0.004],
    [RIM + 0.009, hw],
    [RIM - 0.003, hw + 0.002],
    [RIM - 0.012, hw - 0.008],
    [RIM - 0.016, hw - 0.022],
    [RIM - 0.024, 0.012],
    [RIM - 0.024, -0.012],
    [RIM - 0.016, -hw + 0.022],
    [RIM - 0.012, -hw + 0.008],
    [RIM - 0.003, -hw - 0.002],
    [RIM + 0.009, -hw],
    [RIM + 0.002, -hw + 0.004],
  ];
  kit.add(part, 'frame', spun(rim, 48));
  // A painted stripe round each flange.
  for (const s of sides)
    kit.add(
      part,
      'paint',
      new THREE.RingGeometry(RIM - 0.011, RIM - 0.004, 48, 1)
        .rotateY((s * Math.PI) / 2)
        .translate(s * (hw + 0.0035), 0, 0),
    );
  // Five spokes, each splitting in two before it meets the rim.
  const spokes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const root = v(0, Math.cos(a) * 0.058, Math.sin(a) * 0.058);
    const fork = v(0, Math.cos(a) * 0.12, Math.sin(a) * 0.12);
    spokes.push(rod(root, fork, 0.015, 0.012, 8, v(1, 0, 0), 1.05));
    for (const s of sides) {
      const b = a + s * 0.17;
      const tip = v(0, Math.cos(b) * (RIM - 0.018), Math.sin(b) * (RIM - 0.018));
      spokes.push(rod(fork, tip, 0.0095, 0.0075, 8, v(1, 0, 0), 1.2));
    }
  }
  kit.add(part, 'frame', ...spokes);
  // Hub and axle.
  kit.add(
    part,
    'frame',
    spun(
      [
        [0.02, -hubWidth / 2],
        [0.048, -hubWidth / 2],
        [0.062, -hubWidth / 2 + 0.012],
        [0.062, hubWidth / 2 - 0.012],
        [0.048, hubWidth / 2],
        [0.02, hubWidth / 2],
      ],
      24,
    ),
  );
  kit.add(part, 'alu', axle(0.016, -hubWidth / 2 - 0.012, hubWidth / 2 + 0.012, 0, 0, 12));
  // Valve.
  kit.add(part, 'alu', rod(v(0.01, RIM - 0.02, 0), v(0.01, RIM - 0.045, 0), 0.004, 0.004, 6));
}
/** A round hole of `sides` sides, wound clockwise as a shape's holes must be. */
function bore(x: number, y: number, r: number, sides: number) {
  const path = new THREE.Path();
  for (let k = 0; k < sides; k++) {
    const a = (-k / sides) * Math.PI * 2;
    if (k === 0) path.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    else path.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  path.closePath();
  return path;
}
/** A wavy floating disc with drilled holes, in the plane x = `x`. */
function disc(kit: Kit, part: Part, x: number, outer: number, inner: number, waves: number) {
  const shape = new THREE.Shape();
  const steps = waves * 8;
  for (let k = 0; k <= steps; k++) {
    const a = (k / steps) * Math.PI * 2;
    const r = outer - 0.006 * (0.5 - 0.5 * Math.cos(a * waves));
    if (k === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.holes.push(bore(0, 0, inner, 48));
  const middle = (outer + inner) / 2;
  for (let k = 0; k < waves * 2; k++)
    for (const ring of [-1, 1]) {
      const a = ((k + (ring > 0 ? 0.5 : 0)) / (waves * 2)) * Math.PI * 2;
      const r = middle + ring * (outer - inner) * 0.18;
      shape.holes.push(bore(Math.cos(a) * r, Math.sin(a) * r, 0.0035, 6));
    }
  kit.add(part, 'disc', plate(shape, 0.005).translate(x, 0, 0));
  // The carrier: a spider of arms from the hub out to the disc's floating buttons.
  const carrier = new THREE.Shape();
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2;
    const r = inner + 0.004;
    if (k === 0) carrier.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else carrier.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  carrier.holes.push(bore(0, 0, 0.04, 20));
  for (let k = 0; k < 6; k++) {
    const a = ((k + 0.5) / 6) * Math.PI * 2;
    carrier.holes.push(
      bore(Math.cos(a) * (inner * 0.66), Math.sin(a) * (inner * 0.66), inner * 0.22, 12),
    );
  }
  kit.add(part, 'alu', plate(carrier, 0.006).translate(x - Math.sign(x) * 0.004, 0, 0));
  const buttons: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    buttons.push(axle(0.0055, x - 0.005, x + 0.005, Math.cos(a) * inner, Math.sin(a) * inner, 8));
  }
  kit.add(part, 'alu', ...buttons);
}
/** The rear sprocket: 41 teeth on a lightened carrier, in the plane x = `x`. */
function sprocket(kit: Kit, x: number) {
  const teeth = 41,
    pitch = 0.104;
  const shape = new THREE.Shape();
  for (let k = 0; k <= teeth * 4; k++) {
    const a = (k / (teeth * 4)) * Math.PI * 2;
    const phase = k % 4;
    const r = phase === 0 || phase === 3 ? pitch - 0.004 : pitch + 0.007;
    if (k === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const bore = new THREE.Path();
  bore.absarc(0, 0, 0.035, 0, Math.PI * 2, true);
  shape.holes.push(bore);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const window = new THREE.Path();
    window.absarc(Math.cos(a) * 0.068, Math.sin(a) * 0.068, 0.019, 0, Math.PI * 2, true);
    shape.holes.push(window);
  }
  kit.add('rear', 'alu', plate(shape, 0.006).translate(x, 0, 0));
  kit.add('rear', 'frame', axle(0.062, -0.08, x + 0.004, 0, 0, 24));
}

// ----- the front end, in the steering's own frame (y up the axis, z back) ------------------

/** The steering axis's frame in the body: the top yoke's centre, tipped back by the rake. */
const STEER_FRAME = new THREE.Matrix4().compose(
  HEAD,
  new THREE.Quaternion().setFromAxisAngle(v(1, 0, 0), RAKE),
  v(1, 1, 1),
);
const TO_STEER = STEER_FRAME.clone().invert();
/** The front axle in the steering's frame. */
const AXLE = FRONT_AXLE.clone().applyMatrix4(TO_STEER);
const FORK_X = 0.105;
/** From the axle, with the body's orientation, into the steering's frame. */
const FROM_AXLE = new THREE.Matrix4()
  .makeTranslation(AXLE.x, AXLE.y, AXLE.z)
  .multiply(new THREE.Matrix4().makeRotationX(-RAKE));
/** Directions in the steering frame: ahead (the body's −z) and the body's up. */
const AHEAD = v(0, 0, -1).applyQuaternion(
  new THREE.Quaternion().setFromAxisAngle(v(1, 0, 0), -RAKE),
);
/** Where each bar's grip is centred, and which way the bar runs from the fork outwards. */
function bar(side: -1 | 1) {
  const root = v(side * FORK_X, -0.058, AXLE.z);
  const run = v(side, -0.07, 0.2).normalize();
  return { root, run, grip: root.clone().addScaledVector(run, 0.175) };
}

function frontEnd(kit: Kit) {
  for (const s of sides) {
    const x = s * FORK_X,
      z = AXLE.z,
      y0 = AXLE.y;
    // Upside-down fork: thin chromed sliders below, thick anodised tubes above.
    kit.add(
      'steer',
      'chrome',
      new THREE.CylinderGeometry(0.0225, 0.0225, 0.24, 20).translate(x, y0 + 0.2, z),
    );
    kit.add(
      'steer',
      'gold',
      new THREE.CylinderGeometry(0.0295, 0.0295, 0.39, 24).translate(x, y0 + 0.5, z),
      new THREE.CylinderGeometry(0.032, 0.0295, 0.03, 24).translate(x, y0 + 0.31, z),
    );
    // Fork caps with their adjusters.
    kit.add(
      'steer',
      'alu',
      new THREE.CylinderGeometry(0.026, 0.028, 0.016, 24).translate(x, 0.03, z),
      new THREE.CylinderGeometry(0.012, 0.012, 0.016, 6).translate(x, 0.045, z),
    );
    // The axle clamp at the bottom, and the caliper's radial mounts behind it.
    kit.add(
      'steer',
      'frame',
      block(0.05, 0.15, 0.072, x, y0 + 0.04, z + 0.006, 0.018),
      block(0.022, 0.1, 0.05, x, y0 + 0.045, z + 0.06, 0.008),
    );
    kit.add('steer', 'alu', axle(0.012, x - 0.03, x + 0.03, y0, z, 10));
    kit.add('steer', 'alu', axle(0.006, x + s * 0.025, x + s * 0.032, y0 + 0.06, z - 0.02, 6));
    // Brake caliper: a four-piston monoblock straddling the disc, behind the fork leg.
    const caliper = block(0.05, 0.12, 0.05, 0, 0, 0, 0.016)
      .rotateX(-0.49)
      .translate(s * 0.068, 0.07, 0.13)
      .applyMatrix4(FROM_AXLE);
    kit.add('steer', 'gold', caliper);
    kit.add(
      'steer',
      'alu',
      axle(0.0045, s * 0.04, s * 0.098, 0, 0, 8)
        .translate(0, 0.12, 0.12)
        .applyMatrix4(FROM_AXLE),
      axle(0.0045, s * 0.04, s * 0.098, 0, 0, 8)
        .translate(0, 0.02, 0.15)
        .applyMatrix4(FROM_AXLE),
    );
  }
  // The yokes.
  const yoke = new THREE.Shape();
  yoke.absarc(-FORK_X, 0, 0.044, Math.PI / 2, (Math.PI * 3) / 2, false);
  yoke.absarc(FORK_X, 0, 0.044, -Math.PI / 2, Math.PI / 2, false);
  yoke.lineTo(0.05, 0.06);
  yoke.quadraticCurveTo(0, 0.08, -0.05, 0.06);
  yoke.lineTo(-FORK_X, 0.044);
  for (const s of sides) {
    const bore = new THREE.Path();
    bore.absarc(s * FORK_X, 0, 0.0297, 0, Math.PI * 2, true);
    yoke.holes.push(bore);
  }
  const pocket = new THREE.Path();
  pocket.absarc(0, 0.045, 0.02, 0, Math.PI * 2, true);
  yoke.holes.push(pocket);
  // The shape is drawn across x and back along its y: lay it flat across the axis.
  const flat = (depth: number, y: number) =>
    new THREE.ExtrudeGeometry(yoke, {
      depth,
      bevelEnabled: true,
      bevelSize: 0.003,
      bevelThickness: 0.003,
      bevelSegments: 1,
      curveSegments: 12,
    })
      .rotateX(Math.PI / 2)
      .translate(0, y + depth / 2, AXLE.z);
  kit.add('steer', 'frame', flat(0.02, 0), flat(0.032, -0.2));
  kit.add(
    'steer',
    'alu',
    new THREE.CylinderGeometry(0.019, 0.019, 0.014, 6).translate(0, 0.02, 0.0),
    new THREE.CylinderGeometry(0.03, 0.03, 0.2, 16).translate(0, -0.1, 0.0),
  );
  // Clip-on bars, grips, bar-end weights, switchgear and levers.
  for (const s of sides) {
    const { root, run } = bar(s);
    kit.add(
      'steer',
      'frame',
      new THREE.CylinderGeometry(0.036, 0.036, 0.03, 20).translate(root.x, root.y, root.z),
    );
    const end = root.clone().addScaledVector(run, 0.245);
    kit.add('steer', 'frame', rod(root, root.clone().addScaledVector(run, 0.11), 0.012, 0.011, 12));
    kit.add('steer', 'alu', rod(root.clone().addScaledVector(run, 0.11), end, 0.011, 0.011, 12));
    const gripFrom = root.clone().addScaledVector(run, 0.115),
      gripTo = root.clone().addScaledVector(run, 0.235);
    kit.add('steer', 'seat', ribbed(gripFrom, gripTo));
    kit.add('steer', 'alu', rod(end, end.clone().addScaledVector(run, 0.022), 0.017, 0.016, 16));
    // Switch housing inboard of the grip.
    const sw = root.clone().addScaledVector(run, 0.095);
    kit.add('steer', 'matte', block(0.04, 0.045, 0.05, sw.x, sw.y + 0.005, sw.z - 0.004, 0.012));
    // The lever, pivoting ahead of the bar and running out in front of the grip.
    const pivot = root.clone().addScaledVector(run, 0.075).addScaledVector(AHEAD, 0.035);
    const blade = [
      pivot,
      pivot.clone().addScaledVector(run, 0.03).addScaledVector(AHEAD, 0.03),
      pivot
        .clone()
        .addScaledVector(run, 0.1)
        .addScaledVector(AHEAD, 0.04)
        .add(v(0, -0.01, 0)),
      pivot
        .clone()
        .addScaledVector(run, 0.165)
        .addScaledVector(AHEAD, 0.032)
        .add(v(0, -0.018, 0)),
    ];
    kit.add(
      'steer',
      'alu',
      sweep(blade, roundedRect(0.012, 0.007, 0.003, 2), { segments: 18, caps: true }),
    );
    kit.add('steer', 'matte', block(0.03, 0.03, 0.03, pivot.x, pivot.y, pivot.z, 0.008));
    if (s > 0) {
      // Front brake master cylinder and its reservoir.
      kit.add(
        'steer',
        'black',
        block(0.032, 0.04, 0.06, pivot.x - 0.03, pivot.y + 0.02, pivot.z + 0.01, 0.01),
      );
      kit.add(
        'steer',
        'matte',
        new THREE.CylinderGeometry(0.016, 0.016, 0.035, 16).translate(
          pivot.x - 0.035,
          pivot.y + 0.065,
          pivot.z + 0.04,
        ),
      );
      kit.add(
        'steer',
        'alu',
        new THREE.CylinderGeometry(0.017, 0.017, 0.006, 16).translate(
          pivot.x - 0.035,
          pivot.y + 0.085,
          pivot.z + 0.04,
        ),
      );
    }
  }
  // Brake lines from the master cylinder down to each caliper.
  const master = bar(1)
    .root.clone()
    .addScaledVector(bar(1).run, 0.05)
    .add(v(0, 0.03, 0.03));
  for (const s of sides) {
    const caliper = v(s * 0.075, 0.13, 0.11).applyMatrix4(FROM_AXLE);
    kit.add(
      'steer',
      'matte',
      tube(
        [
          master,
          v(0.02, -0.02, 0.07),
          v(s * 0.05, -0.24, 0.035),
          v(s * 0.08, AXLE.y + 0.32, 0.02),
          v(s * 0.08, AXLE.y + 0.2, 0.03),
          caliper,
        ],
        0.0042,
        40,
        6,
      ),
    );
  }
  // Front mudguard: a painted shell hugging the top of the tyre between the fork legs.
  const guard: THREE.Vector3[] = [];
  for (let k = 0; k <= 10; k++) {
    // From ahead and above the tyre, over the top, down behind it.
    const a = 2.3 - (k / 10) * 1.55;
    guard.push(
      v(
        0,
        Math.sin(a) * (FRONT_RADIUS + 0.022),
        -Math.cos(a) * (FRONT_RADIUS + 0.022),
      ).applyMatrix4(FROM_AXLE),
    );
  }
  const guardProfile: P2[] = [
    [-0.072, -0.035],
    [-0.074, -0.005],
    [-0.06, 0.012],
    [-0.03, 0.02],
    [0, 0.022],
    [0.03, 0.02],
    [0.06, 0.012],
    [0.074, -0.005],
    [0.072, -0.035],
  ];
  kit.add(
    'steer',
    'paint',
    sweep(guard, guardProfile, {
      side: v(1, 0, 0),
      closed: false,
      flip: true,
      thickness: 0.004,
      segments: 30,
      scale: (t) => [0.8 + 0.2 * Math.sin(t * Math.PI), 1],
    }),
  );
}
/** A rubber grip with rings round it, from `a` to `b`. */
function ribbed(a: THREE.Vector3, b: THREE.Vector3) {
  const length = a.distanceTo(b);
  const points: P2[] = [[0.012, 0]];
  const rings = 9;
  for (let k = 0; k <= rings * 2; k++) {
    const x = 0.006 + ((length - 0.012) * k) / (rings * 2);
    points.push([k % 2 ? 0.0175 : 0.0165, x]);
  }
  points.push([0.019, length - 0.004], [0.012, length]);
  const g = spun(points, 18);
  // spun runs along +x from 0; turn it onto a→b.
  const q = new THREE.Quaternion().setFromUnitVectors(v(1, 0, 0), b.clone().sub(a).normalize());
  return g.applyQuaternion(q).translate(a.x, a.y, a.z);
}

// ----- frame, engine and exhaust ---------------------------------------------------------

function frame(kit: Kit) {
  // The steering head, between the yokes.
  kit.add(
    'body',
    'frame',
    new THREE.CylinderGeometry(0.038, 0.038, 0.17, 20)
      .translate(0, -0.1, 0)
      .applyMatrix4(STEER_FRAME),
  );
  const spar = roundedRect(0.048, 0.125, 0.016, 2);
  for (const s of sides) {
    kit.add(
      'body',
      'frame',
      sweep(
        [
          v(s * 0.05, 0.79, -0.46),
          v(s * 0.13, 0.8, -0.37),
          v(s * 0.185, 0.77, -0.2),
          v(s * 0.195, 0.71, -0.04),
          v(s * 0.185, 0.6, 0.08),
          v(s * 0.175, 0.47, 0.14),
          v(s * 0.17, 0.36, 0.15),
        ],
        spar,
        { side: v(1, 0, 0), segments: 30, caps: true, scale: (t) => [1, 1 - 0.25 * t] },
      ),
    );
    // Swingarm pivot castings and bolt caps.
    kit.add('body', 'frame', block(0.045, 0.22, 0.13, s * 0.172, 0.41, 0.15, 0.025));
    kit.add('body', 'alu', axle(0.022, s * 0.19, s * 0.205, 0.42, 0.155, 18));
    // Subframe rails under the seat and tail.
    kit.add(
      'body',
      'frame',
      tube(
        [v(s * 0.11, 0.78, 0.04), v(s * 0.1, 0.82, 0.35), v(s * 0.075, 0.86, 0.8)],
        0.012,
        16,
        8,
      ),
    );
    kit.add(
      'body',
      'frame',
      tube(
        [v(s * 0.16, 0.56, 0.13), v(s * 0.13, 0.67, 0.33), v(s * 0.095, 0.8, 0.56)],
        0.011,
        16,
        8,
      ),
    );
    // Rider's footpeg hangers, pegs and the gear and brake levers.
    const hanger = new THREE.Shape();
    hanger.moveTo(0.12, 0.56);
    hanger.lineTo(0.2, 0.52);
    hanger.quadraticCurveTo(0.29, 0.44, 0.26, 0.37);
    hanger.lineTo(0.2, 0.37);
    hanger.quadraticCurveTo(0.17, 0.44, 0.11, 0.46);
    hanger.lineTo(0.12, 0.56);
    const plateHoles = new THREE.Path();
    plateHoles.absarc(0.2, 0.46, 0.022, 0, Math.PI * 2, true);
    hanger.holes.push(plateHoles);
    kit.add('body', 'alu', plate(hanger, 0.008, 0.002).translate(s * 0.19, 0, 0));
    kit.add('body', 'alu', knurled(s * 0.19, s * 0.275, 0.4, 0.24));
    const lever = s < 0 ? 0.43 : 0.385;
    kit.add(
      'body',
      'alu',
      sweep(
        [v(s * 0.205, 0.42, 0.23), v(s * 0.215, lever, 0.17), v(s * 0.215, lever + 0.01, 0.09)],
        roundedRect(0.01, 0.016, 0.004, 2),
        { side: v(1, 0, 0), segments: 10, caps: true },
      ),
      axle(0.008, s * 0.205, s * 0.255, lever + 0.012, 0.085, 10),
    );
    // Pillion pegs on their own hangers.
    const back = new THREE.Shape();
    back.moveTo(0.4, 0.76);
    back.lineTo(0.445, 0.755);
    back.quadraticCurveTo(0.49, 0.64, 0.525, 0.555);
    back.lineTo(0.49, 0.525);
    back.quadraticCurveTo(0.44, 0.63, 0.4, 0.71);
    back.lineTo(0.4, 0.76);
    kit.add('body', 'alu', plate(back, 0.007, 0.002).translate(s * 0.165, 0, 0));
    kit.add('body', 'alu', knurled(s * 0.165, s * 0.245, 0.53, 0.505));
  }
  // The rear shock, lying above the swingarm.
  kit.add('body', 'frame', rod(v(0, 0.6, 0.16), v(0, 0.52, 0.42), 0.022, 0.018, 14));
  const coil: THREE.Vector3[] = [];
  const from = v(0, 0.585, 0.21),
    to = v(0, 0.535, 0.37);
  const axis = to.clone().sub(from);
  const sideways = v(1, 0, 0),
    up = new THREE.Vector3().crossVectors(axis.clone().normalize(), sideways);
  for (let k = 0; k <= 7 * 16; k++) {
    const t = k / (7 * 16),
      a = t * 7 * Math.PI * 2;
    coil.push(
      from
        .clone()
        .addScaledVector(axis, t)
        .addScaledVector(sideways, Math.cos(a) * 0.034)
        .addScaledVector(up, Math.sin(a) * 0.034),
    );
  }
  kit.add('body', 'gold', tube(coil, 0.0055, 160, 5));
  kit.add('body', 'gold', rod(v(0, 0.59, 0.19), v(0, 0.584, 0.205), 0.043, 0.043, 20));
}
/** A grippy footpeg along x. */
function knurled(x0: number, x1: number, y: number, z: number) {
  const parts = [axle(0.011, x0, x1, y, z, 12)];
  const n = 6;
  for (let k = 0; k < n; k++) {
    const x = x0 + ((x1 - x0) * (k + 0.5)) / n;
    parts.push(axle(0.0135, x - 0.004, x + 0.004, y, z, 12));
  }
  return merge(parts);
}

function engine(kit: Kit) {
  // Crankcase and sump.
  kit.add('body', 'engine', block(0.4, 0.24, 0.42, 0, 0.33, -0.08, 0.05));
  kit.add('body', 'engine', block(0.27, 0.09, 0.3, 0, 0.2, -0.07, 0.03));
  // The cylinders lean forward; the head and cam cover sit on top of them.
  const lean = -0.44;
  const up = v(0, Math.cos(lean), Math.sin(lean));
  const crank = v(0, 0.35, -0.1);
  const along = (d: number) => crank.clone().addScaledVector(up, d);
  const c = along(0.21),
    head = along(0.35),
    cam = along(0.425);
  kit.add(
    'body',
    'engine',
    block(0.38, 0.2, 0.17, 0, 0, 0, 0.02).rotateX(lean).translate(c.x, c.y, c.z),
  );
  // Cooling-jacket ribs on the block's flanks.
  for (const s of sides)
    for (let k = 0; k < 4; k++)
      kit.add(
        'body',
        'frame',
        box(0.006, 0.012, 0.15, 0, 0, 0)
          .rotateX(lean)
          .translate(s * 0.193, 0, 0)
          .translate(along(0.14 + k * 0.03).x, along(0.14 + k * 0.03).y, along(0.14 + k * 0.03).z),
      );
  kit.add(
    'body',
    'engine',
    block(0.42, 0.1, 0.19, 0, 0, 0, 0.025).rotateX(lean).translate(head.x, head.y, head.z),
  );
  kit.add(
    'body',
    'black',
    block(0.37, 0.05, 0.155, 0, 0, 0, 0.022).rotateX(lean).translate(cam.x, cam.y, cam.z),
  );
  // Bolts on the cam cover.
  for (const sx of [-0.16, -0.08, 0, 0.08, 0.16])
    for (const sz of [-0.06, 0.06])
      kit.add(
        'body',
        'alu',
        new THREE.CylinderGeometry(0.006, 0.006, 0.012, 6)
          .translate(sx, 0.028, sz)
          .rotateX(lean)
          .translate(cam.x, cam.y, cam.z),
      );
  // Clutch cover on the right, alternator cover on the left: domed, ringed with bolts.
  const cover = (x: number, y: number, z: number, r: number, dome: number, side: -1 | 1) => {
    const shell = spun(
      [
        [r, 0],
        [r, 0.004],
        [r * 0.85, dome * 0.6],
        [r * 0.55, dome * 0.92],
        [0.001, dome],
      ],
      36,
    );
    if (side < 0) shell.rotateY(Math.PI);
    kit.add('body', 'engine', shell.translate(x, y, z));
    kit.add(
      'body',
      'alu',
      new THREE.RingGeometry(r * 0.32, r * 0.44, 32)
        .rotateY((side * Math.PI) / 2)
        .translate(x + side * dome * 0.97, y, z),
    );
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      kit.add(
        'body',
        'alu',
        axle(0.0055, x, x + side * 0.01, y + Math.sin(a) * r * 0.9, z + Math.cos(a) * r * 0.9, 6),
      );
    }
  };
  cover(0.2, 0.33, 0.0, 0.11, 0.035, 1);
  cover(-0.2, 0.37, -0.17, 0.08, 0.04, -1);
  // Front sprocket cover, with the gear shaft through it.
  kit.add('body', 'black', block(0.025, 0.11, 0.13, -0.215, 0.41, 0.07, 0.025));
  // Radiator, behind the front wheel, and its hoses.
  kit.add('body', 'matte', block(0.42, 0.37, 0.04, 0, 0.61, -0.42, 0.01).rotateX(-0.1));
  for (let k = 0; k < 16; k++)
    kit.add('body', 'frame', box(0.4, 0.004, 0.006, 0, 0.44 + k * 0.022, -0.443 - k * 0.022 * 0.1));
  for (const s of sides)
    kit.add(
      'body',
      'matte',
      tube(
        [v(s * 0.19, 0.5, -0.41), v(s * 0.21, 0.44, -0.32), v(s * 0.17, 0.46, -0.22)],
        0.016,
        12,
        8,
      ),
    );
}

function exhaust(kit: Kit) {
  // Four headers from the front of the head, down past the crankcase into the collector.
  for (const x of [-0.105, -0.035, 0.035, 0.105])
    kit.add(
      'body',
      'titanium',
      tube(
        [
          v(x, 0.64, -0.35),
          v(x, 0.58, -0.39),
          v(x * 0.96, 0.46, -0.4),
          v(x * 0.85, 0.3, -0.36),
          v(x * 0.6, 0.17, -0.26),
          v(x * 0.3, 0.125, -0.1),
          v(x * 0.12, 0.125, 0.0),
        ],
        0.0185,
        40,
        10,
      ),
    );
  // Collector and the box under the engine; the link pipe up to the silencer.
  kit.add('body', 'titanium', rod(v(0, 0.125, -0.02), v(0, 0.13, 0.08), 0.05, 0.045, 16));
  kit.add('body', 'black', block(0.22, 0.09, 0.22, 0.02, 0.14, 0.17, 0.035));
  kit.add(
    'body',
    'titanium',
    tube([v(0.1, 0.15, 0.24), v(0.15, 0.2, 0.3), v(0.17, 0.25, 0.35)], 0.03, 12, 12),
  );
  // The silencer: short, angled up under the pillion peg, with a carbon end cap.
  const body: P2[] = [];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    // A rounded hexagon, wider than tall.
    const r = 1 - 0.07 * Math.cos(a * 6);
    body.push([Math.cos(a) * 0.05 * r, Math.sin(a) * 0.04 * r]);
  }
  const silencer = [v(0.165, 0.24, 0.33), v(0.18, 0.3, 0.48), v(0.195, 0.37, 0.64)];
  kit.add(
    'body',
    'black',
    sweep(silencer, body, {
      side: v(1, 0, 0),
      segments: 20,
      caps: true,
      scale: (t) => 0.8 + 0.4 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5),
    }),
  );
  kit.add(
    'body',
    'carbon',
    sweep([v(0.195, 0.37, 0.64), v(0.2, 0.39, 0.68)], body, {
      side: v(1, 0, 0),
      segments: 3,
      caps: true,
      scale: (t) => 1.2 - 0.1 * t,
    }),
  );
  kit.add('body', 'titanium', rod(v(0.2, 0.388, 0.672), v(0.202, 0.395, 0.692), 0.022, 0.022, 16));
  kit.add('body', 'matte', rod(v(0.202, 0.395, 0.6935), v(0.202, 0.3952, 0.694), 0.018, 0.018, 16));
  // Its hanger up to the pillion peg plate.
  kit.add(
    'body',
    'alu',
    tube([v(0.18, 0.33, 0.52), v(0.175, 0.45, 0.5), v(0.168, 0.52, 0.49)], 0.009, 10, 8),
  );
}

// ----- the rear: swingarm, chain, hugger --------------------------------------------------

function swingarm(kit: Kit) {
  const pivotZ = 0.155,
    pivotY = 0.42;
  for (const [x, w] of [
    [-0.168, 0.04],
    [0.15, 0.042],
  ] as const) {
    // Deep at the pivot, braced underneath, slimming toward the axle.
    kit.add(
      'body',
      'frame',
      sweep(
        [v(x, pivotY, pivotZ), v(x, 0.385, 0.4), v(x, REAR_AXLE.y, REAR_AXLE.z + 0.02)],
        roundedRect(w, 0.1, 0.016, 2),
        {
          side: v(1, 0, 0),
          segments: 20,
          caps: true,
          scale: (t) => [1 - 0.25 * t, 1.15 - 0.55 * t + 0.25 * Math.sin(t * Math.PI)],
        },
      ),
    );
    // Chain adjuster at the axle end.
    kit.add(
      'body',
      'alu',
      block(0.012, 0.03, 0.05, x + Math.sign(x) * 0.024, REAR_AXLE.y, REAR_AXLE.z + 0.03, 0.004),
    );
  }
  kit.add('body', 'frame', axle(0.024, -0.15, 0.13, 0.4, 0.3, 16));
  kit.add('body', 'alu', axle(0.02, 0.17, 0.19, REAR_AXLE.y, REAR_AXLE.z, 6));
  // Rear caliper below the axle on the right, with its torque arm.
  const caliper = block(0.04, 0.075, 0.04, 0, 0, 0, 0.012)
    .rotateX(0.6)
    .translate(0.09, REAR_AXLE.y - 0.085, REAR_AXLE.z - 0.04);
  kit.add('body', 'gold', caliper);
  kit.add(
    'body',
    'frame',
    rod(v(0.12, REAR_AXLE.y - 0.06, REAR_AXLE.z - 0.04), v(0.14, 0.37, 0.42), 0.008, 0.008, 8),
  );
  // Hugger over the front of the rear tyre, and a chain guard on the left.
  const arc: THREE.Vector3[] = [];
  for (let k = 0; k <= 8; k++) {
    const a = Math.PI * 0.55 + (k / 8) * Math.PI * 0.42;
    arc.push(v(0, REAR_AXLE.y + Math.sin(a) * 0.355, REAR_AXLE.z + Math.cos(a) * 0.355));
  }
  const hug: P2[] = [
    [-0.12, -0.04],
    [-0.12, 0.0],
    [-0.09, 0.012],
    [0, 0.016],
    [0.09, 0.012],
    [0.11, 0.0],
    [0.11, -0.03],
  ];
  kit.add(
    'body',
    'black',
    sweep([...arc].reverse(), hug, {
      side: v(1, 0, 0),
      closed: false,
      flip: true,
      thickness: 0.004,
      segments: 16,
    }),
  );
  kit.add('body', 'black', block(0.006, 0.05, 0.3, -0.142, 0.46, 0.4, 0.004));
}
/** The chain round both sprockets, link by link. */
function chain(kit: Kit) {
  const x = -0.125;
  const front = { c: new THREE.Vector2(0.08, 0.405), r: 0.042 };
  const rear = { c: new THREE.Vector2(REAR_AXLE.z, REAR_AXLE.y), r: 0.106 };
  const d = rear.c.clone().sub(front.c);
  const length = d.length();
  const u = d.clone().divideScalar(length);
  const perp = new THREE.Vector2(-u.y, u.x);
  const cos = (front.r - rear.r) / length,
    sin = Math.sqrt(1 - cos * cos);
  const normal = (side: number) =>
    u
      .clone()
      .multiplyScalar(cos)
      .addScaledVector(perp, side * sin);
  const top = normal(1),
    bottom = normal(-1);
  const path: THREE.Vector2[] = [];
  const arcAround = (
    c: THREE.Vector2,
    r: number,
    from: THREE.Vector2,
    to: THREE.Vector2,
    dir: number,
  ) => {
    let a0 = Math.atan2(from.y, from.x),
      a1 = Math.atan2(to.y, to.x);
    if (dir > 0 && a1 < a0) a1 += Math.PI * 2;
    if (dir < 0 && a1 > a0) a1 -= Math.PI * 2;
    for (let k = 0; k <= 24; k++) {
      const a = a0 + ((a1 - a0) * k) / 24;
      path.push(new THREE.Vector2(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r));
    }
  };
  // Over the top to the back, round the rear sprocket, back along the bottom.
  arcAround(rear.c, rear.r, top, bottom, -1);
  arcAround(front.c, front.r, bottom, top, -1);
  path.push(path[0]!.clone());
  const plates: THREE.BufferGeometry[] = [];
  const pins: THREE.BufferGeometry[] = [];
  let carry = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!,
      b = path[i]!;
    const step = a.distanceTo(b);
    const dir = b.clone().sub(a).normalize();
    const angle = Math.atan2(dir.y, dir.x);
    while (carry <= step) {
      const p = a.clone().addScaledVector(dir, carry);
      for (const s of sides)
        plates.push(
          box(0.002, 0.013, 0.02, x + s * 0.0065, 0, 0)
            .rotateX(-angle)
            .translate(0, p.y, p.x),
        );
      pins.push(axle(0.0048, x - 0.006, x + 0.006, p.y, p.x, 5));
      carry += 0.0159;
    }
    carry -= step;
  }
  kit.add('body', 'engine', ...plates);
  kit.add('body', 'alu', ...pins);
}

// ----- bodywork ------------------------------------------------------------------------

/**
 * The nose: sharp-edged and low, the twin lamps set into its face either side of the air
 * intake. Profile points run from the top centre round the side to the lower inner edge.
 */
const NOSE: Section[] = [
  {
    z: -1.0,
    at: [
      [0, 0.805],
      [0.006, 0.805],
      [0.014, 0.8],
      [0.02, 0.785],
      [0.018, 0.765],
      [0.01, 0.752],
    ],
  },
  {
    z: -0.955,
    at: [
      [0, 0.85],
      [0.03, 0.848],
      [0.065, 0.835],
      [0.085, 0.79],
      [0.08, 0.745],
      [0.05, 0.725],
    ],
  },
  {
    z: -0.87,
    at: [
      [0, 0.9],
      [0.065, 0.897],
      [0.135, 0.875],
      [0.17, 0.8],
      [0.165, 0.725],
      [0.115, 0.69],
    ],
  },
  {
    z: -0.75,
    at: [
      [0, 0.94],
      [0.09, 0.937],
      [0.2, 0.905],
      [0.245, 0.8],
      [0.245, 0.69],
      [0.2, 0.64],
    ],
  },
  {
    z: -0.63,
    at: [
      [0, 0.96],
      [0.105, 0.958],
      [0.245, 0.922],
      [0.3, 0.805],
      [0.31, 0.65],
      [0.275, 0.57],
    ],
  },
  {
    z: -0.53,
    at: [
      [0, 0.968],
      [0.11, 0.966],
      [0.265, 0.93],
      [0.325, 0.81],
      [0.335, 0.63],
      [0.31, 0.54],
    ],
  },
];
const SIDE: Section[] = [
  {
    z: -0.6,
    at: [
      [0.255, 0.925],
      [0.31, 0.85],
      [0.33, 0.72],
      [0.329, 0.7],
      [0.318, 0.56],
      [0.29, 0.46],
    ],
  },
  {
    z: -0.47,
    at: [
      [0.235, 0.915],
      [0.3, 0.845],
      [0.322, 0.715],
      [0.321, 0.695],
      [0.31, 0.55],
      [0.282, 0.44],
    ],
  },
  {
    z: -0.34,
    at: [
      [0.21, 0.89],
      [0.265, 0.835],
      [0.287, 0.71],
      [0.286, 0.69],
      [0.276, 0.56],
      [0.255, 0.45],
    ],
  },
  {
    z: -0.21,
    at: [
      [0.2, 0.85],
      [0.236, 0.81],
      [0.252, 0.705],
      [0.251, 0.688],
      [0.245, 0.6],
      [0.235, 0.52],
    ],
  },
  {
    z: -0.1,
    at: [
      [0.19, 0.8],
      [0.208, 0.78],
      [0.218, 0.71],
      [0.2175, 0.695],
      [0.215, 0.66],
      [0.21, 0.63],
    ],
  },
];
const BELLY: Section[] = [
  {
    z: -0.4,
    at: [
      [0.22, 0.36],
      [0.22, 0.29],
      [0.17, 0.2],
      [0, 0.18],
    ],
  },
  {
    z: -0.3,
    at: [
      [0.245, 0.38],
      [0.243, 0.27],
      [0.19, 0.15],
      [0, 0.13],
    ],
  },
  {
    z: -0.12,
    at: [
      [0.24, 0.36],
      [0.238, 0.25],
      [0.185, 0.125],
      [0, 0.11],
    ],
  },
  {
    z: 0.04,
    at: [
      [0.2, 0.33],
      [0.198, 0.24],
      [0.16, 0.13],
      [0, 0.12],
    ],
  },
  {
    z: 0.14,
    at: [
      [0.13, 0.28],
      [0.13, 0.22],
      [0.1, 0.16],
      [0, 0.15],
    ],
  },
];
const TANK: Section[] = [
  {
    z: -0.37,
    at: [
      [0, 0.95],
      [0.05, 0.948],
      [0.09, 0.93],
      [0.1, 0.9],
      [0.09, 0.885],
      [0, 0.88],
    ],
  },
  {
    z: -0.3,
    at: [
      [0, 1.0],
      [0.09, 0.995],
      [0.165, 0.968],
      [0.18, 0.88],
      [0.16, 0.81],
      [0, 0.79],
    ],
  },
  {
    z: -0.2,
    at: [
      [0, 1.028],
      [0.11, 1.022],
      [0.2, 0.99],
      [0.212, 0.88],
      [0.19, 0.79],
      [0, 0.77],
    ],
  },
  {
    z: -0.1,
    at: [
      [0, 1.02],
      [0.115, 1.014],
      [0.205, 0.978],
      [0.215, 0.88],
      [0.19, 0.8],
      [0, 0.77],
    ],
  },
  {
    z: -0.02,
    at: [
      [0, 0.98],
      [0.1, 0.975],
      [0.18, 0.94],
      [0.172, 0.86],
      [0.16, 0.81],
      [0, 0.78],
    ],
  },
  {
    z: 0.035,
    at: [
      [0, 0.91],
      [0.08, 0.906],
      [0.145, 0.882],
      [0.14, 0.835],
      [0.135, 0.805],
      [0, 0.795],
    ],
  },
  {
    z: 0.07,
    at: [
      [0, 0.865],
      [0.06, 0.863],
      [0.12, 0.85],
      [0.125, 0.825],
      [0.12, 0.81],
      [0, 0.805],
    ],
  },
];
/** Covers either side of the steering head, between the tank and the side panels. */
const AIRBOX: Section[] = [
  {
    z: -0.54,
    at: [
      [0.06, 0.855],
      [0.16, 0.865],
      [0.27, 0.925],
    ],
  },
  {
    z: -0.42,
    at: [
      [0.06, 0.86],
      [0.15, 0.87],
      [0.24, 0.912],
    ],
  },
  {
    z: -0.3,
    at: [
      [0.07, 0.865],
      [0.14, 0.875],
      [0.205, 0.885],
    ],
  },
];
const RIDER_SEAT: Section[] = [
  {
    z: 0.04,
    at: [
      [0, 0.86],
      [0.08, 0.858],
      [0.125, 0.845],
      [0.135, 0.81],
      [0.12, 0.78],
      [0, 0.78],
    ],
  },
  {
    z: 0.15,
    at: [
      [0, 0.842],
      [0.09, 0.844],
      [0.145, 0.835],
      [0.158, 0.8],
      [0.14, 0.77],
      [0, 0.77],
    ],
  },
  {
    z: 0.28,
    at: [
      [0, 0.845],
      [0.09, 0.847],
      [0.14, 0.838],
      [0.15, 0.8],
      [0.13, 0.775],
      [0, 0.775],
    ],
  },
  {
    z: 0.36,
    at: [
      [0, 0.86],
      [0.08, 0.862],
      [0.12, 0.85],
      [0.125, 0.815],
      [0.11, 0.79],
      [0, 0.79],
    ],
  },
  {
    z: 0.4,
    at: [
      [0, 0.9],
      [0.07, 0.9],
      [0.1, 0.885],
      [0.105, 0.85],
      [0.095, 0.82],
      [0, 0.82],
    ],
  },
];
const PILLION_SEAT: Section[] = [
  {
    z: 0.41,
    at: [
      [0, 0.93],
      [0.07, 0.93],
      [0.095, 0.92],
      [0.1, 0.9],
      [0.09, 0.88],
      [0, 0.88],
    ],
  },
  {
    z: 0.47,
    at: [
      [0, 0.957],
      [0.075, 0.956],
      [0.105, 0.944],
      [0.11, 0.915],
      [0.1, 0.89],
      [0, 0.89],
    ],
  },
  {
    z: 0.6,
    at: [
      [0, 0.962],
      [0.065, 0.961],
      [0.092, 0.95],
      [0.098, 0.925],
      [0.088, 0.9],
      [0, 0.9],
    ],
  },
  {
    z: 0.68,
    at: [
      [0, 0.96],
      [0.05, 0.96],
      [0.072, 0.952],
      [0.076, 0.93],
      [0.068, 0.91],
      [0, 0.91],
    ],
  },
];
/** The tail: top centre, round the side's sharp edge, down to the undertray. */
const TAIL: Section[] = [
  {
    z: 0.33,
    at: [
      [0, 0.86],
      [0.1, 0.862],
      [0.165, 0.85],
      [0.172, 0.79],
      [0.171, 0.776],
      [0.158, 0.73],
      [0.1, 0.71],
    ],
  },
  {
    z: 0.46,
    at: [
      [0, 0.905],
      [0.1, 0.908],
      [0.162, 0.9],
      [0.17, 0.835],
      [0.169, 0.82],
      [0.155, 0.76],
      [0.095, 0.735],
    ],
  },
  {
    z: 0.62,
    at: [
      [0, 0.925],
      [0.085, 0.928],
      [0.145, 0.928],
      [0.152, 0.875],
      [0.151, 0.861],
      [0.138, 0.8],
      [0.08, 0.775],
    ],
  },
  {
    z: 0.78,
    at: [
      [0, 0.955],
      [0.06, 0.958],
      [0.11, 0.958],
      [0.116, 0.918],
      [0.115, 0.906],
      [0.104, 0.86],
      [0.055, 0.84],
    ],
  },
  {
    z: 0.92,
    at: [
      [0, 0.985],
      [0.035, 0.987],
      [0.07, 0.985],
      [0.074, 0.958],
      [0.073, 0.949],
      [0.066, 0.918],
      [0.03, 0.905],
    ],
  },
  {
    z: 1.02,
    at: [
      [0, 1.0],
      [0.012, 1.0],
      [0.028, 0.998],
      [0.03, 0.986],
      [0.0295, 0.981],
      [0.026, 0.968],
      [0.012, 0.962],
    ],
  },
];
const SCREEN: Section[] = [
  {
    z: -0.88,
    at: [
      [0, 0.915],
      [0.06, 0.91],
      [0.115, 0.895],
    ],
  },
  {
    z: -0.76,
    at: [
      [0, 0.99],
      [0.08, 0.982],
      [0.15, 0.955],
    ],
  },
  {
    z: -0.64,
    at: [
      [0, 1.075],
      [0.09, 1.063],
      [0.175, 1.025],
    ],
  },
  {
    z: -0.56,
    at: [
      [0, 1.125],
      [0.095, 1.11],
      [0.18, 1.06],
    ],
  },
];

function bodywork(kit: Kit) {
  // The nose: lime above its sharp shoulder, black round the lamps below it.
  kit.add(
    'body',
    'paint',
    loft(slice(NOSE, 0, 3), { mirror: true, creases: [2], thickness: 0.004, along: 6, around: 4 }),
  );
  kit.add(
    'body',
    'black',
    loft(slice(NOSE, 3, 5), { mirror: true, creases: [1], thickness: 0.004, along: 6, around: 4 }),
  );
  // Side panels: lime and a white pinstripe over black.
  kit.add(
    'body',
    'paint',
    loft(slice(SIDE, 0, 2), { mirror: true, creases: [1], thickness: 0.004, along: 6, around: 5 }),
  );
  kit.add(
    'body',
    'white',
    loft(slice(SIDE, 2, 3), { mirror: true, thickness: 0.004, along: 6, around: 2 }),
  );
  kit.add(
    'body',
    'black',
    loft(slice(SIDE, 3, 5), { mirror: true, creases: [1], thickness: 0.004, along: 6, around: 4 }),
  );
  // Vents cut into the side panels: slanted black slats.
  for (const s of sides)
    for (let k = 0; k < 3; k++) {
      const z = -0.42 + k * 0.075,
        y = 0.76 - k * 0.035;
      kit.add(
        'body',
        'matte',
        block(0.014, 0.022, 0.15, 0, 0, 0, 0.006)
          .rotateX(0.5)
          .rotateY(s * -0.12)
          .translate(s * (0.343 - k * 0.028), y, z),
      );
    }
  kit.add(
    'body',
    'black',
    loft(BELLY, { mirror: true, creases: [2], thickness: 0.004, along: 6, around: 4 }),
  );
  kit.add('body', 'matte', loft(AIRBOX, { mirror: true, thickness: 0.004, along: 5, around: 3 }));
  // Fuel tank cover, with rubber knee pads on its flanks.
  kit.add(
    'body',
    'paint',
    loft(TANK, { mirror: true, creases: [2], caps: true, along: 6, around: 3 }),
  );
  for (const s of sides) {
    const pad = loft(
      [
        {
          z: -0.12,
          at: [
            [0.21, 0.95],
            [0.216, 0.89],
            [0.205, 0.83],
          ],
        },
        {
          z: -0.04,
          at: [
            [0.185, 0.93],
            [0.176, 0.87],
            [0.165, 0.825],
          ],
        },
        {
          z: 0.02,
          at: [
            [0.15, 0.89],
            [0.146, 0.85],
            [0.14, 0.815],
          ],
        },
      ],
      { thickness: 0.006, along: 5, around: 4 },
    ).translate(0.006, 0, 0);
    kit.add('body', 'matte', s < 0 ? mirrored(pad) : pad);
  }
  kit.add(
    'body',
    'alu',
    new THREE.CylinderGeometry(0.038, 0.04, 0.01, 24).rotateX(-0.25).translate(0, 1.05, -0.24),
  );
  kit.add('body', 'seat', loft(RIDER_SEAT, { mirror: true, caps: true, along: 6, around: 4 }));
  kit.add('body', 'seat', loft(PILLION_SEAT, { mirror: true, caps: true, along: 5, around: 4 }));
  // Tail: lime sides, white stripe, black undertray.
  kit.add(
    'body',
    'paint',
    loft(slice(TAIL, 0, 3), { mirror: true, creases: [2], thickness: 0.004, along: 6, around: 4 }),
  );
  kit.add(
    'body',
    'white',
    loft(slice(TAIL, 3, 4), { mirror: true, thickness: 0.004, along: 6, around: 2 }),
  );
  kit.add(
    'body',
    'black',
    loft(slice(TAIL, 4, 6), { mirror: true, creases: [1], thickness: 0.004, along: 6, around: 2 }),
  );
  kit.add(
    'body',
    'matte',
    loft(
      TAIL.map((s) => ({
        z: s.z,
        at: [s.at[6]!, [s.at[6]![0] * 0.5, s.at[6]![1] - 0.01], [0, s.at[6]![1] - 0.012]] as P2[],
      })),
      { mirror: true, along: 6, around: 2 },
    ),
  );
  // Tail light: a lens wrapped round the tip, and a brake light under it.
  kit.add(
    'body',
    'brake',
    loft(
      [
        {
          z: 0.95,
          at: [
            [0.06, 0.985],
            [0.068, 0.955],
            [0.06, 0.93],
          ],
        },
        {
          z: 1.025,
          at: [
            [0.024, 1.0],
            [0.03, 0.982],
            [0.026, 0.966],
          ],
        },
      ],
      { mirror: true, along: 4, around: 3 },
    ).translate(0, 0, 0.002),
    block(0.07, 0.025, 0.02, 0, 0.94, 1.02, 0.008),
  );
  // Windscreen.
  kit.add('body', 'glass', loft(SCREEN, { mirror: true, along: 6, around: 4 }));
  headlights(kit);
  cockpit(kit);
  mirrors(kit);
  plateHanger(kit);
}

function headlights(kit: Kit) {
  for (const s of sides) {
    // Angular lamps set into the black of the nose, looking ahead and a little out.
    const outward = v(s * 0.55, 0.25, -0.8).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(v(0, 0, -1), outward);
    const centre = v(s * 0.088, 0.815, -0.93);
    const eye = new THREE.Shape();
    const w = 0.095,
      h = 0.045;
    // A slanted, tapering lamp: low and narrow inboard, tall outboard.
    eye.moveTo(-w / 2, -h * 0.15);
    eye.lineTo(w / 2, -h / 2);
    eye.lineTo(w / 2 + 0.004, h / 2);
    eye.lineTo(-w / 2 + 0.01, h * 0.2);
    eye.lineTo(-w / 2, -h * 0.15);
    const lens = new THREE.ExtrudeGeometry(eye, {
      depth: 0.012,
      bevelEnabled: true,
      bevelSize: 0.003,
      bevelThickness: 0.003,
      bevelSegments: 1,
    }).translate(0, 0, -0.012);
    if (s < 0) lens.scale(-1, 1, 1);
    const lensGeo = lens
      .clone()
      .applyQuaternion(q)
      .translate(centre.x + outward.x * 0.004, centre.y, centre.z + outward.z * 0.004);
    kit.add('body', 'lamp', s < 0 ? flipWinding(lensGeo) : lensGeo);
    const bezel = lens
      .clone()
      .scale(1.18, 1.35, 1.6)
      .applyQuaternion(q)
      .translate(centre.x - outward.x * 0.006, centre.y - 0.002, centre.z - outward.z * 0.006);
    kit.add('body', 'black', s < 0 ? flipWinding(bezel) : bezel);
    // The running-light strip above each lamp.
    const strip = block(0.1, 0.006, 0.008, 0, 0, 0, 0.002)
      .rotateZ(s * 0.32)
      .applyQuaternion(q)
      .translate(centre.x + s * 0.004, centre.y + 0.036, centre.z + 0.004);
    kit.add('body', 'lamp', strip);
  }
  // The ram-air intake under the nose's tip, between the lamps.
  kit.add('body', 'matte', block(0.08, 0.04, 0.05, 0, 0.758, -0.96, 0.014));
  for (let k = 0; k < 4; k++)
    kit.add('body', 'frame', box(0.07, 0.003, 0.01, 0, 0.744 + k * 0.01, -0.984));
  // The inner fairing behind the lamps, so nothing shows through from the rider's seat.
  const back = NOSE[NOSE.length - 1]!;
  const inner = new THREE.Shape();
  inner.moveTo(0, back.at[0]![1] - 0.01);
  for (const [x, y] of back.at.slice(1)) inner.lineTo(x - 0.01, y);
  inner.lineTo(0.12, back.at[back.at.length - 1]![1] + 0.04);
  inner.lineTo(0, 0.62);
  const half = new THREE.ShapeGeometry(inner, 4).translate(0, 0, -0.528);
  kit.add('body', 'matte', half, flipWinding(half.clone().scale(-1, 1, 1)));
}
/** Reverse each triangle (after mirroring, or to face the other way). */
function flipWinding(g: THREE.BufferGeometry) {
  const geometry = g.index
    ? g
    : g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
  const index = geometry.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  return geometry;
}
function cockpit(kit: Kit) {
  // The colour display, in a hood behind the screen, tilted toward the rider.
  const tilt = -0.95;
  kit.add(
    'body',
    'matte',
    block(0.18, 0.12, 0.045, 0, 0, 0, 0.012).rotateX(tilt).translate(0, 0.985, -0.545),
  );
  kit.add(
    'body',
    'screen',
    new THREE.PlaneGeometry(0.15, 0.088)
      .rotateX(tilt)
      .translate(0, 0.985, -0.545)
      .translate(0, 0.0185, 0.013),
  );
  // Mounting struts and the stem from the frame.
  kit.add('body', 'frame', rod(v(0, 0.84, -0.48), v(0, 0.93, -0.56), 0.012, 0.012, 8));
}
function mirrors(kit: Kit) {
  for (const s of sides) {
    const foot = v(s * 0.28, 0.935, -0.66),
      head = v(s * 0.355, 0.985, -0.63);
    kit.add('body', 'black', rod(foot, head, 0.011, 0.008, 10));
    const housing = block(0.13, 0.06, 0.05, 0, 0, 0, 0.022)
      .rotateY(s * 0.12)
      .translate(head.x + s * 0.035, head.y + 0.015, head.z + 0.01);
    kit.add('body', 'black', housing);
    kit.add(
      'body',
      'chrome',
      new THREE.PlaneGeometry(0.112, 0.045)
        .rotateY(s * 0.12)
        .translate(head.x + s * 0.035, head.y + 0.015, head.z + 0.0365),
    );
    kit.add(
      'body',
      'amber',
      block(0.07, 0.008, 0.006, 0, 0, 0, 0.002)
        .rotateY(s * 0.12)
        .translate(head.x + s * 0.045, head.y + 0.005, head.z - 0.016),
    );
  }
}
function plateHanger(kit: Kit) {
  // From under the tail, down and back to the plate, with the indicators on stalks.
  kit.add(
    'body',
    'matte',
    sweep(
      [v(0, 0.8, 0.74), v(0, 0.76, 0.82), v(0, 0.69, 0.88), v(0, 0.63, 0.915)],
      roundedRect(0.1, 0.012, 0.004, 2),
      { side: v(1, 0, 0), segments: 16, caps: true },
    ),
  );
  kit.add('body', 'matte', block(0.2, 0.13, 0.01, 0, 0.565, 0.925, 0.006).rotateX(0));
  kit.add('body', 'plate', new THREE.PlaneGeometry(0.19, 0.095).translate(0, 0.565, 0.931));
  kit.add('body', 'amber', box(0.06, 0.012, 0.008, 0, 0.638, 0.918));
  for (const s of sides) {
    kit.add('body', 'matte', rod(v(s * 0.04, 0.68, 0.89), v(s * 0.1, 0.685, 0.9), 0.006, 0.006, 8));
    kit.add('body', 'amber', block(0.05, 0.02, 0.022, s * 0.12, 0.685, 0.9, 0.008));
  }
}

// ----- the side stand ------------------------------------------------------------------

/** The stand's pivot under the left footpeg; the leg hangs along its local −y. */
const STAND_PIVOT = v(-0.15, 0.3, 0.12);
function stand(kit: Kit) {
  kit.add('stand', 'frame', rod(v(0, 0, 0), v(0, -0.32, 0), 0.012, 0.011, 10));
  kit.add('stand', 'frame', block(0.05, 0.012, 0.035, 0, -0.33, 0, 0.004));
  kit.add('stand', 'alu', axle(0.014, -0.015, 0.015, 0, 0, 12));
}

// ----- assembly ------------------------------------------------------------------------

let built: THREE.Group | null = null;
/**
 * The bike's model, built once and shared: clone it per bike (Vehicle.useModel does). The
 * scene's one child carries what the game reads: wheel radius, size and the roof point.
 */
export function sportBikeModel() {
  if (built) return built;
  const kit = new Kit();
  wheel(kit, 'front', FRONT_RADIUS, 0.12, 0.09, 0.15);
  for (const s of sides) disc(kit, 'front', s * 0.064, 0.165, 0.118, 7);
  wheel(kit, 'rear', REAR_RADIUS, 0.19, 0.15, 0.16);
  disc(kit, 'rear', 0.088, 0.11, 0.075, 5);
  sprocket(kit, -0.125);
  frontEnd(kit);
  frame(kit);
  engine(kit);
  exhaust(kit);
  swingarm(kit);
  chain(kit);
  bodywork(kit);
  stand(kit);

  const model = new THREE.Group();
  model.name = 'SPORT_BIKE';
  model.add(...kit.meshes('body'));
  const steerFrame = new THREE.Group();
  steerFrame.name = 'STEERING_AXIS';
  steerFrame.position.copy(HEAD);
  steerFrame.rotation.x = RAKE;
  const steer = new THREE.Group();
  steer.name = 'STEERING';
  steer.add(...kit.meshes('steer'));
  steerFrame.add(steer);
  model.add(steerFrame);
  const front = new THREE.Group();
  front.name = 'WHEEL_F';
  front.position.copy(AXLE);
  front.add(...kit.meshes('front'));
  steer.add(front);
  const rear = new THREE.Group();
  rear.name = 'WHEEL_R';
  rear.position.copy(REAR_AXLE);
  rear.add(...kit.meshes('rear'));
  model.add(rear);
  const standPivot = new THREE.Group();
  standPivot.name = 'STAND';
  standPivot.position.copy(STAND_PIVOT);
  standPivot.add(...kit.meshes('stand'));
  model.add(standPivot);
  // Where riders sit, hold on and put their feet (see Seats.ts).
  const mark = (name: string, p: THREE.Vector3, parent: THREE.Object3D = model) => {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.copy(p);
    parent.add(o);
  };
  for (const s of sides) {
    const side = s < 0 ? 'L' : 'R';
    mark(`GRIP_${side}`, bar(s).grip, steer);
    mark(`PEG_${side}`, v(s * 0.2, 0.425, 0.235));
    mark(`PILLION_PEG_${side}`, v(s * 0.19, 0.545, 0.5));
    mark(`HOLD_${side}`, v(s * 0.135, 1.02, 0.22));
    mark(`FOOT_${side}`, v(s * 0.36, 0.06, 0.12));
  }
  mark('SEAT_RIDER', v(0, 0.92, 0.17));
  mark('SEAT_PILLION', v(0, 1.03, 0.52));
  // The eyes of a rider tucked in behind the screen, and of a pillion leaning in behind.
  mark('EYE_RIDER', v(0, 1.41, -0.25));
  mark('EYE_PILLION', v(0, 1.64, 0.15));
  const scene = new THREE.Group();
  scene.add(model);
  model.userData = { wheelRadius: REAR_RADIUS, size: [0.76, 1.13, 2.09], roof: [0, 1.13, -0.56] };
  built = scene;
  return scene;
}

// ----- the rig: what moves ---------------------------------------------------------------

export interface BikeState {
  speed: number;
  steering: number;
  angle: number;
  parked: boolean;
  controlled: boolean;
  coasting: boolean;
  braking: boolean;
}

const pivotFix = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);

/** What the dash shows: speed, gear and revs. */
export interface DashReading {
  gear: number;
  rpm: number;
}
const DASH_REDLINE = 14000;
/** The colour display: a sweep of revs over the top, the speed big, the gear beside it. */
class Display {
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;
  readonly material: THREE.MeshStandardMaterial;
  private shown = '';
  private timer = 0;
  constructor(source: THREE.MeshStandardMaterial) {
    this.canvas.width = 256;
    this.canvas.height = 150;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = source.clone();
    this.material.color.setHex(0xffffff);
    this.material.map = this.texture;
    this.material.emissive.setHex(0xffffff);
    this.material.emissiveMap = this.texture;
    this.material.emissiveIntensity = 0.9;
  }
  draw(dt: number, speed: number, reading: DashReading, lit: boolean) {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.12;
    const kmh = Math.round(Math.abs(speed) * 3.6);
    const rpm = Math.round(reading.rpm / 100) * 100;
    const key = lit ? `${kmh}|${reading.gear}|${rpm}` : 'off';
    if (key === this.shown) return;
    this.shown = key;
    const g = this.canvas.getContext('2d')!;
    const { width: w, height: h } = this.canvas;
    g.fillStyle = '#05080a';
    g.fillRect(0, 0, w, h);
    if (lit) {
      // The rev sweep: ticks every thousand, the band past twelve in red.
      const left = 14,
        right = w - 14,
        top = 14,
        bar = 26;
      const at = (r: number) => left + ((right - left) * r) / DASH_REDLINE;
      g.fillStyle = '#16232a';
      g.fillRect(left, top, right - left, bar);
      const fill = Math.min(reading.rpm, DASH_REDLINE);
      const gradient = g.createLinearGradient(left, 0, right, 0);
      gradient.addColorStop(0, '#2fd4ff');
      gradient.addColorStop(0.72, '#bdf27a');
      gradient.addColorStop(0.86, '#ffb02e');
      gradient.addColorStop(1, '#ff3b2f');
      g.fillStyle = gradient;
      g.fillRect(left, top, at(fill) - left, bar);
      g.fillStyle = 'rgba(255, 59, 47, 0.35)';
      g.fillRect(at(12000), top + bar + 3, right - at(12000), 4);
      g.fillStyle = '#9fb2bb';
      g.font = 'bold 11px sans-serif';
      g.textAlign = 'center';
      for (let k = 0; k <= 14; k += 2) {
        g.fillRect(at(k * 1000) - 0.5, top + bar, 1, 5);
        g.fillText(String(k), at(k * 1000), top + bar + 17);
      }
      // Shift now: the whole top edge flashes.
      if (reading.rpm > 12800) {
        g.fillStyle = '#ff3b2f';
        g.fillRect(0, 0, w, 6);
      }
      g.textAlign = 'right';
      g.fillStyle = '#f2fbff';
      g.font = 'bold 58px sans-serif';
      g.fillText(String(kmh), 170, 124);
      g.font = 'bold 13px sans-serif';
      g.fillStyle = '#8aa1ab';
      g.fillText('km/h', 170, 142);
      g.strokeStyle = '#bdf27a';
      g.lineWidth = 2;
      g.strokeRect(188, 70, 52, 62);
      g.fillStyle = '#bdf27a';
      g.textAlign = 'center';
      g.font = 'bold 46px sans-serif';
      g.fillText(kmh < 1 && reading.rpm < 1600 ? 'N' : String(reading.gear), 214, 121);
    }
    this.texture.needsUpdate = true;
  }
}
/**
 * A bike's moving parts: the steering and both wheels, the side stand, the lean into
 * corners (from how fast it is actually turning, so other players' bikes lean too), the
 * front lifting under hard acceleration, the brake light, and falling over when nobody
 * is riding it while it still moves.
 */
export class BikeRig {
  readonly steer: THREE.Object3D;
  readonly front: THREE.Object3D;
  readonly rear: THREE.Object3D;
  readonly stand: THREE.Object3D;
  readonly brake: THREE.MeshStandardMaterial;
  readonly dash: THREE.Mesh | null;
  private readonly marks = new Map<string, THREE.Object3D>();
  lean = 0;
  pitch = 0;
  /** 0 standing, 1 lying on its side. */
  fallen = 0;
  private fallSide = 1;
  private turnRate = 0;
  private lastAngle: number | null = null;
  private lastSpeed = 0;
  private accel = 0;
  private standDown = 1;
  private bars = 0.5;
  constructor(
    model: THREE.Object3D,
    private readonly body: THREE.Object3D,
  ) {
    const find = (name: string) => model.getObjectByName(name)!;
    this.steer = find('STEERING');
    this.front = find('WHEEL_F');
    this.rear = find('WHEEL_R');
    this.stand = find('STAND');
    model.traverse((o) => {
      if (/^(GRIP|PEG|PILLION_PEG|HOLD|FOOT|SEAT|EYE)_/.test(o.name)) this.marks.set(o.name, o);
    });
    // Each bike's own brake light, so one braking does not light up every bike.
    let brake: THREE.MeshStandardMaterial | null = null;
    let dash: THREE.Mesh | null = null;
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const material = o.material as THREE.MeshStandardMaterial;
      if (material.name === 'brake') o.material = brake ??= material.clone();
      if (o.name === 'DASH') dash = o;
    });
    this.brake = brake!;
    this.dash = dash;
  }
  private display: Display | null = null;
  /**
   * Keep the dash up to date while someone rides (`reading`), dark otherwise. Each bike
   * gets its own display the first time it is ridden.
   */
  dashboard(speed: number, reading: DashReading | null, dt: number, lit: boolean) {
    if (!this.dash || typeof document === 'undefined') return;
    if (lit && reading && !this.display) {
      this.display = new Display(this.dash.material as THREE.MeshStandardMaterial);
      this.dash.material = this.display.material;
    }
    this.display?.draw(dt, speed, reading ?? { gear: 1, rpm: 0 }, lit && !!reading);
  }
  /** A marker's position in the body's frame (fixed points: seats, pegs, eyes). */
  point(name: string, target: THREE.Vector3) {
    const o = this.marks.get(name);
    return o ? target.copy(o.position) : target.set(0, 0, 0);
  }
  /** A marker's position in the world, as it is now (grips turn with the bars). */
  world(name: string, target: THREE.Vector3) {
    const o = this.marks.get(name);
    if (!o) return target.set(0, 0, 0);
    o.updateWorldMatrix(true, false);
    return target.setFromMatrixPosition(o.matrixWorld);
  }
  update(dt: number, s: BikeState) {
    if (dt <= 0) return;
    // How fast it is really turning, whoever is moving it.
    if (this.lastAngle !== null) {
      let turn = s.angle - this.lastAngle;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      this.turnRate += (turn / dt - this.turnRate) * Math.min(1, dt * 6);
    }
    this.lastAngle = s.angle;
    this.accel += ((s.speed - this.lastSpeed) / dt - this.accel) * Math.min(1, dt * 5);
    this.lastSpeed = s.speed;
    const ease = (from: number, to: number, rate: number) =>
      from + (to - from) * (1 - Math.exp(-rate * dt));
    // Wheels: the rear by its own radius, the front by its own.
    this.rear.rotation.x -= (s.speed * dt) / REAR_RADIUS;
    this.front.rotation.x -= (s.speed * dt) / FRONT_RADIUS;
    const ridden = s.controlled || (!s.parked && !s.coasting);
    // Nobody aboard and still rolling (as another player's game sees it too, parked but
    // moving): it goes over and slides on its side.
    const loose = !s.controlled && (s.coasting || (s.parked && Math.abs(s.speed) > 1.5));
    if (loose && this.fallen < 0.02) this.fallSide = this.lean >= 0 ? 1 : -1;
    const falling = loose || (this.fallen > 0.5 && !ridden);
    // Only the rider's own game knows the brakes; elsewhere, hard slowing means braking.
    const braking = s.braking || (this.accel < -7 && s.speed > 2);
    this.fallen = ease(this.fallen, falling ? 1 : 0, falling ? 3.2 : 2.2);
    // The lean that balances the turn: tan(lean) = v·ω / g.
    const balance = Math.atan((s.speed * this.turnRate) / 9.81);
    const parked = s.parked && !s.controlled && !loose;
    const upright = ridden ? Math.max(-0.95, Math.min(0.95, balance)) : parked ? 0.14 : 0;
    this.lean = ease(this.lean, upright, ridden ? 8 : 4);
    const lean = this.lean * (1 - this.fallen) + this.fallSide * 1.38 * this.fallen;
    // Pitch: the front lifts under hard acceleration and dives under hard braking.
    const lift =
      ridden && s.speed > 0 && s.speed < 30
        ? Math.max(0, Math.min(1, (this.accel - 14) / 12)) * 0.2
        : 0;
    const dive = ridden && braking && s.speed > 3 ? -0.035 : 0;
    this.pitch = ease(this.pitch, lift || dive, lift ? 3 : 6);
    this.body.rotation.set(this.pitch * (1 - this.fallen), 0, lean, 'XYZ');
    // Pitch about the tyre that stays down: rear for a wheelie, front for a dive.
    pivotFix.set(0, 0, this.pitch >= 0 ? REAR_AXLE.z : FRONT_AXLE.z);
    const before = pivotFix.z;
    pivotFix.applyAxisAngle(X_AXIS, this.pitch * (1 - this.fallen));
    this.body.position.set(0, -pivotFix.y + this.fallen * 0.21, before - pivotFix.z);
    // The bars: full lock when parked, a little at speed.
    const bars =
      parked || this.fallen > 0.5 ? 0.5 : (s.steering * 0.52) / (1 + Math.abs(s.speed) * 0.12);
    this.bars = ease(this.bars, bars, 10);
    this.steer.rotation.y = this.bars;
    // The stand swings down once it is parked and nobody is on it.
    this.standDown = ease(this.standDown, parked && this.fallen < 0.1 ? 1 : 0, 6);
    this.stand.quaternion.slerpQuaternions(STAND_UP, STAND_DOWN, this.standDown);
    this.brake.emissiveIntensity = ridden && braking ? 4.5 : ridden ? 1.1 : 0.4;
  }
}
/** The stand folded back along the swingarm, and down at the ground. */
const STAND_UP = new THREE.Quaternion().setFromUnitVectors(
  v(0, -1, 0),
  v(-0.08, -0.2, 0.976).normalize(),
);
const STAND_DOWN = new THREE.Quaternion().setFromUnitVectors(
  v(0, -1, 0),
  v(-0.56, -0.815, -0.153).normalize(),
);

export const BIKE_GEOMETRY = { FRONT_AXLE, REAR_AXLE, HEAD, RAKE } as const;
