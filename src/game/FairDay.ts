import * as THREE from 'three';
import {
  FAIR,
  GAMES,
  PHOTO_PEOPLE,
  PHOTO_POSES,
  PRIZES,
  RIDES,
  ROCKET_PRICE,
  SPARKLER_PRICE,
  STALL,
  FOODS,
  fairAt,
  foodById,
  gameById,
  inFair,
  parsePhoto,
  prizeById,
  stallFront,
  ticketsFor,
  type FairPose,
  type Photo,
  type PhotoPerson,
  type PhotoPose,
} from '../../shared/fair.js';
import type { Appearance } from '../core/Appearance.js';
import { countdown, dollars } from '../core/format.js';
import type { Input } from '../core/Input.js';
import type { Avatar } from '../entities/Avatar.js';
import type { Character } from '../entities/Character.js';
import { element, percent, setStyle, setText } from '../ui/dom.js';
import type { City } from '../world/City.js';
import { eat, handTo, holdOn, level } from '../world/fair/FairCrowd.js';
import type { FairSound } from '../world/fair/FairSound.js';
import type { Fairground } from '../world/fair/Fairground.js';
import type { Game, Hand } from '../world/fair/Games.js';
import { PHOTO_BOOTH, PHOTO_FRAME, PRIZE_STALL, ROCKET_STALL } from '../world/fair/Grounds.js';
import { Kit } from '../world/fair/Kit.js';
import {
  CASTLE,
  DODGEM_COLORS,
  FLOOR,
  HELTER,
  SWINGS,
  WELL,
  dodgemCar,
  helterAt,
  onWall,
  wallBike,
} from '../world/fair/MoreRides.js';
import { strike } from '../world/fair/Photos.js';
import type { Ride } from '../world/fair/Ride.js';
import { handheld, type Held } from '../world/fair/Treats.js';
import type { Prompt } from './Heists.js';

export interface FairWorld {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly character: Character;
  readonly input: Input;
  readonly city: City;
  readonly fair: Fairground;
  readonly sound: FairSound;
  /** The world's clock (s), and the hour of its day. */
  readonly clock: number;
  readonly hour: number;
  readonly cash: number;
  readonly firstPerson: boolean;
  /** Standing, with nothing else going on. */
  readonly onFoot: boolean;
  readonly wanted: boolean;
  readonly name: string;
  spend(amount: number): boolean;
  earn(amount: number, reason: string): void;
  toast(text: string): void;
  banner(title: string, detail: string, good: boolean): void;
  /** A stallholder speaks. */
  say(who: string, seed: number, text: string, at: THREE.Vector3): void;
  shake(amount: number): void;
  /** Other players near enough to be in a picture. */
  others(): { position: THREE.Vector3; angle: number; appearance: Appearance }[];
  /** A picture was taken, a rocket let off: tell everyone. */
  share(
    what: { photo: Omit<Photo, 'id' | 'by'> } | { rocket: { x: number; z: number; seed: number } },
  ): void;
  save(): void;
}
/** What of the fair a player keeps: tickets, and what they carry. */
export interface Pocket {
  tickets: number;
  prize: string | null;
}

type Body = { x: number; y: number; z: number; vx: number; vz: number; vy: number; angle: number };
type Mode =
  /** A ticket in hand, waiting for the ride to stop. */
  | { kind: 'queue'; ride: Ride }
  | { kind: 'seat'; ride: Ride; seat: number; round: number; went: boolean }
  | { kind: 'slide'; t: number; u: number; v: number; clock: number }
  | {
      kind: 'wall';
      angle: number;
      height: number;
      v: number;
      left: number;
      tips: number;
      fell: number;
    }
  | { kind: 'dodgem'; car: Body; left: number; bumps: number; wait: number }
  | { kind: 'bounce'; body: Body; left: number; best: number; press: number; streak: number }
  | { kind: 'swing'; angle: number; v: number; best: number }
  | { kind: 'leap'; body: Body; from: THREE.Vector3 }
  | { kind: 'game'; game: Game; fee: number; done: number }
  | { kind: 'choose'; what: 'prize' | 'rocket'; pick: number }
  | { kind: 'camera'; selfie: boolean; pose: number; wait: number }
  | { kind: 'booth'; left: number; pose: number };

/** How near a stall's front, or a booth, one has to stand, m. */
const NEAR = 1.7;
/** Seconds one bite takes. */
const BITE = 1.9;
const up = new THREE.Vector3(0, 1, 0),
  a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  q = new THREE.Quaternion(),
  euler = new THREE.Euler(0, 0, 0, 'YXZ');

/** Everything a player does at the fair: rides, games, food, prizes, photographs, fireworks. */
export class FairDay {
  private mode: Mode | null = null;
  private yaw = 0;
  private wasDown = false;
  private readonly keys = { across: 0, along: 0, space: false };
  /** What is in the right hand, and how far through it. */
  private carried: string | null = null;
  private bites = 0;
  private chewing = -1;
  private burning = 0;
  private held: Held | null = null;
  private shown = '';
  private readonly grip = new THREE.Group();
  private grippedBy: Avatar | null = null;
  private own: THREE.Group | null = null;
  private bike: THREE.Group | null = null;
  private readonly seatAt = new THREE.Object3D();
  private readonly ray = new THREE.Raycaster();
  /** Set when the shutter goes: the frame just drawn is the picture. */
  private snap: { photo: Omit<Photo, 'id' | 'by'> } | null = null;
  private printTimer = 0;
  private visited = false;
  private readonly calls = new Map<number, number>();
  /** Which photograph id comes next, playing alone. */
  private serial = Date.now();
  constructor(
    private readonly world: FairWorld,
    readonly pocket: Pocket,
  ) {}

  // ----- what others need to know -----------------------------------------------------------

  /** On a ride, at a game or behind the camera: the usual controls rest. */
  get busy() {
    return !!this.mode && this.mode.kind !== 'queue';
  }
  /** Nobody fights at the fair, unless they brought the police with them. */
  get peaceful() {
    return (
      inFair(this.world.character.position, 3) &&
      !this.world.wanted &&
      !this.world.character.vitals.dead
    );
  }
  /** At a counter, where Escape steps away instead of pausing. */
  get choosing() {
    return (
      this.mode?.kind === 'choose' || this.mode?.kind === 'game' || this.mode?.kind === 'camera'
    );
  }
  get pose(): FairPose | null {
    const pose: FairPose = {};
    const { mode } = this;
    if (mode?.kind === 'seat') {
      pose.ride = mode.ride.id;
      pose.seat = mode.seat;
    } else if (mode?.kind === 'slide') pose.ride = 'slide';
    else if (mode?.kind === 'wall' || mode?.kind === 'dodgem' || mode?.kind === 'swing') {
      const { mesh } = this.world.character;
      euler.setFromQuaternion(mesh.quaternion, 'YXZ');
      pose.ride = mode.kind === 'wall' ? 'wall' : mode.kind === 'dodgem' ? 'dodgems' : 'swings';
      pose.pitch = euler.x;
      pose.roll = euler.z;
      if (mode.kind === 'swing') pose.seat = 1;
    }
    const carry = this.carried ?? this.pocket.prize;
    if (carry) {
      pose.carry = carry;
      if (this.carried) pose.bite = this.bites;
    }
    return pose.ride || pose.carry ? pose : null;
  }
  private get at() {
    const { position } = this.world.character;
    return { x: position.x - FAIR.x, z: position.z - FAIR.z };
  }
  private near(spot: { x: number; z: number }, within = NEAR) {
    const { x, z } = this.at;
    return Math.hypot(spot.x - x, spot.z - z) < within;
  }
  private place(x: number, y: number, z: number, target = new THREE.Vector3()) {
    return target.set(FAIR.x + x, FAIR.elevation + y, FAIR.z + z);
  }

  // ----- walking up to things -----------------------------------------------------------------

