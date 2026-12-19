import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';

const upper = (name: string) =>
  /^(spine|neck|Head|clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/.test(name);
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
}

export class RigAnimator {
  readonly mixer: THREE.AnimationMixer;
  readonly clips: Map<string, THREE.AnimationClip>;
  private base: THREE.AnimationAction | null = null;
  private overlay: THREE.AnimationAction | null = null;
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
  private action(name: string, layer: 'full' | 'lower' | 'upper') {
    const key = `${name}:${layer}`;
    if (!this.clips.has(key)) {
      const source = this.clips.get(name) ?? this.clips.get('Idle_Loop')!;
      this.clips.set(
        key,
        new THREE.AnimationClip(
          key,
          source.duration,
          source.tracks.filter(
            (track) => layer === 'full' || upper(track.name) === (layer === 'upper'),
          ),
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
    const engaged = !!(state.armed || state.sword || state.attack);
    const name = state.dead
      ? 'Death01'
      : state.airborne
        ? 'Jump_Loop'
        : state.speed > 8
          ? 'Sprint_Loop'
          : state.speed > 3
            ? 'Jog_Fwd_Loop'
            : state.speed > 0.15
              ? (state.walk ?? 'Walk_Loop')
              : (state.clip ?? 'Idle_Loop');
    this.current = name;
    this.base = this.transition(
      this.base,
      this.action(name, engaged && !state.dead ? 'lower' : 'full'),
      !!state.dead || (!!state.once && name === state.clip),
    );
    if (state.still) this.base!.timeScale = 0;
    else if (!state.dead && state.speed > 0.15 && !state.airborne)
      this.base!.timeScale = THREE.MathUtils.clamp(
        state.speed / (state.speed > 8 ? 10 : state.speed > 3 ? 6 : 1.5),
        0.65,
        1.45,
      );
    const overlay =
      state.dead || !engaged
        ? null
        : state.reload
          ? 'Pistol_Reload'
          : state.attack
            ? state.sword
              ? 'Sword_Attack'
              : state.armed
                ? 'Pistol_Shoot'
                : 'Punch_Cross'
            : state.sword
              ? 'Sword_Idle'
              : state.aiming
                ? 'Pistol_Aim_Neutral'
                : 'Pistol_Idle_Loop';
    this.overlay = this.transition(
      this.overlay,
      overlay ? this.action(overlay, 'upper') : null,
      overlay === 'Pistol_Aim_Neutral',
    );
    this.mixer.update(dt);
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
