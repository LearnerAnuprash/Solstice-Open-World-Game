import * as THREE from 'three';
import type { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  DEFAULT_OUTFIT,
  outfitById,
  partSetKey,
  type OutfitPart,
  type OutfitStyle,
} from '../../shared/outfits.js';

export type { OutfitStyle } from '../../shared/outfits.js';
type BodyType = 'male' | 'female';
type Sheet = 'Peasant' | 'Ranger' | 'Coat';

/** One fitted part, as scripts/fit-outfits.mjs wrote it for a body. */
interface Part {
  geometry: THREE.BufferGeometry;
  sheet: Sheet;
  cover: Uint8Array;
}
interface Fitted {
  parts: Map<string, Part>;
  /** Body triangles each set of parts hides, worked out over test poses. */
  covers: Map<string, Uint8Array>;
}
/** A piece of an outfit to skin to an avatar's skeleton: one per sheet, the hood apart. */
export interface Garment {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Hidden in first person, with the hair it covers. */
  hood: boolean;
}
export interface Dressing {
  garments: Garment[];
  /** The body with what the clothes hide left out. */
  body: THREE.BufferGeometry;
  hood: boolean;
}

/** Every avatar fits inside this, whatever its pose: used to cull skinned meshes. */
export const AVATAR_BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.35);

const decode = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** What the city's people wear: the fitted outfit pack, its textures and materials. */
export class Clothes {
  private readonly fitted = new Map<BodyType, Fitted>();
  private readonly textures = new Map<string, THREE.Texture>();
  private readonly materials = new Map<string, THREE.Material>();
  private readonly garments = new Map<string, THREE.BufferGeometry>();
  private readonly bodies = new Map<string, THREE.BufferGeometry>();

  /** Load both bodies' fitted parts and every texture sheet. */
  async load(loader: GLTFLoader, base: string, progress: () => void) {
    const textures = new THREE.TextureLoader();
    const texture = async (name: string, color: boolean) => {
      const map = await textures.loadAsync(`${base}outfits/${name}.jpg`);
      map.flipY = false;
      map.anisotropy = 4;
      if (color) map.colorSpace = THREE.SRGBColorSpace;
      this.textures.set(name, map);
    };
    await Promise.all([
      ...(['male', 'female'] as const).map(async (body) => {
        const file = body === 'male' ? 'Male' : 'Female';
        this.fitted.set(body, read(await loader.loadAsync(`${base}outfits/${file}.gltf`)));
        progress();
      }),
      ...['Peasant', 'Ranger'].flatMap((sheet) => [
        ...[1, 2, 3].map((n) => texture(`T_${sheet}_${n}`, true)),
        texture(`T_${sheet}_Normal`, false),
        texture(`T_${sheet}_ORM`, false),
      ]),
    ]);
    progress();
  }

  /** Send every texture to the GPU now, so a first outfit change does not stall a frame. */
  warm(renderer: THREE.WebGLRenderer) {
    for (const texture of this.textures.values()) renderer.initTexture(texture);
  }