  /** The ride, game, stall or counter in front of the player. */
  private find() {
    const { world } = this;
    // Nobody sells to someone the police are after, or hides them on a ride.
    if (!world.onFoot || world.wanted || this.mode || !inFair(world.character.position, 0))
      return null;
    for (const ride of RIDES)
      if (this.near(ride.booth, ride.id === 'swings' ? 3 : 2.4)) return { ride };
    for (let i = 0; i < 10; i++) {
      if (this.near(stallFront(i, 1), 2)) return { food: FOODS[i]! };
      if (this.near(stallFront(i, -1), 2)) return { game: GAMES[i]!, index: i };
    }
    if (this.near({ x: PRIZE_STALL.x, z: PRIZE_STALL.z + 3.2 }, 2.6))
      return { prizes: true as const };
    if (this.near({ x: ROCKET_STALL.x, z: ROCKET_STALL.z + 3.2 }, 2.6))
      return { rockets: true as const };
    if (this.near({ x: PHOTO_BOOTH.x, z: PHOTO_BOOTH.z - 1.6 }, 2)) return { booth: true as const };
    return null;
  }
  prompt(): Prompt | null {
    const { mode, world } = this;
    if (mode?.kind === 'queue') {
      const { time } = mode.ride;
      return {
        key: 'E',
        text: `${mode.ride.info.name} · next ride in ${countdown(time.left)} · stay close, or E for your money back`,
      };
    }
    if (mode) return null;
    const found = this.find();
    if (!found) {
      const { x, z } = this.at;
      if (
        world.onFoot &&
        Math.abs(x - PHOTO_FRAME.x) < 11 &&
        z < PHOTO_FRAME.z &&
        z > PHOTO_FRAME.z - 6
      ) {
        const photo = world.fair.wall?.whose(x, 1.9);
        if (photo) return { text: `Photo by ${photo.by} · press K to take your own` };
      }
      return null;
    }
    if (found.ride) {
      const { name, price, tag } = found.ride;
      return { key: 'E', text: `${name} · ${price ? dollars(price) : 'free'} · ${tag}` };
    }
    if (found.food) return { key: 'E', text: `${found.food.name} · ${dollars(found.food.price)}` };
    if (found.game)
      return {
        key: 'E',
        text: `${gameTitle(found.game.name)} · ${found.game.bet ? 'place a bet' : dollars(found.game.price)} · ${found.game.tag}`,
      };
    if (found.prizes)
      return { key: 'E', text: `Swap your tickets for a prize · you have ${this.pocket.tickets}` };
    if (found.rockets)
      return {
        key: 'E',
        text: `Rockets ${dollars(ROCKET_PRICE)} · sparklers ${dollars(SPARKLER_PRICE)}`,
      };
    return { key: 'E', text: 'Photo booth · three, two, one, smile' };
  }
  /** E: true when the fair had a use for it. */
  interact() {
    const { mode, world } = this;
    if (mode) {
      if (mode.kind === 'queue') {
        world.earn(mode.ride.info.price, 'Ticket handed back');
        this.mode = null;
      } else if (mode.kind === 'choose') this.choose();
      else this.dismiss();
      return true;
    }
    const found = this.find();
    if (!found) return false;
    if (found.ride) this.board(world.fair.ride(found.ride.id));
    else if (found.food) this.buy(found.food.id);
    else if (found.game) this.start(found.game.id);
    else if (found.prizes) this.open({ kind: 'choose', what: 'prize', pick: 0 });
    else if (found.rockets) this.open({ kind: 'choose', what: 'rocket', pick: 0 });
    else this.open({ kind: 'booth', left: 4, pose: PHOTO_POSES.indexOf('peace') });
    return true;
  }
  /** K: the camera out, and away again. */
  photograph() {
    const { mode, world } = this;
    if (mode?.kind === 'camera') return this.leave();
    if (mode || !world.onFoot) return;
    if (!inFair(world.character.position, 8)) {
      world.toast(
        'The camera is for the Solstice Mela, south of the city. They hang your pictures there.',
      );
      return;
    }
    this.open({ kind: 'camera', selfie: false, pose: 2, wait: 0.3 });
  }
  /** Any other key while something is going on; true when it was the fair's. */
  action(action: string) {
    const { mode } = this;
    if (!mode) {
      // R puts down what is in the hand.
      if (action === 'reload' && (this.carried || this.pocket.prize)) {
        if (this.carried) this.carried = null;
        else {
          this.pocket.prize = null;
          this.world.save();
        }
        this.world.toast('Given to a child who wanted it more');
        return true;
      }
      return false;
    }
    if (mode.kind === 'queue') return false;
    if (action === 'camera' && mode.kind !== 'camera' && mode.kind !== 'game') return false;
    if (mode.kind === 'camera' || mode.kind === 'booth') {
      if (action === 'grab' && mode.kind === 'camera') mode.selfie = !mode.selfie;
      if (action === 'emote') mode.pose = (mode.pose + 1) % PHOTO_POSES.length;
    }
    return true;
  }
  private open(mode: Mode) {
    this.mode = mode;
    const { character, input, sound } = this.world;
    character.emote = null;
    character.speed = 0;
    character.melee.reset();
    this.yaw = character.angle;
    input.orbit = 0;
    input.pitch = 0.05;
    input.clear();
    this.fresh = true;
    this.wasDown = true;
    sound.play('click', character.position, 0.6);
  }
  /** Off, out, away from: back on one's feet. */
  private leave(spot?: { x: number; z: number }) {
    const { mode, world } = this;
    if (!mode) return;
    const { character, fair } = world;
    this.mode = null;
    fair.playing = null;
    fair.swings.mine = null;
    if (this.own) this.own.visible = false;
    if (this.bike) this.bike.visible = false;
    let to = spot;
    if (mode.kind === 'seat') {
      if (mode.ride.time.loading && !mode.went)
        world.earn(mode.ride.info.price, 'Ticket handed back');
      to ??= mode.ride.info.booth;
    } else if (mode.kind === 'slide') to ??= rideSpot('slide');
    else if (mode.kind === 'wall') {
      to ??= rideSpot('wall');
      if (mode.tips) world.earn(mode.tips, 'Notes from the gallery');
    } else if (mode.kind === 'dodgem') to ??= rideSpot('dodgems');
    else if (mode.kind === 'bounce') to ??= rideSpot('castle');
    else if (mode.kind === 'swing') to ??= rideSpot('swings');
    else if (mode.kind === 'game') mode.game.end();
    if (to) {
      const at = fairAt(to.x, to.z);
      character.position.set(at.x, world.city.groundAt(at.x, at.z, FAIR.elevation) + 0.3, at.z);
    }
    character.avatar?.root.position.set(0, -0.28, 0);
    character.avatar?.root.rotation.set(0, 0, 0);
    character.mesh.rotation.set(0, character.angle, 0);
    character.mesh.visible = true;
    character.verticalSpeed = 0;
    world.input.orbit = 0;
    this.yaw = character.angle;
    world.camera.fov = 60;
    this.onLeave?.(character.angle);
    this.panel(null);
  }
  /** Told where the player faces as the usual camera takes over. */
  onLeave: ((angle: number) => void) | null = null;
  /** Dead, arrested, moved elsewhere: drop everything. */
  cancel() {
    if (this.mode?.kind === 'queue') this.mode = null;
    else if (this.mode) {
      const { x, z } = this.at;
      this.leave({ x, z });
    }
  }

  // ----- getting on -----------------------------------------------------------------------------

