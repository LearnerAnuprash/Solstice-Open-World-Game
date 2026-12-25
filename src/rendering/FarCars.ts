import * as THREE from 'three';
import type { VehicleKind } from '../entities/VehicleTypes.js';

/** Cars nearer than this many meters are drawn as their full models; it grows with zoom. */
export const FULL_DETAIL = 32;
/** A bike shows all its parts, and a cruiser its lettering: these keep their models longer. */
export const FULL_LONGER: ReadonlySet<VehicleKind> = new Set<VehicleKind>(['motorcycle', 'police']);
export const FULL_LONGER_DETAIL = 60;
/** Past this a car is a few hundred triangles. */
const COARSE = 85;
/** How many cars can be drawn this way at once. */
const CAPACITY = 420;
/** Kinds with lights or markings that only their own model shows. */
const OWN_MODEL: ReadonlySet<VehicleKind> = new Set<VehicleKind>([
  'ambulance',
  'policebike',
  'interceptor',
  'swat',
  'panzer',
  'helicopter',
  'policeheli',
  'policejet',
  'plane',
] as VehicleKind[]);
/** What cannot be seen through the glass from this far off. */
const HIDDEN = /interior|leather|cables|engine|carbon|breaks|kidney/i;

interface Corner {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}
export interface Triangle {
  corners: [Corner, Corner, Corner];
  /** Linear color, and how much of it is the car's own paint. */
  color: [number, number, number];
  paint: number;
  rough: number;
  glow: number;
}

