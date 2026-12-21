// Runs inside headless Chrome (see prepare-scenery.mjs). Turns the user-supplied city packs
// into small game-ready glTF files: each piece is cut out of its source scene, turned so its
// street face looks down +Z, grounded at y = 0, merged into one mesh per surface, its
// textures shrunk and re-encoded, and its photographed shop signs painted over.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

const sources = new Map();
/** A source scene, loaded once: glTF or FBX (centimeters, scaled to meters). */
async function load(url, textures) {
  if (!sources.has(url))
    sources.set(
      url,
      (async () => {
        if (url.endsWith('.fbx')) {
          // The FBX loader hands the scene over before its textures arrive: wait for them.
          const manager = new THREE.LoadingManager();
          const settled = new Promise((resolve) => {
            manager.onLoad = resolve;
          });
          const loader = new FBXLoader(manager);
          // The packs' FBX files name their textures by the author's own paths.
          if (textures) loader.setResourcePath(textures);
          const scene = await loader.loadAsync(url);
          await settled;
          scene.updateMatrixWorld(true);
          return scene;
        }
        const gltf = await new GLTFLoader().loadAsync(url);
        gltf.scene.updateMatrixWorld(true);
        return gltf.scene;
      })(),
    );
  return sources.get(url);
}

const textured = (material) => !!material?.map;

