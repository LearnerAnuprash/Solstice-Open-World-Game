import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { updateShown } from '../src/rendering/Matrices.js';

test('hidden objects are skipped and are right again the frame they are shown', () => {
  const scene = new THREE.Scene();
  const car = new THREE.Group(),
    fixed = new THREE.Mesh(),
    bone = new THREE.Bone();
  fixed.matrixAutoUpdate = false;
  fixed.matrix.makeTranslation(0, 1, 0);
  const still = new THREE.Group();
  still.matrixAutoUpdate = false;
  still.add(fixed);
  car.add(still, bone);
  scene.add(car);
  const at = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  car.position.x = 5;
  updateShown(scene);
  expect(at(fixed).toArray()).toEqual([5, 1, 0]);
  car.visible = false;
  car.position.x = 9;
  updateShown(scene);
  expect(at(fixed).x).toBe(5);
  // Asked for while hidden.
  bone.updateWorldMatrix(true, false);
  expect(at(bone).x).toBe(9);
  car.visible = true;
  updateShown(scene);
  expect(at(fixed).toArray()).toEqual([9, 1, 0]);
  // Hidden inside something that is not, while that moves and then stands still.
  still.visible = false;
  car.position.x = 20;
  updateShown(scene);
  still.visible = true;
  updateShown(scene);
  expect(at(fixed).toArray()).toEqual([20, 1, 0]);
});
