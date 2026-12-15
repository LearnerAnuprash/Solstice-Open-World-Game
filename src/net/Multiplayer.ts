import * as THREE from 'three';
import { Avatar } from '../entities/Avatar.js';
import { Vehicle } from '../entities/Vehicle.js';
import { isVehicleKind } from '../entities/VehicleTypes.js';
import { EMOTES, isEmote } from '../entities/Emotes.js';
import { weaponModel, releaseWeapon } from '../entities/WeaponModel.js';
import { WEAPONS } from '../game/Weapons.js';
import { normalizeAppearance, type Appearance } from '../core/Appearance.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import {
  PROTOCOL_VERSION,
  parseServerMessage,
  type ChatLine,
  type ClientMessage,
  type CoopJob,
  type CoopState,
  type CrewInfo,
  type HomeInfo,
  type PlayerInfo,
  type PlayerState,
  type Progress,
  type ServerMessage,
} from '../../shared/protocol.js';
import { VoiceChat } from './VoiceChat.js';

export type NetStatus = 'offline' | 'connecting' | 'online' | 'error';
interface Sample extends PlayerState {
  at: number;
}

/** Another player, drawn from interpolated snapshots ~120 ms in the past. */
class RemotePlayer {
  info: PlayerInfo;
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
  emote: string | undefined;
  readonly tag: THREE.Sprite;
  private tagText = '';
  constructor(info: PlayerInfo) {
    this.info = info;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 64;
    this.tag = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(canvas),
        depthTest: false,
        transparent: true,
      }),
    );
    this.tag.scale.set(3, 0.6, 1);
    this.tag.renderOrder = 10;
  }
  get name() {
    return this.info.name;
  }
  label(speaking: boolean, crewmate: boolean) {
    const text = `${speaking ? '🔊 ' : ''}${this.info.name.toUpperCase()}${this.wanted ? ' ' + '★'.repeat(this.wanted) : ''}${this.info.passive ? ' ☮' : ''}`;
    const key = `${text}|${crewmate}`;
    if (key === this.tagText) return;
    this.tagText = key;
    const material = this.tag.material as THREE.SpriteMaterial;
    const canvas = (material.map as THREE.CanvasTexture).image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 320, 64);
    ctx.fillStyle = crewmate ? 'rgba(30,70,52,.8)' : 'rgba(14,32,41,.72)';
    ctx.fillRect(8, 12, 304, 40);
    ctx.fillStyle = this.wanted ? '#ffd34d' : crewmate ? '#9ff0c0' : '#c1ee80';
    ctx.font = '600 24px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 160, 33, 292);
    material.map!.needsUpdate = true;
  }
}

export interface LocalPlayer {
  snapshot(): PlayerState;
}

/**
 * The connection to the Solstice server: other players' avatars and cars, gunfire,
 * player-versus-player hits, homes, chat, crews, co-op jobs and proximity voice. Each
 * client still simulates its own traffic, police and missions.
 */