type Pixels = { data: Uint8ClampedArray; width: number; height: number };
function pixelsOf(texture: THREE.Texture | null): Pixels | null {
  const image = texture?.image as (CanvasImageSource & { width: number; height: number }) | null;
  if (!image?.width) return null;
  // Textures worked out in code are already numbers.
  const raw = image as unknown as { data?: ArrayLike<number> };
  if (raw.data) {
    const { width, height } = image;
    if (raw.data.length !== width * height * 4) return null;
    return { data: Uint8ClampedArray.from(raw.data), width, height };
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(512, image.width);
  canvas.height = Math.min(512, image.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** Every triangle of a model that shows from outside, with the color it has there. */
export function trianglesOf(model: THREE.Object3D, paintable: boolean, shownOnly = false) {
  const triangles: Triangle[] = [];
  const photos = new Map<THREE.Texture, Pixels | null>();
  model.updateMatrixWorld(true);
  const toModel = model.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4(),
    normals = new THREE.Matrix3(),
    point = new THREE.Vector3(),
    normal = new THREE.Vector3(),
    color = new THREE.Color();
  const every = (visit: (object: THREE.Object3D) => void) =>
    shownOnly ? model.traverseVisible(visit) : model.traverse(visit);
  every((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material as THREE.MeshStandardMaterial;
    if (HIDDEN.test(material.name)) return;
    const geometry = object.geometry as THREE.BufferGeometry;
    const { position, normal: normalAt, uv } = geometry.attributes;
    if (!position) return;
    matrix.multiplyMatrices(toModel, object.matrixWorld);
    normals.getNormalMatrix(matrix);
    const index = geometry.index;
    const count = index ? index.count : position.count;
    const glass = /glass/i.test(material.name);
    const light = /headlight|taillight|sidelight/i.test(material.name);
    const map = glass ? null : material.map;
    if (map && !photos.has(map)) photos.set(map, pixelsOf(map));
    const photo = map ? photos.get(map) : null;
    const painted = paintable && material.name === 'paint';
    const base = material.userData.paintBase as number | undefined;
    for (let i = 0; i + 2 < count; i += 3) {
      const ids = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
      const corners = ids.map((id) => {
        point.fromBufferAttribute(position, id).applyMatrix4(matrix);
        // A body with bones, as it stands at this moment.
        if (object instanceof THREE.SkinnedMesh)
          object.getVertexPosition(id, point).applyMatrix4(matrix);
        if (normalAt) normal.fromBufferAttribute(normalAt, id).applyMatrix3(normals).normalize();
        else normal.set(0, 1, 0);
        return { x: point.x, y: point.y, z: point.z, nx: normal.x, ny: normal.y, nz: normal.z };
      }) as [Corner, Corner, Corner];
      if (object instanceof THREE.SkinnedMesh) {
        // Its own normals are for the pose it was modelled in.
        const [a, b, c] = corners;
        normal
          .set(b.x - a.x, b.y - a.y, b.z - a.z)
          .cross(point.set(c.x - a.x, c.y - a.y, c.z - a.z))
          .normalize();
        for (const corner of corners)
          [corner.nx, corner.ny, corner.nz] = [normal.x, normal.y, normal.z];
      }
      let paint = painted ? 1 : 0;
      if (glass) color.setRGB(0.012, 0.017, 0.022);
      else if (painted && !photo) color.setRGB(1, 1, 1);
      else color.copy(material.color);
      if (photo && uv) {
        const wrap = (v: number) => v - Math.floor(v);
        const u = wrap(ids.reduce((sum, id) => sum + uv.getX(id), 0) / 3),
          v = wrap(ids.reduce((sum, id) => sum + uv.getY(id), 0) / 3);
        const at =
          (Math.min(photo.height - 1, Math.floor(v * photo.height)) * photo.width +
            Math.min(photo.width - 1, Math.floor(u * photo.width))) *
          4;
        color.setRGB(
          photo.data[at]! / 255,
          photo.data[at + 1]! / 255,
          photo.data[at + 2]! / 255,
          THREE.SRGBColorSpace,
        );
        if (shownOnly) color.multiply(material.color);
        if (painted && base) {
          // As the full model's paint does it: the photo's shading over the car's color.
          paint = Math.min(1, Math.max(0, (1 - photo.data[at + 3]! / 255) * 2));
          const shade = Math.min(
            1.6,
            (color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722) / base,
          );
          color.lerp(new THREE.Color(shade, shade, shade), paint);
        } else paint = 0;
      }
      triangles.push({
        corners,
        color: [color.r, color.g, color.b],
        paint,
        rough: glass ? 0.12 : painted ? 0.32 : Math.max(0.4, material.roughness),
        glow: light ? 1 : 0,
      });
    }
  });
  return triangles;
}

/** One number for the cell a corner is in: quicker to look up than text. */
const cellOf = (c: Corner, cell: number) =>
  ((Math.round(c.x / cell) + 1024) * 2048 + Math.round(c.y / cell) + 1024) * 2048 +
  Math.round(c.z / cell) +
  1024;
/** Which of six ways a corner mostly faces. */
const sideOf = (c: Corner) => {
  const ax = Math.abs(c.nx),
    ay = Math.abs(c.ny),
    az = Math.abs(c.nz);
  if (ax > ay && ax > az) return c.nx > 0 ? 0 : 1;
  if (ay > az) return c.ny > 0 ? 2 : 3;
  return c.nz > 0 ? 4 : 5;
};

/**
 * The same shape from fewer triangles: corners within one `cell` become one point, and
 * triangles that shrink to nothing go. Edges stay sharp: normals only blend with others
 * that face the same way.
 */
function simplify(triangles: readonly Triangle[], cell: number): Triangle[] {
  const kept = triangles.filter(({ corners: [a, b, c] }) => {
    const ka = cellOf(a, cell),
      kb = cellOf(b, cell),
      kc = cellOf(c, cell);
    return ka !== kb && kb !== kc && ka !== kc;
  });
  const points = new Map<number, { x: number; y: number; z: number; n: number }>();
  const facing = new Map<number, THREE.Vector3>();
  for (const { corners } of kept)
    for (const c of corners) {
      const key = cellOf(c, cell);
      let point = points.get(key);
      if (!point) points.set(key, (point = { x: 0, y: 0, z: 0, n: 0 }));
      point.x += c.x;
      point.y += c.y;
      point.z += c.z;
      point.n++;
      const way = key * 6 + sideOf(c);
      let normal = facing.get(way);
      if (!normal) facing.set(way, (normal = new THREE.Vector3()));
      normal.x += c.nx;
      normal.y += c.ny;
      normal.z += c.nz;
    }
  for (const normal of facing.values()) normal.normalize();
  return kept.map((triangle) => ({
    ...triangle,
    corners: triangle.corners.map((corner) => {
      const key = cellOf(corner, cell),
        p = points.get(key)!,
        n = facing.get(key * 6 + sideOf(corner))!;
      return { x: p.x / p.n, y: p.y / p.n, z: p.z / p.n, nx: n.x, ny: n.y, nz: n.z };
    }) as [Corner, Corner, Corner],
  }));
}
/** Simplified until no more than `most` triangles are left. */
export function reduce(triangles: readonly Triangle[], most: number, start: number) {
  let cell = start;
  let shape = simplify(triangles, cell);
  while (shape.length > most && cell < 0.6) shape = simplify(shape, (cell *= 1.3));
  return shape;
}
export function geometryOf(triangles: readonly Triangle[]) {
  const position: number[] = [],
    normal: number[] = [],
    color: number[] = [],
    finish: number[] = [];
  for (const triangle of triangles)
    for (const c of triangle.corners) {
      position.push(c.x, c.y, c.z);
      normal.push(c.nx, c.ny, c.nz);
      color.push(...triangle.color);
      finish.push(triangle.paint, triangle.rough, triangle.glow);
    }
  const geometry = new THREE.BufferGeometry();
  for (const [name, values] of Object.entries({ position, normal, color, finish }))
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
  return geometry;
}

/**
 * Cars far enough away that their full models (up to 35 meshes each) would be wasted. Each
 * kind is baked once into two plain shapes with its colors in the corners, and all of them
 * together are a single draw call, each in its own paint.
 */
export class FarCars {
  private mesh: THREE.BatchedMesh | null = null;
  private readonly shapes = new Map<VehicleKind, { near: number; far: number }>();
  /** Each kind's triangles, kept until the salvage yard has had its pick of them. */
  readonly bodies = new Map<VehicleKind, readonly Triangle[]>();
  private readonly instances: number[] = [];
  private readonly worn: { shape: number; color: number }[] = [];
  private used = 0;
  private shown = 0;
  private readonly tint = new THREE.Color();
  private readonly night = { value: 0 };
  constructor(private readonly scene: THREE.Scene) {}
  /** Bake every kind that can be drawn this way, once the models are loaded. */
  prepare(models: ReadonlyMap<VehicleKind, THREE.Object3D>) {
    if (this.mesh) return;
    const baked: [VehicleKind, THREE.BufferGeometry, THREE.BufferGeometry][] = [];
    let corners = 0;
    for (const [kind, model] of models) {
      if (OWN_MODEL.has(kind)) continue;
      const triangles = trianglesOf(model, kind !== 'police');
      if (!triangles.length) continue;
      const shape = reduce(triangles, 4200, 0.045);
      this.bodies.set(kind, shape);
      const near = geometryOf(shape),
        far = geometryOf(reduce(shape, 750, 0.14));
      corners += near.attributes.position!.count + far.attributes.position!.count;
      baked.push([kind, near, far]);
    }
    if (!baked.length) return;
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.nightGlow = this.night;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec3 finish;\nvarying vec3 vFinish;',
        )
        .replace(
          '#include <color_vertex>',
          /* glsl */ `
          vFinish = finish;
          vColor = vec4( color, 1.0 );
          #ifdef USE_BATCHING_COLOR
            vColor.rgb *= mix( vec3( 1.0 ), getBatchingColor( getIndirectIndex( gl_DrawID ) ).rgb, finish.x );
          #endif`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vFinish;\nuniform float nightGlow;',
        )
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor = vFinish.y;',
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vFinish.z * ( 0.25 + 2.5 * nightGlow );',
        );
    };
    const mesh = new THREE.BatchedMesh(CAPACITY, corners, 0, material);
    mesh.name = 'Far cars';
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.sortObjects = false;
    for (const [kind, near, far] of baked) {
      this.shapes.set(kind, { near: mesh.addGeometry(near), far: mesh.addGeometry(far) });
      near.dispose();
      far.dispose();
    }
    const first = this.shapes.values().next().value!.near;
    for (let i = 0; i < CAPACITY; i++) {
      const id = mesh.addInstance(first);
      mesh.setColorAt(id, this.tint.setHex(0xffffff));
      mesh.setVisibleAt(id, false);
      this.instances.push(id);
      this.worn.push({ shape: first, color: 0xffffff });
    }
    this.mesh = mesh;
    this.scene.add(mesh);
  }
  /** Can this kind be drawn from afar, or must its own model be? */
  draws(kind: VehicleKind) {
    return this.shapes.has(kind);
  }
  /** Start a frame's cars. */
  begin(night: number) {
    this.used = 0;
    this.night.value = night;
  }
  /** Draw a car at `matrix`, `distance` meters off. False when there is no room for it. */
  add(kind: VehicleKind, color: number, matrix: THREE.Matrix4, distance: number) {
    const shape = this.shapes.get(kind);
    if (!shape || !this.mesh || this.used >= CAPACITY) return false;
    const slot = this.used++;
    const id = this.instances[slot]!,
      worn = this.worn[slot]!;
    const wanted = distance < COARSE ? shape.near : shape.far;
    if (worn.shape !== wanted) this.mesh.setGeometryIdAt(id, (worn.shape = wanted));
    if (worn.color !== color) this.mesh.setColorAt(id, this.tint.setHex((worn.color = color)));
    this.mesh.setMatrixAt(id, matrix);
    return true;
  }
  end() {
    if (!this.mesh) return;
    for (let i = this.shown; i < this.used; i++) this.mesh.setVisibleAt(this.instances[i]!, true);
    for (let i = this.used; i < this.shown; i++) this.mesh.setVisibleAt(this.instances[i]!, false);
    this.shown = this.used;
  }
  /** How many cars are drawn this way right now, for tests. */
  get count() {
    return this.shown;
  }
}
