import * as THREE from 'three';
import { Vehicle } from '../entities/Vehicle.js';
import type { Agent, Agents } from '../entities/Agents.js';
import type { Character } from '../entities/Character.js';
import type { Monsters } from '../entities/Monsters.js';
import type { City } from '../world/City.js';
import type { Heists } from './Heists.js';
import type { Shifts } from './Shifts.js';
import type { Boarding } from './Boarding.js';
import type { Multiplayer } from '../net/Multiplayer.js';
import { KING_TAG } from './Gunmen.js';
import { SWEEP_SPOTS } from '../../shared/npcs.js';
import type { Wanted } from './Police.js';
import type { Dialogue, Speaker } from './Dialogue.js';
import { VILLAGES } from '../world/Terrain.js';
import type { Appearance } from '../core/Appearance.js';
import type { Position2D } from '../core/types.js';
import { titleCase } from '../core/format.js';

export interface MissionWorld {
  readonly character: Character;
  readonly vehicle: Vehicle | null;
  readonly agents: Agents;
  readonly wanted: Wanted;
  readonly heists: Heists;
  readonly shifts: Shifts;
  /** Playing online, where the bank is a job for a crew. */
  readonly online: boolean;
  readonly net: Pick<Multiplayer, 'online' | 'sweep' | 'send'>;
  /** Getting into or out of a car just now. */
  readonly boarding: Pick<Boarding, 'active'>;
  readonly monsters: Monsters;
  readonly city: City;
  readonly scene: THREE.Scene;
  readonly dialogue: Dialogue;
  readonly elapsed: number;
  addVehicle(vehicle: Vehicle): void;
  removeVehicle(vehicle: Vehicle): void;
  speaker(agent: Agent): Speaker;
}
export type MissionState = 'running' | 'passed' | 'failed';
export interface Target extends Position2D {
  y?: number;
  radius: number;
}

/** A mission is a small state machine that reports its current objective. */
export abstract class Mission {
  objective = '';
  target: Target | null = null;
  timeLeft: number | null = null;
  failReason = 'Mission failed.';
  constructor(
    readonly id: string,
    readonly title: string,
    readonly reward: number,
    readonly xp = 0,
  ) {}
  abstract start(world: MissionWorld): void;
  abstract update(dt: number, world: MissionWorld): MissionState;
  cleanup(world: MissionWorld): void {
    void world;
  }
  protected fail(reason: string): MissionState {
    this.failReason = reason;
    return 'failed';
  }
  protected tick(dt: number) {
    if (this.timeLeft === null) return false;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    return this.timeLeft === 0;
  }
}
const near = (world: MissionWorld, target: Target) => {
  const p = world.vehicle?.position ?? world.character.position;
  return Math.hypot(p.x - target.x, p.z - target.z) < target.radius;
};

/** Old job ids, as saves may still hold them, and the ids those jobs have now. */
const RENAMED_JOBS: Record<string, string> = { 'hot-wheels': 'repo-job' };

/** Steal a particular car and drop it at the salvage yard. */
class RepoJob extends Mission {
  private car: Vehicle | null = null;
  private stage: 'steal' | 'deliver' | 'leave' = 'steal';
  private yard: Target = { x: 490, z: -70, radius: 14 };
  constructor() {
    super('repo-job', 'Repo Job', 800, 60);
  }
  start(world: MissionWorld) {
    this.car = new Vehicle(world.scene, 777, 0xd4202a, { x: -425, z: 60 }, 0, 'ferrari');
    this.car.parked = true;
    world.addVehicle(this.car);
    this.objective = 'Steal the red Corsetti on Harbor Street';
    this.stage = 'steal';
  }
  update(_dt: number, world: MissionWorld): MissionState {
    const car = this.car!;
    if (this.stage === 'steal') {
      this.target = { x: car.position.x, z: car.position.z, radius: 4 };
      if (world.vehicle === car) {
        this.stage = 'deliver';
        world.wanted.report(1);
        this.objective = 'The alarm went off. Get it to Eastside Salvage';
      }
    } else if (this.stage === 'deliver') {
      this.target = this.yard;
      if (world.vehicle !== car) this.objective = 'Get back in the Corsetti';
      else
        this.objective = world.wanted.level
          ? 'Lose the police, then drop it at Eastside Salvage'
          : 'Deliver the Corsetti to Eastside Salvage';
      if (
        world.vehicle === car &&
        near(world, this.yard) &&
        Math.abs(car.speed) < 3 &&
        !world.wanted.level
      ) {
        this.stage = 'leave';
        this.objective = 'Step out and walk away (E)';
      }
    } else if (world.vehicle !== car && !world.boarding.active) return 'passed';
    return 'running';
  }
  override cleanup(world: MissionWorld) {
    if (this.car && world.vehicle !== this.car) {
      world.removeVehicle(this.car);
      this.car = null;
    }
  }
}