/** Every triangle of a mesh in `transform`'s frame, split by material. */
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
    for (const name of ['position', 'normal', 'uv']) {
      const attribute = source.attributes[name];
      if (!attribute || (name === 'uv' && !textured(material))) continue;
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

/** Keep `share` of a dense surface's triangles (meshoptimizer), UVs and normals included. */
async function simplify(geometry, share) {
  await MeshoptSimplifier.ready;
  const indexed = geometry.index ? geometry : mergeVertices(geometry, 1e-5);
  const stride = 3;
  const [reduced] = MeshoptSimplifier.simplify(
    new Uint32Array(indexed.index.array),
    indexed.attributes.position.array,
    stride,
    Math.floor((indexed.index.count * share) / 3) * 3,
    0.05,
    ['LockBorder'],
  );
  indexed.setIndex(new THREE.BufferAttribute(reduced, 1));
  return indexed;
}

/** Re-encode a texture at most `size` pixels on its longer side, as JPEG or PNG. */
function shrink(texture, size, png = false) {
  const image = texture.image;
  const scale = Math.min(1, size / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(4, Math.round(image.width * scale));
  canvas.height = Math.max(4, Math.round(image.height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const result = new THREE.CanvasTexture(canvas);
  result.flipY = texture.flipY;
  result.wrapS = texture.wrapS;
  result.wrapT = texture.wrapT;
  result.colorSpace = THREE.SRGBColorSpace;
  result.userData.mimeType = png ? 'image/png' : 'image/jpeg';
  return result;
}

/** Whether an image has see-through pixels (some packs mark opaque materials transparent). */
const alphas = new WeakMap();
function hasAlpha(image) {
  if (!image) return false;
  if (alphas.has(image)) return alphas.get(image);
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(128, image.width);
  canvas.height = Math.min(128, image.height);
  const g = canvas.getContext('2d');
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) clear++;
  const result = clear > data.length / 4 / 200;
  alphas.set(image, result);
  return result;
}

const surfaces = new Map();
/**
 * The game's version of a source material: a plain MeshStandardMaterial with its map
 * shrunk. `options.size` is the map's longest side; `cutout` keeps alpha for leaves and
 * fences; a `paint(canvas)` callback repaints the map first.
 */
function surface(material, options = {}) {
  // Glass is see-through and needs no texture; leaves and fences cut out by their alpha.
  const glass = /glass/i.test(material.name) || (material.transparent && !material.map);
  const cutout =
    options.cutout ??
    (!glass &&
      !!material.map &&
      (material.transparent || material.alphaTest > 0) &&
      hasAlpha(material.map.image));
  const key = `${material.uuid}|${options.size ?? 256}|${cutout}`;
  if (surfaces.has(key)) return surfaces.get(key);
  const result = new THREE.MeshStandardMaterial({
    name: material.name || 'surface',
    color: material.color ? material.color.clone() : 0xffffff,
    roughness: options.roughness ?? Math.max(0.55, material.roughness ?? 0.85),
    metalness: options.metalness ?? Math.min(0.6, material.metalness ?? 0),
    side: options.side ?? material.side ?? THREE.FrontSide,
  });
  if (material.map?.image) {
    let map = material.map;
    if (options.paint) {
      const image = map.image;
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const g = canvas.getContext('2d');
      // FBX textures load upside down relative to their pixels; paint in image space.
      g.drawImage(image, 0, 0);
      options.paint(canvas, g);
      map = new THREE.CanvasTexture(canvas);
      map.flipY = material.map.flipY;
      map.wrapS = material.map.wrapS;
      map.wrapT = material.map.wrapT;
    }
    result.map = shrink(map, options.size ?? 256, cutout);
    // Photographs carry their own color: a tinted material would darken them.
    if (!options.keepColor) result.color.setHex(0xffffff);
  }
  if (cutout) {
    result.alphaTest = 0.5;
    result.side = THREE.DoubleSide;
  }
  if (glass) {
    result.transparent = true;
    result.map = null;
    result.color.setHex(0xdfeaf0);
    result.opacity = 0.16;
    result.depthWrite = false;
    result.roughness = 0.05;
    result.metalness = 0.1;
  }
  surfaces.set(key, result);
  return result;
}

/** Whether every UV of these geometries lies on the texture once (no repeats). */
function once(geometries) {
  for (const geometry of geometries) {
    const uv = geometry.attributes.uv;
    if (!uv) return false;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i),
        v = uv.getY(i);
      if (u < -0.02 || u > 1.02 || v < -0.02 || v > 1.02) return false;
    }
  }
  return true;
}

/**
 * Small props each come with their own little texture: those mapped onto it only once
 * are packed into one atlas of 256-pixel cells and share one material, their colors kept
 * per vertex, so a room full of them costs one draw.
 */
function atlas(bySurface, cell = 256, name = null) {
  // Opaque textures go in a JPEG atlas, leaves and fences (cut out by alpha) in a PNG one.
  for (const cutout of [false, true]) {
    const candidates = [...bySurface].filter(
      ([material, geometries]) =>
        material.map &&
        !material.transparent &&
        !!material.alphaTest === cutout &&
        once(geometries),
    );
    // glTF textures read their rows top down, FBX ones bottom up: pack one kind together.
    const flip = candidates[0]?.[0].map.flipY ?? false;
    const members = candidates.filter(([material]) => material.map.flipY === flip);
    if (members.length >= 2) pack(bySurface, members, flip, cutout, cell, name);
  }
}

function pack(bySurface, members, flip, cutout, size = 256, name = null) {
  const columns = Math.ceil(Math.sqrt(members.length));
  // At most 2048 pixels across: `size`-pixel cells (256 unless asked), smaller if many.
  const cell = Math.min(size, 2 ** Math.floor(Math.log2(2048 / columns))),
    pad = Math.max(2, cell / 64);
  const rows = Math.ceil(members.length / columns);
  const canvas = document.createElement('canvas');
  canvas.width = columns * cell;
  canvas.height = rows * cell;
  const g = canvas.getContext('2d');
  const shared = new THREE.MeshStandardMaterial({
    name: name ?? (cutout ? 'Foliage' : 'Fittings'),
    roughness: cutout ? 0.9 : 0.7,
    metalness: 0.05,
    vertexColors: true,
    ...(cutout ? { alphaTest: 0.5, side: THREE.DoubleSide } : {}),
  });
  const color = new THREE.Color();
  members.forEach(([material, geometries], k) => {
    const col = k % columns,
      row = Math.floor(k / columns);
    // Bleed the cell's edge pixels into its padding, then the texture itself.
    const image = material.map.image;
    if (!cutout) g.drawImage(image, col * cell, row * cell, cell, cell);
    g.drawImage(image, col * cell + pad, row * cell + pad, cell - pad * 2, cell - pad * 2);
    color.copy(material.color);
    for (const geometry of geometries) {
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const u = Math.min(1, Math.max(0, uv.getX(i))),
          v = Math.min(1, Math.max(0, uv.getY(i)));
        // Where the texel is in the atlas image, counted from its top row.
        const y = (row * cell + pad + (flip ? 1 - v : v) * (cell - pad * 2)) / canvas.height;
        uv.setXY(i, (col * cell + pad + u * (cell - pad * 2)) / canvas.width, flip ? 1 - y : y);
      }
      const colors = new Float32Array(uv.count * 3);
      for (let i = 0; i < uv.count; i++) colors.set([color.r, color.g, color.b], i * 3);
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    bySurface.delete(material);
    if (!bySurface.has(shared)) bySurface.set(shared, []);
    bySurface.get(shared).push(...geometries);
  });
  shared.map = new THREE.CanvasTexture(canvas);
  shared.map.flipY = flip;
  shared.map.colorSpace = THREE.SRGBColorSpace;
  shared.map.userData.mimeType = cutout ? 'image/png' : 'image/jpeg';
}

/**
 * One mesh per surface from a list of parts. `style(material)` picks the surface options;
 * surfaces denser than `dense` triangles keep `share` of them. With `pack`, small props'
 * textures share an atlas (see `atlas`).
 */
async function merge(parts, style, { dense = Infinity, share = 1, pack = false } = {}) {
  const bySurface = new Map();
  for (const part of parts) {
    const material = surface(part.material, style(part.material));
    if (!bySurface.has(material)) bySurface.set(material, []);
    bySurface.get(material).push(part.geometry);
  }
  const joined = (geometries) => {
    const names = ['position', 'normal', 'uv', 'color'].filter((name) =>
      geometries.every((g) => g.attributes[name]),
    );
    for (const g of geometries)
      for (const name of Object.keys(g.attributes))
        if (!names.includes(name)) g.deleteAttribute(name);
    return mergeVertices(mergeGeometries(geometries), 1e-5);
  };
  // Dense surfaces (bottles, cans) are thinned on their own, before any packing.
  for (const [material, geometries] of bySurface) {
    let geometry = joined(geometries);
    if (geometry.index.count / 3 > dense) geometry = await simplify(geometry, share);
    bySurface.set(material, [geometry]);
  }
  if (pack) atlas(bySurface);
  const meshes = [];
  for (const [material, geometries] of bySurface) {
    const geometry = geometries.length > 1 ? joined(geometries) : geometries[0];
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = material.name;
    meshes.push(mesh);
  }
  return meshes;
}

/** The objects under `root` whose own name or an ancestor's matches, as meshes. */
function meshesOf(root, test) {
  const found = [];
  root.traverse((object) => {
    if (!object.isMesh) return;
    for (let node = object; node; node = node.parent)
      if (test(node.name)) {
        found.push(object);
        return;
      }
  });
  return found;
}

/**
 * The frame a piece is normalized into: turned so the average normal of `facade`'s
 * triangles points down +Z, centered in x and z, standing on y = 0.
 */
function frame(meshes, facade, facing = null) {
  // Facade triangles' area by the direction they face, in 5° bins: the street face is the
  // largest (a corner building's photo may wrap round its side as well).
  const bins = new Float64Array(72);
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  for (const mesh of meshes) {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const position = geometry.attributes.position;
    const groups = geometry.groups.length
      ? geometry.groups
      : [{ start: 0, count: position.count, materialIndex: 0 }];
    for (const group of groups) {
      if (!facade(materials[group.materialIndex ?? 0]?.name ?? '')) continue;
      for (let i = group.start; i < group.start + group.count; i += 3) {
        a.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(position, i + 1).applyMatrix4(mesh.matrixWorld);
        c.fromBufferAttribute(position, i + 2).applyMatrix4(mesh.matrixWorld);
        const n = b.sub(a).cross(c.sub(a));
        const area = Math.hypot(n.x, n.z);
        if (area < 1e-9) continue;
        const bin = Math.round((Math.atan2(n.x, n.z) / (Math.PI * 2)) * 72 + 72) % 72;
        bins[bin] += area;
      }
    }
  }
  let best = 0;
  for (let k = 1; k < 72; k++) if (bins[k] > bins[best]) best = k;
  const normal =
    facing ??
    new THREE.Vector3(Math.sin((best / 72) * Math.PI * 2), 0, Math.cos((best / 72) * Math.PI * 2));
  const angle = Math.atan2(normal.x, normal.z);
  const turn = new THREE.Matrix4().makeRotationY(-angle);
  const bounds = new THREE.Box3();
  for (const mesh of meshes) {
    mesh.geometry.computeBoundingBox();
    bounds.union(
      mesh.geometry.boundingBox
        .clone()
        .applyMatrix4(new THREE.Matrix4().multiplyMatrices(turn, mesh.matrixWorld)),
    );
  }
  const center = bounds.getCenter(new THREE.Vector3());
  const transform = new THREE.Matrix4()
    .makeTranslation(-center.x, -bounds.min.y, -center.z)
    .multiply(turn);
  const size = bounds.getSize(new THREE.Vector3());
  return { transform, size, angle };
}

/**
 * Cover a facade photo's shop front: the storey above it is stretched down over the
 * shop's height as a tall parlour floor, a stone base runs under it, a belt course hides
 * the seam and a street door goes in. `band` is the share of the height (from the
 * bottom) the shop front and its signs fill, `storey` one storey's share.
 */
function residential({ band, storey, door = 0.5 }) {
  return (canvas, g) => {
    const W = canvas.width,
      H = canvas.height;
    const top = Math.round(H * (1 - band));
    const S = Math.round(H * storey);
    const plinth = Math.round(S * 0.22);
    const body = H - top - plinth;
    const copy = document.createElement('canvas');
    copy.width = W;
    copy.height = S;
    copy.getContext('2d').drawImage(canvas, 0, top - S, W, S, 0, 0, W, S);
    g.drawImage(copy, 0, 0, W, S, 0, top, W, body);
    // The base: the brick above the storey's windows, darkened like dressed stone.
    g.drawImage(copy, 0, 0, W, Math.max(4, Math.round(S / 12)), 0, H - plinth, W, plinth);
    g.fillStyle = 'rgba(70, 66, 60, 0.45)';
    g.fillRect(0, H - plinth, W, plinth);
    const sample = copy.getContext('2d').getImageData(0, 0, W, S).data;
    let r = 0,
      gr = 0,
      bl = 0;
    for (let i = 0; i < sample.length; i += 4) {
      r += sample[i];
      gr += sample[i + 1];
      bl += sample[i + 2];
    }
    const n = sample.length / 4;
    g.fillStyle = `rgb(${(r / n) * 0.8}, ${(gr / n) * 0.8}, ${(bl / n) * 0.8})`;
    g.fillRect(0, top - 3, W, 6);
    const dw = Math.round(W * 0.085),
      dh = Math.round(body * 0.78);
    const cx = Math.round(W * door),
      x0 = cx - dw / 2,
      y1 = H - plinth + 2,
      y0 = y1 - dh;
    g.fillStyle = '#968e80';
    g.fillRect(x0 - 6, y0 - 8, dw + 12, dh + 8);
    g.fillStyle = '#261e1a';
    g.fillRect(x0, y0, dw, dh);
    g.fillStyle = '#465860';
    g.fillRect(x0 + 4, y0 + 6, dw - 8, dh / 3 - 6);
    g.strokeStyle = '#3c3028';
    g.lineWidth = 2;
    for (const k of [0.45, 0.72]) g.strokeRect(x0 + 5, y0 + dh * k, dw - 10, dh / 5);
  };
}

/**
 * In the pizzeria scene every first copy of a building fronts the avenue along x = 0 (some
 * photographs also wrap, stretched, round a side wall, so the largest face can mislead).
 */
function towardAvenue(meshes) {
  const box = new THREE.Box3();
  for (const mesh of meshes) box.expandByObject(mesh);
  return new THREE.Vector3(box.getCenter(new THREE.Vector3()).x < 0 ? 1 : -1, 0, 0);
}

/**
 * Replace the photographed shop front's boxes (recessed windows, awnings, sign boards)
 * below `height` with one flat wall at the facade's plane, mapped onto the repainted
 * photo the way the wall above it is. The plane and the mapping come from the facade's
 * front-facing triangles above the shop.
 */
function flattenShopfront(parts, facadeName, height) {
  const facades = parts.filter((part) => part.material.name === facadeName);
  const centroid = (position, i) => {
    let y = 0,
      z = 0;
    for (let k = 0; k < 3; k++) {
      y += position.getY(i + k) / 3;
      z += position.getZ(i + k) / 3;
    }
    return { y, z };
  };
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  const area = (position, i) => {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1).sub(a);
    c.fromBufferAttribute(position, i + 2).sub(a);
    return b.cross(c).length() / 2;
  };
  // The wall is the plane with the most front-facing area above the shop.
  const planes = new Map();
  for (const part of facades) {
    const { position, normal } = part.geometry.attributes;
    for (let i = 0; i < position.count; i += 3) {
      const { y, z } = centroid(position, i);
      if (y < height || normal.getZ(i) < 0.95) continue;
      const key = Math.round(z * 20);
      planes.set(key, (planes.get(key) ?? 0) + area(position, i));
    }
  }
  if (!planes.size) return;
  const wall = [...planes].sort((p, q) => q[1] - p[1])[0][0] / 20;
  // Least-squares fits u = a x + b and v = c y + d over the wall's triangles above the shop.
  const fit = { x: [], u: [], y: [], v: [] };
  let x0 = Infinity,
    x1 = -Infinity;
  for (const part of facades) {
    const { position, normal, uv } = part.geometry.attributes;
    for (let i = 0; i < position.count; i += 3) {
      const { y, z } = centroid(position, i);
      if (y < height || Math.abs(z - wall) > 0.06 || normal.getZ(i) < 0.95) continue;
      for (let k = i; k < i + 3; k++) {
        fit.x.push(position.getX(k));
        fit.u.push(uv.getX(k));
        fit.y.push(position.getY(k));
        fit.v.push(uv.getY(k));
        x0 = Math.min(x0, position.getX(k));
        x1 = Math.max(x1, position.getX(k));
      }
    }
  }
  const line = (xs, ys) => {
    const n = xs.length,
      mx = xs.reduce((s, v) => s + v, 0) / n,
      my = ys.reduce((s, v) => s + v, 0) / n;
    let sxy = 0,
      sxx = 0;
    for (let i = 0; i < n; i++) {
      sxy += (xs[i] - mx) * (ys[i] - my);
      sxx += (xs[i] - mx) ** 2;
    }
    const slope = sxx ? sxy / sxx : 0;
    return (value) => my + slope * (value - mx);
  };
  const u = line(fit.x, fit.u),
    v = line(fit.y, fit.v);
  for (const part of facades) {
    const { position } = part.geometry.attributes;
    const keep = [];
    for (let i = 0; i < position.count; i += 3) {
      const { y, z } = centroid(position, i);
      if (y >= height || z < wall - 0.06) keep.push(i);
    }
    const quad = part === facades[0];
    const triangles = keep.length + (quad ? 2 : 0);
    const next = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(part.geometry.attributes)) {
      const size = attribute.itemSize;
      const array = new Float32Array(triangles * 3 * size);
      keep.forEach((start, t) => {
        for (let k = 0; k < 3 * size; k++)
          array[t * 3 * size + k] = attribute.array[start * size + k];
      });
      if (quad) {
        const corners = [
          [x0, 0],
          [x1, 0],
          [x1, height],
          [x0, 0],
          [x1, height],
          [x0, height],
        ];
        corners.forEach(([cx, cy], k) => {
          const at = (keep.length * 3 + k) * size;
          if (name === 'position') array.set([cx, cy, wall], at);
          else if (name === 'normal') array.set([0, 0, 1], at);
          else if (name === 'uv') array.set([u(cx), v(cy)], at);
        });
      }
      next.setAttribute(name, new THREE.BufferAttribute(array, size));
    }
    part.geometry = next;
  }
}

