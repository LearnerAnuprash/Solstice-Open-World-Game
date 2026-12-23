import * as THREE from 'three';
import { circle, loft, mirrored, plate, rod, spun, sweep, type P2 } from './SportBikeShapes.js';
import { aircraftMaterials, blade, block, seat, tube, type Kit } from './AircraftParts.js';
import { curveThrough, HALF, Hull, ModelKit, stations } from './ModelKit.js';

/**
 * The Ashcombe Courier, a twin-engined light transport modelled in code: a round cabin for
 * four with a full panel, low wings with working ailerons and flaps, two propeller
 * engines, a swept tail with elevator and rudder, and wheels that fold away. The nose
 * points along −z and the wheels stand on y = 0.
 */
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sides = [-1, 1] as const;
const ENGINE = { x: 2.15, y: 1.42, z: -2.42 } as const;
export const PROP_RADIUS = 1.12;
/** Wing tips from the middle (m). */
export const HALF_SPAN = 6.5;

type Patch = readonly [number, number, number, number];
const WINDSHIELD: Patch = [-2.86, -2.12, 0.7, 9],
  SIDE: Patch = [-2.0, -1.36, 4.6, 9.5];
const CABIN: readonly Patch[] = [-0.92, -0.3, 0.32, 0.94, 1.56].map(
  (z) => [z, z + 0.36, 6, 9.6] as const,
);
const GLAZED = [WINDSHIELD, SIDE, ...CABIN];
const within = ([z0, z1, k0, k1]: Patch, z: number, k: number) =>
  z > z0 && z < z1 && Math.abs(k) > k0 && Math.abs(k) < k1;

function fuselage(kit: Kit) {
  const body = new Hull({
    width: curveThrough([
      [-4.4, 0.03],
      [-4.25, 0.2],
      [-3.7, 0.42],
      [-2.9, 0.62],
      [-2.0, 0.78],
      [-1.0, 0.82],
      [1.8, 0.82],
      [3.0, 0.66],
      [4.4, 0.36],
      [5.9, 0.1],
    ]),
    top: curveThrough([
      [-4.4, 1.5],
      [-4.25, 1.64],
      [-3.7, 1.8],
      [-2.9, 1.98],
      [-2.0, 2.66],
      [-1.0, 2.78],
      [1.8, 2.78],
      [3.0, 2.68],
      [4.4, 2.5],
      [5.9, 2.34],
    ]),
    bottom: curveThrough([
      [-4.4, 1.42],
      [-4.25, 1.28],
      [-3.7, 1.08],
      [-2.9, 0.95],
      [-2.0, 0.9],
      [1.8, 0.9],
      [3.0, 1.12],
      [4.4, 1.6],
      [5.9, 2.06],
    ]),
    waist: curveThrough([
      [-4.4, 1.46],
      [-2.9, 1.5],
      [-1.0, 1.8],
      [1.8, 1.8],
      [4.4, 2.05],
      [5.9, 2.2],
    ]),
    square: () => 2.25,
  });
  const zs = stations(
    -4.4,
    5.9,
    0.17,
    GLAZED.flatMap((p) => [p[0], p[1]]),
  );
  const round = [
    ...new Set([
      ...Array.from({ length: HALF + 1 }, (_, i) => i),
      ...GLAZED.flatMap((p) => [p[2], p[3]]),
    ]),
  ].sort((a, b) => a - b);
  const ks = [
    ...round
      .slice(1)
      .reverse()
      .map((k) => -k),
    ...round,
  ];
  const solid = (z: number, k: number) => !GLAZED.some((p) => within(p, z, k));
  const band = (z: number, k: number) => {
    const at = Math.abs(k);
    // White above, a stripe of its color sweeping up to the tail, dark below.
    const lift = Math.max(0, z - 2.2) * 1.5;
    return at < 11 - lift ? 'white' : at < 14 - lift * 0.4 ? 'paint' : 'accent';
  };
  for (const tone of ['paint', 'white', 'accent'] as const)
    kit.add(
      'body',
      tone,
      body.skin(zs, ks, (z, k) => solid(z, k) && band(z, k) === tone),
    );
  const cabin = zs.filter((z) => z >= -2.87 && z <= 2.3);
  kit.add('body', 'lining', body.skin(cabin, ks, solid, -0.03, true));
  for (const pane of GLAZED)
    for (const s of sides) {
      const [z0, z1, k0, k1] = pane;
      const arc = Array.from({ length: 9 }, (_, i) => s * (k0 + ((k1 - k0) * i) / 8));
      if (s < 0) arc.reverse();
      kit.add('body', 'glass', body.skin(stations(z0, z1, 0.12), arc, undefined, -0.006));
      kit.add(
        'body',
        CABIN.includes(pane) ? 'metal' : 'rubber',
        tube(body.outline(z0, z1, s * k0, s * k1, 0.002, 0.05), 0.015, 48, 5),
      );
    }
  // The cabin door behind the left wing, its steps' handle, and the baggage hatch.
  kit.add('body', 'rubber', tube(body.outline(2.05, 2.75, -6, -17, 0.001, 0.1), 0.007, 56, 4));
  kit.add('body', 'rubber', tube(body.outline(-3.6, -3.0, 6, 13, 0.001, 0.1), 0.005, 44, 4));
  const latch = body.point(2.14, -12);
  kit.add('body', 'metal', block(0.03, 0.05, 0.14, latch.x - 0.012, latch.y, latch.z));
  for (const s of sides) {
    const along = stations(2.85, 4.5, 0.3),
      arc = [7.4, 8.2, 9, 9.8, 10.6].map((k) => s * k);
    const text = body.skin(along, s > 0 ? arc : [...arc].reverse(), undefined, 0.006);
    const uv = text.getAttribute('uv');
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, s > 0 ? 1 - uv.getX(i) : uv.getX(i), s > 0 ? uv.getY(i) : 1 - uv.getY(i));
    kit.add('body', 'letters', text);
  }
  // Wipers, a pitot head, aerials and the beacon's base.
  for (const s of sides)
    kit.add(
      'body',
      'rubber',
      rod(v(s * 0.1, 2.02, -2.86), v(s * 0.34, 2.3, -2.5), 0.008, 0.006, 5),
    );
  kit.add(
    'body',
    'metal',
    tube([v(0.3, 1.2, -3.7), v(0.42, 1.1, -3.76), v(0.42, 1.1, -4.05)], 0.01, 10, 6),
  );
  kit.add(
    'body',
    'trim',
    plate(
      new THREE.Shape(
        [
          [-0.5, 2.75],
          [-0.3, 3.08],
          [-0.18, 3.08],
          [-0.12, 2.75],
        ].map(([a, b]) => new THREE.Vector2(a, b)),
      ),
      0.018,
    ),
  );
}

