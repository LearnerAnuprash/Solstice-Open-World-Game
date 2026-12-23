import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { circle, loft, plate, rod, spun, sweep, type P2 } from './SportBikeShapes.js';
import { blurTexture, curveThrough, drawn, HALF, Hull, ModelKit, stations } from './ModelKit.js';

/**
 * The Hargrove Osprey, a light utility helicopter modelled in code: a glazed nose, two
 * seats up front with a full set of controls, an open cabin behind them with a bench for
 * two, turbine cowling, a four-bladed rotor on its mast, tail rotor and skids. The nose
 * points along −z, the skids stand on y = 0 and the mast is over the origin.
 */
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sides = [-1, 1] as const;
/** The rotor head's height and the blades' reach. */
export const ROTOR = { y: 3.08, radius: 5.1 } as const;
const TAIL = { x: 0.26, y: 2.42, z: 6.02, radius: 0.86 } as const;

/** Windows and openings: from and to along z, and from and to round the hull (see Hull). */
const WINDSHIELD = [-2.86, -1.62, 0.6, 11] as const,
  CHIN = [-2.72, -2.02, 14, 20] as const,
  EYEBROW = [-1.42, -0.62, 1.5, 5] as const,
  FRONT = [-1.46, -0.56, 6, 12] as const,
  DOORWAY = [-0.34, 0.92, 6, 19] as const,
  REAR = [1.06, 1.5, 7, 11] as const;
type Patch = readonly [number, number, number, number];
const GLAZED: readonly Patch[] = [WINDSHIELD, CHIN, EYEBROW, FRONT, REAR];
const inside = ([z0, z1, k0, k1]: Patch, z: number, k: number) =>
  z > z0 && z < z1 && Math.abs(k) > k0 && Math.abs(k) < k1;

function hull() {
  return new Hull({
    width: curveThrough([
      [-3.16, 0.04],
      [-3.06, 0.27],
      [-2.75, 0.52],
      [-2.2, 0.73],
      [-1.6, 0.84],
      [-0.8, 0.88],
      [0.7, 0.88],
      [1.4, 0.76],
      [2.1, 0.45],
      [2.8, 0.28],
      [6.15, 0.13],
    ]),
    top: curveThrough([
      [-3.16, 1.2],
      [-3.06, 1.34],
      [-2.75, 1.55],
      [-2.2, 1.9],
      [-1.6, 2.19],
      [-0.8, 2.32],
      [0.7, 2.32],
      [1.4, 2.27],
      [2.1, 2.16],
      [2.8, 2.08],
      [6.15, 2.12],
    ]),
    bottom: curveThrough([
      [-3.16, 1.1],
      [-3.06, 0.95],
      [-2.75, 0.78],
      [-2.2, 0.64],
      [-1.6, 0.58],
      [-0.8, 0.56],
      [0.7, 0.57],
      [1.4, 0.76],
      [2.1, 1.22],
      [2.8, 1.5],
      [6.15, 1.84],
    ]),
    waist: curveThrough([
      [-3.16, 1.15],
      [-2.75, 1.14],
      [-1.6, 1.28],
      [0.7, 1.34],
      [2.1, 1.68],
      [2.8, 1.8],
      [6.15, 1.98],
    ]),
    square: curveThrough([
      [-3.16, 2],
      [-2.2, 2.2],
      [-0.8, 2.8],
      [0.7, 2.8],
      [2.1, 2.2],
      [6.15, 2],
    ]),
  });
}