  private board(ride: Ride) {
    const { world } = this;
    const { price, name } = ride.info;
    if (price && !world.spend(price)) {
      world.toast(`${name} costs ${dollars(price)}.`);
      return;
    }
    if (price) world.sound.play('ticket', world.character.position);
    if (ride.info.load !== undefined) {
      this.mode = { kind: 'queue', ride };
      this.takeSeat(ride);
      return;
    }
    if (ride.id === 'slide') this.open({ kind: 'slide', t: 0, u: 0, v: 0.9, clock: 0 });
    else if (ride.id === 'wall') {
      this.bike ??= this.make((kit) => wallBike(kit, 0xf0b429));
      this.open({ kind: 'wall', angle: 1.2, height: 0, v: 0, left: 60, tips: 0, fell: 0 });
      this.hint(
        'W throttle · A climb · D come down · Space let go of the bars, if you dare · E stop',
      );
    } else if (ride.id === 'dodgems') {
      this.own ??= this.make((kit) => {
        dodgemCar(kit, DODGEM_COLORS[0]);
      });
      this.open({
        kind: 'dodgem',
        car: { x: 0, y: FLOOR.y, z: -FLOOR.halfZ + 1.4, vx: 0, vz: 0, vy: 0, angle: Math.PI },
        left: 90,
        bumps: 0,
        wait: 0,
      });
      this.hint('W S drive · A D steer · hit everybody · E stop');
    } else if (ride.id === 'castle') {
      this.open({
        kind: 'bounce',
        body: { x: 0, y: CASTLE.floor, z: 1.5, vx: 0, vz: 0, vy: 3, angle: 0 },
        left: 60,
        best: 0,
        press: 0,
        streak: 0,
      });
      this.hint('Press Space just as you land to go higher · W A S D move · E get off');
    } else {
      this.open({ kind: 'swing', angle: 0.12, v: 0, best: 0 });
      this.hint('W as you swing forward, S as you swing back · Space to jump off · E stop');
    }
  }
  private make(build: (kit: Kit) => void) {
    const group = new THREE.Group();
    const kit = new Kit();
    build(kit);
    kit.build(group, { name: 'Own ride' });
    this.world.fair.group.add(group);
    return group;
  }
  /** Sit down, if it is standing still and there is time to. */
  private takeSeat(ride: Ride) {
    const { time } = ride;
    if (!time.loading || time.left < 1.4 || this.mode?.kind !== 'queue') return;
    const taken = new Set(this.taken(ride.id));
    const seat = ride
      .boarding(time.round)
      .find((s) => !taken.has(s) && ride.passenger(s, time.round) === null);
    if (seat === undefined) return;
    this.open({ kind: 'seat', ride, seat, round: time.round, went: false });
    if (ride.id === 'cups')
      this.hint('A D turn the wheel to spin your cup · mouse to look · C view');
    else this.hint('Mouse to look around · C first person · Space hands up · E get off');
  }
  /** Seats other players have on a ride. */
  taken: (ride: string) => number[] = () => [];

  // ----- food, prizes and rockets ------------------------------------------------------------------

  private buy(id: string) {
    const { world } = this;
    const food = foodById(id)!;
    if (!world.spend(food.price)) {
      world.toast(`${food.name} costs ${dollars(food.price)}.`);
      return;
    }
    this.carried = id;
    this.bites = 0;
    this.chewing = -1;
    const index = FOODS.indexOf(food);
    const at = this.place(STALL.first + index * STALL.step, 1.5, STALL.row);
    world.sound.play('ticket', at, 0.6);
    world.say(food.stall, index * 0.37, food.line, at);
    world.toast(`${food.name} · click to ${food.drink ? 'sip' : 'take a bite'}`);
  }
  private choose() {
    const { mode, world, pocket } = this;
    if (mode?.kind !== 'choose') return;
    if (mode.what === 'prize') {
      const prize = PRIZES[mode.pick]!;
      if (pocket.tickets < prize.tickets) {
        world.toast(`${prize.name} takes ${prize.tickets} tickets. The games give them.`);
        world.sound.play('aww', world.character.position, 0.4);
        return;
      }
      pocket.tickets -= prize.tickets;
      pocket.prize = prize.id;
      this.carried = null;
      this.chewing = -1;
      world.save();
      world.sound.play('cheer', world.character.position, 0.7);
      world.banner(prize.name.toUpperCase(), 'Yours to carry round. R gives it away', true);
      this.leave();
      return;
    }
    const rocket = mode.pick === 0;
    if (!world.spend(rocket ? ROCKET_PRICE : SPARKLER_PRICE)) {
      world.toast('Not enough cash for that.');
      return;
    }
    if (rocket) {
      const { x, z } = world.character.position;
      const seed = Math.floor(Math.random() * 1e6);
      world.fair.fireworks.launch(x, FAIR.elevation, z + 6, seed);
      world.share({ rocket: { x, z: z + 6, seed } });
      world.sound.play('cheer', world.character.position, 0.4);
    } else {
      this.carried = 'sparkler';
      this.burning = 50;
      this.leave();
    }
  }
  /** Left click with food in hand. */
  private bite() {
    if (this.chewing >= 0) return;
    if (this.carried && foodById(this.carried)) this.chewing = 0;
  }
  private eating(dt: number) {
    if (this.burning > 0 && this.carried === 'sparkler') {
      this.burning -= dt;
      if (this.burning <= 0) this.carried = null;
    }
    if (this.chewing < 0) return;
    const { character, sound, toast } = this.world;
    const food = this.carried ? foodById(this.carried) : null;
    if (!food) {
      this.chewing = -1;
      return;
    }
    const was = this.chewing;
    this.chewing += dt;
    if (was < BITE * 0.5 && this.chewing >= BITE * 0.5) {
      this.bites++;
      sound.play(food.drink ? 'sip' : 'bite', character.position, 0.8);
      const { vitals } = character;
      vitals.stamina = Math.min(100, vitals.stamina + food.energy);
      if (vitals.stamina >= 25) vitals.exhausted = false;
    }
    if (this.chewing >= BITE) {
      this.chewing = -1;
      if (this.bites >= food.bites) {
        this.carried = null;
        toast(food.drink ? 'Down to the leaves. That was good' : 'All gone. Lick your fingers');
      }
    }
  }

  // ----- games ----------------------------------------------------------------------------------------

  private start(id: (typeof GAMES)[number]['id']) {
    const { world } = this;
    const info = gameById(id)!;
    if (info.price && !world.spend(info.price)) {
      world.toast(`${gameTitle(info.name)} costs ${dollars(info.price)}.`);
      return;
    }
    const game = world.fair.games.get(id)!;
    const index = GAMES.indexOf(info);
    const front = stallFront(index, -1);
    const { character } = world;
    const at = fairAt(front.x, front.z + (id === 'striker' || id === 'hoops' ? 0.6 : 0));
    character.position.set(at.x, FAIR.elevation + 0.35, at.z);
    character.angle = 0;
    game.begin(Math.random);
    world.fair.playing = id;
    this.open({ kind: 'game', game, fee: info.price, done: 0 });
    input0(world.input);
  }
  private play(mode: Extract<Mode, { kind: 'game' }>, dt: number) {
    const { world } = this;
    const { game } = mode;
    const { input, camera, character } = world;
    if (game.over !== null) {
      mode.done += dt;
      if (mode.done < 0.9) return;
      const tickets = ticketsFor(game.over);
      this.pocket.tickets += tickets;
      world.save();
      world.sound.play(game.over >= 0.5 ? 'cheer' : 'ticket', character.position);
      world.banner(
        game.over >= 0.999
          ? 'PERFECT!'
          : game.over >= 0.5
            ? 'WELL PLAYED'
            : 'BETTER LUCK NEXT TIME',
        `${tickets} ${tickets === 1 ? 'ticket' : 'tickets'} · you have ${this.pocket.tickets} · E at the stall to play again`,
        game.over >= 0.25,
      );
      this.leave();
      return;
    }
    game.group.updateWorldMatrix(true, false);
    this.ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    const ray = this.ray.ray.clone().applyMatrix4(game.group.matrixWorld.clone().invert());
    const down = input.firing;
    const noise = game.group.localToWorld(new THREE.Vector3(0, 1.3, 0));
    const hand: Hand = {
      ray,
      pressed: down && !this.wasDown,
      held: down,
      released: !down && this.wasDown,
      across: this.keys.across,
      along: this.keys.along,
      random: Math.random,
      sound: (what, volume) => world.sound.play(what, noise, volume),
      stake: (amount) => world.spend(amount),
      payout: (amount, what) => world.earn(amount, what),
    };
    game.play(dt, hand);
  }