/** The airfoil's outline: (chordwise from the leading edge, up), both 0 to 1 of the chord. */
const FOIL: P2[] = [
  [0, 0],
  [0.03, 0.045],
  [0.16, 0.085],
  [0.42, 0.085],
  [0.72, 0.045],
  [0.72, -0.012],
  [0.42, -0.038],
  [0.16, -0.042],
  [0.03, -0.028],
  [0, 0],
];
/** A wing panel out along +x, through stations of [x, leading edge z, chord, height]. */
function panel(at: readonly (readonly [number, number, number, number])[]) {
  return loft(
    at.map(([x, z, chord, y]) => ({
      z: x,
      at: FOIL.map(([c, h]) => [-(z + c * chord), y + h * chord] as const),
    })),
    { along: 2, around: 2, creases: [0, 4, 5, 9], caps: true },
  ).rotateY(Math.PI / 2);
}
/** A control surface: a wedge from its hinge back, along x from `from` to `to`. */
function flap(from: number, to: number, chord: number, thick: number) {
  const g = new THREE.BoxGeometry(to - from, thick, chord).translate((from + to) / 2, 0, chord / 2);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getZ(i) > chord / 2) p.setY(i, p.getY(i) * 0.12);
  g.computeVertexNormals();
  return g;
}
/** Where each wing's rear edge is hinged, and how high, `x` out from the middle. */
const hinge = (x: number) => v(x, 1.09 + (x - 0.8) * 0.09, 0.98 - (x - 0.8) * 0.055);

