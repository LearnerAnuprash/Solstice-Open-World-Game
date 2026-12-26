import * as THREE from 'three';
import { FAIR, STALL, fairAt, fairAway, inFair, type RideId } from '../../../shared/fair.js';
import type { Position2D } from '../../core/types.js';
import type { City } from '../City.js';
import { PorcelainCups, Columbus, LanternChairs, MoonWheel, ThunderDrop } from './BigRides.js';
import { Lawn } from './Lawn.js';
import { DANCE, FOUNTAIN, STAGE, buildGrounds, type Plan, type Seat } from './Grounds.js';
import { DragonDance } from './Dance.js';
import { PAGODA, TEMPLE } from './OldTown.js';
import { Kit, bulbTime, lamps, paintSheet, setBulbScale, thin } from './Kit.js';
import {
  BouncyCastle,
  Dodgems,
  PagodaSlide,
  JadeDragon,
  ParkSwings,
  JadeCarousel,
  WELL,
  WellOfDeath,
} from './MoreRides.js';
import { Motes, Pools } from './Air.js';
import { makeGames, type Game } from './Games.js';
import { Fireworks, showTime } from './Fireworks.js';
import type { PhotoWall } from './Photos.js';
import { DAY } from '../../../shared/protocol.js';
import type { GameId } from '../../../shared/fair.js';
import type { Ride } from './Ride.js';
import { gather, type Person } from './People.js';
import { FairCrowd, STAFF, type Quality } from './FairCrowd.js';
import type { ReferenceAssets } from '../../assets/ReferenceAssets.js';

/** Beyond this from the fence nothing of the fair but the tall rides is drawn, m. */
const SIGHT = 430;
/** Small things (food, bolts, flowers) are drawn this near the fence. */
const CLOSE = 25;

/**
 * The fair: its grounds, its rides on the world's clock, and its lights. Everything stands in
 * one group whose origin is the foot of the fountain.
 */
