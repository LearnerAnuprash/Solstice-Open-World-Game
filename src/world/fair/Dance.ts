import * as THREE from 'three';
import { drawn } from '../../entities/ModelKit.js';
import { Kit } from './Kit.js';
import { DANCE } from './Grounds.js';
import { dragonHead } from './MoreRides.js';
import { GILT } from './Palace.js';
import { Fleet } from './Ride.js';

/** How fast the dragon runs, m/s, how long it is, and who carries it. */
const PACE = 2.5,
  LINKS = 46,
  LINK = 0.4,
  /** Rings of the body's silk, and corners in each. */
  RINGS = 150,
  AROUND = 20,
  /** The one with the pearl runs this far ahead of its nose, m. */
  LURE = 3.1;
export const DANCERS = 10;
const MIDDLE = 6.4;

/** Where the dance has got to `s` meters along: round the circle, weaving in and out. */
function trail(s: number, out: THREE.Vector3) {
  const a = s / MIDDLE;
  const r = MIDDLE + 1.9 * Math.sin(a * 2.5) + 0.7 * Math.sin(a * 5.5 + 1);
  return out.set(DANCE.x + Math.cos(a) * r, 0, DANCE.z + Math.sin(a) * r);
}
/** How high the body is carried there, rippling from the head back. */
const height = (clock: number, back: number) =>
  2.25 + 0.42 * Math.sin(clock * 3.1 - back * 0.72) + 0.16 * Math.sin(clock * 1.3 + back * 0.3);

const STEP = (LINKS * LINK) / (RINGS - 1);
const CORNERS = Array.from({ length: AROUND + 1 }, (_, i) => {
  const a = (i / AROUND) * Math.PI * 2;
  return { sin: Math.sin(a), cos: Math.cos(a) };
});
const p = new THREE.Vector3(),
  q = new THREE.Vector3(),
  z = new THREE.Vector3(),
  x = new THREE.Vector3(),
  y = new THREE.Vector3(),
  matrix = new THREE.Matrix4(),
  size = new THREE.Vector3();
/** Meters back from the nose that each of them carries: the first has the pearl. */
const carries = (i: number) => (i ? 0.9 + ((i - 1) * (LINKS * LINK - 2.4)) / (DANCERS - 2) : -LURE);

/** Where a dancer runs, for `People`: `top` is what their pole holds up. */
export function dancer(clock: number, i: number, out: { x: number; z: number; angle: number }) {
  const at = clock * PACE - carries(i);
  trail(at, p);
  trail(at + 0.4, q);
  out.x = p.x;
  out.z = p.z;
  out.angle = Math.atan2(p.x - q.x, p.z - q.z);
  return PACE;
}

