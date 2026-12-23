import * as THREE from 'three';
import { drawn } from './ModelKit.js';

/** The box of the body its side markings are painted on, front to back and bottom to top. */
interface Panel {
  z: readonly [number, number];
  y: readonly [number, number];
}
type Marked = 'interceptor' | 'swat' | 'policebike';
const PANELS: Record<Marked, Panel> = {
  interceptor: { z: [-2.26, 2.26], y: [0.15, 1.25] },
  swat: { z: [-2.6, 2.6], y: [0.35, 2.15] },
  policebike: { z: [-1.05, 1.05], y: [0.3, 1.2] },
};
export const LIVERY_PAINT: Record<Marked, number> = {
  interceptor: 0x0c1119,
  swat: 0x12161c,
  policebike: 0xf1f3f2,
};
const W = 1024;

/** Blue and white squares, in two rows. */
function checks(g: CanvasRenderingContext2D, y: number, size: number, from = 0, to = W) {
  for (let row = 0; row < 2; row++)
    for (let x = from; x < to; x += size) {
      g.fillStyle = (x / size + row) % 2 < 1 ? '#1f5fd0' : '#f3f5f7';
      g.fillRect(x, y + row * size, size, size);
    }
}
/** `x` turns a place along the body (0 nose, 1 tail) into one on the canvas for that flank. */
type Draw = (g: CanvasRenderingContext2D, h: number, x: (along: number) => number) => void;
const words = (
  g: CanvasRenderingContext2D,
  text: string,
  font: string,
  color: string,
  x: number,
  y: number,
  width: number,
) => {
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y, width);
};
const DRAW: Record<Marked, Draw> = {
  interceptor(g, h, x) {
    // White doors on black, a checkered belt from nose to tail.
    g.fillStyle = '#f3f5f7';
    g.beginPath();
    g.moveTo(x(0.3), h);
    g.lineTo(x(0.37), 0);
    g.lineTo(x(0.66), 0);
    g.lineTo(x(0.71), h);
    g.fill();
    checks(g, h * 0.4, 16);
    words(g, 'POLICE', '900 62px sans-serif', '#0c1119', x(0.515), h * 0.68, 270);
  },
  swat(g, h, x) {
    checks(g, h * 0.53, 12);
    words(g, 'POLICE', '900 78px sans-serif', '#eef1f4', x(0.68), h * 0.36, 330);
    words(g, 'TACTICAL UNIT', '700 36px sans-serif', '#eef1f4', x(0.68), h * 0.72, 320);
  },
  policebike(g, h, x) {
    checks(g, h * 0.36, 20);
    words(g, 'POLICE', '900 60px sans-serif', '#10151c', x(0.34), h * 0.62, 230);
  },
};

const painted = new Map<Marked, THREE.CanvasTexture | null>();
function markings(kind: Marked) {
  let map = painted.get(kind);
  if (map === undefined) {
    const panel = PANELS[kind];
    const height = Math.round((W * (panel.y[1] - panel.y[0])) / (panel.z[1] - panel.z[0]));
    // The left flank above, the right one below: each reads from left to right.
    map = drawn(W, height * 2, (g) => {
      DRAW[kind](g, height, (along) => along * W);
      g.translate(0, height);
      DRAW[kind](g, height, (along) => (1 - along) * W);
    }) as THREE.CanvasTexture | null;
    painted.set(kind, map);
  }
  return map;
}

const marked = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
/**
 * The same geometry, remembering where each vertex was on the whole vehicle: doors cut out
 * of it and swung open keep their share of the markings.
 */
export function markedGeometry(source: THREE.BufferGeometry) {
  let geometry = marked.get(source);
  if (!geometry) {
    geometry = source.clone();
    const position = source.getAttribute('position'),
      normal = source.getAttribute('normal');
    const at = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++)
      at.set([position.getX(i), position.getY(i), position.getZ(i), normal.getX(i)], i * 4);
    geometry.setAttribute('markAt', new THREE.BufferAttribute(at, 4));
    marked.set(source, geometry);
  }
  return geometry;
}

/** Paint the police markings over a body's paint, projected onto its flanks. */
export function applyLivery(material: THREE.MeshStandardMaterial, kind: Marked) {
  const map = markings(kind);
  if (!map) return material;
  const panel = PANELS[kind];
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.markMap = { value: map };
    shader.uniforms.markBox = {
      value: new THREE.Vector4(panel.z[0], panel.z[1], panel.y[0], panel.y[1]),
    };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 markAt;\nvarying vec4 vMark;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMark = markAt;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D markMap;\nuniform vec4 markBox;\nvarying vec4 vMark;',
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec2 markUv = vec2(
          ( vMark.z - markBox.x ) / ( markBox.y - markBox.x ),
          ( vMark.y - markBox.z ) / ( markBox.w - markBox.z ) );
        // The nose points to −z: on the right-hand side the writing runs the other way.
        float right = step( 0.0, vMark.x );
        markUv.x = mix( markUv.x, 1.0 - markUv.x, right );
        markUv.y = clamp( markUv.y, 0.005, 0.995 ) * 0.5 + ( 1.0 - right ) * 0.5;
        vec4 mark = texture2D( markMap, markUv );
        diffuseColor.rgb = mix( diffuseColor.rgb, mark.rgb,
          mark.a * smoothstep( 0.3, 0.5, abs( vMark.w ) ) );`,
      );
  };
  material.customProgramCacheKey = () => `${key}-marked`;
  return material;
}
