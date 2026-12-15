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

/** Game-ready surfaces: recolorable paint, see-through glass and glowing lamps. */
function tune(material, entry) {
  const name = material.name;
  if (entry.paint?.includes(name))
    return new THREE.MeshPhysicalMaterial({
      name: 'paint',
      color: 0xffffff,
      map: material.map ?? null,
      metalness: 0.55,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
    });
  const result = material.clone();
  result.name = name || 'surface';
  if (entry.glass?.includes(name)) {
    result.name = 'glass';
    result.transparent = true;
    result.opacity = 0.5;
    result.depthWrite = false;
    result.roughness = 0.06;
    result.metalness = 0.25;
    result.color.multiplyScalar(0.6);
  }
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

window.convertVehicle = async (entry) => {
  const gltf = await loader.loadAsync(`/sources/${entry.file}`);
  const scene = gltf.scene;
  scene.rotation.y = entry.rotateY ?? 0;
  scene.updateMatrixWorld(true);
  const drop = entry.drop ? new RegExp(entry.drop) : null;
  const wheelPattern = entry.wheels ? new RegExp(entry.wheels) : null;
  const kept = [];
  scene.traverse((object) => {
    if (!object.isMesh || !object.visible) return;
    let wheel = null;
    for (let node = object; node && node !== scene; node = node.parent) {
      if (drop?.test(node.name)) return;
      // The outermost match: multi-material meshes load as a group of same-named parts.
      if (wheelPattern?.test(node.name)) wheel = node;
    }
    kept.push({ mesh: object, wheel });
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
  const wheels = new Map();
  for (const { mesh, wheel } of kept) {
    const parts = extract(mesh, wheel ? transform : bodyTransform);
    if (wheel) {
      if (!wheels.has(wheel)) wheels.set(wheel, []);
      wheels.get(wheel).push(...parts);
    } else body.push(...parts);
  }
  const car = new THREE.Group();
  car.name = `Vehicle_${entry.kind}`;
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'BODY';
  bodyGroup.add(...(await merge(body, entry)));
  car.add(bodyGroup);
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
