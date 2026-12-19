import * as THREE from 'three';
import { truckAt, type CrewMission } from '../../shared/protocol.js';
import { Vehicle } from '../entities/Vehicle.js';
import type { Agent, Agents } from '../entities/Agents.js';
import type { Monsters } from '../entities/Monsters.js';
import type { Multiplayer } from '../net/Multiplayer.js';
import type { City } from '../world/City.js';
import type { Blip } from '../ui/Minimap.js';
import type { Position2D } from '../core/types.js';
import { dollars } from '../core/format.js';
import type { Prompt } from './Heists.js';
import type { Wanted } from './Police.js';

/** What crew missions need from the game. */
export interface CrewWorld {
  readonly net: Multiplayer;
  readonly scene: THREE.Scene;
  readonly city: City;
  readonly agents: Agents;
  readonly monsters: Monsters;
  readonly wanted: Wanted;
  readonly focus: Position2D;
  readonly onFoot: boolean;
  dress(vehicle: Vehicle): void;
  toast(text: string): void;
}

export const CREW_COLOR = '#ff9f43';
const START_REACH = 12;
const RIVAL = 'crew-rival:';

/** A tall beam of light that marks a place from far away. */
function beam(color: number, radius: number, opacity: number) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, 90, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  mesh.renderOrder = 5;
  return mesh;
}

/**
 * The player's side of crew missions: the ★ start markers (only shown to crews), the alarm
 * when a phase trips it, the armored truck on its shared route, the Purple Kings everyone in
 * the crew fights, the siege at Pine Hollow, and the loot lying on the ground. The server
 * decides how the mission goes; this shows it and reports kills.
 */
