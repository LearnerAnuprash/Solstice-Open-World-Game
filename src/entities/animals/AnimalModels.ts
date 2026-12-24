import * as THREE from 'three';
import { ANIMAL_KINDS, COATS, Part, coatOf, type AnimalKind, type Spot } from './Coats.js';

interface MeshHeader {
  kind: 'full' | 'plain' | 'hair';
  vertices: number;
  indices: number;
  position: number;
  normal: number;
  shade: number;
  skin: number;
  weight: number;
  index: number;
  part?: number;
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
  hair: THREE.BufferGeometry | null;
}

/** Hair, wrinkled hide or fur, drawn over the coat's colors by where on the body it is. */
const HIDE = /* glsl */ `
  float hideHash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
  float hideNoise(vec2 p){
    vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hideHash(i),hideHash(i+vec2(1,0)),f.x),mix(hideHash(i+vec2(0,1)),hideHash(i+vec2(1,1)),f.x),f.y);
  }
  float hideFur(vec2 p){ return hideNoise(vec2(p.x*.16+hideNoise(p*.11)*1.2,p.y))*.62+hideNoise(vec2(p.x*.4,p.y*2.3))*.38; }
  float hideSkin(vec2 p){
    float a=abs(hideNoise(p*.5+hideNoise(p*.21)*2.)-.5)*2., b=abs(hideNoise(p*1.35+4.)-.5)*2.;
    return min(smoothstep(0.,.32,a),.35+.65*smoothstep(0.,.3,b));
  }
  float hideAt(vec3 p, vec3 n){
    vec3 w=pow(abs(n),vec3(3.)); w/=w.x+w.y+w.z; p*=hideScale;
    #ifdef HIDE_BARE
      return hideSkin(p.zy)*w.x+hideSkin(p.xz)*w.y+hideSkin(p.xy)*w.z;
    #else
      return hideFur(vec2(p.z+p.y*.5,p.y-p.z*.3))*w.x+hideFur(p.zx)*w.y+hideFur(p.yx)*w.z;
    #endif
  }`;