/** The pack's brownstones, their shop fronts made over (see `residential`). */
const ROWHOUSES = [
  { id: '03' },
  { id: '04', band: 0.395, storey: 0.185 },
  { id: '05', band: 0.295, storey: 0.18 },
  { id: '06', band: 0.375, storey: 0.18 },
  { id: '07', band: 0.355, storey: 0.185 },
  { id: '08', band: 0.27, storey: 0.125, door: 0.62 },
  { id: '11' },
  { id: '15', band: 0.35, storey: 0.18 },
  { id: '16', band: 0.24, storey: 0.12 },
  { id: '19', band: 0.36, storey: 0.185 },
  { id: '21', band: 0.335, storey: 0.185 },
];

async function rowhouses(source) {
  const scene = await load(source);
  const out = new THREE.Group();
  out.name = 'ROWHOUSES';
  const sizes = {};
  for (const spec of ROWHOUSES) {
    const meshes = meshesOf(scene, (name) => name === `building_${spec.id}001`);
    const facadeName = `building_${spec.id}`;
    const { transform, size } = frame(meshes, (name) => name === facadeName, towardAvenue(meshes));
    const parts = meshes.flatMap((mesh) => extract(mesh, transform));
    if (spec.band) flattenShopfront(parts, facadeName, size.y * spec.band);
    const group = new THREE.Group();
    group.name = `ROW_${spec.id}`;
    group.add(
      ...(await merge(parts, (material) =>
        material.name === facadeName
          ? { size: 512, paint: spec.band ? residential(spec) : undefined, roughness: 0.85 }
          : { size: 512, roughness: 0.92 },
      )),
    );
    group.userData.size = size.toArray().map((v) => Number(v.toFixed(2)));
    sizes[spec.id] = group.userData.size;
    out.add(group);
  }
  return { root: out, info: sizes };
}

