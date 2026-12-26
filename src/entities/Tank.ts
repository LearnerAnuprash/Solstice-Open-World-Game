import * as THREE from 'three';
import { angleDelta, clamp } from '../core/math.js';
import { mirrored, plate, rod } from './SportBikeShapes.js';
import { block, tube } from './AircraftParts.js';
import { drawn, ModelKit } from './ModelKit.js';

/**
 * The Hargrove Mammoth, the heaviest thing the police can send: a main battle tank modelled
 * in code. Its road wheels turn and its tracks run link by link, each side by itself; the
 * turret and gun follow an aim at the pace of their motors, and the barrel kicks back when
 * it fires. The nose points along −z and the tracks stand on y = 0.
 */
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sides = [-1, 1] as const;
const TRACK_X = 1.44,
  WHEEL_R = 0.34;
const RING = v(0, 1.38, 0.2),
  TRUNNION = v(0, 0.4, -1.15);
/** Where each side's wheels stand: z, y and size against a road wheel. */
const WHEELS: readonly (readonly [number, number, number])[] = [
  ...[-2.1, -1.26, -0.42, 0.42, 1.26, 2.1].map((z) => [z, 0.4, 1] as const),
  [-2.86, 0.68, 0.84],
  [2.86, 0.68, 0.92],
];
const LINKS = 88;
/** The way a track runs round its wheels, as (z, y), link by link. */
const RUN = (() => {
  const curve = new THREE.CatmullRomCurve3(
    (
      [
        [0, 1.0],
        [-1.4, 0.98],
        [-2.65, 1.02],
        [-3.06, 0.93],
        [-3.2, 0.68],
        [-3.04, 0.42],
        [-2.3, 0.06],
        [-1.2, 0.03],
        [0, 0.03],
        [1.2, 0.03],
        [2.3, 0.06],
        [3.06, 0.42],
        [3.22, 0.68],
        [3.08, 0.94],
        [2.65, 1.02],
        [1.4, 0.98],
      ] as const
    ).map(([z, y]) => v(0, y, z)),
    true,
    'centripetal',
  );
  return { curve, length: curve.getLength() };
})();

function materials() {
  const letters = drawn(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#eef1f4';
    g.font = '900 54px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('POLICE', w / 2, h / 2 + 2, w - 8);
  });
  const lamp = (color: number, glow: number, strength: number) =>
    new THREE.MeshStandardMaterial({ color, emissive: glow, emissiveIntensity: strength });
  return {
    paint: new THREE.MeshStandardMaterial({
      // Not 'paint', which would take a car's own color.
      name: 'plate',
      color: 0x39434c,
      roughness: 0.72,
      metalness: 0.25,
      flatShading: true,
    }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1b1f23, roughness: 0.8, metalness: 0.3 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x7c8287, roughness: 0.42, metalness: 0.85 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x121416, roughness: 0.95 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0x5d5b43, roughness: 0.98 }),
    rust: new THREE.MeshStandardMaterial({ color: 0x4f3d31, roughness: 0.7, metalness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x3a1d1c, roughness: 0.05, metalness: 0.7 }),
    lamp: lamp(0xfff4d8, 0xffe9b8, 1.8),
    tail: lamp(0xff3a34, 0xff2020, 1.2),
    letters: new THREE.MeshStandardMaterial({
      name: 'letters',
      color: 0xffffff,
      map: letters,
      transparent: true,
      opacity: letters ? 1 : 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      roughness: 0.7,
    }),
  };
}
type Kit = ModelKit<keyof ReturnType<typeof materials>>;
type Ring = readonly (readonly [number, number])[];