function wings(kit: Kit) {
  const right = panel([
    [0.5, -0.86, 2.55, 1.02],
    [2.3, -0.66, 2.2, 1.16],
    [HALF_SPAN - 0.25, -0.18, 1.32, 1.55],
    [HALF_SPAN, 0.02, 0.95, 1.6],
  ]);
  kit.add('body', 'white', right, mirrored(right));
  // De-icing boots along the leading edges, and the walkway by the cabin.
  const boot = tube(
    [v(2.7, 1.2, -0.62), v(4.4, 1.36, -0.41), v(HALF_SPAN - 0.3, 1.56, -0.17)],
    0.035,
    20,
    8,
  );
  kit.add('body', 'rubber', boot, mirrored(boot));
  const walk = block(0.5, 0.012, 1.1, 1.18, 1.235, -0.05, 0.004).rotateZ(0.02);
  kit.add('body', 'rubber', walk, mirrored(walk));
  // The fairing where the wing meets the hull.
  const root = new THREE.SphereGeometry(1, 20, 12)
    .scale(0.62, 0.3, 1.75)
    .translate(0.5, 1.02, 0.25);
  kit.add('body', 'accent', root, mirrored(root));
  for (const s of sides) {
    kit.add(
      'body',
      s < 0 ? 'red' : 'green',
      new THREE.SphereGeometry(0.05, 10, 8)
        .scale(1, 0.8, 2.2)
        .translate(s * (HALF_SPAN + 0.01), 1.62, 0.25),
    );
    kit.add(
      'body',
      'clear',
      new THREE.SphereGeometry(0.075, 12, 8).scale(1, 1, 0.5).translate(s * 3.2, 1.2, -0.63),
    );
  }
}

function engines(kit: Kit) {
  const pod = new Hull({
    width: curveThrough([
      [-2.4, 0.24],
      [-2.2, 0.36],
      [-1.4, 0.43],
      [0.4, 0.38],
      [1.7, 0.08],
    ]),
    top: curveThrough([
      [-2.4, 1.66],
      [-2.2, 1.8],
      [-1.4, 1.86],
      [0.4, 1.66],
      [1.7, 1.38],
    ]),
    bottom: curveThrough([
      [-2.4, 1.14],
      [-2.2, 0.98],
      [-1.4, 0.88],
      [0.4, 0.92],
      [1.7, 1.26],
    ]),
    waist: () => 1.36,
    square: () => 2.5,
  });
  const ks = Array.from({ length: 33 }, (_, i) => (i / 32) * 48 - 24);
  const all = [
    ['paint', pod.skin(stations(-2.4, 1.7, 0.16), ks)],
    ['rubber', new THREE.CircleGeometry(0.24, 20).rotateY(Math.PI).translate(0, 1.4, -2.395)],
    // The chin intake, cowl flaps, hatch lines and the exhaust stubs.
    ['rubber', block(0.34, 0.13, 0.06, 0, 1.03, -2.3, 0.03)],
    ['metal', tube(pod.outline(-2.32, -1.6, 5, 20, 0.002, 0.08), 0.005, 40, 4)],
    ['metal', tube(pod.outline(-2.32, -1.6, -5, -20, 0.002, 0.08), 0.005, 40, 4)],
    [
      'burnt',
      sweep([v(0.36, 1.18, -1.75), v(0.5, 1.12, -1.6), v(0.53, 1.08, -1.32)], circle(0.075, 12), {
        segments: 10,
      }),
    ],
    [
      'burnt',
      sweep(
        [v(-0.36, 1.18, -1.75), v(-0.5, 1.12, -1.6), v(-0.53, 1.08, -1.32)],
        circle(0.075, 12),
        { segments: 10 },
      ),
    ],
  ] as const;
  for (const s of sides)
    for (const [material, part] of all)
      kit.add('body', material, part.clone().translate(s * ENGINE.x, 0, 0));
  // One propeller, built about its own axis.
  kit.add(
    'prop',
    'metal',
    spun(
      [
        [0, -0.34],
        [0.09, -0.26],
        [0.16, -0.12],
        [0.19, 0.04],
        [0, 0.05],
      ],
      20,
    ).rotateY(-Math.PI / 2),
  );
  for (let i = 0; i < 4; i++) {
    const turn = (g: THREE.BufferGeometry) => g.rotateX(0.7).rotateZ((i * Math.PI) / 2 + 0.4);
    kit.add('prop', 'blade', turn(blade(PROP_RADIUS - 0.1, 0.19, 0.14)));
    kit.add('prop', 'tip', turn(blade(PROP_RADIUS, 0.185, PROP_RADIUS - 0.11)));
  }
}

