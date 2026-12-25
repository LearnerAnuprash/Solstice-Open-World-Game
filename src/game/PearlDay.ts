import * as THREE from 'three';
import type { CoopState, MissionMark } from '../../shared/protocol.js';
import { FAIR } from '../../shared/fair.js';
import {
  CLUES,
  ERRAND,
  LANTERNS,
  MEI_SAYS,
  PEARL_RING,
  PEARL_START,
  light,
  poemOf,
  poemOrder,
  type Lighting,
} from '../../shared/pearl.js';
import type { Character } from '../entities/Character.js';
import { countdown, dollars } from '../core/format.js';
import { element, setText } from '../ui/dom.js';
import { Waymark } from '../world/Waymark.js';
import { CREW_COLOR } from './CrewPlay.js';
import type { Prompt } from './Heists.js';
import type { MissionScene } from './MissionScene.js';

export interface PearlWorld {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly character: Character;
  readonly stage: MissionScene;
  readonly solo: boolean;
  /** Standing, with nothing else going on. */
  readonly onFoot: boolean;
  /** Another errand is under way. */
  readonly taken: boolean;
  readonly holding: boolean;
  radio(text: string): void;
  begun(): void;
  step(): void;
  ended(passed: boolean, detail: string): void;
}
interface Run {
  phase: 'poem' | 'search' | 'home' | 'dance';
  order: number[];
  lighting: Lighting;
  found: boolean[];
  held: number;
  /** The mark being worked at, and one just used: E is let go before the next. */
  at: number;
  spent: boolean;
  left: number;
  carried: boolean;
}
const REACH = 4,
  STEPS = ['poem', 'search', 'home'] as const,
  TITLE = "The Dragon's Pearl";