/** The dragon the troupe dances: a silk body in links along the path its head took. */
export class DragonDance {
  readonly group = new THREE.Group();
  private readonly silk = new THREE.BufferGeometry();
  private readonly comb = new THREE.BufferGeometry();
  private readonly poles: Fleet;
  private readonly head = new THREE.Group();
  private readonly pearl = new THREE.Group();
  constructor() {
    this.group.name = 'Dragon dance';
    this.sew();
    this.poles = new Fleet(this.group, new Array<number>(DANCERS).fill(0xffffff), (kit) => {
      kit.cyl(0.02, 0.022, 1, 0x8a2a1a, 0, 0.5, 0, 8, 'wood');
      for (const h of [0.12, 0.42]) kit.cyl(0.026, 0.026, 0.12, GILT, 0, h, 0, 8, 'gloss');
    });
    const kit = new Kit();
    kit.in({ y: -0.62, z: 0.1, sx: 0.8, sy: 0.8, sz: 0.8 }, () => dragonHead(kit, false));
    kit.build(this.head, { name: 'Dragon dance' });
    const ball = new Kit();
    ball.ball(0.24, 0xffc46a, 0, 0, 0, 'silk');
    for (let i = 0; i < 6; i++)
      ball.in({ ry: (i / 6) * Math.PI }, () => ball.ring(0.25, 0.012, GILT, {}, 'gloss'));
    for (let i = 0; i < 9; i++)
      ball.in({ ry: (i / 9) * 6.283, rz: 0.5 }, () =>
        ball.quads(
          [
            [
              [0.24, -0.05, 0],
              [0.24, 0.05, 0],
            ],
            [
              [0.46, 0.1, 0.05],
              [0.42, 0.18, 0.05],
            ],
          ],
          i % 2 ? 0xe8582a : 0xf2b32c,
          'silk',
        ),
      );
    ball.build(this.pearl, { name: 'Dragon dance' });
    this.group.add(this.head, this.pearl);
  }
  /** A thing at `back` meters behind the nose, looking along the way it is going. */
  private place(clock: number, back: number, scale = 1) {
    const s = clock * PACE - back;
    trail(s, p).y = height(clock, back);
    trail(s + 0.3, q).y = height(clock, back - 0.3);
    z.subVectors(p, q).normalize();
    x.crossVectors(y.set(0, 1, 0), z).normalize();
    y.crossVectors(z, x);
    return matrix
      .makeBasis(x, y, z)
      .scale(size.set(scale, scale, 1))
      .setPosition(p);
  }
  /** The body in one piece, a tube of painted silk, and the comb of flame down its back. */
  private sew() {
    const uv: number[] = [],
      index: number[] = [];
    for (let j = 0; j < RINGS; j++)
      for (let i = 0; i <= AROUND; i++) {
        uv.push(i / AROUND, (j * STEP) / REPEAT);
        if (j && i) {
          const c = j * (AROUND + 1) + i;
          index.push(c - AROUND - 2, c - 1, c - AROUND - 1, c - AROUND - 1, c - 1, c);
        }
      }
    const count = RINGS * (AROUND + 1);
    const moving = (n: number) =>
      new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.silk.setAttribute('position', moving(count));
    this.silk.setAttribute('normal', moving(count));
    this.silk.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.silk.setIndex(index);
    const paint = scales();
    if (paint) {
      paint.wrapS = paint.wrapT = THREE.RepeatWrapping;
      paint.anisotropy = 4;
    }
    const cloth = new THREE.MeshStandardMaterial({
      map: paint,
      roughness: 0.45,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const combs: number[] = [],
      color: number[] = [];
    const low = new THREE.Color(0xb3261c),
      high = new THREE.Color(0xf5a52c);
    for (let j = 0; j < RINGS; j++) {
      color.push(...low.toArray(), ...high.toArray());
      if (j) combs.push(j * 2 - 2, j * 2, j * 2 - 1, j * 2 - 1, j * 2, j * 2 + 1);
    }
    this.comb.setAttribute('position', moving(RINGS * 2));
    this.comb.setAttribute('normal', moving(RINGS * 2));
    this.comb.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    this.comb.setIndex(combs);
    const flame = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
    for (const [geometry, material] of [
      [this.silk, cloth],
      [this.comb, flame],
    ] as const) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      // It never leaves the ring, so where it is needs no working out.
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(DANCE.x, 2, DANCE.z), 14);
      this.group.add(mesh);
    }
  }
  private ripple(clock: number) {
    const at = this.silk.getAttribute('position') as THREE.BufferAttribute,
      out = this.silk.getAttribute('normal') as THREE.BufferAttribute,
      fin = this.comb.getAttribute('position') as THREE.BufferAttribute,
      side = this.comb.getAttribute('normal') as THREE.BufferAttribute;
    for (let j = 0; j < RINGS; j++) {
      const back = 0.3 + j * STEP,
        k = j / (RINGS - 1);
      this.place(clock, back);
      // Thinner toward the tail, and drawn in between the hoops that hold it open.
      const thick = (1 - 1.5 * Math.max(0, k - 0.45) ** 1.3) * (1 - Math.max(0, k - 0.97) * 26);
      const r = 0.335 * Math.max(0.03, thick) * (1 + 0.05 * Math.cos((back / LINK) * Math.PI * 2));
      for (let i = 0; i <= AROUND; i++) {
        const { sin, cos } = CORNERS[i]!;
        const n = j * (AROUND + 1) + i;
        const nx = x.x * sin - y.x * cos,
          ny = x.y * sin - y.y * cos,
          nz = x.z * sin - y.z * cos;
        out.setXYZ(n, nx, ny, nz);
        at.setXYZ(n, p.x + nx * r, p.y + ny * r * 1.05, p.z + nz * r);
      }
      // Tongues of flame, blown back.
      const tooth = ((back / 0.36) % 1) ** 1.6;
      const top = r + (0.07 + 0.24 * tooth) * Math.max(0.12, thick);
      const lean = Math.sin(clock * 7 - back * 3) * 0.03;
      fin.setXYZ(j * 2, p.x + y.x * r * 0.98, p.y + y.y * r * 0.98, p.z + y.z * r * 0.98);
      fin.setXYZ(
        j * 2 + 1,
        p.x + y.x * top + z.x * 0.1 * tooth + x.x * lean,
        p.y + y.y * top + z.y * 0.1 * tooth + x.y * lean,
        p.z + y.z * top + z.z * 0.1 * tooth + x.z * lean,
      );
      side.setXYZ(j * 2, x.x, x.y, x.z);
      side.setXYZ(j * 2 + 1, x.x, x.y, x.z);
    }
    for (const attribute of [at, out, fin, side]) attribute.needsUpdate = true;
  }
  /** Whether the dragon still has its pearl: a crew looking for it sees that it does not. */
  set robbed(gone: boolean) {
    this.pearl.visible = !gone;
  }
  update(clock: number) {
    this.ripple(clock);
    this.place(clock, 0).decompose(this.head.position, this.head.quaternion, size);
    // It shakes its head and snaps at the pearl.
    this.head.rotateZ(Math.sin(clock * 2.3) * 0.22);
    this.head.rotateX(Math.sin(clock * 4.1) * 0.1);
    trail(clock * PACE + LURE, p);
    this.pearl.position.set(p.x, 2.35 + 0.3 * Math.sin(clock * 2.6), p.z);
    this.pearl.rotation.y = clock * 3;
    for (let i = 0; i < DANCERS; i++) {
      const back = carries(i);
      const top = i ? height(clock, back) - 0.2 : this.pearl.position.y;
      const s = clock * PACE - back;
      trail(s, p);
      trail(s + 0.32, q);
      // Held out in front, leaning back to what it carries.
      const foot = 0.95;
      y.set(p.x - q.x, top - foot, p.z - q.z);
      q.y = foot;
      const long = y.length();
      y.normalize();
      x.set(1, 0, 0).addScaledVector(y, -y.x).normalize();
      z.crossVectors(x, y);
      this.poles.set(
        i,
        matrix
          .makeBasis(x, y, z)
          .scale(size.set(1, long, 1))
          .setPosition(q),
      );
    }
  }
}
/** Meters of the body that the painting covers before it starts again. */
const REPEAT = 0.7;
/** Silk painted with scales: once round the body across, `REPEAT` meters of it down. */
function scales() {
  return drawn(512, 256, (g) => {
    const W = 512,
      H = 256,
      rows = 6,
      across = 26;
    g.fillStyle = '#0f5a36';
    g.fillRect(0, 0, W, H);
    const w = W / across,
      h = H / rows;
    // From the back forward, so each lies over the next; twice round, so the ends meet.
    for (let row = rows + 1; row >= -1; row--)
      for (let i = -1; i <= across; i++) {
        const x = (i + (((row % 2) + 2) % 2 ? 0.5 : 0) + 0.5) * w,
          y = row * h;
        const shade = g.createLinearGradient(0, y - h * 0.4, 0, y + h * 1.25);
        shade.addColorStop(0, '#126a40');
        shade.addColorStop(0.65, '#2b9a63');
        shade.addColorStop(1, '#8fd9a0');
        g.beginPath();
        g.moveTo(x - w * 0.56, y - h * 0.4);
        g.lineTo(x - w * 0.56, y + h * 0.5);
        g.quadraticCurveTo(x - w * 0.4, y + h * 1.15, x, y + h * 1.3);
        g.quadraticCurveTo(x + w * 0.4, y + h * 1.15, x + w * 0.56, y + h * 0.5);
        g.lineTo(x + w * 0.56, y - h * 0.4);
        g.closePath();
        g.fillStyle = shade;
        g.fill();
        g.lineWidth = 2.2;
        g.strokeStyle = i % 2 ? '#d9b04a' : '#0b4428';
        g.stroke();
      }
    // The belly in gold plates, hemmed in red. The seam runs along its middle.
    for (const [from, to] of [
      [0, 0.15],
      [0.85, 1],
    ] as const) {
      for (let k = 0; k < 4; k++) {
        const y = (k * H) / 4;
        const plate = g.createLinearGradient(0, y, 0, y + H / 4);
        plate.addColorStop(0, '#c08a2e');
        plate.addColorStop(0.8, '#f0cd6c');
        plate.addColorStop(1, '#8a5a1c');
        g.fillStyle = plate;
        g.fillRect(from * W, y, (to - from) * W, H / 4);
      }
      g.fillStyle = '#b3221f';
      g.fillRect((from ? from - 0.022 : to - 0.008) * W, 0, 0.03 * W, H);
    }
  });
}