  // ----- every step ------------------------------------------------------------------------------------

  private readKeys() {
    const { input } = this.world;
    const across = Number(input.has('KeyD', 'ArrowRight')) - Number(input.has('KeyA', 'ArrowLeft'));
    const along = Number(input.has('KeyW', 'ArrowUp')) - Number(input.has('KeyS', 'ArrowDown'));
    this.keys.across = across !== this.lastAcross ? across : 0;
    this.keys.along = along !== this.lastAlong ? along : 0;
    const space = input.has('Space');
    this.keys.space = space && !this.lastSpace;
    [this.lastAcross, this.lastAlong, this.lastSpace] = [across, along, space];
  }
  private lastAcross = 0;
  private lastAlong = 0;
  private lastSpace = false;

  /** The simulation's step, on a ride or off it. */
  update(dt: number) {
    const { world } = this;
    const { input, character } = world;
    this.readKeys();
    this.eating(dt);
    this.barkers(dt);
    const { mode } = this;
    if (mode?.kind === 'queue') {
      if (!this.near(mode.ride.info.booth, 12)) {
        world.earn(mode.ride.info.price, 'You walked off · ticket handed back');
        this.mode = null;
      } else if (world.onFoot) this.takeSeat(mode.ride);
    }
    if (!mode && world.onFoot && this.peaceful) {
      if (input.firing && !this.wasDown) this.bite();
      if (!this.visited) {
        this.visited = true;
        world.banner(
          'SOLSTICE MELA',
          'Rides, games, food and fireworks · K takes a photograph',
          true,
        );
      }
    }
    if (mode) this.run(mode, dt);
    this.wasDown = input.firing;
    void character;
  }
  private run(mode: Mode, dt: number) {
    const { input, sound, character } = this.world;
    switch (mode.kind) {
      case 'game':
        this.play(mode, dt);
        break;
      case 'choose': {
        const n = mode.what === 'prize' ? PRIZES.length : 2;
        if (this.keys.across) {
          mode.pick = (mode.pick + this.keys.across + n) % n;
          sound.play('click', character.position, 0.4);
        }
        if (input.firing && !this.wasDown) this.choose();
        break;
      }
      case 'seat': {
        const { ride } = mode;
        const { round, loading, at } = ride.time;
        if (!loading) mode.went = true;
        if (ride.id === 'cups' && !loading) {
          const cup = Math.floor(mode.seat / 4);
          this.twist += (input.steer * 5 - this.twist) * Math.min(1, dt * 1.2);
          this.world.fair.cups.wind[cup]! += this.twist * dt;
        }
        // Round again to where one got on.
        if (mode.went && loading && round > mode.round && at > 0.6) {
          this.leave();
          this.world.toast(
            ['Again!', 'The ground is still moving', 'Legs like jelly', 'Worth every rupee'][
              round % 4
            ]!,
          );
        }
        break;
      }
      case 'slide': {
        mode.t += dt;
        if (mode.t < 2.6) break;
        mode.clock += dt;
        // Lean in to go faster, sit up to brake.
        mode.v += (1 + input.throttle * 0.55 - mode.v) * dt * 1.4;
        mode.u += (mode.v * dt * 1.25) / HELTER.seconds;
        if (mode.u >= 1) {
          const { clock } = mode;
          this.leave();
          this.world.banner('WHEEEE', `Down in ${clock.toFixed(1)} seconds`, true);
        }
        break;
      }
      case 'wall':
        this.rideWall(mode, dt);
        break;
      case 'dodgem':
        this.drive(mode, dt);
        break;
      case 'bounce':
        this.bounce(mode, dt);
        break;
      case 'swing':
        this.pump(mode, dt);
        break;
      case 'leap': {
        const { body } = mode;
        body.vy -= 9.8 * dt;
        body.x += body.vx * dt;
        body.z += body.vz * dt;
        body.y += body.vy * dt;
        if (body.y <= 0) {
          const far = Math.hypot(body.x - mode.from.x, body.z - mode.from.z);
          this.leave({ x: body.x, z: body.z });
          sound.play('thud', character.position);
          this.world.toast(
            `Jumped ${far.toFixed(1)} m${far > 5 ? '. The children are impressed' : ''}`,
          );
        }
        break;
      }
      case 'camera':
        mode.wait = Math.max(0, mode.wait - dt);
        if (input.firing && !this.wasDown && !mode.wait) {
          mode.wait = 1.4;
          this.shoot(mode.selfie, PHOTO_POSES[mode.pose]!);
        }
        break;
      case 'booth': {
        const was = Math.ceil(mode.left);
        mode.left -= dt;
        if (Math.ceil(mode.left) !== was && mode.left > 0) sound.play('click', character.position);
        if (mode.left <= 0 && was > 0) this.shoot(true, PHOTO_POSES[mode.pose]!);
        if (mode.left < -1.2) this.leave();
        break;
      }
    }
  }
  /** Just sat down: the camera takes its side of the ride. */
  private fresh = false;
  private twist = 0;
  private rideWall(mode: Extract<Mode, { kind: 'wall' }>, dt: number) {
    const { input, sound, character, shake } = this.world;
    mode.left -= dt;
    if (mode.fell > 0) {
      mode.fell += dt;
      mode.height = Math.max(0, mode.height - dt * 7);
      mode.v *= Math.exp(-dt * 3);
      if (mode.fell > 1.8) {
        this.leave();
        this.world.banner('OFF THE WALL', 'Keep the throttle open up there', false);
      }
      return;
    }
    const gas = input.throttle;
    mode.v = Math.max(0, mode.v + (gas > 0 ? 5.4 : gas < 0 ? -9 : -2.2) * dt - mode.v * 0.13 * dt);
    mode.angle += (mode.v / WELL.r) * dt;
    // Below this the wall lets go of it.
    const holds = mode.v > 8.2;
    if (mode.height > 0.02 || (holds && input.steer > 0)) {
      mode.height += (holds ? input.steer * 1.5 : -3.6) * dt;
      if (!holds && mode.height > 1.1) {
        mode.fell = 0.01;
        shake(0.7);
        sound.play('bump', character.position);
        sound.play('aww', character.position);
        return;
      }
    }
    mode.height = THREE.MathUtils.clamp(mode.height, 0, WELL.height - 1);
    const bold = input.has('Space') && mode.height > 1.5;
    // Notes held out over the edge, for whoever comes high enough to take them.
    this.cheer += dt * (mode.height > 2.6 ? 1 : 0) * (bold ? 2.4 : 1);
    if (this.cheer > 4) {
      this.cheer = 0;
      if (mode.tips < 40) mode.tips += 2;
      sound.play('cheer', character.position, 0.7);
    }
    if (mode.left <= 0) {
      this.leave();
      this.world.banner('MAUT KA KUAN', 'A minute on the wall. They want your autograph', true);
    }
  }
  private cheer = 0;
  private drive(mode: Extract<Mode, { kind: 'dodgem' }>, dt: number) {
    const { input, fair, sound, character, shake } = this.world;
    const { car } = mode;
    mode.left -= dt;
    mode.wait -= dt;
    const speed = -(car.vx * Math.sin(car.angle) + car.vz * Math.cos(car.angle));
    car.angle += input.steer * dt * 2.5 * THREE.MathUtils.clamp(speed / 1.6, -1, 1);
    const push = input.throttle * (input.throttle > 0 ? 6.5 : 4.5);
    const ax = -Math.sin(car.angle),
      az = -Math.cos(car.angle);
    // Rolls ahead freely, slides sideways a little.
    const along = speed + push * dt - speed * 1.35 * dt;
    const across = car.vx * az - car.vz * ax;
    const slip = across * Math.exp(-dt * 5);
    car.vx = ax * along + az * slip;
    car.vz = az * along - ax * slip;
    car.x += car.vx * dt;
    car.z += car.vz * dt;
    const bang = (force: number) => {
      if (mode.wait > 0 || force < 0.7) return;
      mode.wait = 0.35;
      sound.play('bump', character.position, Math.min(1, force / 4));
      shake(Math.min(0.45, force * 0.1));
    };
    for (const [axis, half] of [
      ['x', FLOOR.halfX - 0.95],
      ['z', FLOOR.halfZ - 0.95],
    ] as const) {
      const v = axis === 'x' ? 'vx' : 'vz';
      if (Math.abs(car[axis]) > half) {
        bang(Math.abs(car[v]));
        car[axis] = Math.sign(car[axis]) * half;
        car[v] *= -0.5;
      }
    }
    fair.dodgems.cars.forEach((other, i) => {
      const dx = other.position.x - car.x,
        dz = other.position.z - car.z,
        d = Math.hypot(dx, dz) || 0.01;
      if (d > 1.7) return;
      const nx = dx / d,
        nz = dz / d;
      const closing = car.vx * nx + car.vz * nz;
      const pushed = fair.dodgems.pushed[i]!;
      if (closing > 0.6 && mode.wait <= 0) {
        mode.bumps++;
        bang(closing + 1);
      }
      const kick = Math.max(0.4, closing);
      pushed.x += nx * kick * 0.55 + nx * (1.7 - d);
      pushed.z += nz * kick * 0.55 + nz * (1.7 - d);
      pushed.spin += (nx * car.vz - nz * car.vx) * 0.12;
      car.x -= nx * (1.7 - d) * 0.6;
      car.z -= nz * (1.7 - d) * 0.6;
      car.vx -= nx * Math.max(0, closing) * 1.4;
      car.vz -= nz * Math.max(0, closing) * 1.4;
    });
    if (mode.left <= 0) {
      const { bumps } = mode;
      this.leave();
      this.world.banner(
        'TIME',
        `${bumps} good ${bumps === 1 ? 'bump' : 'bumps'}${bumps > 14 ? '. Menace' : ''}`,
        true,
      );
    }
  }
  private bounce(mode: Extract<Mode, { kind: 'bounce' }>, dt: number) {
    const { input, sound, character } = this.world;
    const { body } = mode;
    mode.left -= dt;
    mode.press = this.keys.space ? 0.16 : Math.max(0, mode.press - dt);
    const view = this.view;
    const ahead = input.throttle,
      side = -input.steer;
    body.vx += ((-Math.sin(view) * ahead + Math.cos(view) * side) * 2.3 - body.vx) * dt * 2.4;
    body.vz += ((-Math.cos(view) * ahead - Math.sin(view) * side) * 2.3 - body.vz) * dt * 2.4;
    if (Math.hypot(body.vx, body.vz) > 0.4) body.angle = Math.atan2(-body.vx, -body.vz);
    const half = CASTLE.half - 0.95;
    body.x = THREE.MathUtils.clamp(body.x + body.vx * dt, -half, half);
    body.z = THREE.MathUtils.clamp(body.z + body.vz * dt, -half, half);
    body.vy -= 9.8 * dt;
    body.y += body.vy * dt;
    mode.best = Math.max(mode.best, body.y - CASTLE.floor);
    if (body.y < CASTLE.floor && body.vy < 0) {
      body.y = CASTLE.floor;
      const timed = mode.press > 0;
      mode.streak = timed ? mode.streak + 1 : 0;
      body.vy = timed ? Math.min(9.4, -body.vy * 0.98 + 1.15) : Math.max(2.6, -body.vy * 0.72);
      sound.play('boing', character.position, timed ? 1 : 0.5);
    }
    if (mode.left <= 0) {
      const { best } = mode;
      this.leave();
      this.world.banner('SHOES ON', `Your best bounce: ${best.toFixed(1)} m`, true);
    }
  }
  private pump(mode: Extract<Mode, { kind: 'swing' }>, dt: number) {
    const { input, fair } = this.world;
    // Leaning with the swing puts a little into it, against it takes the same out. Forward is −z: a negative turn about x.
    const lean = -input.throttle;
    const length = SWINGS.chain;
    mode.v += (-(9.8 / length) * Math.sin(mode.angle) - mode.v * 0.07 + lean * 0.85) * dt;
    mode.angle += mode.v * dt;
    if (Math.abs(mode.angle) > 1.25) {
      mode.angle = Math.sign(mode.angle) * 1.25;
      mode.v = 0;
    }
    mode.best = Math.max(mode.best, Math.abs(mode.angle));
    fair.swings.mine = { index: 1, angle: mode.angle };
    if (this.keys.space) {
      const board = fair.swings.boards[1]!;
      const { x, z } = fair.swings.info;
      const speed = -mode.v * length;
      const body: Body = {
        x: x + board.position.x,
        z: z + Math.sin(mode.angle) * -length,
        y: Math.max(0.3, SWINGS.top - Math.cos(mode.angle) * length - 0.35),
        vx: 0,
        vz: -speed * Math.cos(mode.angle),
        vy: Math.max(0.6, Math.abs(speed * Math.sin(mode.angle)) + 0.8),
        angle: 0,
      };
      this.mode = { kind: 'leap', body, from: new THREE.Vector3(body.x, 0, body.z) };
      fair.swings.mine = null;
    }
  }
  /** Sellers call out as one walks by, each now and then. */
  private barkers(dt: number) {
    const { world } = this;
    if (!world.onFoot || this.mode || !this.peaceful) return;
    this.callWait -= dt;
    if (this.callWait > 0) return;
    this.callWait = 1;
    const { x, z } = this.at;
    if (Math.abs(z) > 9 || x > -20) return;
    const i = Math.round((x - STALL.first) / STALL.step);
    const side = z > 0 ? 1 : -1;
    const key = i * 2 + (side > 0 ? 1 : 0);
    if (i < 0 || i > 9 || world.clock - (this.calls.get(key) ?? -999) < 90) return;
    this.calls.set(key, world.clock);
    this.callWait = 11;
    const at = this.place(STALL.first + i * STALL.step, 1.5, side * STALL.row);
    world.say(
      side > 0 ? FOODS[i]!.stall : GAMES[i]!.name,
      i * 0.29 + side * 0.11,
      CALLS[side > 0 ? 'food' : 'game'][i]!,
      at,
    );
  }
  private callWait = 3;