/** What a narrow pizzeria needs, and the clutter that would only cost triangles. */
const PIZZERIA_DROP =
  /^(Can_Soda|Soft_drinks00|Sauce_capsules|B_(Mayonnaise|ketchup|mustard)|olive|olives|Flour|tongs|napkinring|Money|metal_tread)/;

async function pizzeria(source) {
  const scene = await load(source);
  // Everything in and on the pizzeria's building, nothing of the street outside it.
  const inside = (object) => {
    const box = new THREE.Box3().setFromObject(object);
    const c = box.getCenter(new THREE.Vector3());
    return c.x > -37 && c.x < -14 && c.z > -28 && c.z < -13 && c.y < 33;
  };
  const meshes = [];
  scene.traverse((object) => {
    if (
      !object.isMesh ||
      PIZZERIA_DROP.test(object.name) ||
      PIZZERIA_DROP.test(object.parent?.name ?? '')
    )
      return;
    if (inside(object)) meshes.push(object);
  });
  const shell = meshes.filter(
    (mesh) => /^building_01/.test(mesh.name) || /^building_01/.test(mesh.parent?.name ?? ''),
  );
  const { transform, size } = frame(shell, (name) => name === 'building_01', towardAvenue(shell));
  const isShell = new Set(shell);
  const outside = [],
    interior = [];
  for (const mesh of meshes)
    (isShell.has(mesh) ? outside : interior).push(...extract(mesh, transform));
  // Paint the neighbouring restaurant's sign over with the pizzeria's own.
  const sign = (canvas, g) => {
    const W = canvas.width,
      H = canvas.height;
    const x0 = Math.round(W * 0.515),
      y0 = Math.round(H * 0.64),
      y1 = Math.round(H * 0.752);
    g.fillStyle = '#1d4a3c';
    g.fillRect(x0, y0, W - x0, y1 - y0);
    g.fillStyle = '#e9dfc4';
    g.fillRect(x0, y1 - 4, W - x0, 3);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#f3ead2';
    g.font = `italic bold ${Math.round((y1 - y0) * 0.42)}px Georgia, serif`;
    g.fillText('Slice of the Bay', (x0 + W) / 2, y0 + (y1 - y0) * 0.38);
    g.font = `bold ${Math.round((y1 - y0) * 0.2)}px sans-serif`;
    g.fillText('PIZZA  ·  SLICES  ·  CALZONES', (x0 + W) / 2, y0 + (y1 - y0) * 0.78);
  };
  const style = (material) =>
    material.name === 'building_01'
      ? { size: 512, paint: sign, roughness: 0.85 }
      : /sign|Decorative|menu|Menu/i.test(material.name)
        ? { size: 256, roughness: 0.6 }
        : { size: 256 };
  const shellGroup = new THREE.Group();
  shellGroup.name = 'SHELL';
  shellGroup.add(...(await merge(outside, style)));
  const interiorGroup = new THREE.Group();
  interiorGroup.name = 'INTERIOR';
  interiorGroup.add(...(await merge(interior, style, { dense: 2500, share: 0.35, pack: true })));
  const root = new THREE.Group();
  root.name = 'PIZZERIA';
  root.add(shellGroup, interiorGroup);
  // Where things are, in the pizzeria's own frame: the game places its counter and
  // walls from these.
  const point = (pattern) => {
    const box = new THREE.Box3();
    for (const mesh of meshes)
      if (pattern.test(mesh.name) || pattern.test(mesh.parent?.name ?? ''))
        box.union(new THREE.Box3().setFromObject(mesh).applyMatrix4(transform));
    return box.isEmpty()
      ? null
      : {
          min: box.min.toArray().map((v) => +v.toFixed(2)),
          max: box.max.toArray().map((v) => +v.toFixed(2)),
        };
  };
  root.userData = {
    size: size.toArray().map((v) => Number(v.toFixed(2))),
    door: point(/^Door/),
    register: point(/^cash_register/),
    oven: point(/^Pizza_oven/),
    fridge: point(/^Refrigerator_01/),
    booths: point(/^Chair_Table/),
    kitchen: point(
      /^(Preparation_table|Stove|Dough_mixer|dough_press|Refrigerator003|washbasin|trash_can)/,
    ),
    counter: point(/^Cube0(28|31|32)$/),
    back: point(/^building_01002/),
  };
  return { root, info: root.userData };
}

/** Shell parts of the supplied house: walls, roof, windows, frames, floors and stairs. */
const HOUSE_SHELL =
  /^(Home|Window_frame|Door_frame|Garage_Door|railing_ladders|Floor|Ceiling|Glass|PlasterWhite|ConcreteBare|closet_door)/;