/** Get a package across town before the timer runs out. */
class Courier extends Mission {
  private delivered = false;
  constructor(
    id: string,
    title: string,
    reward: number,
    private readonly destination: Target & { name: string },
    private readonly limit: number,
  ) {
    super(id, title, reward, 25);
  }
  start() {
    this.timeLeft = this.limit;
    this.target = this.destination;
    this.objective = `Deliver the package to ${this.destination.name}`;
  }
  update(dt: number, world: MissionWorld): MissionState {
    if (this.tick(dt)) return this.fail('Too slow. The customer cancelled.');
    if (!this.delivered && near(world, this.destination)) this.delivered = true;
    return this.delivered ? 'passed' : 'running';
  }
}

/** Thin out the creatures around Pine Hollow. */
class PestControl extends Mission {
  private startCount = 0;
  constructor() {
    super('pest-control', 'Pest Control', 600, 150);
  }
  start(world: MissionWorld) {
    this.startCount = world.monsters.defeated;
    const village = VILLAGES[0];
    this.target = { x: village.x, z: village.z, radius: 120 };
  }
  update(_dt: number, world: MissionWorld): MissionState {
    const count = world.monsters.defeated - this.startCount;
    this.objective = `Put down creatures around Pine Hollow (${Math.min(5, count)}/5)`;
    return count >= 5 ? 'passed' : 'running';
  }
}

/** Crack the Solstice Bank vault, lose the police and lie low at the safehouse. */
class BigScore extends Mission {
  private stage: 'bank' | 'drill' | 'loot' | 'escape' | 'hide' = 'bank';
  private takenAtStart = 0;
  constructor() {
    super('big-score', 'The Big Score', 0, 200);
  }
  start(world: MissionWorld) {
    this.takenAtStart = world.heists.stacksTaken;
    if (world.heists.vaultOpen && !world.heists.stacksLeft) world.heists.resetBank();
  }
  update(_dt: number, world: MissionWorld): MissionState {
    const bank = world.heists.bank!.venue;
    const vault = bank.vault!;
    const taken = world.heists.stacksTaken - this.takenAtStart;
    const safehouse = world.heists.safehouse!;
    switch (this.stage) {
      case 'bank':
        this.objective = 'Walk into Solstice Bank';
        this.target = { x: bank.door.x, z: bank.door.z, radius: 3 };
        if (world.heists.inside(bank, world.character.position) && !world.vehicle)
          this.stage = 'drill';
        break;
      case 'drill':
        this.objective = 'Hold E at the vault keypad behind the tellers to drill the lock';
        this.target = { x: vault.keypad.x, z: vault.keypad.z, y: vault.keypad.y, radius: 1.5 };
        if (world.heists.vaultOpen) this.stage = 'loot';
        break;
      case 'loot':
        this.objective = `Grab the cash from the vault (${taken}/3)`;
        this.target = {
          x: vault.hinge.x + 1.65,
          z: vault.hinge.z - 5,
          y: vault.hinge.y,
          radius: 3,
        };
        if (taken >= 3) this.stage = 'escape';
        break;
      case 'escape':
        this.objective = world.wanted.level ? 'Lose the police' : 'Lie low at The Meridian';
        this.target = world.wanted.level
          ? null
          : { x: safehouse.door.x, z: safehouse.door.z, radius: 4 };
        if (!world.wanted.level) this.stage = 'hide';
        break;
      case 'hide':
        this.target = { x: safehouse.door.x, z: safehouse.door.z, radius: 4 };
        this.objective = world.wanted.level
          ? 'The police spotted you. Lose them'
          : 'Lie low at The Meridian';
        if (!world.wanted.level && near(world, this.target)) return 'passed';
        break;
    }
    return 'running';
  }
}