  // ----- photographs --------------------------------------------------------------------------------------

  /** Everyone in front of the lens, near enough to know. */
  private inShot(own: PhotoPose | null): PhotoPerson[] {
    const { character, camera } = this.world;
    const people: PhotoPerson[] = [];
    const add = (
      p: THREE.Vector3,
      angle: number,
      look: Appearance,
      pose: PhotoPose,
      carry?: string | null,
    ) => {
      const { body, complexion, hair, hairColor, beard, outfit } = look;
      people.push({
        x: p.x,
        y: p.y - 0.28,
        z: p.z,
        angle: Math.atan2(Math.sin(angle), Math.cos(angle)),
        pose,
        look: { body, complexion, hair, hairColor, beard, outfit },
        ...(carry ? { carry } : {}),
      });
    };
    if (own)
      add(
        character.position,
        character.angle,
        character.appearance,
        own,
        this.carried ?? this.pocket.prize,
      );
    for (const other of this.world.others()) {
      if (people.length >= PHOTO_PEOPLE) break;
      const d = other.position.distanceTo(camera.position);
      if (d > 14) continue;
      b.copy(other.position)
        .setY(other.position.y + 1)
        .project(camera);
      if (b.z < 1 && Math.abs(b.x) < 0.9 && Math.abs(b.y) < 1)
        add(other.position, other.angle, other.appearance, 'stand');
    }
    return people;
  }
  private shoot(self: boolean, pose: PhotoPose) {
    const { camera, clock, hour, sound, character } = this.world;
    euler.setFromQuaternion(camera.quaternion, 'YXZ');
    const photo = parsePhoto({
      clock,
      hour,
      eye: camera.position.toArray(),
      yaw: euler.y,
      pitch: euler.x,
      fov: camera.fov,
      people: this.inShot(self ? pose : null),
    });
    sound.play('shutter', character.position);
    const flash = element('fair-flash');
    flash.classList.remove('go');
    void flash.offsetWidth;
    flash.classList.add('go');
    if (photo) this.snap = { photo };
    else this.world.toast('Too far from the fair for them to print it.');
  }
  /** Just after a frame is drawn: if the shutter went, that frame is the picture. */
  drawn() {
    if (!this.snap) return;
    const { photo } = this.snap;
    this.snap = null;
    const { world } = this;
    const { wall } = world.fair;
    if (wall) {
      const print: Photo = { ...photo, id: ++this.serial, by: world.name };
      wall.camera.position.copy(world.camera.position);
      wall.camera.quaternion.copy(world.camera.quaternion);
      wall.camera.fov = world.camera.fov;
      wall.camera.updateProjectionMatrix();
      wall.camera.updateMatrixWorld();
      wall.add(print);
      wall.expose(print.id);
    }
    // And the instant print, in the corner of the screen.
    const canvas = element<HTMLCanvasElement>('fair-print-image');
    const g = canvas.getContext('2d')!;
    const from = world.canvas;
    const h = from.height,
      w = Math.min(from.width, (h * 4) / 3);
    g.drawImage(from, (from.width - w) / 2, 0, w, h, 0, 0, canvas.width, canvas.height);
    setText(element('fair-print-by'), `${world.name}, Solstice Mela`);
    element('fair-print').classList.remove('hidden');
    this.printTimer = 5;
    world.share({ photo });
    world.toast('Your picture is up on the photo wall, by the east walk');
  }