function tail(kit: Kit) {
  const fin = new THREE.Shape();
  fin.moveTo(3.5, 2.55);
  fin.lineTo(4.5, 2.86);
  fin.lineTo(5.35, 4.42);
  fin.quadraticCurveTo(5.42, 4.52, 5.56, 4.52);
  fin.lineTo(5.86, 4.52);
  fin.lineTo(5.62, 2.3);
  fin.lineTo(4.4, 2.3);
  fin.closePath();
  kit.add('body', 'paint', plate(fin, 0.08, 0.025));
  const mark = new THREE.Shape();
  mark.absarc(5.32, 3.7, 0.24, 0, Math.PI * 2);
  kit.add('body', 'white', plate(mark, 0.14));
  const right = panel([
    [0.05, 4.42, 1.35, 2.22],
    [2.3, 4.92, 0.86, 2.32],
    [2.42, 5.02, 0.6, 2.33],
  ]);
  kit.add('body', 'white', right, mirrored(right));
}

function cockpit(kit: Kit) {
  kit.add('body', 'trim', block(1.4, 0.06, 4.9, 0, 1.07, -0.35, 0.02));
  for (const x of [-0.36, 0.36]) {
    seat(kit, x, -1.62, 0.46, 0.3);
    seat(kit, x, 0.3, 0.46, 0.3);
  }
  kit.add('body', 'lining', block(1.5, 1.6, 0.05, 0, 1.85, 2.2, 0.02));
  kit.add('body', 'trim', block(1.12, 0.42, 0.12, 0, 1.7, -2.56, 0.04));
  kit.add('body', 'trim', block(1.2, 0.04, 0.3, 0, 1.93, -2.55, 0.018));
  kit.add('body', 'trim', block(0.26, 0.5, 0.6, 0, 1.36, -2.28, 0.04));
  // Throttles, propellers and mixture, one of each an engine.
  for (let i = 0; i < 6; i++) {
    const x = -0.09 + i * 0.036;
    kit.add('body', 'metal', rod(v(x, 1.6, -2.22), v(x, 1.72, -2.3), 0.006, 0.006, 5));
    kit.add(
      'body',
      i < 2 ? 'rubber' : i < 4 ? 'accent' : 'belt',
      new THREE.SphereGeometry(0.018, 8, 6).translate(x, 1.73, -2.31),
    );
  }
  for (let i = 0; i < 12; i++)
    kit.add(
      'body',
      i % 5 ? 'metal' : 'red',
      new THREE.CylinderGeometry(0.008, 0.008, 0.02, 6)
        .rotateX(Math.PI / 2)
        .translate(-0.5 + i * 0.09, 1.53, -2.49),
    );
  // The yokes, moved by the controls.
  for (const x of [-0.36, 0.36]) {
    kit.add('stick', 'metal', rod(v(x, 0, -0.36), v(x, 0, 0), 0.014, 0.014, 8));
    kit.add(
      'stick',
      'rubber',
      tube(
        [
          v(x - 0.15, 0.11, 0.01),
          v(x - 0.16, 0, 0),
          v(x - 0.07, -0.05, 0),
          v(x + 0.07, -0.05, 0),
          v(x + 0.16, 0, 0),
          v(x + 0.15, 0.11, 0.01),
        ],
        0.016,
        26,
        7,
      ),
    );
  }
}

/** A leg that hangs from its pivot, with its wheel at `drop` below. */
function leg(kit: Kit, group: string, drop: number, radius: number) {
  kit.add(group, 'metal', rod(v(0, 0, 0), v(0, -drop + 0.22, 0), 0.045, 0.045, 10));
  kit.add(group, 'accent', rod(v(0, -drop * 0.35, 0.02), v(0, 0, 0.34), 0.022, 0.022, 7));
  kit.add(group, 'metal', rod(v(0, -drop + 0.26, 0), v(0.09, -drop, 0), 0.03, 0.026, 8));
  const tire = new THREE.TorusGeometry(radius * 0.68, radius * 0.32, 10, 24).rotateY(Math.PI / 2);
  kit.add(group, 'rubber', tire.translate(0, -drop, 0));
  kit.add(
    group,
    'metal',
    new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, radius * 0.4, 16)
      .rotateZ(Math.PI / 2)
      .translate(0, -drop, 0),
  );
}

