import * as THREE from 'three';
import {
  BRIEFINGS,
  timeline,
  type Briefing as Script,
  type Gesture,
  type Shot,
} from '../../shared/briefings.js';
import type { CrewMission } from '../../shared/protocol.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { angleDelta, clamp, damp } from '../core/math.js';
import type { Position2D } from '../core/types.js';
import { Avatar } from '../entities/Avatar.js';
import type { Character } from '../entities/Character.js';
import { Mouth } from '../entities/Mouth.js';
import { Vehicle } from '../entities/Vehicle.js';
import type { VehicleKind } from '../entities/VehicleTypes.js';
import type { Multiplayer } from '../net/Multiplayer.js';
import { BriefScreen } from '../ui/BriefScreen.js';
import type { City } from '../world/City.js';
import { CAST, voiceOf } from './Cast.js';
import type { Dialogue } from './Dialogue.js';
import { glasses } from './Lab.js';
import { clear, stageAt, type Mark, type Stage } from './Staging.js';
import type { Voice } from './Voice.js';
import { FISTS } from './Weapons.js';

export interface BriefingWorld {
  readonly net: Multiplayer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly city: City;
  readonly character: Character;
  readonly dialogue: Dialogue;
  readonly voice: Voice;
  readonly focus: Position2D;
  readonly onFoot: boolean;
  readonly inCrew: boolean;
  assets(): ReferenceAssets | null;
  /** Put a vehicle's model on it. */
  dress(vehicle: Vehicle): void;
  /** Stand the player somewhere, facing a way. */
  place(at: Mark): void;
  /** It is over: hand the camera back and let the mission begin. */
  over(): void;
}

/** Nearer than this, whoever gives a mission is seen waiting at its marker (m). */
const WAITING = 60;
const EYES = 1.62;
const UP = new THREE.Vector3(0, 1, 0);
const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const facing = (from: Position2D, to: Position2D) => Math.atan2(from.x - to.x, from.z - to.z);