function makeMaterials() {
  const lamp = (color: number, strength: number) =>
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: strength });
  const lettering = drawn(512, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.font = 'bold 50px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('BAY CITY AIR  SB-407', w / 2, h / 2 + 2, w - 12);
  });
  return {
    paint: new THREE.MeshPhysicalMaterial({
      name: 'paint',
      color: 0xffffff,
      metalness: 0.35,
      roughness: 0.28,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
    }),
    accent: new THREE.MeshPhysicalMaterial({
      color: 0x20262d,
      metalness: 0.4,
      roughness: 0.34,
      clearcoat: 0.8,
      clearcoatRoughness: 0.2,
    }),
    white: new THREE.MeshPhysicalMaterial({
      color: 0xf1f2ee,
      metalness: 0.05,
      roughness: 0.3,
      clearcoat: 0.8,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      name: 'glass',
      color: 0x18242c,
      roughness: 0.05,
      metalness: 0.2,
      transparent: true,
      opacity: 0.34,
      clearcoat: 1,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    trim: new THREE.MeshStandardMaterial({ color: 0x2b2f34, roughness: 0.85, metalness: 0.1 }),
    lining: new THREE.MeshStandardMaterial({ color: 0x5b6066, roughness: 0.95 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x101215, roughness: 0.9 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8d949a, roughness: 0.34, metalness: 0.9 }),
    burnt: new THREE.MeshStandardMaterial({ color: 0x5b4a3e, roughness: 0.45, metalness: 0.85 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x3a3228, roughness: 0.88 }),
    belt: new THREE.MeshStandardMaterial({ color: 0xb3372a, roughness: 0.7 }),
    blade: new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.55, metalness: 0.3 }),
    tip: new THREE.MeshStandardMaterial({ color: 0xf0c22e, roughness: 0.5 }),
    red: lamp(0xff2a22, 3),
    green: lamp(0x20ff5a, 2.4),
    clear: lamp(0xfff4dd, 2.6),
    letters: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: lettering,
      transparent: true,
      // Without a page to draw letters on, nothing rather than a white bar.
      opacity: lettering ? 1 : 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      roughness: 0.5,
    }),
    screen: new THREE.MeshStandardMaterial({
      color: 0x0a0d10,
      roughness: 0.35,
      emissive: 0x000000,
    }),
    blur: new THREE.MeshBasicMaterial({
      map: blurTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };
}
type Material = keyof ReturnType<typeof makeMaterials>;
type Kit = ModelKit<Material>;

const block = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.03) =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).translate(x, y, z);
const tube = (points: THREE.Vector3[], r: number, segments = 24, sides = 8) =>
  sweep(points, circle(r, sides), { segments, caps: true });