/** Flat armor plates between two outlines of (x, z), convex, one over the other. */
function armor(low: Ring, high: Ring, y0: number, y1: number) {
  const points = [...low.map(([x, z]) => v(x, y0, z)), ...high.map(([x, z]) => v(x, y1, z))];
  const n = low.length,
    middle = points.reduce((sum, p) => sum.add(p), v(0, 0, 0)).divideScalar(points.length);
  const out: number[] = [];
  const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const outward = normal.dot(a.clone().sub(middle)) > 0;
    for (const p of outward ? [a, b, c] : [a, c, b]) out.push(p.x, p.y, p.z);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    face(points[i]!, points[j]!, points[n + j]!);
    face(points[i]!, points[n + j]!, points[n + i]!);
    if (i && i < n - 1) {
      face(points[0]!, points[i]!, points[i + 1]!);
      face(points[n]!, points[n + i]!, points[n + i + 1]!);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}
/** The other half of a right-hand outline. */
const both = (right: Ring): Ring => [
  ...right,
  ...[...right].reverse().map(([x, z]) => [-x, z] as const),
];
const profile = (points: Ring, width: number) =>
  plate(new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y))), width);
const drum = (
  r: number,
  length: number,
  x: number,
  y: number,
  z: number,
  axis: 'x' | 'y' | 'z',
  n = 14,
) => {
  const g = new THREE.CylinderGeometry(r, r, length, n);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  return g.translate(x, y, z);
};

function hull(kit: Kit) {
  kit.add(
    'hull',
    'paint',
    // The tub between the tracks, and the sponsons and glacis over them.
    profile(
      [
        [-3.22, 0.92],
        [-2.62, 0.44],
        [2.86, 0.44],
        [3.24, 0.72],
        [3.24, 1.2],
        [-2.8, 1.2],
      ],
      2.24,
    ),
    profile(
      [
        [-3.26, 1.04],
        [-1.95, 1.38],
        [3.26, 1.36],
        [3.26, 1.06],
      ],
      3.44,
    ),
  );
  // Skirts in five plates a side, bolted on, with a gap between each.
  for (const s of sides) {
    for (let i = 0; i < 5; i++) {
      const z = -2.42 + i * 1.21;
      kit.add(
        'hull',
        'paint',
        block(0.05, i ? 0.44 : 0.34, 1.17, s * 1.755, i ? 0.86 : 0.91, z, 0.012),
      );
      for (const dz of [-0.46, 0, 0.46])
        kit.add('hull', 'steel', drum(0.022, 0.02, s * 1.785, 1.02, z + dz, 'x', 6));
    }
    // Mudguards, lamps in their cages, tail lights and tow hooks.
    kit.add('hull', 'dark', block(0.62, 0.03, 0.4, s * TRACK_X, 1.03, -3.4, 0.01));
    kit.add('hull', 'dark', block(0.62, 0.36, 0.02, s * TRACK_X, 0.86, 3.4, 0.008));
    kit.add('hull', 'dark', drum(0.095, 0.1, s * 1.12, 1.24, -2.78, 'z', 18));
    kit.add('hull', 'lamp', drum(0.08, 0.02, s * 1.12, 1.24, -2.84, 'z', 18));
    for (const dx of [-0.07, 0, 0.07])
      kit.add(
        'hull',
        'steel',
        rod(v(s * 1.12 + dx, 1.12, -2.92), v(s * 1.12 + dx, 1.38, -2.86), 0.007, 0.007, 5),
      );
    kit.add('hull', 'tail', block(0.16, 0.06, 0.02, s * 1.4, 1.22, 3.265, 0.008));
    kit.add(
      'hull',
      'steel',
      tube([v(s * 0.7, 0.62, -2.9), v(s * 0.7, 0.6, -3.12), v(s * 0.7, 0.74, -3.14)], 0.03, 10, 7),
    );
    // Exhausts out of the engine's flanks, tools and a tow cable along the deck.
    kit.add(
      'hull',
      'rust',
      tube([v(s * 1.5, 1.44, 2.2), v(s * 1.6, 1.5, 2.6), v(s * 1.6, 1.46, 3.3)], 0.075, 14, 10),
    );
    kit.add(
      'hull',
      'steel',
      tube(
        [
          v(s * 1.62, 1.41, -1.7),
          v(s * 1.64, 1.42, 0),
          v(s * 1.58, 1.41, 1.6),
          v(s * 1.4, 1.41, 1.9),
        ],
        0.018,
        26,
        6,
      ),
    );
  }
  kit.add('hull', 'canvas', drum(0.018, 1.3, 1.36, 1.41, -0.9, 'z', 7));
  kit.add('hull', 'steel', block(0.16, 0.02, 0.24, 1.36, 1.41, -1.62, 0.006));
  // The engine deck: grilles, hatches, and jerry cans on the back.
  kit.add('hull', 'dark', block(2.5, 0.03, 1.3, 0, 1.38, 2.45, 0.01));
  for (let i = 0; i < 15; i++)
    kit.add(
      'hull',
      'paint',
      block(1.06, 0.035, 0.03, (i % 2 ? 1 : -1) * 0.6, 1.4, 1.9 + i * 0.078, 0.004),
    );
  for (const x of [-0.5, -0.1, 0.3])
    kit.add('hull', 'canvas', block(0.34, 0.46, 0.17, x, 0.96, 3.36, 0.04));
  // Spare links across the glacis and the driver's hatch with its periscopes.
  for (let i = 0; i < 5; i++)
    kit.add('hull', 'dark', block(0.3, 0.06, 0.15, -0.76 + i * 0.38, 1.16, -2.86, 0.012));
  kit.add('hull', 'paint', drum(0.33, 0.05, 0, 1.38, -1.62, 'y', 20));
  for (const x of [-0.2, 0, 0.2])
    kit.add('hull', 'glass', block(0.15, 0.06, 0.05, x, 1.4, -2.0 + Math.abs(x) * 0.3, 0.01));
  kit.add('hull', 'dark', drum(1.22, 0.08, RING.x, RING.y - 0.01, RING.z, 'y', 40));
  for (const s of sides)
    kit.add(
      'hull',
      'letters',
      new THREE.PlaneGeometry(1.15, 0.29).rotateY((s * Math.PI) / 2).translate(s * 1.784, 0.84, 0),
    );
}

