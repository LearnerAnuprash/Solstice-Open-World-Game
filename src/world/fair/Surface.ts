import * as THREE from 'three';

/**
 * What the fair's things are made of, close up: grain, brick courses, chipped lacquer, weave,
 * the crust of a bun. Each is a tile worked out in code, laid on from three sides (so nothing
 * needs unwrapping) over the color of the corners. A tile keeps how light it is, which way
 * its relief leans and how rough it is.
 */
export const LAYERS = [
  'worn',
  'lacquer',
  'weave',
  'brick',
  'stone',
  'plaster',
  'wood',
  'tile',
  'crust',
  'dough',
] as const;
export type Layer = (typeof LAYERS)[number];
const N = 512;
/** Meters one tile covers, and how deep its relief looks. */
const LAY: Record<Layer, readonly [size: number, relief: number]> = {
  worn: [1.7, 0.35],
  lacquer: [1.3, 0.22],
  weave: [0.22, 0.5],
  brick: [1.92, 1],
  stone: [2.4, 0.8],
  plaster: [3.1, 0.4],
  wood: [1.1, 0.7],
  tile: [1, 0.9],
  crust: [0.075, 0.9],
  dough: [0.09, 0.45],
};

const random = (seed: number) => {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
/** Smooth noise that repeats after a whole tile: `cx` by `cy` lumps across it. */
function lumps(cx: number, cy: number, seed: number) {
  const next = random(seed * 7919 + 11);
  const grid = Float32Array.from({ length: cx * cy }, next);
  const s = (t: number) => t * t * (3 - 2 * t);
  return (u: number, v: number) => {
    const x = (((u % 1) + 1) % 1) * cx,
      y = (((v % 1) + 1) % 1) * cy;
    const ix = Math.floor(x) % cx,
      iy = Math.floor(y) % cy,
      jx = (ix + 1) % cx,
      jy = (iy + 1) % cy;
    const a = s(x - Math.floor(x)),
      b = s(y - Math.floor(y));
    return (
      (grid[iy * cx + ix]! * (1 - a) + grid[iy * cx + jx]! * a) * (1 - b) +
      (grid[jy * cx + ix]! * (1 - a) + grid[jy * cx + jx]! * a) * b
    );
  };
}
const step = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type Texel = [light: number, height: number, rough: number];
const paint: Record<Layer, () => (u: number, v: number) => Texel> = {
  worn: () => {
    const broad = lumps(5, 5, 1),
      mid = lumps(23, 23, 2),
      fine = lumps(170, 170, 3),
      drip = lumps(60, 6, 4);
    return (u, v) => {
      const dirt = broad(u, v) * 0.5 + mid(u, v) * 0.3 + drip(u, v) * 0.2;
      return [0.86 + dirt * 0.2 + (fine(u, v) - 0.5) * 0.06, fine(u, v) * 0.5 + mid(u, v), dirt];
    };
  },
  lacquer: () => {
    const brush = lumps(140, 5, 5),
      broad = lumps(6, 6, 6),
      chip = lumps(40, 40, 7);
    return (u, v) => {
      const worn = step(0.83, 0.9, chip(u, v)) * step(0.5, 0.7, broad(u, v));
      return [
        0.92 + broad(u, v) * 0.1 - worn * 0.3 + (brush(u, v) - 0.5) * 0.05,
        brush(u, v) * 0.6 - worn * 1.6,
        broad(u, v) * 0.6 + worn,
      ];
    };
  },
  weave: () => {
    const slub = lumps(8, 130, 8),
      broad = lumps(4, 4, 9);
    return (u, v) => {
      const a = Math.sin(u * Math.PI * 2 * 64),
        b = Math.sin(v * Math.PI * 2 * 64);
      const over = Math.floor(u * 64) % 2 === Math.floor(v * 64) % 2;
      const h = over ? Math.abs(a) : Math.abs(b);
      return [0.86 + h * 0.12 + slub(u, v) * 0.08, h, 0.6 + broad(u, v) * 0.4];
    };
  },
  brick: () => {
    const tone = lumps(8, 16, 10),
      grit = lumps(200, 200, 11),
      stain = lumps(5, 3, 12),
      bite = lumps(50, 50, 13);
    const next = random(77);
    const each = Float32Array.from({ length: 256 }, next);
    return (u, v) => {
      const row = Math.floor(v * 16),
        x = u * 4 + (row % 2) * 0.5,
        col = Math.floor(x) % 4;
      const fx = Math.min(x - Math.floor(x), 1 - (x - Math.floor(x))) * 0.48,
        fy = Math.min(v * 16 - row, 1 - (v * 16 - row)) * 0.12;
      const edge = Math.min(fx, fy) + (bite(u, v) - 0.5) * 0.009;
      const face = step(0.004, 0.012, edge);
      const shade = 0.78 + each[(row * 4 + col) % 256]! * 0.3 + (tone(u, v) - 0.5) * 0.1;
      const light = face * shade + (1 - face) * 1.12;
      return [
        light * (0.8 + stain(u, v) * 0.28) + (grit(u, v) - 0.5) * 0.12,
        face * 3 + grit(u, v) * 0.5,
        0.8,
      ];
    };
  },
  stone: () => {
    const grit = lumps(230, 230, 14),
      speck = lumps(110, 110, 15),
      broad = lumps(7, 7, 16);
    const each = Float32Array.from({ length: 64 }, random(5));
    return (u, v) => {
      const row = Math.floor(v * 4),
        x = u * 2 + (row % 2) * 0.5,
        col = Math.floor(x) % 2;
      const edge = Math.min(
        Math.min(x - Math.floor(x), 1 - (x - Math.floor(x))) * 1.2,
        Math.min(v * 4 - row, 1 - (v * 4 - row)) * 0.6,
      );
      const face = step(0.003, 0.011, edge);
      return [
        (0.86 + each[row * 2 + col]! * 0.14 + (broad(u, v) - 0.5) * 0.16) * (0.62 + face * 0.38) +
          (grit(u, v) - 0.5) * 0.16 -
          step(0.8, 0.9, speck(u, v)) * 0.16,
        face * 2.2 + grit(u, v) * 0.7,
        0.75,
      ];
    };
  },
  plaster: () => {
    const streak = lumps(34, 3, 17),
      broad = lumps(5, 5, 18),
      fine = lumps(120, 120, 19),
      trowel = lumps(18, 30, 20);
    return (u, v) => [
      0.8 + broad(u, v) * 0.14 + streak(u, v) * 0.1 + fine(u, v) * 0.04,
      trowel(u, v) * 1.2 + fine(u, v) * 0.5,
      0.9,
    ];
  },
  wood: () => {
    const bend = lumps(6, 3, 21),
      line = lumps(150, 4, 22),
      pore = lumps(250, 24, 23);
    const each = Float32Array.from({ length: 8 }, random(3));
    return (u, v) => {
      const board = Math.floor(u * 6),
        fx = Math.min(u * 6 - board, 1 - (u * 6 - board));
      const w = u + bend(u, v) * 0.03;
      const rings = 0.5 + 0.5 * Math.sin((w * 40 + each[board]! * 9 + bend(v, u) * 5) * 6.283);
      const gap = step(0.012, 0.045, fx);
      return [
        (0.74 + each[board]! * 0.16 + rings * 0.1 + line(w, v) * 0.14 - pore(w, v) * 0.1) *
          (0.45 + gap * 0.55),
        gap * 2 + line(w, v) * 0.9 + pore(w, v) * 0.5,
        0.65 + rings * 0.2,
      ];
    };
  },
  // Courses of glazed tile, each lapping the one below; the roll of the tiles is modelled.
  tile: () => {
    const run = lumps(9, 9, 24),
      craze = lumps(90, 90, 25);
    const each = Float32Array.from({ length: 64 }, random(9));
    return (u, v) => {
      const row = Math.floor(v * 4),
        t = v * 4 - row;
      const lip = step(0, 0.12, t);
      return [
        (0.76 + each[(row * 4 + Math.floor(u * 4)) % 64]! * 0.2 + run(u, v) * 0.14) *
          (0.5 + lip * 0.5),
        t * -2.4 + lip * 3.2 + craze(u, v) * 0.25,
        0.15 + run(u, v) * 0.4,
      ];
    };
  },
  crust: () => {
    const a = lumps(9, 9, 26),
      b = lumps(26, 26, 27),
      c = lumps(80, 80, 28);
    return (u, v) => {
      const brown = step(0.42, 0.8, a(u, v) * 0.55 + b(u, v) * 0.45);
      const blister = Math.pow(b(u, v), 2);
      return [
        1.1 - brown * 0.5 + (c(u, v) - 0.5) * 0.18,
        blister * 5 + c(u, v) * 1.4,
        0.45 + c(u, v) * 0.4,
      ];
    };
  },
  dough: () => {
    const a = lumps(6, 6, 29),
      c = lumps(60, 60, 30);
    return (u, v) => [
      0.94 + a(u, v) * 0.08 + (c(u, v) - 0.5) * 0.04,
      a(u, v) * 2 + c(u, v),
      0.4 + a(u, v) * 0.3,
    ];
  },
};

const blank = new THREE.DataArrayTexture(new Uint8Array([255, 128, 128, 128]), 1, 1, 1);
blank.needsUpdate = true;
const surfaces = { value: blank as THREE.DataArrayTexture };
/** Work the tiles out: once, while loading. Until then everything is smooth. */
export function prepareSurfaces() {
  if (surfaces.value !== blank) return;
  const data = new Uint8Array(N * N * 4 * LAYERS.length);
  const heights = new Float32Array(N * N);
  LAYERS.forEach((name, layer) => {
    const at = paint[name]();
    const base = layer * N * N * 4;
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const [light, height, rough] = at(x / N, y / N);
        const i = y * N + x;
        heights[i] = height;
        data[base + i * 4] = Math.min(255, Math.max(0, light * 180));
        data[base + i * 4 + 3] = Math.min(255, Math.max(0, rough * 255));
      }
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const h = (dx: number, dy: number) => heights[((y + dy + N) % N) * N + ((x + dx + N) % N)]!;
        const i = base + (y * N + x) * 4;
        data[i + 1] = Math.min(255, Math.max(0, 128 + (h(1, 0) - h(-1, 0)) * 90));
        data[i + 2] = Math.min(255, Math.max(0, 128 + (h(0, 1) - h(0, -1)) * 90));
      }
  });
  const texture = new THREE.DataArrayTexture(data, N, N, LAYERS.length);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  surfaces.value = texture;
}