/** The shell: painted skin with its windows and doorways, lining, seals and lettering. */
function fuselage(kit: Kit) {
  const body = hull();
  const all = [...GLAZED, DOORWAY];
  const zs = stations(
    -3.16,
    2.8,
    0.13,
    all.flatMap((p) => [p[0], p[1]]),
  ).concat(stations(2.8, 6.15, 0.4).slice(1));
  const round = [...new Set([0, 0.6, 1.5, ...Array.from({ length: HALF + 1 }, (_, i) => i)])].sort(
    (a, b) => a - b,
  );
  const ks = [
    ...round
      .slice(1)
      .reverse()
      .map((k) => -k),
    ...round,
  ];
  const solid = (z: number, k: number) => !all.some((p) => inside(p, z, k));
  // Two-tone: the color above, a white line at the waist and dark underneath.
  const band = (k: number) => (Math.abs(k) < 12 ? 'paint' : Math.abs(k) < 13 ? 'white' : 'accent');
  for (const tone of ['paint', 'white', 'accent'] as const)
    kit.add(
      'body',
      tone,
      body.skin(zs, ks, (z, k) => solid(z, k) && band(k) === tone),
    );
  const cabin = zs.filter((z) => z >= -2.87 && z <= 1.5);
  kit.add('body', 'lining', body.skin(cabin, ks, solid, -0.035, true));
  for (const [z0, z1, k0, k1] of GLAZED)
    for (const s of sides) {
      const arc = Array.from({ length: 9 }, (_, i) => s * (k0 + ((k1 - k0) * i) / 8));
      if (s < 0) arc.reverse();
      kit.add('body', 'glass', body.skin(stations(z0, z1, 0.12), arc, undefined, -0.006));
      kit.add(
        'body',
        'rubber',
        tube(body.outline(z0, z1, s * k0, s * k1, 0.002, 0.02), 0.016, 60, 5),
      );
    }
  for (const s of sides) {
    const [z0, z1, k0, k1] = DOORWAY;
    kit.add('body', 'trim', tube(body.outline(z0, z1, s * k0, s * k1, -0.016, 0.02), 0.03, 70, 6));
    // The front door's shut line, its handle and hinges, and the rail the rear door ran on.
    kit.add(
      'body',
      'rubber',
      tube(body.outline(-1.56, -0.46, s * 5.4, s * 19, 0, 0.06), 0.006, 60, 4),
    );
    const handle = body.point(-0.62, s * 13.6);
    kit.add('body', 'metal', block(0.035, 0.035, 0.16, handle.x + s * 0.02, handle.y, handle.z));
    for (const k of [7, 17]) {
      const hinge = body.point(-1.57, s * k);
      kit.add('body', 'metal', block(0.04, 0.08, 0.07, hinge.x, hinge.y, hinge.z));
    }
    const rail = [0.95, 1.2, 1.5, 1.8].map((z) => body.point(z, s * 13.2).add(v(s * 0.015, 0, 0)));
    kit.add('body', 'metal', tube(rail, 0.014, 10, 5));
    // Lettering along the boom, reading forward on both sides.
    const along = stations(2.75, 4.65, 0.3),
      arc = [9, 10, 11, 12, 13, 14].map((k) => s * k);
    const text = body.skin(along, s > 0 ? arc : [...arc].reverse(), undefined, 0.006);
    const uv = text.getAttribute('uv');
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, s > 0 ? 1 - uv.getX(i) : uv.getX(i), s > 0 ? uv.getY(i) : 1 - uv.getY(i));
    kit.add('body', 'letters', text);
  }
  // Steps, tie-down rings, the belly's landing light and the pitot tube on the nose.
  kit.add(
    'body',
    'metal',
    spun(
      [
        [0, 0],
        [0.09, 0],
        [0.1, 0.05],
        [0.085, 0.09],
        [0, 0.09],
      ],
      16,
    )
      .rotateZ(-Math.PI / 2)
      .translate(0, 0.62, -2.05),
  );
  kit.add(
    'body',
    'clear',
    new THREE.SphereGeometry(0.075, 12, 8).scale(1, 0.35, 1).translate(0, 0.55, -2.05),
  );
  kit.add(
    'body',
    'metal',
    tube([v(0.12, 0.93, -3.0), v(0.12, 0.88, -3.14), v(0.12, 0.88, -3.42)], 0.011, 10, 6),
  );
  // The wire cutter over the windshield.
  kit.add(
    'body',
    'accent',
    plate(
      new THREE.Shape(
        [
          [-1.9, 2.05],
          [-1.62, 2.18],
          [-1.62, 2.44],
          [-1.68, 2.44],
        ].map(([a, b]) => new THREE.Vector2(a, b)),
      ),
      0.02,
    ),
  );
}