  // ----- what it all looks like -----------------------------------------------------------------------------

  /** Which way the eyes look over the ground just now. */
  private get view() {
    return this.yaw + this.world.input.orbit;
  }
  /** Set the player's body on their ride and the camera on them. After the rides have moved. */
  present(dt: number) {
    this.printTimer -= dt;
    if (this.printTimer <= 0) element('fair-print').classList.add('hidden');
    const { mode, world } = this;
    const { character } = world;
    const { avatar } = character;
    if (avatar) this.handle(avatar);
    if (!mode || mode.kind === 'queue') {
      if (avatar && this.held && world.onFoot && !character.vitals.dead) {
        avatar.root.updateWorldMatrix(true, false);
        if (this.chewing >= 0) eat(avatar, (this.chewing / BITE) * 2.8);
        else handTo(avatar, 'r', 0.24, 1.1, -0.34);
        level(this.grip, character.angle);
      }
      this.panel(null);
      return;
    }
    if (!avatar) return;
    this.bodyOf(mode, avatar, dt);
    this.lens(mode, dt);
    this.panel(mode);
  }
  private handle(avatar: Avatar) {
    if (this.grippedBy !== avatar) {
      avatar.hold('r', this.grip);
      this.grippedBy = avatar;
    }
    const carry = this.carried ?? this.pocket.prize;
    const what = carry ? `${carry}/${this.carried ? this.bites : 0}` : '';
    if (what !== this.shown) {
      this.shown = what;
      this.grip.clear();
      this.held = carry ? handheld(carry, this.carried ? this.bites : 0) : null;
      if (this.held) this.grip.add(this.held.group);
    }
    this.held?.update?.(this.world.clock % 1000);
    const { mode } = this;
    this.grip.visible = !mode || ['queue', 'camera', 'booth'].includes(mode.kind);
  }
  /** Put the whole figure at a seat: `character.position` follows, for the camera and the net. */
  private sit(anchor: THREE.Object3D) {
    const { character } = this.world;
    anchor.updateWorldMatrix(true, false);
    anchor.matrixWorld.decompose(a, q, b);
    character.mesh.quaternion.copy(q);
    character.position.copy(a).add(b.set(0, 0.28, 0).applyQuaternion(q));
    character.mesh.updateMatrixWorld(true);
    euler.setFromQuaternion(q, 'YXZ');
    character.angle = euler.y;
  }
  private bodyOf(mode: Mode, avatar: Avatar, dt: number) {
    const { character, input, fair, clock } = this.world;
    character.mesh.visible = true;
    const { mesh, position } = character;
    const stand = () => {
      mesh.rotation.set(0, character.angle, 0);
      mesh.updateMatrixWorld(true);
    };
    const at = this.seatAt;
    switch (mode.kind) {
      case 'seat': {
        this.sit(mode.ride.seats[mode.seat]!);
        avatar.seat('passenger', dt);
        holdOn(avatar, mode.ride.hold, input.has('Space') ? 1 : 0, clock, true);
        break;
      }
      case 'slide': {
        const { x, z } = fair.ride('slide').info;
        if (mode.t < 2.6) {
          // Up the stairs inside, and out at the top.
          this.place(
            x,
            (HELTER.height + 0.5) * Math.min(1, mode.t / 2.2),
            z - (mode.t > 2.2 ? 1.5 : 0),
            position,
          );
          position.y += 0.28;
          character.angle = 0;
          stand();
          avatar.pose(clock * 9, 2.2, false, 0, false, dt);
          break;
        }
        character.angle = helterAt(mode.u, a);
        this.place(x + a.x, a.y - 0.1, z + a.z, position);
        mesh.rotation.set(-0.12, character.angle, 0);
        mesh.updateMatrixWorld(true);
        avatar.pose(0, 0, false, 0, false, dt, { clip: 'Sitting_Idle_Loop' });
        for (const side of ['l', 'r'] as const) avatar.turn(`calf_${side}`, 1.1);
        avatar.root.updateWorldMatrix(true, false);
        for (const side of ['l', 'r'] as const)
          handTo(avatar, side, 0.38, input.throttle > 0 ? 0.75 : 1.5, -0.25);
        break;
      }
      case 'wall': {
        const bike = this.bike!;
        const { x, z } = fair.well.info;
        bike.visible = true;
        const lean = THREE.MathUtils.smoothstep(mode.height, 0, 1);
        onWall(bike, mode.angle, mode.height, lean);
        if (mode.fell) bike.rotateZ(Math.min(1.3, mode.fell * 3));
        bike.position.x += x;
        bike.position.z += z;
        at.position.set(0, 0.36, 0.36);
        bike.add(at);
        this.sit(at);
        avatar.seat('passenger', dt);
        holdOn(avatar, 'wheel', input.has('Space') && mode.height > 1.5 ? 1 : 0, clock, true);
        if (input.has('Space') && mode.height > 1.5)
          for (const side of ['l', 'r'] as const) handTo(avatar, side, 0.62, 1.34, -0.1);
        break;
      }
      case 'dodgem': {
        const own = this.own!;
        const { x, z } = fair.dodgems.info;
        own.visible = true;
        own.position.set(x + mode.car.x, mode.car.y, z + mode.car.z);
        own.rotation.set(0, mode.car.angle, 0);
        at.position.set(0, 0.2, 0.28);
        own.add(at);
        this.sit(at);
        avatar.seat('passenger', dt);
        holdOn(avatar, 'wheel', 0, clock, true);
        break;
      }
      case 'bounce': {
        const { x, z } = fair.ride('castle').info;
        const { body } = mode;
        this.place(x + body.x, body.y - 0.15, z + body.z, position);
        position.y += 0.28;
        character.angle = body.angle;
        stand();
        // Four good ones in a row and the next is a somersault.
        if (mode.streak >= 4 && body.y > CASTLE.floor + 0.3) {
          const u = 1 - (body.vy + 9) / 18;
          mesh.rotation.set(-u * Math.PI * 2, character.angle, 0, 'YXZ');
          position.y += Math.sin(Math.min(1, Math.max(0, u)) * Math.PI) * 0.6;
          mesh.updateMatrixWorld(true);
        }
        avatar.pose(0, 0, false, 0, body.y > CASTLE.floor + 0.15, dt, { clip: 'Idle_Loop' });
        avatar.root.updateWorldMatrix(true, false);
        for (const side of ['l', 'r'] as const)
          handTo(avatar, side, 0.5, 1.25 + (body.vy > 0 ? 0.4 : 0), -0.1);
        break;
      }
      case 'swing': {
        const board = fair.swings.boards[1]!;
        board.rotation.x = mode.angle;
        this.sit(fair.swings.seats[1]!);
        avatar.seat('passenger', dt);
        // Legs out going forward, tucked under coming back.
        for (const side of ['l', 'r'] as const) avatar.turn(`calf_${side}`, input.throttle * 0.6);
        holdOn(avatar, 'chains', 0, clock, false);
        break;
      }
      case 'leap': {
        const { body } = mode;
        this.place(body.x, body.y, body.z, position);
        position.y += 0.28;
        character.angle = 0;
        stand();
        avatar.pose(0, 0, false, 0, true, dt, { clip: 'Jump_Loop' });
        break;
      }
      case 'camera':
      case 'booth': {
        if (mode.kind === 'booth') {
          this.place(PHOTO_BOOTH.x, 0.33, PHOTO_BOOTH.z - 0.1, position);
          character.angle = 0;
        } else character.angle = mode.selfie ? this.view + Math.PI : this.view;
        stand();
        strike(
          avatar,
          mode.kind === 'camera' && !mode.selfie ? 'stand' : PHOTO_POSES[mode.pose]!,
          clock,
          dt,
        );
        if (this.held) {
          if (PHOTO_POSES[mode.pose] !== 'cheer' && PHOTO_POSES[mode.pose] !== 'wave')
            handTo(avatar, 'r', 0.24, 1.15, -0.34);
          level(this.grip, character.angle);
        }
        break;
      }
      default:
        stand();
        avatar.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop' });
    }
  }
  private lens(mode: Mode, dt: number) {
    const { camera, input, character, firstPerson, city } = this.world;
    const aim = (fov: number) => {
      if (Math.abs(camera.fov - fov) < 0.01) return;
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 7);
      camera.updateProjectionMatrix();
    };
    let inside = false;
    if (mode.kind === 'game') {
      const { game } = mode;
      input.orbit = THREE.MathUtils.clamp(input.orbit, -game.swing.x, game.swing.x);
      input.pitch = THREE.MathUtils.clamp(input.pitch, -game.swing.y, game.swing.y);
      game.group.updateWorldMatrix(true, false);
      game.group.localToWorld(a.copy(game.eye));
      game.group.localToWorld(b.copy(game.look));
      camera.position.copy(a);
      b.sub(a);
      camera.rotation.set(
        Math.atan2(b.y, Math.hypot(b.x, b.z)) - input.pitch,
        Math.atan2(-b.x, -b.z) + input.orbit,
        0,
        'YXZ',
      );
      aim(game.fov);
      // Out of the picture altogether, except where the player stands well back.
      inside = true;
      character.mesh.visible = false;
    } else if (mode.kind === 'choose') {
      const stall = mode.what === 'prize' ? PRIZE_STALL : ROCKET_STALL;
      this.place(stall.x, 1.75, stall.z + 3.1, camera.position);
      camera.lookAt(this.place(stall.x, 1.35, stall.z - 1, b));
      character.mesh.visible = false;
      aim(56);
    } else if (mode.kind === 'booth') {
      this.place(PHOTO_BOOTH.x, 1.55, PHOTO_BOOTH.z - 2.5, camera.position);
      camera.lookAt(this.place(PHOTO_BOOTH.x, 1.42, PHOTO_BOOTH.z, b));
      aim(48);
    } else if (mode.kind === 'camera') {
      const { view } = this;
      if (mode.selfie) {
        // At arm's length and a little above, looking back at oneself.
        const pitch = THREE.MathUtils.clamp(input.pitch, -0.25, 0.45);
        camera.position.set(
          character.position.x + Math.sin(view) * 1.15,
          character.position.y + 1.42 + pitch * 0.8,
          character.position.z + Math.cos(view) * 1.15,
        );
        // The one holding it stands to one side, so the fair is in the picture too.
        b.set(
          character.position.x + Math.cos(view) * 0.3,
          character.position.y + 1.27,
          character.position.z - Math.sin(view) * 0.3,
        );
        camera.lookAt(b);
        aim(58);
      } else {
        inside = true;
        character.mesh.visible = false;
        camera.position.set(
          character.position.x,
          character.position.y + 1.34,
          character.position.z,
        );
        camera.rotation.set(-input.pitch, view, 0, 'YXZ');
        aim(input.aiming ? 22 : 50);
      }
    } else if (firstPerson && mode.kind !== 'bounce' && mode.kind !== 'leap') {
      inside = true;
      // From the rider's own eyes, tipping with the seat.
      const { mesh } = character;
      character.setFirstPerson(true);
      a.set(0, 1.0, -0.08).applyQuaternion(mesh.quaternion);
      if (!character.avatar?.headPosition(camera.position))
        camera.position.copy(character.position).add(a);
      camera.position
        .addScaledVector(b.set(0, 0, -1).applyQuaternion(mesh.quaternion), 0.14)
        .addScaledVector(b.set(0, 1, 0).applyQuaternion(mesh.quaternion), 0.08);
      euler.set(-input.pitch, input.orbit, 0, 'YXZ');
      camera.quaternion.copy(mesh.quaternion).multiply(q.setFromEuler(euler));
      aim(68);
    } else {
      const ride = mode.kind === 'seat' ? mode.ride : null;
      const { back, up: rise } =
        ride?.view ??
        (mode.kind === 'wall'
          ? { back: 3.4, up: 0.9 }
          : mode.kind === 'dodgem'
            ? { back: 4.6, up: 1.5 }
            : { back: 5.2, up: 1.3 });
      // Things that go somewhere are followed from behind; the rest are looked at.
      const follow =
        mode.kind === 'dodgem' ||
        mode.kind === 'slide' ||
        ride?.id === 'coaster' ||
        mode.kind === 'wall';
      if (follow) {
        const turn = Math.atan2(
          Math.sin(character.angle - this.yaw),
          Math.cos(character.angle - this.yaw),
        );
        this.yaw += turn * Math.min(1, dt * (mode.kind === 'wall' ? 7 : 4.5));
      }
      if (this.fresh && ride) {
        // The tower's riders face out, so they are seen from the front, a little to one side.
        this.yaw = character.angle + (ride.id === 'tower' ? Math.PI + 0.5 : 0);
        this.fresh = false;
      }
      const { view } = this;
      const pitch = THREE.MathUtils.clamp(input.pitch + 0.12, -0.7, 1.2);
      b.copy(character.position).addScaledVector(up, 0.75);
      a.set(Math.sin(view) * Math.cos(pitch), Math.sin(pitch), Math.cos(view) * Math.cos(pitch));
      camera.position
        .copy(b)
        .addScaledVector(a, back)
        .addScaledVector(up, rise * 0.4);
      if (mode.kind === 'wall') {
        // Stay inside the well with them.
        const { x, z } = this.world.fair.well.info;
        const cx = camera.position.x - FAIR.x - x,
          cz = camera.position.z - FAIR.z - z,
          r = Math.hypot(cx, cz);
        if (r > WELL.r - 0.9) {
          camera.position.x -= cx * (1 - (WELL.r - 0.9) / r);
          camera.position.z -= cz * (1 - (WELL.r - 0.9) / r);
        }
      }
      const floor =
        city.groundAt(camera.position.x, camera.position.z, FAIR.elevation + 0.5) + 0.35;
      camera.position.y = Math.max(camera.position.y, floor);
      camera.lookAt(b);
      aim(ride?.id === 'coaster' ? 60 + Math.min(14, this.world.fair.naga.speed * 0.8) : 60);
      if (ride && ride.thrill > 0.55) this.world.shake(ride.thrill * dt * 0.9);
    }
    if (!inside) character.setFirstPerson(false);
    camera.updateMatrixWorld();
  }

  // ----- the panel --------------------------------------------------------------------------------------------

  private hinted = '';
  private hint(text: string) {
    this.hinted = text;
  }
  private panel(mode: Mode | null) {
    const root = element('fair');
    const lens = mode?.kind === 'camera' || mode?.kind === 'booth';
    element('fair-lens').classList.toggle('hidden', !lens);
    const food = this.carried ? foodById(this.carried) : null;
    const pocket = element('fair-pocket');
    const here = inFair(this.world.character.position, 20);
    pocket.classList.toggle('hidden', !here);
    if (here) {
      const carry =
        this.carried === 'sparkler'
          ? 'Sparkler'
          : food
            ? `${food.name}, ${food.bites - this.bites} left`
            : (prizeById(this.pocket.prize ?? '')?.name ?? '');
      setText(
        pocket,
        `${this.pocket.tickets} ${this.pocket.tickets === 1 ? 'TICKET' : 'TICKETS'}${carry ? ` · ${carry}` : ''}`,
      );
    }
    if (!mode || mode.kind === 'queue') {
      root.classList.add('hidden');
      this.hinted = '';
      return;
    }
    root.classList.remove('hidden');
    let title = '',
      score = '',
      left = '',
      hint = this.hinted,
      power: number | null = null;
    switch (mode.kind) {
      case 'game': {
        const status = mode.game.status;
        title = gameById(mode.game.id)!.name;
        ({ score, left, power } = status);
        hint = `${status.hint} · E leave`;
        break;
      }
      case 'choose': {
        const list =
          mode.what === 'prize'
            ? PRIZES.map((p) => `${p.name} · ${p.tickets} tickets`)
            : [`Rocket · ${dollars(ROCKET_PRICE)}`, `Sparkler · ${dollars(SPARKLER_PRICE)}`];
        title = mode.what === 'prize' ? 'PRIZES' : 'FIREWORKS';
        score = `‹ ${list[mode.pick]} ›`;
        left = mode.what === 'prize' ? `You have ${this.pocket.tickets}` : '';
        hint = 'A D look along the shelf · click to take it · Escape or X to step away';
        break;
      }
      case 'seat': {
        const { info, time } = mode.ride;
        title = info.name.toUpperCase();
        const { loading } = time;
        score = loading
          ? 'Hold tight'
          : mode.ride.id === 'coaster'
            ? `${Math.round(this.world.fair.naga.speed * 3.6)} km/h`
            : `${Math.max(0, this.world.character.position.y - FAIR.elevation - 0.7).toFixed(0)} m up`;
        left = loading ? `Starts in ${countdown(time.left)}` : countdown(time.left);
        break;
      }
      case 'slide':
        title = 'HELTER SKELTER';
        score = mode.t < 2.6 ? 'Up the stairs' : `${mode.clock.toFixed(1)} s`;
        hint = 'W lean back and go faster · S brake';
        break;
      case 'wall':
        title = 'MAUT KA KUAN';
        score = `${Math.round(mode.v * 3.6)} km/h · ${mode.height.toFixed(1)} m up${mode.tips ? ` · ${dollars(mode.tips)} in notes` : ''}`;
        left = countdown(mode.left);
        power = Math.min(1, mode.v / 13);
        break;
      case 'dodgem':
        title = 'DODGEM PALACE';
        score = `${mode.bumps} ${mode.bumps === 1 ? 'bump' : 'bumps'}`;
        left = countdown(mode.left);
        break;
      case 'bounce':
        title = 'BOUNCY CASTLE';
        score = `Best ${mode.best.toFixed(1)} m${mode.streak >= 4 ? ' · SOMERSAULT' : ''}`;
        left = countdown(mode.left);
        break;
      case 'swing':
      case 'leap':
        title = 'PARK SWINGS';
        score =
          mode.kind === 'swing' ? `${Math.round((mode.best * 180) / Math.PI)}° best` : 'Wheee';
        break;
      case 'camera':
        title = mode.selfie ? 'SELFIE' : 'CAMERA';
        score = mode.selfie ? `Pose: ${PHOTO_POSES[mode.pose]}` : '';
        hint = `Click to take it · F ${mode.selfie ? 'turn the camera round' : 'selfie'} · ${mode.selfie ? 'G change pose' : 'right click zoom'} · K put it away`;
        break;
      case 'booth':
        title = 'PHOTO BOOTH';
        score = mode.left > 0 ? `${Math.ceil(mode.left)}` : 'Smile!';
        hint = `G change pose: ${PHOTO_POSES[mode.pose]}`;
        break;
    }
    setText(element('fair-title'), title);
    setText(element('fair-score'), score);
    setText(element('fair-left'), left);
    setText(element('fair-hint'), hint);
    const bar = element('fair-power');
    bar.classList.toggle('hidden', power === null);
    if (power !== null)
      setStyle(bar.firstElementChild as HTMLElement, 'width', percent(power * 100));
  }
  /** Step away from whatever it is, by Escape or X: true if there was something. */
  dismiss() {
    if (!this.busy) return false;
    if (this.mode?.kind === 'game' && this.mode.game.rolling)
      this.world.toast('Your money is on the table. Wait for it.');
    else this.leave();
    return true;
  }
  get diagnostics() {
    return {
      mode: this.mode?.kind ?? null,
      tickets: this.pocket.tickets,
      carry: this.carried ?? this.pocket.prize,
      bites: this.bites,
      photos: this.world.fair.wall?.photos.length ?? 0,
    };
  }
}
const rideSpot = (id: string) => RIDES.find((ride) => ride.id === id)!.booth;
const gameTitle = (name: string) => name[0] + name.slice(1).toLowerCase();
const input0 = (input: Input) => {
  input.orbit = 0;
  input.pitch = 0;
};
/** What the sellers shout at whoever walks by, from the gate to the fountain. */
export const CALLS = {
  food: [
    'Barfi! Pistachio, cashew, coconut! Your dentist need never know!',
    'Jalebi, jalebi, hot from the pan!',
    'Momo! Steamed, fried or drowned in soup!',
    'Chatpate! It bites and you say thank you!',
    'Pani puri! Seven for you, because you look hungry!',
    'Sel roti, round like the moon and twice as sweet!',
    'Candy floss! Bigger than your head!',
    'Popcorn! You hear that? That is freshness!',
    'Kulfi! Cold as the mountain!',
    'Chiya, garam chiya! Sit, sit, the rides can wait!',
  ],
  game: [
    'Every balloon a winner! Step up, sharpshooter!',
    'Ring the bottle, win the bear! My mother can do it!',
    'Five balls, ten cans, no excuses!',
    'Thirty seconds of glory! Who has the arm?',
    'Ring the bell and I will call you sir! Or madam! Or boss!',
    'The mice are laughing at you, friend!',
    'Hook a duck, hook a duck! Every duck a prize!',
    'Round and round she goes! Five times your money!',
    'Langur burja! Jhanda, burja, place your bets!',
    'They are at the gate! Last Again pays thirteen to one!',
  ],
} as const;
