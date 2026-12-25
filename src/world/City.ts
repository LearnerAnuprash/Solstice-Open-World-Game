import { buildKingsLot, burn, darken, dressKingsLot } from './KingsLot.js';
import { buildSalvageYard, type Wreck } from './Salvage.js';
import { paintBrands } from './Brands.js';
import type { Fairground } from './fair/Fairground.js';
import { Lawn } from './fair/Lawn.js';
import { FAIR, inFair } from '../../shared/fair.js';
import type { Footprint } from '../core/Footprint.js';
import type { VillageLot } from './MedievalVillage.js';
import type { Bounds, Position2D, CityBlock, Building, Solid } from '../core/types.js';
import * as THREE from 'three';
import { thin } from './fair/Kit.js';
import { CITY, ROADS } from '../core/config.js';
import { seededRandom } from '../core/math.js';
import { StaticBatch, type WorldUV, type ShadowCaster } from './StaticBatch.js';
import { onLadder, type Ladder, type Lift } from './Ladders.js';
import type { PictogramName } from '../ui/Pictograms.js';
import { StreetProps } from './StreetProps.js';
import { Paving } from './Paving.js';
import { terrainHeight, biomeAt, wildsName, WORLD } from './Terrain.js';
import { SEA_LEVEL } from '../../shared/airport.js';
import type { Gathering } from './fair/FairCrowd.js';
import { SUBURB } from '../../shared/homes.js';
import { createRegion } from './Region.js';
import { CollisionWorld } from './CollisionWorld.js';
import { RayIndex } from './RayIndex.js';
import { SurfaceWorld } from './Surfaces.js';
import { Vegetation, TRUNK_RADIUS, type Species } from './Vegetation.js';
import { PropPlacer, type WorldAssets, type SurfaceName } from '../assets/WorldAssets.js';
import { buildArchetype, type Archetype } from './Architecture.js';
import {
  ROW_HOUSES,
  ROW_HOUSE_TYPES,
  PIZZERIA_SIZE,
  placeRowHouse,
  buildPizzeria,
  type SceneryLot,
} from './Scenery.js';
import type { HomeSite } from './Homes.js';
import type { WildPiece, WildPlants, WildSite } from './Backcountry.js';
import {
  buildBank,
  buildStore,
  buildApartment,
  buildGunShop,
  buildClothesShop,
  buildLab,
  type Venue,
} from './Venues.js';
import {
  FACADE_STYLES,
  type FacadeName,
  paintFacade,
  paintCurtainWall,
  paintAwning,
  paintFoliage,
  paintProducts,
  paintSign,
} from './FacadeTextures.js';

/**
 * How many draws the city blocks took from the city's sequence before they were thinned
 * out (see City.createBlocks).
 */
const LEGACY_BLOCK_DRAWS = 4456;

/** An interior volume: cameras stay under its ceiling while the player is inside. */
export interface Room {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floor: number;
  ceiling: number;
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
/** The top of a painted line, one square meter lying flat. */
const STRIPE = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 12);
const material = (
  color: number,
  extra: THREE.MeshStandardMaterialParameters = {},
  uv?: WorldUV,
) => {
  const result = new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
  if (uv) result.userData.uv = uv;
  return result;
};

/** Height of the city blocks' pavement slab. */
const PAVEMENT = 0.26;

