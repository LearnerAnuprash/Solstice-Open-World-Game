import * as THREE from 'three';
import { loft, mirrored, plate, spun, type P2 } from './SportBikeShapes.js';
import { aircraftMaterials, block, tube, type Kit } from './AircraftParts.js';
import { curveThrough, Hull, ModelKit, stations } from './ModelKit.js';
import { Aircraft } from './Aircraft.js';
import type { Vehicle } from './Vehicle.js';

/**
 * The Halcyon Lancer, the air guard's interceptor, modelled in code: a needle nose and
 * bubble canopy, intakes either side of the cockpit, swept wings with missiles under them,
 * twin canted fins and two burners. The nose points along −z and y = 0 is under its belly.
 */
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sides = [-1, 1] as const;
const RING = Array.from({ length: 33 }, (_, i) => i - 16).map((i) => (i / 16) * 24);
const NOZZLE = { x: 0.52, y: 1.32, z: 6.35 } as const;

/** A wing's section: thin, sharp at both ends, `chord` long. */
const foil = (chord: number, thick: number): P2[] => [
  [0, 0],
  [chord * 0.3, thick],
  [chord * 0.65, thick * 0.8],
  [chord, 0],
  [chord * 0.65, -thick * 0.6],
  [chord * 0.3, -thick * 0.7],
  [0, 0],
];
/** A swept surface growing outward along +x from (x0, z0) to (x1, z1). */
function surface(
  x0: number,
  z0: number,
  c0: number,
  x1: number,
  z1: number,
  c1: number,
  thick: number,
) {
  const g = loft(
    [
      { z: 0, at: foil(c0, thick).map(([a, b]) => [a + z0, b] as const) },
      { z: x1 - x0, at: foil(c1, thick * 0.45).map(([a, b]) => [a + z1, b] as const) },
    ],
    { along: 3, around: 2, creases: [0, 3, 6], caps: true },
  );
  // The section was drawn with its chord along x and its span along z.
  const at = g.getAttribute('position'),
    normal = g.getAttribute('normal');
  for (let i = 0; i < at.count; i++) {
    at.setXYZ(i, at.getZ(i) + x0, at.getY(i), at.getX(i));
    normal.setXYZ(i, normal.getZ(i), normal.getY(i), normal.getX(i));
  }
  const index = g.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  return g;
}

