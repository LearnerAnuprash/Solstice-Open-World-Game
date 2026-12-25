import { angleDelta } from '../core/math.js';
import { ArmoredTruck } from '../entities/ArmoredTruck.js';
import { carryPrize, prize, Strongbox } from './Loot.js';
import * as THREE from 'three';
import { Waymark } from '../world/Waymark.js';
import type { PictogramName } from '../ui/Pictograms.js';
import {
  passengerSeats,
  truckAt,
  type TruckState,
  type CoopState,
  type CrewMission,
  type MissionMark,
} from '../../shared/protocol.js';
import { Vehicle } from '../entities/Vehicle.js';
import type { VehicleKind } from '../entities/VehicleTypes.js';
import type { Escorted } from './Escort.js';
import type { MissionScene } from './MissionScene.js';
import type { Character } from '../entities/Character.js';
import type { Avatar } from '../entities/Avatar.js';
import type { Monsters } from '../entities/Monsters.js';
import type { Multiplayer } from '../net/Multiplayer.js';
import type { City } from '../world/City.js';
import type { Blip } from '../ui/Minimap.js';
import type { Position2D } from '../core/types.js';
import { missionPay } from '../core/format.js';
import type { Prompt } from './Heists.js';
import { BOOM, sprayBoom } from './MissionProps.js';
import type { Offer } from '../ui/MissionCard.js';
import { chainBonus, payShare, startable } from '../../shared/teams.js';
import { circleOf, inCircle } from '../../shared/briefings.js';
import type { Wanted } from './Police.js';
import { WEAPONS, type Arsenal } from './Weapons.js';

/** What crew missions need from the game. */
export interface CrewWorld {
  readonly net: Multiplayer;
  readonly scene: THREE.Scene;
  readonly city: City;
  readonly monsters: Monsters;
  readonly wanted: Wanted;
  readonly focus: Position2D;
  readonly onFoot: boolean;
  /** Where this player is, up and down included, and which way they face. */
  readonly character: Character;
  readonly body: { x: number; y: number; z: number; angle: number };
  readonly seatedIn: Vehicle | null;
  readonly holding: boolean;
  readonly stage: MissionScene;
  readonly arsenal: Arsenal;
  readonly camera: THREE.PerspectiveCamera;
  /** Spray let go at a point by something moving so fast. */
  mist(at: THREE.Vector3, vx: number, vz: number): void;
  /** A voice on the radio. */
  radio(who: string, text: string): void;
  dress(vehicle: Vehicle): void;
  toast(text: string): void;
}

/** Where the Kings keep their stash (PLACES.lot in server/coop.ts): the middle of their court. */
const KINGS_STASH = { x: 350, z: 350 };

export const CREW_COLOR = '#ff9f43';

/** The picture on each mission's marker and card. */
const ICONS: Record<string, PictogramName> = {
  getaway: 'bank',
  armored: 'truck',
  siege: 'skull',
  turf: 'gunshop',
  race: 'flag',
  duel: 'swords',
  wheels: 'plane',
  radar: 'plane',
  blackbox: 'peak',
  skyfall: 'plane',
  lights: 'bank',
  thunder: 'truck',
  volatile: 'flask',
  antidote: 'flask',
  professor: 'flask',
  speech: 'gunshop',
  hunt: 'bow',
};
export const missionIcon = (id: string): PictogramName => ICONS[id] ?? 'crew';

/**
 * Where the truck is drawn. Its route is straight lines between corners: it cuts each a
 * little, as a driver would, and `turn` is how far its front wheels are steered.
 */
export function roundTruck(truck: TruckState, clock: number) {
  if (truck.stopped) return { ...truckAt(truck, clock), turn: 0 };
  const reach = 7 / Math.max(4, truck.speed);
  const behind = truckAt(truck, clock - reach),
    here = truckAt(truck, clock),
    ahead = truckAt(truck, clock + reach);
  const angle = Math.atan2(behind.x - ahead.x, behind.z - ahead.z);
  return {
    x: (behind.x + here.x * 2 + ahead.x) / 4,
    z: (behind.z + here.z * 2 + ahead.z) / 4,
    angle,
    turn: Math.max(-0.5, Math.min(0.5, angleDelta(behind.angle, ahead.angle) * 0.35)),
  };
}

