import { HIT_AT, type MovePose } from '../game/Melee.js';
import { RigAnimator, type RigState } from './RigAnimator.js';
import type { Weapon } from '../game/Weapons.js';
import { quiverModel } from './Bow.js';
import * as THREE from 'three';
import { OUTFITS, UNIFORMS } from '../../shared/outfits.js';
import { simpler } from '../rendering/Simpler.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { HAIR_COLORS, normalizeAppearance, type Appearance } from '../core/Appearance.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { AVATAR_BOUNDS, hatMesh, styleOf, type OutfitStyle } from './Clothes.js';

interface Joint {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  parent: THREE.Quaternion;
  inverse: THREE.Quaternion;
}
const X = new THREE.Vector3(1, 0, 0),
  Z = new THREE.Vector3(0, 0, 1);

export type SeatPose = 'driver' | 'passenger' | 'bike' | 'pillion' | 'saddle' | 'behind';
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
  // Tall in the saddle, legs long down its sides (Seats places hands and feet).
  saddle: {
    clip: 'Driving_Loop',
    turns: [['spine_01', -0.12], ['Head', 0.05], ...pair('thigh', -0.35), ...pair('calf', 0.2)],
  },
  behind: {
    clip: 'Sitting_Idle_Loop',
    turns: [['spine_01', -0.1], ...pair('thigh', -0.4), ...pair('calf', 0.2)],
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
/**
 * Paths of hands and feet through the coded blows: [share of the move, x, y, z], in the
 * avatar's own meters from between its feet, x to its right and −z ahead.
 */
type Path = readonly (readonly [number, number, number, number])[];
const FRONT_KICK: Path = [
  [0, 0.12, 0.1, 0.18],
  [0.24, 0.1, 0.62, -0.2],
  [0.45, 0.06, 1.08, -0.98],
  [0.62, 0.08, 0.66, -0.3],
  [1, 0.14, 0.1, 0.1],
];
const ROUNDHOUSE: Path = [
  [0, 0.16, 0.1, 0.2],
  [0.24, 0.72, 0.62, 0.12],
  [0.45, 0.2, 1.36, -0.95],
  [0.6, -0.5, 1.12, -0.7],
  [0.8, -0.1, 0.4, -0.3],
  [1, 0.14, 0.1, 0.1],
];
const FLY_KICK: Path = [
  [0, 0.12, 0.35, 0.1],
  [0.22, 0.1, 0.68, -0.25],
  [0.45, 0.04, 0.98, -1.02],
  [0.78, 0.05, 0.85, -0.85],
  [1, 0.12, 0.2, 0],
];
const FLY_TUCK: Path = [
  [0, -0.12, 0.3, 0.1],
  [0.45, -0.1, 0.58, 0.12],
  [1, -0.12, 0.2, 0.1],
];
// The hands stay up by the jaw, and every punch goes out at the height of a face.
const JAB: Path = [
  [0, -0.13, 1.54, -0.3],
  [0.2, -0.17, 1.52, -0.2],
  [0.45, -0.01, 1.63, -0.78],
  [0.62, -0.06, 1.6, -0.52],
  [1, -0.13, 1.54, -0.3],
];
const CROSS: Path = [
  [0, 0.13, 1.52, -0.26],
  [0.22, 0.24, 1.48, -0.06],
  [0.45, 0.02, 1.64, -0.82],
  [0.62, 0.05, 1.6, -0.55],
  [1, 0.13, 1.52, -0.26],
];
const ELBOW: Path = [
  [0, 0.14, 1.5, -0.26],
  [0.22, 0.34, 1.5, -0.04],
  [0.45, -0.1, 1.56, -0.26],
  [0.62, -0.24, 1.52, -0.2],
  [1, 0.13, 1.5, -0.26],
];
const KNEE: Path = [
  [0, 0.12, 0.1, 0.22],
  [0.2, 0.13, 0.2, 0.4],
  [0.45, 0.08, 0.66, -0.06],
  [0.6, 0.09, 0.5, 0.08],
  [1, 0.13, 0.1, 0.15],
];
const SIDEKICK: Path = [
  [0, 0.14, 0.1, 0.16],
  [0.24, 0.2, 0.78, -0.1],
  [0.45, 0.05, 1.2, -1.04],
  [0.62, 0.12, 0.85, -0.35],
  [1, 0.14, 0.1, 0.1],
];
/** The leg of a spinning kick, out from the hips as they turn (so in the turned frame). */
const SPINKICK: Path = [
  [0, 0.14, 0.1, 0.16],
  [0.2, 0.2, 0.4, 0.2],
  [0.38, 0.55, 1.1, -0.2],
  [0.45, 0.2, 1.46, -0.98],
  [0.58, -0.45, 1.2, -0.72],
  [1, 0.14, 0.1, 0.1],
];
/** Both hands: the right one's path, the left its mirror. */
const GRAB: Path = [
  [0, 0.15, 1.45, -0.3],
  [0.2, 0.26, 1.42, -0.25],
  [0.45, 0.14, 1.46, -0.7],
  [1, 0.15, 1.44, -0.6],
];
const HOOK: Path = [
  [0, 0.14, 1.53, -0.26],
  [0.2, 0.56, 1.5, 0.02],
  [0.45, 0.04, 1.64, -0.62],
  [0.62, -0.32, 1.6, -0.4],
  [1, 0.12, 1.53, -0.26],
];
const UPPERCUT: Path = [
  [0, 0.14, 1.53, -0.26],
  [0.22, 0.28, 1.05, -0.08],
  [0.45, 0.05, 1.7, -0.5],
  [0.62, 0.02, 1.95, -0.34],
  [1, 0.12, 1.53, -0.26],
];
const CHOP: Path = [
  [0, 0.2, 1.2, -0.35],
  [0.24, 0.08, 1.92, 0.04],
  [0.45, 0.04, 1.3, -0.62],
  [0.58, 0.02, 0.82, -0.5],
  [1, 0.2, 1.1, -0.35],
];
const SPIN: Path = [
  [0, 0.2, 1.2, -0.35],
  [0.2, 0.45, 1.25, 0],
  [0.45, 0.62, 1.22, -0.3],
  [1, 0.2, 1.2, -0.35],
];

/** The supplied Quaternius skeleton, posed without replacing its meshes. */
/** How coarse a person seen from afar is, in meters. */
const PLAIN_CELL = 0.045;
/**
 * Work out while loading how everyone looks from afar, in every outfit and uniform, so
 * that nobody's arrival (an officer's, in a chase) holds up a frame.
 */
export function preparePlainLooks(assets: ReferenceAssets) {
  const styles = [...OUTFITS, ...Object.values(UNIFORMS)];
  for (const [body, model] of assets.characters)
    model.traverse((object) => {
      if (!(object instanceof THREE.SkinnedMesh) || !/superhero/i.test(object.name)) return;
      for (const style of styles) {
        const dressing = assets.clothes.dress(body, style, object.geometry);
        simpler(dressing.body, PLAIN_CELL);
        for (const { geometry } of dressing.garments) simpler(geometry, PLAIN_CELL);
      }
    });
}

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
  private readonly bindChest = new THREE.Matrix4();
  private readonly aimAxis = new THREE.Vector3();
  private readonly aimParent = new THREE.Quaternion();
  private readonly aimWorld = new THREE.Quaternion();
  /** Joints turned on top of this frame's animation, and what the animation had set. */
  private readonly turned = new Set<THREE.Bone>();
  private readonly untouched = new Map<THREE.Bone, THREE.Quaternion>();
  private bodyMesh: THREE.SkinnedMesh | null = null;
  /** The body as loaded; the clothes choose which of its triangles to draw. */
  private bodySource: THREE.BufferGeometry | null = null;
  private skin: THREE.MeshStandardMaterial | null = null;
  private eyebrows: THREE.MeshStandardMaterial | null = null;
  private bodyHeight = 1.8;
  private hat: THREE.Group | null = null;
  private readonly hair: THREE.Group[] = [];
  private readonly garments: THREE.SkinnedMesh[] = [];
  private hooded = false;
  /** A uniform that overrides the appearance's outfit, or null. */
  private dress: OutfitStyle | null;
  constructor(
    private readonly assets: ReferenceAssets,
    appearance: Appearance,
    dress: OutfitStyle | null = null,
  ) {
    this.appearance = normalizeAppearance(appearance);
    this.dress = dress;
    this.build();
  }
  private firstPerson = false;
  /** Hide what would sit in front of a first-person camera: eyes, brows, hair, hat, hood. */
  setFirstPerson(on: boolean) {
    if (on === this.firstPerson) return;
    this.firstPerson = on;
    this.applyFirstPerson();
  }
  private applyFirstPerson() {
    this.attachments.visible = !this.firstPerson;
    this.model?.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const face = /^(Eyes|Eyebrows)/.test(object.name);
      if (face || object.name === 'hood')
        object.visible = !this.firstPerson && !(face && (this.plastic || this.plain));
    });
  }
  private plain = false;
  /** Drawn plainer: far enough off that nobody can tell (see `plainer`). */
  get isPlain() {
    return this.plain;
  }
  setPlain(on: boolean) {
    if (on === this.plain || !this.bodyMesh) return;
    this.plain = on;
    this.applyDetail();
    this.applyFirstPerson();
  }
  /** The full model of each mesh that is showing its plainer build. */
  private readonly full = new Map<THREE.Mesh, THREE.BufferGeometry>();
  private applyDetail() {
    for (const [mesh, geometry] of this.full) mesh.geometry = geometry;
    this.full.clear();
    if (!this.plain) return;
    const reduce = (mesh: THREE.Mesh) => {
      this.full.set(mesh, mesh.geometry);
      // Some hair is modelled in centimeters and scaled down.
      let scale = 1;
      if (!(mesh instanceof THREE.SkinnedMesh))
        for (let o: THREE.Object3D | null = mesh; o && o !== this.attachments; o = o.parent)
          scale *= o.matrixAutoUpdate ? o.scale.x : o.matrix.getMaxScaleOnAxis();
      mesh.geometry = simpler(mesh.geometry, Number((PLAIN_CELL / scale).toPrecision(4)));
    };
    if (this.bodyMesh) reduce(this.bodyMesh);
    for (const garment of this.garments) reduce(garment);
    for (const hair of this.hair)
      hair.traverse((object) => {
        if (object instanceof THREE.Mesh) reduce(object);
      });
  }
  /** World position of the head joint, posed for this frame. */
  headPosition(target: THREE.Vector3) {
    const head = this.joints.get('Head')?.bone;
    if (!head) return null;
    head.updateWorldMatrix(true, false);
    return head.getWorldPosition(target);
  }
  /** What this avatar wears: a uniform it was given, or the outfit its appearance names. */
  get style(): OutfitStyle {
    return this.dress ?? styleOf(this.appearance.outfit);
  }
  /** Put on a uniform (or, with null, the appearance's own outfit) without rebuilding. */
  setOutfit(style: OutfitStyle | null) {
    if (style === this.dress) return;
    this.dress = style;
    this.wear();
  }
  /** Skin the outfit's garments to the body's skeleton and hide the skin they cover. */
  private wear() {
    this.fade(0);
    if (!this.bodyMesh || !this.bodySource) return;
    const plain = this.plain;
    this.setPlain(false);
    for (const garment of this.garments.splice(0)) garment.removeFromParent();
    const style = this.style;
    const dressing = this.assets.clothes.dress(this.appearance.body, style, this.bodySource);
    this.bodyMesh.geometry = dressing.body;
    const parent = this.bodyMesh.parent!;
    for (const { geometry, material, hood } of dressing.garments) {
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.name = hood ? 'hood' : 'clothes';
      mesh.castShadow = this.bodyMesh.castShadow;
      mesh.receiveShadow = true;
      mesh.boundingSphere = AVATAR_BOUNDS;
      parent.add(mesh);
      mesh.bind(this.bodyMesh.skeleton, this.bodyMesh.bindMatrix);
      this.garments.push(mesh);
    }
    if (dressing.hood !== this.hooded) {
      this.hooded = dressing.hood;
      this.dressHair();
    }
    if (style.hat !== this.hatKind || style.hatColor !== this.hatColor) this.wearHat();
    this.applyFirstPerson();
    this.setPlain(plain);
  }
  /** Cast shadows only when near enough for them to show: a crowd's worth is costly. */
  setShadows(on: boolean) {
    if (!this.bodyMesh || this.bodyMesh.castShadow === on) return;
    this.model.traverse((object) => {
      if (object instanceof THREE.Mesh) object.castShadow = on;
    });
    this.attachments.traverse((object) => {
      if (object instanceof THREE.Mesh) object.castShadow = on;
    });
  }
  /** What is being faded: each mesh with the material it normally wears. */
  private fading: { mesh: THREE.Mesh; worn: THREE.Material; shadow: boolean }[] | null = null;
  /**
   * Dissolve: 0 is solid, 1 gone. The body thins out grain by grain rather than turning to
   * glass, so nothing inside it shows. Its materials are copies until it is solid again.
   */
  fade(amount: number) {
    if (amount <= 0) {
      if (!this.fading) return;
      for (const { mesh, worn, shadow } of this.fading) {
        (mesh.material as THREE.Material).dispose();
        mesh.material = worn;
        mesh.castShadow = shadow;
      }
      this.fading = null;
      this.root.visible = true;
      return;
    }
    if (!this.fading) {
      this.fading = [];
      this.root.traverse((object) => {
        if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
        const worn = object.material as THREE.Material;
        const copy = worn.clone();
        copy.alphaHash = true;
        copy.transparent = false;
        this.fading!.push({ mesh: object, worn, shadow: object.castShadow });
        object.material = copy;
      });
    }
    for (const { mesh, worn, shadow } of this.fading) {
      (mesh.material as THREE.Material).opacity = worn.opacity * Math.max(0, 1 - amount);
      mesh.castShadow = shadow && amount < 0.4;
    }
    if (amount >= 1) this.root.visible = false;
  }
  private hatKind: OutfitStyle['hat'];
  private hatColor: number | undefined;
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
    const style = this.style;
    this.hatKind = style.hat;
    this.hatColor = style.hatColor;
    // A hood is up: no hat over it.
    if (!style.hat || this.hooded) return;
    const anchor = new THREE.Group();
    anchor.applyMatrix4(this.bindHead);
    anchor.add(hatMesh(style.hat, style.hatColor ?? 0x222222, this.bodyHeight));
    this.attachments.add(anchor);
    this.hat = anchor;
  }
  private releaseModel() {
    this.fade(0);
    this.turned.clear();
    this.untouched.clear();
    this.hat = null;
    this.hatKind = undefined;
    this.hair.length = 0;
    this.garments.length = 0;
    this.full.clear();
    this.plain = false;
    this.bodyMesh = null;
    this.bodySource = null;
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
        if (object instanceof THREE.SkinnedMesh) {
          // A fixed sphere that holds any pose lets the renderer cull avatars off screen.
          object.frustumCulled = true;
          object.boundingSphere = AVATAR_BOUNDS;
        }
        if (object.name.toLowerCase().includes('superhero')) {
          object.geometry.computeBoundingBox();
          this.bodyHeight = object.geometry.boundingBox!.max.y;
          this.bodyMesh = object as THREE.SkinnedMesh;
          this.bodySource = object.geometry;
          this.skin = material;
        } else if (object.name.toLowerCase().includes('eyebrow')) {
          // A neutral surface keeps the selectable color faithful instead of multiplying brown paint.
          material.map = null;
          this.eyebrows = material;
        }
      }
    });
    const head = this.joints.get('Head')!.bone;
    this.bindHead.copy(head.matrixWorld).invert();
    this.bindChest.copy(this.joints.get('spine_02')!.bone.matrixWorld).invert();
    head.add(this.attachments);
    this.paint();
    this.hooded = false;
    this.wear();
    this.dressHair();
    this.model.rotation.y = Math.PI;
    this.model.position.y = 0.01;
    this.root.add(this.model);
    if (this.assets.animationSource)
      this.animator = new RigAnimator(this.model, this.assets, this.appearance.body);
    this.pose(0, 0);
  }
  /** Skin and brow colors. */
  private paint() {
    if (this.skin && this.plastic) {
      this.skin.map = null;
      this.skin.color.set(0xe9e5de);
      this.skin.roughness = 0.32;
    } else if (this.skin)
      this.skin.map = this.assets.skinTextures.get(
        `${this.appearance.body}:${this.appearance.complexion}`,
      )!;
    this.eyebrows?.color.set(HAIR_COLORS[this.appearance.hairColor]);
  }
  private dressHair() {
    this.fade(0);
    for (const anchor of this.hair.splice(0)) {
      anchor.removeFromParent();
      anchor.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          const material = object.material as THREE.Material;
          this.ownedMaterials.splice(this.ownedMaterials.indexOf(material), 1);
          material.dispose();
        }
      });
    }
    const name =
      this.appearance.hair === 'buzz'
        ? this.appearance.body === 'female'
          ? 'Hair_BuzzedFemale'
          : 'Hair_Buzzed'
        : { parted: 'Hair_SimpleParted', long: 'Hair_Long', buns: 'Hair_Buns', bald: '' }[
            this.appearance.hair
          ];
    // Under a hood only a beard shows.
    if (name && !this.hooded) this.attachHair(name);
    if (this.appearance.beard) this.attachHair('Hair_Beard');
    this.applyDetail();
    this.applyFirstPerson();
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
    this.hair.push(anchor);
    hair.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const material = (object.material as THREE.MeshStandardMaterial).clone();
      material.map = null;
      material.color.set(HAIR_COLORS[this.appearance.hairColor]);
      material.roughness = 0.8;
      object.material = material;
      object.castShadow = this.bodyMesh?.castShadow ?? true;
      this.ownedMaterials.push(material);
    });
  }
  /** Change looks in place: only a different body needs the rig rebuilt. */
  setAppearance(appearance: Appearance) {
    const next = normalizeAppearance(appearance);
    const previous = this.appearance;
    if (JSON.stringify(next) === JSON.stringify(previous)) return;
    this.appearance = next;
    if (next.body !== previous.body) return this.build();
    this.paint();
    if (next.outfit !== previous.outfit && !this.dress) this.wear();
    if (
      next.hair !== previous.hair ||
      next.hairColor !== previous.hairColor ||
      next.beard !== previous.beard
    )
      this.dressHair();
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
  /** What the right hand holds, for turning a blade. */
  private weapon: THREE.Object3D | null = null;
  mountWeapon(weapon: THREE.Group, kind: Weapon['kind'] = 'gun') {
    // A bow is held in the left hand, and turned there every frame (see `holdBow`).
    const bow = kind === 'bow';
    const hand = this.joints.get(bow ? 'hand_l' : 'hand_r')!.bone;
    const rotation = bow ? undefined : this.animator?.socketRotation(kind === 'sword');
    hand.add(weapon);
    weapon.position.set(0, 0.045, 0);
    weapon.quaternion.copy(rotation ?? new THREE.Quaternion());
    this.weapon = weapon;
  }
  /** Hang a sword (in its scabbard's place) or a bow across the back. */
  sling(object: THREE.Group, kind: Weapon['kind']) {
    const anchor = new THREE.Group();
    anchor.applyMatrix4(this.bindChest);
    const holder = new THREE.Group();
    // In the bind pose the model faces +z, so its back is toward −z.
    if (kind === 'sword') {
      // Hilt over the right shoulder, point by the left hip.
      holder.position.set(0.2, 1.6, -0.17);
      holder.rotation.set(-0.1, 0, 0.6 - Math.PI);
      holder.rotation.order = 'ZYX';
    } else {
      holder.position.set(0.03, 1.22, -0.2);
      holder.rotation.set(0, Math.PI, 0.5);
      const quiver = quiverModel();
      quiver.position.set(0.02, 0.06, -0.02);
      quiver.rotation.z = 0.12;
      object.add(quiver);
    }
    holder.add(object);
    anchor.add(holder);
    object.position.set(0, 0, 0);
    object.quaternion.identity();
    this.joints.get('spine_02')!.bone.add(anchor);
  }
  /** Wear something modelled in the bind pose's own frame, moving with the chest: a bag. */
  strap(object: THREE.Object3D) {
    const anchor = new THREE.Group();
    anchor.applyMatrix4(this.bindChest);
    anchor.add(object);
    this.joints.get('spine_02')!.bone.add(anchor);
    return anchor;
  }
  private readonly bowPoint = new THREE.Vector3();
  private readonly bowTurn = new THREE.Quaternion();
  /**
   * A bow in the left hand. At ease it hangs by the leg; raised, the archer turns side on,
   * the bow arm straight at the target and the string hand drawn back to the jaw.
   */
  private holdBow(bow: NonNullable<RigState['bow']>, pitch: number) {
    const { weapon } = this;
    if (!weapon) return;
    const { draw, raised, nocked } = bow;
    const up = -pitch;
    if (raised) {
      this.turn('spine_01', -0.45, 'y');
      this.turn('spine_02', -0.45, 'y');
      this.turn('spine_02', up * 0.35);
      this.turn('neck_01', 0.4, 'y');
      this.turn('Head', 0.4, 'y');
      this.root.updateWorldMatrix(true, true);
      const c = Math.cos(up),
        s = Math.sin(up);
      this.root.localToWorld(this.guardPoint.set(-0.04, 1.5 + s * 0.68, -0.68 * c));
      this.reach('l', this.guardPoint, this.own(-1, -0.5, 0, this.guardPole));
      // From the bow back past the chin as it is drawn.
      const back = 0.52 - draw * 0.5;
      this.root.localToWorld(this.bowPoint.set(0.05, 1.53 + s * back, -back * c));
      this.reach('r', this.bowPoint, this.own(1, 0.25, 0.5, this.guardPole), nocked ? 1 : 0.7);
    }
    const hand = this.joints.get('hand_l')?.bone;
    if (!hand) return;
    // The bow stands in the hand: a little canted, square to where it points.
    const ahead = raised
      ? this.own(0, Math.sin(up), -Math.cos(up), this.aim).normalize()
      : this.own(0.25, -0.35, -0.9, this.aim).normalize();
    const lean = raised ? this.own(0.16, 1, 0, this.blade) : this.own(-0.1, 0.75, -0.6, this.blade);
    const z = this.guardPoint.copy(ahead).negate();
    const y = this.blade.copy(lean).addScaledVector(z, -lean.dot(z)).normalize();
    const x = this.guardPole.crossVectors(y, z);
    this.basis.makeBasis(x, y, z);
    this.bowTurn.setFromRotationMatrix(this.basis);
    hand.updateWorldMatrix(true, false);
    hand.getWorldQuaternion(this.handWorld);
    weapon.quaternion.copy(this.handWorld.invert().multiply(this.bowTurn));
    const model = weapon.children[0];
    const bend = model?.userData.bend as
      ((to: THREE.Vector3 | null, nocked: boolean) => void) | undefined;
    if (!bend) return;
    if (!raised || !draw) return bend(null, raised && nocked);
    model!.updateWorldMatrix(true, false);
    this.joints.get('hand_r')!.bone.updateWorldMatrix(true, false);
    this.joints.get('hand_r')!.bone.getWorldPosition(this.bowPoint);
    model!.worldToLocal(this.bowPoint);
    this.bowPoint.x *= 0.2;
    // The fingers are ahead of the wrist.
    this.bowPoint.z = Math.max(0.15, this.bowPoint.z - 0.07);
    bend(this.bowPoint, nocked);
  }
  /** Put something in a hand that is not a weapon (a cheerleader's pompoms). */
  hold(side: 'l' | 'r', object: THREE.Object3D) {
    object.position.set(0, 0.09, 0);
    this.joints.get(`hand_${side}`)?.bone.add(object);
  }
  private readonly blade = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  /**
   * Turn the right wrist so a held blade points along `direction` (world), blended over
   * this frame's pose by `weight`. The blade runs along the weapon's own +y.
   */
  aimBlade(direction: THREE.Vector3, weight = 1) {
    const hand = this.joints.get('hand_r')?.bone;
    if (!hand || !this.weapon || weight <= 0) return;
    this.weapon.updateWorldMatrix(true, false);
    this.weapon.getWorldQuaternion(this.handWorld);
    this.blade.set(0, 1, 0).applyQuaternion(this.handWorld);
    this.ikTurn.setFromUnitVectors(this.blade, this.aim.copy(direction).normalize());
    this.ikTurn.slerp(this.identity, 1 - weight);
    this.rotateWorld(hand, this.ikTurn);
  }
  private readonly barrel = new THREE.Vector3();
  private readonly share = new THREE.Quaternion();
  /**
   * Turn the chest so the gun in hand points along `direction` (world), after the pose
   * and any turns: for a seated gunner, whose lean would otherwise tip the barrel down.
   * The barrel runs along the weapon's own −z; the upper spine shares the turn.
   */
  aimGun(direction: THREE.Vector3, weight = 1) {
    if (!this.weapon || weight <= 0) return;
    this.weapon.updateWorldMatrix(true, false);
    this.weapon.getWorldQuaternion(this.handWorld);
    this.barrel.set(0, 0, -1).applyQuaternion(this.handWorld);
    this.ikTurn.setFromUnitVectors(this.barrel, this.aim.copy(direction).normalize());
    this.ikTurn.slerp(this.identity, 1 - weight);
    // Halves of one turn about one axis add up to the whole of it.
    this.share.copy(this.identity).slerp(this.ikTurn, 0.5);
    for (const name of ['spine_02', 'spine_03']) {
      const bone = this.joints.get(name)?.bone;
      if (bone) this.rotateWorld(bone, this.share);
    }
  }
  /** A direction given in the avatar's own frame (−z ahead, +x to its right), in the world. */
  private own(x: number, y: number, z: number, target: THREE.Vector3) {
    this.root.getWorldQuaternion(this.aimWorld);
    return target.set(x, y, z).applyQuaternion(this.aimWorld);
  }
  private readonly guardPoint = new THREE.Vector3();
  private readonly guardPole = new THREE.Vector3();
  private readonly forearm = new THREE.Vector3();
  /**
   * The sword in hand, after the animation: carried at ease with its point down and
   * ahead, raised across the body to block, or pointed straight ahead for a thrust.
   */
  private holdSword(state: Partial<RigState>) {
    const move = state.move;
    if (move?.point) {
      // The cross punch's arm is out from 0.2 s to 0.55 s of its clip.
      const t = move.time;
      const weight =
        THREE.MathUtils.smoothstep(t, 0.08, 0.2) * (1 - THREE.MathUtils.smoothstep(t, 0.55, 0.8));
      this.aimBlade(this.own(0.02, -0.06, -1, this.aim), weight);
      return;
    }
    if (move || state.flinch) return;
    if (state.block) {
      // A high guard: the hand before the right shoulder, the blade slanting up across.
      this.root.updateWorldMatrix(true, false);
      this.root.localToWorld(this.guardPoint.set(0.2, 1.28, -0.4));
      this.reach('r', this.guardPoint, this.own(1, -0.8, 0.3, this.guardPole));
      this.aimBlade(this.own(-0.72, 0.62, -0.3, this.aim));
      return;
    }
    if (state.stance) return;
    // At ease: the point ahead and down, swaying a little with the forearm's swing
    // (measured from hanging straight down) rather than following it up past the shoulder.
    const lower = this.joints.get('lowerarm_r')?.bone,
      hand = this.joints.get('hand_r')?.bone;
    if (!lower || !hand) return;
    hand.updateWorldMatrix(true, false);
    lower.getWorldPosition(this.forearm);
    hand.getWorldPosition(this.blade);
    this.forearm.subVectors(this.blade, this.forearm);
    this.root.getWorldQuaternion(this.aimWorld);
    this.forearm.applyQuaternion(this.aimWorld.invert());
    const swing = Math.atan2(-this.forearm.z, -this.forearm.y);
    const pitch = 0.6 - THREE.MathUtils.clamp(swing * 0.35, -0.35, 0.45);
    this.aimBlade(this.own(0.12, -Math.sin(pitch), -Math.cos(pitch), this.aim));
  }
  private readonly limb = new THREE.Vector3();
  private readonly bendTo = new THREE.Vector3();
  private readonly footing = new THREE.Vector3();
  /** A point along `path` (the avatar's own meters, x to its right, −z ahead) at `t`. */
  private along(path: readonly (readonly [number, number, number, number])[], t: number) {
    let i = 1;
    while (i < path.length - 1 && t > path[i]![0]) i++;
    const a = path[i - 1]!,
      b = path[i]!;
    const k = THREE.MathUtils.smoothstep(t, a[0], b[0]);
    this.limb.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k);
    return this.root.localToWorld(this.limb);
  }
  /**
   * The blows the animation library has no clips for, posed over a held stance: the legs
   * and arms follow paths in the avatar's own space while the hips and back turn behind
   * them. `move.at` runs 0 to 1, the blow landing at HIT_AT.
   */
  private act(move: MovePose, sword: boolean) {
    const t = move.at ?? 0;
    /** Up to 1 as the blow lands, and back down after it. */
    const drive =
      THREE.MathUtils.smoothstep(t, 0.12, HIT_AT) * (1 - THREE.MathUtils.smoothstep(t, 0.6, 1));
    const wind =
      THREE.MathUtils.smoothstep(t, 0, 0.22) * (1 - THREE.MathUtils.smoothstep(t, 0.25, HIT_AT));
    this.root.updateWorldMatrix(true, true);
    const own = (x: number, y: number, z: number) => this.own(x, y, z, this.bendTo);
    /** The standing foot stays where it is while the hips turn over it. */
    const stand = (body: () => void) => {
      const foot = this.joints.get('foot_l')?.bone;
      foot?.getWorldPosition(this.footing);
      body();
      if (foot) this.plant('l', this.footing, own(-0.2, 0.1, -1));
    };
    /** Both hands go out, one the mirror of the other. */
    const both = (path: Path, weight: number) => {
      const p = this.along(path, t).clone();
      this.reach('r', p, own(1, -0.6, 0), weight);
      this.root.worldToLocal(p);
      this.root.localToWorld(p.setX(-p.x));
      this.reach('l', p, own(-1, -0.6, 0), weight);
    };
    /** The hand that is not punching stays home by the chin. */
    const cover = (side: 'l' | 'r') => {
      const k = side === 'r' ? 1 : -1;
      this.root.localToWorld(this.limb.set(0.11 * k, 1.55, -0.24));
      this.reach(side, this.limb, own(k, -1, 0), 0.9);
    };
    const swift =
      THREE.MathUtils.smoothstep(t, 0, 0.1) * (1 - THREE.MathUtils.smoothstep(t, 0.9, 1));
    switch (move.act) {
      case 'jab':
        this.turn('spine_02', -0.42 * drive + 0.12 * wind, 'y');
        this.turn('spine_01', -0.1 * drive);
        this.reach('l', this.along(JAB, t), own(-0.8, -0.8, 0), 1);
        cover('r');
        return;
      case 'cross':
        this.turn('spine_01', 0.28 * drive - 0.15 * wind, 'y');
        this.turn('spine_02', 0.5 * drive - 0.35 * wind, 'y');
        this.turn('spine_01', -0.12 * drive);
        this.reach('r', this.along(CROSS, t), own(0.8, -0.8, 0), 1);
        cover('l');
        return;
      case 'elbow':
        stand(() => {
          this.turn('pelvis', 0.4 * drive - 0.25 * wind, 'y');
          this.turn('spine_02', 0.7 * drive - 0.4 * wind, 'y');
        });
        this.reach('r', this.along(ELBOW, t), own(0.35, 0.25, -1), Math.max(swift, drive));
        cover('l');
        return;
      case 'knee':
        both(GRAB, 1);
        stand(() => {
          this.turn('pelvis', 0.3 * drive);
          this.turn('spine_01', -0.35 * drive);
        });
        this.plant('r', this.along(KNEE, t), own(0.1, 0.55, -1), swift);
        return;
      case 'sidekick':
        stand(() => {
          this.turn('pelvis', 1.15 * drive - 0.2 * wind, 'y');
          this.turn('pelvis', -0.5 * drive, 'z');
          this.turn('spine_02', -0.55 * drive, 'y');
        });
        this.plant('r', this.along(SIDEKICK, t), own(0.8, 0.6, -0.5), swift);
        cover('l');
        return;
      case 'spinkick': {
        const round = THREE.MathUtils.smoothstep(t, 0.06, 0.62);
        this.plant('r', this.along(SPINKICK, t), own(0.7, 0.6, -0.4), swift);
        this.turn('spine_01', -0.3 * drive, 'z');
        // The whole body goes round on the ball of the left foot.
        this.turn('pelvis', -(1 - round) * Math.PI * 2, 'y');
        return;
      }
      case 'grab':
        this.turn('spine_01', -0.18 * drive);
        both(GRAB, swift);
        return;
      case 'clinch': {
        // They pull and are pulled about.
        const sway = Math.sin(performance.now() * 0.006) * 0.05;
        this.turn('spine_02', sway, 'y');
        this.root.localToWorld(this.limb.set(0.15 + sway * 0.4, 1.44, -0.6));
        this.reach('r', this.limb, own(1, -0.6, 0), 1);
        this.root.localToWorld(this.limb.set(-0.15 + sway * 0.4, 1.44, -0.6));
        this.reach('l', this.limb, own(-1, -0.6, 0), 1);
        return;
      }
      case 'toss': {
        // In under them, then round and down over the hip.
        const load = THREE.MathUtils.smoothstep(t, 0.05, 0.28);
        const turn = THREE.MathUtils.smoothstep(t, 0.26, 0.55);
        const back = 1 - THREE.MathUtils.smoothstep(t, 0.72, 1);
        stand(() => {
          this.turn('pelvis', (-0.5 * load + 1.15 * turn) * back, 'y');
          this.turn('spine_01', (-0.25 * load - 0.45 * turn) * back);
          this.turn('spine_02', 0.55 * turn * back, 'y');
        });
        const x = 0.1 * load - 0.55 * turn;
        this.root.localToWorld(
          this.limb.set(
            0.14 + x,
            1.44 + 0.16 * load - 0.55 * turn,
            -0.6 + 0.22 * load - 0.1 * turn,
          ),
        );
        this.reach('r', this.limb, own(1, -0.4, 0), Math.max(back, 0));
        this.root.localToWorld(
          this.limb.set(-0.14 + x, 1.4 + 0.1 * load - 0.6 * turn, -0.56 + 0.2 * load),
        );
        this.reach('l', this.limb, own(-1, -0.4, 0), Math.max(back, 0));
        return;
      }
      case 'suplex': {
        const lift = THREE.MathUtils.smoothstep(t, 0.08, 0.45);
        const back = 1 - THREE.MathUtils.smoothstep(t, 0.72, 1);
        stand(() => {
          this.turn('pelvis', -0.2 * (1 - lift) * swift + 0.3 * lift * back);
          this.turn('spine_01', 0.45 * lift * back);
          this.turn('spine_02', 0.4 * lift * back);
        });
        for (const [side, k] of [
          ['r', 1],
          ['l', -1],
        ] as const) {
          this.root.localToWorld(this.limb.set(0.16 * k, 1.1 + 0.85 * lift, -0.5 + 0.72 * lift));
          this.reach(side, this.limb, own(k, 0.1, -0.6), Math.min(swift, 0.2 + back));
        }
        return;
      }
      case 'frontkick':
        stand(() => {
          this.turn('pelvis', 0.32 * drive);
          this.turn('spine_01', 0.16 * drive);
        });
        this.plant(
          'r',
          this.along(FRONT_KICK, t),
          own(0.15, 0.7, -1),
          THREE.MathUtils.smoothstep(t, 0, 0.1) * (1 - THREE.MathUtils.smoothstep(t, 0.88, 1)),
        );
        if (sword) this.aimBlade(own(0.5, 0.5, -0.6), 0.7);
        return;
      case 'roundhouse':
        stand(() => {
          this.turn('pelvis', -0.5 * wind + 1.15 * drive, 'y');
          this.turn('pelvis', -0.42 * drive, 'z');
          this.turn('spine_02', -0.5 * drive, 'y');
        });
        this.plant(
          'r',
          this.along(ROUNDHOUSE, t),
          own(0.9, 0.5, -0.5),
          THREE.MathUtils.smoothstep(t, 0, 0.12) * (1 - THREE.MathUtils.smoothstep(t, 0.86, 1)),
        );
        return;
      case 'flykick':
        this.turn('pelvis', 0.55 * drive);
        this.turn('spine_02', -0.4 * drive);
        this.plant('r', this.along(FLY_KICK, t), own(0.1, 0.8, -1), Math.min(1, t * 6));
        this.plant('l', this.along(FLY_TUCK, t), own(-0.3, 0.2, -1), drive);
        return;
      case 'hook':
        stand(() => {
          this.turn('pelvis', 0.35 * drive - 0.25 * wind, 'y');
          this.turn('spine_02', 0.6 * drive - 0.45 * wind, 'y');
        });
        this.reach('r', this.along(HOOK, t), own(1, 0.25, 0.3), Math.max(drive, wind));
        return;
      case 'uppercut':
        stand(() => {
          this.turn('pelvis', 0.4 * drive - 0.3 * wind, 'y');
          this.turn('spine_01', -0.4 * wind + 0.22 * drive);
        });
        this.reach('r', this.along(UPPERCUT, t), own(0.6, -1, 0.2), Math.max(drive, wind));
        return;
      case 'chop': {
        const swing = THREE.MathUtils.smoothstep(t, 0.24, 0.52);
        const back = 1 - THREE.MathUtils.smoothstep(t, 0.78, 1);
        this.turn('spine_01', 0.25 * (1 - swing) * Math.min(1, t * 5) - 0.42 * swing * back);
        const hand = this.along(CHOP, t);
        this.reach('r', hand, own(1, -0.3, 0.2), Math.min(1, t * 6) * back);
        this.aimBlade(
          own(-0.05, Math.cos(-0.7 + swing * 2.75), -Math.sin(-0.7 + swing * 2.75)),
          Math.min(1, t * 6) * back,
        );
        // The left hand on the grip, under the right.
        const grip = this.joints.get('hand_r')?.bone;
        if (grip) {
          grip.updateWorldMatrix(true, false);
          grip.getWorldPosition(this.limb);
          this.limb.addScaledVector(this.own(-0.4, -0.5, 0.1, this.aim), 0.14);
          this.reach('l', this.limb, own(-1, -0.4, 0.2), Math.min(1, t * 6) * back);
        }
        return;
      }
      case 'spin': {
        const round = THREE.MathUtils.smoothstep(t, 0.14, 0.78);
        this.reach('r', this.along(SPIN, t), own(0.4, -1, 0.2), Math.max(drive, wind));
        this.aimBlade(own(0.75, 0.02, -0.65), Math.max(drive, wind));
        this.turn('pelvis', round * Math.PI * 2, 'y');
        return;
      }
      case 'coil': {
        // Shaking a little with the strain by the end.
        const shake = t > 0.9 ? Math.sin(performance.now() * 0.05) * 0.012 : 0;
        this.turn('spine_02', -0.55 * t + shake, 'y');
        this.root.localToWorld(this.limb.set(0.36, 1.22 + shake, 0.2));
        this.reach('r', this.limb, own(0.5, -0.4, 1), t);
        return;
      }
      case 'raise': {
        const shake = t > 0.9 ? Math.sin(performance.now() * 0.05) * 0.012 : 0;
        this.turn('spine_02', -0.4 * t + shake, 'y');
        this.root.localToWorld(this.limb.set(0.26, 1.62 + shake, 0.02));
        this.reach('r', this.limb, own(1, -0.2, 0.4), t);
        this.aimBlade(own(0.15, 0.75, 0.65), t);
        return;
      }
    }
  }
  /** The right hand up over the shoulder and back down, `t` from 0 to 1. */
  private reachBack(t: number) {
    const up = Math.sin(Math.PI * t);
    this.turn('spine_02', -0.25 * up, 'y');
    this.root.updateWorldMatrix(true, true);
    this.root.localToWorld(this.guardPoint.set(0.24, 1.2 + 0.52 * up, -0.2 + 0.34 * up));
    this.reach(
      'r',
      this.guardPoint,
      this.own(1, 0.7 * up - 0.4, -0.5, this.guardPole),
      Math.min(1, up * 1.6),
    );
  }
  /** Fists up: by the jaw in a fighting stance, covering the face (`high`) against a blow. */
  private holdFists(high = true) {
    this.root.updateWorldMatrix(true, false);
    const y = high ? 1.62 : 1.5,
      z = high ? -0.24 : -0.33;
    this.root.localToWorld(
      this.guardPoint.set(-0.12, y + (high ? 0 : 0.03), z - (high ? 0 : 0.07)),
    );
    this.reach('l', this.guardPoint, this.own(-1, -1, 0, this.guardPole), 0.9);
    this.root.localToWorld(this.guardPoint.set(0.12, y, z));
    this.reach('r', this.guardPoint, this.own(1, -1, 0, this.guardPole), 0.9);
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
      if (!extra.dead && extra.sling !== undefined) this.reachBack(extra.sling);
      if (!extra.dead && extra.bow && !extra.move && !extra.flinch)
        this.holdBow(extra.bow, extra.pitch ?? 0);
      else if (!extra.dead && extra.move?.act) this.act(extra.move, !!extra.sword);
      else if (!extra.dead && extra.sword && !armed) this.holdSword(extra);
      else if (!extra.dead && extra.block && !extra.move) this.holdFists();
      else if (!extra.dead && extra.stance === 'fists' && !extra.move && !extra.flinch)
        this.holdFists(false);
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
   * Turn a joint on top of this frame's animation (call after `pose`), about one of the
   * avatar's own axes: side to side (x, tips it forward or back), up (y, swings it left or
   * right) or front to back (z, raises it out to the side; positive toward the avatar's
   * right). Scripted people (Dr. Krosto) build their gestures from these.
   */
  turn(name: string, angle: number, axis: 'x' | 'y' | 'z' = 'x') {
    const bone = this.joints.get(name)?.bone;
    if (!bone || !angle) return;
    this.root.getWorldQuaternion(this.aimWorld);
    this.aimAxis
      .set(+(axis === 'x'), +(axis === 'y'), +(axis === 'z'))
      .applyQuaternion(this.aimWorld);
    this.delta.setFromAxisAngle(this.aimAxis, angle);
    this.rotateWorld(bone, this.delta);
  }
  /** Straighten the fingers the animation holds curled: the whole hand, or one to point with. */
  straighten(side: 'l' | 'r', weight: number, which: 'hand' | 'index' | 'peace' = 'hand') {
    const fingers = {
      hand: ['thumb', 'index', 'middle', 'ring', 'pinky'],
      index: ['index'],
      peace: ['index', 'middle'],
    }[which];
    for (const finger of fingers)
      for (const part of ['01', '02', '03']) {
        const joint = this.joints.get(`${finger}_${part}_${side}`);
        if (!joint) continue;
        this.keep(joint.bone);
        joint.bone.quaternion.slerp(joint.rest, weight);
      }
  }
  /**
   * Close a hand round something: how far each joint of the fingers bends (radians, from the
   * knuckle out), and how far the thumb comes across to meet them. Call after `aimHand`, with
   * the same directions.
   */
  clasp(
    side: 'l' | 'r',
    fingers: THREE.Vector3,
    palm: THREE.Vector3,
    bend: readonly [number, number, number],
    thumb: readonly [number, number, number],
  ) {
    this.straighten(side, 1);
    const across = this.ik[3].crossVectors(fingers, palm).normalize();
    const curl = this.ik[4].copy(across);
    ['index', 'middle', 'ring', 'pinky'].forEach((finger, i) =>
      bend.forEach((angle, part) => {
        const bone = this.joints.get(`${finger}_0${part + 1}_${side}`)?.bone;
        // The little finger closes a touch further than the first.
        if (bone) this.rotateWorld(bone, this.delta.setFromAxisAngle(curl, angle * (1 + i * 0.05)));
      }),
    );
    // The thumb: swung in front of the palm, then bent the way the fingers point.
    const [swing, first, last] = thumb;
    const base = this.joints.get(`thumb_01_${side}`)?.bone;
    const sign = side === 'r' ? 1 : -1;
    if (base)
      this.rotateWorld(
        base,
        this.delta.setFromAxisAngle(this.ik[5].copy(fingers).normalize(), swing * sign),
      );
    for (const [part, angle] of [
      [2, first],
      [3, last],
    ] as const) {
      const bone = this.joints.get(`thumb_0${part}_${side}`)?.bone;
      if (bone) this.rotateWorld(bone, this.delta.setFromAxisAngle(curl, -angle));
    }
  }
  /** Remember what the animation had set, to be put back before the next pose. */
  private keep(bone: THREE.Bone) {
    if (this.turned.has(bone)) return;
    let saved = this.untouched.get(bone);
    if (!saved) this.untouched.set(bone, (saved = new THREE.Quaternion()));
    saved.copy(bone.quaternion);
    this.turned.add(bone);
  }
  /** Rotate a joint by a world-space rotation, remembering what the animation had set. */
  private rotateWorld(bone: THREE.Bone, delta: THREE.Quaternion) {
    this.keep(bone);
    bone.parent!.getWorldQuaternion(this.aimParent);
    this.rotation.copy(this.aimParent).invert().multiply(delta).multiply(this.aimParent);
    bone.quaternion.premultiply(this.rotation);
  }
  private readonly ik = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
  private readonly basis = new THREE.Matrix4();
  private readonly handWorld = new THREE.Quaternion();
  /**
   * Turn a hand so its fingers point along `fingers` and its palm faces `palm` (world
   * directions), blended over this frame's pose by `weight`. Call after `reach`.
   */
  aimHand(side: 'l' | 'r', fingers: THREE.Vector3, palm: THREE.Vector3, weight = 1) {
    const hand = this.joints.get(`hand_${side}`)?.bone;
    if (!hand || weight <= 0) return;
    // In this rig a hand's fingers run along its +y and its palm faces -z.
    const y = this.ik[0].copy(fingers).normalize();
    const z = this.ik[1].copy(palm).negate();
    z.addScaledVector(y, -z.dot(y)).normalize();
    const x = this.ik[2].crossVectors(y, z);
    this.basis.makeBasis(x, y, z);
    this.ikTurn.setFromRotationMatrix(this.basis);
    hand.updateWorldMatrix(true, false);
    hand.getWorldQuaternion(this.handWorld);
    this.ikTurn.multiply(this.handWorld.invert());
    this.ikTurn.slerp(this.identity, 1 - weight);
    this.rotateWorld(hand, this.ikTurn);
  }
  private readonly ikTurn = new THREE.Quaternion();
  private readonly identity = new THREE.Quaternion();
  /**
   * Bring a hand to a point in the world (two-joint IK over this frame's pose), with the
   * elbow bending toward `pole` (a world direction). `weight` blends from the animation (0)
   * to the reach (1). Call after `pose`; the hand keeps the animation's own turn.
   */
  reach(side: 'l' | 'r', target: THREE.Vector3, pole: THREE.Vector3, weight = 1) {
    this.twoJoint(`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`, target, pole, weight);
  }
  /**
   * Put a foot on a point in the world (a footpeg, the ground), the knee bending toward
   * `pole`, like `reach` does for a hand.
   */
  plant(side: 'l' | 'r', target: THREE.Vector3, pole: THREE.Vector3, weight = 1) {
    this.twoJoint(`thigh_${side}`, `calf_${side}`, `foot_${side}`, target, pole, weight);
  }
  private twoJoint(
    first: string,
    second: string,
    end: string,
    target: THREE.Vector3,
    pole: THREE.Vector3,
    weight: number,
  ) {
    const upper = this.joints.get(first)?.bone;
    const lower = this.joints.get(second)?.bone;
    const hand = this.joints.get(end)?.bone;
    if (!upper || !lower || !hand || weight <= 0) return;
    const [a, b, c, direction, elbow, bend] = this.ik;
    hand.updateWorldMatrix(true, false);
    upper.getWorldPosition(a);
    lower.getWorldPosition(b);
    hand.getWorldPosition(c);
    const upperLength = a.distanceTo(b),
      lowerLength = b.distanceTo(c);
    direction.subVectors(target, a);
    const distance = THREE.MathUtils.clamp(
      direction.length(),
      Math.abs(upperLength - lowerLength) + 1e-3,
      upperLength + lowerLength - 1e-3,
    );
    direction.normalize();
    // The elbow: in the plane of shoulder, target and pole, at the law-of-cosines angle.
    bend.copy(pole).addScaledVector(direction, -pole.dot(direction));
    if (bend.lengthSq() < 1e-8) bend.set(0, -1, 0);
    bend.normalize();
    const cos =
      (upperLength * upperLength + distance * distance - lowerLength * lowerLength) /
      (2 * upperLength * distance);
    const angle = Math.acos(THREE.MathUtils.clamp(cos, -1, 1));
    elbow
      .copy(a)
      .addScaledVector(direction, Math.cos(angle) * upperLength)
      .addScaledVector(bend, Math.sin(angle) * upperLength);
    // Swing the upper arm onto the elbow, then the forearm onto the target.
    this.ikTurn.setFromUnitVectors(b.sub(a).normalize(), elbow.sub(a).normalize());
    this.ikTurn.slerp(this.identity, 1 - weight);
    this.rotateWorld(upper, this.ikTurn);
    hand.updateWorldMatrix(true, false);
    lower.getWorldPosition(b);
    hand.getWorldPosition(c);
    this.ikTurn.setFromUnitVectors(c.sub(b).normalize(), elbow.copy(target).sub(b).normalize());
    this.ikTurn.slerp(this.identity, 1 - weight);
    this.rotateWorld(lower, this.ikTurn);
  }
  /**
   * Sit still in a vehicle seat. On a bike's pillion a gun can be held and aimed
   * (`extra`: armed, aiming, attack, pitch); the arms are then the gun's, not the pose's.
   */
  seat(pose: SeatPose, dt: number, extra: Partial<RigState> = {}) {
    const seated = SEATED[pose];
    const armed = !!extra.armed;
    this.pose(0, 0, armed, extra.attack ?? 0, false, dt, {
      ...extra,
      clip: seated.clip,
      still: true,
    });
    if (!this.animator) return;
    for (const [joint, angle] of seated.turns)
      if (!armed || !/^(upperarm|lowerarm)_/.test(joint)) this.turn(joint, angle);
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
  /**
   * On a ladder: upright, hands on the rails and feet on the rungs. A hand reaches up a
   * rung as the opposite foot steps, as `phase` goes round.
   */
  ladder(phase: number, dt: number) {
    this.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop', still: true });
    if (!this.animator) return;
    const reach = Math.sin(phase);
    for (const [side, sign] of [
      ['l', -1],
      ['r', 1],
    ] as const) {
      const hand = 0.5 + 0.5 * reach * (side === 'l' ? 1 : -1);
      const step = 1 - hand;
      this.turn(`thigh_${side}`, sign * 0.08, 'z');
      this.turn(`thigh_${side}`, 0.35 + 0.95 * step);
      this.turn(`calf_${side}`, -0.45 - 1.05 * step);
      this.turn(`foot_${side}`, 0.3);
      this.turn(`upperarm_${side}`, -sign * 0.12, 'z');
      this.turn(`upperarm_${side}`, 1.75 + 0.7 * hand);
      this.turn(`lowerarm_${side}`, -0.95 + 0.6 * hand);
    }
    this.turn('spine_01', 0.05);
    this.turn('neck_01', 0.18);
  }
  /**
   * Falling: face down with arms and legs spread to the wind, or, as `open` goes to 1,
   * hanging upright under a canopy with a hand on each toggle.
   */
  skydive(time: number, open: number, dt: number) {
    this.pose(0, 0, false, 0, false, dt, { clip: 'Idle_Loop', still: true });
    if (!this.animator) return;
    const sway = Math.sin(time * 3.1) * 0.05;
    const flat = 1 - open;
    for (const [side, sign] of [
      ['l', -1],
      ['r', 1],
    ] as const) {
      const flutter = Math.sin(time * 9 + sign) * 0.04 * flat;
      this.turn(`upperarm_${side}`, sign * (1.45 * flat + flutter), 'z');
      this.turn(`upperarm_${side}`, 0.25 * flat + 2.35 * open + sway * open);
      this.turn(`lowerarm_${side}`, 0.75 * flat - 0.7 * open);
      this.turn(`thigh_${side}`, sign * (0.42 * flat + 0.08 * open), 'z');
      this.turn(`thigh_${side}`, -0.2 * flat + 0.32 * open + sway * sign);
      this.turn(`calf_${side}`, -0.75 * flat - 0.55 * open);
      this.turn(`foot_${side}`, -0.5 * flat - 0.25 * open);
    }
    this.turn('spine_01', -0.12 * flat);
    this.turn('neck_01', -0.35 * flat + 0.05 * open);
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
  /** A point given in a joint's own frame, in world space, as posed this frame. */
  jointPoint(name: string, local: THREE.Vector3, target: THREE.Vector3) {
    const bone = this.joints.get(name)?.bone;
    if (!bone) return null;
    bone.updateWorldMatrix(true, false);
    return target.copy(local).applyMatrix4(bone.matrixWorld);
  }
  /** The world rotation of a joint, as posed this frame. */
  jointRotation(name: string, target: THREE.Quaternion) {
    const bone = this.joints.get(name)?.bone;
    if (!bone) return null;
    bone.updateWorldMatrix(true, false);
    return bone.getWorldQuaternion(target);
  }
  /** Something modelled round the head in the bind pose (glasses), kept on the head. */
  wearOnHead(object: THREE.Object3D) {
    const anchor = new THREE.Group();
    anchor.applyMatrix4(this.bindHead);
    anchor.add(object);
    this.attachments.add(anchor);
    return anchor;
  }
  /** Something modelled round the body in the bind pose (an apron), moving with the chest. */
  wearOnChest(object: THREE.Object3D) {
    const anchor = new THREE.Group();
    anchor.applyMatrix4(this.bindChest);
    anchor.add(object);
    this.joints.get('spine_02')!.bone.add(anchor);
  }
  /** The eyes' box in the bind pose, for fitting glasses. */
  eyeBox() {
    let box: THREE.Box3 | null = null;
    this.model.traverse((object) => {
      if (object instanceof THREE.Mesh && /^Eyes/.test(object.name)) {
        object.geometry.computeBoundingBox();
        box = object.geometry.boundingBox!.clone();
      }
    });
    return box as THREE.Box3 | null;
  }
  get body() {
    return this.appearance.body;
  }
  /** What moves with the mouth, and how each part lies over the body as it was modelled. */
  faceMeshes() {
    const parts: { mesh: THREE.Mesh; place: THREE.Matrix4 }[] = [];
    if (this.bodyMesh) parts.push({ mesh: this.bodyMesh, place: new THREE.Matrix4() });
    if (!this.appearance.beard) return parts;
    const beard = this.hair.at(-1)!;
    beard.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh)) return;
      const place = new THREE.Matrix4();
      for (let o: THREE.Object3D = mesh; o !== beard; o = o.parent!) {
        o.updateMatrix();
        place.premultiply(o.matrix);
      }
      parts.push({ mesh, place });
    });
    return parts;
  }
  /** Between the lips, where `wearOnHead` puts things. */
  mouthPoint() {
    const eyes = this.eyeBox();
    const at = eyes?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3(0, 1.66, 0.1);
    return at.set(at.x, at.y - 0.085, (eyes?.max.z ?? 0.12) - 0.01);
  }
  private plastic = false;
  /** A shop mannequin: smooth pale plastic for skin, and no face or hair. */
  mannequin() {
    this.plastic = true;
    this.setAppearance({ ...this.appearance, hair: 'bald', beard: false });
    this.paint();
    this.applyFirstPerson();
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