/** Someone with a mission to give, standing at its marker. */
class Giver {
  readonly avatar: Avatar;
  private readonly mouth: Mouth;
  private time = 0;
  private look = 0;
  private beat = 0;
  private readonly chest = new THREE.Vector3();
  private readonly hand = new THREE.Vector3();
  private readonly pole = new THREE.Vector3();
  private readonly fingers = new THREE.Vector3();
  private readonly palm = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  constructor(
    readonly who: string,
    assets: ReferenceAssets,
    scene: THREE.Scene,
    readonly at: Mark,
    floor: number,
  ) {
    const role = CAST[who]!;
    this.avatar = new Avatar(assets, role.looks, role.dress ?? null);
    if (role.glasses) this.avatar.wearOnHead(glasses(this.avatar.eyeBox()));
    this.mouth = new Mouth(this.avatar);
    this.avatar.root.position.set(at.x, floor, at.z);
    this.avatar.root.rotation.y = at.angle;
    this.ahead.set(-Math.sin(at.angle), 0, -Math.cos(at.angle));
    this.right.set(Math.cos(at.angle), 0, -Math.sin(at.angle));
    scene.add(this.avatar.root);
  }
  /** Put a hand at so far ahead, to its own side and up from the breastbone (m). */
  private bring(side: 'l' | 'r', ahead: number, out: number, up: number, weight: number) {
    const way = side === 'r' ? 1 : -1;
    this.hand
      .copy(this.chest)
      .addScaledVector(this.ahead, ahead)
      .addScaledVector(this.right, out * way);
    this.hand.y += up;
    this.pole
      .copy(this.right)
      .multiplyScalar(way * 0.6)
      .addScaledVector(UP, -1);
    this.avatar.reach(side, this.hand, this.pole, weight);
  }
  /** Turn the hand: the way its fingers go, and the palm. */
  private turn(side: 'l' | 'r', weight: number, fingers: 'hand' | 'index' = 'hand') {
    this.avatar.aimHand(side, this.fingers, this.palm, weight);
    this.avatar.straighten(side, weight, fingers);
  }
  private gesture(act: Gesture, w: number, toward: THREE.Vector3 | null) {
    const t = this.time;
    const { ahead, right, fingers, palm, beat } = this;
    switch (act) {
      case 'open':
      case 'shrug': {
        const wide = act === 'shrug' ? 0.42 : 0.27;
        for (const side of ['l', 'r'] as const) {
          const way = side === 'r' ? 1 : -1;
          const lift = Math.sin(t * 2.3 + way) * 0.025 + beat * 0.05;
          this.bring(side, 0.33, wide, (act === 'shrug' ? -0.06 : -0.16) + lift, w);
          fingers.copy(ahead).addScaledVector(right, way * 0.7);
          palm.copy(UP).addScaledVector(ahead, 0.25);
          this.turn(side, w * 0.8);
        }
        if (act === 'shrug') this.avatar.turn('Head', 0.12 * w, 'z');
        return;
      }
      case 'point': {
        // With the arm on that side; what is behind them they point at past the shoulder.
        const to = toward ?? ahead;
        const side = to.dot(right) >= 0 ? 'r' : 'l';
        this.fingers.copy(to);
        const forward = to.dot(ahead);
        if (forward < -0.2) this.fingers.addScaledVector(ahead, -0.2 - forward).normalize();
        this.fingers.y += 0.12;
        this.hand
          .copy(this.chest)
          .addScaledVector(right, side === 'r' ? 0.18 : -0.18)
          .addScaledVector(this.fingers, 0.56 + beat * 0.03);
        this.hand.y += 0.06;
        this.pole.copy(UP).negate();
        this.avatar.reach(side, this.hand, this.pole, w);
        palm.copy(UP).negate();
        this.turn(side, w, 'index');
        return;
      }
      case 'count': {
        // One thing after another, laid down in the air.
        const step = Math.floor(t * 1.4) % 3;
        const drop = Math.abs(Math.sin(t * 1.4 * Math.PI)) * 0.09;
        this.bring('r', 0.36, 0.04 + step * 0.11, -0.05 + drop, w);
        fingers.copy(ahead).addScaledVector(UP, 0.35);
        palm.copy(right).negate();
        this.turn('r', w * 0.9);
        this.bring('l', 0.24, 0.12, -0.24, w * 0.7);
        return;
      }
      case 'heart':
        this.bring('r', 0.17, -0.07, 0.0 + beat * 0.02, w);
        fingers.copy(right).negate().addScaledVector(UP, 0.3);
        palm.copy(ahead).negate();
        this.turn('r', w);
        return;
      case 'warn':
        this.bring('r', 0.28, 0.27 + Math.sin(t * 7) * 0.035 * (0.4 + beat), 0.0, w);
        fingers.copy(UP).addScaledVector(ahead, 0.2);
        palm.copy(ahead);
        this.turn('r', w, 'index');
        return;
    }
  }
  /** `level`: how loud they are now; `to`: who they are looking at. */
  update(
    dt: number,
    level = 0,
    to: Position2D | null = null,
    act: Gesture | null = null,
    weight = 0,
    toward: THREE.Vector3 | null = null,
  ) {
    const { avatar } = this;
    this.time += dt;
    this.beat = damp(this.beat, level, 9, dt);
    avatar.pose(0, 0, false, 0, false, dt, {
      clip: act && !weight ? 'Idle_Talking_Loop' : 'Idle_Loop',
    });
    avatar.root.updateWorldMatrix(true, true);
    avatar.jointPosition('spine_03', this.chest);
    avatar.root.localToWorld(this.chest);
    this.chest.y += 0.08;
    if (act && weight > 0.01) this.gesture(act, weight, toward);
    const want = to
      ? clamp(angleDelta(this.at.angle, facing(this.at, to)), -0.7, 0.7)
      : Math.sin(this.time * 0.37) * 0.5;
    this.look = damp(this.look, want, 4, dt);
    avatar.turn('spine_02', this.look * 0.25, 'y');
    avatar.turn('Head', this.look * 0.6, 'y');
    avatar.turn('Head', Math.sin(this.time * 3.1) * 0.03 * this.beat - this.beat * 0.05);
    this.mouth.update(dt, level);
  }
  dispose() {
    this.mouth.dispose();
    this.avatar.dispose();
  }
}

interface Take {
  shot: Shot;
  start: number;
  end: number;
}

