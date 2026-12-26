import { EMOTES, type Emote } from './Emotes.js';
import * as THREE from 'three';
import { weaponModel, releaseWeapon } from './WeaponModel.js';
import { Avatar } from './Avatar.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { normalizeAppearance, DEFAULT_APPEARANCE, type Appearance } from '../core/Appearance.js';
import { Vitals } from '../game/Vitals.js';
import { Arsenal, BOW, FISTS, WEAPONS, firearm, slings } from '../game/Weapons.js';
import { MOVES, Melee, meleeWeapon, type MeleeMove, movePose } from '../game/Melee.js';
import type { DamageKind, DamageSource } from '../game/Vitals.js';
import { handsOn, stepUp, taskClip, type Task } from '../game/HandsOn.js';
import { damp, angleDelta } from '../core/math.js';
import { hangBody, Parachute } from './Parachute.js';
import { FREEFALL, ROOM, Skydive } from './Skydive.js';
import { Tumble, placeBody, spillOut, thrownByCar, type TumblePose } from './Tumble.js';
import { sceneClip } from '../../shared/protocol.js';
import type { City } from '../world/City.js';
import type { Input } from '../core/Input.js';
import type { ClimbPose, DivePose, ScenePose } from '../../shared/protocol.js';

const skin = new THREE.MeshStandardMaterial({ color: 0xc99d7c, roughness: 0.9 });
const shirt = new THREE.MeshStandardMaterial({ color: 0xc3e5cd, roughness: 0.85 });
const pants = new THREE.MeshStandardMaterial({ color: 0x273d4b, roughness: 0.85 });
const hair = new THREE.MeshStandardMaterial({ color: 0x24272a });
const shoe = new THREE.MeshStandardMaterial({ color: 0xe0e5dc });

/** Seconds it takes to put a sword on the back, or take it off. */
const SLING = 0.62;
/** A dead player lies this long, then takes this long to dissolve (s). */
export const REST = 3.4,
  DISSOLVE = 2.4;
/** Flat out on foot (m/s). */
const SPRINT = 12;
/**
 * On foot (m/s): the ordinary pace is a run at 65% of a sprint; slower with a gun up, behind
 * a raised guard, or with somebody by the collar.
 */
export const PACE = {
  walk: SPRINT * 0.65,
  sprint: SPRINT,
  aiming: 3.4,
  guard: 3.2,
  clinch: 1.5,
} as const;

