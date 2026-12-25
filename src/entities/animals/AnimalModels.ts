import * as THREE from 'three';
import { ANIMAL_KINDS, COATS, Part, coatOf, type AnimalKind, type Spot } from './Coats.js';
import { hairMaterial, hideMaterial, shellMaterial, type Hide } from './Fur.js';

const HIDES: Record<AnimalKind, Hide> = {
  lion: { spacing: 0.0021, rough: 0.78, pupil: 'round', shells: 14 },
  deer: { spacing: 0.0021, rough: 0.82, pupil: 'bar', shells: 14 },
  goat: { spacing: 0.0022, rough: 0.8, pupil: 'bar', shells: 16 },
  horse: { spacing: 0.0017, rough: 0.5, pupil: 'bar', shells: 7 },
  dog: { spacing: 0.0018, rough: 0.7, pupil: 'round', shells: 18 },
  cat: { spacing: 0.0011, rough: 0.76, pupil: 'slit', shells: 16 },
  elephant: { bare: true, spacing: 0.01, rough: 0.9, pupil: 'round', shells: 0 },
};

interface MeshHeader {
  kind: 'full' | 'fur' | 'plain' | 'hair';
  vertices: number;
  indices: number;
  position: number;
  normal: number;
  shade: number;
  skin: number;
  weight: number;
  index: number;
  part?: number;
  fur?: number;
  comb?: number;
  uv?: number;
}
export interface BoneSpec {
  name: string;
  parent: number;
  /** Where it is in the resting animal, in its own frame (it faces −z). */
  at: [number, number, number];
}
interface Header {
  name: string;
  extent: number;
  /** The longest hair of its coat (m). */
  fur?: number;
  bones: BoneSpec[];
  meshes: MeshHeader[];
}
interface Shape {
  geometry: THREE.BufferGeometry;
  part: Uint8Array | null;
  shade: Uint8Array;
}
interface Dressed {
  full: THREE.BufferGeometry;
  plain: THREE.BufferGeometry;
  /** Skin that carries shells of hair near by. */
  fur: THREE.BufferGeometry | null;
  hair: THREE.BufferGeometry | null;
}

