// Runs inside headless Chrome (see prepare-vehicles.mjs): the browser decodes Draco
// geometry and embedded textures, which plain Node cannot. Each source is rotated so its
// nose faces -Z, scaled to its real length, grounded at y = 0, merged into one mesh per
// surface, and its wheels become named pivots the game spins and steers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import {
  mergeGeometries,
  mergeVertices,
  toCreasedNormals,
} from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

const loader = new GLTFLoader();
const draco = new DRACOLoader();
draco.setDecoderPath('/three/examples/jsm/libs/draco/gltf/');
loader.setDRACOLoader(draco);

const textured = (material) =>
  ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'].some(
    (key) => material[key],
  );

/** One triangle soup per material, in the car's final frame, winding fixed if mirrored. */
function extract(mesh, transform) {
  const matrix = new THREE.Matrix4().multiplyMatrices(transform, mesh.matrixWorld);
  const mirrored = matrix.determinant() < 0;
  const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  if (!source.attributes.normal) source.computeVertexNormals();
  source.applyMatrix4(matrix);
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const groups = source.groups.length
    ? source.groups
    : [{ start: 0, count: source.attributes.position.count, materialIndex: 0 }];
  const parts = [];
  for (const group of groups) {
    const material = materials[group.materialIndex ?? 0];
    if (!material || group.count < 3) continue;
    const part = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'color']) {
      const attribute = source.attributes[name];
      if (!attribute) continue;
      if (name === 'uv' && !textured(material)) continue;
      if (name === 'color' && !material.vertexColors) continue;
      const size = attribute.itemSize;
      const array = new Float32Array(group.count * size);
      for (let i = 0; i < group.count; i++)
        for (let k = 0; k < size; k++)
          array[i * size + k] = attribute.getComponent(group.start + i, k);
      if (mirrored)
        for (let t = 0; t < group.count; t += 3)
          for (let k = 0; k < size; k++) {
            const a = (t + 1) * size + k,
              b = (t + 2) * size + k;
            [array[a], array[b]] = [array[b], array[a]];
          }
      part.setAttribute(name, new THREE.BufferAttribute(array, size));
    }
    if (textured(material) && !part.attributes.uv)
      part.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(group.count * 2), 2));
    parts.push({ material, geometry: part });
  }
  source.dispose();
  return parts;
}

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const masked = new Map();
/**
 * A photographed atlas whose body color is baked in: the paint is found by color (close to
 * the body's own hue, neither much darker nor much brighter) and written into the alpha
 * channel, which the game reads as "take the car's paint here". Alpha runs from 255 (keep
 * the photo) down to 128 (all paint), never lower, so the browser's premultiplied canvas
 * keeps the color underneath intact. The mask is softened so panel edges blend.
 */
