import * as THREE from 'three';

/**
 * Clothing painted onto the rigged body in its bind pose. The supplied character has
 * a bare base mesh, so shirts, trousers and shoes are drawn by region in the shader:
 * regions follow the skin because they are chosen from the unskinned vertex position.
 */
export interface Outfit {
  shirt: number;
  pants: number;
  shoes: number;
  /** 0 = sleeveless, 1 = short sleeves, 2 = long sleeves. */
  sleeves: 0 | 1 | 2;
  /** Trouser length: 1 = full length, 0.5 = shorts. */
  legs: number;
  /** Optional second color for a jacket over the shirt (the shirt shows down the middle). */
  jacket?: number;
  /** Small chest stripe or badge color. */
  badge?: number;
  hat?: 'cap' | 'police' | 'beanie';
  hatColor?: number;
}

export const OUTFITS = {
  police: {
    shirt: 0x24324f,
    pants: 0x1b2233,
    shoes: 0x111111,
    sleeves: 1,
    legs: 1,
    badge: 0xe7c55a,
    hat: 'police',
    hatColor: 0x1b2233,
  },
  guard: {
    shirt: 0xdfe3e6,
    pants: 0x2a2d33,
    shoes: 0x111111,
    sleeves: 2,
    legs: 1,
    jacket: 0x2a2d33,
    badge: 0xc9a43a,
  },
  teller: {
    shirt: 0xf0efe9,
    pants: 0x2b3442,
    shoes: 0x1c1a18,
    sleeves: 2,
    legs: 1,
    jacket: 0x2b3442,
  },
  clerk: {
    shirt: 0xb2382f,
    pants: 0x2c2f36,
    shoes: 0x22201d,
    sleeves: 1,
    legs: 1,
    hat: 'cap',
    hatColor: 0xb2382f,
  },
  gang: {
    shirt: 0x6b2a78,
    pants: 0x2a2a2a,
    shoes: 0xe9e9e9,
    sleeves: 0,
    legs: 1,
    hat: 'beanie',
    hatColor: 0x4a1a55,
  },
  player: {
    shirt: 0xe8e4dc,
    pants: 0x3a4e6e,
    shoes: 0xe6e6e6,
    sleeves: 1,
    legs: 1,
  },
} satisfies Record<string, Outfit>;

const SHIRTS = [
  0xe8e4dc, 0x3b5f8a, 0x8c3b3b, 0x4d6b4a, 0xd8b26a, 0x2d2d33, 0x9c7fb5, 0xd98f6c, 0x6c8ca8,
  0xf2efe6,
];
const PANTS = [0x2f3d55, 0x3a3a3a, 0x8b7a5e, 0x24292f, 0x5d4a3a, 0x6f7f8f, 0xc9b99a];
const SHOES = [0xeeeeee, 0x1d1d1d, 0x6b4a2e, 0x2b3a55];

/** Everyday clothes for a pedestrian, varied but stable per index. */
export function crowdOutfit(index: number): Outfit {
  const h = (n: number) => Math.abs(Math.sin(index * 12.9898 + n * 78.233) * 43758.5453) % 1;
  return {
    shirt: SHIRTS[Math.floor(h(1) * SHIRTS.length)],
    pants: PANTS[Math.floor(h(2) * PANTS.length)],
    shoes: SHOES[Math.floor(h(3) * SHOES.length)],
    sleeves: h(4) > 0.75 ? 2 : h(4) > 0.12 ? 1 : 0,
    legs: h(5) > 0.78 ? 0.5 : 1,
    jacket: h(6) > 0.82 ? [0x2a2d33, 0x5a4632, 0x3b4a3a][Math.floor(h(7) * 3)] : undefined,
    hat: h(8) > 0.88 ? 'cap' : undefined,
    hatColor: SHIRTS[Math.floor(h(9) * SHIRTS.length)],
  };
}

interface OutfitUniforms {
  shirt: { value: THREE.Color };
  pants: { value: THREE.Color };
  shoes: { value: THREE.Color };
  jacket: { value: THREE.Color };
  badge: { value: THREE.Color };
  style: { value: THREE.Vector4 };
  height: { value: number };
}

