import * as THREE from 'three';
import { foodById } from '../../../shared/fair.js';
import type { Avatar } from '../../entities/Avatar.js';

/**
 * How each thing sold at the fair is held and brought to the lips. What is in the hand has
 * its origin where it is gripped and stands along y; everything here is in the frame of
 * whoever holds it: x to their right, y up, −z ahead.
 */
interface Hold {
  /** Held in a fist or round its sides, or lying on the open palm. */
  way: 'wrap' | 'palm';
  /** From the middle of the thing to the skin of the palm, m. */
  out: number;
  /** How much lower than the middle of the thing the hand is, m. */
  under?: number;
  /** How far each finger joint bends, and the thumb. */
  bend: readonly [number, number, number];
  thumb: readonly [number, number, number];
  /** What touches the lips, with `eaten` bites gone: from the grip, before it is tipped. */
  lip(eaten: number): readonly [number, number, number];
  /** How far it is tipped toward the mouth at a bite, rad. */
  tip(eaten: number): number;
}
const stick = (lip: (eaten: number) => number, tilt = 0.75): Hold => ({
  way: 'wrap',
  out: 0.012,
  bend: [1.25, 1.5, 0.9],
  thumb: [0.9, 0.35, 0.5],
  lip: (eaten) => [0, lip(eaten) + 0.014, 0.004],
  tip: () => tilt,
});
const HOLDS: Record<string, Hold> = {
  tanghulu: stick((eaten) => 0.052 + (5 - eaten) * 0.0275, 0.95),
  skewers: stick((eaten) => 0.06 + (4 - eaten) * 0.027, 0.95),
  sugardragon: stick((eaten) => 0.16 - eaten * 0.03, 0.6),
  candyfloss: stick((eaten) => 0.27 - eaten * 0.02, 0.35),
  pinwheel: stick(() => 0.2),
  sparkler: stick(() => 0.2),
  balloon: stick(() => 0.2),
  jianbing: {
    way: 'wrap',
    out: 0.046,
    bend: [0.62, 0.72, 0.45],
    thumb: [1.15, 0.1, 0.25],
    lip: (eaten) => [0, 0.115 - eaten * 0.022, 0.004],
    tip: () => 0.55,
  },
  mooncake: {
    way: 'wrap',
    out: 0.036,
    bend: [0.75, 0.8, 0.5],
    thumb: [1.1, 0.15, 0.35],
    lip: () => [0, 0.05, 0.012],
    tip: () => 0.35,
  },
  chiya: {
    // Fingers round the cup, the thumb on the other side; the rim comes to the lips and it
    // is tipped as far as what is left in it needs: twice, and it is empty.
    way: 'wrap',
    out: 0.045,
    under: 0.02,
    bend: [0.8, 0.85, 0.5],
    thumb: [1.15, -0.25, -0.45],
    lip: (eaten) => [0, eaten < 1 ? 0.037 : 0.042, 0.035],
    tip: (eaten) => (eaten < 1 ? 0.8 : 1.12),
  },
  baozi: {
    way: 'palm',
    out: 0.014,
    bend: [0.42, 0.5, 0.35],
    thumb: [0.45, 0, 0.2],
    lip: (eaten) => [0, 0.034, 0.042 - eaten * 0.012],
    tip: () => 0.4,
  },
  xiaolongbao: {
    way: 'palm',
    out: 0.014,
    bend: [0.12, 0.2, 0.15],
    thumb: [0.3, 0, 0.1],
    lip: () => [0, 0.045, 0.06],
    tip: () => 0.3,
  },
  noodles: {
    way: 'palm',
    out: 0.014,
    bend: [0.3, 0.3, 0.2],
    thumb: [0.4, 0, 0.1],
    lip: () => [0, 0.056, 0.082],
    tip: (eaten) => 0.35 + eaten * 0.08,
  },
};
/** From the head's joint to between the lips, m. */
const LIPS = new THREE.Vector3(0, 0.014, -0.114);
/** How far from the wrist the middle of the grip lies, along the fingers, m. */
const REACH = { wrap: 0.088, palm: 0.092 };
/** The palm itself, from the bones to the skin, m. */
const SKIN = 0.018;

