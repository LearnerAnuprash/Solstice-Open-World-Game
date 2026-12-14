import * as THREE from 'three';
import { Avatar } from '../entities/Avatar.js';
import { Vehicle } from '../entities/Vehicle.js';
import { VEHICLE_TYPES } from '../entities/VehicleTypes.js';
import { weaponModel, releaseWeapon } from '../entities/WeaponModel.js';
import { WEAPONS } from '../game/Weapons.js';
import { normalizeAppearance, type Appearance } from '../core/Appearance.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { PROTOCOL_VERSION, type NetMessage, type PlayerSnapshot } from './Protocol.js';
import {
  LocalTransport,
  SocketTransport,
  type Transport,
  type TransportStatus,
} from './Transport.js';

export type NetMode = 'off' | 'local' | 'server';
interface Sample extends PlayerSnapshot {
  at: number;
}
/** Another player, drawn from interpolated snapshots ~120 ms in the past. */
class RemotePlayer {
  name = 'PLAYER';
  appearance: Appearance | null = null;
  avatar: Avatar | null = null;
  car: Vehicle | null = null;
  weapon = new THREE.Group();
  weaponSlot = -1;
  readonly samples: Sample[] = [];
  readonly position = new THREE.Vector3();
  angle = 0;
  speed = 0;
  dead = false;
  wanted = 0;
  driving = false;
  lastHeard = 0;
  readonly tag: THREE.Sprite;
  private tagText = '';
  constructor(readonly id: string) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    this.tag = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(canvas),
        depthTest: false,
        transparent: true,
      }),
    );
    this.tag.scale.set(2.4, 0.6, 1);
    this.tag.renderOrder = 10;
  }
  label() {
    const text = `${this.name}${this.wanted ? ' ' + '★'.repeat(this.wanted) : ''}`;
    if (text === this.tagText) return;
    this.tagText = text;
    const material = this.tag.material as THREE.SpriteMaterial;
    const canvas = (material.map as THREE.CanvasTexture).image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(14,32,41,.72)';
    ctx.fillRect(8, 12, 240, 40);
    ctx.fillStyle = this.wanted ? '#ffd34d' : '#c1ee80';
    ctx.font = '600 24px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 33, 228);
    material.map!.needsUpdate = true;
  }
}

const cleanName = (name: string) =>
  name
    .replace(/[^\p{L}\p{N} _.-]/gu, '')
    .trim()
    .slice(0, 16)
    .toUpperCase() || 'PLAYER';

export interface LocalPlayer {
  snapshot(): PlayerSnapshot;
  appearance(): Appearance;
}

/**
 * Multiplayer groundwork: presence, movement, vehicles, gunfire, player-versus-player
 * hits and a shared event feed. Each client simulates its own world (traffic, police,
 * missions); peers see each other's avatars and actions.
 */
