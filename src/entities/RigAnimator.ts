import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import type { MovePose } from '../game/Melee.js';

const upper = (name: string) =>
  /^(spine|neck|Head|clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/.test(name);
/** The arms alone, from the shoulders down: the spine stays with the legs. */
const arms = (name: string) =>
  /^(clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/.test(name);
/** The right hand and its fingers: the grip on a sword. */
const grip = (name: string) => /^(hand|index|middle|ring|pinky|thumb)[^.]*_r\./.test(name);
/**
 * Which tracks of a clip a layer plays. Layers that play together never share a track,
 * since the mixer would average them: lower+upper, body+arms, rest+grip.
 */
type Layer = 'full' | 'lower' | 'upper' | 'body' | 'arms' | 'rest' | 'grip';
const LAYERS: Record<Layer, (track: string) => boolean> = {
  full: () => true,
  lower: (track) => !upper(track),
  upper,
  body: (track) => !arms(track),
  arms,
  rest: (track) => !grip(track),
  grip,
};
/** The layer played under each overlay. */
const UNDER: Record<Layer, Layer> = {
  full: 'full',
  upper: 'lower',
  lower: 'upper',
  arms: 'body',
  body: 'arms',
  grip: 'rest',
  rest: 'grip',
};
/** Apply bind-relative rotation tracks while retaining each character's bone lengths. */
export function retargetClips(
  source: THREE.Object3D,
  target: THREE.Object3D,
  clips: THREE.AnimationClip[],
) {
  const q = new THREE.Quaternion(),
    delta = new THREE.Quaternion();
  const sourcePelvis = source.getObjectByName('pelvis');
  const targetPelvis = target.getObjectByName('pelvis');
  const ratio =
    sourcePelvis && targetPelvis
      ? targetPelvis.position.length() / sourcePelvis.position.length()
      : 1;
  return clips.map((clip) => {
    const tracks: THREE.KeyframeTrack[] = [];
    for (const track of clip.tracks) {
      const split = track.name.lastIndexOf('.'),
        name = track.name.slice(0, split),
        property = track.name.slice(split + 1);
      const from = source.getObjectByName(name),
        to = target.getObjectByName(name);
      if (!from || !to || name === 'root') continue;
      if (property === 'quaternion') {
        const values = new Float32Array(track.values.length);
        delta.copy(from.quaternion).invert();
        for (let i = 0; i < values.length; i += 4) {
          q.fromArray(track.values, i)
            .premultiply(delta)
            .premultiply(to.quaternion)
            .normalize()
            .toArray(values, i);
        }
        tracks.push(
          new THREE.QuaternionKeyframeTrack(
            track.name,
            track.times,
            values,
            track.getInterpolation(),
          ),
        );
      } else if (property === 'position' && name === 'pelvis') {
        const values = new Float32Array(track.values.length);
        for (let i = 0; i < values.length; i++)
          values[i] =
            to.position.getComponent(i % 3) +
            (track.values[i] - from.position.getComponent(i % 3)) * ratio;
        tracks.push(
          new THREE.VectorKeyframeTrack(track.name, track.times, values, track.getInterpolation()),
        );
      }
    }
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
  });
}

export interface RigState {
  speed: number;
  airborne?: boolean;
  armed?: boolean;
  sword?: boolean;
  aiming?: boolean;
  reload?: boolean;
  attack?: number;
  dead?: boolean;
  pitch?: number;
  /** Full-body loop to play while standing still, such as talking or cowering. */
  clip?: string | undefined;
  /** Hold the clip on its first frame, as a still pose (seated in a vehicle). */
  still?: boolean;
  /** Play the clip once and hold its last frame (sitting down, standing up). */
  once?: boolean;
  /** The walk to use at walking speeds, for someone with their own gait. */
  walk?: string;
  /**
   * A melee move or dodge, posed at a given time of its clip: the whole body, or from the
   * waist up while the legs keep walking (`body` false).
   */
  move?: MovePose | undefined;
  /** The guard up against a blow: the blade raised across, or the fists by the face. */
  block?: boolean | undefined;
  /** In a fighting stance: a sword held ready, or fists up. */
  stance?: 'sword' | 'fists' | undefined;
  /** A flinch from a blow taken, posed at a given time. */
  flinch?: { clip: string; time: number } | undefined;
  /** A bow in the left hand: how far drawn, whether held up to shoot, an arrow on the string. */
  bow?: { draw: number; raised: boolean; nocked: boolean } | undefined;
  /** Reaching over the shoulder for what is on the back, 0 to 1. */
  sling?: number | undefined;
  /** Seconds since leaving the ground (the leap) and since landing (soaking it up). */
  leap?: number | undefined;
  landing?: number | undefined;
}

export class RigAnimator {
  readonly mixer: THREE.AnimationMixer;
  readonly clips: Map<string, THREE.AnimationClip>;
  private base: THREE.AnimationAction | null = null;
  private overlay: THREE.AnimationAction | null = null;
  /** A second gait blended under the base, to soften a stance (see update). */
  private support: THREE.AnimationAction | null = null;
  current = 'Idle_Loop';
  constructor(
    readonly model: THREE.Object3D,
    assets: ReferenceAssets,
    key: string,
  ) {
    this.mixer = new THREE.AnimationMixer(model);
    let clips = assets.retargeted.get(key);
    if (!clips) {
      clips = retargetClips(assets.animationSource!, model, assets.animations);
      assets.retargeted.set(key, clips);
    }
    this.clips = new Map(clips.map((clip) => [clip.name, clip]));
  }
  private action(name: string, layer: Layer) {
    const key = `${name}:${layer}`;
    if (!this.clips.has(key)) {
      const source = this.clips.get(name) ?? this.clips.get('Idle_Loop')!;
      const keep = LAYERS[layer];
      this.clips.set(
        key,
        new THREE.AnimationClip(
          key,
          source.duration,
          source.tracks.filter((track) => keep(track.name)),
        ),
      );
    }
    return this.mixer.clipAction(this.clips.get(key)!);
  }
  private transition(
    previous: THREE.AnimationAction | null,
    next: THREE.AnimationAction | null,
    once = false,
  ) {
    if (previous === next) return next;
    previous?.fadeOut(0.16);
    if (next) {
      next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1);
      next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = once;
      next.fadeIn(0.16).play();
    }
    return next;
  }
  update(dt: number, state: RigState) {
    const moving = state.speed > 0.15 && !state.airborne;
    const move = state.dead ? undefined : state.move;
    // The legs: a whole-body move, the fighting stance, a leap or landing, or the gait.
    let name: string;
    let time: number | undefined;
    if (state.dead) name = 'Death01';
    else if (move && (move.body || !moving)) {
      name = move.clip;
      time = move.time;
    } else if (state.airborne) {
      name = state.leap !== undefined && state.leap < 0.45 ? 'Jump_Start' : 'Jump_Loop';
      if (name === 'Jump_Start') time = 0.06 + state.leap! * 1.2;
    } else if (state.speed > 8) name = 'Sprint_Loop';
    else if (state.speed > 3.9) name = 'Jog_Fwd_Loop';
    else if (moving) name = state.walk ?? 'Walk_Loop';
    else if (state.landing !== undefined && state.landing < 0.5) {
      name = 'Jump_Land';
      time = 0.04 + state.landing * 1.1;
    } else if (state.stance === 'sword' && !state.armed) name = 'Sword_Idle';
    else if (state.stance === 'fists' && !state.armed) {
      // The guard is the jab's first frame, held: fists up by the chin.
      name = 'Punch_Jab';
      time = 0.05;
    } else name = state.clip ?? 'Idle_Loop';
    this.current = name;
    // From the waist up: what the hands are doing over the legs.
    let overlay: string | null = null;
    let overlayTime: number | undefined;
    let layer: Layer = 'upper';
    const whole = name === move?.clip || name === 'Death01';
    if (state.dead || whole) overlay = null;
    else if (move) {
      overlay = move.clip;
      overlayTime = move.time;
    } else if (state.flinch) {
      overlay = state.flinch.clip;
      overlayTime = state.flinch.time;
    } else if (state.reload) overlay = 'Pistol_Reload';
    else if (state.armed || (state.attack && !state.sword))
      overlay = state.attack
        ? state.armed
          ? 'Pistol_Shoot'
          : 'Punch_Cross'
        : state.aiming
          ? 'Pistol_Aim_Neutral'
          : 'Pistol_Idle_Loop';
    else if (state.sword) {
      // Ready: the guard's arms over upright legs (standing, the whole stance). At ease:
      // only the hand's grip, over an ordinary walk.
      const ready = state.stance === 'sword';
      if (!ready || name !== 'Sword_Idle') overlay = 'Sword_Idle';
      layer = ready ? 'arms' : 'grip';
    } else if (state.stance === 'fists' && moving) {
      overlay = 'Punch_Jab';
      overlayTime = 0.05;
    }
    const once = !!state.dead || (!!state.once && name === state.clip);
    this.base = this.transition(
      this.base,
      this.action(name, overlay ? UNDER[layer] : 'full'),
      once,
    );
    if (time !== undefined) this.hold(this.base!, time);
    else if (state.still) this.base!.timeScale = 0;
    else if (!state.dead && moving)
      this.base!.timeScale = THREE.MathUtils.clamp(
        state.speed / (state.speed > 8 ? 10 : state.speed > 3.9 ? 6 : 1.9),
        0.65,
        1.85,
      );
    else this.base!.timeScale = 1;
    this.overlay = this.transition(
      this.overlay,
      overlay ? this.action(overlay, layer) : null,
      overlay === 'Pistol_Aim_Neutral',
    );
    // The sword stance is a deep crouch: standing, it is eased partway up toward the
    // idle (legs and back only; the guard's arms stay as they are).
    const support = name === 'Sword_Idle' && !overlay ? this.action('Idle_Loop', 'body') : null;
    if (support !== this.support) {
      this.support?.fadeOut(0.2);
      if (support && support !== this.base) {
        support.reset().setLoop(THREE.LoopRepeat, Infinity);
        support.weight = 0.75;
        support.fadeIn(0.2).play();
      }
      this.support = support;
    }
    if (this.overlay && overlayTime !== undefined) this.hold(this.overlay, overlayTime);
    else if (this.overlay) this.overlay.timeScale = 1;
    this.mixer.update(dt);
  }
  /** Pose an action at a set time of its clip, rather than letting it run. */
  private hold(action: THREE.AnimationAction, time: number) {
    action.timeScale = 0;
    action.time = Math.min(time, action.getClip().duration - 1e-3);
  }
  /** Bind the weapon socket against an actual aiming/holding pose. */
  socketRotation(sword = false) {
    const poses: { node: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion }[] = [];
    this.model.traverse((node) =>
      poses.push({ node, p: node.position.clone(), q: node.quaternion.clone() }),
    );
    const clip = this.clips.get(sword ? 'Sword_Idle' : 'Pistol_Aim_Neutral')!;
    const mixer = new THREE.AnimationMixer(this.model);
    mixer.clipAction(clip).play();
    mixer.update(0.05);
    this.model.updateWorldMatrix(true, true);
    const hand = this.model.getObjectByName('hand_r')!;
    const result = hand
      .getWorldQuaternion(new THREE.Quaternion())
      .invert()
      .multiply(this.model.parent!.getWorldQuaternion(new THREE.Quaternion()));
    mixer.stopAllAction();
    mixer.uncacheRoot(this.model);
    poses.forEach(({ node, p, q }) => {
      node.position.copy(p);
      node.quaternion.copy(q);
    });
    this.model.updateWorldMatrix(true, true);
    return result;
  }
  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}
