import * as THREE from 'three';

/**
 * What animals are covered in. A coat is drawn twice: once on the skin, streaked the way the
 * hair is combed, and near by again as a stack of thin shells, each a little further out,
 * where only the hairs that reach that far are drawn. Bare hide is wrinkled instead.
 */
export type Pupil = 'round' | 'slit' | 'bar';
export interface Hide {
  /** Thick, creased skin instead of hair. */
  bare?: boolean;
  /** Between one lock of hair and the next (m). */
  spacing: number;
  /** How dull the coat is: 1 is felt, 0.4 a groomed horse. */
  rough: number;
  pupil: Pupil;
  /** Shells close by. */
  shells: number;
}

const SIDE = 64,
  CELLS = 16;
/**
 * Hair as a block that repeats: in red how near the middle of a hair, in green which hair,
 * in blue and alpha soft and fine noise.
 */
function block() {
  const data = new Uint8Array(SIDE ** 3 * 4);
  let seed = 77;
  const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const grid = (n: number) => Float32Array.from({ length: n ** 3 }, rng);
  const dots = [grid(CELLS), grid(CELLS), grid(CELLS), grid(CELLS)] as const;
  const coarse = grid(8),
    fine = grid(32);
  const at = (i: number, j: number, k: number, n: number) =>
    ((i + n) % n) + n * (((j + n) % n) + n * ((k + n) % n));
  const value = (g: Float32Array, n: number, x: number, y: number, z: number) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z);
    const s = (t: number) => t * t * (3 - 2 * t);
    const u = s(x - i),
      v = s(y - j),
      w = s(z - k);
    let sum = 0;
    for (let c = 0; c < 8; c++) {
      const a = c & 1,
        b = (c >> 1) & 1,
        d = c >> 2;
      sum += g[at(i + a, j + b, k + d, n)]! * (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w);
    }
    return sum;
  };
  const step = CELLS / SIDE;
  for (let z = 0; z < SIDE; z++)
    for (let y = 0; y < SIDE; y++)
      for (let x = 0; x < SIDE; x++) {
        const px = (x + 0.5) * step,
          py = (y + 0.5) * step,
          pz = (z + 0.5) * step;
        const ci = Math.floor(px),
          cj = Math.floor(py),
          ck = Math.floor(pz);
        let near = 9,
          id = 0;
        for (let k = ck - 1; k <= ck + 1; k++)
          for (let j = cj - 1; j <= cj + 1; j++)
            for (let i = ci - 1; i <= ci + 1; i++) {
              const n = at(i, j, k, CELLS);
              const d =
                (i + 0.15 + dots[0][n]! * 0.7 - px) ** 2 +
                (j + 0.15 + dots[1][n]! * 0.7 - py) ** 2 +
                (k + 0.15 + dots[2][n]! * 0.7 - pz) ** 2;
              if (d < near) {
                near = d;
                id = dots[3][n]!;
              }
            }
        const o = (x + SIDE * (y + SIDE * z)) * 4;
        data[o] = Math.max(0, 1 - Math.sqrt(near) / 0.78) * 255;
        data[o + 1] = id * 255;
        data[o + 2] = value(coarse, 8, px / 2, py / 2, pz / 2) * 255;
        data[o + 3] = value(fine, 32, px * 2, py * 2, pz * 2) * 255;
      }
  const texture = new THREE.Data3DTexture(data, SIDE, SIDE, SIDE);
  texture.format = THREE.RGBAFormat;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
let shared: THREE.Data3DTexture | null = null;
const hairs = () => (shared ??= block());

const VARYINGS = /* glsl */ `
  varying float vGloss;
  varying float vFur;
  varying vec3 vRest;
  varying vec3 vRestNormal;
  varying vec3 vComb;`;
const FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D hairs;
  uniform float hairScale;
  uniform float hairLong;
  ${VARYINGS}
  /** Streaks along the lie of the coat: noise drawn out the way the hair is combed. */
  float streaks(vec3 p, vec3 way){
    // The longer the hair, the more it hangs in locks that catch light and shade.
    float shaggy=clamp(vFur*hairLong*40.,0.,1.);
    vec3 q=p*hairScale*mix(.62,.34,shaggy), s=way*.085;
    vec4 sum=texture(hairs,q)+texture(hairs,q+s)+texture(hairs,q-s)+texture(hairs,q+s*2.1)+texture(hairs,q-s*2.1);
    float n=(sum.a*.55+sum.b*.45)*.2;
    return .5+(n-.5)*mix(1.5,2.6,shaggy);
  }
  /** Creases of thick skin: long folds crossed by finer ones, and grain between. */
  float folds(vec3 p, vec3 way){
    vec3 across=p-way*dot(p,way)*.55;
    float w=texture(hairs,p*.11).b*.1;
    float a=1.-abs(texture(hairs,across*.62+w).b*2.-1.);
    float b=1.-abs(texture(hairs,p*1.45+w*2.).b*2.-1.);
    float c=texture(hairs,p*3.6).r;
    return 1.-(smoothstep(.72,1.,a)*.62+smoothstep(.76,1.,b)*.3+(1.-c)*.16);
  }`;

function eyes(pupil: Pupil) {
  // On the disc of the eye: x across, y up, z toward what it looks at.
  const hole = {
    round: 'smoothstep(.31,.26,r)',
    slit: 'smoothstep(.085,.05,abs(d.x)*(1.+d.y*d.y*3.))*smoothstep(.6,.5,abs(d.y))',
    bar: 'smoothstep(.22,.15,abs(d.y)+max(0.,abs(d.x)-.42)*1.3)',
  }[pupil];
  const size = { round: 0.74, slit: 0.88, bar: 0.86 }[pupil];
  return /* glsl */ `
    if(vGloss>.97){
      vec2 d=vComb.xy; float r=length(d), a=atan(d.y,d.x);
      float iris=smoothstep(${size.toFixed(2)},${(size - 0.06).toFixed(2)},r);
      float fibre=.72+.4*texture(hairs,vec3(a*.6,r*.35,.3)).a+.25*sin(a*37.+r*9.)*r;
      vec3 color=diffuseColor.rgb*fibre*mix(1.35,.55,smoothstep(.2,${size.toFixed(2)},r));
      color=mix(color,vec3(.004),${hole});
      color=mix(vec3(.05,.03,.024),color,iris);
      // The upper lid shades it.
      diffuseColor.rgb=color*mix(1.,.35,smoothstep(.1,.75,d.y));
    }`;
}

/** The skin itself, with its eyes, nose, horn and hoof. */
export function hideMaterial(kind: string, hide: Hide, long: number) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const scale = hide.bare ? 2.6 : 1 / (CELLS * hide.spacing);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      hairs: { value: hairs() },
      hairScale: { value: scale },
      hairLong: { value: long },
    });
    shader.vertexShader = shader.vertexShader.replace(
      'void main() {',
      `attribute float gloss;\nattribute float fur;\nattribute vec3 comb;\n${VARYINGS}
      void main() {\n vGloss=gloss; vFur=fur; vRest=position; vRestNormal=normal; vComb=comb;`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${FRAGMENT}\nvoid main() {`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 hideWay=normalize(vComb+1e-4);
        float hideFar=clamp(length(fwidth(vRest))*hairScale*${hide.bare ? '4.' : '1.4'}-${hide.bare ? '.02' : '0.'},0.,1.);
        float hide=${hide.bare ? 'folds(vRest*hairScale,hideWay)' : 'streaks(vRest,hideWay)'};
        float bald=smoothstep(.2,.35,vGloss);
        hide=mix(hide,${hide.bare ? '.8' : '.5'},max(hideFar*.8,bald));
        diffuseColor.rgb*=${hide.bare ? '.62+.48*hide' : '.5+hide'};
        ${eyes(hide.pupil)}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor=vGloss>.97?.06:mix(${hide.rough.toFixed(2)}+(.5-hide)*.3,.3,smoothstep(.2,.9,vGloss));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if(vGloss<.9){
          // Strands and creases catch the light as well as the color; so does the grain of
          // a nose or a hoof. Measured a pixel to either side, on the resting skin.
          vec3 ax=dFdx(vRest), ay=dFdy(vRest);
          float here=${hide.bare ? 'folds(vRest*hairScale,hideWay)' : 'streaks(vRest,hideWay)'};
          float hx=${hide.bare ? 'folds((vRest+ax)*hairScale,hideWay)' : 'streaks(vRest+ax,hideWay)'}-here;
          float hy=${hide.bare ? 'folds((vRest+ay)*hairScale,hideWay)' : 'streaks(vRest+ay,hideWay)'}-here;
          if(bald>.5){
            float g=texture(hairs,vRest*34.).r;
            hx=texture(hairs,(vRest+ax)*34.).r-g; hy=texture(hairs,(vRest+ay)*34.).r-g;
          }
          vec3 dpx=dFdx(-vViewPosition), dpy=dFdy(-vViewPosition);
          vec3 r1=cross(dpy,normal), r2=cross(normal,dpx);
          float det=dot(dpx,r1);
          vec3 grad=sign(det)*(hx*r1+hy*r2);
          normal=normalize(abs(det)*normal-grad*mix(${hide.bare ? '.016' : (hide.spacing * 1.6).toFixed(6)},.0008,bald)*(1.-hideFar));
        }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // Only eyes and noses are wet enough to mirror the sky.
        if(vGloss<.6||vGloss>.68&&vGloss<.97){ reflectedLight.directSpecular*=.45; reflectedLight.indirectSpecular*=.3; }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `${
          hide.bare
            ? ''
            : `{
          // Light caught in the hair along the edge of the body.
          float rim=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
          outgoingLight+=diffuseColor.rgb*rim*.3*(1.-bald)*length(ambientLightColor+.2);
        }`
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `hide-${kind}`;
  return material;
}

/** The coat standing off the skin. Drawn `instanceCount` times, each shell further out. */
export function shellMaterial(kind: string, hide: Hide, long: number) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: Math.min(1, hide.rough + 0.12),
    transparent: true,
    depthWrite: false,
    envMapIntensity: 0.7,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      hairs: { value: hairs() },
      hairScale: { value: 1 / (CELLS * hide.spacing) },
      hairLong: { value: long },
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `attribute float gloss;\nattribute float fur;\nattribute vec3 comb;\nattribute float shells;
        uniform float hairLong;\nvarying float vShell;\n${VARYINGS}
        void main() {\n vGloss=gloss; vFur=fur; vRest=position; vRestNormal=normal; vComb=comb;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vShell=(float(gl_InstanceID)+1.)/shells;
        // Rooted upright, then laid back the way it is combed.
        transformed+=(normal*(.12+.88*vShell*(1.-.42*vShell))+comb*vShell*vShell*.85)*fur*hairLong;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${FRAGMENT}\nvarying float vShell;\nvoid main() {`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 at=vRest*hairScale;
        vec4 strand=texture(hairs,at);
        // Hairs hold together in locks, which end raggedly.
        vec4 lock=texture(hairs,at*.31+.19);
        float tall=(.5+.5*strand.g)*(.62+.6*lock.r);
        float left=strand.r*1.25-vShell/max(tall,.05)*.62;
        float shown=clamp(left*3.2+.12,0.,1.)*step(.02,vFur);
        if(shown<.02) discard;
        diffuseColor.a*=shown;
        vec3 hideWay=normalize(vComb+1e-4);
        diffuseColor.rgb*=(.5+streaks(vRest,hideWay))*mix(.62,1.2,vShell)*(.82+.36*strand.g);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.directSpecular*=.5; reflectedLight.indirectSpecular*=.4;`,
      );
  };
  material.customProgramCacheKey = () => `shell-${kind}`;
  return material;
}

