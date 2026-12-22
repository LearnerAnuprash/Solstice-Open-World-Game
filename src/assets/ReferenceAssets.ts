import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Appearance } from '../core/Appearance.js';
import { VEHICLE_KINDS, VEHICLE_TYPES, type VehicleKind } from '../entities/VehicleTypes.js';
import { Clothes } from '../entities/Clothes.js';

export const VILLAGE_MODELS = [
  'Wall_Plaster_Straight',
  'Wall_Plaster_Window_Wide_Flat',
  'Wall_Plaster_Door_Flat',
  'Wall_UnevenBrick_Straight',
  'Wall_UnevenBrick_Window_Wide_Flat',
  'Roof_RoundTiles_6x8',
  'Roof_RoundTiles_4x8',
  'Roof_Front_Brick6',
  'Roof_Front_Brick4',
  'Door_1_Flat',
  'Window_Wide_Flat1',
  'WindowShutters_Wide_Flat_Open',
  'Prop_Chimney',
  'Prop_Crate',
  'Prop_Wagon',
  'Prop_WoodenFence_Single',
];
/** Dr. Krosto's laboratory: furniture and kit from the Sci-Fi Essentials Kit. */
export const LAB_MODELS = [
  'Prop_Desk_L',
  'Prop_Desk_Medium',
  'Prop_Desk_Small',
  'Prop_Shelves_WideTall',
  'Prop_Shelves_ThinTall',
  'Prop_Shelves_WideShort',
  'Prop_Locker',
  'Prop_Chair',
  'Prop_Barrel1',
  'Prop_Barrel2_Closed',
  'Prop_Crate',
  'Prop_Crate_Tarp',
  'Prop_Chest',
  'Prop_HealthPack',
  'Prop_HealthPack_Tube',
  'Prop_Syringe',
  'Prop_Mug',
  'Prop_KeyCard',
  'Prop_SatelliteDish',
] as const;
export const GUN_MODELS = [
  'Pistol_1',
  'AssaultRifle_1',
  'Shotgun_1',
  'SubmachineGun_1',
  'SniperRifle_1',
];

const base = `${import.meta.env?.BASE_URL ?? '/'}assets/`;
/** The vehicle files to load: kinds that share a model (the taxi is a sedan) share one. */
const VEHICLE_FILES = [
  ...new Set(VEHICLE_KINDS.flatMap((kind) => VEHICLE_TYPES[kind].model ?? [])),
];
export class ReferenceAssetError extends Error {}
/** One download and one shared geometry/texture allocation per source asset. */
const windowGlass = new THREE.MeshStandardMaterial({
  name: 'glass',
  color: 0x1b2530,
  roughness: 0.15,
  metalness: 0.3,
  transparent: true,
  opacity: 0.45,
  depthWrite: false,
  side: THREE.DoubleSide,
});
/**
 * The police cruiser's windows share a material with its tires. Split those triangles off
 * as tinted glass, so whoever sits inside can be seen.
 */
function glaze(kind: VehicleKind, model: THREE.Group) {
  const meshes: THREE.Mesh[] = [];
  model.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  for (const mesh of meshes) {
    const { geometry } = mesh;
    const name = (mesh.material as THREE.Material).name;
    const index = geometry.index,
      position = geometry.getAttribute('position');
    if (!index) continue;
    let pane: ((a: number, b: number, c: number) => boolean) | null = null;
    // Above the belt line, the cruiser's dark parts are its windows.
    if (kind === 'police' && name === '02___Default')
      pane = (a, b, c) => (position.getY(a) + position.getY(b) + position.getY(c)) / 3 > 0.95;
    if (!pane) continue;
    const solid: number[] = [],
      glass: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i),
        b = index.getX(i + 1),
        c = index.getX(i + 2);
      (pane(a, b, c) ? glass : solid).push(a, b, c);
    }
    if (!glass.length) continue;
    geometry.setIndex(solid);
    const windows = new THREE.BufferGeometry();
    for (const [attribute, data] of Object.entries(geometry.attributes))
      windows.setAttribute(attribute, data);
    windows.setIndex(glass);
    const panes = new THREE.Mesh(windows, windowGlass);
    panes.name = 'glass';
    mesh.add(panes);
  }
}