/** Interior doors are left open (taken out); the front door is its own part. */
const HOUSE_DOORS = /^Door(_\d+)?$/;
const HOUSE_SKIP = /^(Glass_Shower|Magazines)$/;

/** Cut a mesh's walls with level planes: the line segments where they stand at `y`. */
function cut(meshes, transform, y) {
  const segments = [];
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    n = new THREE.Vector3();
  for (const mesh of meshes) {
    const matrix = new THREE.Matrix4().multiplyMatrices(transform, mesh.matrixWorld);
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i += 3) {
      a.fromBufferAttribute(position, i).applyMatrix4(matrix);
      b.fromBufferAttribute(position, i + 1).applyMatrix4(matrix);
      c.fromBufferAttribute(position, i + 2).applyMatrix4(matrix);
      n.subVectors(b, a).cross(c.clone().sub(a)).normalize();
      if (Math.abs(n.y) > 0.5) continue;
      const points = [];
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        if ((p.y - y) * (q.y - y) > 0 || p.y === q.y) continue;
        const t = (y - p.y) / (q.y - p.y);
        points.push([p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t]);
      }
      if (points.length >= 2) segments.push([...points[0], ...points[1]]);
    }
  }
  return segments;
}

/** Wall segments as thin boxes, those along one line joined. */
function wallBoxes(segments, minY, maxY, half = 0.1) {
  const boxes = segments
    .filter(([x0, z0, x1, z1]) => Math.hypot(x1 - x0, z1 - z0) > 0.05)
    .map(([x0, z0, x1, z1]) => [
      Math.min(x0, x1) - half,
      Math.max(x0, x1) + half,
      Math.min(z0, z1) - half,
      Math.max(z0, z1) + half,
    ]);
  // Join boxes that overlap and line up (same thin side).
  let joined = true;
  while (joined) {
    joined = false;
    for (let i = 0; i < boxes.length && !joined; i++)
      for (let j = i + 1; j < boxes.length && !joined; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        const overlap =
          a[0] <= b[1] + 0.02 && b[0] <= a[1] + 0.02 && a[2] <= b[3] + 0.02 && b[2] <= a[3] + 0.02;
        if (!overlap) continue;
        const sameX = Math.abs(a[0] - b[0]) < 0.06 && Math.abs(a[1] - b[1]) < 0.06;
        const sameZ = Math.abs(a[2] - b[2]) < 0.06 && Math.abs(a[3] - b[3]) < 0.06;
        const inside =
          (a[0] >= b[0] - 0.01 &&
            a[1] <= b[1] + 0.01 &&
            a[2] >= b[2] - 0.01 &&
            a[3] <= b[3] + 0.01) ||
          (b[0] >= a[0] - 0.01 &&
            b[1] <= a[1] + 0.01 &&
            b[2] >= a[2] - 0.01 &&
            b[3] <= a[3] + 0.01);
        if (!sameX && !sameZ && !inside) continue;
        boxes[i] = [
          Math.min(a[0], b[0]),
          Math.max(a[1], b[1]),
          Math.min(a[2], b[2]),
          Math.max(a[3], b[3]),
        ];
        boxes.splice(j, 1);
        joined = true;
      }
  }
  const r = (v) => +v.toFixed(2);
  return boxes.map((box) => [...box.map(r), r(minY), r(maxY)]);
}

const r2 = (v) => +v.toFixed(2);
const boxOf = (object, transform) => {
  const box = new THREE.Box3().setFromObject(object).applyMatrix4(transform);
  return [box.min.x, box.max.x, box.min.z, box.max.z, box.min.y, box.max.y].map(r2);
};

/**
 * The supplied house: its shell, its furnishings and its garden as separate parts (the
 * game draws the furnishings only nearby), the front door on its own hinge, and its
 * walls, floors, stairs and furniture as colliders in meters, its front toward +z.
 */
