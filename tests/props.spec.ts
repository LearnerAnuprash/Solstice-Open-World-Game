import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { MISSIONS } from '../server/coop.js';
import { MissionScene } from '../src/game/MissionScene.js';
import { taskAt } from '../src/game/HandsOn.js';
import { everyProp, missionProp, settle } from '../src/game/MissionProps.js';

/** Labels are painted on a canvas, which only a browser has. */
test.beforeAll(() => {
  const g = new Proxy({} as Record<string, unknown>, {
    get: (_, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => {}),
    set: () => true,
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ width: 0, height: 0, getContext: () => g }) },
  });
});
test.afterAll(() => void Reflect.deleteProperty(globalThis, 'document'));

test('everything a mission can stand on a mark is modelled, on the ground, and shared', () => {
  const all = everyProp(null);
  for (const prop of all.children) {
    const box = new THREE.Box3().setFromObject(prop);
    expect(box.min.y, prop.name).toBeGreaterThan(
      // The wreck has ploughed itself in.
      prop.name === 'wreck' ? -0.8 : -0.03,
    );
    expect(box.min.y, prop.name).toBeLessThan(0.06);
    let meshes = 0;
    prop.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshes++;
      const { position, normal } = o.geometry.attributes as Record<string, THREE.BufferAttribute>;
      expect([...position!.array].every(Number.isFinite), prop.name).toBe(true);
      expect([...normal!.array].every(Number.isFinite), prop.name).toBe(true);
    });
    expect(meshes, prop.name).toBeLessThan(16);
  }
  const shapes = (o: THREE.Object3D) => {
    const list: THREE.BufferGeometry[] = [];
    o.traverse((m) => m instanceof THREE.Mesh && list.push(m.geometry));
    return list;
  };
  expect(shapes(missionProp('crate', 0, null))).toEqual(shapes(missionProp('crate', 3, null)));
});
test('every prop the missions name has a model', () => {
  const named = new Set(JSON.stringify(MISSIONS).match(/(?<="prop":")[a-z]+/g));
  expect(named.size).toBeGreaterThan(10);
  for (const name of named)
    expect(missionProp(name as 'crate', 0, null).children.length).toBeGreaterThan(0);
});
test('lamps change over when the work is done, and only on that copy', () => {
  const [mine, other] = [missionProp('valve', 0, null), missionProp('valve', 0, null)];
  const lit = (o: THREE.Object3D, name: string) => o.getObjectByName(name)!.visible;
  expect([lit(mine, 'waiting'), lit(mine, 'ready')]).toEqual([true, false]);
  settle(mine, true, 0.5);
  expect([lit(mine, 'waiting'), lit(mine, 'ready')]).toEqual([false, true]);
  expect(mine.getObjectByName('wheel')!.rotation.z).toBeLessThan(-1);
  expect([lit(other, 'waiting'), lit(other, 'ready')]).toEqual([true, false]);
  expect(other.getObjectByName('wheel')!.rotation.z).toBeCloseTo(0);
});
test('whoever works at a prop stands clear of it, facing it, with their hands on it', () => {
  const at = new THREE.Vector3(40, 3, -20);
  for (const prop of everyProp(null).children) {
    const [x0, x1, z0, z1, top] = prop.userData.size as number[];
    for (let i = 0; i < 12; i++) {
      const from = { x: at.x + Math.sin(i / 2) * 2.5, z: at.z + Math.cos(i / 2) * 2.5 };
      const task = taskAt(prop, at, from);
      if (!task) {
        expect(x1! - x0!, prop.name).toBeGreaterThan(5);
        continue;
      }
      const [x, z] = [task.x - at.x, task.z - at.z];
      const inside = x > x0! && x < x1! && z > z0! && z < z1!;
      expect(inside, prop.name).toBe(false);
      // A step ahead of them is nearer to it, and within an arm's length.
      const reach = Math.hypot(task.hands.x - task.x, task.hands.z - task.z);
      expect(reach).toBeLessThan(0.5);
      const ahead = [task.x - Math.sin(task.angle) * reach, task.z - Math.cos(task.angle) * reach];
      expect(Math.hypot(ahead[0]! - task.hands.x, ahead[1]! - task.hands.z)).toBeLessThan(0.01);
      expect(task.hands.y - at.y).toBeLessThan(1.2);
      expect(task.kneel).toBe(top! < 0.62 && !prop.userData.grip);
      // Standing there already, they stay.
      const again = taskAt(prop, at, task)!;
      expect(Math.hypot(again.x - task.x, again.z - task.z)).toBeLessThan(0.01);
    }
  }
});
test('what cannot be carried off is still there in the next stage, once, until the mission ends', () => {
  const scene = new THREE.Scene();
  const stage = new MissionScene(
    scene,
    { groundAt: () => 0 } as unknown as ConstructorParameters<typeof MissionScene>[1],
    () => null,
  );
  const machine = { x: 0, z: 0, radius: 9, prop: 'machine' as const };
  const valve = { x: 9, z: 0, radius: 2, prop: 'valve' as const, use: true, done: true };
  const crate = { x: -9, z: 0, radius: 2, prop: 'crate' as const, use: true, done: true };
  const show = (id: string, phase: number, marks: object[]) =>
    stage.update(0.1, { id, phase, marks } as never, { x: 0, z: 0 }, null);
  const standing = () => {
    const names: string[] = [];
    for (const group of scene.children)
      for (const prop of group.children) if (prop.name && prop.visible) names.push(prop.name);
    return names.sort();
  };
  show('a', 1, [machine]);
  expect(standing()).toEqual(['machine']);
  show('a', 2, [valve, crate]);
  expect(standing()).toEqual(['machine', 'valve']);
  show('a', 3, [machine]);
  expect(standing()).toEqual(['machine', 'valve']);
  show('a', 4, []);
  expect(standing()).toEqual(['machine', 'valve']);
  show('b', 1, []);
  expect(standing()).toEqual([]);
  show('a', 1, [machine]);
  stage.update(0.1, null, { x: 0, z: 0 }, null);
  expect(standing()).toEqual([]);
});