function turret(kit: Kit) {
  // Low and wedge-nosed, with spaced plates on its cheeks and a bustle behind.
  kit.add(
    'turret',
    'paint',
    armor(
      both([
        [0.5, -1.42],
        [1.28, -0.7],
        [1.36, 0.8],
        [1.08, 1.5],
      ]),
      both([
        [0.42, -1.0],
        [0.98, -0.52],
        [1.05, 0.8],
        [0.9, 1.4],
      ]),
      0.04,
      0.76,
    ),
    armor(
      both([
        [0.98, 1.4],
        [0.92, 2.1],
      ]),
      both([
        [0.86, 1.4],
        [0.82, 2.1],
      ]),
      0.16,
      0.68,
    ),
  );
  const cheek = armor(
    [
      [0.56, -1.5],
      [1.36, -0.72],
      [1.3, -0.64],
      [0.52, -1.4],
    ],
    [
      [0.52, -1.24],
      [1.12, -0.6],
      [1.06, -0.52],
      [0.48, -1.14],
    ],
    0.08,
    0.68,
  );
  kit.add('turret', 'paint', cheek, mirrored(cheek));
  // Stowage basket round the bustle, with rolled tarpaulins and a box.
  for (const y of [0.22, 0.44, 0.66]) {
    const rail = tube(
      [v(1.0, y, 1.45), v(1.04, y, 2.0), v(0.98, y, 2.5), v(0, y, 2.52)],
      0.014,
      24,
      6,
    );
    kit.add('turret', 'steel', rail, mirrored(rail));
  }
  for (const x of [-0.98, -0.5, 0, 0.5, 0.98])
    kit.add('turret', 'steel', rod(v(x, 0.22, 2.51), v(x, 0.66, 2.51), 0.011, 0.011, 5));
  kit.add(
    'turret',
    'canvas',
    drum(0.13, 1.5, -0.1, 0.36, 2.33, 'x', 12),
    drum(0.1, 1.1, 0.2, 0.55, 2.34, 'x', 12),
  );
  // Smoke launchers in fans of four.
  for (const s of sides)
    for (let i = 0; i < 4; i++) {
      const a = 0.35 + i * 0.3;
      const from = v(s * 1.26, 0.38 + (i % 2) * 0.14, -0.35 + i * 0.13);
      const to = from.clone().add(v(s * Math.sin(a) * 0.26, 0.12, -Math.cos(a) * 0.26));
      kit.add('turret', 'dark', rod(from, to, 0.045, 0.045, 10));
    }
  // The gunner's sight, the commander's cupola ringed with vision blocks, the loader's gun.
  kit.add('turret', 'paint', block(0.34, 0.26, 0.4, 0.52, 0.86, -0.42, 0.04));
  kit.add('turret', 'glass', block(0.24, 0.15, 0.02, 0.52, 0.88, -0.625, 0.006));
  kit.add('turret', 'paint', drum(0.42, 0.14, 0.5, 0.82, 0.42, 'y', 26));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    kit.add(
      'turret',
      'glass',
      block(0.13, 0.07, 0.04, 0, 0, 0.405, 0.01).rotateY(a).translate(0.5, 0.86, 0.42),
    );
  }
  kit.add('turret', 'dark', drum(0.32, 0.06, -0.52, 0.78, 0.32, 'y', 22));
  const mount = v(-0.52, 1.12, -0.05);
  kit.add('turret', 'dark', rod(v(-0.52, 0.76, 0), mount, 0.025, 0.02, 7));
  kit.add('turret', 'dark', block(0.09, 0.12, 0.5, mount.x, mount.y, mount.z, 0.015));
  kit.add(
    'turret',
    'steel',
    rod(v(mount.x, mount.y + 0.01, -0.28), v(mount.x, mount.y + 0.01, -0.95), 0.016, 0.013, 8),
  );
  kit.add('turret', 'canvas', block(0.14, 0.13, 0.18, mount.x - 0.12, mount.y - 0.02, 0, 0.02));
  for (const [x, z] of [
    [-0.92, 1.3],
    [0.9, 1.32],
  ] as const) {
    kit.add('turret', 'dark', drum(0.03, 0.14, x, 0.8, z, 'y', 8));
    kit.add('turret', 'steel', rod(v(x, 0.85, z), v(x * 1.03, 2.5, z + 0.25), 0.007, 0.003, 5));
  }
}