/** Drive a gang out of the Palm Heights lot. */
class CleanSweep extends Mission {
  private gang: Agent[] = [];
  private alerted = false;
  private readonly lot = { x: 350, z: 350 };
  /** Online the server posts the Kings, so everyone sees the same ones. */
  private shared = false;
  constructor() {
    super('clean-sweep', 'Clean Sweep', 1000, 120);
  }
  start(world: MissionWorld) {
    this.target = { ...this.lot, radius: 30 };
    this.shared = world.net.online;
    if (this.shared) {
      world.net.sweep = null;
      world.net.send({ type: 'sweep', on: true });
      return;
    }
    this.gang = SWEEP_SPOTS.map(([x, z, angle]) =>
      world.agents.spawn({
        role: 'gang',
        x,
        y: 0.3,
        z,
        angle,
        tag: 'gang',
        name: 'PURPLE KING',
        temporary: true,
        health: 90,
      }),
    );
  }
  update(_dt: number, world: MissionWorld): MissionState {
    const alive = this.shared
      ? world.agents.list.filter((agent) => agent.tag === KING_TAG && agent.mode !== 'dead')
      : this.gang.filter((agent) => agent.mode !== 'dead');
    const all = SWEEP_SPOTS.length;
    const left = this.shared ? (world.net.sweep ?? all) : alive.length;
    this.objective = `Clear out the Purple Kings (${all - left}/${all})`;
    if (this.shared && !world.net.online) {
      this.failReason = 'The connection dropped.';
      return 'failed';
    }
    const player = world.character.position;
    if (
      !this.alerted &&
      alive.some((agent) => agent.position.distanceTo(player) < 26 || agent.mode === 'fight')
    ) {
      this.alerted = true;
      if (!this.shared) world.agents.alarm('gang');
      const shouter = alive[0];
      if (shouter)
        world.dialogue.interrupt(world.speaker(shouter), "This is Kings territory! Get 'em!");
    }
    return left ? 'running' : 'passed';
  }
  override cleanup(world: MissionWorld) {
    if (this.shared) world.net.send({ type: 'sweep', on: false });
    for (const agent of this.gang) agent.despawn = true;
  }
}

export interface Contact {
  id: string;
  name: string;
  x: number;
  z: number;
  angle: number;
  appearance: Appearance;
  pitch: string[];
  title: string;
  description: string;
  accept: string;
  decline: string;
  /** Said instead of the pitch online, for a job only a crew can do there. */
  crew?: string[];
  make: () => Mission;
  agent: Agent | null;
  cooldown: number;
  done: boolean;
}