/** Install clothing on a body material (once), then recolor it through uniforms. */
export function dressMaterial(
  material: THREE.MeshStandardMaterial,
  height: number,
  outfit: Outfit,
) {
  let uniforms = material.userData.outfit as OutfitUniforms | undefined;
  if (!uniforms) {
    uniforms = {
      shirt: { value: new THREE.Color() },
      pants: { value: new THREE.Color() },
      shoes: { value: new THREE.Color() },
      jacket: { value: new THREE.Color() },
      badge: { value: new THREE.Color() },
      style: { value: new THREE.Vector4() },
      height: { value: height },
    };
    material.userData.outfit = uniforms;
    const bound = uniforms;
    material.customProgramCacheKey = () => 'outfit-v1';
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        outfitShirt: bound.shirt,
        outfitPants: bound.pants,
        outfitShoes: bound.shoes,
        outfitJacket: bound.jacket,
        outfitBadge: bound.badge,
        outfitStyle: bound.style,
        outfitHeight: bound.height,
      });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vBind;
          uniform vec3 outfitShirt; uniform vec3 outfitPants; uniform vec3 outfitShoes;
          uniform vec3 outfitJacket; uniform vec3 outfitBadge; uniform vec4 outfitStyle;
          uniform float outfitHeight;`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          {
            // Proportions of the bind (T) pose: arms span along x at shoulder height.
            float h = vBind.y / outfitHeight;
            float ax = abs(vBind.x) / outfitHeight;
            float front = vBind.z;
            float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            // Keep a little of the body's shading so folds and muscles still read.
            float fold = clamp(0.75 + luma * 0.6, 0.7, 1.15);
            float sleeves = outfitStyle.x;
            float legs = outfitStyle.y;
            float jacket = outfitStyle.z;
            float badge = outfitStyle.w;
            bool arm = ax > 0.125 && h > 0.68;
            bool torso = !arm && h > 0.505 && h < 0.815;
            bool sleeve = arm && ((sleeves > 1.5 && ax < 0.41) || (sleeves > 0.5 && ax < 0.175));
            bool shoe = h < 0.058;
            float hem = legs > 0.75 ? 0.07 : 0.31;
            bool trousers = !arm && !shoe && h >= hem && h <= 0.525;
            vec3 cloth = vec3(-1.0);
            if (torso || sleeve) {
              cloth = outfitShirt;
              if (jacket > 0.5 && (arm || abs(vBind.x) > 0.035 || front < 0.0)) cloth = outfitJacket;
              if (badge > 0.5 && !arm && front > 0.06 && vBind.x > 0.05 && vBind.x < 0.11 && h > 0.70 && h < 0.735) cloth = outfitBadge;
              // Belt line.
              if (!arm && h < 0.535) cloth = outfitPants * 0.55;
            } else if (trousers) {
              cloth = outfitPants;
            } else if (shoe) {
              cloth = outfitShoes;
            }
            if (cloth.r >= 0.0) diffuseColor.rgb = cloth * fold;
          }`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nif (vBind.y / outfitHeight < 0.815 && vBind.y / outfitHeight > 0.058) roughnessFactor = max(roughnessFactor, 0.85);',
        );
    };
    material.needsUpdate = true;
  }
  uniforms.height.value = height;
  uniforms.shirt.value.setHex(outfit.shirt);
  uniforms.pants.value.setHex(outfit.pants);
  uniforms.shoes.value.setHex(outfit.shoes);
  uniforms.jacket.value.setHex(outfit.jacket ?? outfit.shirt);
  uniforms.badge.value.setHex(outfit.badge ?? outfit.shirt);
  uniforms.style.value.set(
    outfit.sleeves,
    outfit.legs,
    outfit.jacket === undefined ? 0 : 1,
    outfit.badge === undefined ? 0 : 1,
  );
}

/** A hat modelled in the bind pose's world space, for attaching to the head bone. */
export function hatMesh(kind: NonNullable<Outfit['hat']>, color: number, top: number) {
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