/** Everything over and behind the cabin: turbine, exhausts, mast fairing, fin and tail. */
function powerplant(kit: Kit) {
  const cowl = new Hull({
    width: curveThrough([
      [-1.15, 0.1],
      [-0.95, 0.28],
      [-0.4, 0.42],
      [0.9, 0.43],
      [1.8, 0.3],
      [2.5, 0.1],
    ]),
    top: curveThrough([
      [-1.15, 2.34],
      [-0.95, 2.44],
      [-0.4, 2.7],
      [0.5, 2.8],
      [1.4, 2.66],
      [2.5, 2.22],
    ]),
    bottom: () => 2.05,
    waist: curveThrough([
      [-1.15, 2.28],
      [-0.4, 2.38],
      [1.4, 2.36],
      [2.5, 2.14],
    ]),
    square: () => 2.6,
  });
  const ks = Array.from({ length: 33 }, (_, i) => i - 16);
  kit.add('body', 'paint', cowl.skin(stations(-1.15, 2.5, 0.14), ks));
  for (const s of sides) {
    // Intake grilles, cooling louvres and an exhaust each side.
    kit.add(
      'body',
      'rubber',
      cowl.skin(
        stations(-0.62, -0.22, 0.1),
        s > 0 ? [7, 8, 9, 10, 11] : [-11, -10, -9, -8, -7],
        undefined,
        0.006,
      ),
    );
    kit.add(
      'body',
      'metal',
      tube(cowl.outline(-0.62, -0.22, s * 7, s * 11, 0.008, 0.2), 0.012, 36, 5),
    );
    for (let i = 0; i < 6; i++) {
      const z = 0.35 + i * 0.11,
        p = cowl.point(z, s * 9);
      kit.add('body', 'trim', block(0.02, 0.17, 0.045, p.x + s * 0.004, p.y - 0.02, z, 0.008));
    }
    const pipe = [v(s * 0.3, 2.42, 1.35), v(s * 0.44, 2.5, 1.58), v(s * 0.56, 2.56, 1.92)];
    kit.add('body', 'burnt', sweep(pipe, circle(0.11, 14), { segments: 12, closed: true }));
    kit.add(
      'body',
      'rubber',
      new THREE.CircleGeometry(0.1, 14)
        .translate(0, 0, 0)
        .rotateY(0)
        .applyMatrix4(new THREE.Matrix4().makeTranslation(s * 0.52, 2.545, 1.83)),
    );
    // Hatch lines over the gearbox.
    kit.add(
      'body',
      'rubber',
      tube(cowl.outline(0.2, 1.15, s * 3, s * 12, 0.002, 0.05), 0.005, 50, 4),
    );
  }
  // The mast's fairing, the mast, the swashplate and its links.
  kit.add('body', 'accent', new THREE.CylinderGeometry(0.17, 0.3, 0.2, 20).translate(0, 2.82, 0));
  kit.add(
    'body',
    'metal',
    new THREE.CylinderGeometry(0.055, 0.055, 0.42, 14).translate(0, 2.96, 0),
  );
  kit.add(
    'body',
    'metal',
    new THREE.CylinderGeometry(0.17, 0.17, 0.035, 20).translate(0, 2.945, 0),
  );
  // The fin, swept back, its lower half and the bumper that keeps the tail off the ground.
  const fin = new THREE.Shape();
  fin.moveTo(5.35, 2.0);
  fin.lineTo(5.98, 3.32);
  fin.quadraticCurveTo(6.06, 3.42, 6.2, 3.42);
  fin.lineTo(6.44, 3.42);
  fin.lineTo(6.24, 2.1);
  fin.lineTo(6.36, 1.24);
  fin.lineTo(6.1, 1.24);
  fin.lineTo(5.6, 1.86);
  fin.closePath();
  kit.add('body', 'paint', plate(fin, 0.07, 0.02));
  const flash = new THREE.Shape();
  flash.moveTo(5.8, 2.86);
  flash.lineTo(5.94, 3.14);
  flash.lineTo(6.37, 3.14);
  flash.lineTo(6.33, 2.86);
  flash.closePath();
  kit.add('body', 'white', plate(flash, 0.118));
  kit.add('body', 'metal', tube([v(0, 1.3, 6.1), v(0, 1.08, 6.3), v(0, 1.02, 6.55)], 0.018, 10, 6));
  // The stabiliser, with plates on its tips.
  const foil: P2[] = [
    [-0.21, 0],
    [-0.15, 0.032],
    [0, 0.036],
    [0.21, 0],
    [0, -0.03],
    [-0.15, -0.028],
  ];
  kit.add(
    'body',
    'paint',
    loft(
      [
        { z: -1.2, at: foil },
        { z: 0, at: foil },
        { z: 1.2, at: foil },
      ].map((s) => ({ z: s.z, at: [...s.at, s.at[0]!] })),
      { along: 2, around: 2, creases: [0, 3, 6], caps: true },
    )
      .rotateY(-Math.PI / 2)
      .translate(0, 1.98, 4.75),
  );
  for (const s of sides) {
    const end = new THREE.Shape(
      [
        [4.5, 1.8],
        [4.62, 2.26],
        [4.98, 2.26],
        [5.06, 1.8],
      ].map(([a, b]) => new THREE.Vector2(a, b)),
    );
    kit.add('body', 'accent', plate(end, 0.03, 0.006).translate(s * 1.2, 0, 0));
    kit.add(
      'body',
      s < 0 ? 'red' : 'green',
      new THREE.SphereGeometry(0.035, 10, 8).scale(1, 1, 1.8).translate(s * 1.235, 2.03, 4.72),
    );
  }
  kit.add(
    'body',
    'metal',
    rod(v(0.02, TAIL.y, TAIL.z), v(TAIL.x + 0.02, TAIL.y, TAIL.z), 0.055, 0.04, 12),
  );
  // Aerials: a blade on the belly, a whip on the boom, a dome on the roof.
  kit.add(
    'body',
    'trim',
    plate(
      new THREE.Shape(
        [
          [0.95, 0.66],
          [1.06, 0.42],
          [1.16, 0.42],
          [1.2, 0.72],
        ].map(([a, b]) => new THREE.Vector2(a, b)),
      ),
      0.02,
    ),
  );
  kit.add('body', 'trim', rod(v(0, 2.05, 3.4), v(0, 2.72, 3.75), 0.012, 0.004, 5));
  kit.add(
    'body',
    'white',
    new THREE.SphereGeometry(0.09, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 2.3, -1.12),
  );
}