/** Give a material a surface. `mapped`: laid by the shape's own uv, in meters, not from outside. */
export function clothe(
  shader: THREE.WebGLProgramParametersWithUniforms,
  layer: Layer,
  mapped = false,
) {
  const [size, relief] = LAY[layer];
  const index = LAYERS.indexOf(layer).toFixed(1);
  shader.uniforms.surfaces = surfaces;
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vAt; varying vec3 vOut; varying mat3 vTurn; ${mapped ? 'varying vec2 vLaid;' : ''}`,
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vAt=position; vOut=normal; vTurn=normalMatrix;
      #ifdef USE_INSTANCING
        vTurn=normalMatrix*mat3(instanceMatrix);
      #endif
      ${mapped ? 'vLaid=uv;' : ''}`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      precision highp sampler2DArray;
      uniform sampler2DArray surfaces;
      varying vec3 vAt; varying vec3 vOut; varying mat3 vTurn; ${mapped ? 'varying vec2 vLaid;' : ''}
      vec3 leans; float roughs;`,
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        ${
          mapped
            ? `vec4 t=texture(surfaces,vec3(vLaid/${size.toFixed(3)},${index}));
        vec2 g=(t.gb-.502)*2.;
        vec3 along=normalize(cross(vec3(0.,1.,0.),vOut)+vec3(1e-4,0.,0.));
        leans=along*g.x+cross(vOut,along)*g.y;`
            : `vec3 w=pow(abs(normalize(vOut)),vec3(6.)); w/=w.x+w.y+w.z;
        vec3 p=vAt/${size.toFixed(3)};
        vec4 a=texture(surfaces,vec3(p.zy,${index})),b=texture(surfaces,vec3(p.xz,${index})),c=texture(surfaces,vec3(p.xy,${index}));
        vec4 t=a*w.x+b*w.y+c*w.z;
        leans=vec3(0.,a.b-.502,a.g-.502)*2.*w.x+vec3(b.g-.502,0.,b.b-.502)*2.*w.y+vec3(c.g-.502,c.b-.502,0.)*2.*w.z;`
        }
        diffuseColor.rgb*=t.r*1.4167;
        roughs=t.a;
      }`,
    )
    .replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor*(.72+roughs*.56),.04,1.);`,
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      { vec3 lean=vTurn*leans*${relief.toFixed(2)}; normal=normalize(normal-(lean-dot(lean,normal)*normal)); }`,
    );
}
