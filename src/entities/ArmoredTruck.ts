import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bullion } from '../game/Loot.js';
import { block, tube } from './AircraftParts.js';
import { drawn } from './ModelKit.js';

/**
 * The armored truck of Gold Rush, modelled in code: a riveted steel body with thick little
 * windows and gun ports, and a hold at the back whose doors swing open on the gold once
 * they are cracked. The nose points along −z and the wheels stand on y = 0.
 */
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sides = [-1, 1] as const;
const R = 0.46,
  FRONT = -1.68,
  REAR = 1.5,
  HALF = 1.06,
  /** Where the solid part of the body ends and the hold begins, and where the hold ends. */
  HOLD = 1.98,
  TAIL = 2.62;

const look = (color: number, metalness: number, roughness: number) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness });
type Finish =
  'body' | 'trim' | 'steel' | 'glass' | 'rubber' | 'lamp' | 'tail' | 'amber' | 'hollow' | 'livery';

function livery() {
  return drawn(1024, 384, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#14305c';
    g.fillRect(0, h * 0.62, w, h * 0.2);
    g.fillStyle = '#d5a636';
    g.fillRect(0, h * 0.84, w, h * 0.05);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // A shield with a keyhole.
    g.beginPath();
    g.moveTo(w * 0.11, h * 0.08);
    g.lineTo(w * 0.18, h * 0.14);
    g.quadraticCurveTo(w * 0.185, h * 0.42, w * 0.11, h * 0.55);
    g.quadraticCurveTo(w * 0.035, h * 0.42, w * 0.04, h * 0.14);
    g.closePath();
    g.fillStyle = '#14305c';
    g.fill();
    g.lineWidth = 9;
    g.strokeStyle = '#d5a636';
    g.stroke();
    g.fillStyle = '#d5a636';
    g.beginPath();
    g.arc(w * 0.11, h * 0.25, 19, 0, 7);
    g.fill();
    g.fillRect(w * 0.11 - 8, h * 0.27, 16, 52);
    g.fillStyle = '#14305c';
    g.font = '900 122px "Arial Black", Arial, sans-serif';
    g.fillText('HALVARD', w * 0.59, h * 0.27, w * 0.72);
    g.fillStyle = '#f2f3ef';
    g.font = '700 50px Arial, sans-serif';
    g.fillText('SECURE TRANSPORT', w * 0.5, h * 0.725, w * 0.8);
  });
}

/** The body from the side, wheel arches cut out of it, drawn out to its full width. */
function shell() {
  const side = new THREE.Shape();
  side.moveTo(-2.58, 0.5);
  side.lineTo(-2.6, 1.22);
  side.quadraticCurveTo(-2.58, 1.36, -2.44, 1.38);
  side.lineTo(-1.82, 1.46);
  side.lineTo(-1.4, 2.26);
  side.quadraticCurveTo(-1.34, 2.36, -1.2, 2.38);
  side.lineTo(-0.72, 2.6);
  side.lineTo(HOLD, 2.6);
  side.lineTo(HOLD, 0.5);
  const arch = (z: number) => {
    side.lineTo(z + R + 0.12, 0.5);
    side.absarc(z, 0.5, R + 0.12, 0, Math.PI, false);
  };
  arch(REAR - 0.02);
  arch(FRONT);
  side.closePath();
  const g = new THREE.ExtrudeGeometry(side, {
    depth: HALF * 2 - 0.08,
    bevelEnabled: true,
    bevelSize: 0.04,
    bevelThickness: 0.04,
    bevelSegments: 3,
    curveSegments: 20,
  });
  // Drawn along x and pushed out along z: turned so the drawing runs along the truck.
  return g.translate(0, 0, -(HALF - 0.04)).rotateY(-Math.PI / 2);
}