function fuselage(kit: Kit) {
  const body = new Hull({
    width: curveThrough([
      [-7.4, 0.02],
      [-6.4, 0.24],
      [-5, 0.48],
      [-3.2, 0.64],
      [-1, 0.98],
      [2.5, 1.12],
      [6, 0.92],
    ]),
    top: curveThrough([
      [-7.4, 1.32],
      [-6.4, 1.5],
      [-5, 1.72],
      [-3.2, 1.9],
      [-1, 2.02],
      [2.5, 1.98],
      [6, 1.72],
    ]),
    bottom: curveThrough([
      [-7.4, 1.28],
      [-6.4, 1.08],
      [-5, 0.92],
      [-3.2, 0.82],
      [-1, 0.72],
      [2.5, 0.76],
      [6, 0.95],
    ]),
    waist: () => 1.3,
    square: curveThrough([
      [-7.4, 2],
      [-3, 2.2],
      [0, 3],
      [6, 2.8],
    ]),
  });
  const zs = stations(-7.4, 6, 0.28, [-6.5, -1.6]);
  kit.add(
    'body',
    'accent',
    body.skin(zs, RING, (z) => z < -6.5),
  );
  kit.add(
    'body',
    'paint',
    body.skin(zs, RING, (z, k) => z >= -6.5 && Math.abs(k) < 13),
  );
  kit.add(
    'body',
    'white',
    body.skin(zs, RING, (z, k) => z >= -6.5 && Math.abs(k) >= 13),
  );
  // The canopy, its frame, and the pilot's helmet under it.
  const canopy = new Hull({
    width: curveThrough([
      [-5.1, 0.05],
      [-4.4, 0.36],
      [-3.3, 0.44],
      [-2.2, 0.34],
      [-1.4, 0.08],
    ]),
    top: curveThrough([
      [-5.1, 1.7],
      [-4.4, 2.12],
      [-3.4, 2.44],
      [-2.4, 2.32],
      [-1.4, 2.02],
    ]),
    bottom: () => 1.5,
    waist: () => 1.78,
    square: () => 2,
  });
  kit.add(
    'body',
    'glass',
    canopy.skin(stations(-5.1, -1.4, 0.15), RING, (_, k) => Math.abs(k) < 13),
  );
  kit.add(
    'body',
    'accent',
    tube(
      [-12, -8, -4, 0, 4, 8, 12].map((k) => canopy.point(-4.15, k)),
      0.02,
      24,
      5,
    ),
  );
  kit.add('body', 'white', new THREE.SphereGeometry(0.15, 14, 10).translate(0, 2.05, -3.25));
  kit.add(
    'body',
    'rubber',
    new THREE.SphereGeometry(0.12, 12, 8).scale(1.1, 0.7, 1).translate(0, 2.03, -3.34),
  );
  kit.add('body', 'trim', block(0.42, 0.7, 0.16, 0, 1.75, -2.98, 0.05));
  for (const s of sides) {
    // Intakes: a ramp, a dark mouth, and the trunk running back along the body.
    kit.add('body', 'paint', block(0.62, 0.86, 4.6, s * 1.12, 1.28, 0.5, 0.16));
    kit.add('body', 'rubber', block(0.5, 0.72, 0.06, s * 1.12, 1.28, -1.8, 0.05));
    kit.add('body', 'accent', block(0.03, 0.9, 0.7, s * 0.8, 1.28, -1.95, 0.012));
    // Lettering on the flank.
    const text = body.skin(
      stations(1.6, 4.8, 0.4),
      s > 0 ? [7, 8.5, 10, 11.5] : [-11.5, -10, -8.5, -7],
      undefined,
      0.35,
    );
    const uv = text.getAttribute('uv');
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, s > 0 ? 1 - uv.getX(i) : uv.getX(i), s > 0 ? uv.getY(i) : 1 - uv.getY(i));
    kit.add('body', 'letters', text);
    // Burners.
    const can: P2[] = [
      [0.5, 0],
      [0.52, 0.5],
      [0.4, 1.15],
      [0.34, 1.15],
      [0.42, 0.5],
      [0.42, 0],
    ];
    kit.add(
      'body',
      'burnt',
      spun(can, 24)
        .rotateY(-Math.PI / 2)
        .translate(s * NOZZLE.x, NOZZLE.y, 5.3),
    );
    kit.add(
      'body',
      'rubber',
      new THREE.CircleGeometry(0.42, 20).translate(s * NOZZLE.x, NOZZLE.y, 5.75),
    );
  }
  // Air brake line, spine and pitot.
  kit.add('body', 'accent', block(0.34, 0.12, 5.2, 0, 1.98, 2.2, 0.05));
  kit.add('body', 'metal', tube([v(0, 1.3, -7.3), v(0, 1.3, -8.2)], 0.018, 4, 6));
}

