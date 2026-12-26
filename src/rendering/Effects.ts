import * as THREE from 'three';
import { terrainHeight } from '../world/Terrain.js';

const LIMIT = 520;
const CHUNKS = 90;
const SCORCHES = 14;
const GRAVITY = 13;

/** One puff of fire, smoke, dust or a spark. */
interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds before it shows, how old it is, and how old it gets. */
  wait: number;
  age: number;
  life: number;
  size: number;
  grow: number;
  /** Speed lost to the air, per second. */
  drag: number;
  /** Pull of gravity: negative rises. */
  weight: number;
  turn: number;
  spin: number;
  seed: number;
  kind: Kind;
  shade: number;
  opacity: number;
  /** Distance to the eye, for drawing far ones first. */
  depth: number;
}
type Kind = 'fire' | 'smoke' | 'dust' | 'mist' | 'spark' | 'flash';
/** A lump of road, metal or earth thrown out. */
interface Chunk {
  p: THREE.Vector3;
  v: THREE.Vector3;
  axis: THREE.Vector3;
  angle: number;
  spin: number;
  size: number;
  ttl: number;
  floor: number;
  smoking: boolean;
}

/**
 * Fire, smoke, dust, sparks and flying debris. Every puff is a quad facing the camera, all
 * in one draw call: with premultiplied colors a glowing one adds light and a sooty one
 * covers what is behind it, so a fireball cools into smoke without changing material.
 */