/** Which photographed surface dresses each world-mapped material once loaded. */
const SURFACES: Partial<Record<string, [SurfaceName, number, number?]>> = {
  pavement: ['concrete_pavement', 0.6],
  countryRoad: ['asphalt_02', 0.5],
  runway: ['asphalt_02', 0.4],
  tarmac: ['concrete_pavement', 0.4],
  pavers: ['concrete_pavement', 0.6],
  roofing: ['bitumen', 0],
  marble: ['marble_01', 0.35],
  plaster: ['plastered_wall', 0],
  wood: ['dark_wood', 0],
  terrazzo: ['terrazzo_tiles', 0],
  parquet: ['herringbone_parquet', 0.5],
  concreteFloor: ['concrete_pavement', 0.4],
  stair: ['concrete_pavement', 0.4],
  stone: ['concrete_tile_facade', 0.5],
  grass: ['leafy_grass', 0],
  sand: ['coast_sand_01', 0],
  tile: ['clay_roof_tiles', 0.7],
  planks: ['brown_planks_05', 0],
  corrugated: ['corrugated_iron', 0],
  rock: ['rock_06', 0.9],
  dirt: ['brown_mud_dry', 0],
  graded: ['brown_mud_dry', 0],
};
export class City {
  scene: THREE.Scene;
  random: () => number;
  batch: StaticBatch;
  colliders: Bounds[];
  /** Colliders that gameplay can switch off, such as the bank vault door. */
  readonly dynamicColliders: (Bounds & { enabled: boolean })[] = [];
  blocks: CityBlock[];
  buildings: Building[];
  /** Where each street lamp's light falls, and which side of it the kerb is on. */
  lamps: { x: number; z: number; side: number }[];
  materials: Record<string, THREE.MeshStandardMaterial>;
  readonly facades: Record<FacadeName, THREE.MeshStandardMaterial>;
  readonly curtainWalls: THREE.MeshStandardMaterial[];
  /** Signs are painted after load; geometry is generated without a canvas. */
  private readonly signs: {
    material: THREE.MeshStandardMaterial;
    text: string;
    color: string;
    icon?: PictogramName | undefined;
    aspect: number;
  }[] = [];
  /** Signs that read the same wherever they hang share one material. */
  private readonly sharedSigns = new Map<string, THREE.MeshStandardMaterial>();
  /** Small scenery inside shops, drawn by city block and only near the player. */
  readonly detail = new StaticBatch({ chunk: 140, origin: -560, range: 120 });
  /** What the shops sell (see Stock): small things, drawn only from close by. */
  readonly stock = new StaticBatch({ chunk: 70, origin: -560, range: 45 });
  /**
   * Ladders and fire escapes: rungs and bars too thin to see from further off, so drawn
   * (and casting shadows) only within a couple of blocks.
   */
  readonly ironwork = new StaticBatch({ chunk: 140, origin: -560, range: 200, shadows: true });
  /** Rocks of the far ranges, in big cells: lost in the haze well before the cell ends. */
  readonly distant = new StaticBatch({ chunk: 800, origin: -800, range: 1500, shadows: true });
  /** The airport, in cells as long as the runway is far from everything else. */
  readonly airfield = new StaticBatch({ chunk: 480, origin: -1440, range: 1500, shadows: true });
  /** Every ladder and roof stairwell. */
  readonly ladders: Ladder[] = [];
  readonly lifts: Lift[] = [];
  readonly collision: CollisionWorld;
  readonly props = new StreetProps((x, z) => this.groundAt(x, z, 0));
  readonly furniture = new PropPlacer();
  readonly vegetation = new Vegetation();
  readonly villageLots: VillageLot[] = [];
  /** Converted city models (brownstones, the pizzeria, houses), put in once loaded. */
  readonly sceneryLots: SceneryLot[] = [];
  /** The houses for sale in Solstice Heights. */
  readonly homes: HomeSite[] = [];
  /** The backcountry's scattered trees, rocks and logs, and its cabin and lookout. */
  readonly wildPieces: WildPiece[] = [];
  readonly wildSites: WildSite[] = [];
  /** Draws the scattered pieces once their models load (see world/Backcountry). */
  wilds: WildPlants | null = null;
  /** Detailed things drawn only within `range` of the player (the pizzeria's fittings). */
  readonly nearby: {
    object: THREE.Object3D;
    x: number;
    z: number;
    range: number;
    /** Hidden nearer than this, where something finer stands in its place. */
    beyond?: number;
  }[] = [];
  /** Scenery with something going round in it, moved while it is drawn. */
  /** Places besides the fair with a crowd of their own; the fair's crowd serves them all. */
  readonly gatherings: Gathering[] = [];
  readonly moving: { group: THREE.Object3D; update(dt: number): void }[] = [];
  /** Floors, stairs and roofs that can be stood on above the terrain. */
  readonly surfaces = new SurfaceWorld();
  /** Lantern City, the walled fair south of the city (see world/fair). */
  fair: Fairground | null = null;
  /** Pavements, lawns and plazas laid over the city's flat ground. */
  readonly paving = new Paving();
  /** Walls and slabs of hollow buildings, for bullets, cameras and sight lines. */
  readonly solids: Solid[] = [];
  readonly rooms: Room[] = [];
  readonly venues: Venue[] = [];
  readonly countryRoads: Position2D[][] = [];
  /** Flattened cars in the salvage yard, laid once there are cars to flatten. */
  readonly wrecks: Wreck[] = [];
  /** Plowed fields, where no wild grass grows. */
  readonly sown: { x: number; z: number; w: number; d: number }[] = [];
  /** The Sundust Run's own roads (see RaceTrack): on the map, but no route leads over them. */
  readonly raceTracks: Position2D[][] = [];
  readonly landmarks: (Position2D & {
    name: string;
    kind: 'bank' | 'school' | 'hospital' | 'police';
    entrance: Position2D;
  })[] = [];
  /** Areas kept clear of random trees and rocks (farmyards and the like). */
  readonly reserved: (Position2D & { radius: number })[] = [];
  /** Wind turbine rotors, spun by `update`. */
  readonly turbines: THREE.Object3D[] = [];
  /** Terrain material, given photographed ground textures once they load. */
  terrainMaterial: THREE.MeshStandardMaterial | null = null;
  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.random = seededRandom(CITY.seed);
    this.batch = new StaticBatch();
    this.colliders = [];
    this.blocks = [];
    this.buildings = [];
    this.lamps = [];
    const facadeUV = (name: FacadeName, align = true): WorldUV => ({
      u: FACADE_STYLES[name].bay * 4,
      v: FACADE_STYLES[name].floor * 4,
      align,
      vOffset: 1.2,
    });
    this.materials = {
      road: material(0x8995a6, { roughness: 0.96 }),
      countryRoad: material(0x6f747a, { roughness: 0.96, side: THREE.DoubleSide }),
      pavement: material(0xb6c2c1, {}, { u: 3, v: 3 }),
      curb: material(0xc1c0af),
      roof: material(0x76878b),
      roofing: material(0x5d6062, { roughness: 0.95 }, { u: 4, v: 4 }),
      trim: material(0xd9d3c4, { roughness: 0.7 }),
      white: material(0xe6e2d6),
      sheet: material(
        0xa9b0b2,
        { metalness: 0.45, roughness: 0.55, side: THREE.DoubleSide },
        { u: 3, v: 3 },
      ),
      sheetOld: material(
        0x8f5f42,
        { metalness: 0.15, roughness: 0.95, side: THREE.DoubleSide },
        { u: 3, v: 3 },
      ),
      sheetGreen: material(
        0x6f8f80,
        { metalness: 0.2, roughness: 0.75, side: THREE.DoubleSide },
        { u: 3, v: 3 },
      ),
      rubber: material(0x1c1d1f, { roughness: 0.92 }),
      craneYellow: material(0xd9a21f, { metalness: 0.2, roughness: 0.55 }),
      crop: material(0xffffff, { vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
      roadPaint: material(0x9d9a90, { roughness: 1 }),
      yellow: material(0xe6b568),
      grass: material(0x6d8a56, { roughness: 1 }, { u: 3, v: 3 }),
      trunk: material(0x8b7360),
      tree: material(0x487f68),
      metal: material(0x4d5a60, { metalness: 0.6, roughness: 0.45 }),
      chrome: material(0xc8d0d4, { metalness: 0.9, roughness: 0.2 }),
      dark: material(0x273038, { metalness: 0.4, roughness: 0.5 }),
      grate: material(0x2c3237, { metalness: 0.5, roughness: 0.6 }),
      sand: material(0xd8c6a6, {}, { u: 4, v: 4 }),
      coral: material(0xca917e),
      pink: material(0xe9a3c2, { emissive: 0xf881c5, emissiveIntensity: 1.9 }),
      cyan: material(0x91ece2, { emissive: 0x5be6df, emissiveIntensity: 1.9 }),
      lamp: material(0xffe6b5, { emissive: 0xffd098, emissiveIntensity: 2.7 }),
      stone: material(0xf3ecdf, { roughness: 0.8 }, { u: 3, v: 3 }),
      marble: material(0xe8e4dc, { roughness: 0.25 }, { u: 2.5, v: 2.5 }),
      plaster: material(0xeee6d6, { roughness: 0.9 }, { u: 2.5, v: 2.5 }),
      ceiling: material(0xf2efe8, { roughness: 0.95 }),
      wood: material(0x6b4a32, { roughness: 0.55 }, { u: 1.5, v: 1.5 }),
      vault: material(0x9aa3a8, { metalness: 0.85, roughness: 0.3 }),
      terrazzo: material(0xe9e6df, { roughness: 0.35 }, { u: 2, v: 2 }),
      parquet: material(0xa27a52, { roughness: 0.5 }, { u: 1.6, v: 1.6 }),
      concreteFloor: material(0xaaa7a0, { roughness: 0.85 }, { u: 3, v: 3 }),
      stair: material(0xb5b1a9, { roughness: 0.85 }, { u: 2, v: 2 }),
      tile: material(0xb86a4b, { roughness: 0.8 }, { u: 2, v: 2 }),
      planks: material(0x8a6a4c, { roughness: 0.9 }, { u: 2, v: 2 }),
      corrugated: material(0x8c9397, { metalness: 0.4, roughness: 0.6 }, { u: 3, v: 3 }),
      rock: material(0x8e8a84, { roughness: 0.95 }, { u: 3, v: 3 }),
      // Laid flat on the ground, so drawn over it even from an aircraft's height.
      runway: material(
        0x6b7076,
        { roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 },
        { u: 7, v: 7 },
      ),
      tarmac: material(
        0xb3b6b4,
        { roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 },
        { u: 5, v: 5 },
      ),
      paint: material(0xf1f1ea, {
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -16,
      }),
      paintYellow: material(0xe9b63c, {
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -16,
      }),
      // The desert strip.
      graded: material(
        0xf2d9b4,
        { roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 },
        { u: 6, v: 6 },
      ),
      // The fair's brick walks.
      pavers: material(
        0xd2a07c,
        { roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 },
        { u: 4, v: 4 },
      ),
      dirt: material(0x8d7458, { roughness: 1, side: THREE.DoubleSide }, { u: 3, v: 3 }),
      glass: material(0xa9c4cf, {
        transparent: true,
        opacity: 0.3,
        roughness: 0.05,
        metalness: 0.2,
        depthWrite: false,
      }),
      lightPanel: material(0xffffff, { emissive: 0xfff3dc, emissiveIntensity: 1.6 }),
      cooler: material(0xd6ecf5, { emissive: 0xbfe6ff, emissiveIntensity: 0.9, roughness: 0.1 }),
      products: material(0xffffff, { roughness: 0.6 }),
      // Shop stock (see Stock): colored by its vertices, matt or shiny, or off the brand sheet.
      // Painted and panelled walls inside the shops.
      oak: material(0xc09a68, { roughness: 0.6 }),
      oakDark: material(0xa9834f, { roughness: 0.6 }),
      walnut: material(0x4a3324, { roughness: 0.6 }),
      sage: material(0x5f8f6b, { roughness: 0.85 }),
      cream: material(0xf6ecd4, { roughness: 0.9 }),
      blush: material(0xe6c3b0, { roughness: 0.9 }),
      teal: material(0x23504f, { roughness: 0.85 }),
      stock: material(0xffffff, { vertexColors: true, roughness: 0.78 }),
      gloss: material(0xffffff, { vertexColors: true, roughness: 0.22, metalness: 0.15 }),
      brands: material(0xffffff, { roughness: 0.42 }),
      awning: material(0xb4443c, { roughness: 0.9 }),
      carpet: material(0x6a3346, { roughness: 1 }, { u: 2, v: 2 }),
      screen: material(0x6fd3ff, { emissive: 0x3aaee8, emissiveIntensity: 1.6 }),
    };
    for (const key of [
      'white',
      'yellow',
      'pink',
      'cyan',
      'lamp',
      'lightPanel',
      'glass',
      'cooler',
      'screen',
    ])
      this.materials[key].userData.noShadow = true;
    this.facades = Object.fromEntries(
      (Object.keys(FACADE_STYLES) as FacadeName[]).map((name) => [
        name,
        material(
          0xffffff,
          { roughness: 0.85, emissive: 0xffffff, emissiveIntensity: 0 },
          facadeUV(name),
        ),
      ]),
    ) as Record<FacadeName, THREE.MeshStandardMaterial>;
    // Enterable buildings are split around doors, so their facades use absolute UVs.
    this.materials.facadeBrick = material(
      0xffffff,
      { roughness: 0.85, emissive: 0xffffff, emissiveIntensity: 0 },
      facadeUV('redBrick', false),
    );
    this.materials.facadeStore = material(
      0xffffff,
      { roughness: 0.85, emissive: 0xffffff, emissiveIntensity: 0 },
      facadeUV('paintedBrick', false),
    );
    this.curtainWalls = [0, 1, 2].map(() =>
      material(
        0xffffff,
        { metalness: 0.75, roughness: 0.12, emissive: 0xffffff, emissiveIntensity: 0 },
        {
          u: 12.8,
          v: 15.2,
          align: true,
        },
      ),
    );
    this.createGround();
    this.createBlocks();
    this.createStreets();
    this.createCoast();
    createRegion(this);
    this.footings();
    this.props.build(scene);
    this.vegetation.build(scene);
    this.batch.build(scene);
    for (const batch of this.cellBatches) batch.build(scene);
    this.shadowCasters.push(...this.batch.casters);
    this.collision = new CollisionWorld(this.colliders);
    for (const entry of this.dynamicColliders) this.collision.track(entry);
  }
  /** Ladders and stair doors at street level start from the pavement, not from under it. */
  private footings() {
    const foot = new THREE.Vector3();
    const raise = (x: number, y: number, z: number) => {
      const paved = this.groundAt(x, z, y, 0);
      return paved > y && paved - y < 0.5 ? paved : y;
    };
    for (const ladder of this.ladders) {
      onLadder(ladder, ladder.bottom, foot);
      ladder.bottom = raise(foot.x, foot.y, foot.z);
    }
    for (const { bottom } of this.lifts) bottom.y = raise(bottom.x, bottom.y, bottom.z);
  }
  /**
   * A lit sign material, painted once textures can be drawn; `icon` adds a logo, and
   * `aspect` is the board's width over its height.
   */
  sign(text: string, color: string, icon?: PictogramName, aspect = 16 / 3) {
    const result = material(0xffffff, {
      emissive: 0xffffff,
      emissiveIntensity: 0.7,
      roughness: 0.5,
    });
    result.userData.noShadow = true;
    this.signs.push({ material: result, text, color, icon, aspect });
    return result;
  }
  /** The same sign, wherever it hangs: one material for every shop of a name. */
  sharedSign(text: string, color: string, icon?: PictogramName, aspect = 16 / 3) {
    const key = `${text}|${color}|${icon ?? ''}|${aspect.toFixed(1)}`;
    let result = this.sharedSigns.get(key);
    if (!result) this.sharedSigns.set(key, (result = this.sign(text, color, icon, aspect)));
    return result;
  }
  addSign(
    text: string,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotation: number,
  ) {
    this.box(x, y, z, w, h, 0.18, this.sign(text, color), rotation);
  }
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    rotation = 0,
  ) {
    this.batch.add(BOX, mat, x, y, z, w, h, d, rotation);
  }
  /** Paint on the ground: only its top can be seen, so only its top is drawn. */
  stripe(x: number, y: number, z: number, w: number, d: number, mat: THREE.Material) {
    // Road paint is duller than anything else white: driven over, it never shines.
    if (mat === this.materials.white) mat = this.materials.roadPaint;
    this.batch.add(STRIPE, mat, x, y + 0.01, z, w, 1, d);
  }
  /** Something flat laid on the ground, which is then walked and driven on. */
  slab(x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material) {
    this.box(x, y, z, w, h, d, mat);
    this.paving.add(x, z, w, d, y + h / 2);
  }
  /** A plant placement with its trunk collider. */
  plant(species: Species, x: number, z: number, scale = 1) {
    const y = terrainHeight(x, z);
    this.vegetation.add(species, x, y, z, scale);
    const r = TRUNK_RADIUS[species] * scale;
    if (r > 0) this.colliders.push({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r });
  }
  /** Take out the trees (and their trunks' colliders) within `radius` of a point. */
  clearPlants(x: number, z: number, radius: number) {
    const gone = this.vegetation.clearAround(x, z, radius);
    if (!gone.length) return;
    // To the millimeter: the middle of a box is not quite the number it was made from.
    const spot = (px: number, pz: number) => `${Math.round(px * 1000)},${Math.round(pz * 1000)}`;
    const at = new Set(gone.map((p) => spot(p.x, p.z)));
    for (let i = this.colliders.length - 1; i >= 0; i--) {
      const c = this.colliders[i]!;
      if (c.minY === undefined && at.has(spot((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2)))
        this.colliders.splice(i, 1);
    }
  }
  /** Take away the scattered rocks, logs and wild trees where `cleared` says so. */
  clearWild(cleared: (p: Position2D) => boolean) {
    const spot = (px: number, pz: number) => `${Math.round(px * 1000)},${Math.round(pz * 1000)}`;
    const at = new Set<string>();
    for (let i = this.wildPieces.length - 1; i >= 0; i--) {
      const piece = this.wildPieces[i]!;
      if (!cleared(piece)) continue;
      at.add(spot(piece.x, piece.z));
      this.wildPieces.splice(i, 1);
    }
    for (let i = this.colliders.length - 1; i >= 0; i--) {
      const c = this.colliders[i]!;
      if (c.minY === undefined && at.has(spot((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2)))
        this.colliders.splice(i, 1);
    }
    return at.size;
  }
  /** Compatibility helper used by the region builder: a broadleaf tree of a given height. */
  tree(x: number, z: number, height: number) {
    this.plant('broadleaf', x, z, height / 10);
  }
  palm(x: number, z: number, height: number) {
    this.plant('palm', x, z, height / 11.5);
  }
  /** Rooftop water tank on steel legs: staved timber with a conical lid. */
  waterTank(x: number, y: number, z: number, radius: number) {
    const m = this.materials;
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      this.box(x + dx * radius * 0.6, y + 1.1, z + dz * radius * 0.6, 0.16, 2.2, 0.16, m.dark);
    this.box(x, y + 2.25, z, radius * 2, 0.12, radius * 2, m.dark);
    const tank = new THREE.CylinderGeometry(radius, radius * 1.04, 3, 18, 1, true);
    const uv = tank.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * radius * 3, uv.getY(i) * 1.5);
    tank.userData.keepUV = true;
    this.batch.add(tank, m.planks, x, y + 3.8, z);
    tank.dispose();
    this.batch.add(new THREE.ConeGeometry(radius * 1.08, 1.1, 18), m.dark, x, y + 5.85, z);
    for (const hoop of [0.6, 1.6, 2.6])
      this.batch.add(
        new THREE.CylinderGeometry(radius * 1.03, radius * 1.03, 0.06, 18, 1, true),
        m.dark,
        x,
        y + 2.3 + hoop,
        z,
      );
  }
  createGround() {
    const geometry = new THREE.PlaneGeometry(1300, 1300);
    const uv = geometry.attributes.uv;
    // Asphalt photo repeats every 6 m.
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, (uv.getX(i) * 1300) / 6, (uv.getY(i) * 1300) / 6);
    const ground = new THREE.Mesh(geometry, this.materials.road);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }
  /** District of a block, which decides its architecture. */
  private archetype(i: number, j: number, z: number, height: number): Archetype {
    const r = this.random();
    if (i === 0) return 'deco';
    if (i >= 6 && j <= 4) return r > 0.35 ? 'warehouse' : 'walkup';
    if (height > 55) return r > 0.82 ? 'roundTower' : 'glassTower';
    if (height > 34) return r > 0.5 ? 'office' : 'glassTower';
    if (z > 150) return r > 0.25 ? 'walkup' : 'deco';
    return r > 0.4 ? 'walkup' : 'office';
  }
  /** Which streets a block is in, which decides what stands on it. */
  private blockDistrict(i: number, j: number, x: number, z: number) {
    if (i === 0) return 'ocean';
    if (i >= 6 && j <= 4) return 'industrial';
    if (Math.hypot(x + 120, z + 180) < 260) return 'downtown';
    return 'residential';
  }
  /**
   * The city blocks. Downtown has two towers a block with a plaza between them, Ocean
   * Drive two stucco blocks facing the sea and a palm garden, the Eastside two warehouses
   * and a car park; everywhere else rows of brownstones face the streets with gardens
   * behind them, and some blocks are left green.
   *
   * The blocks draw from their own sequence. The city's goes on to lay out the villages and
   * the forests, which the server knows too, so it is moved on by exactly as many draws as
   * the old, denser blocks took: everything beyond the city stays where it was.
   */
  createBlocks() {
    const shared = this.random;
    this.random = seededRandom(CITY.seed + 7919);
    const special: Record<string, string> = {
      '0,5': 'hospital',
      '2,2': 'bank',
      '5,6': 'school',
      '4,1': 'police',
      '7,3': 'salvage',
      '6,6': 'lot',
    };
    const stores: Record<string, [string, string]> = {
      '1,4': ['NITE OWL MARKET', 'store-nightowl'],
      '5,1': ['CORNER STOP 24', 'store-cornerstop'],
      '6,4': ['BAYSIDE DELI', 'store-bayside'],
    };
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++) {
        const x = -490 + i * 140,
          z = -490 + j * 140;
        const park = (i === 2 && j === 4) || (i === 5 && j === 3) || (i === 0 && j === 6);
        this.blocks.push({ x, z, park });
        this.slab(x, PAVEMENT / 2, z, 113, PAVEMENT, 113, this.materials.pavement);
        if (park) {
          this.createPark(x, z);
          continue;
        }
        const kind = special[`${i},${j}`];
        if (kind === 'hospital' || kind === 'school') {
          this.landmark(x, z, kind);
          this.streetTrees(x, z, i);
          continue;
        }
        if (kind === 'police') {
          this.policeStation(x, z);
          this.venues.push(buildGunShop(this, x + 42, z + 42, 'BAY CITY ARMS', 'gunshop-city'));
          this.streetTrees(x, z, i);
          continue;
        }
        if (kind === 'salvage') {
          buildSalvageYard(this, x, z);
          continue;
        }
        if (kind === 'lot') {
          buildKingsLot(this, x, z);
          // Small corner buildings keep the block's street edges built up.
          buildArchetype(this, 'walkup', x - 29, z + 29 + 18, 30, 16, 14, this.random);
          this.streetTrees(x, z, i);
          continue;
        }
        if (kind === 'bank') {
          this.venues.push(buildBank(this, x, z + 18));
          this.normalBuilding(i, j, x - 29, z - 35, 40, 24);
          this.plaza(x + 29, z - 35, 40, 24);
          this.streetTrees(x, z, i);
          continue;
        }
        // Quadrants (in x, in z) a venue already takes.
        const taken = new Set<string>();
        const store = stores[`${i},${j}`];
        if (store) {
          this.venues.push(buildStore(this, x - 29, z + 40, store[0], store[1]));
          taken.add('-1,1');
        }
        if (i === 1 && j === 5) {
          this.venues.push(buildApartment(this, x + 29, z + 36));
          taken.add('1,1');
        }
        if (i === 3 && j === 3) {
          this.venues.push(buildClothesShop(this, x + 29, z + 40, 'THREADS & CO.', 'clothes-city'));
          taken.add('1,1');
        }
        if (i === 6 && j === 2) {
          this.venues.push(buildLab(this, x - 29, z + 39, 'KROSTO LABS', 'lab-krosto'));
          taken.add('-1,1');
        }
        const free = (sx: number, sz: number) => !taken.has(`${sx},${sz}`);
        const district = this.blockDistrict(i, j, x, z);
        if (district === 'residential') {
          this.residential(x, z, taken, i === 1 && j === 5);
          this.streetTrees(x, z, i);
          continue;
        }
        // Two buildings, on a diagonal (Ocean Drive: both on the sea side), and open
        // ground in the other quadrants.
        const flip = this.random() > 0.5 ? 1 : -1;
        const built =
          district === 'ocean'
            ? [
                [-1, -1],
                [-1, 1],
              ]
            : [
                [-1, -flip],
                [1, flip],
              ];
        for (const sx of [-1, 1])
          for (const sz of [-1, 1]) {
            if (!free(sx, sz)) continue;
            const qx = x + sx * 29,
              qz = z + sz * 29;
            if (built.some(([bx, bz]) => bx === sx && bz === sz))
              this.normalBuilding(i, j, qx, qz, 28 + this.random() * 15, 30 + this.random() * 13);
            else if (district === 'industrial') this.carPark(qx, qz, sz as 1 | -1);
            else if (district === 'ocean') this.garden(qx, qz, 50, 50, true);
            else this.plaza(qx, qz, 44, 44);
          }
        this.streetTrees(x, z, i);
      }
    this.random = shared;
    for (let n = 0; n < LEGACY_BLOCK_DRAWS; n++) shared();
  }
  /**
   * Brownstones in rows along the block's streets in z, gardens behind them. Most blocks
   * have both rows, some one row and a garden, and a few are left green with a court.
   * Rows skip a half a venue already stands in; the safehouse block's north row starts
   * with the pizzeria.
   */
  private residential(x: number, z: number, taken: Set<string>, pizzeria: boolean) {
    const r = this.random();
    const sides: (1 | -1)[] = [];
    for (const facing of [-1, 1] as const) {
      const half = [-1, 1].every((sx) => !taken.has(`${sx},${facing}`));
      if (!half) continue;
      if (r < 0.45 || pizzeria) sides.push(facing);
      else if (r < 0.8 && sides.length === 0 && (facing === 1 || this.random() > 0.5))
        sides.push(facing);
    }
    if (!sides.length && !taken.size) {
      this.court(x, z);
      return;
    }
    for (const facing of sides) this.row(x, z, facing, pizzeria && facing === -1);
    // Back gardens between the rows, or a garden where a row is missing.
    for (const facing of [-1, 1] as const) {
      if (sides.includes(facing)) continue;
      for (const sx of [-1, 1])
        if (!taken.has(`${sx},${facing}`)) this.garden(x + sx * 28, z + facing * 28, 50, 50);
    }
    this.slab(x, 0.29, z, 100, 0.06, 26, this.materials.grass);
    for (let k = 0; k < 5; k++)
      this.plant(
        'broadleaf',
        x - 40 + k * 20 + (this.random() - 0.5) * 6,
        z + (this.random() - 0.5) * 12,
        0.6 + this.random() * 0.2,
      );
  }
  /** A row of brownstones facing the street on the `facing` side, with a gap for a path. */
  private row(x: number, z: number, facing: 1 | -1, pizzeria: boolean) {
    const front = z + facing * 50.5;
    const end = x + 50;
    let at = x - 50;
    if (pizzeria) {
      const [w, , d] = PIZZERIA_SIZE;
      this.venues.push(buildPizzeria(this, at + w / 2, front - (facing * d) / 2, facing));
      at += w;
    }
    const gap = x - 15 + this.random() * 30;
    let gapped = false;
    for (;;) {
      if (!gapped && at > gap) {
        // A gated path through to the gardens.
        this.slab(at + 3.5, 0.3, front - facing * 9, 5, 0.06, 18, this.materials.stone);
        at += 7;
        gapped = true;
      }
      const fits = ROW_HOUSE_TYPES.filter((type) => ROW_HOUSES[type][0] <= end - at);
      if (!fits.length) break;
      const type = fits[Math.floor(this.random() * fits.length)];
      const [w, , d] = ROW_HOUSES[type];
      placeRowHouse(this, type, at + w / 2, front - (facing * d) / 2, facing);
      at += w;
    }
  }
  /** Lawn with trees and a path; by the sea, palms on sand-colored paving. */
  private garden(x: number, z: number, w: number, d: number, seaside = false) {
    const m = this.materials;
    this.slab(x, 0.3, z, w, 0.06, d, m.grass);
    this.slab(x, 0.34, z, 3.2, 0.04, d, m.stone);
    for (let k = 0; k < 4; k++) {
      const tx = x + (k % 2 ? 1 : -1) * (w / 4 + (this.random() - 0.5) * 6),
        tz = z + (k < 2 ? -1 : 1) * (d / 4 + (this.random() - 0.5) * 6);
      if (seaside) this.palm(tx, tz, 9 + this.random() * 4);
      else
        this.plant(
          this.random() > 0.3 ? 'broadleaf' : 'shrub',
          tx,
          tz,
          0.65 + this.random() * 0.25,
        );
    }
    this.bench(x - 3, z);
  }
  /** A paved plaza with tree planters and benches. */
  private plaza(x: number, z: number, w: number, d: number) {
    const m = this.materials;
    this.slab(x, 0.29, z, w, 0.06, d, m.stone);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const px = x + (sx * w) / 4,
          pz = z + (sz * d) / 4;
        this.box(px, 0.6, pz, 4.2, 0.6, 4.2, m.curb);
        this.box(px, 0.92, pz, 3.8, 0.05, 3.8, m.dirt);
        this.plant('broadleaf', px, pz, 0.6 + this.random() * 0.15);
        this.bench(px + sx * 4, pz);
      }
  }
  /** A car park: asphalt with painted bays, the entrance on the street side in z. */
  private carPark(x: number, z: number, face: 1 | -1) {
    const m = this.materials;
    this.slab(x, 0.28, z, 48, 0.05, 48, m.road);
    for (let k = -4; k <= 4; k++) {
      this.stripe(x + k * 5, 0.31, z - face * 14, 0.12, 10, m.white);
      this.stripe(x + k * 5, 0.31, z + face * 6, 0.12, 10, m.white);
    }
  }
  /** A green block: lawns and trees round a basketball court. */
  private court(x: number, z: number) {
    const m = this.materials;
    this.slab(x, 0.3, z, 100, 0.06, 100, m.grass);
    this.slab(x, 0.34, z, 28, 0.05, 45, m.coral);
    for (const side of [-1, 1]) this.stripe(x + side * 13, 0.37, z, 0.13, 43, m.white);
    this.stripe(x, 0.37, z, 26, 0.13, m.white);
    for (let k = 0; k < 14; k++) {
      const tx = x + (this.random() - 0.5) * 92,
        tz = z + (this.random() - 0.5) * 92;
      if (Math.abs(tx - x) < 18 && Math.abs(tz - z) < 27) continue;
      this.plant(this.random() > 0.25 ? 'broadleaf' : 'conifer', tx, tz, 0.6 + this.random() * 0.3);
    }
    for (const dz of [-30, 30]) this.bench(x - 18, z + dz);
  }
  private normalBuilding(i: number, j: number, x: number, z: number, width: number, depth: number) {
    const central = 1 - Math.min(1, Math.hypot(x + 120, z + 180) / 700);
    let height = 12 + this.random() * 28 + Math.pow(this.random(), 1.6) * central * 110;
    if (i === 0) height = 9 + this.random() * 12;
    buildArchetype(this, this.archetype(i, j, z, height), x, z, width, depth, height, this.random);
  }
  /** Sidewalk trees in grated pits: palms near the coast, broadleaf elsewhere. */
  private streetTrees(x: number, z: number, i: number) {
    for (let k = 0; k < 4; k++) {
      const side = k % 2 ? 1 : -1;
      const tx = x + side * 51,
        tz = z + (k < 2 ? -36 : 36);
      this.box(tx, 0.27, tz, 1.6, 0.03, 1.6, this.materials.grate);
      if (i === 0 || tz > 250) this.palm(tx, tz, 9 + this.random() * 5);
      else this.plant('broadleaf', tx, tz, 0.62 + this.random() * 0.15);
    }
  }
  createPark(x: number, z: number) {
    const m = this.materials;
    this.slab(x, 0.3, z, 98, 0.22, 98, m.grass);
    this.slab(x, 0.44, z, 7, 0.06, 101, m.pavement);
    this.slab(x, 0.44, z, 101, 0.06, 7, m.pavement);
    for (let n = 0; n < 26; n++) {
      const tx = x + (this.random() - 0.5) * 90,
        tz = z + (this.random() - 0.5) * 90;
      if (Math.abs(tx - x) < 7 || Math.abs(tz - z) < 7) continue;
      const r = this.random();
      if (r > 0.82) this.plant('conifer', tx, tz, 0.55 + this.random() * 0.2);
      else if (r > 0.3) this.plant('broadleaf', tx, tz, 0.7 + this.random() * 0.35);
      else this.plant('shrub', tx, tz, 0.9 + this.random() * 0.6);
    }
    this.batch.add(new THREE.CylinderGeometry(9, 9.5, 0.7, 32), m.stone, x, 0.65, z);
    this.batch.add(new THREE.CylinderGeometry(8, 8, 0.15, 32), m.cyan, x, 1, z);
    this.batch.add(new THREE.CylinderGeometry(0.8, 1.4, 3.5, 12), m.stone, x, 2, z);
    for (const dz of [-22, 22]) for (const dx of [-12, 12]) this.bench(x + dx, z + dz);
  }
  bench(x: number, z: number) {
    this.props.add('bench', x, z);
  }
  createStreets() {
    const m = this.materials;
    for (const road of ROADS) {
      for (let p = -620; p < 620; p += 12) {
        if (ROADS.some((cross) => Math.abs(p - cross) < 19)) continue;
        for (const offset of [-0.18, 0.18]) {
          this.stripe(road + offset, 0.015, p, 0.11, 6.5, m.yellow);
          this.stripe(p, 0.015, road + offset, 6.5, 0.11, m.yellow);
        }
        this.stripe(road - 10.4, 0.018, p, 0.12, 9, m.white);
        this.stripe(road + 10.4, 0.018, p, 0.12, 9, m.white);
        this.stripe(p, 0.018, road - 10.4, 9, 0.12, m.white);
        this.stripe(p, 0.018, road + 10.4, 9, 0.12, m.white);
      }
    }
    for (const x of ROADS)
      for (const z of ROADS) {
        for (const side of [-1, 1])
          for (let k = -9; k <= 9; k += 2.6) {
            this.stripe(x + k, 0.025, z + side * 15.5, 1.1, 4.1, m.white);
            this.stripe(x + side * 15.5, 0.025, z + k, 4.1, 1.1, m.white);
          }
        this.props.add('signal', x + 12.9, z + 12.9);
        this.props.add('bin', x + 19, z + 22);
        for (const side of [-1, 1]) {
          this.streetlamp(x + side * 15, z + 45, side);
          this.streetlamp(x + side * 15, z + 95, side);
        }
      }
  }
  streetlamp(x: number, z: number, side: number) {
    // The walls of Lantern City stand where the last of them would.
    if (inFair({ x, z }, 14)) return;
    this.props.add('lamp', x, z, side === 1 ? 0 : Math.PI);
    this.lamps.push({ x: x - side * 3, z, side });
  }
  createCoast() {
    const m = this.materials;
    this.slab(-606, 0.08, 0, 55, 0.18, 1300, m.pavement);
    this.box(-641, -0.12, 0, 30, 0.25, 1300, m.sand);
    for (let z = -610; z <= 610; z += 25) {
      this.palm(-591, z, 12 + this.random() * 3);
      this.props.add('bollard', -620, z);
      if (z % 50 < 25) this.bench(-612, z);
    }
    // A striped seaside basketball court and a scenic boardwalk pier.
    this.slab(-603, 0.2, 320, 26, 0.05, 43, m.coral);
    for (const side of [-1, 1]) this.stripe(-603 + side * 12, 0.24, 320, 0.13, 40, m.white);
    this.stripe(-603, 0.24, 320, 24, 0.13, m.white);
    this.box(-660, 0.2, 430, 80, 0.4, 14, m.planks);
    for (let x = -695; x < -620; x += 7) this.box(x, 0.43, 430, 0.1, 0.02, 14, m.dark);
    this.surfaces.add({ minX: -700, maxX: -620, minZ: 423, maxZ: 437, y: 0.42 });
  }
  groundHeight(x: number, z: number) {
    return terrainHeight(x, z);
  }
  /**
   * Ground under someone whose feet are at `y`: terrain, a floor, stair or roof, or the
   * paving laid over the city's flat ground.
   */
  groundAt(x: number, z: number, y = 0, step = 0.65) {
    return Math.max(this.bareGround(x, z, y, step), this.paving.top(x, z));
  }
  /** The same without the paving: what a car's springs answer to, which take a kerb in stride. */
  bareGround(x: number, z: number, y = 0, step = 0.65) {
    return Math.max(terrainHeight(x, z), this.surfaces.top(x, z, y, step));
  }
  /** The interior containing a point, if any. */
  roomAt(x: number, y: number, z: number) {
    return this.rooms.find(
      (room) =>
        x > room.minX &&
        x < room.maxX &&
        z > room.minZ &&
        z < room.maxZ &&
        y > room.floor - 0.5 &&
        y < room.ceiling,
    );
  }
  /**
   * Distance along a ray to the first solid building surface, capped at `range`.
   * Hollow buildings contribute their individual walls and floors instead of a box.
   */
  rayDistance(origin: THREE.Vector3, direction: THREE.Vector3, range: number, pad = 0) {
    return this.rays().cast(
      origin.x,
      origin.y,
      origin.z,
      direction.x,
      direction.y,
      direction.z,
      range,
      pad,
    );
  }
  private rayIndex?: { index: RayIndex; buildings: number; solids: number };
  /**
   * The grid that sight lines are cast through, rebuilt if buildings or solids were added
   * since (tests add some to a ready city). Solid buildings stop rays at their roof, or a
   * little above their height for whatever stands on top.
   */
  private rays() {
    const cached = this.rayIndex;
    if (
      cached &&
      cached.buildings === this.buildings.length &&
      cached.solids === this.solids.length
    )
      return cached.index;
    const boxes = this.buildings
      .filter((building) => !building.hollow)
      .map((building) => {
        const y = terrainHeight(building.x, building.z);
        return {
          minX: building.x - building.width / 2,
          maxX: building.x + building.width / 2,
          minY: y,
          maxY: building.roof ?? y + building.height + 3,
          minZ: building.z - building.depth / 2,
          maxZ: building.z + building.depth / 2,
        };
      });
    const index = new RayIndex(boxes, this.solids);
    this.rayIndex = { index, buildings: this.buildings.length, solids: this.solids.length };
    return index;
  }
  /** A car's rectangle against buildings, props and the edge of the world. */
  resolveFootprint(footprint: Footprint, speed = 0, direction = 0, y?: number) {
    const hit = this.collision.resolveFootprint(footprint, y);
    const propHit =
      y === undefined || y - terrainHeight(footprint.x, footprint.z) < 1.2
        ? this.props.resolveFootprint(footprint, speed, direction)
        : false;
    const edge = Math.max(footprint.halfLength, footprint.halfWidth);
    const x = footprint.x,
      z = footprint.z;
    footprint.x = Math.max(WORLD.minX + edge, Math.min(WORLD.maxX - edge, x));
    footprint.z = Math.max(WORLD.minZ + edge, Math.min(WORLD.maxZ - edge, z));
    return hit || propHit || x !== footprint.x || z !== footprint.z;
  }
  /** An aircraft's hull against everything that reaches up to it, and the world's edge. */
  resolveHull(hull: Footprint, y: number, rise: number) {
    const hit = this.collision.resolveTall(hull, y, rise, (box) => this.topOf(box));
    const edge = Math.max(hull.halfLength, hull.halfWidth);
    const { x, z } = hull;
    hull.x = Math.max(WORLD.minX + edge, Math.min(WORLD.maxX - edge, x));
    hull.z = Math.max(WORLD.minZ + edge, Math.min(WORLD.maxZ - edge, z));
    return hit || x !== hull.x || z !== hull.z;
  }
  private readonly tops = new Map<Bounds, number>();
  /**
   * How high a collider drawn up without a top really reaches: a building's height, a tree
   * or lamp's crown for a thin one, a fence or a planter's for the rest.
   */
  private topOf(box: Bounds) {
    let top = this.tops.get(box);
    if (top === undefined) {
      const x = (box.minX + box.maxX) / 2,
        z = (box.minZ + box.maxZ) / 2;
      const wide = Math.max(box.maxX - box.minX, box.maxZ - box.minZ);
      top = this.buildingTop(x, z) ?? terrainHeight(x, z) + (wide < 1.8 ? 8 : wide < 12 ? 5 : 3);
      this.tops.set(box, top);
    }
    return top;
  }
  /** The top of the building standing here, if one is. */
  private buildingTop(x: number, z: number) {
    const b = this.buildings.find(
      (b) => Math.abs(b.x - x) <= b.width / 2 && Math.abs(b.z - z) <= b.depth / 2,
    );
    return b && !b.hollow ? (b.roof ?? terrainHeight(b.x, b.z) + b.height) : undefined;
  }
  /** What something flying at height `y` would come down on: ground, roof or the sea. */
  deckAt(x: number, z: number, y: number) {
    const ground = this.groundAt(x, z, y, 1.4);
    // Roofs nobody can walk on still hold up whatever lands there.
    const roof = y > ground + 4 ? this.buildingTop(x, z) : undefined;
    const deck = roof !== undefined && roof <= y + 1.4 ? Math.max(ground, roof) : ground;
    return Math.max(deck, this.sea(x, z) ?? -Infinity);
  }
  /** The bay's surface, where the seabed lies under it. */
  sea(x: number, z: number) {
    return terrainHeight(x, z) < SEA_LEVEL - 0.6 && x < -600 ? SEA_LEVEL - 0.1 : undefined;
  }
  resolve(position: Position2D, radius: number, speed = 0, direction = 0, y?: number) {
    const hit = this.collision.resolve(position, radius, y);
    const propHit =
      y === undefined || y - terrainHeight(position.x, position.z) < 1.2
        ? this.props.resolve(position, radius, speed, direction)
        : false;
    const x = position.x,
      z = position.z;
    position.x = Math.max(WORLD.minX + radius, Math.min(WORLD.maxX - radius, x));
    position.z = Math.max(WORLD.minZ + radius, Math.min(WORLD.maxZ - radius, z));
    return hit || propHit || x !== position.x || z !== position.z;
  }
  /** A suburban house: stucco walls, tiled hip roof, porch and garden. */
  house(x: number, z: number, width = 18, depth = 16) {
    const y = terrainHeight(x, z),
      m = this.materials;
    this.box(
      x,
      y + 3.2,
      z,
      width,
      6.4,
      depth,
      this.random() > 0.5 ? this.facades.stucco : this.facades.paintedBrick,
    );
    const roof = new THREE.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4);
    this.batch.add(roof, m.tile, x, y + 8, z, width * 0.8, 4, depth * 0.8);
    roof.dispose();
    this.box(x, y + 1.4, z + depth / 2 + 0.1, 1.5, 2.8, 0.2, m.wood);
    this.box(x, y + 3, z + depth / 2 + 1.6, width * 0.5, 0.2, 3, m.wood);
    this.colliders.push({
      minX: x - width / 2,
      maxX: x + width / 2,
      minZ: z - depth / 2,
      maxZ: z + depth / 2,
    });
    this.buildings.push({ x, z, width, depth, height: 10, kind: 'house' });
  }
  private policeStation(x: number, z: number) {
    const m = this.materials,
      h = 14;
    this.box(x, h / 2, z - 10, 70, h, 44, this.facades.concrete);
    this.box(x, h + 0.4, z - 10, 71, 0.8, 45, m.trim);
    this.box(x, 2.6, z + 13, 18, 5.2, 2, m.glass);
    this.box(x, 5.6, z + 14, 24, 0.4, 6, m.trim);
    this.addSign('BAY CITY POLICE', '#9cc8ff', x, 10, z + 12.15, 26, 2.2, 0);
    this.box(x + 25, 8, z + 13, 1.2, 16, 0.4, m.metal);
    this.box(x + 25, 15.5, z + 13, 0.2, 1, 3, m.cyan);
    for (const dx of [-28, 28]) {
      this.box(x + dx, 0.6, z + 30, 1, 1.2, 14, m.curb);
      this.solid(x + dx, z + 30, 1, 14);
    }
    this.solid(x, z - 10, 70, 44);
    this.solid(x, z + 13, 18, 2);
    this.buildings.push({ x, z: z - 10, width: 70, depth: 44, height: h + 1, kind: 'police' });
    this.landmarks.push({
      x,
      z,
      kind: 'police',
      name: 'BAY CITY POLICE',
      entrance: { x, z: z + 24 },
    });
  }
  landmark(x: number, z: number, kind: 'hospital' | 'bank' | 'school') {
    const y = terrainHeight(x, z),
      m = this.materials;
    const width = kind === 'school' ? 82 : 66,
      depth = 54,
      height = kind === 'hospital' ? 23 : 12;
    const name =
      kind === 'hospital' ? 'BAY MEDICAL' : kind === 'bank' ? 'SOLSTICE BANK' : 'BAY SCHOOL';
    const facade =
      kind === 'school'
        ? this.facades.redBrick
        : kind === 'hospital'
          ? this.facades.tiles
          : this.facades.stucco;
    this.box(x, y + height / 2, z, width, height, depth, facade);
    this.box(x, y + height + 0.5, z, width + 3, 1, depth + 3, m.trim);
    this.box(x, y + 2, z + depth / 2 + 0.3, 6, 4, 0.6, m.glass);
    this.box(x, y + 4.3, z + depth / 2 + 0.6, 10, 0.3, 2, m.trim);
    this.addSign(
      name,
      kind === 'hospital' ? '#ff8c8c' : '#f4e6ad',
      x,
      y + 8,
      z + depth / 2 + 0.4,
      28,
      3,
      0,
    );
    if (kind === 'hospital') {
      this.box(x, y + 4.4, z + 32, 24, 0.7, 12, m.trim);
      // The porch stands on posts, open to walk and drive under.
      for (const dx of [-11, 11]) {
        this.box(x + dx, y + 2.1, z + 37, 0.6, 4.2, 0.6, m.trim);
        this.box(x + dx, y + 0.25, z + 37, 0.9, 0.5, 0.9, m.curb);
        this.solid(x + dx, z + 37, 0.9, 0.9);
      }
      this.box(x, y + height + 4, z, 3, 9, 0.8, m.pink);
      this.box(x, y + height + 4, z, 9, 3, 0.8, m.pink);
      this.box(x + 20, y + height + 1.1, z, 16, 0.15, 16, m.dark);
      this.box(x + 20, y + height + 1.2, z, 7, 0.1, 1.5, m.white);
      for (const dx of [-3.5, 3.5])
        this.box(x + 20 + dx, y + height + 1.2, z, 1.5, 0.1, 8, m.white);
    } else if (kind === 'bank') {
      for (const dx of [-25, -15, 15, 25])
        this.batch.add(CYLINDER, m.trim, x + dx, y + 6, z + 29, 1.3, 12, 1.3);
      this.box(x, y + 13, z + 29, 68, 2, 9, m.trim);
    } else {
      this.box(x, y + 16, z, 13, 8, 13, this.facades.redBrick);
      this.batch.add(
        new THREE.CylinderGeometry(3, 3, 0.25, 20).rotateX(Math.PI / 2),
        m.white,
        x,
        y + 16,
        z + 6.7,
      );
      this.box(x, y + 16.8, z + 6.9, 0.25, 1.8, 0.1, m.dark);
      this.box(x + 0.7, y + 16, z + 6.9, 1.4, 0.25, 0.1, m.dark);
      this.box(x + 44, y + 7, z + 32, 0.2, 14, 0.2, m.metal);
      this.box(x + 47, y + 12, z + 32, 6, 3, 0.15, m.cyan);
    }
    // Solid exactly where it is drawn: the walls, the doors standing out from them, and
    // whatever holds up the porch.
    this.solid(x, z, width, depth);
    this.solid(x, z + depth / 2 + 0.3, 6, 0.6);
    if (kind === 'bank') for (const dx of [-25, -15, 15, 25]) this.solid(x + dx, z + 29, 2.4, 2.4);
    if (kind === 'school') this.solid(x + 44, z + 32, 0.2, 0.2);
    this.buildings.push({ x, z, width, depth, height, kind });
    this.landmarks.push({
      x,
      z,
      kind,
      name,
      entrance: { x, z: z + (kind === 'hospital' ? 33 : 41) },
    });
  }
  /** Something nobody gets through, `w` by `d` meters around a point. */
  solid(x: number, z: number, w: number, d: number) {
    this.colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  }
  /** Shadow-only scenery cells; only those near the player are drawn into the shadow map. */
  readonly shadowCasters: ShadowCaster[] = [];
  private shownAround = { x: Infinity, z: Infinity };
  /**
   * Choose what is drawn around `focus` (the player): scenery cells in range, trees in full
   * nearby, and the shadow casters in the sun's box. Redone each time the player has moved
   * a dozen meters, so it costs nothing on most frames.
   */
  private get cellBatches() {
    return [this.detail, this.stock, this.ironwork, this.distant, this.airfield];
  }
  updateVisibility(focus: Position2D) {
    // A little of what lies ahead, every frame.
    for (const batch of this.cellBatches) if (batch.advance()) break;
    if (Math.hypot(focus.x - this.shownAround.x, focus.z - this.shownAround.z) < 12) return;
    this.shownAround = { x: focus.x, z: focus.z };
    // Venue fittings, ironwork, furniture, the far ranges' rocks and trees: only the cells in sight.
    for (const batch of this.cellBatches) batch.show(focus);
    this.furniture.show(focus);
    this.vegetation.show(focus);
    this.wilds?.show(focus);
    for (const entry of this.nearby) {
      const away = Math.hypot(entry.x - focus.x, entry.z - focus.z);
      entry.object.visible = away < entry.range && away >= (entry.beyond ?? 0);
      if (entry.object.visible && entry.object instanceof THREE.Mesh) thin(entry.object, away);
    }
    // The sun's shadow box is 230 m wide; low sunset light reaches a little further.
    for (const caster of this.shadowCasters)
      caster.mesh.visible =
        Math.abs(caster.x - focus.x) < 250 && Math.abs(caster.z - focus.z) < 250;
  }
  /** Animated scenery. */
  update(dt: number) {
    burn(dt);
    for (const rotor of this.turbines) rotor.rotation.z -= dt * 0.9;
    for (const thing of this.moving) if (thing.group.visible) thing.update(dt);
  }
  /** Lit windows, as much as it is night (0 to 1). */
  /** Is the city's electricity on? */
  power = true;
  /** What each light runs at while there is power, noted when it goes. */
  private readonly unlit = new Map<THREE.MeshStandardMaterial, number>();
  /** Cut the city's power, or bring it back: street lamps, signals, signs, neon and ceilings. */
  setPower(on: boolean) {
    if (on === this.power) return;
    this.power = on;
    if (on) {
      for (const [light, intensity] of this.unlit) light.emissiveIntensity = intensity;
      this.unlit.clear();
      return;
    }
    const { pink, cyan, lamp, lightPanel, cooler, screen } = this.materials;
    for (const light of [
      ...[pink, cyan, lamp, lightPanel, cooler, screen].filter((m) => !!m),
      ...this.signs.map((sign) => sign.material),
      ...this.props.lights,
    ]) {
      if (this.unlit.has(light)) continue;
      this.unlit.set(light, light.emissiveIntensity);
      light.emissiveIntensity = 0;
    }
  }
  setNight(night: number) {
    darken(night);
    for (const mat of [
      ...Object.values(this.facades),
      this.materials.facadeBrick,
      this.materials.facadeStore,
      ...this.curtainWalls,
    ])
      mat.emissiveIntensity = 1.1 * night;
  }
  /**
   * Browser-side dressing once photographs have loaded: paint facades, signs, foliage and
   * goods, apply surface photos, and place furniture. Geometry is already built.
   */
  dress(assets: WorldAssets) {
    this.fair?.dress();
    const image = (name: SurfaceName, map: 'diff' | 'nor_gl' = 'diff') =>
      (assets.texture(name, map)?.image as CanvasImageSource | undefined) ?? null;
    const photos: Record<FacadeName, SurfaceName> = {
      redBrick: 'large_red_bricks',
      paintedBrick: 'painted_brick',
      stucco: 'beige_wall_001',
      concrete: 'concrete_tile_facade',
      tiles: 'rectangular_facade_tiles',
    };
    const painted = new Map<FacadeName, ReturnType<typeof paintFacade>>();
    (Object.keys(FACADE_STYLES) as FacadeName[]).forEach((name, index) => {
      const maps = paintFacade(
        FACADE_STYLES[name],
        // The concrete's photo is near black: its joints are used, and plaster's mottling.
        image(name === 'concrete' ? 'plastered_wall' : photos[name]),
        image(photos[name], 'nor_gl'),
        100 + index,
      );
      painted.set(name, maps);
      Object.assign(this.facades[name], maps);
      this.facades[name].normalScale.set(0.8, 0.8);
      this.facades[name].emissive.setHex(0xffffff);
      this.facades[name].needsUpdate = true;
    });
    for (const [key, style] of [
      ['facadeBrick', 'redBrick'],
      ['facadeStore', 'paintedBrick'],
    ] as const) {
      Object.assign(this.materials[key], painted.get(style)!);
      this.materials[key].needsUpdate = true;
    }
    const tints: [number, number, number][] = [
      [70, 110, 130],
      [96, 116, 108],
      [120, 104, 86],
    ];
    this.curtainWalls.forEach((mat, i) => {
      Object.assign(mat, paintCurtainWall(tints[i], 300 + i));
      mat.needsUpdate = true;
    });
    this.materials.awning.map = paintAwning(['#c0392b', '#f5efe0']);
    this.materials.awning.color.setHex(0xffffff);
    this.materials.products.map = paintProducts(42);
    this.materials.brands.map = paintBrands();
    assets.apply(this.materials.carpet, 'dirty_carpet', 0);
    this.materials.carpet.color.setHex(0x8a4a5e);
    for (const sign of this.signs) {
      const height = 192,
        width = Math.min(2048, Math.round(height * sign.aspect));
      const texture = paintSign(sign.text, sign.color, undefined, width, height, sign.icon);
      sign.material.map = texture;
      sign.material.emissiveMap = texture;
      sign.material.needsUpdate = true;
    }
    for (const [key, spec] of Object.entries(SURFACES)) {
      const mat = this.materials[key];
      if (!mat || !spec) continue;
      const tint = mat.color.getHex();
      assets.apply(mat, spec[0], spec[1]);
      // Keep the authored tint for surfaces that were colored (stone, plaster, wood floors).
      if (['stone', 'plaster', 'marble', 'concreteFloor', 'stair'].includes(key))
        mat.color.setHex(tint);
    }
    // The rock's photo is blotched black with lichen, which on a boulder reads as camouflage:
    // most of its color is evened out, and its relief kept.
    this.materials.rock.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         float weathered = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.225, 0.14) * (0.72 + weathered), 0.78);`,
      );
    };
    // The facade's photo is of near-black slabs: pale limestone takes its joints and none of
    // its color, which comes from weathered plaster.
    const { stone, plaster } = this.materials;
    stone.map = plaster.map;
    // Weather on the salvage yard's iron, from the same photo.
    for (const key of ['sheet', 'sheetOld', 'sheetGreen']) this.materials[key].map = plaster.map;
    dressKingsLot((mat, name, relief) => assets.apply(mat, name, relief));
    assets.apply(this.materials.road, 'asphalt_02', 0.6);
    this.materials.road.color.setHex(0xb8bcc2);
    const species = ['broadleaf', 'conifer', 'palm', 'shrub'] as const;
    species.forEach((name, i) => {
      const leaf = this.vegetation.foliage.get(name)!;
      leaf.map = paintFoliage(name === 'conifer' ? 'needles' : name, 900 + i);
      leaf.color.setHex(0xffffff);
      leaf.needsUpdate = true;
    });
    for (const [mat, name] of [
      [this.vegetation.bark, 'bark_brown_02'],
      [this.vegetation.palmBark, 'palm_bark'],
    ] as const) {
      assets.apply(mat, name, 0.8);
      mat.color.setHex(0xd8d0c8);
    }
    this.furniture.build(this.scene, assets);
    if (this.terrainMaterial) dressTerrain(this.terrainMaterial, assets);
    Lawn.prepare(assets);
  }
  district(position: Position2D) {
    if (Math.hypot(position.x - SUBURB.x, position.z - SUBURB.z) < SUBURB.radius)
      return SUBURB.name;
    if (inFair(position, 6)) return FAIR.name;
    const wilds = wildsName(position);
    if (wilds) return wilds;
    const biome = biomeAt(position);
    if (biome !== 'city')
      return {
        coast: 'SOLSTICE BAY',
        countryside: 'GOLDEN MEADOWS',
        forest: 'PINE HOLLOW',
        desert: 'SUNDUST VALLEY',
        highlands: 'NORTHRIDGE HIGHLANDS',
        mountains: 'NORTHRIDGE HIGHLANDS',
      }[biome];
    if (position.x < -470) return 'OCEAN DRIVE';
    if (position.z < -200 && position.x < 200) return 'DOWNTOWN';
    if (position.z > 270) return 'PALM HEIGHTS';
    if (position.x > 280) return 'EASTSIDE';
    return 'BAY QUARTER';
  }
}

/**
 * One photographed ground without its repeats showing: two lies of it, turned and shifted
 * against each other, change places by noise, and far off a much larger print of it takes
 * over from the one underfoot. `textureGrad`, as it is read inside branches.
 */
const GROUND_LAYER = /* glsl */ `
  float groundHash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float groundNoise(vec2 p){
    vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(groundHash(i),groundHash(i+vec2(1,0)),f.x),mix(groundHash(i+vec2(0,1)),groundHash(i+vec2(1,1)),f.x),f.y);
  }
  vec3 groundLies(sampler2D layer, vec2 uv, vec2 dx, vec2 dy, float pick){
    const mat2 turn=mat2(.788,.616,-.616,.788);
    float k=smoothstep(.4,.6,pick);
    vec3 a=k<1.?textureGrad(layer,uv,dx,dy).rgb:vec3(0.);
    vec3 b=k>0.?textureGrad(layer,turn*uv*.83+.37,turn*dx*.83,turn*dy*.83).rgb:vec3(0.);
    return mix(a,b,k);
  }
  vec3 groundLayer(sampler2D layer, vec2 uv, float broad, float pick, float wide, float away){
    vec2 dx=dFdx(vWorld.xz)/7., dy=dFdy(vWorld.xz)/7.;
    float share=mix(broad,.85,away);
    vec3 under=groundLies(layer,uv,dx,dy,pick);
    vec3 over=groundLies(layer,uv*.155,dx*.155,dy*.155,wide);
    return mix(under,over,share);
  }`;

/**
 * Terrain splatting: blend photographed grass, forest floor, sand and rock by the
 * per-vertex weights the region builder stores, with large-scale variation to hide
 * tiling.
 */
function dressTerrain(mat: THREE.MeshStandardMaterial, assets: WorldAssets) {
  const layers = [
    assets.texture('leafy_grass'),
    assets.texture('forest_leaves_02'),
    assets.texture('coast_sand_01'),
    assets.texture('aerial_rocks_02'),
  ];
  if (layers.some((texture) => !texture)) return;
  mat.vertexColors = true;
  mat.onBeforeCompile = (shader) => {
    layers.forEach((texture, i) => (shader.uniforms[`layer${i}`] = { value: texture }));
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 splat;\nattribute float snow;\nvarying vec4 vSplat;\nvarying float vSnow;\nvarying vec3 vWorld;',
      )
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvSplat = splat;\nvSnow = snow;\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D layer0; uniform sampler2D layer1; uniform sampler2D layer2; uniform sampler2D layer3;\nvarying vec4 vSplat;\nvarying float vSnow;\nvarying vec3 vWorld;' +
          GROUND_LAYER,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 st = vWorld.xz / 7.0;
        vec2 far = vWorld.xz / 41.0;
        float macro = 0.82 + 0.18 * sin(vWorld.x * 0.013) * cos(vWorld.z * 0.011);
        // Slow noise, for which of two lies of the texture shows where, and broad patches.
        float pick = groundNoise(vWorld.xz / 9.0) * 0.65 + groundNoise(vWorld.xz / 3.7) * 0.35;
        float wide = groundNoise(vWorld.xz / 63.0) * 0.6 + groundNoise(vWorld.zx / 23.0) * 0.4;
        macro *= 0.9 + 0.2 * wide;
        float away = smoothstep(25.0, 190.0, length(vViewPosition));
        vec4 w = vSplat / max(0.001, vSplat.x + vSplat.y + vSplat.z + vSplat.w);
        vec3 ground = vec3(0.0);
        // Most ground is of one kind: only what is there is read.
        if (w.x > 0.004) ground += w.x * groundLayer(layer0, st, 0.4, pick, wide, away);
        if (w.y > 0.004) ground += w.y * groundLayer(layer1, st, 0.35, pick, wide, away);
        if (w.z > 0.004) ground += w.z * groundLayer(layer2, st * 0.8, 0.1, pick, wide, away);
        if (w.w > 0.004) ground += w.w * groundLayer(layer3, st * 0.6, 0.4, pick, wide, away);
        diffuseColor.rgb = ground * macro * mix(vec3(1.0), vColor.rgb * 1.6, 0.35);
        // Snow over the rock: wind-blown, thinner where the rock shows through.
        float drift = 0.8 + 0.2 * texture2D(layer3, st * 0.35).r;
        float cover = smoothstep(0.15, 0.6, vSnow * (0.75 + 0.5 * texture2D(layer2, far).r));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.97) * drift, cover);`,
      );
  };
  mat.needsUpdate = true;
}
