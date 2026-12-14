import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const base = `${import.meta.env?.BASE_URL ?? '/'}assets/cc0/`;

/** CC0 Poly Haven surface photographs: name -> maps that were downloaded. */
export const SURFACE_TEXTURES = {
  large_red_bricks: ['diff', 'nor_gl'],
  painted_brick: ['diff', 'nor_gl'],
  beige_wall_001: ['diff', 'nor_gl'],
  concrete_tile_facade: ['diff', 'nor_gl'],
  rectangular_facade_tiles: ['diff', 'nor_gl'],
  asphalt_02: ['diff', 'nor_gl'],
  concrete_pavement: ['diff', 'nor_gl'],
  bitumen: ['diff'],
  clay_roof_tiles: ['diff', 'nor_gl'],
  leafy_grass: ['diff'],
  forest_leaves_02: ['diff'],
  coast_sand_01: ['diff'],
  aerial_rocks_02: ['diff'],
  brown_mud_dry: ['diff'],
  marble_01: ['diff', 'nor_gl'],
  herringbone_parquet: ['diff', 'nor_gl'],
  terrazzo_tiles: ['diff'],
  plastered_wall: ['diff'],
  dark_wood: ['diff'],
  metal_plate: ['diff', 'nor_gl'],
  dirty_carpet: ['diff'],
  bark_brown_02: ['diff', 'nor_gl'],
  pine_bark: ['diff', 'nor_gl'],
  palm_bark: ['diff'],
  rock_06: ['diff', 'nor_gl'],
  brown_planks_05: ['diff'],
  corrugated_iron: ['diff'],
} as const;
export type SurfaceName = keyof typeof SURFACE_TEXTURES;

/** CC0 Poly Haven furniture and street detail. */
export const PROP_MODELS = [
  'metal_office_desk',
  'modern_arm_chair_01',
  'Sofa_01',
  'potted_plant_04',
  'security_camera_01',
  'Drill_01',
  'CashRegister_01',
  'steel_frame_shelves_01',
  'WetFloorSign_01',
  'wall_clock',
  'exterior_aircon_unit',
  'rollershutter_door',
  'sofa_03',
  'coffee_table_round_01',
  'Television_01',
  'vintage_day_bed',
  'side_table_01',
  'wooden_crate_01',
  'Barrel_01',
  'utility_box_01',
  'classic_laptop',
  'hanging_picture_frame_01',
  'wooden_bookshelf_worn',
] as const;
export type PropName = (typeof PROP_MODELS)[number];

/** A model flattened to world-space parts, resting on y = 0 and centered on x/z. */
export interface PropTemplate {
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  size: THREE.Vector3;
}

/** Photographed surfaces and furniture, loaded once and shared by every building. */
export class WorldAssets {
  readonly textures = new Map<string, THREE.Texture>();
  readonly props = new Map<PropName, PropTemplate>();
  async load(onProgress: (done: number, total: number) => void = () => {}) {
    const loader = new THREE.TextureLoader(),
      gltf = new GLTFLoader();
    const textureJobs = Object.entries(SURFACE_TEXTURES).flatMap(([name, maps]) =>
      maps.map((map) => ({ name, map })),
    );
    const total = textureJobs.length + PROP_MODELS.length;
    let done = 0;
    const tick = () => onProgress(++done, total);
    const tasks: Promise<void>[] = textureJobs.map(async ({ name, map }) => {
      const texture = await loader.loadAsync(`${base}textures/${name}_${map}.jpg`);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 8;
      if (map === 'diff') texture.colorSpace = THREE.SRGBColorSpace;
      this.textures.set(`${name}_${map}`, texture);
      tick();
    });
    for (const name of PROP_MODELS)
      tasks.push(
        gltf.loadAsync(`${base}models/${name}/${name}.gltf`).then((result) => {
          this.props.set(name, flatten(result.scene));
          tick();
        }),
      );
    const results = await Promise.allSettled(tasks);
    const failure = results.find((result) => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
  }
  texture(name: SurfaceName, map: 'diff' | 'nor_gl' = 'diff') {
    return this.textures.get(`${name}_${map}`) ?? null;
  }
  /** Apply a photographed surface to a material. UVs are expected in world meters / scale. */
  apply(material: THREE.MeshStandardMaterial, name: SurfaceName, normalScale = 1) {
    const map = this.texture(name);
    if (map) material.map = map;
    const normal = this.texture(name, 'nor_gl');
    if (normal) {
      material.normalMap = normal;
      material.normalScale.set(normalScale, normalScale);
    }
    material.color.setHex(0xffffff);
    material.needsUpdate = true;
    return material;
  }
}

/** Bake node transforms into geometry so props can be instanced as plain parts. */
function flatten(scene: THREE.Object3D): PropTemplate {
  scene.updateMatrixWorld(true);
  const parts: PropTemplate['parts'] = [];
  const bounds = new THREE.Box3();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = (object.geometry as THREE.BufferGeometry).clone();
    geometry.applyMatrix4(object.matrixWorld);
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
    for (const material of Array.isArray(object.material) ? object.material : [object.material])
      parts.push({ geometry, material });
  });
  const center = bounds.getCenter(new THREE.Vector3());
  for (const part of parts) {
    if (part.geometry.userData.centered) continue;
    part.geometry.translate(-center.x, -bounds.min.y, -center.z);
    part.geometry.userData.centered = true;
  }
  return { parts, size: bounds.getSize(new THREE.Vector3()) };
}

export interface PropPlacement {
  name: PropName;
  x: number;
  y: number;
  z: number;
  angle: number;
  /** Fit the model to this height in meters (proportions are kept). */
  height?: number;
  /** Fit the model to this width (x extent) in meters instead. */
  width?: number;
  scale?: number;
}

/** Collects furniture placements while buildings are generated, then instances them. */
export class PropPlacer {
  readonly placements: PropPlacement[] = [];
  add(placement: PropPlacement) {
    this.placements.push(placement);
  }
  build(scene: THREE.Scene, assets: WorldAssets) {
    const groups = new Map<PropName, PropPlacement[]>();
    for (const placement of this.placements) {
      if (!groups.has(placement.name)) groups.set(placement.name, []);
      groups.get(placement.name)!.push(placement);
    }
    const matrix = new THREE.Matrix4(),
      rotation = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0);
    for (const [name, list] of groups) {
      const template = assets.props.get(name);
      if (!template) continue;
      for (const part of template.parts) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        list.forEach((placement, index) => {
          const scale =
            placement.scale ??
            (placement.height
              ? placement.height / template.size.y
              : placement.width
                ? placement.width / template.size.x
                : 1);
          matrix.compose(
            new THREE.Vector3(placement.x, placement.y, placement.z),
            rotation.setFromAxisAngle(up, placement.angle),
            new THREE.Vector3(scale, scale, scale),
          );
          mesh.setMatrixAt(index, matrix);
        });
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        mesh.name = `Prop • ${name}`;
        scene.add(mesh);
      }
    }
  }
}