export class Effects {
  private readonly particles: Particle[] = [];
  private readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(LIMIT * 4), 4);
  private readonly tint = new THREE.InstancedBufferAttribute(new Float32Array(LIMIT * 4), 4);
  private readonly look = new THREE.InstancedBufferAttribute(new Float32Array(LIMIT * 4), 4);
  private readonly along = new THREE.InstancedBufferAttribute(new Float32Array(LIMIT * 3), 3);
  private readonly chunks: Chunk[] = [];
  private readonly chunkMesh: THREE.InstancedMesh;
  private readonly rings: { mesh: THREE.Mesh; age: number; scale: number }[] = [];
  private readonly scorches: { mesh: THREE.Mesh; age: number }[] = [];
  private scorch = 0;
  private readonly light = new THREE.PointLight(0xffa050, 0, 60, 1.6);
  private glow = 0;
  private readonly slot = new THREE.Object3D();
  /** The height of the ground, floor or roof under a point. */
  ground: (x: number, z: number, y: number) => number = (x, z) => terrainHeight(x, z);
  /** Share of the puffs drawn: fewer on Low. */
  density = 1;
  constructor(scene: THREE.Scene) {
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [name, attribute] of [
      ['aPlace', this.place],
      ['aTint', this.tint],
      ['aLook', this.look],
      ['aAlong', this.along],
    ] as const) {
      attribute.setUsage(THREE.DynamicDrawUsage);
      quad.setAttribute(name, attribute);
    }
    quad.instanceCount = 0;
    this.mesh = new THREE.Mesh(
      quad,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.chunkMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1, 0).scale(1, 0.6, 0.8),
      new THREE.MeshStandardMaterial({ color: 0x3a352f, roughness: 0.95 }),
      CHUNKS,
    );
    this.chunkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.chunkMesh.frustumCulled = false;
    this.chunkMesh.castShadow = true;
    this.chunkMesh.count = 0;
    scene.add(this.mesh, this.chunkMesh, this.light);
    const ring = new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(
        ring,
        new THREE.MeshBasicMaterial({
          color: 0xfff0d8,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
      mesh.visible = false;
      scene.add(mesh);
      this.rings.push({ mesh, age: 9, scale: 1 });
    }
    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const burn = scorchTexture();
    for (let i = 0; i < SCORCHES; i++) {
      const mesh = new THREE.Mesh(
        flat,
        new THREE.MeshStandardMaterial({
          color: 0x0c0a09,
          roughness: 1,
          map: burn,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -5,
          polygonOffsetUnits: -5,
        }),
      );
      mesh.visible = false;
      scene.add(mesh);
      this.scorches.push({ mesh, age: 0 });
    }
  }
  private emit(kind: Kind, at: THREE.Vector3, options: Partial<Particle>) {
    if (this.particles.length >= LIMIT) this.particles.shift();
    this.particles.push({
      x: at.x,
      y: at.y,
      z: at.z,
      vx: 0,
      vy: 0,
      vz: 0,
      wait: 0,
      age: 0,
      life: 1,
      size: 1,
      grow: 0,
      drag: 1,
      weight: 0,
      turn: Math.random() * 6.3,
      spin: (Math.random() - 0.5) * 1.2,
      seed: Math.random() * 50,
      kind,
      shade: 1,
      opacity: 1,
      depth: 0,
      ...options,
    });
  }
  private some(count: number) {
    return Math.max(1, Math.round(count * this.density));
  }
  /**
   * A high explosive going off: the flash, a fireball that boils up and cools to soot, a
   * wall of dust along the ground, sparks, thrown earth trailing smoke, a column of smoke
   * that hangs over the place, and the ground burnt black under it.
   */
  explosion(at: THREE.Vector3, scale = 1) {
    const floor = this.ground(at.x, at.z, at.y + 0.5);
    const low = at.y - floor < 3.5 * scale;
    const r = Math.random;
    this.emit('flash', at, { life: 0.13, size: 7 * scale, grow: 30 * scale, spin: 0 });
    for (let i = this.some(26); i > 0; i--) {
      const a = r() * Math.PI * 2,
        up = r(),
        out = (3 + r() * 9) * scale;
      this.emit('fire', at, {
        vx: Math.cos(a) * out * (1 - up * 0.6),
        vy: (1 + up * 11) * scale,
        vz: Math.sin(a) * out * (1 - up * 0.6),
        wait: r() * 0.07,
        life: 0.55 + r() * 0.75,
        size: (0.7 + r() * 0.9) * scale,
        grow: (2.6 + r() * 2) * scale,
        drag: 3.4,
        weight: -0.25,
      });
    }
    for (let i = this.some(20); i > 0; i--) {
      const a = r() * Math.PI * 2,
        out = r() * 2.4 * scale;
      this.emit('smoke', at, {
        x: at.x + Math.cos(a) * out * 0.6,
        y: at.y + r() * 2 * scale,
        z: at.z + Math.sin(a) * out * 0.6,
        vx: Math.cos(a) * out + 0.6,
        vy: (2.2 + r() * 5) * scale,
        vz: Math.sin(a) * out + 0.3,
        wait: 0.15 + r() * 0.5,
        life: 2.8 + r() * 3.4,
        size: (1.2 + r()) * scale,
        grow: (0.9 + r() * 0.8) * scale,
        drag: 0.9,
        weight: -0.05,
        shade: 0.05 + r() * 0.09,
        opacity: 0.75,
      });
    }
    for (let i = this.some(38); i > 0; i--) {
      const a = r() * Math.PI * 2,
        up = r() * 1.2,
        speed = (9 + r() * 22) * scale;
      this.emit('spark', at, {
        vx: Math.cos(a) * Math.cos(up) * speed,
        vy: Math.sin(up) * speed,
        vz: Math.sin(a) * Math.cos(up) * speed,
        life: 0.5 + r() * 1,
        size: 0.05 + r() * 0.05,
        drag: 0.9,
        weight: 1,
      });
    }
    if (low) {
      const base = new THREE.Vector3(at.x, floor + 0.5, at.z);
      for (let i = this.some(28); i > 0; i--) {
        const a = r() * Math.PI * 2,
          speed = (9 + r() * 9) * scale;
        this.emit('dust', base, {
          vx: Math.cos(a) * speed,
          vy: 0.4 + r() * 1.6,
          vz: Math.sin(a) * speed,
          wait: r() * 0.05,
          life: 1.1 + r() * 1.5,
          size: (0.8 + r() * 0.8) * scale,
          grow: (1.4 + r()) * scale,
          drag: 2.8,
          shade: 0.42 + r() * 0.14,
          opacity: 0.55,
        });
      }
      // Small fires left burning in the crater.
      for (let i = this.some(16); i > 0; i--) {
        const a = r() * Math.PI * 2,
          out = r() * 1.9 * scale;
        this.emit('fire', base, {
          x: at.x + Math.cos(a) * out,
          y: floor + 0.3,
          z: at.z + Math.sin(a) * out,
          vy: 1.2 + r(),
          wait: 0.5 + r() * 3,
          life: 0.5 + r() * 0.4,
          size: 0.35 + r() * 0.3,
          grow: 0.3,
          drag: 0.5,
        });
      }
      const ring = this.rings.reduce((a, b) => (a.age > b.age ? a : b));
      ring.age = 0;
      ring.scale = scale;
      ring.mesh.position.set(at.x, floor + 0.35, at.z);
      this.burn(at.x, floor, at.z, 7 * scale);
    }
    this.debris(at, floor, this.some(low ? 26 : 12), scale, low);
    this.light.position.set(at.x, at.y + 1.5, at.z);
    this.glow = 1;
    this.light.userData.scale = scale;
  }
  /** A tank's gun: a tongue of flame, the smoke after it, and dust kicked off the road. */
  muzzle(from: THREE.Vector3, way: THREE.Vector3) {
    const r = Math.random;
    this.emit('flash', from, { life: 0.08, size: 2.6, grow: 12, spin: 0 });
    for (let i = this.some(14); i > 0; i--) {
      const speed = 6 + r() * 26,
        wide = 3.5;
      this.emit('fire', from, {
        vx: way.x * speed + (r() - 0.5) * wide,
        vy: way.y * speed + (r() - 0.5) * wide,
        vz: way.z * speed + (r() - 0.5) * wide,
        life: 0.16 + r() * 0.22,
        size: 0.35 + r() * 0.3,
        grow: 3.2,
        drag: 6,
      });
    }
    for (let i = this.some(12); i > 0; i--) {
      const speed = 3 + r() * 12;
      this.emit('smoke', from, {
        vx: way.x * speed + (r() - 0.5) * 3,
        vy: way.y * speed + r() * 1.4,
        vz: way.z * speed + (r() - 0.5) * 3,
        wait: 0.05 + r() * 0.1,
        life: 0.9 + r() * 1.3,
        size: 0.5,
        grow: 1.6,
        drag: 3,
        shade: 0.5,
        opacity: 0.4,
      });
    }
    this.dust(from, 10, 5);
    this.light.position.copy(from);
    this.light.userData.scale = 0.5;
    this.glow = 0.7;
  }
  /** Metal struck or dragged: a spray of sparks thrown along (dx, dz). */
  sparks(at: THREE.Vector3, dx: number, dz: number, count: number, speed = 7) {
    const r = Math.random;
    for (let i = this.some(count); i > 0; i--)
      this.emit('spark', at, {
        vx: dx * speed * r() + (r() - 0.5) * speed * 0.9,
        vy: r() * speed * 0.6,
        vz: dz * speed * r() + (r() - 0.5) * speed * 0.9,
        life: 0.18 + r() * 0.45,
        size: 0.022 + r() * 0.02,
        drag: 0.8,
        weight: 1,
      });
  }
  /** Dust knocked up off the ground under a point. */
  dust(at: THREE.Vector3, count: number, speed = 2) {
    const r = Math.random,
      floor = this.ground(at.x, at.z, at.y + 0.5);
    for (let i = this.some(count); i > 0; i--) {
      const a = r() * Math.PI * 2;
      this.emit('dust', at, {
        y: floor + 0.2,
        vx: Math.cos(a) * speed * (0.4 + r()),
        vy: 0.3 + r() * 0.6,
        vz: Math.sin(a) * speed * (0.4 + r()),
        life: 0.6 + r() * 0.8,
        size: 0.25 + r() * 0.25,
        grow: 0.9,
        drag: 3,
        shade: 0.5,
        opacity: 0.35,
      });
    }
  }
  /** One puff of smoke, for something burning or a missile's trail. `shade`: 0 soot, 1 steam. */
  puff(at: THREE.Vector3, shade = 0.12, size = 0.6, life = 1.6, fire = false) {
    this.emit(fire ? 'fire' : 'smoke', at, {
      vx: (Math.random() - 0.5) * 0.6,
      vy: 0.9 + Math.random() * 0.8,
      vz: (Math.random() - 0.5) * 0.6,
      life,
      size,
      grow: size * 1.1,
      drag: 0.6,
      shade,
      opacity: 0.55,
    });
  }
  /** Spray from a nozzle moving at `vx`, `vz`: a pale green mist that spreads and sinks. */
  mist(at: THREE.Vector3, vx: number, vz: number) {
    const r = Math.random;
    this.emit('mist', at, {
      vx: vx * 0.35 + (r() - 0.5) * 2,
      vy: -3 - r() * 2,
      vz: vz * 0.35 + (r() - 0.5) * 2,
      life: 3 + r() * 1.4,
      size: 0.35,
      grow: 1.9 + r(),
      drag: 0.9,
      weight: 0.12,
      shade: 0.85,
      opacity: 0.34,
    });
  }
  private debris(at: THREE.Vector3, floor: number, count: number, scale: number, up: boolean) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2,
        out = (2 + Math.random() * 11) * scale;
      if (this.chunks.length >= CHUNKS) this.chunks.shift();
      this.chunks.push({
        p: new THREE.Vector3(at.x, Math.max(at.y, floor + 0.2), at.z),
        v: new THREE.Vector3(
          Math.cos(a) * out,
          (up ? 4 + Math.random() * 11 : (Math.random() - 0.3) * 8) * scale,
          Math.sin(a) * out,
        ),
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
          .addScalar(0.01)
          .normalize(),
        angle: 0,
        spin: 4 + Math.random() * 14,
        size: 0.06 + Math.random() ** 2 * 0.24,
        ttl: 5 + Math.random() * 3,
        floor,
        smoking: i < 6,
      });
    }
  }
  private burn(x: number, y: number, z: number, size: number) {
    const mark = this.scorches[this.scorch++ % SCORCHES]!;
    // Tilted with the slope it lies on.
    const e = 1.2;
    const normal = new THREE.Vector3(
      this.ground(x - e, z, y + 0.5) - this.ground(x + e, z, y + 0.5),
      2 * e,
      this.ground(x, z - e, y + 0.5) - this.ground(x, z + e, y + 0.5),
    ).normalize();
    mark.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    mark.mesh.rotateY(Math.random() * 6.3);
    mark.mesh.position.set(x, y + 0.13, z);
    mark.mesh.scale.set(size, 1, size);
    mark.mesh.visible = true;
    mark.age = 0;
  }
  /** `daylight` 0 to 1: how brightly smoke and dust are lit. */
  update(dt: number, eye: THREE.Vector3, daylight = 1) {
    this.fly(dt);
    this.glow = Math.max(0, this.glow - dt * 2.4);
    this.light.intensity = this.glow ** 2 * 900 * ((this.light.userData.scale as number) ?? 1);
    for (const ring of this.rings) {
      ring.age += dt;
      const t = ring.age / 0.42;
      ring.mesh.visible = t < 1;
      ring.mesh.scale.setScalar((1 + 17 * (1 - (1 - t) ** 2)) * ring.scale);
      (ring.mesh.material as THREE.MeshBasicMaterial).opacity = 0.4 * (1 - t) ** 2;
    }
    for (const mark of this.scorches) {
      if (!mark.mesh.visible) continue;
      mark.age += dt;
      (mark.mesh.material as THREE.MeshStandardMaterial).opacity =
        0.92 * Math.min(1, (90 - mark.age) / 15);
      mark.mesh.visible = mark.age < 90;
    }
    const live = this.particles;
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i]!;
      if (p.wait > 0) {
        p.wait -= dt;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        live.splice(i, 1);
        continue;
      }
      const keep = Math.exp(-p.drag * dt);
      p.vx *= keep;
      p.vz *= keep;
      p.vy = p.vy * keep - GRAVITY * p.weight * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      p.turn += p.spin * dt;
      p.depth = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2;
    }
    live.sort((a, b) => b.depth - a.depth);
    let n = 0;
    for (const p of live) if (p.wait <= 0) this.write(n++, p, daylight);
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    for (const attribute of [this.place, this.tint, this.look, this.along])
      attribute.needsUpdate = true;
  }
  private write(n: number, p: Particle, daylight: number) {
    const t = p.age / p.life;
    let r = 1,
      g = 1,
      b = 1,
      alpha = p.opacity,
      glow = 0;
    if (p.kind === 'fire') {
      // White hot, through orange, to soot.
      const heat = Math.max(0, 1 - t * 1.25);
      glow = Math.min(1, heat * 1.6);
      const soot = 0.05 * daylight;
      r = soot + 3.4 * heat ** 0.7;
      g = soot + 1.9 * heat ** 1.7;
      b = soot + 0.9 * heat ** 3.4;
      alpha = Math.min(1, t * 14) * (1 - t) ** 0.7 * 0.9;
    } else if (p.kind === 'flash') {
      r = 5;
      g = 4.2;
      b = 3;
      glow = 1;
      alpha = (1 - t) ** 1.5;
    } else if (p.kind === 'spark') {
      r = 4.5 * (1 - t * 0.4);
      g = 2.6 * (1 - t * 0.8);
      b = 1.1 * (1 - t);
      glow = 1;
      alpha = 1 - t * t;
    } else {
      const lit = p.shade * (0.16 + 0.84 * daylight);
      const mist = p.kind === 'mist';
      r = mist ? lit * 0.78 : p.kind === 'dust' ? lit * 1.1 : lit;
      g = lit;
      b = mist ? lit * 0.82 : p.kind === 'dust' ? lit * 0.84 : lit * 1.03;
      alpha = p.opacity * Math.min(1, t * 7) * (1 - t) ** 1.3;
    }
    this.place.setXYZW(n, p.x, p.y, p.z, p.size);
    this.tint.setXYZW(n, r, g, b, alpha);
    this.look.setXYZW(n, glow, p.turn, p.seed, p.kind === 'spark' || p.kind === 'flash' ? 1 : 0);
    if (p.kind === 'spark') this.along.setXYZ(n, p.vx, p.vy, p.vz);
    else this.along.setXYZ(n, 0, 0, 0);
  }
  private fly(dt: number) {
    let n = 0;
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i]!;
      c.ttl -= dt;
      if (c.ttl <= 0) {
        this.chunks.splice(i, 1);
        continue;
      }
      c.v.y -= GRAVITY * dt;
      c.p.addScaledVector(c.v, dt);
      c.angle += c.spin * dt;
      const rest = c.floor + c.size * 0.5;
      if (c.p.y < rest && c.v.y < 0) {
        c.floor = this.ground(c.p.x, c.p.z, c.p.y + 1);
        c.p.y = Math.max(c.p.y, c.floor + c.size * 0.5);
        c.v.y *= -0.32;
        c.v.x *= 0.55;
        c.v.z *= 0.55;
        c.spin *= 0.45;
        c.smoking = false;
        if (Math.abs(c.v.y) < 0.6) c.v.set(0, 0, 0);
      }
      if (c.smoking && Math.random() < dt * 28 * this.density) this.puff(c.p, 0.1, 0.22, 0.7);
      this.slot.position.copy(c.p);
      this.slot.quaternion.setFromAxisAngle(c.axis, c.angle);
      this.slot.scale.setScalar(c.size * Math.min(1, c.ttl));
      this.slot.updateMatrix();
      this.chunkMesh.setMatrixAt(n++, this.slot.matrix);
    }
    this.chunkMesh.count = n;
    this.chunkMesh.visible = n > 0;
    if (n) this.chunkMesh.instanceMatrix.needsUpdate = true;
  }
  /** What is in the air just now, for tests. */
  get counts() {
    return { particles: this.particles.length, chunks: this.chunks.length };
  }
}