function wheel(finish: Record<Finish, THREE.Material>, twin: boolean) {
  const group = new THREE.Group();
  const width = twin ? 0.42 : 0.27;
  const turned = (points: [number, number][], material: THREE.Material) => {
    const g = new THREE.LatheGeometry(
      points.map(([r, x]) => new THREE.Vector2(r, x)),
      36,
    ).rotateZ(-Math.PI / 2);
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = true;
    group.add(mesh);
  };
  const w = width / 2;
  turned(
    [
      [0.27, -w],
      [R - 0.05, -w],
      [R - 0.01, -w + 0.03],
      [R, -w + 0.07],
      ...(twin
        ? ([
            [R, -0.03],
            [R - 0.07, 0],
            [R, 0.03],
          ] as [number, number][])
        : []),
      [R, w - 0.07],
      [R - 0.01, w - 0.03],
      [R - 0.05, w],
      [0.27, w],
    ],
    finish.rubber,
  );
  turned(
    [
      [0.275, w - 0.005],
      [0.25, w - 0.02],
      [0.235, w - 0.1],
      [0.12, w - 0.07],
      [0.1, w + 0.02],
      [0, w + 0.025],
    ],
    finish.steel,
  );
  const nuts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    nuts.push(
      new THREE.CylinderGeometry(0.018, 0.018, 0.04, 6)
        .rotateZ(Math.PI / 2)
        .translate(w - 0.065, Math.cos(a) * 0.17, Math.sin(a) * 0.17),
    );
  }
  group.add(new THREE.Mesh(mergeGeometries(nuts)!, finish.trim));
  return group;
}