function paintMask(texture, mask) {
  if (masked.has(texture)) return masked.get(texture);
  const image = texture.image;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  // A real maker's badge in the photo: covered with the grille beside it (in 512ths).
  for (const [x, y, w, h, dx, dy] of mask.unbadge ?? []) {
    const k = canvas.width / 512;
    const patch = g.getImageData((x + dx) * k, (y + dy) * k, w * k, h * k);
    g.putImageData(patch, x * k, y * k);
  }
  const data = g.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  // Three.js keeps colors in linear light; the canvas's pixels are sRGB, like the hex code.
  const body = new THREE.Color(mask.color).convertLinearToSRGB();
  const [br, bg, bb] = [body.r * 255, body.g * 255, body.b * 255];
  const lb = 0.299 * br + 0.587 * bg + 0.114 * bb;
  const sum = br + bg + bb;
  const [cr, cg] = [br / sum, bg / sum];
  const { width, height } = canvas;
  let weight = new Float32Array(width * height);
  for (let i = 0; i < weight.length; i++) {
    const r = px[i * 4],
      gr = px[i * 4 + 1],
      b = px[i * 4 + 2];
    const s = r + gr + b + 1e-3;
    const l = (0.299 * r + 0.587 * gr + 0.114 * b) / lb;
    const near = Math.max(0, 1 - Math.hypot(r / s - cr, gr / s - cg) / mask.tolerance);
    const dark = Math.min(1, Math.max(0, (l - 0.4) / 0.15));
    const bright = Math.min(1, Math.max(0, (mask.high - l) / 0.2));
    weight[i] = near * dark * bright;
  }
  // A 7 x 7 box blur, then a soft threshold: specks vanish and panels fill in.
  for (const horizontal of [true, false]) {
    const out = new Float32Array(weight.length);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let total = 0,
          count = 0;
        for (let k = -3; k <= 3; k++) {
          const xx = horizontal ? x + k : x,
            yy = horizontal ? y : y + k;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
          total += weight[yy * width + xx];
          count++;
        }
        out[y * width + x] = total / count;
      }
    weight = out;
  }
  for (let i = 0; i < weight.length; i++) {
    const v = Math.min(1, Math.max(0, (weight[i] * 255 - 90) / 80));
    px[i * 4 + 3] = Math.round(255 - v * 127);
  }
  g.putImageData(data, 0, 0);
  const result = new THREE.CanvasTexture(canvas);
  result.flipY = texture.flipY;
  result.colorSpace = THREE.SRGBColorSpace;
  result.userData.mimeType = 'image/png';
  // The body color's linear luminance: painted texels are shaded relative to it.
  const base =
    0.2126 * srgbToLinear(body.r) + 0.7152 * srgbToLinear(body.g) + 0.0722 * srgbToLinear(body.b);
  masked.set(texture, { map: result, base: Number(base.toFixed(4)) });
  return masked.get(texture);
}

/** Copy a loaded material's look into a plain MeshStandardMaterial (cheaper to shade). */
function standard(material) {
  const result = new THREE.MeshStandardMaterial();
  for (const key of ['name', 'color', 'map', 'emissive', 'emissiveMap', 'emissiveIntensity'])
    if (material[key] !== undefined)
      result[key] = material[key]?.isColor ? material[key].clone() : material[key];
  result.roughness = material.roughness ?? 0.6;
  result.metalness = material.metalness ?? 0;
  result.side = material.side;
  return result;
}

/** Game-ready surfaces: recolorable paint, see-through glass and glowing lamps. */
function tune(material, entry) {
  const name = material.name;
  if (entry.paint?.includes(name)) {
    const paint = new THREE.MeshPhysicalMaterial({
      name: 'paint',
      color: 0xffffff,
      map: material.map ?? null,
      metalness: 0.55,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
    });
    if (entry.paintMask && material.map) {
      // A photographed body: the paint is a mask in the atlas, not the whole surface.
      const { map, base } = paintMask(material.map, entry.paintMask);
      Object.assign(paint, { map, metalness: 0.2, roughness: 0.42, clearcoat: 0.7 });
      paint.side = material.side;
      paint.userData.paintBase = base;
      if (material.emissiveMap) {
        paint.emissiveMap = material.emissiveMap;
        paint.emissive = new THREE.Color(0xffffff);
        paint.emissiveIntensity = 0.8;
        material.emissiveMap.userData.mimeType = 'image/jpeg';
      }
    }
    return paint;
  }
  if (entry.glass?.includes(name))
    return new THREE.MeshStandardMaterial({
      name: 'glass',
      color: new THREE.Color(material.color ?? 0xffffff).multiplyScalar(0.6),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      roughness: 0.06,
      metalness: 0.25,
      side: material.side,
    });
  const result = entry.standardize ? standard(material) : material.clone();
  result.name = name || 'surface';
  if (entry.standardize && result.map) result.map.userData.mimeType = 'image/jpeg';
  if (entry.lamps?.head?.includes(name)) {
    result.name = 'headlight';
    result.emissive = new THREE.Color(0xfff1d0);
    result.emissiveIntensity = 1.4;
  }
  if (entry.lamps?.tail?.includes(name)) {
    result.name = 'taillight';
    result.emissive = new THREE.Color(0xff2a2a);
    result.emissiveIntensity = 1.1;
  }
  // Untextured flat-shaded sources read as plastic under the city's lighting.
  if (result.metalness === undefined) return result;
  if (!textured(result) && result.roughness > 0.95) result.roughness = 0.7;
  return result;
}

