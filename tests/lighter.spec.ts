import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { plainer, simpler, view } from '../src/rendering/Simpler.js';
import { StaticBatch } from '../src/world/StaticBatch.js';

const triangles = (g: THREE.BufferGeometry) =>
  (g.index ? g.index.count : g.attributes.position!.count) / 3;

test('a model far off is drawn from fewer triangles in the same shape, sharing its corners', () => {
  const ball = new THREE.SphereGeometry(0.5, 64, 48);
  const plain = simpler(ball, 0.1);
  expect(triangles(plain)).toBeLessThan(triangles(ball) / 4);
  expect(triangles(plain)).toBeGreaterThan(100);
  expect(plain.attributes.position).toBe(ball.attributes.position);
  expect(simpler(ball, 0.1)).toBe(plain);
  // As big as it was, facing out, and never far from the real surface.
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const face = new THREE.Triangle(a, b, c),
    normal = new THREE.Vector3(),
    middle = new THREE.Vector3();
  let area = 0;
  for (let i = 0; i < plain.index!.count; i += 3) {
    face.setFromAttributeAndIndices(
      plain.attributes.position as THREE.BufferAttribute,
      plain.index!.getX(i),
      plain.index!.getX(i + 1),
      plain.index!.getX(i + 2),
    );
    area += face.getArea();
    face.getNormal(normal);
    face.getMidpoint(middle);
    expect(middle.length()).toBeGreaterThan(0.44);
    expect(normal.dot(middle)).toBeGreaterThan(0);
  }
  expect(area).toBeGreaterThan(Math.PI * 0.93);
  // The texture does not run backwards across its seam.
  const uv = plain.attributes.uv!;
  for (let i = 0; i < plain.index!.count; i += 3) {
    const us = [0, 1, 2].map((k) => plain.index!.getX(i + k));
    if (us.some((v) => Math.abs(plain.attributes.position!.getY(v)) > 0.4)) continue;
    const across = us.map((v) => uv.getX(v));
    expect(Math.max(...across) - Math.min(...across)).toBeLessThan(0.3);
  }
});

test('how far counts as far grows with a scope and does not flicker at the edge', () => {
  expect(plainer(20, false)).toBe(false);
  expect(plainer(40, false)).toBe(true);
  expect(plainer(29, false)).toBe(false);
  expect(plainer(29, true)).toBe(true);
  view.reach = 4;
  expect(plainer(100, false)).toBe(false);
  view.reach = 1;
});

test('scenery with many triangles is cut into areas, and the light sort stays in one piece', () => {
  const batch = new StaticBatch();
  const heavy = new THREE.MeshStandardMaterial(),
    light = new THREE.MeshStandardMaterial();
  const box = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 400; i++) batch.add(box, heavy, (i % 20) * 100 - 950, 0, i * 5 - 1000);
  for (let i = 0; i < 20; i++) batch.add(box, light, i * 100 - 950, 0, 0);
  const scene = new THREE.Scene();
  batch.build(scene);
  const drawn = (material: THREE.Material) =>
    scene.children.filter((o) => (o as THREE.Mesh).material === material) as THREE.Mesh[];
  expect(drawn(light)).toHaveLength(1);
  expect(drawn(heavy).length).toBeGreaterThan(4);
  // Nothing is lost, and each piece knows how big it is so it can be skipped.
  expect(drawn(heavy).reduce((sum, mesh) => sum + triangles(mesh.geometry), 0)).toBe(400 * 12);
  for (const mesh of drawn(heavy)) expect(mesh.geometry.boundingSphere!.radius).toBeLessThan(520);
});

test('a cell is got ready slice by slice before the player reaches it, whole and unseen', () => {
  const scene = new THREE.Scene();
  const batch = new StaticBatch({ chunk: 50, range: 40 });
  const material = new THREE.MeshStandardMaterial(),
    ball = new THREE.SphereGeometry(0.5, 32, 24);
  let corners = 0;
  for (let i = 0; i < 30; i++) {
    batch.add(ball, material, 210 + i, 0, 25);
    corners += ball.index!.count;
  }
  batch.build(scene);
  const meshes = () => scene.children as THREE.Mesh[];
  batch.show({ x: 50, z: 25 });
  expect(batch.advance()).toBe(false);
  // Within reach, but still out of range.
  batch.show({ x: 110, z: 25 });
  let frames = 0;
  while (batch.advance()) {
    frames++;
    // Each is drawn the once, wherever the camera looks, and then waits out of sight.
    const mesh = meshes().at(-1)!;
    expect(mesh.visible).toBe(true);
    mesh.onAfterRender(null!, null!, null!, null!, null!, null!);
    expect(mesh.visible).toBe(false);
  }
  expect(frames).toBeGreaterThan(2);
  expect(batch.cellCount.built).toBe(1);
  expect(meshes().reduce((n, m) => n + m.geometry.attributes.position!.count, 0)).toBe(corners);
  batch.show({ x: 180, z: 25 });
  expect(meshes().every((m) => m.visible)).toBe(true);
  batch.show({ x: 20, z: 25 });
  expect(meshes()).toHaveLength(0);
});
