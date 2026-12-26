import * as THREE from 'three';

const plain = THREE.Object3D.prototype.updateMatrixWorld;
/**
 * What `updateMatrixWorld` does, but only for what can be drawn: most of the world's objects
 * are hidden at any moment (far cars, shut rooms, the fair from downtown). A hidden object is
 * brought up to date in the frame it is shown again; code that needs one sooner calls
 * `updateWorldMatrix` on it first.
 */
export function updateShown(object: THREE.Object3D, force = false) {
  // Cameras, skinned meshes and the like have more to do of their own.
  if (object.updateMatrixWorld !== plain) return object.updateMatrixWorld(force);
  if (object.matrixAutoUpdate) object.updateMatrix();
  if (object.matrixWorldNeedsUpdate || force) {
    if (object.matrixWorldAutoUpdate) {
      if (object.parent)
        object.matrixWorld.multiplyMatrices(object.parent.matrixWorld, object.matrix);
      else object.matrixWorld.copy(object.matrix);
    }
    object.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const { children } = object;
  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;
    if (child.visible) updateShown(child, force);
    // Its parent moved without it.
    else if (force) child.matrixWorldNeedsUpdate = true;
  }
}