/**
 * Reduce a dense part to a share of its triangles with meshoptimizer, then drop the
 * vertices no triangle uses any more. Error is relative to the part's size. Dense parts
 * are untextured: they are welded by position so the simplifier sees connected panels,
 * then normals are rebuilt with creases, so panel edges stay sharp and the inner and
 * outer shells of a panel do not blend into each other.
 */
async function simplify(source, share) {
  await MeshoptSimplifier.ready;
  const welded = new THREE.BufferGeometry();
  welded.setAttribute('position', source.attributes.position);
  welded.setIndex(source.index);
  const geometry = mergeVertices(welded, 1e-4);
  source.dispose();
  const indices = new Uint32Array(geometry.index.array);
  const target = Math.floor((indices.length * share) / 3) * 3;
  const [reduced] = MeshoptSimplifier.simplify(
    indices,
    geometry.attributes.position.array,
    3,
    target,
    0.02,
  );
  const remap = new Map();
  const order = [];
  const index = new Uint32Array(reduced.length);
  for (let i = 0; i < reduced.length; i++) {
    let next = remap.get(reduced[i]);
    if (next === undefined) {
      next = order.length;
      remap.set(reduced[i], next);
      order.push(reduced[i]);
    }
    index[i] = next;
  }
  const result = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const size = attribute.itemSize;
    const array = new Float32Array(order.length * size);
    order.forEach((source, i) => {
      for (let k = 0; k < size; k++) array[i * size + k] = attribute.getComponent(source, k);
    });
    result.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  result.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.dispose();
  const creased = toCreasedNormals(result, Math.PI / 6);
  result.dispose();
  return mergeVertices(creased, 1e-4);
}

/**
 * A maker's badge modelled as pieces of its own on the bodywork: every connected piece lying
 * wholly inside one of the boxes ([x, y, z, x, y, z] in meters on the finished car) is cut out.
 */
function unbadge(geometry, boxes) {
  const position = geometry.attributes.position;
  const index = geometry.index
    ? [...geometry.index.array]
    : Array.from({ length: position.count }, (_, i) => i);
  const parent = Array.from({ length: position.count }, (_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const places = new Map();
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)]
      .map((v) => Math.round(v * 1e4))
      .join();
    if (places.has(key)) parent[find(i)] = find(places.get(key));
    else places.set(key, i);
  }
  for (let t = 0; t < index.length; t += 3) {
    parent[find(index[t + 1])] = find(index[t]);
    parent[find(index[t + 2])] = find(index[t]);
  }
  const pieces = new Map();
  for (const i of index) {
    const root = find(i);
    if (!pieces.has(root)) pieces.set(root, new THREE.Box3());
    pieces.get(root).expandByPoint(new THREE.Vector3().fromBufferAttribute(position, i));
  }
  const areas = boxes.map(
    ([a, b, c, d, e, f]) => new THREE.Box3(new THREE.Vector3(a, b, c), new THREE.Vector3(d, e, f)),
  );
  const cut = new Set(
    [...pieces].filter(([, box]) => areas.some((area) => area.containsBox(box))).map(([r]) => r),
  );
  if (cut.size) geometry.setIndex(index.filter((i) => !cut.has(find(i))));
  return cut.size;
}

async function merge(parts, entry) {
  const bySurface = new Map();
  for (const part of parts) {
    const key = part.material.uuid;
    if (!bySurface.has(key)) bySurface.set(key, { material: part.material, geometries: [] });
    bySurface.get(key).geometries.push(part.geometry);
  }
  const meshes = [];
  for (const { material, geometries } of bySurface.values()) {
    const names = Object.keys(geometries[0].attributes).filter((name) =>
      geometries.every((g) => g.attributes[name]),
    );
    for (const g of geometries)
      for (const name of Object.keys(g.attributes))
        if (!names.includes(name)) g.deleteAttribute(name);
    let geometry = mergeVertices(mergeGeometries(geometries), 1e-4);
    geometries.forEach((g) => g.dispose());
    if (entry.simplify && geometry.index.count > 6000)
      geometry = await simplify(geometry, entry.simplify);
    meshes.push(new THREE.Mesh(geometry, tune(material, entry)));
  }
  return meshes;
}

