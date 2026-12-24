import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Where the string rests and where the limbs end, in the bow's own meters (grip at 0). */
const TIP = 0.74,
  REST = 0.17;
/** An arrow's length, nock to point. */
export const ARROW_LENGTH = 0.78;

/** A tapering limb through (y, z) points, elliptical in section. */
function limb(points: readonly (readonly [number, number, number])[], side: 1 | -1) {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([y, z]) => new THREE.Vector3(0, y * side, z)),
  );
  const geometry = new THREE.TubeGeometry(curve, 26, 1, 8, false);
  const at = geometry.attributes.position as THREE.BufferAttribute;
  const center = new THREE.Vector3();
  for (let ring = 0; ring <= 26; ring++) {
    const t = ring / 26;
    curve.getPointAt(t, center);
    const k = t * (points.length - 1),
      i = Math.min(points.length - 2, Math.floor(k));
    const thick = points[i]![2] + (points[i + 1]![2] - points[i]![2]) * (k - i);
    for (let j = 0; j <= 8; j++) {
      const n = ring * 9 + j;
      at.setXYZ(
        n,
        center.x + (at.getX(n) - center.x) * thick * 1.5,
        center.y + (at.getY(n) - center.y) * thick,
        center.z + (at.getZ(n) - center.z) * thick * 0.8,
      );
    }
  }
  geometry.computeVertexNormals();
  return geometry;
}
let arrowParts: {
  shaft: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  vanes: THREE.BufferGeometry;
} | null = null;
const wood = new THREE.MeshStandardMaterial({ color: 0xc9a56b, roughness: 0.6 });
const steel = new THREE.MeshStandardMaterial({ color: 0xb9c2c8, metalness: 0.8, roughness: 0.3 });
const feather = new THREE.MeshStandardMaterial({
  color: 0xd8cdb8,
  roughness: 0.95,
  side: THREE.DoubleSide,
});
/** An arrow: its nock at the origin, flying toward −z. Shares its parts with every other. */
export function arrowModel() {
  if (!arrowParts) {
    const fletch = new THREE.Shape([
      new THREE.Vector2(0.03, 0.003),
      new THREE.Vector2(0.045, 0.022),
      new THREE.Vector2(0.075, 0.02),
      new THREE.Vector2(0.13, 0.003),
    ]);
    const vane = new THREE.ShapeGeometry(fletch).rotateY(Math.PI / 2);
    arrowParts = {
      shaft: new THREE.CylinderGeometry(0.0038, 0.0038, ARROW_LENGTH, 7)
        .rotateX(Math.PI / 2)
        .translate(0, 0, -ARROW_LENGTH / 2),
      head: new THREE.ConeGeometry(0.0115, 0.055, 4)
        .scale(1, 1, 0.45)
        .rotateX(-Math.PI / 2)
        .translate(0, 0, -ARROW_LENGTH - 0.015),
      vanes: mergeGeometries([0, 1, 2].map((i) => vane.clone().rotateZ((i * Math.PI * 2) / 3)))!,
    };
  }
  const arrow = new THREE.Group();
  arrow.add(
    new THREE.Mesh(arrowParts.shaft, wood),
    new THREE.Mesh(arrowParts.head, steel),
    new THREE.Mesh(arrowParts.vanes, feather),
  );
  return arrow;
}

/** A recurve hunting bow: laminated limbs, a leather grip, and a string that draws. */
export function bowModel() {
  const root = new THREE.Group();
  const laminate = new THREE.MeshStandardMaterial({ color: 0x5b3218, roughness: 0.42 });
  const pale = new THREE.MeshStandardMaterial({ color: 0xc79a5c, roughness: 0.5 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x2b1c13, roughness: 0.9 });
  const cord = new THREE.MeshStandardMaterial({ color: 0xe9e2cf, roughness: 0.8 });
  // Out from the grip, forward of it, and curling away from the archer at the tips.
  const line = [
    [0, 0, 0.017],
    [0.12, -0.012, 0.018],
    [0.3, 0.02, 0.013],
    [0.5, 0.1, 0.01],
    [0.66, 0.17, 0.008],
    [TIP, REST - 0.03, 0.006],
  ] as const;
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  };
  add(mergeGeometries([limb(line, 1), limb(line, -1)])!, laminate);
  add(
    mergeGeometries(
      ([1, -1] as const).map((side) =>
        limb(
          line.map(([y, z, w]) => [y, z - 0.006, w * 0.72] as const),
          side,
        ),
      ),
    )!,
    pale,
  );
  add(new THREE.CapsuleGeometry(0.021, 0.095, 4, 10).scale(0.95, 1, 1.25), leather);
  const strand = new THREE.CylinderGeometry(0.0022, 0.0022, 1, 5).translate(0, 0.5, 0);
  const strings = [add(strand, cord), add(strand, cord)];
  const arrow = arrowModel();
  root.add(arrow);
  root.userData.owned = true;
  root.userData.muzzle = [0, 0.03, -0.55];
  const nock = new THREE.Vector3(),
    tip = new THREE.Vector3(),
    way = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0),
    ahead = new THREE.Vector3(0, 0, -1);
  /** The string pulled to a point in the bow's own space (null: at rest). */
  root.userData.bend = (to: THREE.Vector3 | null, nocked: boolean) => {
    nock.set(0, 0.03, REST - 0.03);
    if (to) nock.copy(to);
    strings.forEach((string, i) => {
      tip.set(0, i ? -TIP : TIP, REST - 0.03);
      way.subVectors(nock, tip);
      string.position.copy(tip);
      string.scale.set(1, way.length(), 1);
      string.quaternion.setFromUnitVectors(up, way.normalize());
    });
    arrow.visible = nocked;
    if (!nocked) return;
    arrow.position.copy(nock);
    // Over the rest, just above the hand.
    way.set(0.012, 0.035, -0.02).sub(nock).normalize();
    arrow.quaternion.setFromUnitVectors(ahead, way);
  };
  return root;
}
/** Bow and arrow on somebody's back: the string home, no arrow on it. */
export function restBow(model: THREE.Object3D) {
  (model.userData.bend as ((to: null, nocked: boolean) => void) | undefined)?.(null, false);
}
/** A leather quiver with arrows in it, mouth up, for the back. */
export function quiverModel() {
  const root = new THREE.Group();
  root.userData.owned = true;
  const leather = new THREE.MeshStandardMaterial({
    color: 0x4a2f1d,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  const tube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.062, 0.048, 0.52, 14, 1, true).scale(1, 1, 0.75),
    leather,
  );
  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(0.062, 0.007, 6, 16).scale(1, 0.75, 1).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x241509, roughness: 0.8 }),
  );
  trim.position.y = 0.26;
  tube.castShadow = true;
  root.add(tube, trim);
  for (let i = 0; i < 6; i++) {
    const arrow = arrowModel();
    const a = (i / 6) * Math.PI * 2;
    // Points down in the quiver, feathers showing.
    arrow.rotation.set(-Math.PI / 2 + Math.sin(a) * 0.05, 0, Math.cos(a) * 0.05);
    arrow.position.set(Math.cos(a) * 0.034, 0.42 - (i % 3) * 0.025, Math.sin(a) * 0.024);
    root.add(arrow);
  }
  return root;
}