/** How wet or polished each part is; only an eye is 255, and the shader knows it by that. */
const SHINE: Record<number, number> = {
  [Part.Eye]: 255,
  [Part.Nose]: 165,
  [Part.Hoof]: 110,
  [Part.Horn]: 90,
  [Part.Ivory]: 150,
  [Part.Gum]: 80,
  [Part.Tongue]: 130,
  [Part.Lid]: 60,
};
/** One kind of animal as it was sculpted, dressed in whichever coats are asked for. */
export class AnimalModel {
  readonly bones: BoneSpec[];
  private readonly shapes = new Map<string, Shape>();
  private readonly dressed = new Map<string, Dressed>();
  readonly material: THREE.MeshStandardMaterial;
  readonly furMaterial: THREE.MeshStandardMaterial | null;
  readonly hide: Hide;
  constructor(
    readonly kind: AnimalKind,
    file: ArrayBuffer,
    readonly hairMaterial: THREE.MeshStandardMaterial,
  ) {
    const length = new DataView(file).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length))) as Header;
    this.bones = header.bones;
    this.hide = HIDES[kind];
    this.material = hideMaterial(kind, this.hide, header.fur ?? 0.01);
    this.furMaterial = this.hide.shells ? shellMaterial(kind, this.hide, header.fur ?? 0.01) : null;
    const start = 4 + length;
    for (const m of header.meshes) {
      const geometry = new THREE.BufferGeometry();
      const quantized = new Int16Array(file, start + m.position, m.vertices * 3);
      const position = Float32Array.from(quantized, (v) => (v / 32767) * header.extent);
      const attribute = (name: string, array: THREE.TypedArray, size: number, unit = false) =>
        geometry.setAttribute(name, new THREE.BufferAttribute(array, size, unit));
      attribute('position', position, 3);
      attribute('normal', new Int8Array(file, start + m.normal, m.vertices * 3), 3, true);
      attribute('skinIndex', new Uint8Array(file, start + m.skin, m.vertices * 4), 4);
      attribute('skinWeight', new Uint8Array(file, start + m.weight, m.vertices * 4), 4, true);
      if (m.uv !== undefined)
        attribute('uv', new Uint8Array(file, start + m.uv, m.vertices * 2), 2, true);
      if (m.fur !== undefined) {
        attribute('fur', new Uint8Array(file, start + m.fur, m.vertices), 1, true);
        attribute('comb', new Int8Array(file, start + m.comb!, m.vertices * 3), 3, true);
      }
      geometry.setIndex(
        new THREE.BufferAttribute(new Uint16Array(file, start + m.index, m.indices), 1),
      );
      this.shapes.set(m.kind, {
        geometry,
        part: m.part === undefined ? null : new Uint8Array(file, start + m.part, m.vertices),
        shade: new Uint8Array(file, start + m.shade, m.vertices),
      });
    }
  }
  /** Shoulder height above the ground, for shadows and rays. */
  get height() {
    return Math.max(...this.bones.filter((b) => /^(chest|hips)$/.test(b.name)).map((b) => b.at[1]));
  }
  dress(coat: string): Dressed {
    let dressed = this.dressed.get(coat);
    if (!dressed) {
      const hair = this.shapes.get('hair');
      // A doe has no antlers, and a lioness no mane.
      const bald = coat === 'doe' || coat === 'lioness';
      const sleek = coatOf(this.kind, coat).sleek ?? bald;
      dressed = {
        full: this.paint(this.shapes.get('full')!, coat, bald),
        plain: this.paint(this.shapes.get('plain')!, coat, bald),
        fur: this.shapes.has('fur') ? this.paint(this.shapes.get('fur')!, coat, bald) : null,
        hair: hair && !sleek ? this.comb(hair, coat) : null,
      };
      this.dressed.set(coat, dressed);
    }
    return dressed;
  }
  private share(shape: Shape) {
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(shape.geometry.attributes))
      geometry.setAttribute(name, attribute);
    geometry.setIndex(shape.geometry.index);
    return geometry;
  }
  private paint(shape: Shape, name: string, hornless: boolean) {
    const ears = coatOf(this.kind, name).ears === 'prick' ? 40 : 20;
    const geometry = this.share(shape);
    const coat = coatOf(this.kind, name);
    const at = geometry.attributes.position!,
      normal = geometry.attributes.normal!;
    const colors = new Uint8Array(at.count * 3),
      gloss = new Uint8Array(at.count);
    const color = new THREE.Color(),
      out = [0, 0, 0];
    const spot: Spot = { x: 0, f: 0, u: 0, nx: 0, nf: 0, nu: 0, part: Part.Skin, shade: 1 };
    const part = shape.part!;
    for (let i = 0; i < at.count; i++) {
      spot.x = at.getX(i);
      spot.u = at.getY(i);
      spot.f = -at.getZ(i);
      spot.nx = normal.getX(i);
      spot.nu = normal.getY(i);
      spot.nf = -normal.getZ(i);
      spot.part = (part[i]! % 20) as Part;
      spot.shade = shape.shade[i]! / 255;
      coat.paint(spot, out);
      const open = spot.part === Part.Eye ? 1 : 0.45 + 0.55 * spot.shade;
      // A little grayer and darker than paint: hair soaks up light.
      const gray = (out[0]! * 0.35 + out[1]! * 0.5 + out[2]! * 0.15) * 0.24;
      color
        .setRGB(
          out[0]! * 0.76 + gray,
          out[1]! * 0.76 + gray,
          out[2]! * 0.76 + gray,
          THREE.SRGBColorSpace,
        )
        .multiplyScalar(open * (spot.part === Part.Eye ? 1 : 0.78));
      colors.set(
        [color.r, color.g, color.b].map((v) => Math.round(Math.min(1, Math.sqrt(v)) * 255)),
        i * 3,
      );
      gloss[i] = SHINE[spot.part as number] ?? 0;
    }
    // Kept as square roots, so dark coats do not band in eight bits.
    const linear = Float32Array.from(colors, (v) => (v / 255) ** 2);
    geometry.setAttribute('color', new THREE.BufferAttribute(linear, 3));
    geometry.setAttribute('gloss', new THREE.BufferAttribute(gloss, 1, true));
    if (coat.long !== undefined && geometry.attributes.fur) {
      const fur = Uint8Array.from(geometry.attributes.fur.array, (v) =>
        Math.min(255, v * coat.long!),
      );
      geometry.setAttribute('fur', new THREE.BufferAttribute(fur, 1, true));
    }
    if (hornless || part.some((p) => p >= 20)) {
      const index = Array.from(geometry.index!.array).filter((_, i, all) => {
        const p = part[all[i - (i % 3)]!]!;
        return !(hornless && p === Part.Horn) && (p < 20 || p - (p % 20) === ears);
      });
      geometry.setIndex(index);
    }
    return geometry;
  }
  private comb(shape: Shape, name: string) {
    const geometry = this.share(shape);
    const { hair } = coatOf(this.kind, name);
    const base = new THREE.Color().setRGB(...hair, THREE.SRGBColorSpace);
    const count = geometry.attributes.position!.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const s = (shape.shade[i]! / 255) ** 1.2;
      colors.set([base.r * s, base.g * s, base.b * s], i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  }
}

/** Every animal's model, fetched once while the game loads. */
export class AnimalModels {
  private readonly models = new Map<AnimalKind, AnimalModel>();
  async load(base: string, progress: () => void = () => {}) {
    const hair = hairMaterial();
    await Promise.all(
      ANIMAL_KINDS.map(async (kind) => {
        const reply = await fetch(`${base}animals/${kind}.bin`);
        if (!reply.ok) throw new Error(`animals/${kind}.bin: ${reply.status}`);
        this.models.set(kind, new AnimalModel(kind, await reply.arrayBuffer(), hair));
        progress();
      }),
    );
  }
  get(kind: AnimalKind) {
    const model = this.models.get(kind);
    if (!model) throw new Error(`No ${kind} has been loaded.`);
    return model;
  }
  get ready() {
    return this.models.size > 0;
  }
  /** Work out every coat now, rather than when the first animal in it comes into view. */
  prepare() {
    for (const [kind, model] of this.models) for (const coat of COATS[kind]) model.dress(coat);
  }
}