/**
 * A mission given out as a short film. The whole crew is stood round whoever has the job,
 * who talks them through it: a mouth that moves with the voice, hands that go with the
 * words, and a camera that cuts between them, the crew and the place it is all about. The
 * server says when it started and is over, so everyone sees the same moment of it; it can
 * be skipped once everybody has asked to.
 */
export class Briefing {
  private giver: Giver | null = null;
  private stage: Stage | null = null;
  private script: Script | null = null;
  private lines: ReturnType<typeof timeline>['lines'] = [];
  private takes: Take[] = [];
  private playing = '';
  private said = -1;
  private slot = 0;
  private floor = 0;
  private asked = false;
  private readonly screen = new BriefScreen();
  private readonly eye = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  private readonly way = new THREE.Vector3();
  private readonly scenic = { x: 0, y: 0, z: 0, angle: 0 };
  constructor(private readonly world: BriefingWorld) {}
  /** It has the picture: nobody walks, shoots or is hurt meanwhile. */
  get active() {
    return !!this.playing;
  }
  /** This is who is giving a mission out right now. */
  gives(who: string) {
    return this.active && this.giver?.who === who;
  }
  /** Where the picture is taken, for drawing what is near it. */
  get viewpoint(): Position2D {
    return this.world.camera.position;
  }
  /** This player has seen enough. */
  skip() {
    if (this.asked) return;
    this.asked = true;
    this.world.net.send({ type: 'brief-skip' });
  }
  /** Where a mission's crew gathers: a race's cars fill the circle, so to one side of it. */
  private stageFor(mission: CrewMission): Stage {
    const { city } = this.world;
    if (!mission.race) return stageAt(city, mission.start);
    const floor = city.groundAt(mission.start.x, mission.start.z, 50);
    const cars = [...this.world.net.cars.values()].map((car) => car.vehicle.position);
    let best = mission.start,
      most = -1;
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8;
      const at = {
        x: mission.start.x + Math.sin(angle) * 11,
        z: mission.start.z + Math.cos(angle) * 11,
      };
      if (!clear(city, at, floor, 1.4)) continue;
      const room = Math.min(20, ...cars.map((p) => Math.hypot(p.x - at.x, p.z - at.z)));
      if (room > most) [best, most] = [at, room];
    }
    return stageAt(city, best);
  }
  private enter(mission: CrewMission, script: Script, who: string) {
    const assets = this.world.assets();
    if (!assets) return false;
    const stage = this.stageFor(mission);
    const { giver: at } = stage;
    if (this.giver && this.giver.who === who && this.stage?.giver.x === at.x) return true;
    this.giver?.dispose();
    this.stage = stage;
    this.floor = this.world.city.groundAt(at.x, at.z, 50);
    this.giver = new Giver(who, assets, this.world.scene, at, this.floor);
    this.script = script;
    return true;
  }
  private leave() {
    this.giver?.dispose();
    this.giver = this.stage = this.script = null;
  }
  /** Whoever waits for a crew at the marker nearby. */
  private wait(dt: number) {
    const { net, focus, inCrew } = this.world;
    let near: CrewMission | null = null,
      best = WAITING;
    if (net.online && inCrew && !net.coop)
      for (const mission of net.missions) {
        const away = Math.hypot(mission.start.x - focus.x, mission.start.z - focus.z);
        // Dr. Krosto is in his lab until there is something to say.
        if (away < best && BRIEFINGS[mission.id] && BRIEFINGS[mission.id]!.who !== 'KROSTO')
          [near, best] = [mission, away];
      }
    if (!near) return this.leave();
    const script = BRIEFINGS[near.id]!;
    if (this.script !== script && !this.enter(near, script, script.who)) return;
    this.giver?.update(dt, 0, best < 9 ? focus : null);
  }
  /** After everyone has moved, and before the picture is drawn. True while it has the camera. */
  update(dt: number) {
    const { net } = this.world;
    const coop = net.online ? net.coop : null;
    const brief = coop?.brief;
    const mission = coop && net.missions.find((m) => m.id === coop.id);
    const script = coop && BRIEFINGS[coop.id];
    const time = brief ? net.clock - brief.at : 0;
    if (!brief || !mission || !script || time > brief.seconds + 1) {
      if (this.playing) this.end();
      this.wait(dt);
      return false;
    }
    const key = `${coop.id}:${brief.at}`;
    if (this.playing !== key && !this.begin(key, mission, script)) return false;
    this.play(dt, clamp(time, 0, brief.seconds));
    const mine = this.asked || brief.skipped.includes(net.self?.id ?? '');
    const crew = net.crew?.members.length ?? 1;
    this.screen.show(script.who, coop.title.toUpperCase(), brief.skipped.length, crew, mine);
    return true;
  }
  private begin(key: string, mission: CrewMission, script: Script) {
    if (!this.enter(mission, script, script.who)) return false;
    const { world } = this,
      { net } = world;
    this.playing = key;
    this.said = -1;
    this.asked = false;
    const { lines, seconds } = timeline(script);
    this.lines = lines;
    this.takes = [{ shot: 'wide', start: 0, end: lines[0]!.start - 0.15 }];
    lines.forEach((line, i) =>
      this.takes.push({
        shot: line.shot,
        start: this.takes.at(-1)!.end,
        end: lines[i + 1] ? lines[i + 1]!.start - 0.15 : seconds + 1,
      }),
    );
    world.voice.prepare(
      script.who,
      script.lines.map((line) => line.text),
    );
    world.dialogue.clear();
    if (world.onFoot) {
      const { character } = world;
      this.slot = character.arsenal.slot;
      character.equip(FISTS);
      character.emote = null;
      const order = net.crew?.members.findIndex((m) => m.id === net.self?.id) ?? 0;
      world.place(this.stage!.crew[Math.max(0, order) % this.stage!.crew.length]!);
    } else this.slot = -1;
    this.scout(script);
    this.park(script);
    return true;
  }
  private prop: Vehicle | null = null;
  /** Stand what the mission is about where it will be. */
  private park({ place, prop }: Script) {
    if (!prop) return;
    const { city, scene } = this.world;
    const at = { x: place.x, y: city.groundAt(place.x, place.z, 400), z: place.z };
    const car = new Vehicle(scene, 8001, prop.color, at, prop.angle, prop.kind as VehicleKind);
    car.remote = true;
    car.position.y = at.y;
    this.world.dress(car);
    car.orient((x, z) => city.groundAt(x, z, at.y + 0.5));
    car.animate(0);
    this.prop = car;
  }
  /** The side the place looks best from: the one with nothing in the way. */
  private scout({ place }: Script) {
    const { city } = this.world;
    const base = city.groundAt(place.x, place.z, 400);
    this.aim.set(place.x, base + 2.5, place.z);
    let most = -1;
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6;
      const x = place.x + Math.sin(angle) * place.far,
        z = place.z + Math.cos(angle) * place.far;
      const y = Math.max(base + place.up, city.groundAt(x, z, 400) + 3);
      this.way.set(x, y, z).sub(this.aim);
      const far = this.way.length();
      const seen = city.rayDistance(this.aim, this.way.normalize(), far) / far;
      // Of two as open, the lower one: a place seen from its own level looks larger.
      const score = seen - (y - base - place.up) * 0.01;
      if (score > most) {
        most = score;
        Object.assign(this.scenic, { x, y, z, angle });
      }
    }
  }
  private readonly toPlace = new THREE.Vector3();
  private play(dt: number, time: number) {
    const { net, dialogue, voice, character } = this.world;
    const script = this.script!,
      stage = this.stage!;
    const index = this.lines.filter((entry) => time >= entry.start).length - 1;
    const line = this.lines[index];
    // Coming in late, the lines already over are not said again.
    if (line && index !== this.said && time < line.end) {
      this.said = index;
      dialogue.interrupt(
        { name: script.who, voice: { ...voiceOf(script.who), seed: 0.5 } },
        line.text,
      );
    }
    const talking = !!line && time < line.end;
    const members = net.crew?.members ?? [];
    const listener = (i: number): Position2D => {
      const id = members[i % Math.max(1, members.length)]?.id;
      return (id && id !== net.self?.id && net.positionOf(id)) || character.position;
    };
    // The hands come up with the first words and sink again before the last.
    const weight = line ? smooth((time - line.start) / 0.45) * smooth((line.end - time) / 0.5) : 0;
    this.toPlace.set(script.place.x - stage.giver.x, 0, script.place.z - stage.giver.z).normalize();
    this.giver!.update(
      dt,
      talking ? voice.level : 0,
      listener(Math.max(0, index)),
      talking ? line.act : null,
      weight,
      this.toPlace,
    );
    // Those listening nod as each thing sinks in, not quite together.
    members.forEach((member, i) => {
      const avatar = member.id === net.self?.id ? character.avatar : net.avatarOf(member.id);
      if (!avatar) return;
      const since = line ? time - line.end + 0.25 - i * 0.12 : -1;
      if (since > 0 && since < 0.7) avatar.turn('Head', -Math.sin((since / 0.7) * Math.PI) * 0.2);
    });
    this.film(time, listener);
  }
  /** Point the camera: which shot it is, and how far through it. */
  private film(time: number, listener: (i: number) => Position2D) {
    const { camera, city } = this.world;
    const stage = this.stage!,
      { giver, out, side } = stage;
    const take = this.takes[Math.max(0, this.takes.filter((k) => time >= k.start).length - 1)]!;
    const t = clamp((time - take.start) / Math.max(0.1, take.end - take.start), 0, 1);
    const { eye, aim } = this;
    const from = (far: number, across: number, up: number) =>
      eye.set(
        giver.x + out.x * far + side.x * across,
        this.floor + up,
        giver.z + out.z * far + side.z * across,
      );
    const at = (far: number, across: number, up: number) =>
      aim.set(
        giver.x + out.x * far + side.x * across,
        this.floor + up,
        giver.z + out.z * far + side.z * across,
      );
    let fov = 42;
    switch (take.shot) {
      case 'wide': {
        const s = smooth(t);
        from(8.5 - s * 2.4, 4.6 - s * 1.4, 4.6 - s * 2.2);
        at(0.9, 0, 1.25);
        break;
      }
      case 'speaker':
        from(2.05 - t * 0.25, 0.5 - t * 0.25, EYES + 0.02);
        at(0, 0.08, EYES - 0.2);
        fov = 38;
        break;
      case 'close':
        // From the left: it is the right hand that comes up.
        from(1.3 - t * 0.15, 0.35, EYES - 0.04);
        at(0, 0.04, EYES - 0.04);
        fov = 30;
        break;
      case 'shoulder':
        from(4.2, 2.3 - t * 0.25, EYES + 0.12);
        at(0, 0.25, EYES - 0.22);
        fov = 34;
        break;
      case 'crew': {
        // Past the speaker's shoulder, from one end of the crew to the other.
        const members = Math.max(1, this.world.net.crew?.members.length ?? 1);
        from(-0.75, -0.95 + t * 0.35, EYES + 0.12);
        aim.set(0, 0, 0);
        for (let i = 0; i < members; i++) {
          const p = listener(i);
          aim.x += p.x / members;
          aim.z += p.z / members;
        }
        aim.x += side.x * (t - 0.5) * 0.9;
        aim.z += side.z * (t - 0.5) * 0.9;
        aim.y = this.floor + EYES - 0.3;
        fov = 44;
        break;
      }
      case 'place': {
        const { place } = this.script!;
        const angle = this.scenic.angle + (t - 0.5) * 0.16;
        aim.set(place.x, this.scenic.y - place.up * 0.85, place.z);
        eye.set(
          place.x + Math.sin(angle) * place.far * (1 - t * 0.08),
          this.scenic.y - t * place.up * 0.12,
          place.z + Math.cos(angle) * place.far * (1 - t * 0.08),
        );
        fov = 50;
        break;
      }
    }
    if (take.shot !== 'place') {
      // Nothing solid comes between the camera and them.
      const far = this.way.copy(eye).sub(aim).length();
      const open = city.rayDistance(aim, this.way.divideScalar(far), far + 0.3);
      if (open < far + 0.3) eye.copy(aim).addScaledVector(this.way, Math.max(0.6, open - 0.3));
    }
    camera.position.copy(eye);
    camera.lookAt(aim);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
  private end() {
    this.playing = '';
    this.prop?.mesh.removeFromParent();
    this.prop = null;
    this.screen.hide();
    this.world.dialogue.clear();
    // Unless the mission has already put something in their hands.
    const { character } = this.world;
    if (this.slot >= 0 && character.arsenal.slot === FISTS) character.equip(this.slot);
    this.world.over();
  }
}
