import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { circle, loft, sweep, type P2 } from './SportBikeShapes.js';
import { blurTexture, drawn, ModelKit } from './ModelKit.js';

/** Parts and materials the helicopter and the plane share. */
const sides = [-1, 1] as const;
/** Paint, glass, metal and lights: the materials of one kind of aircraft, `text` its lettering. */
export function aircraftMaterials(text: string) {
  const lamp = (color: number, strength: number) =>
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: strength });
  const lettering = drawn(512, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.font = 'bold 50px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2, w - 12);
  });
  return {
    paint: new THREE.MeshPhysicalMaterial({
      name: 'paint',
      color: 0xffffff,
      metalness: 0.35,
      roughness: 0.28,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
    }),
    accent: new THREE.MeshPhysicalMaterial({
      color: 0x20262d,
      metalness: 0.4,
      roughness: 0.34,
      clearcoat: 0.8,
      clearcoatRoughness: 0.2,
    }),
    white: new THREE.MeshPhysicalMaterial({
      color: 0xf1f2ee,
      metalness: 0.05,
      roughness: 0.3,
      clearcoat: 0.8,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      name: 'glass',
      color: 0x18242c,
      roughness: 0.05,
      metalness: 0.2,
      transparent: true,
      opacity: 0.34,
      clearcoat: 1,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    trim: new THREE.MeshStandardMaterial({ color: 0x2b2f34, roughness: 0.85, metalness: 0.1 }),
    lining: new THREE.MeshStandardMaterial({ color: 0x5b6066, roughness: 0.95 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x101215, roughness: 0.9 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8d949a, roughness: 0.34, metalness: 0.9 }),
    burnt: new THREE.MeshStandardMaterial({ color: 0x5b4a3e, roughness: 0.45, metalness: 0.85 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x3a3228, roughness: 0.88 }),
    belt: new THREE.MeshStandardMaterial({ color: 0xb3372a, roughness: 0.7 }),
    blade: new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.55, metalness: 0.3 }),
    tip: new THREE.MeshStandardMaterial({ color: 0xf0c22e, roughness: 0.5 }),
    red: lamp(0xff2a22, 3),
    green: lamp(0x20ff5a, 2.4),
    clear: lamp(0xfff4dd, 2.6),
    letters: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: lettering,
      transparent: true,
      // Without a page to draw letters on, nothing rather than a white bar.
      opacity: lettering ? 1 : 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      roughness: 0.5,
    }),
    screen: new THREE.MeshStandardMaterial({
      color: 0x0a0d10,
      roughness: 0.35,
      emissive: 0x000000,
    }),
    // Lit like the blades themselves, or the painted tips would glow at night.
    blur: new THREE.MeshStandardMaterial({
      roughness: 0.8,
      map: blurTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };
}
export type AircraftMaterial = keyof ReturnType<typeof aircraftMaterials>;
export type Kit = ModelKit<AircraftMaterial>;

export const block = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.03) =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).translate(x, y, z);
export const tube = (points: THREE.Vector3[], r: number, segments = 24, sides = 8) =>
  sweep(points, circle(r, sides), { segments, caps: true });

/** A seat facing forward, its cushion's middle at (x, z). */
export function seat(kit: Kit, x: number, z: number, w = 0.48, y = 0) {
  kit.add('body', 'seat', block(w, 0.13, 0.5, x, 1.06 + y, z, 0.05));
  kit.add('body', 'seat', block(w, 0.66, 0.13, x, 1.42 + y, z + 0.27, 0.055));
  kit.add('body', 'seat', block(w * 0.56, 0.2, 0.1, x, 1.83 + y, z + 0.28, 0.045));
  kit.add('body', 'trim', block(w * 0.86, 0.28, 0.4, x, 0.86 + y, z + 0.02, 0.03));
  for (const s of sides)
    kit.add('body', 'belt', block(0.04, 0.6, 0.012, x + s * w * 0.24, 1.42 + y, z + 0.2, 0.004));
}

/** One main blade along +x: a cambered section, thinner and washed out toward the tip. */
export function blade(length: number, chord: number, from: number) {
  const at = (twist: number, c: number): P2[] => {
    const cos = Math.cos(twist),
      sin = Math.sin(twist);
    return (
      [
        [-0.3, 0],
        [-0.18, 0.055],
        [0.05, 0.06],
        [0.7, 0],
        [0.05, -0.028],
        [-0.18, -0.035],
        [-0.3, 0],
      ] as const
    ).map(([x, y]) => [(x * cos - y * sin) * c, (x * sin + y * cos) * c] as const);
  };
  // Twisted most at the root, where the air is slowest.
  const root = from < length * 0.5;
  const sections = root
    ? [
        { z: from, at: at(0.17, chord * 0.7) },
        { z: from + length * 0.14, at: at(0.15, chord) },
        { z: length * 0.6, at: at(0.09, chord) },
        { z: length, at: at(0.03, chord) },
      ]
    : [
        { z: from, at: at(0.03, chord) },
        { z: length, at: at(0.03, chord * 0.92) },
      ];
  return loft(sections, { along: root ? 3 : 1, around: 2, creases: [0, 3, 6], caps: true }).rotateY(
    Math.PI / 2,
  );
}
