import * as THREE from 'three';
import type { City } from '../world/City.js';
import type { Position2D } from '../core/types.js';
import type { Avatar } from '../entities/Avatar.js';

/** How someone works at what stands on a mission's mark. */
export interface Task {
  /** Where they stand to it, and the way they face. */
  x: number;
  z: number;
  angle: number;
  /** Down on one knee, for what is low; otherwise their hands go on it here. */
  kneel: boolean;
  hands: THREE.Vector3;
}

/** Lower than this, it is worked at kneeling (m). */
const LOW = 0.62;
/** As high as hands comfortably work, and how far in front of the chest. */
const CHEST = 1.15,
  ARM = 0.42;

const box = new THREE.Box3();
/** Measure a prop where it was built, for `taskAt`; copies keep it. */
export function measure(prop: THREE.Object3D) {
  box.setFromObject(prop);
  prop.userData.size = [box.min.x, box.max.x, box.min.z, box.max.z, box.max.y];
  // A wheel or a lever is what they take hold of; both face the prop's front (+z).
  for (const { name, position } of prop.children)
    if (name === 'wheel' || name === 'lever')
      prop.userData.grip = [position.x, position.y + (name === 'lever' ? 0.12 : 0), position.z];
}
/** How to work at a prop standing at `at`, coming from `from`: on the side they come from. */
export function taskAt(prop: THREE.Object3D, at: THREE.Vector3, from: Position2D): Task | null {
  const size = prop.userData.size as [number, number, number, number, number] | undefined;
  if (!size) return null;
  const [x0, x1, z0, z1, top] = size;
  // Something as large as a wreck is worked at wherever they are.
  if (x1 - x0 > 5) return null;
  const grip = prop.userData.grip as [number, number, number] | undefined;
  if (grip) {
    const [x, y, z] = [at.x + grip[0], at.y + grip[1], at.z + grip[2]];
    return { x, z: z + ARM, angle: 0, kneel: false, hands: new THREE.Vector3(x, y, z) };
  }
  const mid = { x: at.x + (x0 + x1) / 2, z: at.z + (z0 + z1) / 2 };
  let dx = from.x - mid.x,
    dz = from.z - mid.z;
  const far = Math.hypot(dx, dz);
  if (far < 0.05) [dx, dz] = [0, 1];
  else [dx, dz] = [dx / far, dz / far];
  // From its middle to its edge, that way.
  const out = Math.min(
    (x1 - x0) / 2 / Math.max(1e-3, Math.abs(dx)),
    (z1 - z0) / 2 / Math.max(1e-3, Math.abs(dz)),
  );
  const stand = out + ARM;
  return {
    x: mid.x + dx * stand,
    z: mid.z + dz * stand,
    angle: Math.atan2(dx, dz),
    kneel: top < LOW,
    hands: new THREE.Vector3(mid.x + dx * out, at.y + Math.min(CHEST, top), mid.z + dz * out),
  };
}
/** What the body does meanwhile. */
export const taskClip = (task: Task) => (task.kneel ? 'Fixing_Kneeling' : 'Idle_Loop');

const hand = new THREE.Vector3(),
  pole = new THREE.Vector3(),
  fingers = new THREE.Vector3(),
  palm = new THREE.Vector3();
/** After the pose: both hands on it, and busy. */
export function handsOn(avatar: Avatar, task: Task, time: number) {
  if (task.kneel) return;
  const ahead = { x: -Math.sin(task.angle), z: -Math.cos(task.angle) };
  for (const side of ['l', 'r'] as const) {
    const way = side === 'r' ? 1 : -1;
    const across = way * (0.13 + Math.sin(time * 3.1 + way) * 0.03);
    hand.copy(task.hands);
    hand.x += -ahead.z * across - ahead.x * 0.06;
    hand.z += ahead.x * across - ahead.z * 0.06;
    hand.y += 0.04 + Math.sin(time * 5.3 + way * 1.4) * 0.025;
    pole.set(-ahead.z * way * 0.7, -0.8, ahead.x * way * 0.7);
    avatar.reach(side, hand, pole);
    fingers.set(ahead.x, -0.25, ahead.z);
    palm.set(ahead.x * 0.3, -1, ahead.z * 0.3);
    avatar.aimHand(side, fingers, palm, 0.8);
  }
}

/** Walking pace over the last steps to it (m/s). */
const STEP = 2.4;
/** Bring a body up to its work. True once it is there. */
export function stepUp(
  body: { x: number; y: number; z: number },
  task: Task,
  dt: number,
  city: Pick<City, 'resolve'>,
) {
  const dx = task.x - body.x,
    dz = task.z - body.z,
    far = Math.hypot(dx, dz);
  const step = Math.min(1, (STEP * dt) / Math.max(1e-3, far));
  const next = { x: body.x + dx * step, z: body.z + dz * step };
  city.resolve(next, 0.35, 0, 0, body.y);
  body.x = next.x;
  body.z = next.z;
  return far < 0.25;
}