export class Multiplayer {
  mode: NetMode = 'off';
  name = 'PLAYER';
  status: TransportStatus = 'offline';
  private transport: Transport | null = null;
  readonly remotes = new Map<string, RemotePlayer>();
  private assets: ReferenceAssets | null = null;
  private sendTimer = 0;
  private helloTimer = 0;
  private now = 0;
  onStatus: ((status: TransportStatus, detail?: string) => void) | null = null;
  onShot: ((from: THREE.Vector3, to: THREE.Vector3) => void) | null = null;
  onHit: ((damage: number, from: string) => void) | null = null;
  onEvent: ((text: string) => void) | null = null;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly local: LocalPlayer,
  ) {}
  useReference(assets: ReferenceAssets) {
    this.assets = assets;
  }
  get players() {
    return this.remotes.size;
  }
  connect(mode: NetMode, room: string, url: string) {
    this.disconnect();
    this.mode = mode;
    if (mode === 'off') return;
    const safeRoom = room.replace(/[^a-z0-9-]/gi, '').slice(0, 32) || 'bay-city';
    try {
      this.transport =
        mode === 'local' ? new LocalTransport(safeRoom) : new SocketTransport(url, safeRoom);
    } catch (error) {
      this.setStatus('error', error instanceof Error ? error.message : 'Could not connect.');
      return;
    }
    this.setStatus(this.transport.status);
    this.transport.onStatus = (status, detail) => {
      this.setStatus(status, detail);
      if (status === 'online') this.hello();
    };
    this.transport.onMessage = (message) => this.receive(message);
    if (this.transport.status === 'online') this.hello();
  }
  disconnect() {
    if (this.transport) {
      this.transport.onStatus = null;
      this.transport.close();
      this.transport = null;
    }
    for (const id of [...this.remotes.keys()]) this.drop(id);
    this.mode = 'off';
    this.setStatus('offline');
  }
  private setStatus(status: TransportStatus, detail?: string) {
    this.status = status;
    this.onStatus?.(status, detail);
  }
  private hello() {
    this.transport?.send({
      type: 'hello',
      v: PROTOCOL_VERSION,
      name: this.name,
      appearance: this.local.appearance(),
    });
  }
  shot(from: THREE.Vector3, to: THREE.Vector3) {
    this.transport?.send({ type: 'shot', from: [from.x, from.y, from.z], to: [to.x, to.y, to.z] });
  }
  broadcast(text: string) {
    this.transport?.send({ type: 'event', text: `${this.name} ${text}`.slice(0, 140) });
  }
  private receive(message: NetMessage) {
    let remote = this.remotes.get(message.id);
    if (message.type === 'bye') {
      this.drop(message.id);
      return;
    }
    if (!remote) {
      if (this.remotes.size >= 15) return;
      remote = new RemotePlayer(message.id);
      this.remotes.set(message.id, remote);
      this.scene.add(remote.tag);
      // Ask newcomers' clients to introduce themselves to us too.
      this.hello();
    }
    remote.lastHeard = this.now;
    switch (message.type) {
      case 'hello': {
        remote.name = cleanName(message.name);
        const appearance = normalizeAppearance(message.appearance);
        if (JSON.stringify(appearance) !== JSON.stringify(remote.appearance)) {
          remote.appearance = appearance;
          if (remote.avatar) remote.avatar.setAppearance(appearance);
        }
        break;
      }
      case 'state': {
        const sample: Sample = { ...message, at: this.now };
        if (sample.vehicle && !(sample.vehicle.kind in VEHICLE_TYPES)) delete sample.vehicle;
        remote.samples.push(sample);
        if (remote.samples.length > 20) remote.samples.shift();
        break;
      }
      case 'shot':
        this.onShot?.(new THREE.Vector3(...message.from), new THREE.Vector3(...message.to));
        break;
      case 'hit':
        if (this.transport && message.target === this.transport.selfId)
          this.onHit?.(message.damage, remote.name);
        break;
      case 'event':
        this.onEvent?.(message.text.replace(/[<>]/g, ''));
        break;
    }
  }
  private drop(id: string) {
    const remote = this.remotes.get(id);
    if (!remote) return;
    this.remotes.delete(id);
    remote.avatar?.dispose();
    remote.car?.mesh.removeFromParent();
    releaseWeapon(remote.weapon);
    remote.tag.removeFromParent();
    (remote.tag.material as THREE.SpriteMaterial).map?.dispose();
    remote.tag.material.dispose();
  }
  update(dt: number) {
    this.now += dt;
    if (!this.transport) return;
    this.sendTimer -= dt;
    this.helloTimer -= dt;
    if (this.sendTimer <= 0 && this.transport.status === 'online') {
      this.sendTimer = 1 / 12;
      this.transport.send({ type: 'state', t: this.now, ...this.local.snapshot() });
    }
    if (this.helloTimer <= 0) {
      this.helloTimer = 5;
      if (this.transport.status === 'online') this.hello();
    }
    for (const [id, remote] of this.remotes) {
      if (this.now - remote.lastHeard > 8) {
        this.drop(id);
        continue;
      }
      this.animate(remote, dt);
    }
  }
  private animate(remote: RemotePlayer, dt: number) {
    const renderAt = this.now - 0.12;
    const samples = remote.samples;
    if (!samples.length) return;
    while (samples.length > 2 && samples[1].at <= renderAt) samples.shift();
    const a = samples[0],
      b = samples[1] ?? a;
    const t = b.at > a.at ? THREE.MathUtils.clamp((renderAt - a.at) / (b.at - a.at), 0, 1) : 1;
    remote.position.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
    const turn = Math.atan2(Math.sin(b.angle - a.angle), Math.cos(b.angle - a.angle));
    remote.angle = a.angle + turn * t;
    remote.speed = b.speed;
    remote.dead = b.dead;
    remote.wanted = b.wanted;
    const driving = !!b.vehicle;
    if (driving) {
      if (!remote.car || remote.car.kind !== b.vehicle!.kind) {
        remote.car?.mesh.removeFromParent();
        remote.car = new Vehicle(
          this.scene,
          5000,
          b.vehicle!.color,
          remote.position,
          remote.angle,
          b.vehicle!.kind,
        );
        if (this.assets?.car) remote.car.useReference(this.assets.car);
      }
      remote.car.position.copy(remote.position);
      remote.car.angle = remote.angle;
      remote.car.speed = remote.speed;
      remote.car.animate(dt);
    } else if (remote.car) {
      remote.car.mesh.removeFromParent();
      remote.car = null;
    }
    if (!remote.avatar && this.assets && remote.appearance) {
      remote.avatar = new Avatar(this.assets, remote.appearance);
      this.scene.add(remote.avatar.root);
    }
    const avatar = remote.avatar;
    if (avatar) {
      avatar.root.visible = !driving;
      avatar.root.position.copy(remote.position);
      avatar.root.position.y -= 0.3;
      avatar.root.rotation.set(0, remote.angle, 0);
      if (b.weapon !== remote.weaponSlot && this.assets) {
        remote.weaponSlot = b.weapon;
        releaseWeapon(remote.weapon);
        remote.weapon.add(weaponModel(WEAPONS[b.weapon] ?? WEAPONS[0], this.assets));
        avatar.mountWeapon(remote.weapon, WEAPONS[b.weapon]?.kind === 'sword');
      }
      const armed = !!WEAPONS[b.weapon]?.magazine;
      avatar.pose(0, b.dead ? 0 : Math.abs(remote.speed), armed && b.aiming, 0, false, dt, {
        dead: b.dead,
        aiming: b.aiming,
        sword: WEAPONS[b.weapon]?.kind === 'sword',
      });
    }
    remote.label();
    remote.tag.position.set(
      remote.position.x,
      remote.position.y + (driving ? 2.4 : 2.1),
      remote.position.z,
    );
  }
  /** Bullets can hit other players; the victim's client applies the damage. */
  raycast(ray: THREE.Ray, range: number, box: THREE.Box3, point: THREE.Vector3) {
    let best: string | null = null,
      distance = range;
    for (const [id, remote] of this.remotes) {
      if (remote.dead || !remote.samples.length) continue;
      const r = remote.car ? 1.2 : 0.4;
      box.min.set(remote.position.x - r, remote.position.y - 0.3, remote.position.z - r);
      box.max.set(remote.position.x + r, remote.position.y + 1.6, remote.position.z + r);
      if (ray.intersectBox(box, point)) {
        const d = ray.origin.distanceTo(point);
        if (d < distance) {
          distance = d;
          best = id;
        }
      }
    }
    return { id: best, distance };
  }
  hit(id: string, damage: number) {
    this.transport?.send({ type: 'hit', target: id, damage: Math.min(250, Math.max(0, damage)) });
  }
  /** Map blips for other players. */
  get blips() {
    return [...this.remotes.values()]
      .filter((r) => r.samples.length)
      .map((r) => ({ x: r.position.x, z: r.position.z, name: r.name }));
  }
}