/** The mission whose circle this is in; the nearest, where some lie side by side. */
export function startAt<M extends { start: Position2D; race?: boolean | undefined }>(
  missions: readonly M[],
  p: Position2D,
) {
  const away = (m: M) => Math.hypot(m.start.x - p.x, m.start.z - p.z);
  return missions
    .filter((m) => inCircle(m, p))
    .reduce<M | null>((best, m) => (best && away(best) <= away(m) ? best : m), null);
}

/**
 * The player's side of crew missions: the ★ start markers (only shown to crews), the alarm
 * when a phase trips it, the armored truck on its shared route, the siege at Pine Hollow and
 * the loot lying on the ground. The server decides how the mission goes; this shows it. The
 * bank's guards and the Purple Kings are the server's too (see Gunmen).
 */
export class CrewPlay {
  private readonly starts = new Map<string, Waymark>();
  private truck: Vehicle | null = null;
  /** What the armored truck looks like; a motorcade's cars are ordinary ones. */
  private armor: ArmoredTruck | null = null;
  /** What the mission is about, lying where it is or where a carrier who fell has dropped it. */
  private readonly loot = new THREE.Group();
  private lying = '';
  private bearer: { avatar: Avatar; id: string; drop: () => void } | null = null;
  private readonly strongbox = new Strongbox();
  private alarmed = '';
  /** A mission has lent the player a weapon. */
  private loaned = false;
  private time = 0;
  constructor(private readonly world: CrewWorld) {
    this.loot.visible = false;
    world.scene.add(this.loot, this.strongbox.group);
  }
  /** The place at hand where this player can work, holding E. */
  private get job(): MissionMark | null {
    return this.world.onFoot ? this.jobAt(this.world.body) : null;
  }
  /** How a crewmate at work here goes about it. */
  taskAt(at: { x: number; y: number; z: number }) {
    const job = this.jobAt(at);
    return job && this.world.stage.taskFor(job, at);
  }
  private jobAt({ x, y, z }: { x: number; y: number; z: number }): MissionMark | null {
    if (!this.net.online) return null;
    return (
      this.net.coop?.marks?.find(
        (m) =>
          m.use &&
          !m.done &&
          Math.hypot(m.x - x, m.z - z) < m.radius &&
          (m.y === undefined || Math.abs(m.y - y) < 4),
      ) ?? null
    );
  }
  /** Working at it: the server counts the time. */
  get working() {
    return this.world.holding && !!this.job;
  }
  private get net() {
    return this.world.net;
  }
  get inCrew() {
    return (this.net.crew?.members.length ?? 0) >= 2;
  }
  /** Where the route line should lead for the crew's mission. */
  get target(): Position2D | null {
    return this.net.coop?.target ?? null;
  }
  /** The mission marker the player stands at, if any. */
  private startHere(): CrewMission | null {
    if (!this.net.online || this.net.coop) return null;
    const p = this.world.focus;
    return startAt(this.net.missions, p);
  }
  prompt(): Prompt | null {
    const job = this.job;
    if (job) return { text: `Hold E · ${job.label ?? 'Work'}`, progress: this.net.coop?.bar };
    return null;
  }
  /** The mission whose marker the player stands at, with what it takes to start it. */
  offer(driving = false): Offer | null {
    const mission = this.job ? null : this.startHere();
    // Only a race is started from the driver's seat.
    if (!mission || (driving && !mission.race)) return null;
    const { crew, self } = this.net;
    const members = crew?.members ?? [];
    const team = crew?.team ?? null;
    const mine = members.find((m) => m.id === self?.id)?.tour ?? [];
    const share = team ? payShare(mission, mine, team.chain) : 1;
    const size = Math.max(1, members.length);
    let need: string | null = null,
      key = driving ? 'Y' : 'E',
      action = mission.duel ? 'Step into the ring' : 'Start the mission';
    if (size < mission.crew) {
      const more = mission.crew - size;
      need = `Takes a team of ${mission.crew}: ${more} more to go`;
      [key, action] = ['P', 'Invite players'];
    } else if (!team) {
      need =
        crew?.leader === self?.id
          ? 'Your team needs a name first'
          : 'Your crew’s leader registers the team first';
      [key, action] = ['J', 'Register your team'];
    } else if (
      !startable(
        mission,
        members.map((m) => m.tour),
      )
    ) {
      need = 'Done this round: it opens again after the others';
      [key, action] = ['J', 'See what is left'];
    }
    const present = (members.length ? members : self ? [self] : []).map(({ id, name }) => {
      const own = id === self?.id;
      const at = own ? this.world.focus : this.net.positionOf(id);
      const here = !!at && inCircle(mission, at);
      return { name, here, seated: here && !mission.race && !own && !this.net.walking(id) };
    });
    if (!need) {
      // Nobody starts it for the others.
      const names = (list: typeof present) => list.map((m) => m.name).join(', ');
      const away = present.filter((m) => !m.here),
        seated = present.filter((m) => m.seated);
      if (away.length) {
        need = `Everyone has to be in the circle · missing: ${names(away)}`;
        action = 'Call them here';
      } else if (seated.length)
        need = `Everyone has to be on foot · still seated: ${names(seated)}`;
    }
    const chain = team && !mission.race && !mission.duel ? chainBonus(team.chain) : 0;
    return {
      id: mission.id,
      title: mission.title,
      tagline: mission.tagline,
      place: mission.place,
      icon: missionIcon(mission.id),
      pay: missionPay({ ...mission, reward: Math.round(mission.reward * share) }),
      payNote:
        share < 1
          ? 'Quarter pay: you have done this one'
          : chain
            ? `+${Math.round(chain * 100)}% for ${team!.chain} in a row`
            : '',
      xp: Math.round(mission.xp * Math.min(1, share)),
      minutes: mission.minutes,
      crew: mission.crew,
      members: present.map(({ name, here }) => ({ name, here })),
      need,
      key,
      action,
    };
  }
  /** E at a start marker (Y from the car, for a race) starts it for the whole crew. */
  interact(driving = false) {
    if (this.job) return true;
    const mission = this.startHere();
    if (!mission || !this.inCrew || (driving && !mission.race)) return false;
    this.net.send({ type: 'crew-start', mission: mission.id });
    return true;
  }
  update(dt: number) {
    this.time += dt;
    const net = this.net;
    const coop = net.online ? net.coop : null;
    // Start markers: only crews see them, and only while they have no mission going.
    const showStarts = net.online && this.inCrew && !coop;
    for (const mission of net.missions) {
      let marker = this.starts.get(mission.id);
      if (!marker) this.starts.set(mission.id, (marker = new Waymark(this.world.scene)));
      const { x, z } = mission.start;
      const near = Math.hypot(x - this.world.focus.x, z - this.world.focus.z) < 900;
      if (!showStarts || !near) marker.hide();
      else
        marker.show(
          { x, y: this.world.city.groundAt(x, z, 50), z },
          {
            icon: missionIcon(mission.id),
            color: CREW_COLOR,
            title: mission.title,
            detail: `${mission.crew}+ players · ${missionPay(mission)}`,
            radius: circleOf(mission),
          },
        );
      marker.update(dt, this.world.camera);
    }
    // A phase that trips the alarm brings the police, once.
    if (coop?.alarm) {
      const key = `${coop.id}:${coop.phase}`;
      if (key !== this.alarmed) {
        this.alarmed = key;
        this.world.wanted.report(Math.max(this.world.wanted.level, coop.alarm));
        this.world.toast('The alarm is ringing · police incoming');
      }
    }
    // The bank's bell rings until the crew is in the car: nobody shakes them off in there.
    if (coop?.id === 'getaway' && !coop.brief && coop.phase > 0 && coop.phase < 4)
      this.world.wanted.ringing(3);
    if (!coop) this.alarmed = '';
    const { arsenal } = this.world;
    if (coop?.lend === undefined) {
      // Only what a mission lent: the ring's sword is `DuelDay`'s to take back.
      if (this.loaned) arsenal.giveBack();
      this.loaned = false;
    } else if (arsenal.lend(coop.lend)) {
      this.loaned = true;
      this.world.toast(`${WEAPONS[coop.lend].name} on loan · yours until the job is done`);
    }
    const line = coop?.radio;
    if (line && line.id !== this.heard) this.world.radio(line.who, line.text);
    this.heard = line?.id ?? '';
    this.world.stage.update(dt, coop, this.world.focus, this.escort(coop));
    this.updateTruck(dt);
    this.world.monsters.siege = coop?.siege ?? null;
    const loot = coop?.loot;
    this.loot.visible = !!loot && !coop?.guest;
    if (loot) {
      if (this.lying !== coop!.id) {
        this.lying = coop!.id;
        this.loot.clear();
        this.loot.add(prize(coop!.id));
      }
      this.loot.position.set(loot.x, this.world.city.groundAt(loot.x, loot.z, 2), loot.z);
      this.loot.rotation.y = loot.x + loot.z;
    }
    this.burden(coop);
    this.spray(coop, dt);
    const { character } = this.world;
    const { job } = this;
    character.task =
      job && this.world.holding ? this.world.stage.taskFor(job, character.position) : null;
    if (coop?.id === 'turf' && coop.phase > 0) {
      const { x, z } = KINGS_STASH;
      this.strongbox.group.position.set(x, this.world.city.groundAt(x, z, 2), z);
      const cracking = coop.phase === 2 ? (coop.bar ?? 0) : 0;
      this.strongbox.show(cracking, coop.phase > 2, dt);
    } else this.strongbox.hide();
  }
  private heard = '';
  private sprayer: { car: Vehicle; boom: THREE.Object3D; was: THREE.Vector3 } | null = null;
  private drops = 0;
  private readonly nozzle = new THREE.Vector3();
  /** The helicopter that sprays the village: its boom, and the mist while it is in the air. */
  private spray(coop: CoopState | null, dt: number) {
    const car = coop?.spray && coop.car ? this.net.cars.get(coop.car)?.vehicle : undefined;
    if (this.sprayer && this.sprayer.car !== car) {
      this.sprayer.boom.removeFromParent();
      this.sprayer = null;
    }
    if (!car) return;
    if (!this.sprayer) {
      const boom = sprayBoom();
      car.mesh.add(boom);
      this.sprayer = { car, boom, was: car.position.clone() };
    }
    const { x, y, z } = car.position;
    if (coop!.spray !== 'on' || y - this.world.city.groundAt(x, z, y) < 6) return;
    // Other players' machines have no speed of their own here: only places.
    const went = this.nozzle
      .copy(car.position)
      .sub(this.sprayer.was)
      .divideScalar(dt || 1);
    this.sprayer.was.copy(car.position);
    const [vx, vz] = went.length() < 90 ? [went.x, went.z] : [0, 0];
    this.drops = Math.min(8, this.drops + dt * 60);
    for (; this.drops >= 1; this.drops--) {
      this.nozzle.set((Math.random() * 2 - 1) * BOOM.half, BOOM.y - 0.1, BOOM.z);
      this.world.mist(car.mesh.localToWorld(this.nozzle), vx, vz);
    }
  }
  /** Whoever has the prize is seen to have it. */
  private burden(coop: CoopState | null) {
    const who = coop && !coop.guest && !coop.brief && this.carrierAt(coop) ? coop.carrier : null;
    const avatar = !who
      ? null
      : who === this.net.self?.id
        ? this.world.character.avatar
        : this.net.avatarOf(who);
    if (this.bearer?.avatar === avatar && this.bearer?.id === coop?.id) return;
    this.bearer?.drop();
    this.bearer = avatar ? { avatar, id: coop!.id, drop: carryPrize(avatar, coop!.id) } : null;
  }
  /** How somebody being brought home goes along: on foot behind the carrier, or in their car. */
  private escort(coop: CoopState | null): Escorted | null {
    if (!coop?.guest || !coop.carrier) return null;
    const own = coop.carrier === this.net.self?.id;
    const vehicle = own ? this.world.seatedIn : this.net.carWith(coop.carrier);
    if (vehicle) {
      const seat = (this.net.carOf(vehicle)?.info.passengers.length ?? 0) + 1;
      return seat > passengerSeats(vehicle.kind) ? null : { rides: vehicle, seat };
    }
    if (own) return { follows: this.world.body };
    const lead = this.net.walking(coop.carrier);
    return lead && { follows: lead };
  }
  /** Where whoever carries the mission's prize walks; null while they are in a car. */
  private carrierAt(coop: CoopState | null) {
    if (!coop?.carrier) return null;
    if (coop.carrier === this.net.self?.id) return this.world.onFoot ? this.world.body : null;
    return this.net.walking(coop.carrier);
  }
  private updateTruck(dt: number) {
    const truck = this.net.online ? this.net.coop?.truck : undefined;
    if (!truck) {
      if (this.truck) {
        this.truck.mesh.removeFromParent();
        this.truck = this.armor = null;
      }
      return;
    }
    if (!this.truck) {
      const at = truckAt(truck, this.net.clock);
      this.truck = new Vehicle(
        this.world.scene,
        8000,
        0x9aa3a8,
        at,
        at.angle,
        (truck.kind ?? 'van') as VehicleKind,
      );
      this.truck.remote = true;
      if (truck.kind) this.world.dress(this.truck);
      else {
        for (const part of this.truck.mesh.children) part.visible = false;
        this.armor = new ArmoredTruck();
        this.truck.mesh.add(this.armor.group);
      }
    }
    const car = this.truck;
    const at = roundTruck(truck, this.net.clock);
    car.previousPosition.copy(car.position);
    car.position.set(at.x, this.world.city.groundAt(at.x, at.z, car.position.y + 1), at.z);
    car.angle = at.angle;
    car.speed = truck.stopped ? 0 : truck.speed;
    car.orient((x, z) => this.world.city.groundAt(x, z, car.position.y + 0.5));
    if (this.armor) {
      const { x, z } = car.previousPosition;
      const moved = Math.hypot(car.position.x - x, car.position.z - z);
      const cracked = this.net.coop!.id === 'armored' && this.net.coop!.phase > 2;
      // A jump (the first sight of it, a late message) is not a turn of the wheels.
      this.armor.update(dt, moved < 3 ? moved : 0, at.turn, !!truck.stopped, cracked);
    } else car.animate(dt);
  }
  /** The truck, for collisions with the player's car. */
  get obstacles(): Vehicle[] {
    return this.truck ? [this.truck] : [];
  }
  blips(): Blip[] {
    const net = this.net;
    if (!net.online) return [];
    const coop = net.coop;
    const blips: Blip[] = [];
    if (!coop && this.inCrew)
      for (const mission of net.missions)
        blips.push({
          ...mission.start,
          color: CREW_COLOR,
          label: '★',
          title: `${mission.title} · crew mission`,
          detail: `${mission.tagline} ${missionPay(mission)}, for a crew of ${mission.crew} or more. Meet here ${mission.race ? 'in your own cars and press Y' : 'and press E'}.`,
        });
    if (!coop) return blips;
    for (const mark of coop.marks ?? [])
      if (!mark.done && (mark.x !== coop.target?.x || mark.z !== coop.target.z))
        blips.push({
          x: mark.x,
          z: mark.z,
          color: CREW_COLOR,
          label: '•',
          title: mark.label ?? coop.title,
          detail: coop.objective,
        });
    if (coop.target)
      blips.push({
        x: coop.target.x,
        z: coop.target.z,
        color: CREW_COLOR,
        ring: true,
        label: '★',
        edge: true,
        title: coop.title,
        detail: coop.objective,
      });
    if (this.truck)
      blips.push({
        x: this.truck.position.x,
        z: this.truck.position.z,
        color: '#ffd34d',
        label: '▣',
        edge: true,
        title: coop.truck?.kind ? 'The car to follow' : 'Armored truck',
        detail: coop.truck?.kind
          ? 'Stay close enough to see it and far enough not to be seen.'
          : 'Drive alongside to force it off the road.',
      });
    const car = coop.car ? net.cars.get(coop.car) : undefined;
    if (car)
      blips.push({
        x: car.vehicle.position.x,
        z: car.vehicle.position.z,
        color: CREW_COLOR,
        label: '⛟',
        title: coop.id === 'getaway' ? 'Getaway car' : 'Your ride',
        detail: 'One drives (E), everyone else rides along (Q).',
      });
    if (coop.loot)
      blips.push({
        ...coop.loot,
        color: '#ffd34d',
        label: '$',
        edge: true,
        title: 'The loot',
        detail: 'Walk over it to pick it up.',
      });
    if (coop.carrier && coop.carrier !== net.self?.id) {
      const at = net.positionOf(coop.carrier);
      if (at)
        blips.push({
          x: at.x,
          z: at.z,
          color: '#ffd34d',
          ring: true,
          label: '$',
          title: 'Carrier',
          detail: 'Your crewmate has the loot. Keep them alive.',
        });
    }
    return blips;
  }
  /** Leaving the world: take the mission's things away. */
  clear() {
    for (const marker of this.starts.values()) marker.hide();
    this.world.monsters.siege = null;
    this.world.stage.clear();
    this.world.arsenal.giveBack();
    this.loaned = false;
    this.heard = '';
    this.loot.visible = false;
    this.burden(null);
    this.spray(null, 0);
    this.world.character.task = null;
    if (this.truck) {
      this.truck.mesh.removeFromParent();
      this.truck = null;
    }
  }
}
