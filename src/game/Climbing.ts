import * as THREE from 'three';
import { angleDelta } from '../core/math.js';
import type { Input } from '../core/Input.js';
import type { Character } from '../entities/Character.js';
import type { City } from '../world/City.js';
import type { Species, Tree, TreeLimb } from '../world/Vegetation.js';
import { onLadder, RUNG, type Ladder } from '../world/Ladders.js';
import type { Prompt } from './Heists.js';

/** How a kind of tree climbs. */
interface Grip {
  /** Meters a second up the trunk, and the stamina that costs each second. */
  up: number;
  effort: number;
  /** Stamina each second just hanging on; negative where the branches give the feet a step. */
  hold: number;
  name: string;
}
export const GRIP: Partial<Record<Species, Grip>> = {
  broadleaf: { up: 0.85, effort: 7, hold: 1.5, name: 'tree' },
  // Whorl after whorl of branches, climbed like a ladder, with a step to rest on anywhere.
  conifer: { up: 1.05, effort: 5, hold: -4, name: 'pine' },
  // Bare and smooth: an inchworm hug all the way up to the fronds.
  palm: { up: 0.75, effort: 6, hold: 3, name: 'palm' },
};
/** The pelvis above the feet, holding on, and its distance from the bark. */
const HIP = 0.95,
  GAP = 0.2;
/** The body's origin above the feet, as Character places its avatar. */
const ROOT = 0.28;
/** Where the pelvis sits, in the body's own frame, sitting on a branch. */
const SEAT = new THREE.Vector3(0, 0.5, 0.06);
/** The thinnest wood, by radius, that holds a grown person. */
const THIN = 0.065;
/** Grab the trunk from this close to the bark. */
export const REACH = 0.85;
/** Meters along the wood for one reach of each hand, and the pace around a trunk or along a branch. */
const STRIDE = 0.9,
  AROUND = 0.8,
  CRAWL = 0.6;

export type ClimbEvent = 'down' | 'slip' | 'thin' | 'top' | 'fell' | 'off' | 'on';
/** Up and down a ladder (m/s), faster with Shift; and the stamina each second it costs. */
const LADDER_UP = 1.7,
  LADDER_DOWN = 2.2,
  LADDER_HURRY = 1.7,
  LADDER_EFFORT = 2,
  LADDER_HURRY_EFFORT = 10,
  LADDER_REST = 6;
/** Grab a ladder from this close: at its foot, or standing where its top lets out. */
export const LADDER_REACH = 1.1;
const up = new THREE.Vector3(0, 1, 0);

const radiusAt = (limb: TreeLimb, s: number) =>
  limb.r0 + (limb.r1 - limb.r0) * THREE.MathUtils.clamp(s / limb.length, 0, 1);
const heading = (limb: TreeLimb) => Math.atan2(limb.axis.z, limb.axis.x);

/**
 * Climbing a tree, along the wood it is really made of: around and up the trunk, out along
 * the thicker branches on hands and knees, sitting in a fork, resting on a pine's whorls.
 * Hands-over-hands costs stamina; a trunk climber whose stamina runs out loses their grip.
 */
