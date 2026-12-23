import * as THREE from 'three';
import { block, tube } from './AircraftParts.js';
import { ModelKit } from './ModelKit.js';
import { mirrored, rod } from './SportBikeShapes.js';
import { sportBikeModel } from './SportBike.js';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const beacon = (color: number, emissive: number) =>
  new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0.15, roughness: 0.3 });

let built: THREE.Group | null = null;
/**
 * The police's own version of the sport bike: white with blue checks, panniers and a radio
 * box behind the saddle, crash bars, a tall screen, and blue and red lights fore and aft.
 */
export function policeBikeModel() {
  if (built) return built;
  const scene = sportBikeModel().clone(true);
  const model = scene.children[0]!;
  model.userData = { ...sportBikeModel().children[0]!.userData };
  const kit = new ModelKit({
    shell: new THREE.MeshPhysicalMaterial({
      name: 'paint',
      color: 0xf1f3f2,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
    }),
    dark: new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.7 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd8dcdf, roughness: 0.2, metalness: 0.95 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xbcd2dc,
      roughness: 0.05,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  });
  // Panniers clear of the pillion's feet, and the radio box on its rack.
  const pannier = block(0.13, 0.27, 0.36, 0.285, 0.76, 0.79, 0.045);
  const lid = block(0.135, 0.02, 0.365, 0.285, 0.8, 0.79, 0.008);
  const latch = block(0.012, 0.05, 0.05, 0.355, 0.79, 0.79, 0.004);
  kit.add('extra', 'shell', pannier, mirrored(pannier));
  kit.add('extra', 'dark', lid, mirrored(lid));
  kit.add('extra', 'chrome', latch, mirrored(latch));
  kit.add('extra', 'shell', block(0.3, 0.17, 0.24, 0, 1.13, 0.9, 0.045));
  kit.add('extra', 'dark', block(0.305, 0.016, 0.245, 0, 1.15, 0.9, 0.006));
  const rack = tube([v(0.12, 1.0, 0.72), v(0.13, 1.03, 0.85), v(0.1, 1.03, 1.0)], 0.009, 12, 6);
  kit.add('extra', 'chrome', rack, mirrored(rack));
  // Crash bars round the engine, the aerial, and the blue light's mast.
  const bar = tube(
    [v(0.16, 0.72, -0.4), v(0.34, 0.62, -0.42), v(0.36, 0.42, -0.36), v(0.17, 0.3, -0.28)],
    0.013,
    24,
    8,
  );
  kit.add('extra', 'chrome', bar, mirrored(bar));
  kit.add('extra', 'dark', rod(v(-0.12, 1.2, 0.98), v(-0.13, 1.75, 1.06), 0.004, 0.002, 5));
  kit.add('extra', 'chrome', rod(v(0.11, 1.2, 0.98), v(0.11, 1.42, 1.0), 0.008, 0.008, 6));
  // A taller screen over the sport one.
  const screen = new THREE.CylinderGeometry(
    0.2,
    0.25,
    0.32,
    18,
    1,
    true,
    Math.PI * 0.68,
    Math.PI * 0.64,
  )
    .rotateX(0.55)
    .translate(0, 1.2, -0.42);
  kit.add('extra', 'glass', screen);
  model.add(...kit.meshes('extra', ['glass']));
  const blue = beacon(0x3388ff, 0x2266ff),
    red = beacon(0xff3344, 0xff2233);
  const lamp = (
    name: string,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    r = 0.035,
  ) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8).scale(1.2, 0.9, 0.8), material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    model.add(mesh);
  };
  lamp('BEACON_0', blue, -0.17, 1.02, -0.72);
  lamp('BEACON_1', red, 0.17, 1.02, -0.72);
  lamp('BEACON_2', blue, 0.11, 1.45, 1.0, 0.045);
  lamp('BEACON_3', red, 0, 1.24, 1.0);
  built = scene;
  return scene;
}
