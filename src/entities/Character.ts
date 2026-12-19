import { EMOTES, type Emote } from './Emotes.js';
import * as THREE from 'three';
import { weaponModel, releaseWeapon } from './WeaponModel.js';
import { Avatar } from './Avatar.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { normalizeAppearance, DEFAULT_APPEARANCE, type Appearance } from '../core/Appearance.js';
import { Vitals } from '../game/Vitals.js';
import { Arsenal } from '../game/Weapons.js';
import { damp, angleDelta } from '../core/math.js';
import type { City } from '../world/City.js';
import type { Input } from '../core/Input.js';
import type { ClimbPose } from '../../shared/protocol.js';

const skin = new THREE.MeshStandardMaterial({ color: 0xc99d7c, roughness: 0.9 });
const shirt = new THREE.MeshStandardMaterial({ color: 0xc3e5cd, roughness: 0.85 });
const pants = new THREE.MeshStandardMaterial({ color: 0x273d4b, roughness: 0.85 });
const hair = new THREE.MeshStandardMaterial({ color: 0x24272a });
const shoe = new THREE.MeshStandardMaterial({ color: 0xe0e5dc });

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
  readonly weaponMesh = new THREE.Group();
  private weaponSlot = -1;
  private assets: ReferenceAssets | null = null;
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
    if (this.climbing) {
      const { phase: _phase, ...climb } = this.climbing;
      state.climb = climb;
    }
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
    this.equip(this.arsenal.slot);
  }
  setAppearance(appearance: Appearance) {
    this.appearance = normalizeAppearance(appearance);
    this.avatar?.setAppearance(this.appearance);
    this.avatar?.mountWeapon(this.weaponMesh, this.arsenal.weapon.kind === 'sword');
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
  update(dt: number, input: Input, city: City, cameraAngle: number) {
    this.aiming =
      !!input.aiming &&
      !!this.arsenal.weapon.magazine &&
      !this.vitals.dead &&
      !this.arsenal.reloading;
    this.recoil = damp(this.recoil, 0, 12, dt);
    const side = -input.steer,
      ahead = input.throttle,
      amount = Math.min(1, Math.hypot(side, ahead));
    const sprinting =
      input.boost &&
      !this.aiming &&
      amount > 0 &&
      !this.vitals.exhausted &&
      this.vitals.stamina > 0;
    this.vitals.update(dt, sprinting);
    this.speed = damp(this.speed, amount * (this.aiming ? 3.2 : sprinting ? 11 : 6.5), 10, dt);
    if (amount > 0) {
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
      this.lastLanding = this.verticalSpeed < -14 ? -this.verticalSpeed : 0;
      // Long falls hurt: roughly 5 m starts to sting, a 25 m roof is close to fatal.
      if (this.lastLanding) this.vitals.damage((this.lastLanding - 14) * 5.5, 'fall');
      this.position.y = ground;
      this.verticalSpeed = 0;
      this.drift.set(0, 0, 0);
    }
    this.attackPose = Math.max(0, this.attackPose - dt);
    if (this.aiming || this.firstPerson || input.firing || input.has('KeyF') || this.attackPose > 0)
      this.angle = cameraAngle;
    this.mesh.rotation.y = this.angle;
    this.weaponMesh.visible = !this.vitals.dead;
    this.phase += this.speed * dt * 2;
    this.limbs.forEach((limb, i) => {
      limb.rotation.x =
        Math.sin(this.phase + (i === 0 || i === 3 ? 0 : Math.PI)) *
        Math.min(0.8, this.speed * 0.12);
    });
    const kind = this.arsenal.weapon.kind;
    if (kind !== 'fists' || this.attackPose > 0) this.limbs[3].rotation.x = 1.2;
    if (kind === 'gun' || kind === 'rocket') this.limbs[1].rotation.x = 1.05;
    this.avatar?.pose(
      this.phase,
      this.speed,
      !!this.arsenal.weapon.magazine,
      this.attackPose,
      !this.grounded,
      dt,
      {
        sword: this.arsenal.weapon.kind === 'sword',
        aiming: this.aiming || input.firing || input.has('KeyF'),
        pitch: input.pitch - this.recoil,
        reload: this.arsenal.reloading > 0,
        dead: this.vitals.dead,
        clip: this.emote && this.speed < 0.15 ? EMOTES[this.emote] : undefined,
      },
    );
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
        armed: !!this.arsenal.weapon.magazine,
        attack: this.attackPose,
        sword: this.arsenal.weapon.kind === 'sword',
        aiming: this.aiming || input.firing,
        pitch: input.pitch - this.recoil,
        reload: this.arsenal.reloading > 0,
      });
    else if (pose.ladder) this.avatar?.ladder(pose.phase, dt);
    else this.avatar?.climb(pose.phase, dt);
  }
  equip(slot: number) {
    this.arsenal.equip(slot);
    if (this.weaponSlot === this.arsenal.slot) return;
    this.weaponSlot = this.arsenal.slot;
    releaseWeapon(this.weaponMesh);
    const model = weaponModel(this.arsenal.weapon, this.assets);
    this.weaponMesh.add(model);
    this.muzzle.fromArray(model.userData.muzzle ?? [0, 0.1, -0.3]);
    this.avatar?.mountWeapon(this.weaponMesh, this.arsenal.weapon.kind === 'sword');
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
    if (this.grounded && this.vitals.stamina >= 10 && !this.vitals.dead) {
      this.verticalSpeed = 7;
      this.grounded = false;
      this.vitals.stamina -= 10;
    }
  }
}