/** Four cuts of long hair side by side, strand by strand to ragged ends, and one bristle. */
function strands() {
  const cut = 128,
    w = cut * 5,
    h = 512;
  const ink = new Float32Array(w * h),
    tone = new Float32Array(w * h).fill(0.6);
  let seed = 9;
  const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let c = 0; c < 4; c++) {
    const gather = 0.1 + c * 0.09;
    for (let n = 0; n < 190; n++) {
      const x0 = 6 + rng() * (cut - 12),
        bend = (rng() - 0.5) * 34,
        wave = (rng() - 0.5) * 7,
        when = rng() * 6;
      const width = 0.4 + rng() * 0.6,
        // Ends spread along the last half of the lock, so it thins out instead of stopping.
        end = 0.42 + rng() * 0.58,
        light = 0.62 + rng() * 0.38;
      for (let y = 0; y < end * h; y++) {
        const t = y / h;
        const middle = x0 + bend * t * t + Math.sin(t * 5 + when) * wave * t;
        const at = cut / 2 + (middle - cut / 2) * (1 - t * gather);
        const half = width * Math.min(1, (end - t) * 4.5) * (1 + 0.5 * (1 - t));
        for (let x = Math.floor(at - half - 1); x <= at + half + 1; x++) {
          if (x < 1 || x >= cut - 1) continue;
          const a = Math.min(1, Math.max(0, half + 0.5 - Math.abs(x - at)));
          const o = y * w + c * cut + x;
          if (a > ink[o]! || (a > 0.6 && n % 3 === 0)) {
            ink[o] = Math.max(ink[o]!, a);
            tone[o] = light * (0.75 + 0.25 * (1 - Math.abs(x - at) / (half + 1)));
          }
        }
      }
    }
  }
  const data = new Uint8Array(w * h * 4);
  for (let o = 0; o < w * h; o++) {
    const bristle = o % w >= cut * 4;
    data[o * 4] = data[o * 4 + 1] = data[o * 4 + 2] = (bristle ? 0.95 : tone[o]!) * 255;
    data[o * 4 + 3] = (bristle ? 1 : ink[o]!) * 255;
  }
  const texture = new THREE.DataTexture(data, w, h);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Manes, tails and tufts: locks of hair that shine along their length. */
export function hairMaterial() {
  const material = new THREE.MeshStandardMaterial({
    map: strands(),
    vertexColors: true,
    alphaTest: 0.3,
    side: THREE.DoubleSide,
    roughness: 0.72,
    envMapIntensity: 0.5,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <alphatest_fragment>',
        `// Seen from afar strands thin out in the smaller pictures of them; keep their weight.
        diffuseColor.a*=1.+max(0.,length(fwidth(vMapUv*vec2(640.,512.)))-1.)*mix(.24,.05,vMapUv.y);
        #include <alphatest_fragment>`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Dark at the roots, bleached toward the ends.
        diffuseColor.rgb*=mix(.55,1.18,smoothstep(0.,.75,vMapUv.y));`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        // Lit as the coat it lies on from either side.
        normal*=faceDirection;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // Hair scatters most of the glare a smooth sheet would throw back.
        reflectedLight.directSpecular*=.3; reflectedLight.indirectSpecular*=.12;`,
      );
  };
  material.customProgramCacheKey = () => 'mane';
  return material;
}