export class Multiplayer {
  status: NetStatus = 'offline';
  self: PlayerInfo | null = null;
  world = '';
  homes: HomeInfo[] = [];
  crew: CrewInfo | null = null;
  coop: CoopState | null = null;
  jobs: CoopJob[] = [];
  chat: ChatLine[] = [];
  /** Player list, including those whose first position has not arrived yet. */
  readonly roster = new Map<string, PlayerInfo>();
  readonly remotes = new Map<string, RemotePlayer>();
  readonly voice: VoiceChat;
  private socket: WebSocket | null = null;
  private assets: ReferenceAssets | null = null;
  private sendTimer = 0;
  private now = 0;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private wanted = false;
  private readonly scene: THREE.Scene;
  private readonly local: LocalPlayer;
  onStatus: ((status: NetStatus, detail?: string) => void) | null = null;
  onWelcome: ((first: boolean, progress: Progress, savedAt: number | null) => void) | null = null;
  onShot: ((from: THREE.Vector3, to: THREE.Vector3) => void) | null = null;
  onHit: ((damage: number, from: string) => void) | null = null;
  onNotice: ((text: string) => void) | null = null;
  onChat: ((line: ChatLine) => void) | null = null;
  onHomes: ((homes: HomeInfo[]) => void) | null = null;
  onRoster: (() => void) | null = null;
  onCrew: ((crew: CrewInfo | null) => void) | null = null;
  onInvite: ((from: string, name: string) => void) | null = null;
  onCoop: ((coop: CoopState | null) => void) | null = null;
  onCoopResult: ((title: string, passed: boolean, detail: string) => void) | null = null;
  onReward: ((cash: number, xp: number, reason: string) => void) | null = null;
  onSaved: ((at: number) => void) | null = null;
  onSaveDenied: ((reason: string) => void) | null = null;
  onEvict: ((x: number, z: number) => void) | null = null;
  private welcomed = false;
  constructor(scene: THREE.Scene, local: LocalPlayer) {
    this.scene = scene;
    this.local = local;
    this.voice = new VoiceChat(
      (to, data) => this.send({ type: 'rtc', to, data }),
      () => this.self?.id ?? '',
    );
  }
  useReference(assets: ReferenceAssets) {
    this.assets = assets;
  }
  get online() {
    return this.status === 'online';
  }
  get players() {
    return this.roster.size;
  }
  get mode() {
    return this.wanted ? 'server' : 'off';
  }
  /** Connect to the game server this page was served from. */
  connect() {
    this.wanted = true;
    this.open();
  }
  private open() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    this.setStatus('connecting');
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.onmessage = (event) => {
      if (typeof event.data !== 'string' || event.data.length > 64 * 1024) return;
      try {
        const message = parseServerMessage(JSON.parse(event.data));
        if (message) this.receive(message);
      } catch {
        /* Ignore malformed frames. */
      }
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.clearWorld();
      if (event.code === 4000) {
        this.wanted = false;
        this.setStatus('error', 'You signed in from another tab. This one is now offline.');
        return;
      }
      if (!this.wanted) return this.setStatus('offline');
      // Reconnect with backoff; the server keeps the house for whoever logs in next.
      const delay = Math.min(15000, 1000 * 2 ** this.retry++);
      this.setStatus('connecting', `Connection lost. Retrying in ${Math.round(delay / 1000)} s…`);
      this.retryTimer = setTimeout(() => this.open(), delay);
    };
  }
  disconnect() {
    this.wanted = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.socket?.close();
    this.socket = null;
    this.voice.disable();
    this.clearWorld();
    this.setStatus('offline');
  }
  private clearWorld() {
    for (const id of [...this.remotes.keys()]) this.drop(id);
    this.roster.clear();
    this.onRoster?.();
  }
  private setStatus(status: NetStatus, detail?: string) {
    this.status = status;
    this.onStatus?.(status, detail);
  }
  send(message: ClientMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
  shot(from: THREE.Vector3, to: THREE.Vector3) {
    this.send({ type: 'shot', from: [from.x, from.y, from.z], to: [to.x, to.y, to.z] });
  }
  broadcast(text: string) {
    this.send({ type: 'event', text: text.slice(0, 140) });
  }
  playerByName(name: string) {
    const wanted = name.toLowerCase();
    return [...this.roster.values()].find((p) => p.name.toLowerCase() === wanted) ?? null;
  }
  private receive(message: ServerMessage) {
    switch (message.type) {
      case 'welcome': {
        if (message.v !== PROTOCOL_VERSION) {
          this.wanted = false;
          this.socket?.close();
          this.setStatus('error', 'The server runs a different version. Reload the page.');
          return;
        }
        this.retry = 0;
        this.self = message.you;
        this.world = message.world;
        this.homes = message.homes;
        this.jobs = message.jobs;
        this.chat = [...message.chat];
        this.voice.ice = message.ice as RTCIceServer[];
        this.roster.clear();
        for (const player of message.players) this.roster.set(player.id, player);
        const first = !this.welcomed;
        this.welcomed = true;
        this.setStatus('online');
        this.onWelcome?.(first, message.progress, message.savedAt);
        this.onHomes?.(this.homes);
        this.onRoster?.();
        if (this.voice.active) this.send({ type: 'voice', enabled: true });
        return;
      }
      case 'join':
        this.roster.set(message.player.id, message.player);
        this.onRoster?.();
        return;
      case 'player':
        if (message.player.id === this.self?.id) this.self = message.player;
        else {
          this.roster.set(message.player.id, message.player);
          const remote = this.remotes.get(message.player.id);
          if (remote) this.updateInfo(remote, message.player);
        }
        this.onRoster?.();
        return;
      case 'leave':
        this.roster.delete(message.id);
        this.drop(message.id);
        this.onRoster?.();
        return;
      case 'state': {
        const info = this.roster.get(message.id);
        if (!info) return;
        let remote = this.remotes.get(message.id);
        if (!remote) {
          remote = new RemotePlayer(info);
          this.remotes.set(message.id, remote);
          this.scene.add(remote.tag);
        }
        const { type: _type, id: _id, ...state } = message;
        const sample: Sample = { ...state, at: this.now };
        if (sample.vehicle && !isVehicleKind(sample.vehicle.kind)) delete sample.vehicle;
        remote.samples.push(sample);
        if (remote.samples.length > 20) remote.samples.shift();
        return;
      }
      case 'shot':
        this.onShot?.(new THREE.Vector3(...message.from), new THREE.Vector3(...message.to));
        return;
      case 'hit':
        this.onHit?.(message.damage, this.roster.get(message.id)?.name ?? 'Someone');
        return;
      case 'emote':
        return;
      case 'homes':
        this.homes = message.homes;
        this.onHomes?.(message.homes);
        return;
      case 'chat':
        this.chat.push(message.line);
        if (this.chat.length > 60) this.chat.shift();
        this.onChat?.(message.line);
        return;
      case 'voice-peers':
        this.voice.setPeers(message.peers);
        return;
      case 'rtc':
        void this.voice.signal(message.from, message.data);
        return;
      case 'crew':
        this.crew = message.crew;
        this.onCrew?.(message.crew);
        return;
      case 'invite':
        this.onInvite?.(message.from, message.name);
        return;
      case 'coop':
        this.coop = message.mission;
        this.onCoop?.(message.mission);
        return;
      case 'coop-result':
        this.onCoopResult?.(message.title, message.passed, message.detail);
        return;
      case 'reward':
        this.onReward?.(message.cash, message.xp, message.reason);
        return;
      case 'saved':
        this.onSaved?.(message.at);
        return;
      case 'save-denied':
        this.onSaveDenied?.(message.reason);
        return;
      case 'evict':
        this.onEvict?.(message.x, message.z);
        return;
      case 'notice':
        this.onNotice?.(message.text);
        return;
      case 'error':
        this.onNotice?.(message.reason);
        return;
    }
  }
  private updateInfo(remote: RemotePlayer, info: PlayerInfo) {
    const before = JSON.stringify(remote.info.appearance);
    remote.info = info;
    if (remote.avatar && JSON.stringify(info.appearance) !== before)
      remote.avatar.setAppearance(normalizeAppearance(info.appearance));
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
    if (this.status !== 'online') return;
    this.sendTimer -= dt;
    if (this.sendTimer <= 0) {
      this.sendTimer = 1 / 12;
      this.send({ type: 'state', ...this.local.snapshot() });
    }
    for (const remote of this.remotes.values()) this.animate(remote, dt);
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
    remote.emote = b.emote;
    const driving = !!b.vehicle;
    if (driving) {
      if (
        !remote.car ||
        remote.car.kind !== b.vehicle!.kind ||
        remote.car.color !== b.vehicle!.color
      ) {
        remote.car?.mesh.removeFromParent();
        remote.car = new Vehicle(
          this.scene,
          5000,
          b.vehicle!.color,
          remote.position,
          remote.angle,
          b.vehicle!.kind as never,
        );
        this.assets?.dressVehicle(remote.car);
      }
      remote.car.position.copy(remote.position);
      remote.car.angle = remote.angle;
      remote.car.speed = remote.speed;
      remote.car.animate(dt);
    } else if (remote.car) {
      remote.car.mesh.removeFromParent();
      remote.car = null;
    }
    if (!remote.avatar && this.assets) {
      remote.avatar = new Avatar(
        this.assets,
        normalizeAppearance(remote.info.appearance as Appearance),
      );
      this.scene.add(remote.avatar.root);
    }
    const avatar = remote.avatar;
    if (avatar) {
      // Riders stay visible on motorcycles; car drivers are hidden inside.
      const riding = driving && remote.car?.kind === 'motorcycle' && remote.car.referenceModel;
      avatar.root.visible = !driving || !!riding;
      if (riding) {
        if (avatar.root.parent !== remote.car!.mesh) remote.car!.mesh.add(avatar.root);
        avatar.root.position.set(Vehicle.SADDLE.x, Vehicle.SADDLE.y, Vehicle.SADDLE.z);
        avatar.root.rotation.set(0, 0, 0);
        avatar.pose(0, 0, false, 0, false, dt, { clip: 'Driving_Loop' });
      } else {
        if (avatar.root.parent !== this.scene) this.scene.add(avatar.root);
        avatar.root.position.copy(remote.position);
        avatar.root.position.y -= 0.3;
        avatar.root.rotation.set(0, remote.angle, 0);
      }
      if (b.weapon !== remote.weaponSlot && this.assets) {
        remote.weaponSlot = b.weapon;
        releaseWeapon(remote.weapon);
        remote.weapon.add(weaponModel(WEAPONS[b.weapon] ?? WEAPONS[0], this.assets));
        avatar.mountWeapon(remote.weapon, WEAPONS[b.weapon]?.kind === 'sword');
      }
      const armed = !!WEAPONS[b.weapon]?.magazine;
      if (!riding)
        avatar.pose(0, b.dead ? 0 : Math.abs(remote.speed), armed && b.aiming, 0, false, dt, {
          dead: b.dead,
          aiming: b.aiming,
          sword: WEAPONS[b.weapon]?.kind === 'sword',
          clip: isEmote(remote.emote) ? EMOTES[remote.emote] : undefined,
        });
    }
    const crewmate = !!this.crew?.members.some((m) => m.id === remote.info.id);
    remote.label(this.voice.speaking(remote.info.id), crewmate);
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
      if (remote.dead || !remote.samples.length || remote.info.passive) continue;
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
    this.send({ type: 'hit', target: id, damage: Math.min(250, Math.max(0, damage)) });
  }
  positionOf(id: string) {
    const remote = this.remotes.get(id);
    return remote?.samples.length ? remote.position : null;
  }
  /** Map blips for other players. */
  get blips() {
    return [...this.remotes.values()]
      .filter((r) => r.samples.length)
      .map((r) => ({
        x: r.position.x,
        z: r.position.z,
        name: r.name,
        crew: !!this.crew?.members.some((m) => m.id === r.info.id),
      }));
  }
}
