import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { terrainHeight, VILLAGES } from './Terrain.js';
import type { City } from './City.js';

export interface VillageLot {
  x: number;
  z: number;
  width: number;
  floors: number;
  scale: number;
}

/** Assemble source modules into houses, then instance repeated surfaces per village. */
export function buildMedievalVillages(city: City, assets: ReferenceAssets) {
  const batches = new Map<string, { mesh: THREE.Mesh; transforms: THREE.Matrix4[] }>();
  let village = '';
  const transform = new THREE.Matrix4(),
    quaternion = new THREE.Quaternion();
  const place = (name: string, x: number, y: number, z: number, scale = 1, angle = 0) => {
    const model = assets.village.get(name)!;
    model.updateMatrixWorld(true);
    transform.compose(
      new THREE.Vector3(x, y, z),
      quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle),
      new THREE.Vector3(scale, scale, scale),
    );
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const key = `${village}:${object.uuid}`;
      if (!batches.has(key)) batches.set(key, { mesh: object, transforms: [] });
      batches.get(key)!.transforms.push(transform.clone().multiply(object.matrixWorld));
    });
  };
  city.villageLots.forEach((lot, index) => {
    const { x, z, width, floors, scale } = lot;
    village = VILLAGES.reduce((closest, candidate) =>
      Math.hypot(candidate.x - x, candidate.z - z) < Math.hypot(closest.x - x, closest.z - z)
        ? candidate
        : closest,
    ).name;
    const y = terrainHeight(x, z);
    const add = (name: string, dx: number, dy: number, dz: number, angle = 0) =>
      place(name, x + dx * scale, y + dy * scale, z + dz * scale, scale, angle);
    for (let floor = 0; floor < floors; floor++) {
      for (let dx = -width / 2 + 1; dx < width / 2; dx += 2) {
        const door = floor === 0 && dx === -width / 2 + 1;
        const wall = door
          ? 'Wall_Plaster_Door_Flat'
          : index % 2 && floor === 0
            ? 'Wall_UnevenBrick_Window_Wide_Flat'
            : 'Wall_Plaster_Window_Wide_Flat';
        add(wall, dx, floor * 3, 4);
        if (door) add('Door_1_Flat', dx - 0.55, 0, 4.02);
        else {
          add('Window_Wide_Flat1', dx, floor * 3, 4.01);
          add('WindowShutters_Wide_Flat_Open', dx, floor * 3, 4.08);
        }
        add('Wall_Plaster_Straight', dx, floor * 3, -4, Math.PI);
      }
      for (let dz = -3; dz < 4; dz += 2)
        for (const side of [-1, 1])
          add(
            index % 2 && floor === 0 ? 'Wall_UnevenBrick_Straight' : 'Wall_Plaster_Straight',
            (side * width) / 2,
            floor * 3,
            dz,
            (side * Math.PI) / 2,
          );
    }
    add(`Roof_RoundTiles_${width}x8`, 0, floors * 3, 0);
    add(`Roof_Front_Brick${width}`, 0, floors * 3, 4);
    add(`Roof_Front_Brick${width}`, 0, floors * 3, -4, Math.PI);
    add('Prop_Chimney', width / 2 - 0.8, floors * 3 + 0.7, -1.5);
    add('Prop_Crate', width / 2 + 1, 0, 3);
    if (index % 3 === 0) add('Prop_Wagon', width / 2 + 3, 0, -1, Math.PI / 2);
    for (let fence = -1; fence <= 1; fence++) add('Prop_WoodenFence_Single', fence * 2.3, 0, -6);
  });
  for (const { mesh, transforms } of batches.values()) {
    const instances = new THREE.InstancedMesh(mesh.geometry, mesh.material, transforms.length);
    transforms.forEach((matrix, i) => instances.setMatrixAt(i, matrix));
    instances.castShadow = instances.receiveShadow = true;
    instances.computeBoundingSphere();
    instances.name = 'Medieval village • ' + mesh.name;
    city.scene.add(instances);
  }
}