async function house(source, textures) {
  const scene = await load(source, textures);
  const colliders = await load(source.replace(/House\.fbx$/, 'House_Colliders.fbx'));
  // The supplied scene is a whole street in centimeters; the detailed house's lot is
  // bounded by its hedges (x) and the pavement (z).
  const lot = { minX: -720, maxX: 1244, minZ: -2766, maxZ: 1050 };
  const center = (object) => new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
  const inLot = (p) =>
    p.x > lot.minX - 60 && p.x < lot.maxX + 60 && p.z > lot.minZ - 60 && p.z < lot.maxZ;
  const home = scene.getObjectByName('Home_016');
  const footprint = new THREE.Box3().setFromObject(home);
  const insideHouse = (p) =>
    p.x > footprint.min.x &&
    p.x < footprint.max.x &&
    p.z > footprint.min.z &&
    p.z < footprint.max.z;
  const transform = new THREE.Matrix4()
    .makeScale(0.01, 0.01, 0.01)
    .premultiply(
      new THREE.Matrix4().makeTranslation(
        -(lot.minX + lot.maxX) / 200,
        0,
        -(lot.minZ + lot.maxZ) / 200,
      ),
    );
  const shell = [],
    inside = [],
    garden = [];
  let door = null;
  const shellMaterials = new Set();
  scene.traverse((object) => {
    if (!object.isMesh || HOUSE_SKIP.test(object.name)) return;
    const p = center(object);
    if (!inLot(p)) return;
    if (HOUSE_DOORS.test(object.name)) {
      if (object.name === 'Door') door = object;
      return;
    }
    if (HOUSE_SHELL.test(object.name)) {
      shell.push(object);
      for (const material of [object.material].flat()) shellMaterials.add(material);
    } else if (insideHouse(p) && p.y < 900) inside.push(object);
    else garden.push(object);
  });
  const style = (material) =>
    /glass/i.test(material.name)
      ? {}
      : { size: shellMaterials.has(material) ? 512 : 256, roughness: 0.8 };
  const group = (name, meshes, options) =>
    merge(
      meshes.flatMap((mesh) => extract(mesh, transform)),
      style,
      options,
    ).then((parts) => {
      const g = new THREE.Group();
      g.name = name;
      g.add(...parts);
      return g;
    });
  const root = new THREE.Group();
  root.name = 'HOUSE';
  root.add(
    await group('SHELL', shell),
    await group('INTERIOR', inside, { dense: 1200, share: 0.4, pack: true }),
    await group('GARDEN', garden, { dense: 1200, share: 0.3, pack: true }),
  );
  // The front door, pivoting on its hinge (its left edge seen from outside).
  const doorBox = boxOf(door, transform);
  const hinge = new THREE.Vector3(doorBox[0], doorBox[4], (doorBox[2] + doorBox[3]) / 2);
  const leaf = await group('FRONT_DOOR', [door]);
  for (const mesh of leaf.children) mesh.geometry.translate(-hinge.x, -hinge.y, -hinge.z);
  leaf.position.copy(hinge);
  root.add(leaf);
  // Colliders.
  const byName = (pattern) => {
    const found = [];
    colliders.traverse((o) => o.isMesh && pattern.test(o.name) && found.push(o));
    return found;
  };
  const walls = byName(/^House_Collider$/);
  const floors = byName(/^colliders_floor/).map((o) => boxOf(o, transform));
  const levels = [...new Set(floors.map((f) => f[4]))].sort((a, b) => a - b);
  const ground = levels[0],
    upper = levels[levels.length - 1];
  const wallsAt = (level, top) =>
    wallBoxes(
      [0.35, 1.0, 1.7].flatMap((h) => cut(walls, transform, level + h)),
      level - 0.05,
      top,
    );
  const ramps = byName(/^Collider_Ramp/).map((o) => {
    const box = boxOf(o, transform);
    // Which way it climbs: toward the side its highest corners are on.
    const position = o.geometry.attributes.position;
    const matrix = new THREE.Matrix4().multiplyMatrices(transform, o.matrixWorld);
    const v = new THREE.Vector3();
    let hx = 0,
      hz = 0,
      count = 0;
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(matrix);
      if (v.y < box[5] - 0.05) continue;
      hx += v.x;
      hz += v.z;
      count++;
    }
    hx /= count;
    hz /= count;
    const cx = (box[0] + box[1]) / 2,
      cz = (box[2] + box[3]) / 2;
    const alongX = Math.abs(hx - cx) / (box[1] - box[0]) > Math.abs(hz - cz) / (box[3] - box[2]);
    const up = alongX ? hx > cx : hz > cz;
    const rise = box[5] - box[4];
    return { box, axis: alongX ? 'x' : 'z', y: up ? box[4] : box[5], rise: up ? rise : -rise };
  });
  const lotBox = (o) => {
    const b = boxOf(o, transform);
    return b;
  };
  const furniture = byName(/^colliders_\d+$/)
    .filter((o) => inLot(center(o)))
    .map(lotBox);
  const place = (pattern) => {
    let found = null;
    scene.traverse((o) => {
      if (!found && o.isMesh && pattern.test(o.name) && inLot(center(o)))
        found = boxOf(o, transform);
    });
    return found;
  };
  root.userData = {
    size: [(lot.maxX - lot.minX) / 100, footprint.max.y / 100, (lot.maxZ - lot.minZ) / 100].map(r2),
    footprint: boxOf(home, transform),
    levels: { ground, upper },
    walls: [
      ...wallsAt(ground, upper - 0.1),
      ...wallsAt(upper, upper + 2.7),
      // The garage doors are shut: the collider mesh leaves their openings clear.
      ...shell
        .filter((o) => /^Garage_Door/.test(o.name))
        .map((o) => {
          const [x0, x1, z0, z1, y0, y1] = boxOf(o, transform);
          const thin = x1 - x0 < z1 - z0;
          return [
            thin ? x0 - 0.08 : x0,
            thin ? x1 + 0.08 : x1,
            thin ? z0 : z0 - 0.08,
            thin ? z1 : z1 + 0.08,
            y0,
            y1,
          ].map(r2);
        }),
    ],
    floors: (() => {
      // Floors stacked at nearly one height (a floor and the ceiling under it): the top.
      const kept = [];
      for (const f of floors.sort((a, b) => b[4] - a[4]))
        if (
          !kept.some(
            (k) =>
              Math.abs(k[4] - f[4]) < 0.4 &&
              Math.abs(k[0] - f[0]) < 0.2 &&
              Math.abs(k[3] - f[3]) < 0.2,
          )
        )
          kept.push(f);
      return kept;
    })(),
    ramps,
    furniture,
    door: doorBox,
    bed: place(/^bed_01$/),
  };
  const layout = root.userData;
  root.userData = {};
  return {
    root,
    layout,
    info: { ...layout, walls: layout.walls.length, furniture: furniture.length },
  };
}

/**
 * The Vegetation pack's plants, rocks and logs the game scatters, by the game's names (its
 * own names in the pack): green ones, and the same dusted with snow for the peaks.
 */
const WILD_PICKS = {
  TREE_03: 'Tree_03_V',
  TREE_04: 'Tree_04_V',
  TREE_05: 'Tree_05_V',
  TREE_06: 'Tree_06_V',
  TREE_07: 'Tree_07_V',
  TREE_09: 'Tree_09001',
  SNOWTREE_03: 'Tree_03_N',
  SNOWTREE_04: 'Tree_04_N',
  SNOWTREE_05: 'Tree_05_N',
  SNOWTREE_06: 'Tree_06_N',
  SNOWTREE_07: 'Tree_07_N',
  SNOWTREE_09: 'Tree_09002',
  BUSH_1: 'Tree_B',
  GRASS_5: 'Grass_P005',
  GRASS_7: 'Grass_P007',
  ROCK_00: 'Rock_V',
  ROCK_02: 'Rock_02_V',
  ROCK_03: 'Rock_03_V',
  ROCK_04: 'Rock_04_V',
  ROCK_05: 'Rock_05_V',
  ROCK_06: 'Rock_06_V',
  ROCK_07: 'Rock_07_V',
  ROCK_09: 'Rock_09_V',
  ROCK_10: 'Rock_10_V',
  SNOWROCK_02: 'Rock_02_N',
  SNOWROCK_03: 'Rock_03_N',
  SNOWROCK_04: 'Rock_04_N',
  SNOWROCK_06: 'Rock_06_N',
  SNOWROCK_09: 'Rock_09_N',
  SNOWROCK_10: 'Rock_10_N',
  LOG_1: 'Trunk_01_V',
  LOG_2: 'Trunk_02_V',
  LOG_3: 'Trunk_V',
  STUMP: 'Trunk_V001',
  SNOWLOG_1: 'Trunk_01_N',
  SNOWLOG_2: 'Trunk_02_N',
  SNOWSTUMP: 'Trunk_N001',
};
/** The most triangles a tree keeps up close, and from afar (its `_FAR` twin). */
const TREE_NEAR = 2600,
  TREE_FAR = 700;

/** Keep about `share` of a surface's leaf cards: whole quads, spread over the crown. */
function thinCards(geometry, share) {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const count = source.attributes.position.count / 3;
  const step = Math.max(1, Math.round(1 / share));
  const keep = [];
  for (let t = 0; t < count; t++) if (Math.floor(t / 2) % step === 0) keep.push(t);
  const result = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const size = attribute.itemSize;
    const array = new Float32Array(keep.length * 3 * size);
    keep.forEach((t, k) =>
      array.set(attribute.array.subarray(t * 3 * size, (t + 1) * 3 * size), k * 3 * size),
    );
    result.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  return mergeVertices(result, 1e-5);
}

