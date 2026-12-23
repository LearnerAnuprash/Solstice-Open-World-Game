import * as THREE from 'three';
import { BIOME_COLORS, SNOW_LINE, biomeAt, type Biome } from './Terrain.js';

const SNOW = new THREE.Color(0xeef2f6);

const LAYER: Record<Biome, number> = {
  coast: 2,
  city: 0,
  countryside: 0,
  forest: 1,
  desert: 2,
  highlands: 3,
  mountains: 3,
};
/** Paint ground by its biome: its layers, bare rock where it is steep and snow up high. */
export function paintGround(geometry: THREE.BufferGeometry) {
  const positions = geometry.attributes.position,
    colors: number[] = [],
    splat: number[] = [];
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      z = positions.getZ(i);
    color.setHex(BIOME_COLORS[biomeAt({ x, z })]);
    color.multiplyScalar(0.94 + 0.06 * Math.sin(x * 0.04) * Math.cos(z * 0.03));
    colors.push(color.r, color.g, color.b);
    // Blend ground layers across biome borders by sampling the neighborhood.
    const weights = [0, 0, 0, 0];
    for (const dx of [-24, 0, 24])
      for (const dz of [-24, 0, 24]) weights[LAYER[biomeAt({ x: x + dx, z: z + dz })]] += 1;
    splat.push(...weights.map((w) => w / 9));
  }
  geometry.computeVertexNormals();
  // Steep ground shows rock whatever the biome.
  const normals = geometry.attributes.normal;
  for (let i = 0; i < positions.count; i++) {
    const steep = THREE.MathUtils.smoothstep(1 - normals.getY(i), 0.06, 0.2);
    for (let k = 0; k < 3; k++) splat[i * 4 + k] *= 1 - steep;
    splat[i * 4 + 3] = Math.min(1, splat[i * 4 + 3] + steep);
  }
  geometry.setAttribute('splat', new THREE.Float32BufferAttribute(splat, 4));
  // Snow lies on the high, gentler ground; cliffs stay bare rock.
  const snow = new Float32Array(positions.count);
  for (let i = 0; i < positions.count; i++) {
    const y = positions.getY(i);
    snow[i] =
      THREE.MathUtils.smoothstep(y, SNOW_LINE - 30, SNOW_LINE + 50) *
      THREE.MathUtils.smoothstep(normals.getY(i), 0.6, 0.86);
    if (snow[i] > 0) {
      color.fromArray(colors, i * 3).lerp(SNOW, snow[i]);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
  }
  geometry.setAttribute('snow', new THREE.Float32BufferAttribute(snow, 1));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
}
