import type * as THREE from 'three';
import type { Character } from '../entities/Character.js';
import type { Multiplayer } from '../net/Multiplayer.js';
import type { City } from '../world/City.js';
import { Waymark } from '../world/Waymark.js';
import { DuelHud } from '../ui/DuelHud.js';
import type { AudioEngine } from './AudioEngine.js';
import { CREW_COLOR } from './CrewPlay.js';
import type { Prompt } from './Heists.js';
import { MASTER, Sparring } from './Sparring.js';
import {
  Duel,
  OUTSIDE_LIMIT,
  RING,
  RING_SWORD,
  duelMark,
  outside,
  ruleOf,
  type DuelState,
  type Report,
} from '../../shared/duel.js';

export interface DuelWorld {
  readonly net: Multiplayer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly city: City;
  readonly audio: AudioEngine;
  readonly character: Character;
  readonly solo: boolean;
  /** Standing, with nothing else going on. */
  readonly onFoot: boolean;
  /** Put the player somewhere, looking along `angle`. */
  place(at: { x: number; z: number; angle: number }): void;
  toast(text: string): void;
  flourish(word: string): void;
  /** Swords meeting at a point between two people. */
  clash(x: number, y: number, z: number, strong: boolean): void;
}
const YOU = 'you';
const START = { x: RING.x + 15, z: RING.z },
  REACH = 5;

/**
 * The player's side of a sword fight in the Tidewater Ring. The referee (the server's, or
 * this game's own for a bout against the ringkeeper) keeps the score; this puts the player
 * on their mark, lends them the sword, spares them when they are beaten and shows it all.
 */