export class Climb {
  tree: Tree | null = null;
  /** A ladder held instead of a tree, the feet's height on it, and a climb off the top. */
  ladder: Ladder | null = null;
  feet = 0;
  private stepping: 'on' | 'off' | null = null;
  /** The limb held, how far along it the pelvis is, and which side of a trunk. */
  limb = 0;
  s = 0;
  side = 0;
  perched = false;
  /** Hand-over-hand cycle, and the pace along the wood this frame (m/s, up positive). */
  phase = 0;
  rate = 0;
  private noted = false;
  private blend = 0;
  private blendTime = 1;
  private readonly fromPosition = new THREE.Vector3();
  private readonly fromRotation = new THREE.Quaternion();
  private readonly placed = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly n = new THREE.Vector3();
  private readonly x = new THREE.Vector3();
  private readonly z = new THREE.Vector3();
  private readonly point = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  get active() {
    return !!this.tree || !!this.ladder;
  }
  private get held() {
    return this.tree!.limbs[this.limb];
  }
  /** The lowest the pelvis goes on a limb before the feet touch the ground or the trunk. */
  private sMin(i: number) {
    const limb = this.tree!.limbs[i];
    if (limb.parent >= 0) return limb.trunk ? 0 : 0.25;
    return (this.tree!.y + HIP + 0.02 - limb.from.y) / Math.max(0.3, limb.axis.y);
  }
  /** The highest: the fork, the crown, or where the wood gets too thin. */
  sMax(i: number) {
    const limbs = this.tree!.limbs,
      limb = limbs[i];
    if (limb.children.some((c) => limbs[c].trunk)) return limb.length;
    let max = limb.length - (limb.children.length ? 0.45 : 0.35);
    if (limb.r1 < THIN) max = Math.min(max, (limb.length * (limb.r0 - THIN)) / (limb.r0 - limb.r1));
    return max;
  }
  /** Where to go from the top of a limb: on up the trunk, or out along the branch on this side. */
  private next(limb: TreeLimb) {
    const limbs = this.tree!.limbs;
    const trunk = limb.children.find((c) => limbs[c].trunk);
    if (trunk !== undefined) return trunk;
    let best = -1,
      gap = Infinity;
    for (const c of limb.children) {
      const d = Math.abs(angleDelta(this.side, heading(limbs[c])));
      if (d < gap) {
        gap = d;
        best = c;
      }
    }
    return best >= 0 && this.sMax(best) > 0.6 ? best : -1;
  }
  /** Whether sitting is possible here: on a branch, in a fork, or in a palm's crown. */
  private perchHere() {
    const limb = this.held;
    if (!limb.trunk) return this.s > 0.3;
    if (this.s < this.sMax(this.limb) - 0.05) return false;
    return limb.children.length ? this.next(limb) >= 0 : this.tree!.species === 'palm';
  }
  /** Out from the wood toward the climber: the chosen side of a trunk, the top of a branch. */
  private normal(limb: TreeLimb, target: THREE.Vector3) {
    if (limb.trunk) target.set(Math.cos(this.side), 0, Math.sin(this.side));
    else target.copy(up);
    return target.addScaledVector(limb.axis, -target.dot(limb.axis)).normalize();
  }
  /** Take hold of a tree from the ground: a step up, or a leap that catches it higher. */
  grab(character: Character, tree: Tree, leap = false) {
    const trunk = tree.limbs[0];
    this.tree = tree;
    this.limb = 0;
    // A sapling or a stump has nothing above head height to climb.
    if (!GRIP[tree.species] || this.sMax(0) < this.sMin(0) + 0.4) {
      this.tree = null;
      return false;
    }
    this.perched = false;
    this.noted = false;
    this.side = Math.atan2(character.position.z - tree.z, character.position.x - tree.x);
    const pelvis = character.position.y - 0.3 + HIP;
    this.s = THREE.MathUtils.clamp(
      (pelvis - trunk.from.y) / trunk.axis.y + (leap ? 0.8 : 0.2),
      this.sMin(0) + 0.05,
      this.sMax(0),
    );
    if (leap) character.vitals.stamina = Math.max(0, character.vitals.stamina - 10);
    this.phase = 0;
    this.rate = 0;
    character.emote = null;
    character.speed = 0;
    character.verticalSpeed = 0;
    character.grounded = false;
    character.aiming = false;
    this.ease(character, leap ? 0.45 : 0.35);
    this.place(character, 0);
    character.climbing = this.pose();
    return true;
  }
  /** Blend from where the body is now into the next hold, instead of snapping. */
  private ease(character: Character, seconds: number) {
    this.fromPosition.copy(character.position);
    this.fromRotation.copy(character.mesh.quaternion);
    this.blend = this.blendTime = seconds;
  }
  update(
    dt: number,
    input: Input,
    character: Character,
    city: City,
    cameraAngle: number,
  ): ClimbEvent | null {
    if (this.ladder) return this.climbLadder(dt, input, character);
    if (!this.tree) return null;
    if (character.vitals.dead) {
      this.release(character, 0, 0, 0);
      return 'fell';
    }
    // Moved by something else (a respawn, a teleport): the climb is over.
    if (character.position.distanceToSquared(this.placed) > 2.25) {
      this.release(character, 0, 0, 0);
      return null;
    }
    const grip = GRIP[this.tree.species]!;
    let rate = 12,
      event: ClimbEvent | null = null;
    this.rate = 0;
    if (!this.perched) {
      const limb = this.held,
        trunk = limb.trunk;
      const ahead = input.throttle,
        sideways = trunk ? input.steer : 0;
      let ds = 0;
      if (ahead > 0 && !character.vitals.exhausted) {
        // Each pull of the arms lifts the body most in the middle of the stroke.
        ds = (trunk ? grip.up * (0.55 + 0.9 * Math.sin(this.phase) ** 2) : CRAWL) * dt;
        rate = trunk ? -grip.effort : -2;
      } else if (ahead < 0) {
        ds = -(trunk ? grip.up * 1.5 : CRAWL) * dt;
        rate = -1;
      } else rate = trunk ? -grip.hold : 4;
      if (sideways) {
        this.side += (sideways * AROUND * dt) / (radiusAt(limb, this.s) + GAP);
        rate = Math.min(rate, -grip.effort * 0.5);
      }
      this.s += ds;
      // The pace of the hands, signed by the way the climber goes along the wood.
      this.rate = ((Math.abs(ds) + Math.abs(sideways) * AROUND * dt) / dt) * (ds < 0 ? -1 : 1);
      this.phase += ((Math.abs(ds) + Math.abs(sideways) * AROUND * dt) * Math.PI * 2) / STRIDE;
      event = this.limits(character, city, ahead);
      if (!this.tree) return event;
    }
    character.vitals.update(dt, false, rate);
    if (!this.perched && this.held.trunk && character.vitals.stamina <= 0) {
      this.release(character, 0, 0, 0);
      return 'slip';
    }
    this.place(character, dt, cameraAngle);
    character.climbFrame(dt, input, this.pose());
    return event;
  }
  /** The ends of the limb held: on to the next one, back down, or off at the bottom. */
  private limits(character: Character, city: City, ahead: number): ClimbEvent | null {
    const tree = this.tree!,
      limb = this.held;
    const max = this.sMax(this.limb);
    if (this.s < max - 0.3) this.noted = false;
    if (this.s > max) {
      const next = ahead > 0 ? this.next(limb) : -1;
      if (next >= 0 && tree.limbs[next].trunk) {
        this.s -= limb.length;
        this.limb = next;
      } else if (next >= 0) {
        // Over the fork and out onto the branch on this side.
        this.limb = next;
        this.s = 0.45;
        this.phase = 0;
        this.ease(character, 0.6);
      } else {
        this.s = max;
        if (ahead > 0 && !this.noted) {
          this.noted = true;
          return tree.species === 'palm' && limb.trunk && !limb.children.length ? 'top' : 'thin';
        }
      }
      return null;
    }
    if (this.s >= this.sMin(this.limb)) return null;
    if (limb.parent < 0) {
      this.stepOff(character, city);
      return 'down';
    }
    const parent = tree.limbs[limb.parent];
    if (limb.trunk) {
      this.limb = limb.parent;
      this.s += parent.length;
    } else {
      // Back along the branch and onto the trunk, on the side it grows from.
      this.side = heading(limb);
      this.limb = limb.parent;
      this.s = this.sMax(this.limb);
      this.ease(character, 0.6);
    }
    return null;
  }
  /** Put the body on the wood: hugging a trunk, lying along a branch, or sitting. */
  private place(character: Character, dt: number, cameraAngle = character.angle) {
    const limb = this.held;
    const r = radiusAt(limb, this.s);
    this.point.copy(limb.from).addScaledVector(limb.axis, Math.max(0, this.s));
    if (this.perched) {
      let yaw: number;
      if (limb.trunk) {
        // In a palm's crown, looking out over the side climbed.
        this.point.copy(limb.to).y += 0.05;
        yaw = Math.atan2(-Math.cos(this.side), -Math.sin(this.side));
      } else {
        // Astride the branch, facing out along it.
        this.point.y += r + 0.03;
        yaw = Math.atan2(-limb.axis.x, -limb.axis.z);
      }
      if (character.aiming || character.attackPose > 0) yaw = cameraAngle;
      this.rotation.setFromAxisAngle(up, yaw);
      this.target
        .copy(SEAT)
        .applyQuaternion(this.rotation)
        .negate()
        .add(this.point)
        .addScaledVector(up, ROOT);
    } else {
      this.normal(limb, this.n);
      this.point.addScaledVector(this.n, r + GAP);
      // The body lies along the wood: head up the limb, chest to the bark.
      this.x.crossVectors(limb.axis, this.n).normalize();
      this.z.crossVectors(this.x, limb.axis);
      this.basis.makeBasis(this.x, limb.axis, this.z);
      this.rotation.setFromRotationMatrix(this.basis);
      this.target.copy(this.point).addScaledVector(limb.axis, ROOT - HIP);
    }
    if (this.blend > 0) {
      this.blend = Math.max(0, this.blend - dt);
      const t = THREE.MathUtils.smoothstep(1 - this.blend / this.blendTime, 0, 1);
      this.target.lerpVectors(this.fromPosition, this.target, t);
      this.rotation.slerpQuaternions(this.fromRotation, this.rotation, t);
    }
    character.position.copy(this.target);
    character.mesh.quaternion.copy(this.rotation);
    this.euler.setFromQuaternion(this.rotation, 'YXZ');
    character.angle = this.euler.y;
    character.speed = 0;
    character.verticalSpeed = 0;
    this.placed.copy(this.target);
  }
  /** What others are shown: sitting or holding, how the body is tipped, how high, how fast. */
  pose() {
    if (this.ladder)
      return {
        perch: false,
        pitch: 0,
        roll: 0,
        height: Math.max(0, this.feet - this.ladder.bottom),
        rate: this.rate,
        phase: this.phase,
        ladder: true,
      };
    const feet = this.placed.y - ROOT;
    return {
      perch: this.perched,
      pitch: this.euler.x,
      roll: this.euler.z,
      height: Math.max(0, feet - this.tree!.y),
      rate: this.rate,
      phase: this.phase,
    };
  }
  /** E: sit down, get back on the wood, or let go of the trunk (or the ladder). */
  interact(character: Character) {
    if (this.ladder) {
      if (this.stepping) return;
      const { nx, nz } = this.ladder;
      this.release(character, nx * 0.6, nz * 0.6, 0);
      return 'let-go';
    }
    if (!this.tree) return;
    if (this.perched) {
      this.perched = false;
      this.ease(character, 0.4);
      return 'hold';
    }
    if (this.perchHere()) {
      const limb = this.held;
      if (limb.trunk && limb.children.length) {
        this.limb = this.next(limb);
        this.s = 0.5;
      }
      this.perched = true;
      this.ease(character, 0.45);
      return 'sit';
    }
    this.normal(this.held, this.n);
    this.release(character, this.n.x * 0.6, this.n.z * 0.6, 0);
    return 'let-go';
  }
  /** Space: push off the trunk, or hop down from a branch the way the camera looks. */
  jump(character: Character, cameraAngle: number) {
    if (this.ladder) {
      if (this.stepping) return;
      const { nx, nz } = this.ladder;
      this.release(character, nx * 2.6, nz * 2.6, 2.6);
      return;
    }
    if (!this.tree) return;
    if (!this.perched && this.held.trunk) {
      this.normal(this.held, this.n);
      this.release(character, this.n.x * 3, this.n.z * 3, 3.2);
    } else this.release(character, -Math.sin(cameraAngle) * 2.4, -Math.cos(cameraAngle) * 2.4, 2.2);
  }
  /** Down at the foot of the trunk: stand up on the ground. */
  private stepOff(character: Character, city: City) {
    this.normal(this.held, this.n);
    const p = character.position;
    p.x += this.n.x * 0.15;
    p.z += this.n.z * 0.15;
    p.y = city.groundAt(p.x, p.z, p.y) + 0.3;
    this.release(character, 0, 0, 0);
    character.grounded = true;
  }
  /** Let go: upright again, falling or standing, with whatever push the hands gave. */
  release(character: Character, vx: number, vz: number, vy: number) {
    this.tree = null;
    this.ladder = null;
    this.stepping = null;
    this.perched = false;
    this.blend = 0;
    character.climbing = null;
    character.mesh.rotation.set(0, character.angle, 0);
    character.grounded = false;
    character.verticalSpeed = vy;
    character.drift.set(vx, 0, vz);
  }
  /** What the controls do right now. */
  prompt(stamina: number, exhausted: boolean): Prompt | null {
    if (this.ladder) return this.ladderPrompt(exhausted);
    if (!this.tree) return null;
    const limb = this.held;
    const tired = exhausted
      ? 'Too tired to climb higher · '
      : stamina < 25 && limb.trunk && (GRIP[this.tree.species]?.hold ?? 0) > 0
        ? 'Arms burning · '
        : '';
    if (this.perched)
      return {
        key: 'E',
        text: limb.trunk
          ? 'Resting in the fronds · E hold on · Space jump down'
          : 'Sitting on a branch · E hold on · Space jump down · aim from here',
      };
    if (!limb.trunk)
      return { key: 'E', text: `${tired}W/S along the branch · E sit · Space jump down` };
    if (this.perchHere() && limb.children.length)
      return {
        key: 'E',
        text: `${tired}W onto a branch · A/D pick one · E sit in the fork · Space jump off`,
      };
    if (this.perchHere())
      return { key: 'E', text: `${tired}E rest in the fronds · S climb down · Space jump off` };
    return { key: 'E', text: `${tired}W/S climb · A/D around · E let go · Space jump off` };
  }