function hideMaterial(kind: AnimalKind) {
  const bare = kind === 'elephant';
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const scale = { horse: 210, deer: 190, goat: 210, lion: 190, cat: 620, dog: 300, elephant: 30 };
  const sleek = kind === 'horse' ? 0.5 : bare ? 0.92 : 0.82;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.hideScale = { value: scale[kind] };
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        'attribute float gloss;\nvarying float vGloss;\nvarying vec3 vRest;\nvarying vec3 vRestNormal;\nvoid main() {\n vGloss=gloss; vRest=position; vRestNormal=normal;',
      )
      .replace('#include <common>', '#include <common>');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform float hideScale;\nvarying float vGloss;\nvarying vec3 vRest;\nvarying vec3 vRestNormal;\n${bare ? '#define HIDE_BARE\n' : ''}${HIDE}\nvoid main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float hideFar=clamp(length(fwidth(vRest))*hideScale*.55,0.,1.);
        float hide=mix(hideAt(vRest,normalize(vRestNormal)),${bare ? '.8' : '.5'},hideFar);
        hide=mix(hide,${bare ? '.8' : '.5'},vGloss);
        diffuseColor.rgb*=${bare ? '.72+.33*hide' : '.72+.56*hide'};`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor=mix(${sleek.toFixed(2)}+(.5-hide)*.25,.12,vGloss);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // Strands and creases catch the light as well as the color.
          vec3 dpx=dFdx(-vViewPosition), dpy=dFdy(-vViewPosition);
          float hx=dFdx(hide), hy=dFdy(hide);
          vec3 r1=cross(dpy,normal), r2=cross(normal,dpx);
          float det=dot(dpx,r1);
          vec3 grad=sign(det)*(hx*r1+hy*r2);
          normal=normalize(abs(det)*normal-grad*${bare ? '.0035' : (0.32 / scale[kind]).toFixed(6)}*(1.-hideFar));
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          // Light caught in the hair along the edge of the body.
          float rim=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
          outgoingLight+=diffuseColor.rgb*rim*${bare ? '.05' : '.35'}*(1.-vGloss)*length(ambientLightColor+.2);
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `hide-${kind}`;
  return material;
}
/** Locks of hair: strands with ragged ends, drawn once. */
function strands() {
  const w = 128,
    h = 256;
  const data = new Uint8Array(w * h * 4);
  let seed = 9;
  const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const ends = Array.from({ length: 34 }, () => ({
    x: rng() * w,
    bend: (rng() - 0.5) * 26,
    width: 2.2 + rng() * 3.4,
    end: 0.62 + rng() * 0.38,
    tone: 196 + rng() * 59,
  }));
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    for (let x = 0; x < w; x++) {
      let alpha = 0,
        tone = 150;
      for (const s of ends) {
        const middle = s.x + s.bend * t * t;
        // The lock draws together toward its tip.
        const at = w / 2 + (middle - w / 2) * (1 - t * 0.35);
        const half =
          s.width * (1 - Math.max(0, t - s.end * 0.55) / (1 - s.end * 0.55)) * (t < s.end ? 1 : 0);
        const d = Math.abs(x - at);
        if (d >= half) continue;
        const a = Math.min(1, (half - d) / 1.2);
        if (a >= alpha) {
          alpha = a;
          tone = s.tone * (0.78 + 0.22 * (1 - d / half));
        }
      }
      const k = (y * w + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = tone;
      data[k + 3] = alpha * 255;
    }
  }
  const texture = new THREE.DataTexture(data, w, h);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** One kind of animal as it was sculpted, dressed in whichever coats are asked for. */
export class AnimalModel {
  readonly bones: BoneSpec[];
  private readonly shapes = new Map<string, Shape>();
  private readonly dressed = new Map<string, Dressed>();
  readonly material: THREE.MeshStandardMaterial;
  constructor(
    readonly kind: AnimalKind,
    file: ArrayBuffer,
    readonly hairMaterial: THREE.MeshStandardMaterial,
  ) {
    const length = new DataView(file).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length))) as Header;
    this.bones = header.bones;
    this.material = hideMaterial(kind);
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
      dressed = {
        full: this.paint(this.shapes.get('full')!, coat, bald),
        plain: this.paint(this.shapes.get('plain')!, coat, bald),
        hair: hair && !bald ? this.comb(hair, coat) : null,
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
      spot.part = part[i] as Part;
      spot.shade = shape.shade[i]! / 255;
      coat.paint(spot, out);
      const open = spot.part === Part.Eye ? 1 : 0.45 + 0.55 * spot.shade;
      // A little grayer and darker than paint: hair soaks up light.
      const gray = (out[0]! * 0.35 + out[1]! * 0.5 + out[2]! * 0.15) * 0.3;
      color
        .setRGB(
          out[0]! * 0.7 + gray,
          out[1]! * 0.7 + gray,
          out[2]! * 0.7 + gray,
          THREE.SRGBColorSpace,
        )
        .multiplyScalar(open * (spot.part === Part.Eye ? 1 : 0.78));
      colors.set(
        [color.r, color.g, color.b].map((v) => Math.round(Math.min(1, Math.sqrt(v)) * 255)),
        i * 3,
      );
      gloss[i] =
        { [Part.Eye]: 255, [Part.Nose]: 190, [Part.Hoof]: 120, [Part.Ivory]: 150 }[
          spot.part as number
        ] ?? 0;
    }
    // Kept as square roots, so dark coats do not band in eight bits.
    const linear = Float32Array.from(colors, (v) => (v / 255) ** 2);
    geometry.setAttribute('color', new THREE.BufferAttribute(linear, 3));
    geometry.setAttribute('gloss', new THREE.BufferAttribute(gloss, 1, true));
    if (hornless) {
      const index = Array.from(geometry.index!.array).filter(
        (_, i, all) => part[all[i - (i % 3)]!] !== Part.Horn,
      );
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
    const hair = new THREE.MeshStandardMaterial({
      map: strands(),
      vertexColors: true,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.95,
      envMapIntensity: 0.6,
    });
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