/**
 * The steering wheel as its own pivot, STEERING, whose local z is the column: the game
 * turns it about that axis. The column is the direction the rim's vertices vary least in
 * (the rim's two long axes span its plane), pointing back toward the driver.
 */
async function steeringWheel(parts, entry) {
  const points = [];
  for (const part of parts) {
    const position = part.geometry.attributes.position;
    for (let i = 0; i < position.count; i++)
      points.push(new THREE.Vector3().fromBufferAttribute(position, i));
  }
  const center = points
    .reduce((sum, p) => sum.add(p), new THREE.Vector3())
    .divideScalar(points.length);
  const c = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of points) {
    const d = [p.x - center.x, p.y - center.y, p.z - center.z];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) c[i * 3 + j] += d[i] * d[j];
  }
  const multiply = (m, v) =>
    new THREE.Vector3(
      m[0] * v.x + m[1] * v.y + m[2] * v.z,
      m[3] * v.x + m[4] * v.y + m[5] * v.z,
      m[6] * v.x + m[7] * v.y + m[8] * v.z,
    );
  const dominant = (m, seed) => {
    let v = seed.clone().normalize();
    for (let k = 0; k < 64; k++) v = multiply(m, v).normalize();
    return v;
  };
  const first = dominant(c, new THREE.Vector3(1, 0.3, 0.2));
  const lambda = multiply(c, first).dot(first);
  const deflated = c.map(
    (value, k) =>
      value -
      lambda * [first.x, first.y, first.z][Math.floor(k / 3)] * [first.x, first.y, first.z][k % 3],
  );
  const second = dominant(deflated, new THREE.Vector3(0.2, 1, 0.3));
  const axis = new THREE.Vector3().crossVectors(first, second).normalize();
  if (axis.z < 0) axis.negate();
  const orientation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
  const inverse = orientation.clone().invert();
  for (const part of parts)
    part.geometry.translate(-center.x, -center.y, -center.z).applyQuaternion(inverse);
  const group = new THREE.Group();
  group.name = 'STEERING';
  group.position.copy(center);
  group.quaternion.copy(orientation);
  group.add(...(await merge(parts, entry)));
  return group;
}

