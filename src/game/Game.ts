import { buildMedievalVillages } from '../world/MedievalVillage.js';
import { Monsters } from '../entities/Monsters.js';
import { Progression } from './Progression.js';
import { WEAPONS } from './Weapons.js';
import { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { WorldAssets } from '../assets/WorldAssets.js';
import { AppearancePicker } from '../ui/AppearancePicker.js';
import { GameRenderer } from '../rendering/GameRenderer.js';
import { CAMERA_MODES, ChaseCamera } from '../rendering/ChaseCamera.js';
import { DrivingEffects } from '../rendering/DrivingEffects.js';
import { City } from '../world/City.js';
import { Vehicle } from '../entities/Vehicle.js';
import { Character } from '../entities/Character.js';
import { Traffic } from '../entities/Traffic.js';
import { Pedestrians } from '../entities/Pedestrians.js';
import { Agents, type Agent } from '../entities/Agents.js';
import { Input } from '../core/Input.js';
import { SaveStore } from '../core/SaveStore.js';
import { HUD, element } from '../ui/HUD.js';
import { Minimap, type Blip } from '../ui/Minimap.js';
import { AudioEngine } from './AudioEngine.js';
import { Combat, type HitKind } from './Combat.js';
import { impactDamage } from './Vitals.js';
import { Wanted, Police } from './Police.js';
import { Heists, type HeistContext, type Prompt } from './Heists.js';
import { Voice, type VoiceMode } from './Voice.js';
import { Dialogue, LINES, pick, type Speaker } from './Dialogue.js';
import { MissionBoard, type MissionWorld } from './Missions.js';
import { Multiplayer, type NetMode } from '../net/Multiplayer.js';
import { WORLD } from '../world/Terrain.js';
import { Race } from './Race.js';
import { SPAWN, RACE } from '../core/config.js';
import { distance2D } from '../core/math.js';
import { crowdAppearance } from '../core/Appearance.js';
import type { Action, Atmosphere, Position2D } from '../core/types.js';

const NAMES = [
  'JESS',
  'OMAR',
  'LENA',
  'RAY',
  'PRIYA',
  'TOMAS',
  'KAI',
  'NORA',
  'DEV',
  'MAYA',
  'LUIS',
  'ZOE',
  'SAM',
  'IRIS',
];
const ATMOSPHERE_CYCLE: Atmosphere[] = ['sunset', 'night', 'day'];

/** Orchestrates systems; each system owns its geometry, state, and update logic. */
export class Game implements MissionWorld {
  readonly referenceAssets = new ReferenceAssets();
  readonly worldAssets = new WorldAssets();
  private appearancePicker: AppearancePicker | null = null;
  private assetsReady = false;
  readonly graphics = new GameRenderer(element('game'));
  readonly city = new City(this.graphics.scene);
  readonly starter = new Vehicle(this.graphics.scene, 0, 0x7ac9bb, SPAWN, 0, 'sports');
  readonly traffic = new Traffic(this.graphics.scene);
  readonly crowd = new Pedestrians(this.graphics.scene, this.city);
  readonly character = new Character(this.graphics.scene);
  readonly race = new Race(this.graphics.scene);
  readonly combat = new Combat(this.graphics.scene);
  readonly effects = new DrivingEffects(this.graphics.scene);
  readonly camera = new ChaseCamera(this.graphics.camera);
  readonly save = new SaveStore();
  readonly progression = new Progression(this.save.data.xp);
  readonly monsters = new Monsters(this.graphics.scene, this.city, (xp) => this.awardXP(xp));
  readonly audio = new AudioEngine();
  readonly agents = new Agents(this.graphics.scene, this.city);
  readonly wanted = new Wanted();
  readonly police = new Police(this.graphics.scene, this.city, this.agents, this.wanted);
  readonly heists = new Heists(
    this.graphics.scene,
    this.city.venues,
    this.agents,
    this.wanted,
    this.audio,
  );
  readonly voice = new Voice(() => this.audio.voiceOutput());
  readonly dialogue = new Dialogue(this.voice, {
    subtitle: (name, text) => this.hud.subtitle(name, text),
    offer: (offer) => this.hud.offer(offer),
  });
  readonly net = new Multiplayer(this.graphics.scene, {
    snapshot: () => ({
      ...this.character.snapshot(),
      ...(this.vehicle
        ? {
            x: this.vehicle.position.x,
            y: this.vehicle.position.y,
            z: this.vehicle.position.z,
            angle: this.vehicle.angle,
            speed: this.vehicle.speed,
            vehicle: { kind: this.vehicle.kind, color: this.vehicle.color },
          }
        : {}),
      wanted: this.wanted.level,
    }),
    appearance: () => this.character.appearance,
  });
  readonly missions: MissionBoard;
  readonly input = new Input(
    (action) => this.action(action),
    () => this.started && !this.paused && !this.mapOpen,
    (message) => this.hud.toast(message),
  );
  readonly minimap = new Minimap(this.city);
  readonly hud: HUD;
  readonly vehicles = [this.starter, ...this.traffic.vehicles];
  vehicle: Vehicle | null = this.starter;
  nearby: Vehicle | null = null;
  started = false;
  paused = false;
  mapOpen = false;
  elapsed = 0;
  respawnTimer = 0;
  cash: number;
  private prompt: Prompt | null = null;
  private lastShot = -Infinity;
  private ambientTimer = 0;
  private favorCooldown = 40;
  private readonly talkedTo = new Map<number, number>();
  private readonly shouted = new Set<number>();
  private lastShout = 0;
  private deathHandled = false;
  private deathHospital: (typeof this.city.landmarks)[number] | null = null;
  private lastTime = 0;
  private accumulator = 0;
  private uiTimer = 0;
  private saveTimer = 0;
  private distance = 0;
  private running = true;
  constructor() {
    this.starter.controlled = true;
    this.character.arsenal.level = this.progression.level;
    this.cash = this.save.data.cash;
    this.voice.mode = this.save.data.voice;
    this.net.name = this.save.data.playerName;
    this.missions = new MissionBoard(this, this.save.data.missions);
    this.hud = new HUD(
      {
        play: () => this.start(),
        pause: () => this.togglePause(),
        resume: () => this.setPause(false),
        reset: () => {
          this.reset();
          this.setPause(false);
        },
        race: () => this.toggleRace(),
        map: () => this.toggleMap(),
        quality: (quality) => {
          this.graphics.setQuality(quality);
          this.save.write({ quality });
        },
        atmosphere: (atmosphere) => this.setAtmosphere(atmosphere),
        sound: () => {
          this.audio.enabled = !this.audio.enabled;
          this.hud.setSound(this.audio.enabled);
          this.save.write({ sound: this.audio.enabled });
        },
      },
      this.save.data,
    );
    this.graphics.setQuality(this.save.data.quality);
    this.graphics.setAtmosphere(this.save.data.atmosphere);
    this.city.setAtmosphere(this.save.data.atmosphere);
    this.audio.enabled = this.save.data.sound;
    this.distance = this.save.data.distance;
    this.wireSystems();
    this.wireSettings();
    window.addEventListener('blur', () => {
      if (this.started && !this.mapOpen) this.setPause(true);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.started && !this.mapOpen) this.setPause(true);
    });
    window.addEventListener('pagehide', () => {
      this.save.write({ distance: this.distance, cash: this.cash });
      this.net.disconnect();
    });
    this.graphics.renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.running = false;
      this.audio.update(0, false, false, true);
      element('error-message').textContent =
        'The graphics context was interrupted. Reload the game, or choose a lower graphics setting after restarting.';
      element('error').classList.remove('hidden');
    });
  }
  get scene() {
    return this.graphics.scene;
  }
  get position(): Position2D {
    return this.vehicle?.position ?? this.character.position;
  }
  private get focus() {
    return this.vehicle?.position ?? this.character.position;
  }
  /** Connect crime, combat and network callbacks between systems. */
  private wireSystems() {
    this.combat.agents = this.agents;
    this.combat.remotes = this.net;
    this.combat.onHit = (kind, killed, agent) => this.crime(kind, killed, agent);
    this.agents.events.shot = (agent, from, to) => {
      this.combat.tracer(from, to);
      this.audio.gunshot(1 - Math.min(1, agent.position.distanceTo(this.focus) / 140));
    };
    this.police.onVehicle = (vehicle, added) =>
      added ? this.addVehicle(vehicle) : this.removeVehicle(vehicle);
    this.missions.onResult = (mission, state) => {
      if (state === 'passed') {
        this.earn(mission.reward, mission.title);
        if (mission.xp) this.awardXP(mission.xp);
        this.hud.banner(
          'MISSION PASSED',
          `${mission.title} · +$${mission.reward.toLocaleString('en-US')}`,
          'good',
        );
        if (mission.id !== 'favor' && !this.save.data.missions.includes(mission.id))
          this.save.write({ missions: [...this.save.data.missions, mission.id] });
        this.net.broadcast(`completed ${mission.title}.`);
        this.audio.checkpoint();
      } else this.hud.banner('MISSION FAILED', mission.failReason, 'bad');
    };
    this.net.onShot = (from, to) => {
      this.combat.tracer(from, to);
      this.audio.gunshot(1 - Math.min(1, from.distanceTo(this.focus) / 140));
    };
    this.net.onHit = (damage, from) => {
      if (this.character.vitals.dead) return;
      this.character.vitals.damage(damage, 'attack');
      this.hud.toast(`${from} hit you`);
    };
    this.net.onEvent = (text) => this.hud.toast(text);
    this.net.onStatus = (status, detail) => {
      const label = element('mp-status');
      const players = this.net.players;
      label.textContent =
        status === 'online'
          ? `Online · ${this.net.mode === 'local' ? 'this device' : 'relay'}${players ? ` · ${players} other player${players === 1 ? '' : 's'}` : ''}`
          : status === 'connecting'
            ? 'Connecting…'
            : status === 'error'
              ? (detail ?? 'Connection failed')
              : 'Offline';
      label.className = status;
    };
  }
  /** Pause-menu controls for voices and multiplayer. */
  private wireSettings() {
    const voice = element<HTMLSelectElement>('voice-setting');
    voice.value = this.save.data.voice;
    voice.addEventListener('change', () => {
      this.voice.mode = voice.value as VoiceMode;
      this.save.write({ voice: this.voice.mode });
      if (this.voice.mode === 'speech' && !this.voice.hasSpeech)
        this.hud.toast('No on-device voices found. Using gibberish voices instead.');
    });
    const mode = element<HTMLSelectElement>('mp-mode');
    const server = element<HTMLInputElement>('mp-server');
    const room = element<HTMLInputElement>('mp-room');
    const name = element<HTMLInputElement>('mp-name');
    server.value = this.save.data.netServer;
    room.value = this.save.data.netRoom;
    name.value = this.save.data.playerName;
    const showServer = () =>
      element('mp-server-row').classList.toggle('hidden', mode.value !== 'server');
    mode.addEventListener('change', showServer);
    showServer();
    // A shared link such as ?room=friends&server=wss://example.org joins automatically.
    const params = new URLSearchParams(location.search);
    if (params.get('room')) {
      room.value = params.get('room')!;
      mode.value = params.get('server') ? 'server' : 'local';
      if (params.get('server')) server.value = params.get('server')!;
      showServer();
    }
    element('mp-connect').addEventListener('click', () => {
      const chosen = mode.value as NetMode;
      if (chosen === 'server' && !/^wss?:\/\//.test(server.value)) {
        this.hud.toast('Server addresses start with ws:// or wss://');
        return;
      }
      this.net.name = name.value.trim().slice(0, 16) || this.save.data.playerName;
      this.save.write({ playerName: this.net.name, netServer: server.value, netRoom: room.value });
      this.net.connect(chosen, room.value, server.value);
      element('mp-connect').textContent = chosen === 'off' ? 'CONNECT ↗' : 'RECONNECT ↗';
      element('mp-connect').blur();
    });
    if (params.get('room')) queueMicrotask(() => element('mp-connect').click());
  }
  async initialize() {
    let worldProgress = '';
    await Promise.all([
      this.referenceAssets.load((message) => {
        element('loading-message').textContent = `${message}${worldProgress}`;
      }),
      this.worldAssets.load((done, total) => {
        worldProgress = ` · surfaces and furniture ${done} / ${total}`;
      }),
    ]);
    element('loading-message').textContent = 'Painting façades and planting trees…';
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    this.city.dress(this.worldAssets);
    this.character.useReference(this.referenceAssets, this.save.data.appearance);
    this.crowd.useReference(this.referenceAssets);
    this.agents.useReference(this.referenceAssets);
    this.net.useReference(this.referenceAssets);
    buildMedievalVillages(this.city, this.referenceAssets);
    this.monsters.populate(this.referenceAssets);
    for (const car of this.vehicles) car.useReference(this.referenceAssets.car!);
    this.appearancePicker = new AppearancePicker(
      this.referenceAssets,
      this.character.appearance,
      this.graphics.scene.environment,
      (appearance) => this.character.setAppearance(appearance),
    );
    this.assetsReady = true;
    element<HTMLButtonElement>('play-button').disabled = false;
    this.camera.update(0, this.vehicle, this.character, this.input, this.city, true, this.starter);
    this.city.updateShadows(this.position);
    element('loading-message').textContent = 'Polishing the paintwork…';
    await this.graphics.renderer.compileAsync(this.graphics.scene, this.graphics.camera);
    this.graphics.render(0, this.position);
    element('loading').classList.add('fade-out');
    setTimeout(() => element('loading').classList.add('hidden'), 700);
    requestAnimationFrame((time) => this.frame(time));
  }
  start() {
    if (this.started || !this.assetsReady) return;
    this.save.write({ appearance: this.character.appearance });
    this.appearancePicker?.dispose();
    this.appearancePicker = null;
    this.started = true;
    this.hud.start();
    this.camera.snap();
    this.input.clear();
    void this.audio
      .start()
      .catch(() => this.hud.toast('Audio is unavailable in this browser. You can still explore.'));
    this.hud.toast(
      'W A S D to drive · E to step outside · Talk to people with a ◆ marker for work.',
    );
  }
  private action(action: Action) {
    if (!this.started) return;
    if (action === 'pause') {
      if (this.mapOpen) this.toggleMap();
      else this.togglePause();
      return;
    }
    if (action === 'map' && this.started && !this.paused) {
      this.toggleMap();
      return;
    }
    if (!this.started || this.paused || this.mapOpen || this.character.vitals.dead) return;
    if (action === 'accept' || action === 'decline') {
      this.dialogue.answer(action === 'accept');
      return;
    }
    if (action === 'interact') this.interact();
    else if (action === 'camera') {
      this.camera.cycle();
      this.hud.toast(CAMERA_MODES[this.camera.mode]);
    } else if (action === 'race') this.toggleRace();
    else if (action === 'reset') this.reset();
    else if (action === 'horn' && this.vehicle) {
      this.audio.horn();
      if (this.vehicle.emergencyLights.length) {
        this.vehicle.siren = !this.vehicle.siren;
        this.hud.toast(this.vehicle.siren ? 'Emergency lights on' : 'Emergency lights off');
      }
    } else if (action.startsWith('weapon') && !this.vehicle) {
      if (action === 'weaponNext' || action === 'weaponPrevious')
        this.character.cycleWeapon(action === 'weaponNext' ? 1 : -1);
      else {
        const slot = Number(action.slice(-1)) - 1;
        if (!this.character.arsenal.unlocked(slot)) {
          this.hud.toast(
            `${WEAPONS[slot].name} unlocks at level ${WEAPONS[slot].level} · Defeat village creatures to earn XP.`,
          );
          return;
        }
        this.character.equip(slot);
      }
      this.hud.toast(this.character.arsenal.weapon.name);
    } else if (action === 'reload' && !this.vehicle) this.character.arsenal.reload();
    else if (action === 'jump' && !this.vehicle) this.character.jump();
  }
  setPause(value: boolean) {
    this.paused = value;
    if (value) this.input.releaseMouse();
    this.input.clear();
    this.character.aiming = false;
    this.hud.pause(value);
    this.accumulator = 0;
  }
  togglePause() {
    if (!this.started) return;
    if (this.mapOpen) this.toggleMap();
    this.setPause(!this.paused);
  }
  toggleMap() {
    if (!this.started) return;
    this.mapOpen = !this.mapOpen;
    if (this.mapOpen) this.input.releaseMouse();
    this.input.clear();
    this.character.aiming = false;
    this.hud.map(this.mapOpen);
  }
  setAtmosphere(atmosphere: Atmosphere) {
    this.graphics.setAtmosphere(atmosphere);
    this.city.setAtmosphere(atmosphere);
    this.hud.setAtmosphere(atmosphere);
    this.save.write({ atmosphere });
    (element('time-setting') as HTMLSelectElement).value = atmosphere;
  }
  private findNearby() {
    this.nearby = null;
    if (this.vehicle) return;
    let distance = 5.5;
    for (const car of this.vehicles) {
      const d = distance2D(this.character.position, car.position);
      if (
        d < distance &&
        Math.abs(car.speed) < 7 &&
        Math.abs(car.position.y - this.character.position.y) < 2.5
      ) {
        this.nearby = car;
        distance = d;
      }
    }
  }
  addVehicle(vehicle: Vehicle) {
    if (this.assetsReady) vehicle.useReference(this.referenceAssets.car!);
    if (!this.vehicles.includes(vehicle)) this.vehicles.push(vehicle);
  }
  removeVehicle(vehicle: Vehicle) {
    if (vehicle === this.vehicle) return;
    const index = this.vehicles.indexOf(vehicle);
    if (index >= 0) this.vehicles.splice(index, 1);
    vehicle.mesh.removeFromParent();
  }
  /** Voice for an agent: their body and a stable seed. */
  speaker(agent: Agent, urgent = false): Speaker {
    return {
      name: agent.name.toUpperCase(),
      voice: { body: agent.appearance.body, seed: (agent.id * 0.6180339) % 1, urgent },
    };
  }
  private walkerSpeaker(index: number, urgent = false): Speaker {
    return {
      name: NAMES[index % NAMES.length],
      voice: { body: crowdAppearance(index).body, seed: (index * 0.38196) % 1, urgent },
    };
  }
  earn(amount: number, reason: string) {
    this.cash += amount;
    this.save.write({ cash: this.cash });
    this.hud.toast(`+$${amount.toLocaleString('en-US')} · ${reason}`);
    this.audio.cash();
  }
  spend(amount: number) {
    if (this.cash < amount) return false;
    this.cash -= amount;
    this.save.write({ cash: this.cash });
    return true;
  }
  /** Crimes the player commits, as witnessed by the city. */
  private crime(kind: HitKind, killed: boolean, agent?: Agent) {
    const inCity = Math.abs(this.focus.x) < 640 && Math.abs(this.focus.z) < 640;
    if (kind === 'creature') return;
    if (kind === 'pedestrian') {
      if (!inCity) return;
      if (killed) this.wanted.report(Math.max(2, this.wanted.level));
      else this.wanted.report(1);
      return;
    }
    if (!agent) return;
    if (agent.role === 'gang') return;
    if (agent.role === 'police') {
      this.wanted.report(
        killed ? Math.min(5, Math.max(3, this.wanted.level + 1)) : Math.max(2, this.wanted.level),
      );
      return;
    }
    if (agent.role === 'contact') this.wanted.report(killed ? 2 : 1);
    else this.wanted.report(killed ? 3 : 2);
    this.agents.alarm(agent.tag);
  }
  interact() {
    if (this.character.vitals.dead) return;
    const context = this.heistContext();
    if (
      !this.vehicle &&
      this.heists.interact(
        context,
        () => this.sleep(),
        () => {
          this.character.vitals.health = 100;
          this.character.vitals.armor = 100;
          this.hud.toast('Body armor on · Health restored');
          this.audio.cash();
        },
      )
    )
      return;
    if (this.vehicle) {
      const car = this.vehicle;
      car.stop();
      car.controlled = false;
      car.parked = true;
      this.character.position.set(
        car.position.x - Math.cos(car.angle) * 2.4,
        car.position.y,
        car.position.z + Math.sin(car.angle) * 2.4,
      );
      this.city.resolve(this.character.position, 0.4, 0, 0, car.position.y);
      this.character.position.y =
        this.city.groundAt(
          this.character.position.x,
          this.character.position.z,
          car.position.y + 0.4,
        ) + 0.3;
      this.character.speed = 0;
      this.character.angle = car.angle;
      this.character.verticalSpeed = 0;
      this.character.mesh.visible = true;
      this.camera.angle = car.angle;
      this.input.orbit = 0;
      this.vehicle = null;
      this.camera.snap();
      this.hud.setWalking(true);
    } else {
      this.findNearby();
      if (!this.nearby) {
        if (this.prompt?.key !== 'E') this.hud.toast('Walk closer to a stopped car, then press E.');
        return;
      }
      this.vehicle = this.nearby;
      this.vehicle.controlled = true;
      this.vehicle.parked = false;
      this.vehicle.stop();
      this.vehicle.siren = false;
      this.character.mesh.visible = false;
      this.camera.angle = this.vehicle.angle;
      this.camera.snap();
      this.input.orbit = 0;
      this.hud.setWalking(false);
      this.hud.toast(`${this.vehicle.name} · The keys are yours.`);
      // Taking a police cruiser in front of officers is a crime.
      if (
        this.vehicle.kind === 'police' &&
        this.police.officers.some(
          (o) => o.mode !== 'dead' && o.position.distanceTo(this.character.position) < 40,
        )
      )
        this.wanted.report(Math.max(2, this.wanted.level));
    }
    this.input.clear();
    this.character.aiming = false;
    this.findNearby();
  }
  /** Sleep at the safehouse: heal, save, and let the clock move on. */
  private sleep() {
    this.character.vitals.health = 100;
    this.save.write({ cash: this.cash, distance: this.distance });
    const next =
      ATMOSPHERE_CYCLE[
        (ATMOSPHERE_CYCLE.indexOf(this.graphics.atmosphere) + 1) % ATMOSPHERE_CYCLE.length
      ];
    this.setAtmosphere(next);
    this.hud.banner('RESTED', 'Health restored · Progress saved', 'good');
  }
  reset() {
    if (this.character.vitals.dead) return;
    if (this.wanted.level) {
      this.hud.toast('Not with the police on your tail. Lose them first.');
      return;
    }
    if (this.race.active) this.race.cancel();
    if (this.vehicle) this.vehicle.teleport(SPAWN);
    else {
      this.character.position.set(SPAWN.x - 3, 0.3, SPAWN.z);
      this.character.speed = this.character.verticalSpeed = 0;
      this.character.grounded = true;
      this.starter.teleport(SPAWN);
      this.starter.parked = true;
    }
    this.camera.angle = 0;
    this.camera.snap();
    this.input.clear();
    this.input.orbit = 0;
    this.hud.toast('Back on Ocean Drive. A fresh start.');
  }
  toggleRace() {
    if (this.character.vitals.dead) return;
    if (this.race.active) {
      this.race.cancel();
      this.hud.toast('Sprint cancelled. Go where you want.');
      return;
    }
    if (this.missions.active) {
      this.hud.toast('Finish your current job first.');
      return;
    }
    if (!this.vehicle) {
      this.hud.toast('Get in a car to start the Coastline Sprint.');
      return;
    }
    this.vehicle.teleport(SPAWN);
    this.vehicle.nitro = 100;
    this.camera.angle = 0;
    this.camera.snap();
    this.race.start();
    this.audio.checkpoint();
    this.hud.toast('Coastline Sprint · 8 checkpoints · 2:30 on the clock.');
  }
  /** Lose the police and a slice of cash; used for both death and arrest. */
  private penalty(share: number, cap: number) {
    const fee = Math.min(cap, Math.floor(this.cash * share));
    this.cash -= fee;
    this.save.write({ cash: this.cash });
    this.wanted.clear();
    this.police.reset();
    this.dialogue.clear();
    this.missions.abort(
      this.character.vitals.dead ? 'You were taken to hospital.' : 'You were arrested.',
    );
    return fee;
  }
  private busted() {
    const fee = this.penalty(0.15, 2500);
    if (this.vehicle) {
      this.vehicle.stop();
      this.vehicle.controlled = false;
      this.vehicle.parked = true;
      this.vehicle = null;
    }
    const station = this.city.landmarks.find((l) => l.kind === 'police')!;
    this.character.position.set(
      station.entrance.x,
      this.city.groundHeight(station.entrance.x, station.entrance.z) + 0.3,
      station.entrance.z,
    );
    this.character.mesh.visible = true;
    this.character.angle = Math.PI;
    this.character.speed = this.character.verticalSpeed = 0;
    this.character.arsenal.reset();
    this.character.aiming = false;
    this.camera.angle = Math.PI;
    this.camera.snap();
    this.input.clear();
    this.input.orbit = 0;
    this.hud.setWalking(true);
    this.hud.banner(
      'BUSTED',
      fee ? `Bail and fines · -$${fee.toLocaleString('en-US')}` : 'Released with a warning',
      'bad',
    );
    this.net.broadcast('was arrested.');
  }
  private handleDeath(dt: number) {
    if (!this.character.vitals.dead) return false;
    if (!this.deathHospital) {
      this.deathHospital = this.city.landmarks
        .filter((l) => l.kind === 'hospital')
        .sort(
          (a, b) => distance2D(a.entrance, this.position) - distance2D(b.entrance, this.position),
        )[0];
      this.respawnTimer = 3;
      this.race.cancel();
      this.input.clear();
      if (this.vehicle) {
        this.vehicle.stop();
        this.vehicle.controlled = false;
        this.vehicle.parked = true;
      }
      if (!this.deathHandled) {
        this.deathHandled = true;
        const fee = this.penalty(0.1, 1500);
        if (fee) this.hud.toast(`Hospital bill · -$${fee.toLocaleString('en-US')}`);
        this.net.broadcast('was wasted.');
      }
    }
    this.respawnTimer = Math.max(0, this.respawnTimer - dt);
    if (!this.respawnTimer) {
      const entrance = this.deathHospital.entrance;
      this.vehicle = null;
      this.character.position.set(
        entrance.x,
        this.city.groundHeight(entrance.x, entrance.z) + 0.3,
        entrance.z,
      );
      this.character.mesh.visible = true;
      this.character.angle = Math.PI;
      this.character.mesh.rotation.set(0, Math.PI, 0);
      this.character.speed = this.character.verticalSpeed = 0;
      this.character.vitals.restore();
      this.character.arsenal.reset();
      this.character.grounded = true;
      this.camera.angle = Math.PI;
      this.camera.snap();
      this.input.orbit = 0;
      this.hud.setWalking(true);
      this.hud.toast('Discharged from Bay Medical · Health, stamina and ammunition restored.');
      this.deathHospital = null;
      this.deathHandled = false;
      this.findNearby();
    }
    return true;
  }
  private heistContext(): HeistContext {
    return {
      character: this.character,
      inVehicle: !!this.vehicle,
      camera: this.graphics.camera,
      holdingInteract: this.input.has('KeyE'),
      elapsed: this.elapsed,
      cash: this.cash,
      say: (agent, text, urgent) => this.dialogue.interrupt(this.speaker(agent, urgent), text),
      earn: (amount, reason) => this.earn(amount, reason),
      spend: (amount) => this.spend(amount),
      notify: (text) => this.hud.toast(text),
    };
  }
  /** People talk: passers-by chat, react to guns and cars, and sometimes ask for help. */
  private ambient(dt: number) {
    this.ambientTimer -= dt;
    this.favorCooldown = Math.max(0, this.favorCooldown - dt);
    if (this.ambientTimer > 0 || this.character.vitals.dead) return;
    this.ambientTimer = 0.4;
    const player = this.character.position;
    const armed =
      !this.vehicle && this.character.aiming && !!this.character.arsenal.weapon.magazine;
    // Guns drawn on the street scare people off.
    if (armed) {
      const index = this.crowd.nearest(player, 14);
      if (index >= 0 && (this.talkedTo.get(index) ?? -99) < this.elapsed - 8) {
        this.talkedTo.set(index, this.elapsed);
        this.dialogue.interrupt(this.walkerSpeaker(index, true), pick(LINES.scared), 1);
        this.crowd.scare(player, 16);
      }
      return;
    }
    if (this.dialogue.busy || this.dialogue.offer) return;
    if (this.vehicle) {
      if (Math.abs(this.vehicle.speed) < 14) return;
      const index = this.crowd.nearest(this.vehicle.position, 7);
      if (
        index >= 0 &&
        (this.talkedTo.get(index) ?? -99) < this.elapsed - 30 &&
        Math.random() < 0.5
      ) {
        this.talkedTo.set(index, this.elapsed);
        this.dialogue.say(this.walkerSpeaker(index, true), pick(LINES.car), 0.8);
      }
      return;
    }
    const index = this.crowd.nearest(player, 3.2);
    if (index < 0 || (this.talkedTo.get(index) ?? -99) > this.elapsed - 45) return;
    this.talkedTo.set(index, this.elapsed);
    const walker = this.crowd.walkers[index];
    walker.talking = 5;
    const speaker = this.walkerSpeaker(index);
    if (!this.missions.active && !this.wanted.level && !this.favorCooldown && Math.random() < 0.3) {
      if (this.missions.favor(speaker, walker)) {
        walker.talking = 14;
        this.favorCooldown = 120;
        return;
      }
    }
    this.dialogue.say(speaker, pick(LINES.greeting));
  }
  /** Armed staff, police and gangs shout as they open fire. */
  private shouts() {
    for (const agent of this.agents.list) {
      if (agent.mode !== 'fight' && agent.mode !== 'arrest') {
        if (agent.mode === 'idle') this.shouted.delete(agent.id);
        continue;
      }
      if (this.shouted.has(agent.id) || this.elapsed - this.lastShout < 3) continue;
      if (agent.position.distanceTo(this.focus) > 45) continue;
      this.shouted.add(agent.id);
      this.lastShout = this.elapsed;
      const lines =
        agent.role === 'police' ? LINES.police : agent.role === 'gang' ? LINES.gang : LINES.guard;
      this.dialogue.interrupt(
        this.speaker(agent, true),
        pick(lines),
        1 - agent.position.distanceTo(this.focus) / 60,
      );
    }
  }
  /** Arrest: standing still beside an officer, or boxed in while driving. */
  private arrests(dt: number) {
    if (!this.wanted.level) return;
    const target = this.focus;
    const close = this.police.officers.some(
      (officer) =>
        officer.mode !== 'dead' && officer.position.distanceTo(target) < (this.vehicle ? 4 : 2),
    );
    const still = this.vehicle ? Math.abs(this.vehicle.speed) < 1 : this.character.speed < 1.5;
    const peaceful = this.elapsed - this.lastShot > 3;
    if (close && still && peaceful) this.wanted.arrest += dt;
    else this.wanted.arrest = Math.max(0, this.wanted.arrest - dt * 2);
    if (this.wanted.arrest > (this.vehicle ? 2.5 : 1.6)) this.busted();
  }
  /** Keep the player's car out of police, mission and parked cars outside the traffic set. */
  private resolveExtraVehicles() {
    const car = this.vehicle;
    if (!car) return false;
    let hit = false;
    for (const other of this.vehicles) {
      if (other === car || this.traffic.vehicles.includes(other)) continue;
      const d = distance2D(car.position, other.position),
        separation = car.radius + other.radius + 0.3;
      if (d >= separation || d < 0.001 || Math.abs(car.position.y - other.position.y) > 2) continue;
      const nx = (car.position.x - other.position.x) / d,
        nz = (car.position.z - other.position.z) / d;
      car.position.x += nx * (separation - d);
      car.position.z += nz * (separation - d);
      car.speed *= -0.25;
      car.velocity.multiplyScalar(-0.2);
      hit = true;
    }
    return hit;
  }
  private update(dt: number) {
    this.elapsed += dt;
    this.combat.update(dt);
    this.city.props.update(dt);
    this.city.update(dt);
    const recovering = this.started && this.handleDeath(dt);
    this.prompt = null;
    if (this.started && !recovering) {
      if (this.vehicle) {
        this.character.vitals.update(dt, false);
        this.character.arsenal.update(dt, false);
        const hitBuilding = this.vehicle.update(dt, this.input, this.city);
        const hitCar = this.traffic.resolvePlayer(this.vehicle) || this.resolveExtraVehicles();
        this.police.collide(this.vehicle);
        // Crashes are cosmetic for the driver: only the sound plays, health is untouched.
        if ((hitBuilding || hitCar) && this.vehicle.collisionCooldown <= 0) {
          this.audio.collision();
          this.vehicle.collisionCooldown = 0.5;
        }
        // Driving off a roof, garage deck or ledge hurts once the drop is several meters.
        if (this.vehicle.landingImpact > 13) {
          this.character.vitals.damage((this.vehicle.landingImpact - 13) * 5, 'fall');
          this.audio.collision();
        }
        this.distance += Math.abs(this.vehicle.speed) * dt;
        // Keep the hidden driver with the car so exits, missions and the network agree.
        this.character.position.set(
          this.vehicle.position.x,
          this.vehicle.position.y + 0.3,
          this.vehicle.position.z,
        );
      } else {
        this.character.update(dt, this.input, this.city, this.camera.angle + this.input.orbit);
        if (
          this.character.arsenal.update(
            dt,
            !this.character.vitals.dead && (this.input.firing || this.input.has('KeyF')),
          )
        ) {
          this.combat.fire(
            this.character,
            this.graphics.camera,
            this.crowd,
            this.city,
            this.monsters,
          );
          this.audio.attack(this.character.arsenal.slot);
          if (this.character.arsenal.weapon.magazine) {
            this.lastShot = this.elapsed;
            this.heists.gunfire(this.character.position);
            this.crowd.scare(this.character.position, 35);
            for (const agent of this.agents.near(
              this.character.position,
              30,
              (a) => a.role !== 'police' && a.role !== 'gang' && a.mode === 'idle',
            ))
              if (
                agent.role !== 'contact' ||
                agent.position.distanceTo(this.character.position) < 15
              )
                this.agents.provoke(agent);
            if (this.combat.lastShot)
              this.net.shot(this.combat.lastShot.from, this.combat.lastShot.to);
          }
        }
        const hospital = this.city.landmarks.find(
          (l) => l.kind === 'hospital' && distance2D(l.entrance, this.character.position) < 7,
        );
        if (hospital && this.character.vitals.health < 100 && !this.character.vitals.dead)
          this.character.vitals.health = Math.min(100, this.character.vitals.health + dt * 18);
        this.findNearby();
      }
      this.prompt = this.heists.update(dt, this.heistContext());
      const event = this.race.update(dt, this.position, !!this.vehicle);
      if (event === 'checkpoint') {
        this.audio.checkpoint();
        this.hud.toast(
          `Checkpoint ${this.race.checkpoint} / ${RACE.checkpoints.length} · Keep it moving.`,
        );
      } else if (event === 'complete') {
        const time = RACE.duration - this.race.remaining,
          record = this.save.data.bestTime === null || time < this.save.data.bestTime;
        if (record) this.save.write({ bestTime: time });
        this.hud.toast(
          `Sprint complete · ${time.toFixed(1)} seconds${record ? ' · NEW PERSONAL BEST' : ''}`,
        );
        this.audio.checkpoint();
        element('activity-title').textContent = 'That was a good run.';
        element('activity-description').textContent =
          `Personal best: ${this.save.data.bestTime?.toFixed(1)} s · Press M to race again.`;
      } else if (event === 'failed') this.hud.toast('Time’s up. Press M for another run.');
    }
    this.traffic.update(dt, this.position, this.vehicle, this.elapsed, this.city);
    this.crowd.update(dt, this.position, this.vehicle?.speed ?? 0);
    if (this.started && !recovering) {
      const struck = this.crowd.hitVehicles(this.vehicles, this.vehicle);
      if (struck.hurt && Math.abs(this.focus.x) < 640 && Math.abs(this.focus.z) < 640)
        this.wanted.report(struck.killed ? Math.max(2, this.wanted.level) : 1);
      if (this.vehicle && Math.abs(this.vehicle.speed) > 4) {
        const car = this.vehicle;
        for (const agent of this.agents.near(car.position, car.length)) {
          const dx = agent.position.x - car.position.x,
            dz = agent.position.z - car.position.z;
          const side = dx * Math.cos(car.angle) - dz * Math.sin(car.angle),
            ahead = dx * Math.sin(car.angle) + dz * Math.cos(car.angle);
          if (
            Math.abs(side) < car.radius + 0.4 &&
            Math.abs(ahead) < car.length / 2 + 0.4 &&
            Math.abs(agent.position.y - car.position.y) < 2
          ) {
            const before = agent.mode;
            this.agents.hit(
              agent,
              impactDamage(car.speed),
              -Math.sin(car.angle) * car.speed,
              -Math.cos(car.angle) * car.speed,
            );
            agent.position.x += Math.cos(car.angle) * (side >= 0 ? 1.5 : -1.5);
            agent.position.z -= Math.sin(car.angle) * (side >= 0 ? 1.5 : -1.5);
            if (before !== 'dead') this.crime('agent', agent.mode === 'dead', agent);
          }
        }
      }
      if (!this.vehicle && !this.character.vitals.dead) {
        for (const car of this.vehicles) {
          const dx = this.character.position.x - car.position.x,
            dz = this.character.position.z - car.position.z;
          const side = dx * Math.cos(car.angle) - dz * Math.sin(car.angle);
          const ahead = dx * Math.sin(car.angle) + dz * Math.cos(car.angle);
          if (
            Math.abs(side) < car.radius + 0.4 &&
            Math.abs(ahead) < car.length / 2 + 0.4 &&
            Math.abs(this.character.position.y - car.position.y) < 2
          ) {
            this.character.vitals.damage(impactDamage(car.speed), 'struck');
            const push = side >= 0 ? 1 : -1;
            this.character.position.x +=
              Math.cos(car.angle) * push * (car.radius + 0.45 - Math.abs(side));
            this.character.position.z -=
              Math.sin(car.angle) * push * (car.radius + 0.45 - Math.abs(side));
            this.city.resolve(this.character.position, 0.4, 0, 0, this.character.position.y - 0.3);
          }
        }
      }
    }
    if (this.started && !recovering) {
      this.monsters.update(dt, this.character, this.position, this.vehicle);
      this.police.update(dt, this.character, this.vehicle, this.elapsed);
      const lost = this.wanted.update(dt, this.police.sees(this.focus));
      if (lost) {
        this.hud.banner('LOST THEM', 'The police have given up the search', 'good');
        this.audio.checkpoint();
      }
      this.arrests(dt);
      this.missions.update(dt);
      this.ambient(dt);
      this.shouts();
    }
    this.agents.update(dt, this.character, this.vehicle, this.focus);
    this.dialogue.update(dt);
    this.effects.update(dt, this.vehicle, this.input.brake, this.graphics.atmosphere === 'night');
  }
  private blips(): Blip[] {
    const blips: Blip[] = this.missions.blips.map((p) => ({ ...p, color: '#ffd34d', label: '!' }));
    const target = this.missions.active?.target;
    if (target) blips.push({ x: target.x, z: target.z, color: '#89e9df', ring: true, label: 'GO' });
    for (const unit of this.police.units)
      blips.push({
        x: unit.car.position.x,
        z: unit.car.position.z,
        color: Math.floor(this.elapsed * 4) % 2 ? '#ff5a5a' : '#5a8cff',
      });
    for (const officer of this.police.officers)
      if (officer.mode !== 'dead')
        blips.push({ x: officer.position.x, z: officer.position.z, color: '#7aa2ff' });
    for (const agent of this.agents.list)
      if (agent.role === 'gang' && agent.mode !== 'dead')
        blips.push({ x: agent.position.x, z: agent.position.z, color: '#c77dd6' });
    for (const remote of this.net.blips)
      blips.push({ x: remote.x, z: remote.z, color: '#c1ee80', label: remote.name.slice(0, 1) });
    return blips;
  }
  private frame(time: number) {
    if (!this.running) return;
    const dt = this.lastTime ? Math.min((time - this.lastTime) / 1000, 0.1) : 1 / 60;
    this.lastTime = time;
    if (!this.started) {
      this.appearancePicker?.render(dt, this.graphics.renderer);
      requestAnimationFrame((next) => this.frame(next));
      return;
    }
    const frozen = this.paused || this.mapOpen;
    if (!frozen) {
      this.accumulator += dt;
      while (this.accumulator >= 1 / 60) {
        this.update(1 / 60);
        this.accumulator -= 1 / 60;
      }
      this.camera.update(
        dt,
        this.vehicle,
        this.character,
        this.input,
        this.city,
        !this.started,
        this.starter,
      );
    }
    this.net.update(frozen ? 0 : dt);
    this.hud.updateVitals(this.character, this.vehicle, this.respawnTimer, this.combat);
    this.audio.update(this.vehicle?.speed ?? 0, this.input.throttle > 0, !!this.vehicle, frozen);
    let siren = 0;
    for (const unit of this.police.units)
      if (unit.car.siren)
        siren = Math.max(siren, 1 - distance2D(unit.car.position, this.focus) / 160);
    if (this.vehicle?.siren) siren = 0.7;
    this.audio.loop('siren', frozen ? 0 : siren);
    this.city.updateShadows(this.position);
    if (!frozen || this.graphics.needsRender) this.graphics.render(frozen ? 0 : dt, this.position);
    this.uiTimer += dt;
    this.saveTimer += dt;
    if (this.uiTimer > 0.1) {
      this.uiTimer = 0;
      this.hud.update(
        this.vehicle,
        this.character,
        this.city.district(this.position),
        this.nearby,
        this.race,
      );
      this.hud.prompt(this.character.vitals.dead ? null : this.prompt);
      this.hud.money(this.cash);
      this.hud.wanted(this.wanted.level, this.wanted.searching);
      this.hud.armor(this.character.vitals.armor);
      this.hud.objective(this.missions.active);
      this.hud.updateProgress(this.progression, this.monsters, this.position);
      this.minimap.draw(
        this.position,
        this.vehicle?.angle ?? this.character.angle,
        this.vehicles,
        this.race,
        this.mapOpen,
        this.blips(),
      );
    }
    if (this.saveTimer > 10) {
      this.saveTimer = 0;
      this.save.write({ distance: this.distance, cash: this.cash });
    }
    requestAnimationFrame((next) => this.frame(next));
  }
  private awardXP(xp: number) {
    const previous = this.progression.level;
    const leveled = this.progression.award(xp);
    this.character.arsenal.level = this.progression.level;
    this.save.write({ xp: this.progression.xp });
    if (leveled) {
      const unlocked = WEAPONS.filter(
        (weapon) => weapon.level > previous && weapon.level <= this.progression.level,
      ).map((weapon) => weapon.name);
      this.hud.toast(
        `Level ${this.progression.level}${unlocked.length ? ' · Unlocked ' + unlocked.join(' & ') : ''} · +${xp} XP`,
      );
      this.audio.checkpoint();
    }
  }
  /** Development only: move the player, for visual checks and debugging. */
  debugTeleport(x: number, z: number, y?: number, angle = 0) {
    if (this.vehicle) this.interact();
    const ground = y ?? this.city.groundAt(x, z, 0.5);
    this.character.position.set(x, ground + 0.3, z);
    this.character.verticalSpeed = 0;
    this.character.angle = angle;
    this.camera.angle = angle;
    this.input.orbit = 0;
    this.camera.snap();
  }
  /** Read-only state for browser smoke tests and development diagnostics. */
  getDiagnostics() {
    return {
      started: this.started,
      appearance: { ...this.character.appearance },
      referenceAssetsReady: this.assetsReady,
      referenceVehicles: this.vehicles.filter((car) => car.referenceModel).length,
      visibleReferencePedestrians: this.crowd.reference?.visibleCount ?? 0,
      paused: this.paused,
      mapOpen: this.mapOpen,
      mode: this.vehicle ? 'driving' : 'walking',
      position: { x: this.position.x, z: this.position.z },
      speed: this.vehicle?.speed ?? this.character.speed,
      health: this.character.vitals.health,
      armor: this.character.vitals.armor,
      stamina: this.character.vitals.stamina,
      respawning: this.character.vitals.dead,
      weapon: this.character.arsenal.weapon.name,
      weaponSlot: this.character.arsenal.slot,
      aiming: this.character.aiming,
      cameraFov: this.graphics.camera.fov,
      animation: this.character.avatar?.animator?.current ?? 'none',
      animationClips: this.referenceAssets.animations.length,
      weaponAttachedToHand: this.character.weaponMesh.parent?.name === 'hand_r',
      villageHouses: this.city.villageLots.length,
      creatures: this.monsters.creatures.length,
      defeatedCreatures: this.monsters.defeated,
      activeRockets: this.combat.activeRockets,
      level: this.progression.level,
      xp: this.progression.xp,
      unlockedWeapons: WEAPONS.filter((weapon) => weapon.level <= this.progression.level).map(
        (weapon) => weapon.name,
      ),
      ammo: this.character.arsenal.ammo[this.character.arsenal.slot],
      reloading: this.character.arsenal.reloading,
      injuredPedestrians: this.crowd.walkers.filter((w) => w.health > 0 && w.injured).length,
      deadPedestrians: this.crowd.walkers.filter((w) => w.health <= 0).length,
      brokenProps: this.city.props.objects.filter((p) => p.broken).length,
      worldBounds: WORLD,
      elevation: this.vehicle?.position.y ?? this.character.position.y,
      vehicleTypes: [...new Set(this.vehicles.map((v) => v.kind))],
      landmarks: this.city.landmarks.map((l) => ({ name: l.name, kind: l.kind, x: l.x, z: l.z })),
      venues: this.city.venues.map((v) => ({ id: v.id, kind: v.kind, name: v.name })),
      cars: this.vehicles.length,
      pedestrians: this.crowd.walkers.length,
      buildings: this.city.buildings.length,
      cash: this.cash,
      wanted: this.wanted.level,
      policeUnits: this.police.units.length,
      agents: this.agents.list.map((a) => ({ role: a.role, mode: a.mode, tag: a.tag })),
      mission: this.missions.active
        ? { id: this.missions.active.id, objective: this.missions.active.objective }
        : null,
      offer: this.dialogue.offer?.title ?? null,
      vaultOpen: this.heists.vaultOpen,
      prompt: this.prompt?.text ?? null,
      network: { mode: this.net.mode, status: this.net.status, players: this.net.players },
      race: {
        active: this.race.active,
        checkpoint: this.race.checkpoint,
        remaining: this.race.remaining,
      },
      quality: this.graphics.quality,
      atmosphere: this.graphics.atmosphere,
      drawCalls: this.graphics.renderer.info.render.calls,
      triangles: this.graphics.renderer.info.render.triangles,
      nitro: this.vehicle?.nitro ?? 0,
      characterHeight: this.character.position.y,
      mouse: {
        locked: this.input.locked,
        yaw: this.input.orbit,
        pitch: this.input.pitch,
        zoom: this.input.zoom,
      },
    };
  }
}