/** Skids on two bent cross tubes, with steps up to the doors. */
function skids(kit: Kit) {
  for (const s of sides) {
    kit.add(
      'body',
      'accent',
      tube(
        [
          v(s * 1.12, 0.42, -2.32),
          v(s * 1.12, 0.16, -2.12),
          v(s * 1.12, 0.05, -1.82),
          v(s * 1.12, 0.05, -0.6),
          v(s * 1.12, 0.05, 0.8),
          v(s * 1.12, 0.05, 1.75),
        ],
        0.05,
        44,
        10,
      ),
    );
    // Wear shoes under the tubes.
    for (const z of [-1.4, 0.95])
      kit.add('body', 'metal', block(0.075, 0.03, 0.55, s * 1.12, 0.012, z, 0.01));
    kit.add('body', 'metal', block(0.2, 0.03, 0.42, s * 1.06, 0.34, -1.05, 0.012));
    kit.add('body', 'metal', block(0.2, 0.03, 0.62, s * 1.06, 0.34, 0.28, 0.012));
    for (const z of [-1.05, 0.28])
      kit.add('body', 'accent', rod(v(s * 0.72, 0.6, z), v(s * 1.05, 0.34, z), 0.018, 0.018, 6));
  }
  for (const z of [-1.28, 0.78])
    kit.add(
      'body',
      'accent',
      tube(
        [
          v(-1.12, 0.06, z),
          v(-1.0, 0.3, z),
          v(-0.62, 0.56, z),
          v(0, 0.62, z),
          v(0.62, 0.56, z),
          v(1.0, 0.3, z),
          v(1.12, 0.06, z),
        ],
        0.042,
        40,
        9,
      ),
    );
}

/** A seat facing forward, its cushion's middle at (x, z). */
function seat(kit: Kit, x: number, z: number, w = 0.48) {
  kit.add('body', 'seat', block(w, 0.13, 0.5, x, 1.06, z, 0.05));
  kit.add('body', 'seat', block(w, 0.66, 0.13, x, 1.42, z + 0.27, 0.055));
  kit.add('body', 'seat', block(w * 0.56, 0.2, 0.1, x, 1.83, z + 0.28, 0.045));
  kit.add('body', 'trim', block(w * 0.86, 0.28, 0.4, x, 0.86, z + 0.02, 0.03));
  for (const s of sides)
    kit.add('body', 'belt', block(0.04, 0.6, 0.012, x + s * w * 0.24, 1.42, z + 0.2, 0.004));
}