function gun(kit: Kit) {
  kit.add('gun', 'paint', block(0.62, 0.5, 0.46, 0, 0, -0.2, 0.09));
  kit.add(
    'gun',
    'dark',
    drum(0.2, 0.2, 0, 0, -0.5, 'z', 20),
    drum(0.022, 0.5, 0.24, 0.06, -0.5, 'z', 8),
  );
  // The barrel, which kicks back into the mantlet: sleeve, fume extractor, muzzle.
  kit.add('barrel', 'paint', rod(v(0, 0, -0.4), v(0, 0, -4.3), 0.115, 0.088, 20));
  kit.add('barrel', 'paint', drum(0.155, 0.62, 0, 0, -2.45, 'z', 20));
  for (const z of [-1.1, -1.75, -3.1, -3.7])
    kit.add('barrel', 'dark', drum(0.118, 0.035, 0, 0, z, 'z', 20));
  kit.add('barrel', 'dark', drum(0.115, 0.16, 0, 0, -4.3, 'z', 20));
  kit.add('barrel', 'rubber', drum(0.062, 0.01, 0, 0, -4.386, 'z', 16));
}

let built: THREE.Group | null = null;
/** The model, built once and shared: Vehicle.useModel clones it for each tank. */
export function tankModel() {
  if (built) return built;
  const m = materials();
  const kit: Kit = new ModelKit(m);
  hull(kit);
  turret(kit);
  gun(kit);
  const model = new THREE.Group();
  model.name = 'TANK';
  model.add(...kit.meshes('hull', ['lamp', 'tail', 'letters']));
  const group = (
    name: string,
    at: THREE.Vector3,
    parent: THREE.Object3D,
    children: THREE.Object3D[],
  ) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.copy(at);
    g.add(...children);
    parent.add(g);
    return g;
  };
  const top = group('TURRET', RING, model, kit.meshes('turret'));
  const cradle = group('GUN', TRUNNION, top, kit.meshes('gun'));
  group('BARREL', v(0, 0, 0), cradle, kit.meshes('barrel'));
  // Two hatches, hinged at the back.
  const lid = new ModelKit(m);
  lid.add('lid', 'paint', drum(0.33, 0.05, 0, 0.02, -0.33, 'y', 22));
  lid.add('lid', 'dark', block(0.2, 0.05, 0.05, 0, 0.06, -0.5, 0.012));
  group('HATCH_0', v(0.5, 0.9, 0.75), top, lid.meshes('lid'));
  group('HATCH_1', v(-0.52, 0.82, 0.63), top, lid.meshes('lid'));
  // Wheels and links: one draw each for the whole tank, whatever turns.
  const count = WHEELS.length * 2;
  const instanced = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    n: number,
  ) => {
    const mesh = new THREE.InstancedMesh(geometry, material, n);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    model.add(mesh);
  };
  const wheel = new ModelKit({ tyre: m.rubber, disc: m.paint });
  for (const x of [-0.15, 0.15]) {
    wheel.add(
      'w',
      'tyre',
      new THREE.TorusGeometry(WHEEL_R - 0.045, 0.05, 6, 22)
        .rotateY(Math.PI / 2)
        .scale(1.7, 1, 1)
        .translate(x, 0, 0),
    );
    wheel.add('w', 'disc', drum(WHEEL_R - 0.05, 0.09, x, 0, 0, 'x', 20));
  }
  wheel.add('w', 'disc', drum(0.1, 0.46, 0, 0, 0, 'x', 12));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    wheel.add('w', 'disc', drum(0.022, 0.42, 0, Math.cos(a) * 0.19, Math.sin(a) * 0.19, 'x', 6));
  }
  const [tyres, discs] = wheel.meshes('w');
  instanced('TYRES', tyres!.geometry, m.rubber, count);
  instanced('DISCS', discs!.geometry, m.paint, count);
  const link = new ModelKit({ iron: m.dark });
  link.add('l', 'iron', block(0.56, 0.035, 0.115, 0, 0, 0, 0.008));
  link.add('l', 'iron', block(0.5, 0.035, 0.035, 0, -0.028, 0, 0.008));
  link.add('l', 'iron', block(0.05, 0.08, 0.05, 0, 0.05, 0, 0.012));
  link.add('l', 'iron', drum(0.018, 0.58, 0, 0, 0.066, 'x', 6));
  instanced('LINKS', link.meshes('l')[0]!.geometry, m.dark, LINKS * 2);
  for (const i of [0, 1]) {
    const color = i ? [0xff3344, 0xff2233] : [0x3388ff, 0x2266ff];
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.06, 0.12, 14),
      new THREE.MeshStandardMaterial({
        color: color[0]!,
        emissive: color[1]!,
        emissiveIntensity: 0.15,
      }),
    );
    beacon.name = `BEACON_${i}`;
    beacon.position.set(i ? 0.8 : -0.8, 0.82, 1.1);
    top.add(beacon);
  }
  const scene = new THREE.Group();
  scene.add(model);
  model.userData = { size: [3.56, 2.6, 7.2], roof: [0, 2.2, 0.2] };
  built = scene;
  return scene;
}