const tris = (geometry) => (geometry.index?.count ?? geometry.attributes.position.count) / 3;

/**
 * Plants, rocks and logs, each grounded with its trunk (or middle) at the origin. Leaves,
 * grass and logs share one atlas, the rocks another (512-pixel cells), so the game draws
 * every scattered piece of a surface in one go; bark keeps its repeating texture.
 */
async function wildPlants(scene) {
  const plants = new Map();
  const bySurface = new Map();
  const owner = new Map();
  const style = (material) => {
    const cutout = !!material.map?.image && hasAlpha(material.map.image);
    return { size: /Rock/i.test(material.name) ? 512 : 256, cutout, roughness: 0.92 };
  };
  for (const [id, name] of Object.entries(WILD_PICKS)) {
    const mesh = scene.getObjectByName(name);
    if (!mesh?.isMesh) {
      console.warn(`Vegetation: no ${name}`);
      continue;
    }
    // Grounded at the middle of its lowest half meter: a trunk's foot, a rock's middle.
    const position = mesh.geometry.attributes.position;
    const v = new THREE.Vector3();
    let minY = Infinity;
    for (let i = 0; i < position.count; i++)
      minY = Math.min(minY, v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).y);
    let sx = 0,
      sz = 0,
      n = 0;
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      if (v.y > minY + 0.5) continue;
      sx += v.x;
      sz += v.z;
      n++;
    }
    const transform = new THREE.Matrix4().makeTranslation(-sx / n, -minY, -sz / n);
    const tree = /TREE/.test(id) && !/BUSH/.test(id);
    const parts = extract(mesh, transform).map((part) => ({
      material: surface(part.material, style(part.material)),
      geometry: mergeVertices(part.geometry, 1e-5),
    }));
    const total = parts.reduce((sum, part) => sum + tris(part.geometry), 0);
    const versions = tree
      ? [
          ['', TREE_NEAR],
          ['_FAR', TREE_FAR],
        ]
      : [['', Infinity]];
    for (const [suffix, budget] of versions) {
      const share = Math.min(1, budget / total);
      const key = id + suffix;
      plants.set(key, []);
      for (const part of parts) {
        let geometry = part.geometry.clone();
        if (share < 1)
          geometry =
            part.material.alphaTest > 0
              ? thinCards(geometry, share)
              : await simplify(geometry, Math.max(share, 0.2));
        if (!bySurface.has(part.material)) bySurface.set(part.material, []);
        bySurface.get(part.material).push(geometry);
        owner.set(geometry, key);
      }
    }
  }
  // Rocks in their own atlas of bigger cells; leaves, grass and logs in the other two.
  const rocks = new Map([...bySurface].filter(([material]) => /Rock/i.test(material.name)));
  for (const material of rocks.keys()) bySurface.delete(material);
  atlas(rocks, 512, 'Rocks');
  atlas(bySurface);
  const root = new THREE.Group();
  root.name = 'PLANTS';
  const info = {};
  for (const [material, geometries] of [...bySurface, ...rocks]) {
    const byPlant = new Map();
    for (const geometry of geometries) {
      const key = owner.get(geometry);
      if (!byPlant.has(key)) byPlant.set(key, []);
      byPlant.get(key).push(geometry);
    }
    for (const [key, list] of byPlant)
      plants
        .get(key)
        .push(new THREE.Mesh(list.length > 1 ? mergeGeometries(list) : list[0], material));
  }
  for (const [key, meshes] of plants) {
    const group = new THREE.Group();
    group.name = key;
    for (const mesh of meshes) {
      mesh.name = mesh.material.name;
      group.add(mesh);
    }
    root.add(group);
    info[key] = meshes.map((m) => `${m.material.name}:${tris(m.geometry)}`).join(' ');
  }
  return { root, info };
}

/** A box of the parts under `test`, in `transform`'s frame: [minX, maxX, minZ, maxZ, minY, maxY]. */
function regionMeshes(scene, test) {
  const found = [];
  scene.traverse((object) => {
    if (!object.isMesh) return;
    const c = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
    if (test(c, object.name)) found.push(object);
  });
  return found;
}

/**
 * The log cabin: walls cut from the hut at chest height (the door left open), its floor,
 * the bed and the door leaf on its hinge.
 */
async function cabin(scene) {
  const inHut = (c, name) =>
    c.x > -32.3 && c.x < -23.7 && c.z > 44.8 && c.z < 51.1 && c.y < 8 && !/^Door002$/.test(name);
  const meshes = regionMeshes(scene, inHut);
  const hut = scene.getObjectByName('hut');
  const box = new THREE.Box3().setFromObject(hut);
  const transform = new THREE.Matrix4().makeTranslation(
    -(box.min.x + box.max.x) / 2,
    -box.min.y,
    -(box.min.z + box.max.z) / 2,
  );
  const style = (material) => ({
    size: 256,
    cutout: !!material.map?.image && hasAlpha(material.map.image),
    roughness: 0.85,
  });
  const shell = meshes.filter((m) => /^(hut|Cube018|Cube025|Cube024|Windows_C)/.test(m.name));
  const inside = meshes.filter((m) => !shell.includes(m));
  const group = async (name, list, options) => {
    const g = new THREE.Group();
    g.name = name;
    g.add(
      ...(await merge(
        list.flatMap((m) => extract(m, transform)),
        style,
        options,
      )),
    );
    return g;
  };
  const root = new THREE.Group();
  root.name = 'CABIN';
  root.add(
    await group('SHELL', shell, { pack: true }),
    await group('INTERIOR', inside, { dense: 600, share: 0.5, pack: true }),
  );
  const door = scene.getObjectByName('Door002');
  const doorBox = boxOf(door, transform);
  const leaf = await group('DOOR', [door]);
  // Hinged on its south edge, as built.
  const hinge = new THREE.Vector3((doorBox[0] + doorBox[1]) / 2, doorBox[4], doorBox[2]);
  for (const mesh of leaf.children) mesh.geometry.translate(-hinge.x, -hinge.y, -hinge.z);
  leaf.position.copy(hinge);
  root.add(leaf);
  const hutBox = boxOf(hut, transform);
  const walls = wallBoxes(cut([hut], transform, hutBox[4] + 1.2), hutBox[4], hutBox[5] - 0.4);
  const bed = boxOf(scene.getObjectByName('Bed003'), transform);
  const layout = {
    size: hutBox,
    walls,
    door: doorBox,
    bed,
    stove: boxOf(scene.getObjectByName('oven003'), transform),
  };
  return { root, layout, info: { ...layout, walls: walls.length } };
}