window.convertVehicle = async (entry) => {
  const gltf = await loader.loadAsync(`/${entry.supplied ? 'supplied' : 'sources'}/${entry.file}`);
  const scene = gltf.scene;
  scene.rotation.y = entry.rotateY ?? 0;
  scene.updateMatrixWorld(true);
  const drop = entry.drop ? new RegExp(entry.drop) : null;
  const wheelPattern = entry.wheels ? new RegExp(entry.wheels) : null;
  const steeringPattern = entry.steering ? new RegExp(entry.steering) : null;
  const kept = [];
  scene.traverse((object) => {
    if (!object.isMesh || !object.visible) return;
    let wheel = null,
      steering = false;
    for (let node = object; node && node !== scene; node = node.parent) {
      if (drop?.test(node.name)) return;
      // The outermost match: multi-material meshes load as a group of same-named parts.
      if (wheelPattern?.test(node.name)) wheel = node;
      if (steeringPattern?.test(node.name)) steering = true;
    }
    kept.push({ mesh: object, wheel, steering });
  });
  const bounds = new THREE.Box3();
  for (const { mesh } of kept) {
    mesh.geometry.computeBoundingBox();
    bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
  }
  const size = bounds.getSize(new THREE.Vector3());
  const scale = entry.length / size.z;
  const center = bounds.getCenter(new THREE.Vector3());
  const transform = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z));
  // Toy-proportioned sources are narrowed and lowered; wheels shrink uniformly instead, so
  // they stay round and still meet the ground inside their (equally lowered) arches.
  const squash = { x: entry.squash?.x ?? 1, y: entry.squash?.y ?? 1 };
  const wheelShrink = Math.min(squash.x, squash.y);
  const bodyTransform = new THREE.Matrix4().makeScale(squash.x, squash.y, 1).multiply(transform);

  const body = [];
  const steeringParts = [];
  const wheels = new Map();
  for (const { mesh, wheel, steering } of kept) {
    const parts = extract(mesh, wheel ? transform : bodyTransform);
    if (steering) steeringParts.push(...parts);
    else if (wheel) {
      if (!wheels.has(wheel)) wheels.set(wheel, []);
      wheels.get(wheel).push(...parts);
    } else body.push(...parts);
  }
  if (entry.badges) {
    const cut = body.reduce((n, part) => n + unbadge(part.geometry, entry.badges), 0);
    if (!cut) throw new Error(`${entry.kind}: no badge found where one should be`);
  }
  const car = new THREE.Group();
  car.name = `Vehicle_${entry.kind}`;
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'BODY';
  bodyGroup.add(...(await merge(body, entry)));
  car.add(bodyGroup);
  if (steeringParts.length) car.add(await steeringWheel(steeringParts, entry));
  let wheelRadius = 0;
  const corners = new Set();
  for (const parts of wheels.values()) {
    const box = new THREE.Box3();
    for (const part of parts) {
      part.geometry.computeBoundingBox();
      box.union(part.geometry.boundingBox);
    }
    const pivot = box.getCenter(new THREE.Vector3());
    for (const part of parts)
      part.geometry
        .translate(-pivot.x, -pivot.y, -pivot.z)
        .scale(wheelShrink, wheelShrink, wheelShrink);
    box.min.multiplyScalar(wheelShrink);
    box.max.multiplyScalar(wheelShrink);
    pivot.x *= squash.x;
    pivot.y *= squash.y;
    const group = new THREE.Group();
    const corner =
      wheels.size === 2
        ? pivot.z < 0
          ? 'F'
          : 'R'
        : `${pivot.z < 0 ? 'F' : 'R'}${pivot.x < 0 ? 'L' : 'R'}`;
    if (corners.has(corner)) throw new Error(`${entry.kind}: two wheels at corner ${corner}`);
    corners.add(corner);
    group.name = `WHEEL_${corner}`;
    group.position.copy(pivot);
    group.add(...(await merge(parts, entry)));
    car.add(group);
    wheelRadius = Math.max(wheelRadius, (box.max.y - box.min.y) / 2);
  }
  // The highest point of the roof: police light bars and ambulance beacons sit there.
  const top = { y: -Infinity, x: 0, z: 0, n: 0 };
  bodyGroup.traverse((object) => {
    if (!object.isMesh) return;
    const position = object.geometry.attributes.position;
    for (let i = 0; i < position.count; i++) top.y = Math.max(top.y, position.getY(i));
  });
  bodyGroup.traverse((object) => {
    if (!object.isMesh) return;
    const position = object.geometry.attributes.position;
    for (let i = 0; i < position.count; i++)
      if (position.getY(i) > top.y - 0.06) {
        top.x += position.getX(i);
        top.z += position.getZ(i);
        top.n++;
      }
  });
  car.userData = {
    roof: [top.x / top.n, top.y, top.z / top.n].map((v) => Number(v.toFixed(3))),
    source: entry.title,
    author: entry.author,
    license: entry.license,
    wheelRadius: Number(wheelRadius.toFixed(3)),
    size: [size.x * scale * squash.x, size.y * scale * squash.y, entry.length].map((v) =>
      Number(v.toFixed(3)),
    ),
  };
  let triangles = 0;
  car.traverse((object) => {
    if (object.isMesh) triangles += object.geometry.index.count / 3;
  });
  const glb = await new GLTFExporter().parseAsync(car, { binary: true, maxTextureSize: 512 });
  const bytes = new Uint8Array(glb);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return {
    glb: btoa(binary),
    triangles,
    wheels: [...corners],
    size: car.userData.size,
    wheelRadius: car.userData.wheelRadius,
    roof: car.userData.roof,
  };
};
window.converterReady = true;