export class CrewPlay {
  private readonly starts = new Map<string, THREE.Mesh>();
  private truck: Vehicle | null = null;
  private readonly rivals = new Map<number, Agent>();
  private readonly loot: THREE.Mesh;
  private alarmed = '';
  private time = 0;
  constructor(private readonly world: CrewWorld) {
    this.loot = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.6, 0.6),
      new THREE.MeshStandardMaterial({
        color: 0xffc83d,
        emissive: 0x6b4a00,
        metalness: 0.8,
        roughness: 0.3,
      }),
    );
    this.loot.visible = false;
    world.scene.add(this.loot);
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
    return (
      this.net.missions.find((m) => Math.hypot(m.start.x - p.x, m.start.z - p.z) < START_REACH) ??
      null
    );
  }
  prompt(): Prompt | null {
    const mission = this.startHere();
    if (!mission) return null;
    if (!this.inCrew)
      return { text: `${mission.title} is a crew mission · invite a player from the list (P)` };
    return {
      key: 'E',
      text: `Start ${mission.title} with your crew · ${dollars(mission.reward)} each`,
    };
  }
  /** E at a start marker starts the mission for the whole crew. */
  interact() {
    const mission = this.startHere();
    if (!mission || !this.inCrew) return false;
    this.net.send({ type: 'crew-start', mission: mission.id });
    return true;
  }
  /** A rival from the mission fell on this player's screen. */
  rivalDown(agent: Agent) {
    if (!agent.tag.startsWith(RIVAL)) return;
    this.net.send({ type: 'coop-kill', target: agent.tag.slice(RIVAL.length) });
  }
  update(dt: number) {
    this.time += dt;
    const net = this.net;
    const coop = net.online ? net.coop : null;
    // Start markers: only crews see them, and only while they have no mission going.
    const showStarts = net.online && this.inCrew && !coop;
    for (const mission of net.missions) {
      let marker = this.starts.get(mission.id);
      if (!marker) {
        marker = beam(0xff9f43, 2.2, 0.32);
        this.world.scene.add(marker);
        this.starts.set(mission.id, marker);
      }
      const { x, z } = mission.start;
      marker.visible =
        showStarts && Math.hypot(x - this.world.focus.x, z - this.world.focus.z) < 900;
      if (marker.visible) marker.position.set(x, this.world.city.groundAt(x, z, 50) + 44, z);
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
    if (!coop) this.alarmed = '';
    this.updateTruck(dt);
    this.updateRivals();
    this.world.monsters.siege = coop?.siege ?? null;
    const loot = coop?.loot;
    this.loot.visible = !!loot;
    if (loot) {
      this.loot.position.set(
        loot.x,
        this.world.city.groundAt(loot.x, loot.z, 2) + 0.6 + Math.sin(this.time * 3) * 0.15,
        loot.z,
      );
      this.loot.rotation.y += dt * 1.5;
    }
  }
  private updateTruck(dt: number) {
    const truck = this.net.online ? this.net.coop?.truck : undefined;
    if (!truck) {
      if (this.truck) {
        this.truck.mesh.removeFromParent();
        this.truck = null;
      }
      return;
    }
    if (!this.truck) {
      const at = truckAt(truck, this.net.clock);
      this.truck = new Vehicle(this.world.scene, 8000, 0x9aa3a8, at, at.angle, 'van');
      this.truck.remote = true;
      this.world.dress(this.truck);
    }
    const car = this.truck;
    const at = truckAt(truck, this.net.clock);
    car.previousPosition.copy(car.position);
    car.position.set(at.x, this.world.city.groundAt(at.x, at.z, car.position.y + 1), at.z);
    car.angle = at.angle;
    car.speed = truck.stopped ? 0 : truck.speed;
    car.orient((x, z) => this.world.city.groundAt(x, z, car.position.y + 0.5));
    car.animate(dt);
  }
  /** The truck, for collisions with the player's car. */
  get obstacles(): Vehicle[] {
    return this.truck ? [this.truck] : [];
  }
  private updateRivals() {
    const enemies = this.net.online ? (this.net.coop?.enemies ?? []) : [];
    const agents = this.world.agents;
    for (const enemy of enemies) {
      const agent = this.rivals.get(enemy.id);
      if (!agent && !enemy.dead) {
        const y = this.world.city.groundAt(enemy.x, enemy.z, 2);
        this.rivals.set(
          enemy.id,
          agents.spawn({
            role: 'gang',
            name: 'Purple King',
            x: enemy.x,
            y,
            z: enemy.z,
            angle: Math.random() * Math.PI * 2,
            tag: `${RIVAL}${enemy.id}`,
            health: 110,
          }),
        );
      } else if (agent && enemy.dead && agent.mode !== 'dead') {
        // A crewmate got this one.
        agent.health = 0;
        agent.mode = 'dead';
        agent.deadTime = 0;
      }
    }
    for (const [id, agent] of this.rivals)
      if (!enemies.some((e) => e.id === id)) {
        this.rivals.delete(id);
        if (agent.mode === 'dead') {
          agent.temporary = true;
          agent.despawn = true;
        } else agents.remove(agent);
      }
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
          detail: `${mission.tagline} ${dollars(mission.reward)} and ${mission.xp} XP each. Meet here and press E.`,
        });
    if (!coop) return blips;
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
        title: 'Armored truck',
        detail: 'Drive alongside to force it off the road.',
      });
    const car = coop.car ? net.cars.get(coop.car) : undefined;
    if (car)
      blips.push({
        x: car.vehicle.position.x,
        z: car.vehicle.position.z,
        color: CREW_COLOR,
        label: '⛟',
        title: 'Getaway car',
        detail: 'One drives (E), everyone else rides along (Q).',
      });
    for (const agent of this.rivals.values())
      if (agent.mode !== 'dead')
        blips.push({
          x: agent.position.x,
          z: agent.position.z,
          color: '#c77dd6',
          dot: true,
          title: 'Purple King',
          detail: 'Take them all down.',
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
    for (const marker of this.starts.values()) marker.visible = false;
    this.world.monsters.siege = null;
    this.loot.visible = false;
    if (this.truck) {
      this.truck.mesh.removeFromParent();
      this.truck = null;
    }
    for (const agent of this.rivals.values()) this.world.agents.remove(agent);
    this.rivals.clear();
  }
}