export class DuelDay {
  readonly hud = new DuelHud();
  /** Solo: the referee, and who the player is up against. */
  private bout: Duel | null = null;
  private readonly master: Sparring;
  private clock = 0;
  private readonly marker: Waymark;
  /** The round this player was last put in place for (its start), null outside a fight. */
  private current: number | null = null;
  private beaten = false;
  private strayed = 0;
  private closing = 0;
  private counted = -1;
  constructor(private readonly world: DuelWorld) {
    this.marker = new Waymark(world.scene);
    const { character } = world;
    this.master = new Sparring({
      hit: (damage, from) => {
        const worth = this.bout?.blow(MASTER.id, YOU, damage, this.clock);
        if (worth) character.vitals.damage(worth, 'melee', from);
      },
      parried: () => {
        character.melee.rebuffed();
        world.audio.block(true, true);
        this.meet(true);
        world.toast('Ines parried · wait for the opening, or go round her guard');
      },
      blocked: (broken) => {
        world.audio.block(true, broken);
        this.meet(false);
      },
      swing: (heavy) => world.audio.swing(heavy),
    });
    character.vitals.mercy = () => {
      if (!this.active) return false;
      this.beaten = true;
      return true;
    };
    world.net.onDuelResult = (fighters, purse) => {
      const first = fighters[0];
      if (first) this.finish(first.id === world.net.self?.id ? null : first.name, purse);
    };
  }
  private meet(strong: boolean) {
    const a = this.world.character.position,
      b = this.master.position;
    this.world.clash((a.x + b.x) / 2, a.y + 1, (a.z + b.z) / 2, strong);
  }
  private get state(): DuelState | null {
    if (this.bout) return this.bout.state();
    const { net } = this.world;
    return (net.online && net.coop?.duel) || null;
  }
  private get self() {
    return this.bout ? YOU : (this.world.net.self?.id ?? '');
  }
  private get now() {
    return this.bout ? this.clock : this.world.net.clock;
  }
  /** In a fight: nothing but swords until it is over. */
  get active() {
    return this.current !== null;
  }
  /** Waiting for the start, beaten, or between rounds: the player stands where they are. */
  get still() {
    if (!this.active) return false;
    const { state } = this;
    return !state || this.beaten || !!state.over || this.now < state.go;
  }
  /** What this player's health is to the others: nothing once beaten. */
  get health() {
    return this.beaten ? 0 : this.world.character.vitals.health;
  }
  prompt(): Prompt | null {
    if (!this.near) return null;
    return { key: 'E', text: 'Spar with Ines, the ringkeeper · first to three rounds' };
  }
  private get near() {
    if (!this.world.solo || this.active || this.closing > 0 || !this.world.onFoot) return false;
    const p = this.world.character.position;
    return Math.hypot(p.x - START.x, p.z - START.z) < REACH;
  }
  interact() {
    if (!this.near) return false;
    this.master.skill = 0.25;
    this.bout = new Duel(this.reports(), this.clock);
    this.world.net.enact(MASTER, (message) => this.hear(message));
    return true;
  }
  /** What the player's game would have sent to another player. */
  private hear(message: Parameters<Multiplayer['send']>[0]) {
    if (message.type === 'parry') {
      this.master.rebuffed();
      return true;
    }
    if (message.type !== 'hit' || message.target !== MASTER.id) return false;
    const worth = this.bout?.blow(YOU, MASTER.id, message.damage, this.clock);
    if (worth) this.master.struck(worth, this.world.character.position);
    return true;
  }
  private reports(): Report[] {
    const { x, z } = this.world.character.position;
    const m = this.master;
    return [
      { id: YOU, name: 'You', x, z, health: this.health, dead: false },
      { id: MASTER.id, name: 'Ines', ...m.position, health: m.health, dead: false },
    ];
  }
  /** Give up a bout against the ringkeeper. */
  leave() {
    if (!this.bout) return;
    this.end();
    this.world.toast('You left the ring');
  }
  update(dt: number) {
    this.clock += dt;
    const { world } = this;
    const at = { ...START, y: world.city.groundAt(START.x, START.z, 2) };
    const far = Math.hypot(world.character.position.x - at.x, world.character.position.z - at.z);
    if (world.solo && !this.active && far < 900)
      this.marker.show(at, {
        icon: 'swords',
        color: CREW_COLOR,
        title: 'The Tidewater Ring',
        detail: 'Spar with the ringkeeper',
        radius: 2.4,
      });
    else this.marker.hide();
    this.marker.update(dt, world.camera);
    if (this.closing > 0) {
      this.closing -= dt;
      if (this.closing <= 0) this.end();
      return;
    }
    if (this.bout) this.spar(dt, this.bout);
    const { state } = this;
    const me = state?.fighters.find((f) => f.id === this.self);
    if (!state || !me) {
      if (this.active) this.end();
      return;
    }
    if (this.current !== state.go) this.begin(state, me.slot);
    this.referee(dt, state);
    this.hud.show(state, this.self, this.now, (f) =>
      f.id === this.self
        ? this.health
        : f.id === MASTER.id
          ? this.master.health
          : (world.net.healthOf(f.id) ?? f.health),
    );
  }
  private spar(dt: number, bout: Duel) {
    const { character, net } = this.world;
    const { x, y, z } = character.position;
    const live = !bout.state().over && this.clock >= bout.state().go;
    this.master.update(
      dt,
      { x, y, z, angle: character.angle, melee: character.melee, down: this.beaten },
      live && !this.beaten,
    );
    net.enacted(this.master.state());
    const reports = this.reports();
    for (const report of reports) bout.report(report, this.clock);
    bout.tick(reports, this.clock);
    const { champion } = bout;
    if (champion) this.finish(champion.id === YOU ? null : 'Ines', 0);
  }
  private healthBefore: number | null = null;
  private begin(state: DuelState, slot: number) {
    const { character, audio } = this.world;
    this.current = state.go;
    this.beaten = false;
    this.strayed = 0;
    this.counted = -1;
    character.arsenal.lend(RING_SWORD);
    character.arsenal.equip(RING_SWORD);
    character.equip(RING_SWORD);
    character.melee.reset();
    character.emote = null;
    // The ring heals nobody: they leave it as they came.
    this.healthBefore ??= character.vitals.health;
    character.vitals.health = character.vitals.stamina = 100;
    character.vitals.exhausted = false;
    this.world.place(duelMark(slot, state.fighters.length));
    audio.checkpoint();
    if (!this.bout) return;
    // She learns as it goes on, and changes her style with every round.
    this.master.place(duelMark(1, 2), this.world.city.groundAt(RING.x, RING.z, 2) + 0.3);
    this.master.skill = Math.min(0.9, 0.2 + state.round * 0.14);
    if (state.round > 1) this.master.nextStyle();
  }
  /** The countdown, the rope and the verdict. */
  private referee(dt: number, state: DuelState) {
    const { character, audio } = this.world;
    const until = state.go - this.now;
    const rule = ruleOf(state.round);
    if (this.beaten && character.emote !== 'kneel') {
      character.melee.reset();
      character.emote = 'kneel';
    }
    if (state.over) {
      const winner = state.fighters.find((f) => f.id === state.over!.winner);
      const mine = winner?.id === this.self;
      const fresh = this.hud.say(
        !winner ? 'NOBODY TAKES IT' : mine ? 'YOUR ROUND' : `${winner.name.toUpperCase()}’S ROUND`,
        !winner ? 'Level on time' : this.beaten ? 'Beaten' : mine ? 'Well fought' : '',
        !winner ? '' : mine ? 'good' : 'bad',
      );
      if (fresh && mine) audio.checkpoint();
      return;
    }
    if (until > 3)
      return void this.hud.say(`ROUND ${state.round}`, `${rule.name} · ${rule.detail}`);
    if (until > 0) {
      const n = Math.ceil(until);
      if (n !== this.counted) audio.tick(false);
      this.counted = n;
      return void this.hud.say(String(n), rule.name);
    }
    if (until > -0.9) {
      if (this.hud.say('FIGHT', '')) audio.parry(true);
      return;
    }
    const p = character.position;
    this.strayed = outside(p, 0.6) && !this.beaten ? this.strayed + dt : 0;
    if (!this.strayed) return void this.hud.say(null);
    const left = Math.max(1, Math.ceil(OUTSIDE_LIMIT - this.strayed));
    this.hud.say('BACK IN THE RING', `${left}`, 'bad');
  }
  private finish(winner: string | null, purse: number) {
    if (this.closing > 0) return;
    this.closing = 4.5;
    this.hud.champion(winner, purse);
    if (winner) this.world.audio.tick(true);
    else this.world.audio.critical();
  }
  private end() {
    const { character, net } = this.world;
    this.current = null;
    this.closing = 0;
    this.hud.close();
    if (this.bout) {
      this.bout = null;
      net.dismiss();
    }
    character.arsenal.giveBack();
    if (character.emote === 'kneel') character.emote = null;
    this.beaten = false;
    character.vitals.health = this.healthBefore ?? character.vitals.health;
    this.healthBefore = null;
    character.equip(character.arsenal.slot);
  }
}