  /** Clothes for a body in a style, shared between everyone dressed the same. */
  dress(body: BodyType, style: OutfitStyle, source: THREE.BufferGeometry): Dressing {
    const fitted = this.fitted.get(body);
    if (!fitted) return { garments: [], body: source, hood: false };
    const parts = style.parts.filter((id) => fitted.parts.has(id));
    const key = partSetKey(parts);
    const garments: Garment[] = [];
    const groups = new Map<string, OutfitPart[]>();
    for (const id of parts) {
      const part = fitted.parts.get(id)!;
      const group = id === 'ranger-hood' ? 'hood' : part.sheet;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group)!.push(id);
    }
    for (const [group, ids] of groups) {
      const sheet = fitted.parts.get(ids[0])!.sheet;
      const geometryKey = `${body}|${partSetKey(ids)}|${parts.includes('labcoat')}`;
      let geometry = this.garments.get(geometryKey);
      if (!geometry) {
        const pieces = ids.map((id) => fitted.parts.get(id)!.geometry);
        geometry = pieces.length === 1 ? pieces[0] : mergeGeometries(pieces)!;
        if (parts.includes('labcoat') && ids.includes('peasant-legs'))
          geometry = underCoat(geometry, fitted.parts.get('labcoat')!.geometry);
        geometry.boundingSphere = AVATAR_BOUNDS.clone();
        this.garments.set(geometryKey, geometry);
      }
      garments.push({ geometry, material: this.material(sheet, style), hood: group === 'hood' });
    }
    return {
      garments,
      body: this.maskedBody(body, key, parts, fitted, source),
      hood: groups.has('hood'),
    };
  }

  private maskedBody(
    body: BodyType,
    key: string,
    parts: string[],
    fitted: Fitted,
    source: THREE.BufferGeometry,
  ) {
    const cacheKey = `${body}|${key}|${source.uuid}`;
    let masked = this.bodies.get(cacheKey);
    if (masked) return masked;
    let hidden = fitted.covers.get(key);
    if (!hidden) {
      // A set the fit script never saw: hide what any of its parts hides on its own.
      hidden = new Uint8Array(fitted.parts.values().next().value?.cover.length ?? 0);
      for (const id of parts) fitted.parts.get(id)!.cover.forEach((b, k) => (hidden![k] |= b));
    }
    const index = source.index!;
    const keep: number[] = [];
    for (let t = 0; t < index.count / 3; t++)
      if (!(hidden[t >> 3] & (1 << (t & 7))))
        keep.push(index.getX(t * 3), index.getX(t * 3 + 1), index.getX(t * 3 + 2));
    masked = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(source.attributes))
      masked.setAttribute(name, attribute);
    masked.setIndex(keep);
    masked.boundingSphere = AVATAR_BOUNDS.clone();
    this.bodies.set(cacheKey, masked);
    return masked;
  }

  private material(sheet: Sheet, style: OutfitStyle) {
    const colorway = sheet === 'Peasant' ? (style.peasant ?? 1) : (style.ranger ?? 1);
    const key = `${sheet}|${colorway}|${style.tint ?? ''}|${style.label ?? ''}`;
    let material = this.materials.get(key);
    if (material) return material;
    if (sheet === 'Coat') {
      material = new THREE.MeshStandardMaterial({
        name: 'coat',
        map: coatTexture(style.label),
        color: style.tint ?? 0xffffff,
        roughness: 0.86,
        side: THREE.DoubleSide,
      });
    } else {
      const orm = this.textures.get(`T_${sheet}_ORM`)!;
      material = new THREE.MeshStandardMaterial({
        name: sheet.toLowerCase(),
        map: this.textures.get(`T_${sheet}_${colorway}`)!,
        normalMap: this.textures.get(`T_${sheet}_Normal`)!,
        roughnessMap: orm,
        metalnessMap: orm,
        aoMap: orm,
        roughness: 1,
        metalness: 1,
        color: style.tint ?? 0xffffff,
      });
    }
    this.materials.set(key, material);
    return material;
  }
}

/**
 * Clothes with what a coat always hangs over left out: the trousers' outer hips, which
 * would push through it in a stride. What shows where the coat is open in front stays.
 */
function underCoat(clothes: THREE.BufferGeometry, coat: THREE.BufferGeometry) {
  coat.computeBoundingBox();
  const { min, max } = coat.boundingBox!;
  // From a hand above the hem up to the waist.
  const low = min.y + 0.14,
    high = min.y + (max.y - min.y) * 0.5;
  const position = clothes.attributes.position!,
    index = clothes.index!;
  const covered = (i: number) => {
    const y = position.getY(i);
    if (y < low || y > high) return false;
    // The outer side of each hip only: the rest can be seen through the opening.
    const x = Math.abs(position.getX(i));
    // Up at the crease of the hip the front is closed all but a hand's breadth.
    if (y > low + (high - low) * 0.3 && position.getZ(i) > 0) return x > 0.07;
    return x > 0.13 && Math.atan2(x, position.getZ(i)) > 0.85;
  };
  const keep: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (!corners.every(covered)) keep.push(...corners);
  }
  const result = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(clothes.attributes))
    result.setAttribute(name, attribute);
  result.setIndex(keep);
  return result;
}