  // ----- ladders ------------------------------------------------------------------------

  /**
   * Take hold of a ladder: from its foot, or from the top, swinging round onto the rungs
   * from the roof or landing it lets out on.
   */
  grabLadder(character: Character, ladder: Ladder, fromTop: boolean) {
    this.tree = null;
    this.ladder = ladder;
    this.perched = false;
    this.phase = 0;
    this.rate = 0;
    this.feet = fromTop
      ? ladder.top - RUNG
      : THREE.MathUtils.clamp(character.position.y - 0.3 + RUNG, ladder.bottom, ladder.top);
    this.stepping = fromTop ? 'on' : null;
    character.emote = null;
    character.speed = 0;
    character.verticalSpeed = 0;
    character.grounded = false;
    character.aiming = false;
    this.ease(character, fromTop ? 0.7 : 0.3);
    this.placeLadder(character, 0);
    character.climbing = this.pose();
  }
  private climbLadder(dt: number, input: Input, character: Character): ClimbEvent | null {
    const ladder = this.ladder!;
    if (character.vitals.dead) {
      this.release(character, 0, 0, 0);
      return 'fell';
    }
    if (character.position.distanceToSquared(this.placed) > 2.25) {
      this.release(character, 0, 0, 0);
      return null;
    }
    let rate = LADDER_REST,
      event: ClimbEvent | null = null;
    this.rate = 0;
    if (this.stepping === 'off') {
      // Over the top and onto the roof: the ease carries the body; then it stands.
      this.placeOff(character, dt);
      if (this.blend <= 0) {
        const exit = ladder.exit;
        character.position.set(exit.x, exit.y + 0.3, exit.z);
        this.release(character, 0, 0, 0);
        character.grounded = true;
        return 'off';
      }
      character.vitals.update(dt, false, rate);
      character.climbFrame(dt, input, this.pose());
      return null;
    }
    if (this.stepping === 'on' && this.blend <= 0) this.stepping = null;
    const ahead = this.stepping ? 0 : input.throttle;
    const hurry = input.boost && !character.vitals.exhausted && character.vitals.stamina > 0;
    let dy = 0;
    if (ahead > 0) {
      dy = LADDER_UP * (hurry ? LADDER_HURRY : 1) * dt;
      rate = hurry ? -LADDER_HURRY_EFFORT : -LADDER_EFFORT;
    } else if (ahead < 0) {
      dy = -LADDER_DOWN * (hurry ? LADDER_HURRY : 1) * dt;
      rate = hurry ? -LADDER_EFFORT : LADDER_REST * 0.5;
    }
    this.feet += dy;
    if (dt > 0) this.rate = dy / dt;
    this.phase += (Math.abs(dy) * Math.PI * 2) / (RUNG * 2);
    character.vitals.update(dt, false, rate);
    if (this.feet >= ladder.top) {
      this.feet = ladder.top;
      if (ahead > 0) {
        // Up and over: a step onto the roof or the landing.
        this.stepping = 'off';
        this.ease(character, 0.75);
        event = 'top';
      }
    } else if (this.feet <= ladder.bottom) {
      this.feet = ladder.bottom;
      if (ahead < 0) {
        onLadder(ladder, ladder.bottom, character.position);
        character.position.y = ladder.bottom + 0.3;
        this.release(character, 0, 0, 0);
        character.grounded = true;
        return 'down';
      }
    }
    this.placeLadder(character, dt);
    character.climbFrame(dt, input, this.pose());
    return event;
  }
  /** On the rungs, upright and facing the wall. */
  private placeLadder(character: Character, dt: number) {
    const ladder = this.ladder!;
    onLadder(ladder, this.feet + 0.3, this.target);
    this.rotation.setFromAxisAngle(up, Math.atan2(ladder.nx, ladder.nz));
    this.blendInto(character, dt);
  }
  /** Climbing off the top: from the last rung to where the ladder lets out. */
  private placeOff(character: Character, dt: number) {
    const exit = this.ladder!.exit;
    this.target.set(exit.x, exit.y + 0.3, exit.z);
    this.rotation.setFromAxisAngle(up, Math.atan2(this.ladder!.nx, this.ladder!.nz));
    // Lift the body over the parapet on the way, rather than through it.
    const t = this.blendTime > 0 ? 1 - this.blend / this.blendTime : 1;
    this.blendInto(character, dt);
    character.position.y += Math.sin(Math.min(1, t) * Math.PI) * 0.35;
    this.placed.copy(character.position);
    this.feet = character.position.y - 0.3;
  }
  private blendInto(character: Character, dt: number) {
    if (this.blend > 0) {
      this.blend = Math.max(0, this.blend - dt);
      const t = THREE.MathUtils.smoothstep(1 - this.blend / this.blendTime, 0, 1);
      this.target.lerpVectors(this.fromPosition, this.target, t);
      this.rotation.slerpQuaternions(this.fromRotation, this.rotation, t);
    }
    character.position.copy(this.target);
    character.mesh.quaternion.copy(this.rotation);
    this.euler.setFromQuaternion(this.rotation, 'YXZ');
    character.angle = this.euler.y;
    character.speed = 0;
    character.verticalSpeed = 0;
    this.placed.copy(this.target);
  }
  private ladderPrompt(exhausted: boolean): Prompt {
    const ladder = this.ladder!;
    if (this.stepping) return { key: 'W', text: 'Climbing over…' };
    const tired = exhausted ? 'Arms tired · ' : '';
    if (this.feet >= ladder.top - 0.01)
      return { key: 'W', text: `${tired}W climb off · S down · E let go · Space jump off` };
    if (this.feet <= ladder.bottom + 0.01)
      return { key: 'S', text: `${tired}W climb · S step off · E let go` };
    return { key: 'W', text: `${tired}W/S climb · Shift faster · E let go · Space jump off` };
  }
}