function lifting(kit: Kit) {
  const both = (material: 'paint' | 'accent' | 'white', g: THREE.BufferGeometry) => {
    kit.add('body', material, g, mirrored(g));
  };
  // Leading-edge extension, wing, tailplane.
  both('paint', surface(0.55, -3.1, 3.4, 1.35, -0.6, 1.6, 0.05).translate(0, 1.55, 0));
  both('paint', surface(1.1, -0.9, 4.5, 5.1, 2.5, 1.35, 0.11).translate(0, 1.42, 0));
  both('accent', surface(5.02, 2.4, 1.5, 5.14, 2.5, 1.4, 0.05).translate(0, 1.42, 0));
  both('paint', surface(1, 4.4, 2.1, 3.1, 5.8, 0.95, 0.06).translate(0, 1.3, 0));
  const fin = new THREE.Shape(
    [
      [3.1, 0],
      [4.75, 2.15],
      [5.65, 2.15],
      [5.5, 0],
    ].map(([a, b]) => new THREE.Vector2(a, b)),
  );
  const badge = new THREE.Shape(
    [
      [4.42, 1.35],
      [4.75, 1.8],
      [5.62, 1.8],
      [5.58, 1.35],
    ].map(([a, b]) => new THREE.Vector2(a, b)),
  );
  for (const s of sides) {
    kit.add(
      'body',
      'paint',
      plate(fin, 0.07, 0.015)
        .rotateZ(-s * 0.32)
        .translate(s * 0.86, 1.8, 0),
    );
    kit.add(
      'body',
      'white',
      plate(badge, 0.12)
        .rotateZ(-s * 0.32)
        .translate(s * 0.86, 1.8, 0),
    );
    // Two missiles a side on their pylons, and lights on the tips.
    for (const [x, z] of [
      [2.4, 1.1],
      [3.6, 1.9],
    ] as const) {
      kit.add('body', 'accent', block(0.07, 0.26, 1, s * x, 1.24, z + 0.3, 0.02));
      kit.add(
        'body',
        'white',
        spun(
          [
            [0, -1.5],
            [0.07, -1.25],
            [0.09, -1],
            [0.09, 1.15],
            [0.06, 1.25],
            [0, 1.25],
          ],
          14,
        )
          .rotateY(-Math.PI / 2)
          .translate(s * x, 1.04, z),
      );
      for (const turn of [0.785, 2.356])
        kit.add(
          'body',
          'accent',
          block(0.5, 0.012, 0.3, 0, 0, 0, 0.004)
            .rotateZ(turn)
            .translate(s * x, 1.04, z + 1),
        );
    }
    kit.add(
      'body',
      s < 0 ? 'red' : 'green',
      new THREE.SphereGeometry(0.05, 10, 8).scale(1, 1, 2).translate(s * 5.16, 1.42, 3.1),
    );
  }
}

let built: THREE.Group | null = null;
/** The model, built once and shared: Vehicle.useModel clones it for each jet. */
export function policeJetModel() {
  if (built) return built;
  const materials = aircraftMaterials('BAY CITY AIR GUARD');
  materials.paint.name = 'guard';
  materials.paint.color.set(0x6d7884);
  materials.paint.clearcoat = 0.15;
  materials.paint.roughness = 0.5;
  materials.white.color.set(0xb9c2c9);
  const kit: Kit = new ModelKit(materials);
  fuselage(kit);
  lifting(kit);
  const model = new THREE.Group();
  model.name = 'JET';
  model.add(...kit.meshes('body', ['glass', 'letters', 'red', 'green', 'rubber']));
  // Two flames, longer the harder it is pushed.
  const flame = new THREE.MeshBasicMaterial({
    color: 0xff9a3c,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const core = flame.clone();
  core.color.set(0xbfd8ff);
  for (const s of sides) {
    const burner = new THREE.Group();
    burner.name = s < 0 ? 'BURNER_L' : 'BURNER_R';
    burner.position.set(s * NOZZLE.x, NOZZLE.y, NOZZLE.z);
    burner.add(
      new THREE.Mesh(
        new THREE.ConeGeometry(0.33, 3.4, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, 1.7),
        flame,
      ),
      new THREE.Mesh(
        new THREE.ConeGeometry(0.19, 1.7, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.85),
        core,
      ),
    );
    model.add(burner);
  }
  const scene = new THREE.Group();
  scene.add(model);
  model.userData = { size: [10.2, 4, 14], roof: [0, 2.4, 0] };
  built = scene;
  return scene;
}

/** The jet's moving parts. `AirPursuit` flies it, so nothing here answers to controls. */
export class JetRig extends Aircraft {
  private readonly burners: THREE.Object3D[];
  private time = 0;
  constructor(vehicle: Vehicle, model: THREE.Object3D) {
    super(vehicle);
    this.burners = ['BURNER_L', 'BURNER_R'].map((name) => model.getObjectByName(name)!);
  }
  protected steer() {}
  protected taxi() {}
  protected span() {
    return 5;
  }
  point(_name: string, target: THREE.Vector3) {
    return target.set(0, 2, -3.3);
  }
  animate(dt: number) {
    this.time += dt;
    const push =
      0.55 + this.power * 0.5 + Math.sin(this.time * 71) * 0.06 + Math.sin(this.time * 43) * 0.05;
    for (const burner of this.burners) burner.scale.set(1, 1, Math.max(0.05, push));
  }
}