export class ReferenceAssets {
  readonly characters = new Map<Appearance['body'], THREE.Group>();
  readonly hairstyles = new Map<string, THREE.Group>();
  readonly skinTextures = new Map<string, THREE.Texture>();
  readonly village = new Map<string, THREE.Group>();
  readonly monsters = new Map<string, THREE.Group>();
  readonly weapons = new Map<string, THREE.Group>();
  readonly lab = new Map<string, THREE.Group>();
  readonly clothes = new Clothes();
  animations: THREE.AnimationClip[] = [];
  animationSource: THREE.Group | null = null;
  readonly retargeted = new Map<string, THREE.AnimationClip[]>();
  /** One prepared model per vehicle kind, shared by every car of that kind. */
  readonly vehicles = new Map<VehicleKind, THREE.Group>();
  /**
   * Converted buildings by name: ROW_03 … ROW_21, PIZZERIA, HOUSE, CABIN and LOOKOUT (see
   * world/Scenery), and the backcountry's plants, rocks and logs (see world/Backcountry).
   */
  readonly scenery = new Map<string, THREE.Object3D>();
  get car() {
    return this.vehicles.get('sports') ?? null;
  }
  private pending: Promise<void> | null = null;
  /** Give a vehicle its kind's imported model, once models have loaded. */
  dressVehicle(vehicle: { kind: VehicleKind; useModel(source: THREE.Group): void }) {
    const model = this.vehicles.get(vehicle.kind);
    if (model) vehicle.useModel(model);
  }
  load(onProgress: (message: string, fraction?: number) => void = () => {}) {
    return (this.pending ??= this.loadAll(onProgress).catch((error) => {
      this.pending = null;
      throw new ReferenceAssetError(
        `Reference models could not be loaded: ${error instanceof Error ? error.message : String(error)}`,
      );
    }));
  }
  private async loadAll(onProgress: (message: string, fraction?: number) => void) {
    let completed = 0;
    const total = 43 + LAB_MODELS.length + VEHICLE_FILES.length;
    const progress = () =>
      onProgress(
        `Loading people, cars and the world · ${++completed} / ${total}`,
        completed / total,
      );
    const loader = new GLTFLoader(),
      textures = new THREE.TextureLoader();
    const model = async (name: string, vehicle = false) => {
      const result = await loader.loadAsync(
        `${base}${vehicle ? 'vehicles' : 'characters'}/${name}`,
      );
      result.scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.castShadow = object.receiveShadow = true;
          // Animated poses can move outside glTF's rest-pose bounding box.
          if (object instanceof THREE.SkinnedMesh) object.frustumCulled = false;
        }
      });
      progress();
      return result.scene;
    };
    const skin = async (key: string, name: string) => {
      const texture = await textures.loadAsync(`${base}characters/${name}`);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.anisotropy = 4;
      this.skinTextures.set(key, texture);
      progress();
    };
    const villageTextures = new Map<string, THREE.Texture>();
    const villageMaterials = new Map<string, THREE.MeshStandardMaterial>();
    const extension = async (
      folder: string,
      name: string,
      target: Map<string, THREE.Group>,
      format = 'glb',
    ) => {
      const result = await loader.loadAsync(`${base}${folder}/${name}.${format}`);
      result.scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.castShadow = object.receiveShadow = true;
          if (object instanceof THREE.SkinnedMesh) object.frustumCulled = false;
        }
      });
      if (folder === 'village' || folder === 'scifi')
        result.scene.traverse((object) => {
          if (!(object instanceof THREE.Mesh)) return;
          const material = object.material as THREE.MeshStandardMaterial;
          for (const key of [
            'map',
            'normalMap',
            'roughnessMap',
            'metalnessMap',
            'aoMap',
          ] as const) {
            const texture = material[key];
            if (!texture) continue;
            const index = result.parser.associations.get(texture)?.textures;
            const definition = index === undefined ? undefined : result.parser.json.textures[index];
            const image = definition ? result.parser.json.images[definition.source].uri : undefined;
            if (!image) continue;
            const uri = `${folder}/${image}`;
            const cached = villageTextures.get(uri);
            if (cached) {
              material[key] = cached;
              if (cached !== texture) texture.dispose();
            } else villageTextures.set(uri, texture);
          }
          const key = [
            material.name,
            material.color.getHex(),
            material.map?.uuid,
            material.normalMap?.uuid,
            material.roughnessMap?.uuid,
            material.side,
            material.roughness,
          ].join(':');
          const shared = villageMaterials.get(key);
          if (shared) {
            object.material = shared;
            if (shared !== material) material.dispose();
          } else villageMaterials.set(key, material);
        });
      if (folder === 'weapons')
        result.scene.userData.muzzle = result.scene.getObjectByName(name)?.userData.muzzle;
      target.set(name, result.scene);
      progress();
    };
    const tasks = [
      loader.loadAsync(`${base}animations/universal.gltf`).then((result) => {
        this.animations = result.animations;
        this.animationSource = result.scene;
        progress();
      }),
      ...VILLAGE_MODELS.map((name) => extension('village', name, this.village, 'gltf')),
      ...['Imp', 'Puglin'].map((name) => extension('monsters', name, this.monsters)),
      ...GUN_MODELS.map((name) => extension('weapons', name, this.weapons)),
      ...LAB_MODELS.map((name) => extension('scifi', name, this.lab, 'gltf')),
      this.clothes.load(loader, base, progress),
      model('Superhero_Male_FullBody.gltf').then((scene) => {
        this.characters.set('male', scene);
      }),
      model('Superhero_Female_FullBody.gltf').then((scene) => {
        this.characters.set('female', scene);
      }),
      ...[
        'Hair_Buzzed',
        'Hair_BuzzedFemale',
        'Hair_Buns',
        'Hair_Long',
        'Hair_SimpleParted',
        'Hair_Beard',
      ].map((name) =>
        model(`${name}.gltf`).then((scene) => {
          this.hairstyles.set(name, scene);
        }),
      ),
      // Kinds that share a model (the taxi is a sedan) share one download.
      ...VEHICLE_FILES.map((file) =>
        model(`${file}.glb`, true).then((scene) => {
          for (const kind of VEHICLE_KINDS.filter((k) => VEHICLE_TYPES[k].model === file)) {
            glaze(kind, scene);
            this.vehicles.set(kind, scene);
          }
        }),
      ),
      ...['rowhouses', 'pizzeria', 'house', 'vegetation'].map(async (name) => {
        const result = await loader.loadAsync(`${base}scenery/${name}.glb`);
        const root = result.scene.children[0] ?? result.scene;
        if (name === 'rowhouses') for (const row of root.children) this.scenery.set(row.name, row);
        else if (name === 'vegetation')
          // Plants by name (and their light builds), the cabin and the lookout.
          for (const part of [...root.children]) {
            if (part.name === 'PLANTS')
              for (const plant of part.children) this.scenery.set(plant.name, plant);
            else this.scenery.set(part.name, part);
          }
        else this.scenery.set(root.name, root);
        progress();
      }),
      skin('male:light', 'T_Superhero_Male_Ligh.png'),
      skin('male:dark', 'T_Superhero_Male_Dark.png'),
      skin('female:light', 'T_Superhero_Female_Light_BaseColor.png'),
      skin('female:dark', 'T_Superhero_Female_Dark_BaseColor.png'),
    ];
    // Wait for all requests before reporting failure; no dangling callbacks after retry.
    const results = await Promise.allSettled(tasks);
    const failure = results.find((result) => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    const carTextures = await Promise.all(
      ['PP_int.png', 'PP_GRILL.png'].map((name) => textures.loadAsync(`${base}vehicles/${name}`)),
    );
    carTextures.forEach((texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
    });
    this.car!.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const material = object.material as THREE.MeshStandardMaterial;
      if (material.name === 'interior') material.map = carTextures[0];
      if (material.name === 'grille') material.map = carTextures[1];
    });
  }
}
