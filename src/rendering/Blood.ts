import * as THREE from 'three';

const DROPS = 260;
const MARKS = 90;
const GRAVITY = 13;

interface Drop {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  /** Height of the ground under where it was shed. */
  floor: number;
  ttl: number;
}
interface Mark {
  x: number;
  y: number;
  z: number;
  size: number;
  /** Size it is still growing to: a pool spreads, a splash is there at once. */
  goal: number;
  stretch: number;
  turn: number;
  age: number;
  life: number;
}

/** An irregular blot: a ragged disc with satellites (a splash), or a smooth one (a pool). */
function blotTexture(splash: boolean) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  if (!g) return null;
  let seed = splash ? 11 : 29;
  const random = () => ((seed = (seed * 16807) % 2147483647) & 0xffff) / 0xffff;
  g.fillStyle = '#fff';
  const blob = (x: number, y: number, r: number, rough: number) => {
    g.beginPath();
    for (let k = 0; k <= 26; k++) {
      const a = (k / 26) * Math.PI * 2,
        reach = r * (1 - rough * 0.5 + rough * Math.abs(Math.sin(a * 3 + r) * Math.cos(a * 5 + x)));
      g.lineTo(x + Math.cos(a) * reach, y + Math.sin(a) * reach);
    }
    g.fill();
  };
  blob(64, 64, splash ? 30 : 50, splash ? 0.7 : 0.3);
  if (splash)
    for (let k = 0; k < 34; k++) {
      const a = random() * Math.PI * 2,
        d = 26 + random() * 34;
      blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1.2 + random() * (d < 42 ? 6 : 2.8), 0.4);
    }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

/**
 * Blood: drops thrown off by a blow that fall under gravity and leave splashes where they
 * land, and pools that spread under the fallen. Everything lives in three instanced
 * meshes of fixed size, so a massacre costs the same three draw calls as a scratch.
 */
