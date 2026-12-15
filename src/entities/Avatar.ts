import { RigAnimator, type RigState } from './RigAnimator.js';
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { HAIR_COLORS, normalizeAppearance, type Appearance } from '../core/Appearance.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { OUTFITS, dressMaterial, hatMesh, type Outfit } from './Outfit.js';

interface Joint {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  parent: THREE.Quaternion;
  inverse: THREE.Quaternion;
}
const X = new THREE.Vector3(1, 0, 0),
  Z = new THREE.Vector3(0, 0, 1);

export type SeatPose = 'driver' | 'passenger' | 'bike' | 'pillion';
/** A joint turned about the avatar's own side-to-side axis: negative tips it forward. */
type Turn = [joint: string, angle: number];
const pair = (joint: string, angle: number): Turn[] => [
  [`${joint}_l`, angle],
  [`${joint}_r`, angle],
];
/** Legs out into a car's footwell rather than down as if on a chair. */
const footwell = [...pair('thigh', 0.2), ...pair('calf', 0.7)];
const SEATED: Record<SeatPose, { clip: string; turns: Turn[] }> = {
  driver: { clip: 'Driving_Loop', turns: footwell },
  passenger: { clip: 'Sitting_Idle_Loop', turns: footwell },
  // A sports bike: chest down over the tank, head up, arms out to the bars, feet back on the pegs.
  bike: {
    clip: 'Driving_Loop',
    turns: [
      ['spine_01', -0.55],
      ['spine_02', -0.45],
      ['spine_03', -0.25],
      ['neck_01', 0.7],
      ['Head', 0.45],
      ...pair('thigh', 0.35),
      ...pair('calf', -0.8),
      ...pair('upperarm', 0.8),
      ...pair('lowerarm', -0.3),
    ],
  },
  // Behind the rider, leaning in, hands back on the grab rail.
  pillion: {
    clip: 'Sitting_Idle_Loop',
    turns: [
      ['spine_01', -0.25],
      ['spine_02', -0.2],
      ['neck_01', 0.25],
      ['Head', 0.15],
      ...pair('thigh', 0.3),
      ...pair('calf', -0.6),
      ...pair('upperarm', -0.45),
    ],
  },
};
/** The supplied Quaternius skeleton, posed without replacing its meshes. */
export class Avatar {
  readonly root = new THREE.Group();
  appearance: Appearance;
  animator: RigAnimator | null = null;
  private model!: THREE.Group;
  private readonly joints = new Map<string, Joint>();
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly attachments = new THREE.Group();
  private readonly rotation = new THREE.Quaternion();
  private readonly delta = new THREE.Quaternion();
  private readonly bindHead = new THREE.Matrix4();
  private readonly aimAxis = new THREE.Vector3();
  private readonly aimParent = new THREE.Quaternion();
  private readonly aimWorld = new THREE.Quaternion();
  /** Joints turned on top of this frame's animation, and what the animation had set. */
  private readonly turned = new Set<THREE.Bone>();
  private readonly untouched = new Map<THREE.Bone, THREE.Quaternion>();
  private body: THREE.MeshStandardMaterial | null = null;
  private bodyHeight = 1.8;
  private hat: THREE.Group | null = null;
  outfit: Outfit;
  constructor(
    private readonly assets: ReferenceAssets,
    appearance: Appearance,
    outfit: Outfit = OUTFITS.player,
  ) {
    this.appearance = normalizeAppearance(appearance);
    this.outfit = outfit;
    this.build();
  }
  private firstPerson = false;
  /** Hide what would sit in front of a first-person camera: eyes, brows, hair and hat. */
  setFirstPerson(on: boolean) {
    if (on === this.firstPerson) return;
    this.firstPerson = on;
    this.applyFirstPerson();
  }
  private applyFirstPerson() {
    this.attachments.visible = !this.firstPerson;
    this.model?.traverse((object) => {
      if (object instanceof THREE.Mesh && /^(Eyes|Eyebrows)/.test(object.name))
        object.visible = !this.firstPerson;
    });
  }
  /** World position of the head joint, posed for this frame. */
  headPosition(target: THREE.Vector3) {
    const head = this.joints.get('Head')?.bone;
    if (!head) return null;
    head.updateWorldMatrix(true, false);
    return head.getWorldPosition(target);
  }
  /** Change clothes without rebuilding the rig. */
  setOutfit(outfit: Outfit) {
    const hatChanged = outfit.hat !== this.outfit.hat || outfit.hatColor !== this.outfit.hatColor;
    this.outfit = outfit;
    if (this.body) dressMaterial(this.body, this.bodyHeight, outfit);
    if (hatChanged) this.wearHat();
  }
  private wearHat() {
    if (this.hat) {
      this.hat.removeFromParent();
      this.hat.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          (object.material as THREE.Material).dispose();
        }
      });
      this.hat = null;
    }
    if (!this.outfit.hat) return;
    const anchor = new THREE.Group();
    anchor.applyMatrix4(this.bindHead);
    anchor.add(hatMesh(this.outfit.hat, this.outfit.hatColor ?? 0x222222, this.bodyHeight));
    this.attachments.add(anchor);
    this.hat = anchor;
  }
  private releaseModel() {
    this.turned.clear();
    this.untouched.clear();
    this.body = null;
    this.hat = null;
    this.animator?.dispose();
    this.animator = null;
    const skeletons = new Set<THREE.Skeleton>();
    this.model?.traverse((object) => {
      if (object instanceof THREE.SkinnedMesh) skeletons.add(object.skeleton);
    });
    skeletons.forEach((skeleton) => skeleton.dispose());
    this.ownedMaterials.splice(0).forEach((material) => material.dispose());
    this.joints.clear();
    this.attachments.clear();
    this.root.clear();
  }
  private build() {
    this.releaseModel();
    const source = this.assets.characters.get(this.appearance.body);
    if (!source) throw new Error('Character model is not loaded.');
    this.model = clone(source) as THREE.Group;
    // Record bind transforms before the game-facing rotation is applied.
    this.model.updateMatrixWorld(true);
    this.model.traverse((object) => {
      if (object instanceof THREE.Bone) {
        const parent = object.parent!.getWorldQuaternion(new THREE.Quaternion());
        this.joints.set(object.name, {
          bone: object,
          rest: object.quaternion.clone(),
          parent,
          inverse: parent.clone().invert(),
        });
      }
      if (object instanceof THREE.Mesh) {
        const material = (object.material as THREE.MeshStandardMaterial).clone();
        this.ownedMaterials.push(material);
        object.material = material;
        object.castShadow = true;
        if (object.name.toLowerCase().includes('superhero')) {
          material.map = this.assets.skinTextures.get(
            `${this.appearance.body}:${this.appearance.complexion}`,
          )!;
          object.geometry.computeBoundingBox();
          this.bodyHeight = object.geometry.boundingBox!.max.y;
          this.body = material;
          dressMaterial(material, this.bodyHeight, this.outfit);
        } else if (object.name.toLowerCase().includes('eyebrow')) {
          // A neutral surface keeps the selectable color faithful instead of multiplying brown paint.
          material.map = null;
          material.color.set(HAIR_COLORS[this.appearance.hairColor]);
        }
      }
    });
    const head = this.joints.get('Head')!.bone;
    this.bindHead.copy(head.matrixWorld).invert();
    head.add(this.attachments);
    const name =
      this.appearance.hair === 'buzz'
        ? this.appearance.body === 'female'
          ? 'Hair_BuzzedFemale'
          : 'Hair_Buzzed'
        : { parted: 'Hair_SimpleParted', long: 'Hair_Long', buns: 'Hair_Buns', bald: '' }[
            this.appearance.hair
          ];
    if (name) this.attachHair(name);
    if (this.appearance.beard) this.attachHair('Hair_Beard');
    this.wearHat();
    this.applyFirstPerson();
    this.model.rotation.y = Math.PI;
    this.model.position.y = 0.01;
    this.root.add(this.model);
    if (this.assets.animationSource)
      this.animator = new RigAnimator(this.model, this.assets, this.appearance.body);
    this.pose(0, 0);
  }
  private attachHair(name: string) {
    const source = this.assets.hairstyles.get(name);
    if (!source) return;
    const hair = source.clone(true);
    // Source hairstyles are authored at the head's world height, despite 'Origin at 0'.
    const femaleStyle =
      name === 'Hair_Buns' || name === 'Hair_BuzzedFemale' || name === 'Hair_Long';
    const sourceHeight = femaleStyle ? 1.55 : 1.6;
    const targetHeight = this.appearance.body === 'female' ? 1.55 : 1.6;
    hair.position.y += targetHeight - sourceHeight;
    const anchor = new THREE.Group();
    anchor.applyMatrix4(this.bindHead);
    anchor.add(hair);
    this.attachments.add(anchor);
    hair.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const material = (object.material as THREE.MeshStandardMaterial).clone();
      material.map = null;
      material.color.set(HAIR_COLORS[this.appearance.hairColor]);
      material.roughness = 0.8;
      object.material = material;
      object.castShadow = true;
      this.ownedMaterials.push(material);
    });
  }
  setAppearance(appearance: Appearance) {
    const next = normalizeAppearance(appearance);
    if (JSON.stringify(next) === JSON.stringify(this.appearance)) return;
    this.appearance = next;
    this.build();
  }
  private rotate(name: string, x: number, z = 0) {
    const joint = this.joints.get(name);
    if (!joint) return;
    this.delta.setFromAxisAngle(X, x).multiply(this.rotation.setFromAxisAngle(Z, z));
    joint.bone.quaternion
      .copy(joint.inverse)
      .multiply(this.delta)
      .multiply(joint.parent)
      .multiply(joint.rest);
  }
  mountWeapon(weapon: THREE.Group, sword = false) {
    const hand = this.joints.get('hand_r')!.bone;
    const rotation = this.animator?.socketRotation(sword);
    hand.add(weapon);
    weapon.position.set(0, 0.045, 0);
    weapon.quaternion.copy(rotation ?? new THREE.Quaternion());
  }
  pose(
    phase: number,
    speed: number,
    armed = false,
    attack = 0,
    airborne = false,
    dt = 1 / 60,
    extra: Partial<RigState> = {},
  ) {
    if (this.animator) {
      // Mixers skip unchanged tracks. Remove last frame's turns before sampling.
      for (const bone of this.turned) bone.quaternion.copy(this.untouched.get(bone)!);
      this.turned.clear();
      this.animator.update(dt, { speed, armed, attack, airborne, ...extra });
      if (armed && (extra.aiming || attack) && extra.pitch) this.turn('spine_02', -extra.pitch);
      return;
    }
    const stride = Math.min(0.75, speed * 0.09),
      swing = Math.sin(phase) * stride;
    for (const joint of this.joints.values()) joint.bone.quaternion.copy(joint.rest);
    this.rotate('thigh_l', airborne ? -0.45 : swing);
    this.rotate('thigh_r', airborne ? 0.25 : -swing);
    this.rotate('calf_l', airborne ? 0.8 : Math.max(0, -Math.sin(phase)) * stride);
    this.rotate('calf_r', airborne ? 0.6 : Math.max(0, Math.sin(phase)) * stride);
    this.rotate('upperarm_l', armed ? -1.05 : -swing * 0.65, -1.35);
    this.rotate('upperarm_r', armed || attack > 0 ? -1.3 - attack : swing * 0.65, 1.35);
    this.rotate('lowerarm_l', armed ? -0.35 : -0.12);
    this.rotate('lowerarm_r', armed ? -0.25 : -0.12);
    this.rotate('spine_02', speed > 8 ? 0.08 : Math.sin(phase * 0.25) * 0.012);
  }
  /**
   * Turn a joint on top of the animation, about one of the avatar's own axes: side to side
   * (x, tips it forward or back), up (y, swings it left or right) or front to back (z, raises
   * it out to the side; positive toward the avatar's right).
   */
  private turn(name: string, angle: number, axis: 'x' | 'y' | 'z' = 'x') {
    const bone = this.joints.get(name)?.bone;
    if (!bone || !angle) return;
    if (!this.turned.has(bone)) {
      let saved = this.untouched.get(bone);
      if (!saved) this.untouched.set(bone, (saved = new THREE.Quaternion()));
      saved.copy(bone.quaternion);
      this.turned.add(bone);
    }
    this.root.getWorldQuaternion(this.aimWorld);
    this.aimAxis
      .set(+(axis === 'x'), +(axis === 'y'), +(axis === 'z'))
      .applyQuaternion(this.aimWorld);
    bone.parent!.getWorldQuaternion(this.aimParent);
    this.delta.setFromAxisAngle(this.aimAxis, angle);
    this.rotation.copy(this.aimParent).invert().multiply(this.delta).multiply(this.aimParent);
    bone.quaternion.premultiply(this.rotation);
  }
  /** Sit still in a vehicle seat. */
  seat(pose: SeatPose, dt: number) {
    const seated = SEATED[pose];
    this.pose(0, 0, false, 0, false, dt, { clip: seated.clip, still: true });
    if (this.animator) for (const [joint, angle] of seated.turns) this.turn(joint, angle);
  }
  /**
   * Holding on to a trunk or a branch: knees out around the wood and drawn up against it,
   * hands up the bark, head back to look up. Each hand reaches in turn with the opposite
   * knee, as `phase` goes round.
   */
  climb(phase: number, dt: number) {
    this.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop', still: true });
    if (!this.animator) return;
    const reach = Math.sin(phase);
    for (const [side, sign] of [
      ['l', -1],
      ['r', 1],
    ] as const) {
      const hand = 0.5 + 0.5 * reach * (side === 'l' ? 1 : -1);
      const knee = 1 - hand;
      this.turn(`thigh_${side}`, sign * 0.5, 'z');
      this.turn(`thigh_${side}`, 0.9 + 0.55 * knee);
      this.turn(`calf_${side}`, -1.35 - 0.35 * knee);
      this.turn(`calf_${side}`, -sign * 0.55, 'z');
      this.turn(`foot_${side}`, 0.35);
      this.turn(`upperarm_${side}`, -sign * 0.15, 'z');
      this.turn(`upperarm_${side}`, 2.1 + 0.55 * hand);
      this.turn(`lowerarm_${side}`, -0.45 - 0.6 * (1 - hand));
    }
    this.turn('spine_01', 0.06);
    this.turn('neck_01', 0.3);
    this.turn('Head', 0.2);
  }
  /** Astride a branch: legs down either side of it; the arms free to hold a weapon. */
  perch(dt: number, extra: Partial<RigState>) {
    this.pose(0, 0, !!extra.armed, extra.attack ?? 0, false, dt, {
      ...extra,
      clip: 'Sitting_Idle_Loop',
    });
    if (!this.animator) return;
    for (const [side, sign] of [
      ['l', 1],
      ['r', -1],
    ] as const) {
      this.turn(`thigh_${side}`, -0.45);
      this.turn(`thigh_${side}`, sign * 0.3, 'y');
      this.turn(`calf_${side}`, 0.25);
    }
  }
  /** A joint's position in the avatar's own frame, as posed this frame. */
  jointPosition(name: string, target: THREE.Vector3) {
    const bone = this.joints.get(name)?.bone;
    if (!bone) return target.set(0, 0, 0);
    bone.updateWorldMatrix(true, false);
    return this.root.worldToLocal(target.setFromMatrixPosition(bone.matrixWorld));
  }
  dispose() {
    this.releaseModel();
    this.root.removeFromParent();
  }
}