/** Mei's errand for someone playing alone: her poem, a search, and a run against the drums. */
export class PearlDay {
  private run: Run | null = null;
  private readonly marker: Waymark;
  private readonly pearl: THREE.Mesh;
  private time = 0;
  constructor(private readonly world: PearlWorld) {
    this.marker = new Waymark(world.scene);
    this.pearl = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 28, 20),
      new THREE.MeshStandardMaterial({
        color: 0xfdf3e4,
        emissive: 0xffd9a0,
        emissiveIntensity: 0.35,
        roughness: 0.12,
        metalness: 0.1,
      }),
    );
    this.pearl.visible = false;
    world.scene.add(this.pearl);
  }
  get active() {
    return this.run !== null;
  }
  /** The dragon is without its pearl, or has just been given it back. */
  get robbed() {
    return !!this.run && this.run.phase !== 'dance';
  }
  get dancing() {
    return this.run?.phase === 'dance';
  }
  private gap(at: { x: number; z: number }) {
    const p = this.world.character.position;
    return Math.hypot(p.x - at.x, p.z - at.z);
  }
  private get near() {
    const { world } = this;
    return (
      world.solo && !this.active && !world.taken && world.onFoot && this.gap(PEARL_START) < REACH
    );
  }
  /** What can be worked at now. */
  private marks(): MissionMark[] {
    const { run } = this;
    if (run?.phase === 'poem') {
      const lit = run.order.slice(0, run.lighting.lit);
      return LANTERNS.map(({ x, z, label }, i) => ({
        x,
        z,
        y: FAIR.elevation,
        radius: 2.2,
        label,
        use: true,
        prop: 'lantern',
        done: lit.includes(i),
      }));
    }
    if (run?.phase === 'search')
      return CLUES.map(({ x, z, up, radius, label }, i) => ({
        x,
        z,
        y: FAIR.elevation + up,
        radius,
        label,
        use: true,
        prop: 'papers',
        done: run.found[i]!,
      }));
    if (run?.phase === 'home')
      return [
        run.carried
          ? { ...PEARL_RING, y: FAIR.elevation, radius: 9, label: 'The dragon' }
          : { ...ERRAND.dropped, y: FAIR.elevation, radius: 2, label: 'The pearl' },
      ];
    return [];
  }
  private at(marks: MissionMark[]) {
    if (!this.world.onFoot) return -1;
    return marks.findIndex((mark) => !mark.done && this.gap(mark) < mark.radius);
  }
  prompt(): Prompt | null {
    if (this.near)
      return { key: 'E', text: `Help Mei find the dragon's pearl · ${dollars(ERRAND.cash)}` };
    const { run } = this;
    if (run?.phase !== 'poem' && run?.phase !== 'search') return null;
    const marks = this.marks(),
      i = this.at(marks);
    if (i < 0) return null;
    const poem = run.phase === 'poem';
    return {
      key: 'E',
      text: `Hold to ${poem ? 'light the' : 'search ·'} ${marks[i]!.label}`,
      progress: Math.min(1, run.held / (poem ? ERRAND.light : ERRAND.search)),
    };
  }
  interact() {
    // Held, not pressed, at a mark: but the press must not go to anything else.
    if (this.run) return this.at(this.marks()) >= 0;
    if (!this.near) return false;
    this.run = {
      phase: 'poem',
      order: poemOrder(Math.random),
      lighting: { lit: 0, mistakes: 0 },
      found: CLUES.map(() => false),
      held: 0,
      at: -1,
      spent: true,
      left: ERRAND.seconds,
      carried: false,
    };
    this.panel(true);
    this.world.begun();
    this.world.radio(MEI_SAYS.begin);
    return true;
  }
  private panel(on: boolean) {
    for (const id of ['coop', 'coop-progress-row', 'coop-timer-row'])
      element(id).classList.toggle('hidden', !on);
  }
  private show(run: Run) {
    const { phase, lighting, found, order } = run;
    const looked = found.filter(Boolean).length;
    setText(element('coop-title'), TITLE.toUpperCase());
    setText(
      element('coop-objective'),
      phase === 'poem'
        ? poemOf(order)
        : phase === 'search'
          ? 'Search the pearl house, the temple court and the drum tower'
          : phase === 'dance'
            ? 'Watch the dragon take its pearl'
            : run.carried
              ? 'Run the pearl to the dragon in the north square before the drums stop'
              : 'The thief dropped the pearl by the main gate and ran. Pick it up',
    );
    const step = phase === 'dance' ? STEPS.length : STEPS.indexOf(phase) + 1;
    setText(element('coop-step'), `STEP ${step} / ${STEPS.length}`);
    setText(
      element('coop-progress'),
      phase === 'poem'
        ? `${lighting.lit} / ${LANTERNS.length} lit · ${ERRAND.mistakes - lighting.mistakes} tries`
        : phase === 'search'
          ? `${looked} / ${CLUES.length} places`
          : run.carried
            ? 'You have the pearl'
            : 'Main gate',
    );
    setText(element('coop-timer'), countdown(Math.max(0, run.left)));
    const part =
      phase === 'poem'
        ? lighting.lit / LANTERNS.length
        : phase === 'search'
          ? looked / CLUES.length
          : run.carried
            ? 1
            : 0.5;
    element('coop-bar').style.width = `${part * 100}%`;
  }
  /** Where it goes on now, for the map. */
  get target() {
    const mark = this.marks().find((m) => !m.done);
    // Which lantern comes next is for the player to work out.
    return !mark ? null : this.run!.phase === 'poem' ? { ...PEARL_START } : mark;
  }
  /** Called off without a word: into the shared world, or out of this one. */
  drop() {
    if (!this.run) return;
    this.run = null;
    this.panel(false);
    this.pearl.visible = false;
    this.world.stage.clear();
  }
  private end(passed: boolean, detail: string) {
    this.drop();
    this.world.ended(passed, detail);
  }
  private work(run: Run, dt: number) {
    const { world } = this;
    if (run.phase === 'home') {
      if (!world.onFoot) return;
      if (!run.carried && this.gap(ERRAND.dropped) < 2) {
        run.carried = true;
        run.left = ERRAND.drums;
        world.step();
        world.radio(MEI_SAYS.run);
      } else if (run.carried && this.gap(PEARL_RING) < 9) {
        run.phase = 'dance';
        run.left = 7;
        world.step();
        world.radio(MEI_SAYS.dance);
      }
      return;
    }
    const marks = this.marks(),
      i = this.at(marks);
    if (i !== run.at || !world.holding) run.held = 0;
    if (!world.holding) run.spent = false;
    run.at = i;
    if (i < 0 || run.spent || !world.holding) return;
    run.held += dt;
    if (run.held < (run.phase === 'poem' ? ERRAND.light : ERRAND.search)) return;
    run.held = 0;
    run.spent = true;
    world.step();
    if (run.phase === 'poem') {
      const { mistakes } = run.lighting;
      run.lighting = light(run.lighting, run.order, i);
      if (run.lighting.mistakes >= ERRAND.mistakes)
        this.end(false, 'The lanterns will not light again tonight.');
      else if (run.lighting.mistakes > mistakes) world.radio(MEI_SAYS.wrong);
      else if (run.lighting.lit === LANTERNS.length) {
        run.phase = 'search';
        world.radio(MEI_SAYS.open);
      }
      return;
    }
    run.found[i] = true;
    if (run.found.every(Boolean)) {
      run.phase = 'home';
      world.radio(MEI_SAYS.dropped);
    } else if (i === 0) world.radio(MEI_SAYS.trail);
  }
  update(dt: number) {
    const { world } = this;
    this.time += dt;
    if (this.run && !world.solo) this.drop();
    const { run } = this;
    if (run) {
      run.left -= dt;
      if (world.character.vitals.dead) this.end(false, 'Mei will have to find somebody else.');
      else if (run.left <= 0) {
        if (run.phase === 'dance')
          this.end(true, 'The dragon has its pearl, and the drums never stopped.');
        else this.end(false, 'The drums have stopped, and the dragon has gone to bed.');
      } else this.work(run, dt);
    }
    if (this.run) this.show(this.run);
    this.carry(this.run);
    if (this.run)
      world.stage.update(
        dt,
        {
          id: 'pearl-solo',
          phase: STEPS.indexOf(this.run.phase as (typeof STEPS)[number]),
          marks: this.marks(),
        } as unknown as CoopState,
        world.character.position,
        null,
      );
    if (world.solo && !this.active && !world.taken)
      this.marker.show(
        { ...PEARL_START, y: FAIR.elevation },
        {
          icon: 'fair',
          color: CREW_COLOR,
          title: TITLE,
          detail: 'An errand for Mei, on your own',
          radius: 2.5,
        },
      );
    else this.marker.hide();
    this.marker.update(dt, world.camera);
  }
  /** The pearl: on the ground by the gate, then held out in front at the chest. */
  private carry(run: Run | null) {
    this.pearl.visible = run?.phase === 'home';
    if (!run || !this.pearl.visible) return;
    if (!run.carried) {
      const { x, z } = ERRAND.dropped;
      this.pearl.position.set(x, FAIR.elevation + 0.45 + Math.sin(this.time * 3) * 0.08, z);
      return;
    }
    const { position, angle } = this.world.character;
    this.pearl.position.set(
      position.x - Math.sin(angle) * 0.42,
      position.y + 1.15,
      position.z - Math.cos(angle) * 0.42,
    );
  }
}