/** Soot: dense in the middle, torn into rays at the edge. */
function scorchTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const fade = g.createRadialGradient(128, 128, 6, 128, 128, 108);
  fade.addColorStop(0, 'rgba(255,255,255,.95)');
  fade.addColorStop(0.45, 'rgba(255,255,255,.7)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 110; i++) {
    const a = Math.random() * Math.PI * 2,
      near = 20 + Math.random() * 50,
      far = near + 20 + Math.random() * 55;
    g.strokeStyle = `rgba(255,255,255,${0.08 + Math.random() * 0.25})`;
    g.lineWidth = 1 + Math.random() * 5;
    g.beginPath();
    g.moveTo(128 + Math.cos(a) * near, 128 + Math.sin(a) * near);
    g.lineTo(128 + Math.cos(a) * far, 128 + Math.sin(a) * far);
    g.stroke();
  }
  return new THREE.CanvasTexture(canvas);
}

const VERTEX = /* glsl */ `
attribute vec4 aPlace;
attribute vec4 aTint;
attribute vec4 aLook;
attribute vec3 aAlong;
varying vec2 vAt;
varying vec4 vTint;
varying vec3 vLook;
void main() {
  vAt = position.xy;
  vTint = aTint;
  vLook = vec3(aLook.x, aLook.z, aLook.w);
  vec4 view = viewMatrix * vec4(aPlace.xyz, 1.0);
  vec3 drift = (viewMatrix * vec4(aAlong, 0.0)).xyz;
  float speed = length(drift.xy);
  vec2 corner;
  if (speed > 0.01) {
    // A spark is drawn out along its flight.
    vec2 way = drift.xy / speed;
    corner = way * position.y * (aPlace.w + speed * 0.022) + vec2(way.y, -way.x) * position.x * aPlace.w;
  } else {
    float c = cos(aLook.y), s = sin(aLook.y);
    corner = mat2(c, s, -s, c) * position.xy * aPlace.w;
  }
  view.xy += corner;
  gl_Position = projectionMatrix * view;
}`;
const FRAGMENT = /* glsl */ `
varying vec2 vAt;
varying vec4 vTint;
varying vec3 vLook;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float r = length(vAt);
  if (r > 1.0) discard;
  float body, shade = 1.0;
  if (vLook.z > 0.5) body = pow(1.0 - r, 1.6);
  else {
    // Billows: the edge is eaten away by noise, and lumps catch the light from above.
    vec2 p = vAt * 2.2 + vLook.y;
    float n = noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3) * 0.15;
    body = smoothstep(1.0, 0.25, r + (n - 0.5) * 1.1) * smoothstep(1.0, 0.82, r);
    shade = 0.62 + n * 0.75;
  }
  float alpha = body * vTint.a;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vTint.rgb * shade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * (1.0 - vLook.x * 0.85));
}`;