export class Fairground {
  readonly group: THREE.Group;
  readonly seats: readonly Seat[];
  readonly rides: ReadonlyMap<RideId, Ride>;
  readonly cups: PorcelainCups;
  readonly dodgems: Dodgems;
  readonly swings: ParkSwings;
  readonly well: WellOfDeath;
  readonly dragon: JadeDragon;
  readonly people: readonly Person[];
  readonly crowd: FairCrowd;
  readonly plan: readonly Plan[];
  private readonly grass: Lawn;
  readonly fireworks: Fireworks;
  /** Made once there is a renderer to print with. */
  wall: PhotoWall | null = null;
  readonly games: ReadonlyMap<GameId, Game> = makeGames();
  /** The game the player is at, which moves by its own rules. */
  playing: GameId | null = null;
  quality: Quality = 'high';
  private readonly near: THREE.Object3D;
  /** The small things by the piece: where each is and how far it reaches. */
  private readonly fine: { mesh: THREE.Mesh; x: number; z: number; r: number }[] = [];
  /** Everything else built from kits, drawn plainer from afar. */
  private readonly large: { mesh: THREE.Mesh; x: number; z: number }[] = [];
  private readonly motes = new Motes();
  private readonly pools = new Pools();
  /** The rides move while the player is about; frozen, nobody can see them. */
  awake = false;
  private painted = false;
  private readonly dance = new DragonDance();
  constructor(city: City) {
    const { group, seats, plan, grass } = buildGrounds(city);
    this.grass = grass;
    this.plan = plan;
    this.group = group;
    this.seats = seats;
    group.add(this.dance.group);
    this.near = group.getObjectByName('Fair close up')!;
    this.cups = new PorcelainCups();
    this.dodgems = new Dodgems();
    this.swings = new ParkSwings();
    this.well = new WellOfDeath();
    this.dragon = new JadeDragon();
    const rides: Ride[] = [
      new MoonWheel(),
      new Columbus(),
      new JadeCarousel(),
      new LanternChairs(),
      new ThunderDrop(),
      this.cups,
      this.dragon,
      new PagodaSlide(),
      this.well,
      this.dodgems,
      new BouncyCastle(),
      this.swings,
    ];
    this.rides = new Map(rides.map((ride) => [ride.id, ride]));
    const detail = this.near;
    for (const ride of rides) {
      const still = new Kit(),
        fine = still.finer();
      ride.build(still, fine);
      still.build(ride.group, { name: `Ride ${ride.id}` });
      const small = new THREE.Group();
      small.position.copy(ride.group.position);
      fine.build(small, { shadows: false });
      detail.add(small);
      ride.update(0, 0);
      group.add(ride.group);
    }
    detail.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const { center, radius } = (object.geometry as THREE.BufferGeometry).boundingSphere!;
      const { x, z } = object.parent!.position;
      this.fine.push({ mesh: object, x: center.x + x, z: center.z + z, r: radius });
    });
    this.people = gather(this.rides, seats);
    this.crowd = new FairCrowd(
      city.scene,
      [
        {
          people: this.people,
          origin: new THREE.Vector3(FAIR.x, FAIR.elevation, FAIR.z),
          staff: STAFF,
          reach: 180,
          away: (eye) => fairAway(eye),
        },
        ...city.gatherings,
      ],
      () => this.quality,
    );
    this.fireworks = new Fireworks(city.scene);
    this.keepOut(city);
    this.water();
    this.light();
    for (const game of this.games.values()) group.add(game.group);
    group.add(this.motes.points, this.pools.mesh);
    city.scene.add(group);
    group.updateMatrixWorld(true);
    const near = new Set(this.fine.map(({ mesh }) => mesh));
    group.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh) || near.has(mesh) || !mesh.geometry.userData.cuts) return;
      const { x, z } = mesh.localToWorld(mesh.geometry.boundingSphere!.center.clone());
      this.large.push({ mesh, x, z });
    });
  }
  ride(id: RideId) {
    return this.rides.get(id)!;
  }
  /** Walls and floors of the rides, for everyone who walks. */
  private keepOut(city: City) {
    const solid = (x: number, z: number, w: number, d: number, bottom = 0, top?: number) => {
      const at = fairAt(x, z);
      city.colliders.push({
        minX: at.x - w / 2,
        maxX: at.x + w / 2,
        minZ: at.z - d / 2,
        maxZ: at.z + d / 2,
        ...(top === undefined ? {} : { minY: FAIR.elevation + bottom, maxY: FAIR.elevation + top }),
      });
    };
    /** A round thing, as three boxes laid over each other. */
    const round = (x: number, z: number, r: number) => {
      solid(x, z, r * 1.42, r * 1.42);
      solid(x, z, r * 1.9, r * 0.8);
      solid(x, z, r * 0.8, r * 1.9);
    };
    const at = (id: RideId) => this.ride(id).info;
    const ship = at('ship');
    solid(ship.x, ship.z, 14, 10.4);
    round(at('carousel').x, at('carousel').z, 8.1);
    round(at('swing').x, at('swing').z, 5);
    round(at('tower').x, at('tower').z, 4.7);
    round(at('cups').x, at('cups').z, 7.5);
    round(at('slide').x, at('slide').z, 4);
    const dodgems = at('dodgems');
    solid(dodgems.x, dodgems.z, 27.4, 18.6);
    solid(at('castle').x, at('castle').z + 0.4, 10.6, 11.6);
    const wheel = at('wheel');
    solid(wheel.x + 0.4, wheel.z, 12.6, 7.5);
    for (const s of [-1, 1])
      for (const f of [-1, 1]) solid(wheel.x + s * 5.5, wheel.z + f * 9.2, 1.7, 1.7);
    const swings = at('swings');
    solid(swings.x, swings.z, 7, 1.8);
    solid(swings.x - 13.5, swings.z - 20, 4, 1.2);
    solid(swings.x + 4, swings.z - 11, 2.8, 2.8);
    // The high striker's tower stands out in front of its stall.
    solid(STALL.first + 4 * STALL.step + 0.9, -STALL.row + 2.7, 1.2, 1);
    // The coaster: its platform, and wherever the train passes at head height.
    const dragon = at('coaster');
    solid(dragon.x - 12, dragon.z - 22.6, 17.4, 5.6);
    const { points } = this.dragon.track;
    for (let i = 0; i < points.length; i += 8) {
      const p = points[i]!.position;
      if (p.y < 3.4) solid(dragon.x + p.x, dragon.z + p.z, 2.4, 2.4);
    }
    // The well: a wall one can only look over from the gallery, and the stairs up to it.
    const well = at('wall');
    const deck = WELL.height - 0.95;
    const y = FAIR.elevation + deck;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const c = Math.cos(a),
        s = Math.sin(a);
      const floor = fairAt(well.x + c * (WELL.r + 0.8), well.z + s * (WELL.r + 0.8));
      city.surfaces.add({
        minX: floor.x - 0.95,
        maxX: floor.x + 0.95,
        minZ: floor.z - 0.95,
        maxZ: floor.z + 0.95,
        y,
      });
      solid(
        well.x + c * (WELL.r - 0.25),
        well.z + s * (WELL.r - 0.25),
        1,
        1,
        -0.2,
        WELL.height + 1.2,
      );
      // The outer rail, open at the head of the stairs.
      if (Math.abs(a - Math.PI) > 0.2)
        solid(
          well.x + c * (WELL.r + 1.65),
          well.z + s * (WELL.r + 1.65),
          0.5,
          0.5,
          deck - 0.1,
          deck + 1.1,
        );
      // Underneath, the posts.
      if (i % 3 === 0)
        solid(well.x + c * (WELL.r + 1.5), well.z + s * (WELL.r + 1.5), 0.3, 0.3, -0.2, deck - 0.5);
    }
    for (let i = 0; i < 10; i++) {
      const step = fairAt(well.x - (WELL.r + WELL.gallery) - 0.28 - i * 0.44, well.z);
      city.surfaces.add({
        minX: step.x - 0.23,
        maxX: step.x + 0.23,
        minZ: step.z - 0.75,
        maxZ: step.z + 0.75,
        y: FAIR.elevation + deck * (1 - (i + 0.5) / 10.5) + 0.04,
      });
    }
  }
  private water() {
    const { motes } = this;
    const disc = (r: number, y: number) => {
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: 0x4aa6bf,
          roughness: 0.12,
          metalness: 0.25,
          transparent: true,
          opacity: 0.82,
        }),
      );
      water.position.y = y;
      water.receiveShadow = true;
      this.group.add(water);
    };
    disc(FOUNTAIN - 0.32, 0.46);
    disc(2.1, 1.74);
    disc(1.12, 3.1);
    // A plume from the lotus, curtains off the bowls, and arcs in from the rim.
    for (let i = 0; i < 260; i++) {
      const a = i * 2.39996,
        s = 0.35 + ((i * 7) % 10) * 0.05;
      motes.water(
        [0, 3.95, 0],
        [Math.cos(a) * s, 4.6 + ((i * 3) % 7) * 0.12, Math.sin(a) * s],
        1.25,
        i / 260,
      );
    }
    for (const [r, y, life, n] of [
      [1.34, 3.12, 0.52, 200],
      [2.46, 1.78, 0.5, 260],
    ] as const)
      for (let i = 0; i < n; i++) {
        const a = i * 2.39996;
        motes.water(
          [Math.cos(a) * r, y, Math.sin(a) * r],
          [Math.cos(a) * 0.5, 0.1, Math.sin(a) * 0.5],
          life,
          (i * 0.618) % 1,
        );
      }
    for (let j = 0; j < 10; j++)
      for (let i = 0; i < 26; i++) {
        const a = (j / 10) * Math.PI * 2;
        const c = Math.cos(a),
          s = Math.sin(a);
        motes.water(
          [c * 4.7, 0.55, s * 4.7],
          [-c * 2.3 + (i % 5) * 0.02, 4.3 + (i % 3) * 0.05, -s * 2.3 + (i % 4) * 0.02],
          0.92,
          i / 26,
        );
      }
    // Steam over the pans and kettles of the food stalls.
    for (const [stall, x, z, y] of [
      [1, 1.4, -0.2, 1],
      [2, 1.3, -0.3, 1.3],
      [5, 1.5, -0.2, 1],
      [9, 1.5, -0.3, 1.2],
    ] as const)
      for (let i = 0; i < 16; i++)
        motes.steam([STALL.first + stall * STALL.step + x, y, STALL.row + z], i / 16, 0xffffff);
  }
  private light() {
    const { pools } = this;
    for (let i = 0; i < 10; i++) {
      const x = STALL.first + i * STALL.step;
      for (const s of [-1, 1]) pools.add(x, s * 8.6, 4.4, [0xffc27a, 0xffb0a0, 0xffd890][i % 3]!);
    }
    for (let i = 0; i < 6; i++) pools.add(-80 + i * 12, 0, 7, 0xffd9a0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      pools.add(Math.cos(a) * 15, Math.sin(a) * 15, 6.5, 0xffd9a0);
    }
    pools.add(0, 0, 9, 0x6fc9ff);
    for (const ride of this.rides.values()) {
      const color = {
        wheel: 0x9fb8ff,
        ship: 0xffb46a,
        carousel: 0xffc88a,
        swing: 0xffb0d4,
        tower: 0xc09aff,
        cups: 0xffb870,
        coaster: 0x9dffb8,
        slide: 0xffc070,
        wall: 0xff9a6a,
        dodgems: 0xa8a0ff,
        castle: 0xffe08a,
        swings: 0xbfe8a0,
      }[ride.id];
      pools.add(ride.info.x, ride.info.z, ride.id === 'swings' ? 7 : 12, color);
      pools.add(ride.info.booth.x, ride.info.booth.z, 5, 0xffd9a0);
    }
    for (let i = 0; i < 5; i++) pools.add(22 + i * 8, i % 2 ? 4 : -4, 6.5, 0xffd9a0);
    for (let i = 0; i < 6; i++)
      (pools.add(-80 + i * 9.4, 22, 4.2, 0xffcf90), pools.add(-77 + i * 9.4, 32.5, 4.2, 0xffcf90));
    pools.add(DANCE.x, DANCE.z, 14, 0xffc890);
    for (let i = 0; i < 7; i++) {
      pools.add(128 + i * 9.5, 4, 6.5, 0xffb870);
      pools.add(128 + i * 9.5, -29.8, 5.8, 0xffb070);
      pools.add(128 + i * 9.5, 40.2, 5.8, 0xffb070);
    }
    pools.add(PAGODA.x, PAGODA.z, 18, 0xffc88a);
    pools.add(TEMPLE.x, TEMPLE.burner.z, 13, 0xffb070);
    for (const z of [-18, -34, -52]) pools.add(TEMPLE.x, z, 6, 0xffc080);
    pools.add(STAGE.floor.x, STAGE.floor.z, 11, 0xff8fd0);
    pools.add(-95, 0, 11, 0xffcf90);
  }
  useReference(assets: ReferenceAssets) {
    this.crowd.useReference(assets);
    this.wall?.useReference(assets);
  }
  /** Bake the people further off, while the game loads. */
  prepare(assets: ReferenceAssets) {
    this.crowd.prepare(assets);
  }
  /** Paint the signs, once there is a page to paint on. */
  dress() {
    if (this.painted) return;
    this.painted = true;
    paintSheet();
  }
  set robbed(gone: boolean) {
    this.dance.robbed = gone;
  }
  private salute = 0;
  /** Rockets round the ring where the dragon dances, one after another. */
  celebrate(dt: number) {
    this.salute -= dt;
    if (this.salute > 0) return;
    this.salute = 0.7;
    const seed = Math.floor(Math.random() * 1e6),
      a = Math.random() * Math.PI * 2;
    this.fireworks.launch(
      FAIR.x + DANCE.x + Math.cos(a) * 26,
      FAIR.elevation,
      FAIR.z + DANCE.z + Math.sin(a) * 26,
      seed,
    );
  }
  /** How far a place is from the walls, 0 inside. */
  static away(p: Position2D) {
    return fairAway(p);
  }
  /** `pixels`: how many a meter covers at one meter from the lens. */
  update(
    dt: number,
    clock: number,
    camera: THREE.Camera,
    hour: number,
    night: number,
    pixels: number,
  ) {
    const eye = camera.position;
    const away = Fairground.away(eye);
    // The show can be seen from downtown.
    this.fireworks.update(
      dt,
      away < 2600 ? showTime(hour, DAY.seconds) : -1,
      Math.floor(clock / DAY.seconds),
      pixels,
      FAIR.elevation,
    );
    // Its people, or the airport's.
    this.crowd.update(dt, clock, eye, camera.getWorldDirection(ahead));
    // The wheel stands out over the fields from a kilometer off.
    this.group.visible = away < 1500;
    this.awake = away < SIGHT;
    if (!this.group.visible) {
      return;
    }
    lamps.value = night;
    bulbTime.value = clock % 1000;
    setBulbScale(pixels);
    this.near.visible = away < CLOSE;
    for (const { mesh, x, z } of this.large) thin(mesh, Math.hypot(x - eye.x, z - eye.z));
    if (this.near.visible) {
      const x = eye.x - FAIR.x,
        z = eye.z - FAIR.z;
      for (const cell of this.fine)
        cell.mesh.visible = Math.hypot(cell.x - x, cell.z - z) < 42 + cell.r;
    }
    this.grass.update(eye.x - FAIR.x, eye.y - FAIR.elevation, eye.z - FAIR.z, clock);
    this.motes.points.visible = away < 90;
    this.motes.time.value = clock % 1000;
    this.pools.set(night);
    this.dance.group.visible = Math.hypot(eye.x - FAIR.x - DANCE.x, eye.z - FAIR.z - DANCE.z) < 220;
    if (this.dance.group.visible) this.dance.update(clock);
    for (const ride of this.rides.values()) {
      const distance = Math.hypot(eye.x - FAIR.x - ride.info.x, eye.z - FAIR.z - ride.info.z);
      ride.group.visible = distance < ride.sight + 60;
      if (ride.group.visible) ride.update(clock, dt);
    }
    for (const game of this.games.values()) {
      const { x, z } = game.group.position;
      const d = Math.hypot(eye.x - FAIR.x - x, eye.z - FAIR.z - z);
      game.group.visible = d < 45;
      if (d < 30 && this.playing !== game.id) game.idle(clock % 10000);
    }
  }
  /** Set everything as it was at a moment, for a photograph; the next frame puts it back. */
  relive(clock: number, camera: THREE.Camera, night: number) {
    lamps.value = night;
    bulbTime.value = clock % 1000;
    this.group.visible = this.near.visible = true;
    for (const cell of this.fine) cell.mesh.visible = true;
    this.pools.set(night);
    this.dance.group.visible = true;
    this.dance.update(clock);
    for (const ride of this.rides.values()) {
      ride.group.visible = true;
      ride.update(clock, 0);
    }
    this.crowd.still(clock, camera.position);
  }
  static inside(p: Position2D, margin = 0) {
    return inFair(p, margin);
  }
}
const ahead = new THREE.Vector3();