/** What the crew sees and holds. */
function cockpit(kit: Kit) {
  kit.add('body', 'trim', block(1.46, 0.07, 3.3, 0, 0.72, -0.55, 0.02));
  for (const x of [-0.4, 0.4]) seat(kit, x, -1.0);
  // The bench across the back, against the bulkhead.
  for (const x of [-0.4, 0.4]) seat(kit, x, 0.52);
  kit.add('body', 'lining', block(1.5, 1.45, 0.05, 0, 1.45, 0.98, 0.02));
  kit.add(
    'body',
    'red',
    new THREE.CylinderGeometry(0.055, 0.055, 0.3, 12).translate(0, 0.92, -0.62),
  );
  // The instrument panel, its shade, and the pedestal between the seats.
  kit.add('body', 'trim', block(1.0, 0.36, 0.12, 0, 1.33, -2.06, 0.04));
  kit.add('body', 'trim', block(1.12, 0.04, 0.34, 0, 1.53, -2.1, 0.018));
  kit.add('body', 'trim', block(0.26, 0.42, 0.62, 0, 0.95, -1.78, 0.04));
  for (let row = 0; row < 4; row++)
    for (let i = 0; i < 4; i++)
      kit.add(
        'body',
        i === 3 && row === 1 ? 'red' : 'metal',
        new THREE.CylinderGeometry(0.011, 0.011, 0.03, 6).translate(
          -0.08 + i * 0.053,
          1.175,
          -1.98 + row * 0.12,
        ),
      );
  kit.add('body', 'trim', block(0.34, 0.07, 0.5, 0, 2.17, -1.02, 0.02));
  for (let i = 0; i < 6; i++)
    kit.add(
      'body',
      'metal',
      new THREE.CylinderGeometry(0.01, 0.01, 0.04, 6).translate(
        -0.11 + (i % 3) * 0.11,
        2.12,
        -1.14 + Math.floor(i / 3) * 0.16,
      ),
    );
  for (const x of [-0.4, 0.4]) {
    // Collective at the left hand, pedals at the feet.
    kit.add(
      'body',
      'metal',
      rod(v(x - 0.29, 0.86, -0.78), v(x - 0.29, 1.12, -1.24), 0.016, 0.016, 7),
    );
    kit.add(
      'body',
      'rubber',
      rod(v(x - 0.29, 1.08, -1.17), v(x - 0.29, 1.15, -1.3), 0.026, 0.026, 8),
    );
    for (const s of sides) {
      kit.add('body', 'metal', block(0.1, 0.13, 0.025, x + s * 0.11, 0.9, -1.92, 0.01));
      kit.add(
        'body',
        'metal',
        rod(v(x + s * 0.11, 0.86, -1.93), v(x + s * 0.11, 0.78, -2.1), 0.012, 0.012, 6),
      );
    }
    // The cyclic, which moves with the controls.
    kit.add(
      'stick',
      'metal',
      tube([v(x, 0, 0), v(x, 0.24, -0.05), v(x, 0.42, 0.05)], 0.015, 14, 6),
    );
    kit.add('stick', 'rubber', block(0.045, 0.14, 0.055, x, 0.48, 0.06, 0.018));
    kit.add(
      'stick',
      'red',
      new THREE.CylinderGeometry(0.008, 0.008, 0.012, 8).translate(x, 0.557, 0.05),
    );
  }
}

/** One main blade along +x: a cambered section, thinner and washed out toward the tip. */
function blade(length: number, chord: number, from: number) {
  const at = (twist: number, c: number): P2[] => {
    const cos = Math.cos(twist),
      sin = Math.sin(twist);
    return (
      [
        [-0.3, 0],
        [-0.18, 0.055],
        [0.05, 0.06],
        [0.7, 0],
        [0.05, -0.028],
        [-0.18, -0.035],
        [-0.3, 0],
      ] as const
    ).map(([x, y]) => [(x * cos - y * sin) * c, (x * sin + y * cos) * c] as const);
  };
  // Twisted most at the root, where the air is slowest.
  const root = from < length * 0.5;
  const sections = root
    ? [
        { z: from, at: at(0.17, chord * 0.7) },
        { z: from + length * 0.14, at: at(0.15, chord) },
        { z: length * 0.6, at: at(0.09, chord) },
        { z: length, at: at(0.03, chord) },
      ]
    : [
        { z: from, at: at(0.03, chord) },
        { z: length, at: at(0.03, chord * 0.92) },
      ];
  return loft(sections, { along: root ? 3 : 1, around: 2, creases: [0, 3, 6], caps: true }).rotateY(
    Math.PI / 2,
  );
}