export class Blood {
  private readonly drops: Drop[] = [];
  private readonly splashes: Mark[] = [];
  private readonly pools: Mark[] = [];
  private readonly dropMesh: THREE.InstancedMesh;
  private readonly splashMesh: THREE.InstancedMesh;
  private readonly poolMesh: THREE.InstancedMesh;
  private readonly slot = new THREE.Object3D();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly along = new THREE.Vector3();
  constructor(
    scene: THREE.Scene,
    /** Height of the drawn ground (or floor) under a point near height `y`. */
    private readonly ground: (x: number, z: number, y: number) => number,
  ) {
    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    };
    this.dropMesh = instanced(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0x8a0b0b, roughness: 0.25 }),
      DROPS,
    );
    const mark = (splash: boolean) => {
      const material = new THREE.MeshStandardMaterial({
        color: splash ? 0x6d0909 : 0x560606,
        roughness: splash ? 0.5 : 0.16,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const texture = blotTexture(splash);
      if (texture) {
        // White on clear: the blot's shape only, colored by the material.
        material.alphaMap = null;
        material.map = texture;
      }
      return material;
    };
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.splashMesh = instanced(flat, mark(true), MARKS);
    this.poolMesh = instanced(flat, mark(false), 40);
    for (const mesh of [this.splashMesh, this.poolMesh]) mesh.receiveShadow = true;
  }
  /**
   * A wound at (x, y, z) from a blow travelling along (dx, dz): `amount` from 0.2 (a graze)
   * to 2 (a car, a cleaving sword). Blades throw it wide; bullets throw it out ahead.
   */
  spray(x: number, y: number, z: number, dx: number, dz: number, amount = 1, wide = 0.55) {
    const length = Math.hypot(dx, dz) || 1;
    const ax = dx / length,
      az = dz / length;
    const floor = this.ground(x, z, y - 0.6);
    const count = Math.round(2 + 16 * Math.min(2, amount));
    for (let k = 0; k < count; k++) {
      const side = (Math.random() - 0.5) * 2 * wide,
        speed = (1.2 + Math.random() * 3.6) * (0.7 + 0.4 * Math.min(2, amount));
      if (this.drops.length >= DROPS) this.drops.shift();
      this.drops.push({
        x: x + (Math.random() - 0.5) * 0.12,
        y: y + (Math.random() - 0.5) * 0.18,
        z: z + (Math.random() - 0.5) * 0.12,
        vx: (ax - az * side) * speed,
        vy: 0.6 + Math.random() * 2.6,
        vz: (az + ax * side) * speed,
        size: 0.007 + Math.random() ** 2 * (0.008 + 0.012 * Math.min(1, amount)),
        floor,
        ttl: 1.6,
      });
    }
  }
  /** A splash on the ground at once: where a body is dragged or lands. */
  splash(x: number, y: number, z: number, size: number, turn = Math.random() * 6.3, stretch = 1) {
    this.mark(this.splashes, MARKS, x, this.ground(x, z, y), z, size, size, turn, stretch, 45);
  }
  /** A pool that spreads slowly under someone who will not get up. */
  pool(x: number, y: number, z: number, size = 1.1) {
    const floor = this.ground(x, z, y);
    if (this.pools.some((p) => Math.hypot(p.x - x, p.z - z) < 0.7 && p.age < 60)) return;
    this.mark(this.pools, 40, x, floor, z, 0.15, size, Math.random() * 6.3, 1, 100);
  }
  private mark(
    list: Mark[],
    limit: number,
    x: number,
    y: number,
    z: number,
    size: number,
    goal: number,
    turn: number,
    stretch: number,
    life: number,
  ) {
    if (list.length >= limit) list.shift();
    list.push({ x, y, z, size, goal, stretch, turn, age: 0, life });
  }
  update(dt: number) {
    let count = 0;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const drop = this.drops[i];
      drop.ttl -= dt;
      drop.vy -= GRAVITY * dt;
      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
      drop.z += drop.vz * dt;
      if (drop.y <= drop.floor + 0.02 || drop.ttl <= 0) {
        // Only the bigger drops leave a mark worth drawing.
        if (drop.ttl > 0 && drop.size > 0.017) {
          const run = Math.hypot(drop.vx, drop.vz);
          this.mark(
            this.splashes,
            MARKS,
            drop.x,
            drop.floor,
            drop.z,
            drop.size * 9,
            drop.size * 9,
            Math.atan2(drop.vx, drop.vz),
            1 + run * 0.25,
            45,
          );
        }
        this.drops.splice(i, 1);
        continue;
      }
      this.slot.position.set(drop.x, drop.y, drop.z);
      // Drawn out along their flight.
      this.along.set(drop.vx, drop.vy, drop.vz);
      const speed = this.along.length();
      this.slot.quaternion.setFromUnitVectors(
        this.up,
        speed > 0.01 ? this.along.divideScalar(speed) : this.up,
      );
      this.slot.scale.set(drop.size, drop.size * (1 + speed * 0.28), drop.size);
      this.slot.updateMatrix();
      this.dropMesh.setMatrixAt(count++, this.slot.matrix);
    }
    this.finish(this.dropMesh, count);
    this.lay(this.splashes, this.splashMesh, dt);
    this.lay(this.pools, this.poolMesh, dt);
  }
  private lay(marks: Mark[], mesh: THREE.InstancedMesh, dt: number) {
    let count = 0;
    for (let i = marks.length - 1; i >= 0; i--) {
      const mark = marks[i];
      mark.age += dt;
      if (mark.age > mark.life) {
        marks.splice(i, 1);
        continue;
      }
      if (mark.size < mark.goal)
        mark.size = Math.min(mark.goal, mark.size + (mark.goal - mark.size * 0.6) * 0.22 * dt);
      // Dries up at the end rather than blinking out.
      const left = Math.min(1, (mark.life - mark.age) / 4);
      this.slot.position.set(mark.x, mark.y + 0.012 + (i % 7) * 0.0012, mark.z);
      this.slot.rotation.set(0, mark.turn, 0);
      this.slot.scale.set(mark.size * left, 1, mark.size * mark.stretch * left);
      this.slot.updateMatrix();
      mesh.setMatrixAt(count++, this.slot.matrix);
    }
    this.finish(mesh, count);
  }
  private finish(mesh: THREE.InstancedMesh, count: number) {
    mesh.visible = count > 0;
    mesh.count = count;
    if (count) mesh.instanceMatrix.needsUpdate = true;
  }
  /** Drops in the air and marks on the ground, for tests. */
  get counts() {
    return { drops: this.drops.length, splashes: this.splashes.length, pools: this.pools.length };
  }
  /** Show each kind for a frame, so its shader is ready before the first blow lands. */
  revealForWarmup() {
    const meshes = [this.dropMesh, this.splashMesh, this.poolMesh];
    for (const mesh of meshes) {
      mesh.visible = true;
      mesh.count = 1;
    }
    return () => {
      for (const mesh of meshes) mesh.visible = (mesh.count = 0) > 0;
    };
  }
}