/**
 * The fire lookout: a timber tower with a glazed room on top, the stairs zigzagging up one
 * side. Its legs and the room's walls are cut from the model; the room keeps its furniture.
 */
async function lookoutTower(scene) {
  // The room's door is left open: its leaf is not taken.
  const inTower = (c, name) => c.x < -36.5 && c.x > -51 && c.z > 43 && c.z < 57 && name !== 'Door';
  const meshes = regionMeshes(scene, inTower);
  const all = new THREE.Box3();
  for (const m of meshes) all.expandByObject(m);
  const frameBox = new THREE.Box3().setFromObject(scene.getObjectByName('Cube046'));
  const transform = new THREE.Matrix4().makeTranslation(
    -(frameBox.min.x + frameBox.max.x) / 2,
    -all.min.y,
    -(frameBox.min.z + frameBox.max.z) / 2,
  );
  const style = (material) => ({
    size: 256,
    cutout: !!material.map?.image && hasAlpha(material.map.image),
    roughness: 0.85,
  });
  const root = new THREE.Group();
  root.name = 'LOOKOUT';
  const room = new THREE.Box3().setFromObject(scene.getObjectByName('Cube'));
  const floorY = room.min.y - all.min.y;
  const structure = meshes.filter(
    (m) => new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()).length() > 2.2,
  );
  const props = meshes.filter((m) => !structure.includes(m));
  const g1 = new THREE.Group();
  g1.name = 'SHELL';
  g1.add(
    ...(await merge(
      structure.flatMap((m) => extract(m, transform)),
      style,
      { pack: true },
    )),
  );
  const g2 = new THREE.Group();
  g2.name = 'INTERIOR';
  g2.add(
    ...(await merge(
      props.flatMap((m) => extract(m, transform)),
      style,
      { dense: 600, share: 0.5, pack: true },
    )),
  );
  root.add(g1, g2);
  const r2 = (v) => Math.round(v * 100) / 100;
  // Cross-sections gathered into boxes: what touches (within 0.3 m) is one piece.
  const clusters = (segments) => {
    const boxes = [];
    for (const [x0, z0, x1, z1] of segments) {
      const b = [Math.min(x0, x1), Math.max(x0, x1), Math.min(z0, z1), Math.max(z0, z1)];
      const hit = boxes.find(
        (c) => b[0] < c[1] + 0.3 && b[1] > c[0] - 0.3 && b[2] < c[3] + 0.3 && b[3] > c[2] - 0.3,
      );
      if (hit) {
        hit[0] = Math.min(hit[0], b[0]);
        hit[1] = Math.max(hit[1], b[1]);
        hit[2] = Math.min(hit[2], b[2]);
        hit[3] = Math.max(hit[3], b[3]);
      } else boxes.push(b);
    }
    return boxes.map((b) => b.map(r2));
  };
  // The four legs, and the posts at the foot of the stairs (on the +x side).
  const feet = clusters(cut(meshes, transform, 1));
  const legs = feet.filter((b) => b[3] < -2.5 || b[2] > 4.5);
  const posts = feet.filter((b) => !legs.includes(b));
  const foot = posts.reduce(
    (acc, b) => [
      Math.min(acc[0], b[0]),
      Math.max(acc[1], b[1]),
      Math.min(acc[2], b[2]),
      Math.max(acc[3], b[3]),
    ],
    [Infinity, -Infinity, Infinity, -Infinity],
  );
  // At the deck: the room's walls inside, the railing round the edge.
  const deckCut = cut(meshes, transform, floorY + 0.6);
  const edge = deckCut
    .flat()
    .reduce(
      (acc, v, i) =>
        i % 2
          ? [acc[0], acc[1], Math.min(acc[2], v), Math.max(acc[3], v)]
          : [Math.min(acc[0], v), Math.max(acc[1], v), acc[2], acc[3]],
      [Infinity, -Infinity, Infinity, -Infinity],
    )
    .map(r2);
  const inRoom = ([x0, z0, x1, z1]) =>
    Math.max(x0, x1) < edge[1] - 1 &&
    Math.min(x0, x1) > edge[0] + 1 &&
    Math.max(z0, z1) < edge[3] - 1 &&
    Math.min(z0, z1) > edge[2] + 1;
  const walls = wallBoxes(
    cut(meshes, transform, floorY + 1.2).filter(inRoom),
    floorY,
    floorY + 2.6,
    0.08,
  ).map((w) => w.map(r2));
  const inner = walls.reduce(
    (acc, w) => [
      Math.min(acc[0], w[1]),
      Math.max(acc[1], w[0]),
      Math.min(acc[2], w[3]),
      Math.max(acc[3], w[2]),
    ],
    [Infinity, -Infinity, Infinity, -Infinity],
  );
  const door = boxOf(scene.getObjectByName('Door'), transform);
  const layout = {
    floorY: r2(floorY),
    legs,
    stairFoot: foot.map(r2),
    deck: edge,
    walls,
    room: walls
      .reduce(
        (acc, w) => [
          Math.min(acc[0], w[0]),
          Math.max(acc[1], w[1]),
          Math.min(acc[2], w[2]),
          Math.max(acc[3], w[3]),
        ],
        [Infinity, -Infinity, Infinity, -Infinity],
      )
      .map(r2),
    door,
    bed: boxOf(scene.getObjectByName('Bed'), transform),
    height: r2(all.max.y - all.min.y),
  };
  void inner;
  return { root, layout, info: { ...layout, walls: walls.length } };
}

/** Everything the game takes from the Vegetation pack, in one file. */
async function vegetation(source, textures) {
  const scene = await load(source, textures);
  const plants = await wildPlants(scene);
  const hut = await cabin(scene);
  const tower = await lookoutTower(scene);
  const root = new THREE.Group();
  root.name = 'VEGETATION';
  root.add(plants.root, hut.root, tower.root);
  return {
    root,
    layout: { cabin: hut.layout, lookout: tower.layout },
    info: { plants: plants.info, cabin: hut.info, lookout: tower.info },
  };
}

const JOBS = { rowhouses, pizzeria, house, vegetation };

window.convertScenery = async (job) => {
  const { root, info, layout } = await JOBS[job.kind](job.source, job.textures);
  let triangles = 0;
  root.traverse((object) => {
    if (object.isMesh)
      triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
  });
  const glb = await new GLTFExporter().parseAsync(root, { binary: true, maxTextureSize: 2048 });
  const bytes = new Uint8Array(glb);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { glb: btoa(binary), triangles, info, layout };
};
window.converterReady = true;