let built: THREE.Group | null = null;
/** The model, built once and shared: Vehicle.useModel clones it for each plane. */
export function planeModel() {
  if (built) return built;
  const materials = aircraftMaterials('ASHCOMBE  SB-209');
  const kit: Kit = new ModelKit(materials);
  fuselage(kit);
  wings(kit);
  engines(kit);
  tail(kit);
  cockpit(kit);
  leg(kit, 'main', 0.98, 0.3);
  leg(kit, 'nose', 1.02, 0.24);
  kit.add('aileron', 'white', flap(0, 2.2, 0.36, 0.07));
  kit.add('flap', 'white', flap(0, 1.05, 0.5, 0.11));
  kit.add('elevator', 'white', flap(0.08, 2.25, 0.34, 0.06));
  kit.add('rudder', 'paint', new THREE.BoxGeometry(0.06, 1.95, 0.42).translate(0, 0, 0.21));
  const plain = ['glass', 'letters', 'red', 'green', 'clear', 'lining', 'rubber', 'belt'] as const;
  const model = new THREE.Group();
  model.name = 'PLANE';
  model.add(...kit.meshes('body', plain));
  const group = (name: string, at: THREE.Vector3, children: THREE.Object3D[]) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.copy(at);
    g.add(...children);
    model.add(g);
    return g;
  };
  /** The left side's copy of a part, with its geometry turned over. */
  const left = (meshes: THREE.Mesh[]) =>
    meshes.map((mesh) => {
      const copy = mesh.clone();
      copy.geometry = mirrored(mesh.geometry);
      return copy;
    });
  for (const s of sides) {
    const side = s < 0 ? 'L' : 'R';
    const own = (name: string) => (s < 0 ? left(kit.meshes(name)) : kit.meshes(name));
    const at = (x: number) => {
      const p = hinge(x);
      p.x *= s;
      return p;
    };
    const slope = (g: THREE.Group) => {
      // Along the wing's own line: out, up and swept.
      g.rotation.order = 'YZX';
      g.rotation.y = s * 0.055;
      g.rotation.z = s * 0.09;
    };
    slope(group(`AILERON_${side}`, at(3.95), own('aileron')));
    slope(group(`FLAP_${side}`, at(2.75), own('flap')));
    group(`GEAR_${side}`, v(s * ENGINE.x, 1.28, 0.42), kit.meshes('main'));
    group(`PROP_${side}`, v(s * ENGINE.x, ENGINE.y, ENGINE.z), kit.meshes('prop'));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(PROP_RADIUS, 40), materials.blur);
    disc.name = `BLUR_${side}`;
    disc.position.set(s * ENGINE.x, ENGINE.y, ENGINE.z - 0.05);
    disc.visible = false;
    model.add(disc);
  }
  const elevator = group('ELEVATOR', v(0, 2.26, 5.4), [
    ...kit.meshes('elevator'),
    ...left(kit.meshes('elevator')),
  ]);
  elevator.rotation.order = 'YXZ';
  const rudder = group('RUDDER', v(0, 3.45, 5.76), kit.meshes('rudder'));
  rudder.rotation.x = 0.108;
  group('GEAR_N', v(0, 1.26, -3.25), kit.meshes('nose'));
  group('STICK', v(0, 1.72, -2.1), kit.meshes('stick', ['rubber', 'metal']));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.326), materials.screen);
  face.name = 'INSTRUMENTS';
  face.position.set(0, 1.72, -2.495);
  model.add(face);
  const light = (name: string, material: THREE.Material, at: THREE.Vector3, r: number) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), material);
    mesh.name = name;
    mesh.position.copy(at);
    mesh.visible = false;
    model.add(mesh);
  };
  light('BEACON', materials.red, v(0, 4.58, 5.7), 0.055);
  light('STROBE', materials.clear, v(0, 2.3, 5.98), 0.045);
  for (const [seat, x, z] of [
    [0, -0.36, -1.78],
    [1, 0.36, -1.78],
    [2, -0.36, 0.14],
    [3, 0.36, 0.14],
  ] as const) {
    const mark = new THREE.Object3D();
    mark.name = `EYE_${seat}`;
    mark.position.set(x, 2.24, z);
    model.add(mark);
  }
  const scene = new THREE.Group();
  scene.add(model);
  model.userData = { size: [HALF_SPAN * 2, 4.6, 10.4], roof: [0, 2.78, 0] };
  built = scene;
  return scene;
}