/** Lightweight articulated character, shared design with the ambient crowd. */
export class Character {
  readonly mesh = new THREE.Group();
  readonly position = this.mesh.position;
  readonly placeholder = new THREE.Group();
  avatar: Avatar | null = null;
  appearance: Appearance = { ...DEFAULT_APPEARANCE };
  readonly limbs: THREE.Group[] = [];
  readonly vitals = new Vitals();
  readonly arsenal = new Arsenal();
  /** Blade and fist fighting: combos, the guard, the dodge roll, flinches. */
  readonly melee = new Melee();
  /** This frame's melee events: WHOOSH as a blow swings through, STRIKE as it lands. */
  meleeEvents = 0;
  /** The move whose events these are (a queued follow-up may already have replaced it). */
  meleeMove: MeleeMove | null = null;
  /** A blow met the guard: with a sword or bare arms, and whether the guard gave way. */
  onBlock: ((sword: boolean, broken: boolean) => void) | null = null;
  /** A blow got through (for the camera's jolt). */
  onBlow: ((amount: number) => void) | null = null;
  /** What they are working at with both hands, set anew each step by the mission. */
  task: Task | null = null;
  private labour = 0;
  /** Seconds since leaping off the ground; null when not in a leap. */
  private leap: number | null = null;
  /** Seconds since a hard landing. */
  private landed = 99;
  readonly weaponMesh = new THREE.Group();
  private weaponSlot = -1;
  private assets: ReferenceAssets | null = null;
  /** What is on their back, out of the hands: a sword's or the bow's slot. */
  back: number | null = null;
  private readonly backMesh = new THREE.Group();
  private backShown = -1;
  /** Reaching over the shoulder to put it there or take it: seconds in, and which. */
  private slinging: { time: number; to: 'back' | 'hand' } | null = null;
  /** How far the bow is drawn, 0 to 1, and whether an arrow is on the string. */
  draw = 0;
  /** Running flat out: Shift held, with breath left. */
  sprinting = false;
  /** Somebody held by the collar slows them down (see Grapple). */
  grappling = false;
  aiming = false;
  recoil = 0;
  private readonly muzzle = new THREE.Vector3();
  attackPose = 0;
  grounded = true;
  angle = 0;
  speed = 0;
  verticalSpeed = 0;
  /** Impact speed of the most recent hard landing, 0 when the last landing was soft. */
  lastLanding = 0;
  phase = 0;
  /** A looping emote while standing still; moving cancels it. */
  emote: Emote | null = null;
  /** Up a tree, as the climb holds the body; null on the ground. */
  climbing: (ClimbPose & { phase: number }) | null = null;
  /** Knocked off their feet (or rolling out of a moving car); null while standing. */
  tumble: Tumble | null = null;
  /** A thrown body met the ground (its speed), for the sound and the dust. */
  onLanded: ((speed: number) => void) | null = null;
  /** A scripted move, such as getting into a car: a clip held at a time. */
  acting: ScenePose | null = null;
  /** Sideways speed carried through the air, such as a push off a tree trunk. */
  readonly drift = new THREE.Vector3();
  constructor(scene: THREE.Scene) {
    const part = (
      geometry: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      parent: THREE.Object3D = this.placeholder,
    ) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    part(new THREE.CapsuleGeometry(0.23, 0.42, 3, 8), shirt, 0, 1.18, 0);
    part(new THREE.SphereGeometry(0.17, 10, 8), skin, 0, 1.72, 0);
    part(
      new THREE.SphereGeometry(0.178, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
      hair,
      0,
      1.77,
      0.015,
    );
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.13, 0.88, 0);
      this.placeholder.add(leg);
      part(new THREE.CapsuleGeometry(0.095, 0.55, 2, 6), pants, 0, -0.34, 0, leg);
      part(new THREE.BoxGeometry(0.18, 0.12, 0.31), shoe, 0, -0.72, -0.05, leg);
      this.limbs.push(leg);
      const arm = new THREE.Group();
      arm.position.set(side * 0.28, 1.39, 0);
      this.placeholder.add(arm);
      part(new THREE.CapsuleGeometry(0.075, 0.4, 2, 6), shirt, 0, -0.23, 0, arm);
      part(new THREE.SphereGeometry(0.075, 6, 6), skin, 0, -0.49, 0, arm);
      this.limbs.push(arm);
    }
    this.mesh.add(this.placeholder, this.weaponMesh);
    this.equip(0);
    scene.add(this.mesh);
    this.mesh.visible = false;
    this.vitals.shield = (amount, kind, from) => this.shield(amount, kind, from);
    this.vitals.onHurt = (amount, kind) => {
      if ((kind === 'melee' || kind === 'attack') && amount >= 8)
        this.melee.stagger(Math.random() < 0.5 ? 'Hit_Chest' : 'Hit_Head');
      if (kind !== 'fall') this.onBlow?.(amount);
    };
  }
  /**
   * How much of a blow gets through. A dodge roll slips blades and blasts; a raised guard
   * turns a blade or a fist that comes from ahead, at a cost in stamina, and gives way
   * when the stamina runs out.
   */
  private shield(amount: number, kind: DamageKind, from?: DamageSource) {
    const melee = this.melee;
    if (from) {
      const dx = this.position.x - from.x,
        dz = this.position.z - from.z,
        length = Math.hypot(dx, dz) || 1;
      this.lastBlow = { x: dx / length, z: dz / length };
    }
    if (melee.evading && (kind === 'melee' || kind === 'explosion')) return 0;
    if (kind !== 'melee' || !melee.guarding || melee.busy) return amount;
    if (from) {
      const toward = Math.atan2(-(from.x - this.position.x), -(from.z - this.position.z));
      if (Math.abs(angleDelta(this.angle, toward)) > 1.4) return amount;
    }
    const sword = this.arsenal.weapon.kind === 'sword';
    // The guard went up to meet it: nothing gets through, and they are left open.
    if (melee.parrying && from && !from.kick) {
      melee.parried();
      this.onParry?.(from, sword);
      return 0;
    }
    const stopped = amount * (sword ? 0.85 : 0.55);
    const cost = stopped * (from?.kick ? 2.6 : 0.8);
    if (this.vitals.stamina < cost) {
      this.vitals.stamina = 0;
      melee.guarding = false;
      melee.broken = 1.2;
      this.onBlock?.(sword, true);
      return amount * 0.7;
    }
    this.vitals.stamina -= cost;
    melee.ready = 3;
    this.onBlock?.(sword, false);
    return amount - stopped;
  }
  /**
   * Struck by a car at `speed`, moving along (dx, dz): thrown as anyone else would be.
   * Returns false when already off their feet, so one car strikes once.
   */
  struck(speed: number, dx: number, dz: number) {
    if (this.tumble && this.tumble.time < 0.9) return false;
    this.fall(thrownByCar(speed, dx, dz, false));
    return true;
  }
  /**
   * Out of a moving car's door: they roll over sideways, away from it, and get up beside
   * where they let go. The car goes on without them. It costs a twentieth of their health,
   * up to a tenth at top speed.
   */
  bail(heading: number, side: 1 | -1, speed: number) {
    this.angle = heading;
    this.fall(spillOut(heading, side));
    this.vitals.bruise(0.05 + 0.05 * Math.min(1, Math.abs(speed) / 60));
  }
  /** Somebody's throw: over they go, this way (m/s). */
  flung(x: number, z: number) {
    if (this.tumble || this.climbing) return;
    this.fall(thrownByCar(Math.min(9, Math.hypot(x, z)), x, z, this.vitals.dead));
  }
  private fall(tumble: Tumble) {
    this.tumble = tumble;
    this.melee.reset();
    this.aiming = false;
    this.emote = null;
    this.speed = this.verticalSpeed = 0;
    this.acting = null;
    if (this.vitals.dead) tumble.die();
  }
  private readonly thrown: TumblePose = { clip: '', time: 0, pitch: 0 };
  /**
   * Off their feet: the body goes where it was thrown, slides to a stop, and gets up (or,
   * dead, stays down). Runs instead of `update` while it lasts, and while dead.
   */
  tumbleFrame(dt: number, city: City) {
    if (!this.tumble) {
      // Shot or cut down where they stood: they drop the way the last blow pushed them.
      const back = this.lastBlow ?? { x: Math.sin(this.angle), z: Math.cos(this.angle) };
      this.tumble = new Tumble({ vx: back.x * 1.6, vz: back.z * 1.6, dead: true });
    }
    const tumble = this.tumble;
    if (this.vitals.dead) tumble.dead = true;
    else this.vitals.update(dt, false);
    const feet = this.position.y - 0.3 - this.lifted;
    tumble.step(dt, this.position, (body) => city.resolve(body, 0.4, 0, 0, feet));
    this.angle += angleDelta(this.angle, tumble.heading) * Math.min(1, dt * 9);
    if (tumble.landed > 2) this.onLanded?.(tumble.landed);
    const ground = city.groundAt(this.position.x, this.position.z, feet);
    // Thrown off a roof or a bridge, they fall to what is below, no faster than anyone.
    const drop = Math.max(ground, feet - 14 * dt);
    this.lifted = tumble.height;
    this.position.y = drop + 0.3 + this.lifted;
    this.grounded = true;
    this.verticalSpeed = 0;
    this.weaponMesh.visible = false;
    const pose = tumble.pose(this.thrown);
    this.mesh.rotation.set(0, this.angle, 0);
    if (this.avatar) {
      placeBody(this.avatar.root, 0, -0.28, 0, 0, pose.pitch, tumble.fallen, pose.roll);
      this.avatar.pose(0, 0, false, 0, false, dt, {
        move: { clip: pose.clip, time: pose.time, body: true },
      });
    } else this.placeholder.rotation.x = (tumble.fallen * Math.PI) / 2;
    this.acting = {
      clip: sceneClip(pose.clip),
      at: pose.time,
      pitch: pose.pitch,
      ...(pose.roll ? { roll: pose.roll } : {}),
    };
    if (tumble.active) return;
    this.stand(ground);
  }
  /** How far the drawn body is above the ground its feet would be on. */
  private lifted = 0;
  /** Which way the last blow was going, for falling the right way. */
  lastBlow: { x: number; z: number } | null = null;
  /** Back on their feet, wherever they are (up again, or at the hospital). */
  stand(ground = this.position.y - 0.3 - this.lifted) {
    this.tumble = null;
    this.dive = null;
    this.parachute?.dispose();
    this.parachute = null;
    this.acting = null;
    this.lastBlow = null;
    this.position.y = ground + 0.3;
    this.lifted = 0;
    this.placeholder.rotation.x = 0;
    this.avatar?.root.position.set(0, -0.28, 0);
    this.avatar?.root.rotation.set(0, 0, 0);
  }
  /** Play one moment of a scripted move: the caller has placed the body. */
  act(dt: number, clip: string, time: number, speed = 0) {
    this.vitals.update(dt, false);
    this.aiming = false;
    this.emote = null;
    this.speed = speed;
    this.verticalSpeed = 0;
    this.grounded = true;
    this.phase += speed * dt * 2;
    this.weaponMesh.visible = false;
    this.mesh.rotation.y = this.angle;
    this.acting = speed ? null : { clip: sceneClip(clip), at: time, pitch: 0 };
    this.avatar?.pose(
      this.phase,
      speed,
      false,
      0,
      false,
      dt,
      speed ? {} : { move: { clip, time, body: true } },
    );
  }
  /** Swing, punch or queue the next blow of the combo, with a melee weapon in hand. */
  attack(down = true, dt = 0) {
    const { melee, vitals } = this;
    const weapon = this.arsenal.weapon;
    const pressed = down && !this.pressing;
    this.pressing = down;
    if (vitals.dead || this.tumble || this.dive || !meleeWeapon(weapon)) return;
    let cost: number | null = 0;
    if (!this.grounded) {
      if (pressed) cost = melee.leap(weapon, vitals.stamina);
    } else {
      if (pressed) cost = melee.attack(weapon, vitals.stamina);
      if (!cost) cost = melee.hold(down, dt, weapon, vitals.stamina);
    }
    this.spend(cost);
  }
  private pressing = false;
  private spend(cost: number | null) {
    if (cost) this.vitals.stamina = Math.max(0, this.vitals.stamina - cost);
  }
  /** A kick, whatever is in hand; running or in the air, a flying one. */
  kick() {
    const { melee, vitals } = this;
    if (vitals.dead || this.tumble || this.dive || this.climbing) return;
    const running = this.grounded && this.sprinting && this.speed > 9;
    if (!this.grounded && melee.busy) return;
    const cost = melee.kick(vitals.stamina, running || !this.grounded);
    if (cost && running) {
      this.verticalSpeed = 4.4;
      this.grounded = false;
      this.leap = 0;
    }
    this.spend(cost);
  }
  /** Told when a guard raised in time turns a blow aside, and where it came from. */
  onParry: ((from: DamageSource, sword: boolean) => void) | null = null;
  /** Dive and roll toward where the keys point (or ahead): a moment no blow can touch. */
  dodge(input: Input, cameraAngle: number) {
    if (this.vitals.dead || this.tumble || !this.grounded || this.climbing) return false;
    const side = -input.steer,
      ahead = input.throttle;
    const heading = side || ahead ? cameraAngle + Math.atan2(-side, ahead) : this.angle;
    const cost = this.melee.roll(-Math.sin(heading), -Math.cos(heading), this.vitals.stamina);
    if (!cost) return false;
    this.vitals.stamina = Math.max(0, this.vitals.stamina - cost);
    this.angle = heading;
    this.emote = null;
    return true;
  }
  /** In a fighting stance: guarding, or just after a blow thrown or taken. */
  get stance(): 'sword' | 'fists' | undefined {
    const melee = this.melee;
    if (!meleeWeapon(this.arsenal.weapon) || (!melee.ready && !melee.guarding)) return undefined;
    return this.arsenal.weapon.kind === 'sword' ? 'sword' : 'fists';
  }
  /** What other players need to draw this character. */
  snapshot() {
    const state: {
      x: number;
      y: number;
      z: number;
      angle: number;
      speed: number;
      weapon: number;
      aiming: boolean;
      dead: boolean;
      health: number;
      climb?: ClimbPose;
      dive?: DivePose;
      move?: { name: string; n: number; at: number };
      guard?: boolean;
      ready?: boolean;
      scene?: ScenePose;
      back?: number;
      draw?: number;
    } = {
      x: this.position.x,
      y: this.position.y,
      z: this.position.z,
      angle: this.angle,
      speed: this.speed,
      weapon: this.arsenal.slot,
      aiming: this.aiming,
      dead: this.vitals.dead,
      health: this.vitals.health,
    };
    if (this.dive) {
      const r = (n: number) => Math.round(n * 100) / 100;
      state.dive = { open: r(this.dive.open), pitch: r(this.dive.pitch), roll: r(this.dive.roll) };
    }
    if (this.climbing) {
      const { phase: _phase, ...climb } = this.climbing;
      state.climb = climb;
    }
    if (this.acting)
      state.scene = {
        clip: this.acting.clip,
        at: Math.round(this.acting.at * 100) / 100,
        pitch: Math.round(this.acting.pitch * 100) / 100,
        ...(this.acting.roll ? { roll: Math.round(this.acting.roll * 100) / 100 } : {}),
      };
    const move = this.melee.snapshot(this.arsenal.weapon);
    if (move) state.move = { ...move, at: Math.round(move.at * 100) / 100 };
    if (this.melee.guarding) state.guard = true;
    if (this.stance) state.ready = true;
    if (this.back !== null) state.back = this.back;
    if (this.draw > 0) state.draw = Math.round(this.draw * 20) / 20;
    return state;
  }
  useReference(assets: ReferenceAssets, appearance: Appearance) {
    this.weaponMesh.removeFromParent();
    this.avatar?.dispose();
    this.assets = assets;
    this.appearance = normalizeAppearance(appearance);
    this.avatar = new Avatar(assets, this.appearance);
    this.avatar.root.position.y = -0.28;
    this.mesh.add(this.avatar.root);
    this.placeholder.visible = false;
    this.weaponSlot = -1;
    this.backShown = -1;
    this.equip(this.arsenal.slot);
    this.showBack();
  }
  setAppearance(appearance: Appearance) {
    this.appearance = normalizeAppearance(appearance);
    this.avatar?.setAppearance(this.appearance);
    this.avatar?.mountWeapon(this.weaponMesh, this.arsenal.weapon.kind);
    this.backShown = -1;
    this.showBack();
  }
  /** Seen from its own eyes: the body faces the view and the head parts are hidden. */
  firstPerson = false;
  setFirstPerson(on: boolean) {
    this.firstPerson = on;
    this.avatar?.setFirstPerson(on);
  }
  /** Where the eyes are: just in front of the posed head, so the face stays behind the lens. */
  eye(target: THREE.Vector3) {
    const facingX = -Math.sin(this.angle),
      facingZ = -Math.cos(this.angle);
    if (!this.avatar?.headPosition(target))
      target.set(this.position.x, this.position.y + 1.32, this.position.z);
    return target.set(target.x + facingX * 0.13, target.y + 0.1, target.z + facingZ * 0.13);
  }
  /** Falling a long way, or under a parachute; null otherwise. */
  dive: Skydive | null = null;
  /** The canopy's jolt as it opens, for sound and camera. */
  onCanopy: (() => void) | null = null;
  private parachute: Parachute | null = null;
  /** Space in the air: open the canopy, if there is height left for it. */
  openCanopy() {
    if (!this.dive?.pull()) return false;
    this.onCanopy?.();
    return true;
  }
  private diveFrame(dt: number, input: Input, city: City, view: number) {
    const dive = this.dive!;
    const { position } = this;
    this.acting = null;
    this.aiming = false;
    this.emote = null;
    this.vitals.update(dt, false);
    this.arsenal.update(dt, false);
    const body = { position, angle: this.angle, fall: this.verticalSpeed };
    const alive = !this.vitals.dead;
    dive.step(
      dt,
      body,
      { throttle: alive ? input.throttle : 0, steer: alive ? input.steer : 0 },
      view,
    );
    this.angle = body.angle;
    this.verticalSpeed = body.fall;
    this.speed = 0;
    city.resolve(position, 0.5, 0, 0, position.y - 0.3);
    const ground = city.groundAt(position.x, position.z, position.y - 0.3, 1.2) + 0.3;
    this.weaponMesh.visible = false;
    if (position.y <= ground) {
      this.lastLanding = this.verticalSpeed < -14 ? -this.verticalSpeed : 0;
      if (this.lastLanding) this.vitals.damage((this.lastLanding - 14) * 5.5, 'fall');
      position.y = ground;
      this.verticalSpeed = 0;
      this.drift.set(0, 0, 0);
      this.grounded = true;
      this.landed = 0;
      this.dive = null;
      this.settleCanopy(dt);
      return;
    }
    this.lie(dt, dive);
  }
  /** Which color canopy is theirs. */
  canopy = 1;
  /** Lie, or hang, as the fall has it. */
  private lie(dt: number, dive: Skydive) {
    this.mesh.rotation.y = this.angle;
    if (!this.avatar) return;
    if (dive.open > 0 && !this.parachute) {
      this.parachute = new Parachute(this.canopy);
      this.mesh.add(this.parachute.root);
    }
    hangBody(this.avatar, this.parachute, dive, dive.time, dt);
  }
  /** Back on the ground: upright, the canopy collapsing behind. */
  private settleCanopy(dt: number) {
    const root = this.avatar?.root;
    if (root && !this.dive) {
      root.rotation.set(0, 0, 0);
      root.position.set(0, -0.28, 0);
    }
    if (!this.parachute) return;
    this.parachute.update(dt, 0, 0);
    if (this.parachute.root.visible) return;
    this.parachute.dispose();
    this.parachute = null;
  }
  update(dt: number, input: Input, city: City, cameraAngle: number) {
    if (this.tumble) {
      this.dive = null;
      return this.tumbleFrame(dt, city);
    }
    if (this.parachute && !this.dive) this.settleCanopy(dt);
    if (
      !this.dive &&
      !this.grounded &&
      this.verticalSpeed < FREEFALL &&
      this.position.y - city.groundAt(this.position.x, this.position.z, this.position.y) > ROOM
    ) {
      this.dive = new Skydive(this.drift.x, this.drift.z);
      this.melee.reset();
    }
    if (this.dive) return this.diveFrame(dt, input, city, cameraAngle);
    this.acting = null;
    this.aiming =
      !!input.aiming &&
      !!this.arsenal.weapon.magazine &&
      !this.vitals.dead &&
      !this.arsenal.reloading;
    this.recoil = damp(this.recoil, 0, 12, dt);
    const melee = this.melee;
    const fighting = meleeWeapon(this.arsenal.weapon);
    melee.guarding =
      fighting && !!input.aiming && !this.vitals.dead && !melee.broken && this.grounded;
    const side = -input.steer,
      ahead = input.throttle,
      amount = Math.min(1, Math.hypot(side, ahead));
    // A blow commits the body until it lands; walking off afterwards ends its recovery.
    if (amount > 0) melee.release();
    const committed = melee.busy && !melee.move?.held;
    const winding = melee.charge !== null;
    const sprinting =
      input.boost &&
      !this.grappling &&
      !this.draw &&
      !this.aiming &&
      !committed &&
      !winding &&
      !melee.guarding &&
      amount > 0 &&
      !this.vitals.exhausted &&
      this.vitals.stamina > 0;
    this.sprinting = sprinting;
    // Swinging and guarding leave little breath to recover with.
    this.vitals.update(dt, sprinting, committed || winding || melee.guarding ? 4 : undefined);
    const pace = this.grappling
      ? PACE.clinch
      : this.aiming || this.draw
        ? PACE.aiming
        : melee.guarding || winding
          ? PACE.guard
          : sprinting
            ? PACE.sprint
            : PACE.walk;
    this.speed = damp(this.speed, committed ? 0 : amount * pace, committed ? 14 : 10, dt);
    if (melee.rolling) {
      const { x, z } = melee.rollDirection;
      this.position.x += x * melee.rollSpeed * dt;
      this.position.z += z * melee.rollSpeed * dt;
      this.angle = Math.atan2(-x, -z);
    } else if (committed) {
      // Turn into the blow while winding up, and step in behind it.
      const move = melee.move!;
      if (melee.windingUp) {
        this.angle += angleDelta(this.angle, cameraAngle) * Math.min(1, dt * 10);
        const step = move.lunge * (melee.hitStop ? 0 : 1) * dt;
        this.position.x -= Math.sin(this.angle) * step;
        this.position.z -= Math.cos(this.angle) * step;
      }
    } else if (amount > 0) {
      const desired = cameraAngle + Math.atan2(-side, ahead);
      this.angle += angleDelta(this.angle, desired) * Math.min(1, dt * 12);
      this.position.x -= Math.sin(desired) * this.speed * dt;
      this.position.z -= Math.cos(desired) * this.speed * dt;
    }
    if (!this.grounded) {
      this.position.x += this.drift.x * dt;
      this.position.z += this.drift.z * dt;
    }
    city.resolve(this.position, 0.4, 0, 0, this.position.y - 0.3);
    const wasGrounded = this.grounded;
    this.verticalSpeed -= 19 * dt;
    this.position.y += this.verticalSpeed * dt;
    // Feet sit 0.3 m below the physics origin; floors and stairs count as ground.
    const ground = city.groundAt(this.position.x, this.position.z, this.position.y - 0.3) + 0.3;
    // Stay planted while walking down stairs or slopes instead of hopping between steps.
    const stepDown = wasGrounded && this.verticalSpeed <= 0 && this.position.y - ground < 0.45;
    this.grounded = this.position.y <= ground || stepDown;
    if (this.grounded) {
      if (!wasGrounded && this.verticalSpeed < -9) this.landed = 0;
      this.lastLanding = this.verticalSpeed < -14 ? -this.verticalSpeed : 0;
      // Long falls hurt: roughly 5 m starts to sting, a 25 m roof is close to fatal.
      if (this.lastLanding) this.vitals.damage((this.lastLanding - 14) * 5.5, 'fall');
      this.position.y = ground;
      this.verticalSpeed = 0;
      this.drift.set(0, 0, 0);
    }
    this.landed += dt;
    if (this.grounded) this.leap = null;
    else if (this.leap !== null) this.leap += dt;
    this.attackPose = Math.max(0, this.attackPose - dt);
    if (this.vitals.dead) melee.reset();
    this.meleeMove = melee.move;
    this.meleeEvents = melee.update(dt, this.arsenal.weapon, this.vitals.stamina, (cost) => {
      this.vitals.stamina = Math.max(0, this.vitals.stamina - cost);
    });
    // Guns and the view turn the body to the sight line; a blade turns as it swings.
    const facing =
      this.grappling ||
      (fighting
        ? (melee.guarding || winding) && !committed
        : input.firing || input.has('KeyF') || this.attackPose > 0 || this.draw > 0);
    if ((this.aiming || this.firstPerson || facing) && !melee.rolling) this.angle = cameraAngle;
    const task = this.speed < 1 && this.grounded && !melee.move ? this.task : null;
    let atWork = false;
    if (task) {
      atWork = stepUp(this.position, task, dt, city);
      this.angle += angleDelta(this.angle, task.angle) * Math.min(1, dt * 8);
      this.labour += dt;
    }
    this.mesh.rotation.y = this.angle;
    // A mission lends a weapon, or takes it back: the hand follows.
    if (this.weaponSlot !== this.arsenal.slot) this.equip(this.arsenal.slot);
    this.weaponMesh.visible = !this.vitals.dead && !task;
    this.phase += this.speed * dt * 2;
    this.limbs.forEach((limb, i) => {
      limb.rotation.x =
        Math.sin(this.phase + (i === 0 || i === 3 ? 0 : Math.PI)) *
        Math.min(0.8, this.speed * 0.12);
    });
    const kind = this.arsenal.weapon.kind;
    if (kind !== 'fists' || this.attackPose > 0) this.limbs[3].rotation.x = 1.2;
    if (kind === 'gun' || kind === 'rocket') this.limbs[1].rotation.x = 1.05;
    const move = melee.move;
    const bow = this.arsenal.weapon.kind === 'bow' && !task;
    const gun = firearm(this.arsenal.weapon) && !task;
    const wound = this.arsenal.weapon.kind === 'sword' ? MOVES.raise : MOVES.coil;
    this.avatar?.pose(
      this.phase,
      this.speed,
      gun,
      fighting || bow ? 0 : this.attackPose,
      !this.grounded && !melee.rolling,
      // A landing blow holds still for a moment.
      melee.hitStop ? dt * 0.05 : dt,
      {
        sword: this.arsenal.weapon.kind === 'sword' && !task,
        aiming: gun && (this.aiming || input.firing || input.has('KeyF')),
        pitch: input.pitch - this.recoil,
        reload: gun && this.arsenal.reloading > 0,
        bow: bow
          ? { draw: this.draw, raised: this.aiming || this.draw > 0, nocked: this.nocked }
          : undefined,
        sling: this.slingPose(dt),
        dead: this.vitals.dead,
        clip: task
          ? atWork
            ? taskClip(task)
            : 'Walk_Loop'
          : this.emote && this.speed < 0.15
            ? EMOTES[this.emote]
            : undefined,
        move: move
          ? movePose(move, melee.time)
          : winding
            ? movePose(wound, melee.charge ?? 0)
            : undefined,
        stance: this.stance,
        block: melee.guarding,
        flinch: melee.flinch ?? undefined,
        leap: this.leap ?? undefined,
        landing: this.landed < 0.5 ? this.landed : undefined,
      },
    );
    if (task && atWork && this.avatar) handsOn(this.avatar, task, this.labour);
    if (this.speed > 0.5) this.emote = null;
    if (!this.avatar) this.weaponMesh.position.set(0.3, 1, -0.2);
  }
  /**
   * Up a tree, where the climb has already placed the body: hands on the wood while
   * climbing, and a weapon to hand once sitting on a branch.
   */
  climbFrame(dt: number, input: Input, pose: ClimbPose & { phase: number }) {
    this.climbing = pose;
    this.emote = null;
    this.aiming =
      pose.perch &&
      !!input.aiming &&
      !!this.arsenal.weapon.magazine &&
      !this.vitals.dead &&
      !this.arsenal.reloading;
    this.recoil = damp(this.recoil, 0, 12, dt);
    this.attackPose = Math.max(0, this.attackPose - dt);
    this.weaponMesh.visible = pose.perch && !this.vitals.dead;
    if (pose.perch)
      this.avatar?.perch(dt, {
        armed: firearm(this.arsenal.weapon),
        attack: this.attackPose,
        sword: this.arsenal.weapon.kind === 'sword',
        aiming: this.aiming || input.firing,
        pitch: input.pitch - this.recoil,
        reload: this.arsenal.reloading > 0,
      });
    else if (pose.ladder) this.avatar?.ladder(pose.phase, dt);
    else this.avatar?.climb(pose.phase, dt);
  }
  /** An arrow on the string, ready to draw. */
  get nocked() {
    return this.arsenal.slot === BOW && this.arsenal.ammo[BOW] > 0 && !this.arsenal.reloading;
  }
  /**
   * Hold the button to draw, let go to loose. Returns how hard it was drawn (0 to 1) on the
   * frame the arrow leaves; let go too early, the string is just eased back.
   */
  drawBow(dt: number, down: boolean) {
    const { arsenal } = this;
    arsenal.update(dt, down && !arsenal.ammo[BOW] && !arsenal.reloading);
    if (this.vitals.dead || this.tumble || !this.nocked) {
      this.draw = 0;
      return null;
    }
    if (down) {
      this.emote = null;
      // Heavy to hold: a tired arm cannot bring it all the way back.
      const most = this.vitals.stamina > 5 ? 1 : 0.7;
      this.draw = Math.min(most, this.draw + dt / 0.85);
      this.vitals.stamina = Math.max(0, this.vitals.stamina - 20 * dt);
      return null;
    }
    const drawn = this.draw;
    this.draw = 0;
    if (drawn < 0.25) return null;
    arsenal.ammo[BOW]--;
    // The next one onto the string.
    arsenal.reload();
    return drawn;
  }
  /** B: the sword or bow in hand goes onto the back; again, back into the hand. */
  sling() {
    if (this.vitals.dead || this.tumble || this.dive || this.climbing || this.melee.busy)
      return null;
    if (this.slinging) return null;
    if (slings(this.arsenal.weapon)) {
      this.slinging = { time: 0, to: 'back' };
      return 'back';
    }
    if (this.back === null || !this.arsenal.unlocked(this.back)) return null;
    this.slinging = { time: 0, to: 'hand' };
    return 'hand';
  }
  /** Move the hand over the shoulder; what it holds changes places at the top. */
  private slingPose(dt: number) {
    const { slinging } = this;
    if (!slinging) return undefined;
    const before = slinging.time;
    slinging.time += dt;
    const top = SLING * 0.5;
    if (before < top && slinging.time >= top) {
      if (slinging.to === 'back') {
        const slot = this.arsenal.slot;
        this.equip(FISTS);
        this.back = slings(WEAPONS[slot]) ? slot : null;
      } else if (this.back !== null) this.equip(this.back);
      this.showBack();
    }
    if (slinging.time >= SLING) this.slinging = null;
    return Math.min(1, slinging.time / SLING);
  }
  /** Whatever is slung, on the back where everyone can see it. */
  private showBack() {
    if (this.back !== null && !this.arsenal.unlocked(this.back)) this.back = null;
    const slot = this.back ?? -1;
    if (slot === this.backShown || !this.avatar) return;
    this.backShown = slot;
    releaseWeapon(this.backMesh);
    this.backMesh.removeFromParent();
    if (slot < 0) return;
    this.backMesh.add(weaponModel(WEAPONS[slot], this.assets));
    this.avatar.sling(this.backMesh, WEAPONS[slot].kind);
  }
  equip(slot: number) {
    this.arsenal.equip(slot);
    // In the hand it is no longer on the back.
    if (this.back === this.arsenal.slot) this.back = null;
    this.showBack();
    if (this.weaponSlot === this.arsenal.slot) return;
    this.weaponSlot = this.arsenal.slot;
    this.draw = 0;
    this.melee.reset();
    releaseWeapon(this.weaponMesh);
    const model = weaponModel(this.arsenal.weapon, this.assets);
    this.weaponMesh.add(model);
    this.muzzle.fromArray(model.userData.muzzle ?? [0, 0.1, -0.3]);
    this.avatar?.mountWeapon(this.weaponMesh, this.arsenal.weapon.kind);
  }
  cycleWeapon(direction: number) {
    this.arsenal.cycle(direction);
    this.equip(this.arsenal.slot);
  }
  muzzlePosition(target: THREE.Vector3) {
    this.mesh.updateWorldMatrix(true, true);
    return this.weaponMesh.localToWorld(target.copy(this.muzzle));
  }

  jump() {
    if (this.tumble) return;
    if (this.dive) {
      this.openCanopy();
      return;
    }
    if (this.grounded && this.vitals.stamina >= 10 && !this.vitals.dead && !this.melee.busy) {
      this.verticalSpeed = 7;
      this.grounded = false;
      this.vitals.stamina -= 10;
      this.leap = 0;
    }
  }
}