const mouth = new THREE.Vector3(),
  lips = new THREE.Vector3(),
  centre = new THREE.Vector3(),
  rest = new THREE.Vector3(),
  fingers = new THREE.Vector3(),
  palm = new THREE.Vector3(),
  hand = new THREE.Vector3(),
  pole = new THREE.Vector3(),
  tipped = new THREE.Quaternion(),
  world = new THREE.Quaternion(),
  parent = new THREE.Quaternion(),
  down = new THREE.Vector3(),
  X = new THREE.Vector3(1, 0, 0);
const smooth = THREE.MathUtils.smoothstep;

/** Seconds a bite takes, and the moment in it when the food is bitten. */
export const BITE = { length: 2.8, at: 1.55 };
/** How far up to the mouth the hand is, `t` seconds into a bite. */
export const lifted = (t: number) => smooth(t, 0.2, 1.05) * (1 - smooth(t, 1.85, 2.7));
export const isHeld = (id: string) => id in HOLDS;

/**
 * Hold something in the right hand, and take a bite of it `t` seconds in (none: just carry
 * it). Call after posing the body. `grip` is what the thing hangs in, on the hand.
 */
export function holdFood(
  avatar: Avatar,
  grip: THREE.Object3D,
  id: string,
  eaten: number,
  t = -1,
  seated = false,
) {
  const hold = HOLDS[id];
  if (!hold) return false;
  const lift = t < 0 ? 0 : lifted(t);
  const { root } = avatar;
  root.updateWorldMatrix(true, false);
  if (!avatar.headPosition(mouth)) return false;
  const size = root.scale.x || 1;
  // The bite that is being taken, not the one already gone once the teeth have met.
  const bite = Math.max(0, t > BITE.at ? eaten - 1 : eaten);
  // A cup is only tipped once it is at the lips.
  const drink = !!foodById(id)?.drink;
  const tip =
    t < 0
      ? 0
      : hold.tip(bite) * (drink ? smooth(t, 0.85, 1.4) * (1 - smooth(t, 1.75, 2.15)) : lift);
  // Chin up for a drink, a nod to a bite, and some chewing after; the lips go with the head.
  const nod =
    t < 0
      ? 0
      : drink
        ? tip * 0.22
        : -0.1 * lift + (t > BITE.at + 0.4 ? Math.max(0, Math.sin(t * 13)) * 0.03 : 0);
  avatar.turn('Head', nod);
  root.worldToLocal(mouth).add(lips.copy(LIPS).applyAxisAngle(X, nod));
  tipped.setFromAxisAngle(X, tip);
  const [x, y, z] = hold.lip(bite);
  centre.set(x, y, z).applyQuaternion(tipped).negate().add(mouth);
  rest.set(
    hold.way === 'palm' ? 0.13 : 0.19,
    seated ? 1 : 1.14,
    hold.way === 'palm' ? -0.34 : -0.33,
  );
  // Out in front on the way up, so that nothing passes through the chest or chin.
  centre.lerpVectors(rest, centre, lift);
  centre.z -= Math.sin(lift * Math.PI) * 0.05;
  if (hold.way === 'wrap') {
    fingers.set(-0.42, 0.06, -0.9).normalize();
    palm.set(-0.9, 0, 0.42).normalize();
  } else {
    fingers.set(-0.62, 0.02, -0.78).normalize();
    palm.set(0, 1, 0);
  }
  fingers.applyQuaternion(tipped);
  palm.applyQuaternion(tipped);
  // Lengths of the body shrink with it; the thing in the hand does not.
  hand
    .copy(centre)
    .addScaledVector(fingers, -REACH[hold.way])
    .addScaledVector(palm, -(SKIN + hold.out / size))
    .addScaledVector(down.set(0, -1, 0).applyQuaternion(tipped), (hold.under ?? 0) / size);
  root.localToWorld(hand);
  root.getWorldQuaternion(world);
  pole.set(0.75, -1, 0.3).applyQuaternion(world);
  avatar.reach('r', hand, pole);
  fingers.applyQuaternion(world);
  palm.applyQuaternion(world);
  avatar.aimHand('r', fingers, palm);
  avatar.clasp('r', fingers, palm, hold.bend, hold.thumb);
  // The thing stands as it should, whatever the wrist did, and sits in the fingers.
  const on = grip.parent!;
  on.updateWorldMatrix(true, false);
  on.getWorldQuaternion(parent);
  grip.quaternion.copy(parent.invert()).multiply(world).multiply(tipped);
  grip.position.copy(root.localToWorld(centre));
  on.worldToLocal(grip.position);
  return true;
}