/** Mission contacts on the street, the offer conversation, and the mission in progress. */
export class MissionBoard {
  readonly contacts: Contact[];
  active: Mission | null = null;
  /** Who is being talked to, so walking away withdraws their offer. */
  private talking: Contact | null = null;
  private readonly markers: THREE.Mesh[] = [];
  private readonly beam: THREE.Mesh;
  private time = 0;
  onResult: ((mission: Mission, state: 'passed' | 'failed') => void) | null = null;
  constructor(
    private readonly world: MissionWorld,
    completed: readonly string[],
  ) {
    const school = world.city.landmarks.find((l) => l.kind === 'school' && l.x < 600);
    this.contacts = [
      {
        id: 'repo-job',
        name: 'MARCO',
        x: -542,
        z: 243,
        angle: -Math.PI / 2,
        appearance: {
          body: 'male',
          complexion: 'light',
          hair: 'parted',
          hairColor: 'black',
          beard: true,
          outfit: 'scout',
        },
        pitch: [
          "Psst. Hey. You drive? 'Course you drive.",
          "There's a red Corsetti parked on Harbor Street. Guy who owns it owes me money.",
          'Take it to Eastside Salvage. Eight hundred, cash. Interested?',
        ],
        title: 'Repo Job',
        description: 'Steal a red Corsetti and deliver it to Eastside Salvage.',
        accept: "Knew it. Don't scratch the paint.",
        decline: 'Your loss, friend.',
        make: () => new RepoJob(),
        agent: null,
        cooldown: 0,
        done: false,
      },
      {
        id: 'courier-dee',
        name: 'DEE',
        x: -372,
        z: 123,
        angle: Math.PI,
        appearance: {
          body: 'female',
          complexion: 'dark',
          hair: 'buns',
          hairColor: 'black',
          beard: false,
          outfit: 'denim',
        },
        pitch: [
          'Oh thank god, you look like you can move.',
          "My courier quit and this package has to be at Bay School's front office in under two minutes.",
          'Three hundred if you make it. Can you do it?',
        ],
        title: 'Special Delivery',
        description: 'Get a package to Bay School before the timer runs out.',
        accept: 'Go, go, go! Clock is ticking!',
        decline: "Fine. I'll find someone faster.",
        make: () =>
          new Courier(
            'courier-dee',
            'Special Delivery',
            300,
            {
              x: school?.entrance.x ?? 210,
              z: school?.entrance.z ?? 391,
              radius: 6,
              name: 'Bay School',
            },
            110,
          ),
        agent: null,
        cooldown: 0,
        done: false,
      },
      {
        id: 'pest-control',
        name: 'RANGER HOLT',
        x: 575,
        z: 22,
        angle: Math.PI / 2,
        appearance: {
          body: 'female',
          complexion: 'light',
          hair: 'long',
          hairColor: 'auburn',
          beard: false,
          outfit: 'woodland',
        },
        pitch: [
          "Something up in Pine Hollow keeps killing the farmers' livestock.",
          "I've seen them. Little horned things, and bigger ones. Not natural.",
          'Put down five of them and the county pays six hundred. You in?',
        ],
        title: 'Pest Control',
        description: 'Hunt five creatures around Pine Hollow, north-east of the city.',
        accept:
          'Take the eastern highway north. Buy a gun first: the shop by the police station, or the gunsmith in the village.',
        decline: 'Suit yourself. Stay out of the woods then.',
        make: () => new PestControl(),
        agent: null,
        cooldown: 0,
        done: false,
      },
      {
        id: 'big-score',
        name: 'VANCE',
        x: -316,
        z: 262,
        angle: Math.PI,
        appearance: {
          body: 'male',
          complexion: 'dark',
          hair: 'buzz',
          hairColor: 'black',
          beard: true,
          outfit: 'nightstalker',
        },
        pitch: [
          "I've been watching Solstice Bank for three weeks. One guard. Old vault.",
          "There's a drill waiting by the keypad behind the tellers. Crack it, grab the cash, shake the cops, then lie low here at the Meridian.",
          'You keep what you carry. Up to three grand, if you shake the cops. We doing this?',
        ],
        title: 'The Big Score',
        description: 'Drill the Solstice Bank vault, escape the police and hide at The Meridian.',
        crew: [
          "Solstice Bank hired more guards. Nobody's doing that one alone anymore.",
          'Get a crew of three together and meet at the star outside the bank. A thousand each, if you all make it out.',
        ],
        accept: "That's what I like to hear. The bank's downtown, two blocks south-east.",
        decline: "Cold feet. Come find me when you're ready.",
        make: () => new BigScore(),
        agent: null,
        cooldown: 0,
        done: false,
      },
      {
        id: 'clean-sweep',
        name: 'MRS. ALVAREZ',
        x: 296,
        z: 296,
        angle: -Math.PI / 2,
        appearance: {
          body: 'female',
          complexion: 'dark',
          hair: 'long',
          hairColor: 'brown',
          beard: false,
          outfit: 'tunic',
        },
        pitch: [
          'Excuse me. You look like someone who can handle themselves.',
          "The Purple Kings took over the lot behind me. The kids can't play there anymore.",
          'The neighbourhood pooled a thousand dollars. Will you run them off?',
        ],
        title: 'Clean Sweep',
        description: 'Clear the Purple Kings gang out of the Palm Heights lot.',
        accept: 'Bless you. Be careful, they all carry guns.',
        decline: 'I understand. Nobody wants trouble.',
        make: () => new CleanSweep(),
        agent: null,
        cooldown: 0,
        done: false,
      },
    ];
    // Saves from before a job was renamed still list it under its old id.
    const done = new Set(completed.map((id) => RENAMED_JOBS[id] ?? id));
    for (const contact of this.contacts) {
      contact.done = done.has(contact.id) && contact.id !== 'courier-dee';
      world.shifts.add(
        `contact-${contact.id}:0`,
        () =>
          (contact.agent = world.agents.spawn({
            role: 'contact',
            x: contact.x,
            y: world.city.groundAt(contact.x, contact.z, 0.5),
            z: contact.z,
            angle: contact.angle,
            name: contact.name,
            tag: `contact:${contact.id}`,
            appearance: contact.appearance,
            armed: false,
          })),
      );
    }
    const markerMaterial = new THREE.MeshStandardMaterial({
      color: 0xffd34d,
      emissive: 0xffb020,
      emissiveIntensity: 2.2,
      roughness: 0.4,
    });
    const diamond = new THREE.OctahedronGeometry(0.28, 0).scale(1, 1.6, 1);
    for (let i = 0; i < this.contacts.length; i++) {
      const marker = new THREE.Mesh(diamond, markerMaterial);
      world.scene.add(marker);
      this.markers.push(marker);
    }
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x89e9df,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.beam.visible = false;
    world.scene.add(this.beam);
  }
  /** Map blips for available contacts. */
  get blips() {
    return this.contacts
      .filter((c) => !c.done && c.agent && c.agent.mode !== 'dead' && !this.active)
      .map((c) => ({ x: c.agent!.position.x, z: c.agent!.position.z }));
  }
  private offer(contact: Contact) {
    const world = this.world;
    const agent = contact.agent!;
    const speaker = world.speaker(agent);
    if (contact.crew && world.online) {
      // Robbing the bank is for a crew: point the way to it instead.
      contact.cooldown = 60;
      agent.talking = 8;
      for (const line of contact.crew) world.dialogue.say(speaker, line);
      return;
    }
    this.talking = contact;
    agent.talking = 30;
    for (const line of contact.pitch) world.dialogue.say(speaker, line);
    world.dialogue.propose({
      title: contact.title,
      description: contact.description,
      reward: '',
      accept: () => {
        agent.talking = 0;
        this.talking = null;
        world.dialogue.say(speaker, contact.accept);
        this.begin(contact.make());
      },
      decline: () => {
        agent.talking = 0;
        this.talking = null;
        contact.cooldown = 45;
        world.dialogue.say(speaker, contact.decline);
      },
    });
  }
  /** A passer-by asks a favor: a short paid delivery somewhere in town. */
  favor(speaker: Speaker, from: Position2D) {
    if (this.active || this.world.dialogue.offer) return false;
    const city = this.world.city;
    const places = [
      ...city.landmarks.map((l) => ({ name: l.name, x: l.entrance.x, z: l.entrance.z })),
      ...city.venues.map((v) => ({ name: v.name, x: v.door.x, z: v.door.z })),
    ].filter((p) => {
      const d = Math.hypot(p.x - from.x, p.z - from.z);
      return d > 250 && d < 900 && Math.abs(p.x) < 700 && Math.abs(p.z) < 700;
    });
    if (!places.length) return false;
    const place = places[Math.floor(Math.random() * places.length)];
    const distance = Math.hypot(place.x - from.x, place.z - from.z);
    const pay = Math.round((60 + distance * 0.15) / 10) * 10;
    const limit = Math.round(distance / 9 + 35);
    const title = 'Street Favor';
    this.world.dialogue.say(
      speaker,
      pick2([
        `Hey, you! Could you run this envelope to ${titleCase(place.name)}? I'll pay you ${pay} bucks.`,
        `Excuse me, I'm stuck here. Can you take this bag to ${titleCase(place.name)}? ${pay} dollars, I promise.`,
        `You look trustworthy. My boss needs this at ${titleCase(place.name)}, fast. ${pay} for your trouble?`,
      ]),
    );
    this.world.dialogue.propose({
      title,
      description: `Deliver to ${titleCase(place.name)} within ${limit} seconds.`,
      reward: `$${pay}`,
      accept: () => {
        this.world.dialogue.say(speaker, 'Thank you! Hurry!');
        this.begin(
          new Courier(
            'favor',
            title,
            pay,
            { x: place.x, z: place.z, radius: 7, name: titleCase(place.name) },
            limit,
          ),
        );
      },
      decline: () => this.world.dialogue.say(speaker, 'Forget it, then.'),
    });
    return true;
  }
  begin(mission: Mission) {
    this.active = mission;
    mission.start(this.world);
  }
  /** End the current mission (death, arrest, or quitting from the menu). */
  abort(reason: string) {
    if (!this.active) return;
    const mission = this.active;
    mission.failReason = reason;
    this.finish('failed');
  }
  private finish(state: 'passed' | 'failed') {
    const mission = this.active!;
    this.active = null;
    mission.cleanup(this.world);
    const contact = this.contacts.find((c) => c.id === mission.id);
    if (contact && state === 'passed') contact.done = contact.id !== 'courier-dee';
    if (contact) contact.cooldown = 30;
    this.onResult?.(mission, state);
  }
  update(dt: number) {
    this.time += dt;
    const world = this.world;
    const player = world.character.position;
    if (this.active) {
      const state = this.active.update(dt, world);
      if (state !== 'running') this.finish(state);
    }
    // Contacts: offer work when the player walks up to them on foot.
    for (const contact of this.contacts) {
      contact.cooldown = Math.max(0, contact.cooldown - dt);
      const agent = contact.agent;
      if (!agent || agent.mode === 'dead') continue;
      const distance = agent.position.distanceTo(player);
      if (this.talking === contact && (distance > 9 || world.vehicle)) {
        world.dialogue.withdraw();
        world.dialogue.say(world.speaker(agent), 'Hey, where are you going?');
        agent.talking = 0;
        this.talking = null;
        contact.cooldown = 10;
      }
      if (
        !this.active &&
        !this.talking &&
        !contact.done &&
        !contact.cooldown &&
        !world.vehicle &&
        !world.wanted.level &&
        !world.dialogue.busy &&
        !world.dialogue.offer &&
        distance < 3.6
      )
        this.offer(contact);
    }
    this.contacts.forEach((contact, i) => {
      const marker = this.markers[i];
      const agent = contact.agent;
      marker.visible =
        !!agent &&
        agent.mode !== 'dead' &&
        !contact.done &&
        !this.active &&
        this.talking !== contact;
      if (!marker.visible) return;
      marker.position.set(
        agent!.position.x,
        agent!.position.y + 2.35 + Math.sin(this.time * 2.4 + i) * 0.08,
        agent!.position.z,
      );
      marker.rotation.y = this.time * 1.8;
    });
    const target = this.active?.target;
    this.beam.visible = !!target;
    if (target) {
      const y = target.y ?? world.city.groundAt(target.x, target.z, 0.5);
      const radius = Math.min(target.radius, 6);
      this.beam.scale.set(radius, 120, radius);
      this.beam.position.set(target.x, y + 60, target.z);
    }
  }
}

const pick2 = (lines: string[]) => lines[Math.floor(Math.random() * lines.length)];