export class ArmoredTruck {
  readonly group = new THREE.Group();
  private readonly doors: THREE.Group[] = [];
  private readonly wheels: { spin: THREE.Group; steer: THREE.Group; front: boolean }[] = [];
  private readonly gold = new THREE.Group();
  private readonly beacon: THREE.MeshStandardMaterial;
  private time = 0;
  constructor() {
    const amber = new THREE.MeshStandardMaterial({
      color: 0xffa024,
      emissive: 0xff8410,
      emissiveIntensity: 1,
    });
    this.beacon = amber;
    const finish: Record<Finish, THREE.Material> = {
      body: look(0xc3c7c4, 0.25, 0.48),
      trim: look(0x24282c, 0.4, 0.6),
      steel: look(0x8d9498, 0.75, 0.4),
      glass: look(0x0d1a1e, 0.5, 0.08),
      rubber: look(0x141517, 0, 0.94),
      lamp: new THREE.MeshStandardMaterial({
        color: 0xf4f6ee,
        emissive: 0xfff2cf,
        emissiveIntensity: 0.9,
      }),
      tail: new THREE.MeshStandardMaterial({
        color: 0xa3120f,
        emissive: 0xd01510,
        emissiveIntensity: 0.7,
      }),
      amber,
      hollow: look(0x2b2f31, 0.3, 0.85),
      livery: new THREE.MeshStandardMaterial({
        map: livery(),
        transparent: true,
        roughness: 0.5,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    };
    const parts = new Map<Finish, THREE.BufferGeometry[]>();
    const add = (
      to: Map<Finish, THREE.BufferGeometry[]>,
      name: Finish,
      g: THREE.BufferGeometry,
    ) => {
      const flat = g.index ? g.toNonIndexed() : g;
      if (!to.has(name)) to.set(name, []);
      to.get(name)!.push(flat);
    };
    const put = (name: Finish, g: THREE.BufferGeometry) => add(parts, name, g);
    const build = (from: Map<Finish, THREE.BufferGeometry[]>, into: THREE.Object3D) => {
      for (const [name, geometries] of from) {
        const mesh = new THREE.Mesh(mergeGeometries(geometries)!, finish[name]);
        mesh.castShadow = name !== 'livery';
        // The hold's back wall is never in the sun, and its shadow would only speckle.
        mesh.receiveShadow = name !== 'livery' && name !== 'hollow';
        into.add(mesh);
      }
    };
    const rivet = new THREE.SphereGeometry(0.013, 6, 4);
    const rivets = (from: THREE.Vector3, to: THREE.Vector3, every = 0.13) => {
      const n = Math.round(from.distanceTo(to) / every);
      for (let i = 0; i <= n; i++) {
        const p = from.clone().lerp(to, i / n);
        put('body', rivet.clone().translate(p.x, p.y, p.z));
      }
    };
    put('body', shell());
    // Floor, chassis and tanks under it.
    put('trim', block(1.5, 0.16, 4.6, 0, 0.46, 0, 0.02));
    for (const s of sides) {
      const out = s * HALF;
      put('trim', block(0.34, 0.3, 0.95, s * 0.82, 0.42, -0.35, 0.06));
      put('steel', block(0.3, 0.035, 0.8, s * 1.02, 0.36, -0.95, 0.01));
      // The cab's window and door, thick framed, with a gun port under the glass.
      put('trim', block(0.05, 0.56, 0.72, out, 1.86, -0.98, 0.04));
      put('glass', block(0.06, 0.42, 0.58, out + s * 0.004, 1.86, -0.98, 0.03));
      put('body', block(0.03, 1.5, 0.94, out + s * 0.008, 1.42, -0.96, 0.02));
      put('steel', block(0.05, 0.035, 0.2, out + s * 0.045, 1.38, -0.62, 0.012));
      for (const y of [0.95, 1.5, 2.0])
        put('steel', block(0.05, 0.13, 0.05, out + s * 0.02, y, -1.44));
      // The guard's slot of a window further back, and its ports.
      put('trim', block(0.045, 0.3, 0.54, out, 2.12, 0.2, 0.03));
      put('glass', block(0.055, 0.18, 0.4, out + s * 0.004, 2.12, 0.2, 0.02));
      for (const z of [-0.98, 0.62]) {
        const y = z < 0 ? 1.52 : 2.12;
        put(
          'steel',
          new THREE.CylinderGeometry(0.062, 0.07, 0.05, 20)
            .rotateZ(Math.PI / 2)
            .translate(out + s * 0.025, y, z),
        );
        put(
          'trim',
          new THREE.CylinderGeometry(0.03, 0.03, 0.056, 14)
            .rotateZ(Math.PI / 2)
            .translate(out + s * 0.026, y, z),
        );
      }
      // Plates riveted along every edge.
      const x = out + s * 0.004;
      rivets(v(x, 2.5, -0.62), v(x, 2.5, TAIL - 0.06));
      rivets(v(x, 0.62, -0.4), v(x, 0.62, REAR - R - 0.2));
      rivets(v(x, 0.62, -0.42), v(x, 2.42, -0.42));
      rivets(v(x, 1.2, HOLD - 0.03), v(x, 2.42, HOLD - 0.03));
      // Mirrors on tubes.
      put(
        'trim',
        tube(
          [
            v(out, 2.1, -1.36),
            v(s * 1.27, 2.08, -1.5),
            v(s * 1.27, 1.66, -1.5),
            v(out, 1.62, -1.44),
          ],
          0.016,
          16,
          8,
        ),
      );
      put('trim', block(0.17, 0.32, 0.07, s * 1.27, 1.87, -1.5, 0.03));
      put('steel', block(0.14, 0.28, 0.01, s * 1.27, 1.87, -1.462, 0.004));
      // Lamps: round ones in the nose, stacked ones behind, amber at the corners of the roof.
      put(
        'trim',
        new THREE.CylinderGeometry(0.135, 0.135, 0.05, 28)
          .rotateX(Math.PI / 2)
          .translate(s * 0.78, 1.03, -2.63),
      );
      put(
        'lamp',
        new THREE.SphereGeometry(0.115, 24, 10, 0, 7, 0, 1.2)
          .rotateX(-Math.PI / 2)
          .scale(1, 1, 0.5)
          .translate(s * 0.78, 1.03, -2.63),
      );
      put('amber', block(0.16, 0.055, 0.03, s * 0.78, 1.225, -2.655, 0.012));
      put('tail', block(0.12, 0.3, 0.04, s * 0.96, 0.92, TAIL + 0.01, 0.02));
      put('amber', block(0.1, 0.05, 0.05, s * 0.9, 2.56, TAIL - 0.02, 0.015));
      put('amber', block(0.12, 0.05, 0.06, s * 0.75, 2.47, -1.02, 0.015));
      put('rubber', block(0.36, 0.42, 0.02, s * 0.84, 0.44, REAR + R + 0.16, 0.005));
      put(
        'livery',
        new THREE.PlaneGeometry(2.36, 0.885)
          .rotateY((s * Math.PI) / 2)
          .translate(s * (HALF + 0.003), 1.5, 0.82),
      );
      // The walls of the hold.
      put(
        'body',
        block(0.09, 2.1, TAIL - HOLD + 0.02, s * (HALF - 0.045), 1.55, (HOLD + TAIL) / 2, 0.02),
      );
    }
    put('body', block(HALF * 2, 0.09, TAIL - HOLD + 0.02, 0, 2.555, (HOLD + TAIL) / 2, 0.02));
    put('body', block(HALF * 2, 0.22, TAIL - HOLD + 0.02, 0, 0.61, (HOLD + TAIL) / 2, 0.02));
    put('hollow', block(HALF * 2 - 0.16, 1.86, 0.02, 0, 1.62, HOLD + 0.065, 0.005));
    put(
      'steel',
      block(HALF * 2 - 0.18, 0.025, TAIL - HOLD - 0.1, 0, 1.5, (HOLD + TAIL) / 2 - 0.03, 0.006),
    );
    // The windscreen: two thick panes leaning back with the cab.
    const lean = Math.atan2(0.42, 0.8);
    for (const s of sides) {
      const pane = (name: Finish, w: number, h: number, d: number) =>
        put(
          name,
          block(w, h, d, 0, 0, 0, 0.03)
            .rotateX(lean)
            .translate(s * 0.47, 1.87, -1.62),
        );
      pane('trim', 0.86, 0.66, 0.07);
      pane('glass', 0.74, 0.54, 0.085);
      put(
        'trim',
        tube(
          [v(s * 0.2, 1.52, -1.87), v(s * 0.42, 1.68, -1.79), v(s * 0.66, 1.86, -1.69)],
          0.011,
          8,
          6,
        ),
      );
    }
    // The nose: grille, bonnet creases, bumper and bull bar.
    put('trim', block(1.1, 0.42, 0.05, 0, 1.0, -2.61, 0.03));
    for (let i = 0; i < 6; i++)
      put('steel', block(1.02, 0.024, 0.05, 0, 0.84 + i * 0.064, -2.63, 0.008));
    for (const s of sides)
      put('body', block(0.03, 0.03, 0.62, s * 0.62, 1.435, -2.12, 0.012).rotateX(0));
    put('trim', block(2.2, 0.26, 0.2, 0, 0.58, -2.66, 0.05));
    put(
      'trim',
      tube(
        [v(-0.6, 0.6, -2.76), v(-0.6, 1.2, -2.8), v(0.6, 1.2, -2.8), v(0.6, 0.6, -2.76)],
        0.035,
        40,
        10,
      ),
    );
    put('trim', tube([v(-0.6, 0.9, -2.79), v(0.6, 0.9, -2.79)], 0.028, 4, 10));
    // Behind: a step, plates and the roof's vents and aerial.
    put('trim', block(2.1, 0.12, 0.3, 0, 0.47, TAIL + 0.1, 0.02));
    put('steel', block(0.52, 0.12, 0.012, 0, 0.62, TAIL + 0.03, 0.004));
    put('trim', block(0.95, 0.2, 0.8, 0, 2.7, 0.5, 0.05));
    for (let i = 0; i < 6; i++)
      put('steel', block(0.8, 0.02, 0.05, 0, 2.805, 0.22 + i * 0.11, 0.006));
    put('trim', tube([v(-0.75, 2.58, 1.4), v(-0.75, 3.2, 1.5)], 0.007, 4, 6));
    put('trim', new THREE.CylinderGeometry(0.1, 0.12, 0.05, 20).translate(0, 2.63, -0.5));
    put(
      'amber',
      new THREE.SphereGeometry(0.085, 20, 12, 0, 7, 0, 1.6)
        .scale(1, 1.4, 1)
        .translate(0, 2.65, -0.5),
    );
    build(parts, this.group);

    // Two doors at the back, each hung on its outer edge.
    for (const s of sides) {
      const door = new THREE.Group(),
        made = new Map<Finish, THREE.BufferGeometry[]>();
      const on = (name: Finish, g: THREE.BufferGeometry) => add(made, name, g);
      const w = HALF - 0.1,
        mid = (-s * w) / 2;
      on('body', block(w - 0.01, 1.78, 0.07, mid, 0, 0, 0.02));
      on('trim', block(0.44, 0.3, 0.08, mid, 0.5, 0.002, 0.03));
      on('glass', block(0.32, 0.19, 0.09, mid, 0.5, 0.003, 0.02));
      const bar = -s * (w - 0.13);
      on('steel', new THREE.CylinderGeometry(0.018, 0.018, 1.7, 12).translate(bar, 0, 0.065));
      for (const y of [-0.7, 0, 0.7]) on('steel', block(0.09, 0.06, 0.06, bar, y, 0.055, 0.01));
      on('steel', block(0.26, 0.04, 0.03, bar + s * 0.12, -0.12, 0.085, 0.01));
      for (const y of [-0.62, 0, 0.62])
        on('steel', block(0.16, 0.09, 0.05, -s * 0.08, y, 0.045, 0.012));
      for (let i = 0; i < 13; i++)
        for (const x of [0.05, w - 0.05])
          on('body', rivet.clone().translate(-s * x, -0.82 + i * 0.137, 0.036));
      build(made, door);
      door.position.set(s * (HALF - 0.1), 1.6, TAIL - 0.025);
      this.doors.push(door);
      this.group.add(door);
    }
    for (const [x, y] of [
      [-0.46, 0.72],
      [0.46, 0.72],
      [-0.46, 1.515],
      [0.46, 1.515],
    ] as const) {
      const crate = bullion();
      crate.position.set(x, y, 2.3);
      this.gold.add(crate);
    }
    this.gold.visible = false;
    this.group.add(this.gold);

    for (const z of [FRONT, REAR])
      for (const s of sides) {
        const steer = new THREE.Group(),
          spin = wheel(finish, z === REAR);
        steer.position.set(s * (z === REAR ? 0.84 : 0.9), R, z);
        if (s < 0) steer.scale.x = -1;
        steer.add(spin);
        this.group.add(steer);
        this.wheels.push({ spin, steer, front: z === FRONT });
      }
    this.group.name = 'Armored truck';
  }
  /** Roll on by `meters`, steering by `turn` radians; `open` once the doors are cracked. */
  update(dt: number, meters: number, turn: number, stopped: boolean, open: boolean) {
    this.time += dt;
    for (const { spin, steer, front } of this.wheels) {
      spin.rotation.x -= meters / R;
      if (front) steer.rotation.y += (turn - steer.rotation.y) * Math.min(1, dt * 8);
    }
    this.gold.visible = open;
    this.doors.forEach((door, i) => {
      const wide = open ? (i ? 1 : -1) * 1.95 : 0;
      door.rotation.y += (wide - door.rotation.y) * Math.min(1, dt * 2.5);
    });
    // The alarm's lamp flashes from the moment it is stopped.
    this.beacon.emissiveIntensity = stopped ? (this.time % 0.8 < 0.4 ? 4 : 0.3) : 0.8;
  }
}