/** A part's mesh, sheet and coverage from a fitted outfit file. */
function read(gltf: GLTF): Fitted {
  const parts = new Map<string, Part>();
  gltf.scene.traverse((object) => {
    if (!(object instanceof THREE.SkinnedMesh)) return;
    const geometry = object.geometry as THREE.BufferGeometry;
    // Draw order and culling do not depend on the source skeleton any more.
    geometry.boundingSphere = AVATAR_BOUNDS.clone();
    parts.set(object.name, {
      geometry,
      sheet: (object.material as THREE.Material).name as Sheet,
      cover: decode(String(object.userData.cover ?? '')),
    });
  });
  const extras = (gltf.parser.json.extras ?? {}) as { covers?: Record<string, string> };
  const covers = new Map(Object.entries(extras.covers ?? {}).map(([k, v]) => [k, decode(v)]));
  return { parts, covers };
}

/**
 * White cotton for the lab coat: a faint weave, a placket and buttons down the front, a
 * breast pocket with pens, two hip pockets and a half-belt at the back. The coat's cloth
 * coordinates run round the body (front at u = 0.5) and up it, hem to collar.
 */
function coatTexture(label?: string) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  // Washed cotton returns about half of the light: whiter, and it glows in the sun.
  g.fillStyle = '#bfc1be';
  g.fillRect(0, 0, size, size);
  // Weave: fine random streaks, kept faint.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) {
    const shade = 176 + Math.floor(random() * 22);
    g.fillStyle = `rgba(${shade},${shade},${shade - 4},0.35)`;
    g.fillRect(random() * size, random() * size, 1 + random() * 6, 1);
  }
  // v runs bottom (hem) to top; the canvas is drawn top-down without a flip.
  const at = (u: number, v: number): [number, number] => [u * size, v * size];
  // Creases: soft shade in the falls of the skirt, and across the waist where it bends.
  for (let i = 0; i < 46; i++) {
    const hanging = i < 30;
    const [x, y] = at(random(), hanging ? random() * 0.12 : 0.46 + random() * 0.16);
    const w = hanging ? 5 + random() * 9 : 26 + random() * 40,
      h = hanging ? size * (0.2 + random() * 0.18) : 3 + random() * 4;
    g.save();
    g.translate(x, y + (hanging ? h / 2 : 0));
    g.rotate((random() - 0.5) * (hanging ? 0.08 : 0.6));
    g.scale(w, h / 2);
    const soft = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    soft.addColorStop(0, 'rgba(96,102,108,0.2)');
    soft.addColorStop(1, 'rgba(96,102,108,0)');
    g.fillStyle = soft;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }
  const seam = 'rgba(128,132,130,0.9)';
  g.strokeStyle = seam;
  g.lineWidth = 2;
  // The placket: two stitched lines down the front from the V to the hem.
  for (const u of [0.485, 0.515]) {
    g.beginPath();
    g.moveTo(...at(u, 0));
    g.lineTo(...at(u, 0.76));
    g.stroke();
  }
  // Buttons.
  for (const v of [0.47, 0.55, 0.63, 0.71]) {
    const [x, y] = at(0.5, v);
    g.fillStyle = '#d9dbd6';
    g.beginPath();
    g.arc(x, y, 5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(120,124,120,0.9)';
    g.lineWidth = 1.5;
    g.stroke();
  }
  const pocket = (u: number, v: number, w: number, h: number) => {
    const [x, y] = at(u - w / 2, v);
    g.strokeStyle = seam;
    g.lineWidth = 2;
    g.strokeRect(x, y, w * size, h * size);
    // The hem along the pocket's mouth, at its top (higher v).
    g.beginPath();
    g.moveTo(x, y + h * size - 6);
    g.lineTo(x + w * size, y + h * size - 6);
    g.stroke();
  };
  pocket(0.575, 0.69, 0.06, 0.07);
  // Pens standing out of the breast pocket.
  for (const [du, color] of [
    [-0.012, '#2c4fa8'],
    [0.004, '#b3312c'],
  ] as const) {
    const [x, y] = at(0.575 + du, 0.69 + 0.07);
    g.fillStyle = color;
    g.fillRect(x, y - 4, 3, 14);
  }
  pocket(0.34, 0.27, 0.08, 0.08);
  pocket(0.66, 0.27, 0.08, 0.08);
  // The half-belt across the back at the waist, with its two buttons.
  g.fillStyle = '#bbbdba';
  for (const [from, to] of [
    [0, 0.09],
    [0.91, 1],
  ])
    g.fillRect(from * size, 0.47 * size, (to - from) * size, 0.035 * size);
  g.strokeStyle = seam;
  g.strokeRect(-2, 0.47 * size, 0.09 * size, 0.035 * size);
  g.strokeRect(0.91 * size, 0.47 * size, 0.09 * size + 2, 0.035 * size);
  if (label) {
    // Embroidered over the right breast; v grows up the body, so the text is drawn flipped.
    const [x, y] = at(0.4, 0.72);
    g.save();
    g.translate(x, y);
    g.scale(1, -1);
    g.fillStyle = '#2c4fa8';
    g.font = 'bold 11px sans-serif';
    g.textAlign = 'center';
    g.fillText(label, 0, 0);
    g.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** The style an appearance's outfit id names, falling back to the default outfit. */
export function styleOf(outfit: string): OutfitStyle {
  return outfitById(outfit) ?? outfitById(DEFAULT_OUTFIT)!;
}

/** A hat modelled in the bind pose's world space, for attaching to the head bone. */
export function hatMesh(kind: NonNullable<OutfitStyle['hat']>, color: number, top: number) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
  const group = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, m = material) => {
    const mesh = new THREE.Mesh(geometry, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  if (kind === 'beanie') {
    add(
      new THREE.SphereGeometry(0.112, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.95, 1.08),
      0,
      top - 0.085,
      -0.005,
    );
    add(new THREE.CylinderGeometry(0.114, 0.114, 0.035, 16), 0, top - 0.09, -0.005);
  } else if (kind === 'helmet') {
    const shell = add(
      new THREE.SphereGeometry(0.142, 22, 14, 0, Math.PI * 2, 0, 1.95),
      0,
      top - 0.1,
      0,
    );
    shell.scale.set(0.98, 1.02, 1.14);
    material.roughness = 0.3;
    const visor = add(
      new THREE.SphereGeometry(0.147, 20, 8, Math.PI * 0.18, Math.PI * 0.64, 1.2, 0.62),
      0,
      top - 0.1,
      0.002,
      new THREE.MeshStandardMaterial({
        color: 0x0a0e13,
        metalness: 0.5,
        roughness: 0.12,
        transparent: true,
        opacity: 0.72,
      }),
    );
    visor.scale.set(0.98, 1.02, 1.16);
    add(
      new THREE.TorusGeometry(0.137, 0.008, 6, 24).rotateX(Math.PI / 2),
      0,
      top - 0.15,
      0,
      new THREE.MeshStandardMaterial({ color: 0x1f5fd0, roughness: 0.5 }),
    ).scale.set(0.98, 1, 1.14);
  } else {
    const crown = kind === 'police' ? 0.07 : 0.055;
    add(
      new THREE.SphereGeometry(0.108, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1.08),
      0,
      top - 0.06,
      -0.005,
    );
    if (kind === 'police') {
      add(new THREE.CylinderGeometry(0.125, 0.11, crown, 16), 0, top - 0.035, -0.005);
      add(new THREE.CylinderGeometry(0.131, 0.131, 0.012, 16), 0, top + 0.002, -0.005);
      const badge = new THREE.MeshStandardMaterial({
        color: 0xe7c55a,
        metalness: 0.8,
        roughness: 0.3,
      });
      add(new THREE.BoxGeometry(0.035, 0.035, 0.01), 0, top - 0.03, 0.115, badge);
    }
    const brim = add(
      new THREE.CylinderGeometry(0.095, 0.095, 0.012, 16, 1, false, -Math.PI / 2, Math.PI),
      0,
      top - 0.068,
      0.045,
    );
    brim.scale.set(1.2, 1, 1);
    brim.rotation.x = 0.12;
  }
  return group;
}