/** The color an army's own tank is given, which has no lettering and no blue lights. */
export const ARMY_GREEN = 0x59604a;
let camouflage: THREE.MeshStandardMaterial | null = null;
/** Take the police's markings off a tank and paint it in broad patches of green and brown. */
export function enlist(model: THREE.Object3D) {
  if (!camouflage) {
    camouflage = new THREE.MeshStandardMaterial({
      name: 'camouflage',
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.12,
      flatShading: true,
    });
    camouflage.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPlate;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlate = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPlate;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 q = vPlate * 1.25 + 0.55 * sin(vPlate.zxy * 2.3 + 1.7);
          float broad = sin(q.x * 1.7 + 0.6) + sin(q.z * 1.5 + q.y * 1.3) + 0.6 * sin(q.z * 2.9 - q.x * 2.1);
          float second = sin(q.z * 1.9 + 2.4) + sin(q.x * 2.2 - q.y * 1.7 + 4.1);
          vec3 coat = vec3(0.103, 0.121, 0.066);
          coat = mix(coat, vec3(0.112, 0.069, 0.036), smoothstep(0.55, 0.62, broad));
          coat = mix(coat, vec3(0.017, 0.019, 0.016), smoothstep(1.02, 1.09, second));
          // Dust, thickest low down.
          coat = mix(coat, vec3(0.19, 0.16, 0.11), 0.28 * (1.0 - smoothstep(0.3, 1.5, vPlate.y)));
          diffuseColor.rgb *= coat;`,
        );
    };
  }
  model.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    const { name } = part.material as THREE.Material;
    if (name === 'plate') part.material = camouflage!;
    else if (name === 'letters' || part.name.startsWith('BEACON')) part.visible = false;
  });
}

/**
 * A tank against anything lighter: the other one goes, along with the bow and off to the
 * side it is already on, so that it is soon out of the way instead of being pushed along.
 */
export function shove(tank: Body, other: Body, push: { x: number; z: number }) {
  other.position.x -= push.x;
  other.position.z -= push.z;
  const x = Math.cos(tank.angle),
    z = -Math.sin(tank.angle);
  const side =
    (other.position.x - tank.position.x) * x + (other.position.z - tank.position.z) * z < 0
      ? -1
      : 1;
  const slip = Math.min(0.1, Math.abs(tank.speed) * 0.012) * side;
  other.position.x += x * slip;
  other.position.z += z * slip;
  other.angle -= slip * 0.12;
  other.speed *= 0.4;
  tank.speed *= 0.993;
}
interface Body {
  position: THREE.Vector3;
  angle: number;
  speed: number;
}

/** How fast the turret comes round and the gun lifts (rad/s). */
const TRAVERSE = 0.95,
  ELEVATE = 0.6;
export const GUN_LOW = -0.14,
  GUN_HIGH = 0.5;
/** Seconds between shells. */
export const RELOAD = 3.2;

/** What moves on a tank, and what is left of its armor. */
export class TankRig {
  /** Where the gun points: round from the hull's nose (left is positive), and up. */
  yaw = 0;
  pitch = 0;
  /** Where it should point. */
  private wantYaw = 0;
  private wantPitch = 0;
  /** Seconds until the next shell is in. */
  loading = 0;
  /** Armor left (0 to 100). Bullets do nothing to it. */
  condition = 100;
  hatch = 0;
  private recoil = 0;
  private readonly ran = [0, 0];
  private readonly parts = new Map<string, THREE.Object3D>();
  private readonly at = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly size = new THREE.Vector3();
  private readonly spot = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  constructor(readonly model: THREE.Object3D) {
    model.traverse((o) => {
      if (/^[A-Z]+(_\d)?$/.test(o.name)) this.parts.set(o.name, o);
    });
    // Clones of an instanced mesh share nothing that moves, but let us be sure of it.
    this.run(0, 0, true);
  }
  part(name: string) {
    return this.parts.get(name)!;
  }
  get wrecked() {
    return this.condition <= 0;
  }
  get ready() {
    return this.loading <= 0 && !this.wrecked;
  }
  status() {
    const shell = this.ready ? 'SHELL READY' : `LOADING ${this.loading.toFixed(1)}`;
    return `${shell} · ARMOR ${Math.round(this.condition)}%`;
  }
  aim(yaw: number, pitch: number) {
    this.wantYaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    this.wantPitch = clamp(pitch, GUN_LOW, GUN_HIGH);
  }
  /** How far the gun still is from where it should point (rad). */
  get off() {
    return Math.hypot(angleDelta(this.yaw, this.wantYaw), this.wantPitch - this.pitch);
  }
  /** Fire, if a shell is in: the caller sends it on its way. */
  fire() {
    if (!this.ready) return false;
    this.loading = RELOAD;
    this.recoil = 1;
    return true;
  }
  hurt(damage: number) {
    this.condition = Math.max(0, this.condition - damage);
    return this.wrecked;
  }
  /** Where a shell leaves, and which way. */
  muzzle(at: THREE.Vector3, way: THREE.Vector3) {
    const gun = this.part('GUN');
    gun.updateWorldMatrix(true, false);
    at.set(0, 0, -4.5).applyMatrix4(gun.matrixWorld);
    return way.set(0, 0, -1).transformDirection(gun.matrixWorld);
  }
  /** The gun's pivot in the world: what to measure an aim from. */
  pivot(target: THREE.Vector3) {
    const gun = this.part('GUN');
    gun.updateWorldMatrix(true, false);
    return target.setFromMatrixPosition(gun.matrixWorld);
  }
  /** Run each track on by so many meters. */
  private run(left: number, right: number, force = false) {
    if (!force && Math.abs(left) + Math.abs(right) < 1e-4) return;
    const tyres = this.part('TYRES') as THREE.InstancedMesh,
      discs = this.part('DISCS') as THREE.InstancedMesh,
      links = this.part('LINKS') as THREE.InstancedMesh;
    sides.forEach((s, side) => {
      this.ran[side] = (this.ran[side]! + (side ? right : left)) % (RUN.length * 1000);
      const ran = this.ran[side]!;
      WHEELS.forEach(([z, y, scale], i) => {
        this.turn.setFromAxisAngle(this.tangent.set(1, 0, 0), -ran / (WHEEL_R * scale));
        this.at.compose(this.spot.set(s * TRACK_X, y, z), this.turn, this.size.setScalar(scale));
        tyres.setMatrixAt(side * WHEELS.length + i, this.at);
        discs.setMatrixAt(side * WHEELS.length + i, this.at);
      });
      for (let i = 0; i < LINKS; i++) {
        // The bottom run stands still on the ground while the tank goes over it.
        const u = (((i / LINKS + ran / RUN.length) % 1) + 1) % 1;
        RUN.curve.getPointAt(u, this.spot);
        RUN.curve.getTangentAt(u, this.tangent);
        const angle = Math.atan2(-this.tangent.y, this.tangent.z);
        this.turn.setFromAxisAngle(this.tangent.set(1, 0, 0), angle + Math.PI);
        this.spot.x = s * TRACK_X;
        this.at.compose(this.spot, this.turn, this.size.setScalar(1));
        links.setMatrixAt(side * LINKS + i, this.at);
      }
    });
    tyres.instanceMatrix.needsUpdate = true;
    discs.instanceMatrix.needsUpdate = true;
    links.instanceMatrix.needsUpdate = true;
  }
  /** `turning` is how fast the hull comes round (rad/s, left positive). */
  update(dt: number, speed: number, turning: number, manned: boolean) {
    this.loading = Math.max(0, this.loading - dt);
    this.recoil = Math.max(0, this.recoil - dt / 0.7);
    const toward = (from: number, delta: number, most: number) => from + clamp(delta, -most, most);
    if (manned) {
      this.yaw = toward(this.yaw, angleDelta(this.yaw, this.wantYaw), TRAVERSE * dt);
      this.pitch = toward(this.pitch, this.wantPitch - this.pitch, ELEVATE * dt);
    }
    this.part('TURRET').rotation.y = this.yaw;
    this.part('GUN').rotation.x = this.pitch;
    // Back in a blink, out again slowly.
    const kick = this.recoil > 0.9 ? (1 - this.recoil) * 10 : this.recoil / 0.9;
    this.part('BARREL').position.z = kick * 0.55;
    const open = this.hatch;
    this.part('HATCH_0').rotation.x = open * 1.9;
    this.part('HATCH_1').rotation.x = open * 1.9;
    this.run((speed - turning * TRACK_X) * dt, (speed + turning * TRACK_X) * dt);
  }
  reset() {
    this.condition = 100;
    this.loading = this.recoil = this.yaw = this.pitch = this.wantYaw = this.wantPitch = 0;
  }
}