function rotors(kit: Kit) {
  kit.add('rotor', 'metal', new THREE.CylinderGeometry(0.13, 0.15, 0.13, 16));
  kit.add(
    'rotor',
    'accent',
    new THREE.SphereGeometry(0.13, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.06, 0),
  );
  for (let i = 0; i < 4; i++) {
    const turn = (g: THREE.BufferGeometry) => g.rotateY((i * Math.PI) / 2);
    kit.add('rotor', 'metal', turn(block(0.52, 0.07, 0.11, 0.32, 0, 0, 0.02)));
    kit.add(
      'rotor',
      'metal',
      turn(rod(v(0.22, -0.02, 0.1), v(0.13, -0.16, 0.12), 0.012, 0.012, 6)),
    );
    // Blades hang a little at rest, as long ones do.
    kit.add('rotor', 'blade', turn(blade(ROTOR.radius - 0.22, 0.27, 0.5).rotateZ(-0.018)));
    kit.add('rotor', 'tip', turn(blade(ROTOR.radius, 0.262, ROTOR.radius - 0.24).rotateZ(-0.018)));
  }
  kit.add('tail', 'metal', rod(v(-0.05, 0, 0), v(0.06, 0, 0), 0.07, 0.05, 12));
  for (let i = 0; i < 4; i++) {
    const turn = (g: THREE.BufferGeometry) => g.rotateX((i * Math.PI) / 2 + 0.3);
    const vane = (from: number, to: number) =>
      blade(to, 0.13, from)
        .rotateX(Math.PI / 2)
        .rotateZ(Math.PI / 2);
    kit.add('tail', 'blade', turn(vane(0.1, TAIL.radius - 0.12)));
    kit.add('tail', 'tip', turn(vane(TAIL.radius - 0.13, TAIL.radius)));
  }
}

let built: THREE.Group | null = null;
/** The model, built once and shared: Vehicle.useModel clones it for each helicopter. */
export function helicopterModel() {
  if (built) return built;
  const materials = makeMaterials();
  const kit: Kit = new ModelKit(materials);
  fuselage(kit);
  powerplant(kit);
  skids(kit);
  cockpit(kit);
  rotors(kit);
  const plain = ['glass', 'letters', 'red', 'green', 'clear', 'lining', 'rubber', 'belt'] as const;
  const model = new THREE.Group();
  model.name = 'HELICOPTER';
  model.add(...kit.meshes('body', plain));
  const group = (name: string, at: THREE.Vector3, ...children: THREE.Object3D[]) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.copy(at);
    g.add(...children);
    model.add(g);
    return g;
  };
  const disc = (name: string, radius: number) => {
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), materials.blur);
    mesh.name = name;
    mesh.visible = false;
    return mesh;
  };
  group('ROTOR', v(0, ROTOR.y, 0), ...kit.meshes('rotor'));
  const main = disc('ROTOR_BLUR', ROTOR.radius);
  main.rotation.x = -Math.PI / 2;
  main.position.set(0, ROTOR.y + 0.03, 0);
  group('TAIL_ROTOR', v(TAIL.x, TAIL.y, TAIL.z), ...kit.meshes('tail'));
  const tail = disc('TAIL_BLUR', TAIL.radius);
  tail.rotation.y = Math.PI / 2;
  tail.position.set(TAIL.x + 0.02, TAIL.y, TAIL.z);
  model.add(main, tail);
  group('STICK', v(0, 0.76, -1.5), ...kit.meshes('stick', ['rubber', 'red', 'metal']));
  // The glass face of the panel, drawn live for whoever is flying.
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.3), materials.screen);
  face.name = 'INSTRUMENTS';
  face.position.set(0, 1.33, -1.996);
  model.add(face);
  const flash = (name: string, material: THREE.Material, at: THREE.Vector3, r: number) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), material);
    mesh.name = name;
    mesh.position.copy(at);
    mesh.visible = false;
    model.add(mesh);
  };
  flash('BEACON', materials.red, v(0, 2.86, 0.72), 0.05);
  flash('STROBE', materials.clear, v(0, 3.44, 6.32), 0.045);
  const mark = (name: string, at: THREE.Vector3) => {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.copy(at);
    model.add(o);
  };
  mark('EYE_0', v(-0.4, 1.92, -1.16));
  mark('EYE_1', v(0.4, 1.92, -1.16));
  mark('EYE_2', v(-0.4, 1.92, 0.36));
  mark('EYE_3', v(0.4, 1.92, 0.36));
  const scene = new THREE.Group();
  scene.add(model);
  model.userData = { size: [2.3, 3.4, 9.6], roof: [0, 2.3, 0] };
  built = scene;
  return scene;
}
