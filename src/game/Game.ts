import { pushCircle, separation } from '../core/Footprint.js';
import { buildMedievalVillages } from '../world/MedievalVillage.js';
import { Monsters } from '../entities/Monsters.js';
import { Progression } from './Progression.js';
import { WEAPONS, type Weapon } from './Weapons.js';
import { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { WorldAssets } from '../assets/WorldAssets.js';
import { AppearancePicker } from '../ui/AppearancePicker.js';
import { GameRenderer } from '../rendering/GameRenderer.js';
import { CAMERA_MODES, ChaseCamera } from '../rendering/ChaseCamera.js';
import { DrivingEffects } from '../rendering/DrivingEffects.js';
import { City } from '../world/City.js';
import { Vehicle } from '../entities/Vehicle.js';
import { Avatar } from '../entities/Avatar.js';
import { seatOccupant } from '../entities/Seats.js';
import { Character } from '../entities/Character.js';
import { Traffic } from '../entities/Traffic.js';
import { Pedestrians } from '../entities/Pedestrians.js';
import { Agents, type Agent } from '../entities/Agents.js';
import { Input } from '../core/Input.js';
import { SaveStore } from '../core/SaveStore.js';
import { HUD, element } from '../ui/HUD.js';
import { Settings } from '../ui/Settings.js';
import { GunShop } from '../ui/GunShop.js';
import { Minimap, LEGEND, type Blip } from '../ui/Minimap.js';
import { AudioEngine } from './AudioEngine.js';
import { Combat, type HitKind } from './Combat.js';
import { impactDamage } from './Vitals.js';
import { Wanted, Police } from './Police.js';
import { Heists, type HeistContext, type Prompt } from './Heists.js';
import { Voice, type VoiceMode } from './Voice.js';
import { Dialogue, LINES, pick, type Speaker } from './Dialogue.js';
import { MissionBoard, type MissionWorld } from './Missions.js';
import * as THREE from 'three';
import { Multiplayer } from '../net/Multiplayer.js';
import type { VoiceMode as VoiceChatMode } from '../net/VoiceChat.js';
import { Social } from '../ui/Social.js';
import { signOut, type Session } from '../ui/Login.js';
import { api, ApiError } from '../net/Api.js';
import { EMOTE_ORDER, isEmote } from '../entities/Emotes.js';
import {
  LIMITS,
  passengerSeats,
  type CarPose,
  type CopSnapshot,
  type PlayerState,
  type Progress,
} from '../../shared/protocol.js';
import { RoadGraph } from '../world/RoadGraph.js';
import { CrewPlay, CREW_COLOR } from './CrewPlay.js';
import {
  HOME_PLOTS,
  garageKeypad,
  homeDesk,
  homeSpawn,
  homeWardrobe,
  inGarage,
  insideHome,
} from '../../shared/homes.js';
import { WORLD } from '../world/Terrain.js';
import { Race } from './Race.js';
import { Climb, GRIP, REACH, type ClimbEvent } from './Climbing.js';
import type { Tree } from '../world/Vegetation.js';
import { ATMOSPHERES, SPAWN, RACE } from '../core/config.js';

const dollars = (amount: number) => '$' + Math.round(amount).toLocaleString('en-US');
/** Leaving the world reloads the page into the main menu (and, solo, skips signing in). */
export const MENU_FLAG = 'solstice.menu';
export const SOLO_FLAG = 'solstice.solo';
import { angleDelta, distance2D } from '../core/math.js';
import { crowdAppearance, HAIRSTYLES, HAIR_COLORS } from '../core/Appearance.js';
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
  /** The character creator is on screen (between the menu and the world). */
  private creatorOpen = false;
  /** Back from the character creator to the main menu. */
  onCreatorBack: (() => void) | null = null;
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
    snapshot: () => this.netSnapshot(),
  });
  /** Signed-in account; null when playing solo on this device. */
  readonly session: Session | null;
  readonly social: Social;
  /** The local player's house in Solstice Heights; solo players get the first one. */
  home = 0;
  /** The first car in the garage, saved with progress for older servers. */
  private savedCar: Progress['car'] = { kind: 'sports', color: 0x7ac9bb };
  private stats: Progress['stats'] = { coop: 0, races: 0, kills: 0 };
  private panelFrozen = false;
  /** The car just driven into the garage, until the server keeps it (or says why not). */
  private storing: Vehicle | null = null;
  private defeatedSeen = 0;
  /** Online: the car this player rides in as a passenger (someone else may drive). */
  riding: Vehicle | null = null;
  /** Up a tree, on foot. */
  readonly climb = new Climb();
  readonly crewPlay: CrewPlay;
  private roads: RoadGraph | null = null;
  private routeTimer = 0;
  private miniTimer = 0;
  /** Street cars hidden because another player shared their copy of the same car. */
  private readonly hiddenCopies = new Map<string, Vehicle>();
  private readonly waypointBeacon = new THREE.Mesh(
    new THREE.CylinderGeometry(1.2, 1.2, 90, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xe07dff,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  private readonly coopBeacon = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 80, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xff9f43,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  readonly missions: MissionBoard;
  readonly input = new Input(
    (action) => this.action(action),
    () =>
      this.started &&
      !this.paused &&
      !this.social?.panel &&
      !this.social?.chatOpen &&
      !this.shop?.open,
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
  /** Stolen cash, paid only once the police are lost; gone if the player goes down first. */
  private loot = 0;
  /** A crew reward the server keeps back for the same reason. */
  private crewHeld = 0;
  readonly settings: Settings;
  readonly shop: GunShop;
  private lastDryFire = -Infinity;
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
  constructor(session: Session | null = null) {
    this.session = session;
    if (session) {
      // Online, the server's save is the truth; nothing progresses until saved at home.
      this.save.online = true;
      const progress = session.account.profile?.progress;
      if (progress) this.applyProgress(progress);
      if (session.account.profile)
        this.save.data.appearance = session.account.profile.appearance as never;
    }
    this.starter.controlled = true;
    this.character.arsenal.level = this.progression.level;
    if (!session) this.character.arsenal.apply(this.save.data);
    this.cash = this.save.data.cash;
    this.voice.mode = this.save.data.voice;
    this.input.sensitivity = this.save.data.sensitivity;
    this.input.aimSensitivity = this.save.data.aimSensitivity;
    this.missions = new MissionBoard(this, this.save.data.missions);
    this.hud = new HUD({
      play: () => this.start(),
      resume: () => this.setPause(false),
      reset: () => {
        this.reset();
        this.setPause(false);
      },
      exit: () => this.exitToMenu(),
      page: (page) => {
        if (page === 'settings') this.settings.mount('pause-settings-mount');
      },
    });
    this.settings = new Settings(this.save.data, {
      quality: (quality) => {
        this.graphics.setQuality(quality);
        this.save.write({ quality });
      },
      atmosphere: (atmosphere) => this.chooseAtmosphere(atmosphere),
      sound: (on) => {
        this.audio.enabled = on;
        this.save.write({ sound: on });
      },
      voices: (mode) => {
        this.voice.mode = mode as VoiceMode;
        this.save.write({ voice: mode });
        if (mode === 'speech' && !this.voice.hasSpeech)
          this.hud.toast('No on-device voices found. Using gibberish voices instead.');
      },
      sensitivity: (look, aim) => {
        this.input.sensitivity = look;
        this.input.aimSensitivity = aim;
        this.save.write({ sensitivity: look, aimSensitivity: aim });
      },
      voiceChat: (mode) => void this.setVoiceChat(mode as VoiceChatMode),
      passive: (on) => {
        this.net.send({ type: 'passive', on });
        this.hud.toast(
          on ? 'Passive mode on · Players cannot hurt you, nor you them' : 'Passive mode off',
        );
      },
      signOut: () => void signOut(),
      notice: (text) => this.hud.toast(text),
    });
    this.settings.account(
      session?.account.username ?? null,
      session ? session.account.email : null,
    );
    this.shop = new GunShop({
      cash: () => this.cash,
      buy: (slot) => this.buyWeapon(slot),
      ammo: (slot) => this.buyAmmo(slot),
      closed: () => this.input.clear(),
    });
    this.graphics.setQuality(this.save.data.quality);
    this.graphics.setAtmosphere(this.save.data.atmosphere);
    this.city.setAtmosphere(this.save.data.atmosphere);
    this.audio.enabled = this.save.data.sound;
    this.distance = this.save.data.distance;
    this.wireSystems();
    window.addEventListener('blur', () => {
      if (this.mapOpen) this.closeMap();
      if (this.started && !this.shop.open && !this.social.panel) this.setPause(true);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.started && !this.shop.open) this.setPause(true);
    });
    window.addEventListener('pagehide', () => {
      if (!this.session) this.saveSolo();
      this.net.disconnect();
    });
    this.social = new Social(this.net, {
      toast: (text) => this.hud.toast(text),
      emote: (name) => this.playEmote(name),
      focusChanged: (open) => {
        // Online the world never stops; solo, a panel holds the game like the pause menu.
        this.panelFrozen = !this.session && !!this.social?.panel;
        if (open) this.input.releaseMouse();
        this.input.clear();
        this.character.aiming = false;
      },
      mark: (point, label) => {
        this.minimap.setWaypoint(point);
        this.hud.toast(`${label} is marked · follow the purple line`);
      },
    });
    this.coopBeacon.visible = false;
    this.coopBeacon.renderOrder = 5;
    this.graphics.scene.add(this.coopBeacon);
    this.waypointBeacon.visible = false;
    this.waypointBeacon.renderOrder = 5;
    this.graphics.scene.add(this.waypointBeacon);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    this.crewPlay = new CrewPlay({
      net: this.net,
      scene: this.graphics.scene,
      city: this.city,
      agents: this.agents,
      monsters: this.monsters,
      wanted: this.wanted,
      get focus() {
        return game.focus;
      },
      get onFoot() {
        return !game.vehicle && !game.riding;
      },
      dress: (vehicle) => {
        if (this.assetsReady) this.referenceAssets.dressVehicle(vehicle);
      },
      toast: (text) => this.hud.toast(text),
    });
    this.wireMap();
    this.wireOnline();
    this.prepareWelcome();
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
    return this.vehicle?.position ?? this.riding?.position ?? this.character.position;
  }
  private get focus() {
    return this.vehicle?.position ?? this.riding?.position ?? this.character.position;
  }
  /** What other players see of this one: position, seat, and the police on their tail. */
  private netSnapshot(): PlayerState {
    const state: PlayerState = { ...this.character.snapshot(), wanted: this.wanted.level };
    const car = this.vehicle ?? this.riding;
    if (car) {
      state.x = car.position.x;
      state.y = car.position.y;
      state.z = car.position.z;
      state.angle = car.angle;
      state.speed = car.speed;
    }
    if (this.vehicle?.netId)
      state.vehicle = {
        id: this.vehicle.netId,
        kind: this.vehicle.kind,
        color: this.vehicle.color,
      };
    else if (this.riding?.netId) state.ride = this.riding.netId;
    if (this.character.emote && !car) state.emote = this.character.emote;
    const cops = this.copSnapshot();
    if (cops) state.cops = cops;
    return state;
  }
  /** The cruisers and officers chasing this player, for others to see. */
  private copSnapshot(): CopSnapshot | null {
    const units = this.police.units.slice(0, LIMITS.copCars);
    const officers = this.police.officers.slice(0, LIMITS.copOfficers);
    if (!units.length && !officers.length) return null;
    const r = (v: number) => Math.round(v * 10) / 10;
    return {
      cars: units.flatMap(({ car }) => [
        r(car.position.x),
        r(car.position.y),
        r(car.position.z),
        r(car.angle),
        r(car.speed),
      ]),
      officers: officers.flatMap((o) => [
        r(o.position.x),
        r(o.position.y),
        r(o.position.z),
        r(o.angle),
        r(o.speed),
        o.mode === 'dead' ? 2 : o.mode === 'fight' ? 1 : 0,
      ]),
    };
  }
  /** The big map's legend and the marker. */
  private wireMap() {
    const legend = element('map-legend');
    legend.replaceChildren(
      ...LEGEND.map((entry) => {
        const item = document.createElement('li');
        const icon = document.createElement('i');
        icon.style.background = entry.color;
        icon.textContent = entry.label;
        if (!entry.label) {
          icon.style.width = icon.style.height = '12px';
          icon.style.margin = '0 6px';
        }
        const text = document.createElement('span');
        text.textContent = entry.title;
        const small = document.createElement('small');
        small.textContent = entry.detail;
        text.append(small);
        item.append(icon, text);
        return item;
      }),
    );
    this.minimap.onWaypoint = (point) => {
      this.routeTimer = 0;
      this.hud.toast(point ? 'Marker set · follow the purple line' : 'Marker removed');
    };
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
    this.agents.events.killed = (agent) => this.crewPlay.rivalDown(agent);
    // The street crowd is shared online: what happens to people here, others see too.
    this.crowd.onEvent = (event) => {
      if (this.net.online) this.net.send({ type: 'ped', event });
    };
    this.net.onPed = (event) => this.crowd.apply(event);
    this.net.onPeds = (peds) => {
      for (const ped of peds) this.crowd.setHealth(ped.i, ped.health);
    };
    this.net.ground = (x, z, y) => this.city.groundAt(x, z, y);
    // Online, the server drives the traffic and runs the creatures for everyone.
    this.net.onNpcs = (traffic, creatures) => {
      this.traffic.report(traffic);
      this.monsters.report(creatures);
    };
    this.monsters.onHit = (i, damage) => {
      if (this.net.online) this.net.send({ type: 'creature-hit', i, damage });
    };
    this.net.onCreatureDown = (i, mine) => this.monsters.down(i, mine);
    this.net.onBitten = (i, damage) => {
      const creature = this.monsters.creatures[i];
      // Only if it is really at this player on this screen too.
      if (!creature || this.character.vitals.dead) return;
      if (Math.hypot(creature.position.x - this.focus.x, creature.position.z - this.focus.z) > 6)
        return;
      this.character.vitals.damage(damage);
    };
    this.net.onTime = (time, slept) => {
      this.setAtmosphere(time, false);
      if (!slept) return;
      this.sleeping = null;
      this.hud.banner('RESTED', `Everyone slept · It's ${ATMOSPHERES[time].time} now`, 'good');
    };
    this.net.onSleepers = (fresh) => {
      const self = this.net.self?.id;
      const others = fresh.filter((id) => id !== self).map((id) => this.net.nameOf(id));
      if (others.length && !this.sleeping)
        this.hud.toast(
          `${others.join(' and ')} went to bed · The time moves on once everyone sleeps`,
        );
    };
    this.net.onGarage = (garage) => {
      const first = garage.find((car) => car);
      if (first) this.savedCar = { ...first };
      if (this.social?.panel === 'garage') this.social.render();
    };
    this.net.onCarAdded = (vehicle, info) => {
      this.addVehicle(vehicle);
      // Our own copy of the same street car goes, so it is not there twice.
      if (info.source === undefined) return;
      const copy = [this.starter, ...this.traffic.vehicles].find(
        (car) =>
          car.id === info.source && !car.netId && car !== this.vehicle && car !== this.riding,
      );
      if (copy && this.vehicles.includes(copy)) {
        this.removeVehicle(copy);
        this.hiddenCopies.set(info.id, copy);
      }
    };
    this.net.onCarRemoved = (vehicle) => {
      if (vehicle === this.riding) this.leaveRide(false);
      this.removeVehicle(vehicle);
    };
    this.net.onCarGone = (id, vehicle) => {
      // Someone's garage car went home with them: whoever was in it gets out.
      if (/\.g\d+$/.test(id) && (vehicle === this.vehicle || vehicle === this.riding)) {
        if (vehicle === this.riding) this.leaveRide(false);
        else this.leaveDriverSeat(false);
        vehicle.mesh.removeFromParent();
        this.removeVehicle(vehicle);
        this.hud.toast('Its owner went offline · the car went back to their garage.');
      }
      // Still driving it: share it again so the others keep seeing it.
      else if (vehicle === this.vehicle && this.net.online)
        this.net.claim(vehicle, 'driver', this.sourceOf(vehicle));
      else if (vehicle === this.riding) this.leaveRide(false);
      // One of this game's own cars that nobody shares any more (kept in the garage, or
      // forgotten as an old car): it leaves this screen too, as it did everyone else's.
      else if (vehicle.mesh.parent) this.returnCar(vehicle);
      const copy = this.hiddenCopies.get(id);
      if (!copy) return;
      this.hiddenCopies.delete(id);
      this.traffic.restore(copy);
      this.graphics.scene.add(copy.mesh);
      this.addVehicle(copy);
    };
    this.net.onCarChanged = (car) => {
      const self = this.net.self?.id;
      if (!self) return;
      if (
        this.vehicle &&
        this.vehicle === car.vehicle &&
        car.info.driver &&
        car.info.driver !== self
      ) {
        const name = this.net.occupants(car).driver;
        this.leaveDriverSeat(false);
        this.hud.toast(`${name} got behind the wheel first.`);
      }
      if (this.riding === car.vehicle && !car.info.passengers.includes(self)) this.leaveRide(false);
    };
    this.missions.onResult = (mission, state) => {
      if (state === 'passed') {
        // Paid now if nobody is after the player, otherwise once the police are lost.
        const held = mission.reward > 0 && this.wanted.level > 0;
        this.payout(mission.reward, mission.title);
        if (mission.xp) this.awardXP(mission.xp);
        this.hud.banner(
          'MISSION PASSED',
          mission.reward
            ? held
              ? `${mission.title} · lose the police to collect ${dollars(mission.reward)}`
              : `${mission.title} · +${dollars(mission.reward)}`
            : mission.title,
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
  }
  /** From the main menu into the character creator; PLAY there enters the world. */
  showCreator() {
    this.creatorOpen = true;
    element('welcome').classList.remove('hidden');
    element('play-button').focus();
  }
  private hideCreator() {
    this.creatorOpen = false;
    element('welcome').classList.add('hidden');
  }
  /** Character-creator and settings differences for signed-in players. */
  private prepareWelcome() {
    element('creator-back').addEventListener('click', () => {
      if (this.started) return;
      this.hideCreator();
      this.onCreatorBack?.();
    });
    const name = this.session?.account.username;
    element('creator-who').textContent = name ? `PLAYING AS ${name.toUpperCase()}` : 'SOLO';
    if (!this.session) {
      element('pause-note').textContent = 'Solo, the city waits while this menu is open.';
      return;
    }
    element('appearance-save-note').textContent =
      'Your look and progress save to your account at the laptop in your house.';
    element('save-status').textContent =
      'Online · progress saves only at the laptop inside your house.';
    element('pause-note').textContent = 'Online, the city keeps moving while you are here.';
  }
  private applyProgress(progress: Progress) {
    Object.assign(this.save.data, {
      cash: progress.cash,
      xp: progress.xp,
      missions: [...progress.missions],
      bestTime: progress.bestTime,
      distance: progress.distance,
    });
    this.cash = progress.cash;
    this.distance = progress.distance;
    this.progression.xp = progress.xp;
    this.character.arsenal.level = this.progression.level;
    this.savedCar = { ...progress.car };
    this.stats = { ...progress.stats };
    this.character.arsenal.apply(progress);
  }
  /** Server events: arrivals, homes, rewards, saves and crew missions. */
  private wireOnline() {
    const net = this.net;
    let joined: ((ok: boolean) => void) | null = null;
    this.awaitWelcome = () =>
      new Promise<boolean>((resolve) => {
        joined = resolve;
        setTimeout(() => resolve(false), 12000);
      });
    net.onWelcome = (first, progress) => {
      this.home = net.self?.home ?? 0;
      if (first) {
        this.applyProgress(progress);
        joined?.(true);
        joined = null;
      } else {
        this.hud.toast(`Reconnected to ${net.world}.`);
        this.social.show();
        if (this.riding) this.leaveRide(false);
        if (this.vehicle) net.claim(this.vehicle, 'driver', this.sourceOf(this.vehicle));
      }
    };
    net.onStatus = (status, detail) => {
      const pill = element('net-status');
      pill.className = `net-status ${status}`;
      pill.classList.toggle('hidden', !this.session);
      pill.textContent =
        status === 'online'
          ? `ONLINE · ${net.players + 1}`
          : status === 'connecting'
            ? 'RECONNECTING'
            : 'OFFLINE';
      const label = element('mp-status');
      label.textContent =
        status === 'online'
          ? `Online · ${net.world} · ${net.players + 1} player${net.players ? 's' : ''}`
          : (detail ?? (status === 'connecting' ? 'Connecting…' : 'Offline'));
      label.className = status;
      if (detail && this.started) this.hud.toast(detail);
    };
    const roster = net.onRoster;
    net.onRoster = () => {
      roster?.();
      net.onStatus?.(net.status);
    };
    net.onHomes = (homes) => {
      for (const home of homes) this.city.neighborhood.setOwner(home.plot, home.name);
    };
    net.onNotice = (text) => this.hud.toast(text);
    net.onHeld = (cash, reason) => {
      if (cash > this.crewHeld)
        this.hud.toast(`${reason} · lose the police to collect ${dollars(cash)}`);
      this.crewHeld = cash;
    };
    net.onReward = (cash, xp, reason) => {
      this.cash = Math.max(0, this.cash + cash);
      if (xp) this.awardXP(xp);
      this.hud.toast(
        `${cash >= 0 ? '+' : '−'}$${Math.abs(cash).toLocaleString('en-US')} · ${reason}`,
      );
      if (cash > 0) this.audio.cash();
    };
    net.onSaved = (at) => {
      const time = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      this.hud.banner('GAME SAVED', `Saved to your account at ${time}`, 'good');
      this.audio.checkpoint();
    };
    net.onSaveDenied = (reason) => this.hud.banner('NOT SAVED', reason, 'bad');
    net.onEvict = (x, z) => {
      if (this.vehicle) return;
      this.character.position.set(x, this.city.groundAt(x, z, 1) + 0.3, z);
      this.character.speed = 0;
      this.hud.toast('That is someone else’s house.');
    };
    net.onCoopResult = (title, passed, detail) => {
      this.hud.banner(
        passed ? 'MISSION PASSED' : 'MISSION FAILED',
        `${title} · ${detail}`,
        passed ? 'good' : 'bad',
      );
      if (passed) this.audio.checkpoint();
    };
  }
  private awaitWelcome: () => Promise<boolean> = () => Promise.resolve(false);
  /**
   * Voice chat mode from the pause menu. Everyone online hears players nearby; talking asks
   * for the microphone the first time.
   */
  private async setVoiceChat(mode: VoiceChatMode) {
    const select = element<HTMLSelectElement>('voice-chat-mode');
    const voice = this.net.voice;
    const ok = await voice.setMode(mode);
    if (!ok) {
      await voice.setMode('listen');
      select.value = 'listen';
      this.net.send({ type: 'voice', enabled: true });
      this.hud.toast(
        'Microphone unavailable or blocked · You can still hear players nearby. Allow the microphone in the browser to talk.',
      );
      return;
    }
    select.value = mode;
    this.net.send({ type: 'voice', enabled: mode !== 'off' });
    this.hud.toast(
      mode === 'off'
        ? 'Voice chat off'
        : mode === 'listen'
          ? 'Hearing players nearby · Hold V to talk'
          : mode === 'push'
            ? 'Voice chat on · Hold V to talk to players nearby'
            : 'Open microphone · Players nearby can hear you',
    );
  }
  private upgradingVoice = false;
  /** Start, cycle or stop an emote. Returns false for unknown names. */
  private playEmote(name?: string) {
    if (this.vehicle || this.riding || this.climb.active || this.character.vitals.dead)
      return false;
    if (name === undefined) {
      const index = this.character.emote ? EMOTE_ORDER.indexOf(this.character.emote) + 1 : 0;
      this.character.emote = EMOTE_ORDER[index] ?? null;
    } else if (isEmote(name)) this.character.emote = this.character.emote === name ? null : name;
    else return false;
    this.hud.toast(this.character.emote ? `Emote · ${this.character.emote}` : 'Emote stopped');
    return true;
  }
  /** What is saved at home: money, experience, missions and records (the garage saves itself). */
  private progressSnapshot(): Progress {
    return {
      cash: Math.floor(this.cash),
      xp: this.progression.xp,
      missions: [...this.save.data.missions],
      bestTime: this.save.data.bestTime,
      distance: Math.floor(this.distance),
      car: { ...this.savedCar },
      stats: { ...this.stats },
      ...this.character.arsenal.loadout(),
    };
  }
  private saveAtHome() {
    const progress = this.progressSnapshot();
    if (this.session) {
      if (!this.net.online) {
        this.hud.banner('NOT SAVED', 'You are offline. Saving needs the server.', 'bad');
        return;
      }
      this.net.send({ type: 'save', progress, appearance: this.character.appearance });
      this.hud.toast('Saving…');
      return;
    }
    this.saveSolo();
    this.hud.banner('GAME SAVED', 'Progress saved on this device', 'good');
  }
  /** Inside your own house, the laptop, bed and wardrobe can be used. */
  private homeSpot(): 'desk' | 'bed' | 'wardrobe' | null {
    if (this.vehicle) return null;
    const plot = HOME_PLOTS[this.home];
    const p = this.character.position;
    if (!plot || !insideHome(plot, p.x, p.z)) return null;
    const f = plot.facing;
    const desk = homeDesk(plot);
    if (Math.hypot(p.x - desk.x, p.z - (desk.z + f * 1.1)) < 1.6) return 'desk';
    const bedZ = plot.z - f * 5.5 + f * 1.4;
    if (Math.hypot(p.x - (plot.x - 0.6), p.z - bedZ) < 2.4) return 'bed';
    const wardrobe = homeWardrobe(plot);
    if (Math.hypot(p.x - (wardrobe.x - 1), p.z - wardrobe.z) < 1.6) return 'wardrobe';
    return null;
  }
  private homePrompt(): Prompt | null {
    const spot = this.homeSpot();
    if (spot === 'desk') return { key: 'E', text: 'Save your progress on the laptop' };
    if (spot === 'bed')
      return {
        key: 'E',
        text: this.net.online
          ? 'Sleep · restore health · the time passes once everyone sleeps'
          : 'Sleep · restore health and pass the time',
      };
    if (spot === 'wardrobe') return { key: 'E', text: 'Change your hairstyle' };
    if (this.vehicle) return null;
    const p = this.character.position;
    const locked = this.city.neighborhood.lockedDoorNear(this.home, p.x, p.z);
    if (locked)
      return {
        text: locked.owner
          ? `Locked · ${locked.owner.toUpperCase()}'S HOUSE`
          : 'Locked · Nobody lives here yet',
      };
    return null;
  }
  /** The garage: keep the car driven into it, or open the keypad on foot. */
  private garageSpot(): 'keep' | 'full' | 'keypad' | null {
    const plot = HOME_PLOTS[this.home];
    if (!plot || !this.net.online || !this.session) return null;
    const car = this.vehicle;
    if (car) {
      const shared = this.net.carOf(car);
      if (shared?.info.keeper || shared?.info.mission) return null;
      if (!inGarage(plot, car.position.x, car.position.z, 0.5) || Math.abs(car.speed) > 3)
        return null;
      return this.net.garage.some((kept) => !kept) ? 'keep' : 'full';
    }
    if (this.riding) return null;
    const pad = garageKeypad(plot);
    const p = this.character.position;
    return Math.hypot(p.x - pad.x, p.z - pad.z) < 1.8 ? 'keypad' : null;
  }
  private garagePrompt(): Prompt | null {
    const spot = this.garageSpot();
    if (spot === 'keep')
      return { key: 'E', text: `Keep the ${this.vehicle?.name ?? 'car'} in your garage for good` };
    if (spot === 'full') return { text: 'Garage full · scrap a car at the keypad to make room' };
    if (spot === 'keypad') return { key: 'E', text: 'Garage keypad · your kept cars' };
    return null;
  }
  private useGarage() {
    const spot = this.garageSpot();
    if (spot === 'keypad') {
      this.social.toggle('garage');
      return true;
    }
    if (spot !== 'keep' || !this.vehicle) return false;
    const car = this.vehicle;
    const id = car.netId;
    this.leaveDriverSeat();
    if (!id) return true;
    this.storing = car;
    this.net.send({ type: 'garage-store', id });
    this.input.clear();
    return true;
  }
  private useHome() {
    const spot = this.homeSpot();
    if (!spot) return false;
    if (spot === 'desk') this.saveAtHome();
    else if (spot === 'bed') this.sleep();
    else {
      const a = this.character.appearance;
      const hair = HAIRSTYLES[(HAIRSTYLES.indexOf(a.hair) + 1) % HAIRSTYLES.length];
      const colors = Object.keys(HAIR_COLORS) as (keyof typeof HAIR_COLORS)[];
      const hairColor =
        hair === HAIRSTYLES[0]
          ? colors[(colors.indexOf(a.hairColor) + 1) % colors.length]
          : a.hairColor;
      this.character.setAppearance({ ...a, hair, hairColor });
      this.hud.toast(`New look · ${hair} · ${hairColor}. Save at the laptop to keep it.`);
    }
    return true;
  }
  /** Online players start inside their own house; their kept cars wait in the garage. */
  private spawnAtHome() {
    const plot = HOME_PLOTS[this.home];
    const spawn = homeSpawn(plot);
    this.starter.controlled = false;
    this.starter.parked = true;
    this.starter.stop();
    this.vehicle = null;
    this.character.position.set(spawn.x, this.city.groundAt(spawn.x, spawn.z, 1) + 0.3, spawn.z);
    this.character.angle = spawn.angle;
    this.character.mesh.rotation.set(0, spawn.angle, 0);
    this.character.mesh.visible = true;
    this.character.speed = this.character.verticalSpeed = 0;
    this.character.grounded = true;
    this.camera.angle = spawn.angle;
    this.input.orbit = 0;
    this.camera.snap();
  }
  /** Load models and textures; `report` hears how far along it is (0..1) and what is next. */
  async initialize(report: (fraction: number, text: string) => void = () => undefined) {
    let models = 0,
      surfaces = 0;
    const tell = (text: string) => report(0.1 + models * 0.45 + surfaces * 0.3, text);
    await Promise.all([
      this.referenceAssets.load((message, fraction) => {
        if (fraction !== undefined) models = fraction;
        tell(message);
      }),
      this.worldAssets.load((done, total) => {
        surfaces = total ? done / total : 1;
        tell(`Surfaces and furniture ${done} / ${total}`);
      }),
    ]);
    report(0.88, 'Painting façades and planting trees…');
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    this.city.dress(this.worldAssets);
    this.character.useReference(this.referenceAssets, this.save.data.appearance);
    this.crowd.useReference(this.referenceAssets);
    this.agents.useReference(this.referenceAssets);
    this.net.useReference(this.referenceAssets);
    buildMedievalVillages(this.city, this.referenceAssets);
    this.monsters.populate(this.referenceAssets);
    for (const car of this.vehicles) this.referenceAssets.dressVehicle(car);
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
    report(0.95, 'Polishing the paintwork…');
    await this.graphics.renderer.compileAsync(this.graphics.scene, this.graphics.camera);
    this.graphics.render(0, this.position);
    report(1, 'Bay City is ready');
    requestAnimationFrame((time) => this.frame(time));
  }
  start() {
    if (this.started || !this.assetsReady) return;
    if (this.session) {
      void this.joinWorld();
      return;
    }
    this.begin();
  }
  /** Keep the chosen look, then join the shared world and wait for the house assignment. */
  private async joinWorld() {
    const session = this.session!;
    const button = element<HTMLButtonElement>('play-button');
    const error = element('welcome-error');
    const name = session.account.username ?? '';
    button.disabled = true;
    button.classList.add('is-loading');
    error.textContent = '';
    // Hear players nearby from the start; audio has to begin inside this click.
    this.net.voice.listen();
    element<HTMLSelectElement>('voice-chat-mode').value = 'listen';
    const failed = (text: string) => {
      error.textContent = text;
      button.disabled = false;
      button.classList.remove('is-loading');
    };
    try {
      session.account = await api.profile(this.character.appearance);
    } catch (reason) {
      return failed(reason instanceof ApiError ? reason.message : 'Could not save your look.');
    }
    const welcome = this.awaitWelcome();
    this.net.connect();
    if (!(await welcome)) {
      this.net.disconnect();
      return failed('Could not join the world. Check your connection and try again.');
    }
    button.classList.remove('is-loading');
    error.textContent = '';
    this.spawnAtHome();
    this.begin();
    this.social.show();
    this.hud.toast(
      `Welcome home, ${name}. You have nothing but your fists · Gun shops are on the map.`,
    );
  }
  private begin() {
    if (!this.session) this.save.write({ appearance: this.character.appearance });
    else this.city.neighborhood.setOwner(this.home, this.net.self?.name ?? null);
    this.appearancePicker?.dispose();
    this.appearancePicker = null;
    this.creatorOpen = false;
    this.started = true;
    this.character.arsenal.holster();
    this.character.equip(this.character.arsenal.slot);
    this.hud.start();
    this.camera.snap();
    this.input.clear();
    void this.audio
      .start()
      .catch(() => this.hud.toast('Audio is unavailable in this browser. You can still explore.'));
    if (!this.session) {
      this.city.neighborhood.setOwner(this.home, this.save.data.playerName);
      this.hud.toast('W A S D to drive · E to step outside · Hold Tab for the map.');
      this.hud.toast('You start with your fists. Buy weapons and ammunition at a gun shop.');
    }
  }
  private action(action: Action) {
    if (!this.started) return;
    if (action === 'mapClose') {
      this.closeMap();
      return;
    }
    if (this.shop.open) {
      if (action === 'pause' || action === 'interact') this.shop.close();
      return;
    }
    if (this.social.panel && (action === 'pause' || action === 'players' || action === 'jobs')) {
      this.social.toggle(action === 'pause' ? this.social.panel : action);
      return;
    }
    if (this.social.panel === 'garage' && action === 'interact') {
      this.social.toggle('garage');
      return;
    }
    if (action === 'chat' || action === 'players' || action === 'jobs') {
      if (this.paused || this.mapOpen) return;
      if (!this.session || !this.net.online) {
        this.hud.toast(
          this.session
            ? 'Offline · reconnecting to the server…'
            : 'Sign in from the start screen to play online.',
        );
        return;
      }
      if (action === 'chat') this.social.openChat();
      else this.social.toggle(action);
      return;
    }
    if (action === 'pause') {
      if (this.mapOpen) this.closeMap();
      else this.togglePause();
      return;
    }
    if (action === 'map') {
      if (!this.paused) this.openMap();
      return;
    }
    if (!this.started || this.paused || this.character.vitals.dead) return;
    if (action === 'accept' && !this.dialogue.offer && this.social.acceptInvite()) return;
    if (action === 'accept' || action === 'decline') {
      this.dialogue.answer(action === 'accept');
      return;
    }
    if (action === 'emote') {
      if (!this.playEmote())
        this.hud.toast(
          this.climb.active ? 'Hands full · get down to emote.' : 'Step out of the car to emote.',
        );
      return;
    }
    if (this.riding && action !== 'interact' && action !== 'passenger' && action !== 'camera')
      return;
    if (action === 'interact') this.interact();
    else if (action === 'passenger') this.rideAlong();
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
        // Number keys pick from the weapons to hand, in order: 1 is always the fists.
        const slot = this.character.arsenal.available[Number(action.slice(-1)) - 1];
        if (slot === undefined) {
          this.hud.toast('Nothing in that slot · Buy weapons at a gun shop (marked on the map).');
          return;
        }
        this.character.equip(slot);
      }
    } else if (action === 'reload' && !this.vehicle) this.character.arsenal.reload();
    else if (action === 'jump' && !this.vehicle) this.jump();
  }
  /** Space: jump, leap at a trunk in front to catch hold of it, or push off a tree. */
  private jump() {
    if (this.climb.active) {
      this.climb.jump(this.character, this.camera.angle + this.input.orbit);
      return;
    }
    const tree = this.treeSpot(true);
    if (tree && this.character.vitals.stamina >= 10) this.startClimb(tree, true);
    else this.character.jump();
  }
  /**
   * The tree within arm's reach of a player standing on the ground; `facing` asks that they
   * face its trunk, as for leaping at it.
   */
  private treeSpot(facing = false): Tree | null {
    const c = this.character;
    if (this.vehicle || this.riding || this.climb.active || !c.grounded || c.vitals.dead)
      return null;
    const tree = this.city.vegetation.treeNear(c.position.x, c.position.z, REACH);
    if (!tree || Math.abs(c.position.y - 0.3 - tree.y) > 1.2) return null;
    if (facing) {
      const toward = Math.atan2(-(tree.x - c.position.x), -(tree.z - c.position.z));
      if (Math.abs(angleDelta(c.angle, toward)) > 1) return null;
    }
    return tree;
  }
  private startClimb(tree: Tree, leap: boolean) {
    if (tree.species === 'cactus') {
      this.character.vitals.damage(4);
      this.hud.toast('Ouch · cactus spines · nothing to hold on to');
      return;
    }
    if (!this.climb.grab(this.character, tree, leap)) {
      this.hud.toast('Nothing up there to climb');
      return;
    }
    this.input.clear();
  }
  private climbed(event: ClimbEvent | null) {
    if (event === 'slip') this.hud.toast('Your grip gave out');
    else if (event === 'thin') this.hud.toast('Too thin to hold you · no higher from here');
    else if (event === 'top') this.hud.toast('As high as the palm goes');
  }
  /** Up in a crown, the leaves between the camera and the climber make way. */
  revealClimber() {
    const focus = this.climb.active ? this.lookAt.copy(this.character.position) : null;
    if (focus) focus.y += 0.9;
    this.city.vegetation.revealTo(focus, this.graphics.camera);
  }
  private readonly lookAt = new THREE.Vector3();
  /** What a climbable tree within reach offers. */
  private treePrompt(): Prompt | null {
    const tree = this.treeSpot();
    if (!tree) return null;
    const grip = GRIP[tree.species];
    return grip ? { key: 'E', text: `Climb the ${grip.name} · or run and jump at it` } : null;
  }
  setPause(value: boolean) {
    this.paused = value;
    if (value) {
      this.input.releaseMouse();
      this.settings.mount('pause-settings-mount');
    }
    // Online the time of day is everyone's: it only moves on when everyone sleeps.
    const time = element<HTMLSelectElement>('time-setting');
    time.disabled = this.net.online;
    time.title = this.net.online ? "Online it's everyone's time · Sleep to pass it" : '';
    this.input.clear();
    this.character.aiming = false;
    this.hud.pause(value);
    this.accumulator = 0;
  }
  togglePause() {
    if (!this.started) return;
    if (this.mapOpen) this.closeMap();
    this.setPause(!this.paused);
  }
  /**
   * Hold Tab: the map shows over the game, which keeps running. The mouse moves the map
   * while it is up, the wheel zooms and a right click marks the middle.
   */
  openMap() {
    if (!this.started || this.mapOpen) return;
    this.mapOpen = true;
    this.minimap.open(this.position);
    this.input.firing = this.input.aiming = false;
    this.character.aiming = false;
    this.input.map = {
      pan: (dx, dy) => this.minimap.pan(dx, dy),
      zoom: (delta) => this.minimap.zoomWheel(delta),
      mark: () => this.minimap.markCenter(),
    };
    this.miniTimer = 0;
    this.hud.map(true);
  }
  closeMap() {
    if (!this.mapOpen) return;
    this.mapOpen = false;
    this.input.map = null;
    this.hud.map(false);
  }
  /** Back to the main menu: the page reloads into it, leaving the world. */
  exitToMenu() {
    if (!this.session) this.saveSolo();
    try {
      sessionStorage.setItem(MENU_FLAG, '1');
      if (!this.session) sessionStorage.setItem(SOLO_FLAG, '1');
    } catch {
      /* Without session storage the sign-in screen shows first; that is fine. */
    }
    this.net.disconnect();
    location.reload();
  }
  /** Solo play keeps everything on this device. */
  private saveSolo() {
    if (this.session) return;
    this.save.write({
      cash: Math.floor(this.cash),
      xp: this.progression.xp,
      distance: Math.floor(this.distance),
      appearance: this.character.appearance,
      ...this.character.arsenal.loadout(),
    });
  }
  /** Change the time of day; `remember` keeps it for the next offline game. */
  setAtmosphere(atmosphere: Atmosphere, remember = true) {
    this.graphics.setAtmosphere(atmosphere);
    this.city.setAtmosphere(atmosphere);
    if (remember) this.save.write({ atmosphere });
    (element('time-setting') as HTMLSelectElement).value = atmosphere;
  }
  /** The pause menu's choice: offline only, since online the time is the world's. */
  private chooseAtmosphere(atmosphere: Atmosphere) {
    if (this.net.online && this.net.time) {
      (element('time-setting') as HTMLSelectElement).value = this.net.time;
      this.hud.toast("Online it's everyone's time · Sleep in your bed to pass it");
      return;
    }
    this.setAtmosphere(atmosphere);
  }
  private findNearby() {
    this.nearby = null;
    if (this.vehicle || this.climb.active) return;
    let distance = 5.5;
    if (this.riding) return;
    for (const car of this.vehicles) {
      const d = distance2D(this.character.position, car.position);
      if (
        car.mesh.parent &&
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
    if (this.assetsReady) this.referenceAssets.dressVehicle(vehicle);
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
    if (amount <= 0) return;
    this.cash += amount;
    if (!this.session) this.save.write({ cash: this.cash });
    this.hud.toast(`+${dollars(amount)} · ${reason}`);
    this.audio.cash();
  }
  spend(amount: number) {
    if (this.cash < amount) return false;
    this.cash -= amount;
    if (!this.session) this.save.write({ cash: this.cash });
    return true;
  }
  /** A reward: paid now, or held until the police are lost if they are after the player. */
  payout(amount: number, reason: string) {
    if (amount <= 0) return;
    if (this.wanted.level) this.stash(amount, reason);
    else this.earn(amount, reason);
  }
  /** Stolen cash is only the player's once they get away with it. */
  stash(amount: number, reason: string) {
    if (amount <= 0) return;
    this.loot += amount;
    this.hud.toast(`${reason} · ${dollars(amount)} · lose the police to keep it`);
    this.audio.cash();
  }
  /** Held cash is paid the moment the police give up. */
  private settleLoot() {
    if (!this.loot || this.wanted.level || this.character.vitals.dead) return;
    const amount = this.loot;
    this.loot = 0;
    this.earn(amount, 'Clean getaway');
  }
  private loseLoot(why: string) {
    if (!this.loot) return;
    this.hud.toast(`${why} · the ${dollars(this.loot)} you were carrying is gone`);
    this.loot = 0;
  }
  // ----- the gun shops -----
  private browse(venueId: string, name: string) {
    this.input.releaseMouse();
    this.input.clear();
    this.character.aiming = false;
    this.shop.show(venueId, name, this.character.arsenal);
  }
  private buyWeapon(slot: number) {
    const weapon = WEAPONS[slot];
    const arsenal = this.character.arsenal;
    if (!weapon?.price || arsenal.owned.has(slot)) return;
    if (!this.spend(weapon.price)) {
      this.hud.toast(
        `${weapon.name} costs ${dollars(weapon.price)} · You have ${dollars(this.cash)}`,
      );
      return;
    }
    arsenal.buy(slot);
    this.character.equip(slot);
    this.audio.cash();
    this.hud.toast(
      weapon.magazine
        ? `${weapon.name} bought · one magazine loaded · buy more rounds here`
        : `${weapon.name} bought`,
    );
    this.saveSolo();
    this.shop.render(arsenal);
  }
  private buyAmmo(slot: number) {
    const weapon = WEAPONS[slot];
    const arsenal = this.character.arsenal;
    if (!weapon || !arsenal.canCarry(slot)) return;
    if (!this.spend(weapon.ammoPrice)) {
      this.hud.toast(`A box costs ${dollars(weapon.ammoPrice)} · You have ${dollars(this.cash)}`);
      return;
    }
    arsenal.addAmmo(slot);
    this.audio.cash();
    this.saveSolo();
    this.shop.render(arsenal);
  }
  /** Out of rounds: a dry click and, now and then, where to get more. */
  private dryFire(weapon: Weapon) {
    this.audio.empty();
    if (this.elapsed - this.lastDryFire < 6) return;
    this.lastDryFire = this.elapsed;
    this.hud.toast(`${weapon.name} is empty · Buy ammunition at a gun shop`);
  }
  /** Crimes the player commits, as witnessed by the city. */
  private crime(kind: HitKind, killed: boolean, agent?: Agent) {
    if (kind === 'creature') return;
    if (kind === 'pedestrian') {
      this.streetCrime(killed ? 1 : 0);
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
  /** When this player killed people the police didn't see (elapsed seconds). */
  private unseenKills: number[] = [];
  /**
   * Hurting someone on the street is a police matter only if the police see it: a patrol
   * or a chasing cruiser, or an officer, close by. Out of their sight, a spree of killings
   * still gets called in.
   */
  private streetCrime(kills: number) {
    if (Math.abs(this.focus.x) > 640 || Math.abs(this.focus.z) > 640) return;
    if (this.policeSee(kills ? 70 : 35)) {
      this.wanted.report(kills ? 2 : 1);
      return;
    }
    this.unseenKills = this.unseenKills.filter((at) => this.elapsed - at < 120);
    for (let i = 0; i < kills; i++) this.unseenKills.push(this.elapsed);
    if (this.unseenKills.length < 3) return;
    this.unseenKills = [];
    if (this.wanted.report(1)) this.hud.toast('Someone called the police');
  }
  /** Police cars about: patrols in traffic, this player's chasers, and other players'. */
  private policeCars() {
    return [
      ...this.traffic.patrols,
      ...this.police.units
        .filter((unit) => !unit.leaving && !unit.car.controlled)
        .map((unit) => unit.car),
      ...this.net.copCars,
    ];
  }
  private readonly witnessEye = new THREE.Vector3();
  private readonly witnessLook = new THREE.Vector3();
  /** Is a police car or an officer within `range` of the player, with a clear view? */
  private policeSee(range: number) {
    const target = this.focus;
    if (this.police.sees(target)) return true;
    const eye = this.witnessEye,
      look = this.witnessLook;
    const sees = (x: number, y: number, z: number) => {
      eye.set(x, y + 1.4, z);
      look.set(target.x - eye.x, target.y + 1.2 - eye.y, target.z - eye.z);
      const distance = look.length();
      if (distance > range) return false;
      if (distance < 12) return true;
      look.divideScalar(distance);
      return this.city.rayDistance(eye, look, distance) >= distance - 0.5;
    };
    for (const car of this.policeCars())
      if (sees(car.position.x, car.position.y, car.position.z)) return true;
    for (const cop of this.net.copBlips)
      if (!cop.car && sees(cop.x, this.city.groundAt(cop.x, cop.z, 0.5), cop.z)) return true;
    return false;
  }
  /** When this player last rammed a police car (elapsed seconds). */
  private rammedAt = -Infinity;
  /** Driving into a police car, on patrol or on a chase, is a one-star offense. */
  private ramPolice(car: Vehicle) {
    if (this.elapsed - this.rammedAt < 3 || Math.abs(car.speed) < 3) return;
    for (const cruiser of this.policeCars()) {
      if (cruiser === car || Math.abs(cruiser.position.y - car.position.y) > 2) continue;
      // Touching, or within a hand's width of it.
      const a = car.footprint(),
        b = cruiser.footprint();
      a.halfLength += 0.25;
      a.halfWidth += 0.25;
      if (!separation(a, b)) continue;
      this.rammedAt = this.elapsed;
      if (this.wanted.report(1)) this.hud.toast('You hit a police car');
      return;
    }
  }
  interact() {
    if (this.character.vitals.dead) return;
    if (this.riding) {
      this.leaveRide();
      return;
    }
    if (this.sleeping) {
      this.wake();
      this.hud.toast('Up again');
      return;
    }
    if (this.climb.active) {
      this.climb.interact(this.character);
      this.input.clear();
      return;
    }
    if (this.useHome()) return;
    if (this.useGarage()) return;
    if (!this.vehicle && this.crewPlay.interact()) return;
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
        (venue) => this.browse(venue.id, venue.name),
      )
    )
      return;
    if (this.vehicle) this.leaveDriverSeat();
    else {
      this.findNearby();
      // A tree in arm's reach comes before a car a few steps away.
      const tree = this.treeSpot();
      if (
        tree &&
        (!this.nearby ||
          distance2D(this.nearby.position, this.character.position) - this.nearby.radius >
            distance2D(tree, this.character.position))
      ) {
        this.startClimb(tree, false);
        return;
      }
      if (!this.nearby) {
        if (this.prompt?.key !== 'E') this.hud.toast('Walk closer to a stopped car, then press E.');
        return;
      }
      this.takeWheel(this.nearby);
    }
    this.input.clear();
    this.character.aiming = false;
    this.findNearby();
  }
  /**
   * A car of this game's own that is no longer shared: street cars go back to the street,
   * and a car just kept in the garage goes (its garage twin is parked in the bay).
   */
  private returnCar(car: Vehicle) {
    if (car === this.starter) car.teleport(SPAWN, SPAWN.angle);
    else if (!this.traffic.restore(car) && car === this.storing) {
      car.mesh.removeFromParent();
      this.removeVehicle(car);
    }
    if (car === this.storing) this.storing = null;
  }
  /** The street car's id that every player's city shares, if it is one. */
  private sourceOf(car: Vehicle) {
    return car === this.starter || this.traffic.vehicles.includes(car) ? car.id : undefined;
  }
  private pose(car: Vehicle): CarPose {
    return { x: car.position.x, y: car.position.y, z: car.position.z, angle: car.angle };
  }
  /** Get behind the wheel. Online the car becomes shared: everyone sees where it goes. */
  private takeWheel(car: Vehicle) {
    const patrol = this.traffic.patrols.includes(car);
    const shared = this.net.online ? this.net.carOf(car) : null;
    const self = this.net.self?.id;
    if (shared?.info.driver && shared.info.driver !== self) {
      this.hud.toast(`${this.net.occupants(shared).driver} is driving · Press Q to ride along`);
      return;
    }
    const keeper = shared ? this.net.keeper(shared) : null;
    if (keeper && !keeper.canDrive) {
      this.hud.toast(`${keeper.name}'s car · only their crew can drive it · Press Q to ride along`);
      return;
    }
    if (this.net.online) {
      if (car.netId) this.net.enter(car.netId, 'driver');
      else this.net.claim(car, 'driver', this.sourceOf(car));
    }
    this.vehicle = car;
    car.controlled = true;
    car.parked = false;
    car.stop();
    car.siren = false;
    this.character.mesh.visible = false;
    this.character.emote = null;
    this.camera.angle = car.angle;
    this.camera.snap();
    this.input.orbit = 0;
    const riders = shared?.info.passengers.length ?? 0;
    this.hud.toast(
      riders
        ? `${car.name} · ${riders} riding with you`
        : this.net.online
          ? `${car.name} · The keys are yours · Friends can ride along with Q`
          : `${car.name} · The keys are yours.`,
    );
    // Taking a cruiser off its patrol, or in front of officers, is a crime.
    if (
      car.kind === 'police' &&
      (patrol ||
        this.police.officers.some(
          (o) => o.mode !== 'dead' && o.position.distanceTo(this.character.position) < 40,
        ))
    )
      this.wanted.report(2);
  }
  /** Out of the driver's seat; the car stays parked here for everyone. */
  private leaveDriverSeat(notify = true) {
    const car = this.vehicle;
    if (!car) return;
    car.stop();
    car.controlled = false;
    car.parked = true;
    if (notify && car.netId && this.net.online) this.net.exit(car.netId, this.pose(car));
    this.vehicle = null;
    this.stepOut(car, -1);
  }
  /** Q: ride along in the car nearby as a passenger, whoever drives it. */
  private rideAlong() {
    if (this.character.vitals.dead) return;
    if (this.riding) {
      this.leaveRide();
      return;
    }
    if (this.vehicle) {
      this.hud.toast('You are driving · Press E to get out first.');
      return;
    }
    if (!this.net.online) {
      this.hud.toast(
        this.session
          ? 'Offline · reconnecting to the server…'
          : 'Riding along is for online play · Press E to drive.',
      );
      return;
    }
    this.findNearby();
    const car = this.nearby;
    if (!car) {
      this.hud.toast('Walk up to a car, then press Q to ride along.');
      return;
    }
    const shared = this.net.carOf(car);
    const self = this.net.self?.id ?? '';
    if (
      shared &&
      !shared.info.passengers.includes(self) &&
      shared.info.passengers.length >= passengerSeats(car.kind)
    ) {
      this.hud.toast('No free seat in that one.');
      return;
    }
    if (car.netId) this.net.enter(car.netId, 'passenger');
    else if (!this.net.claim(car, 'passenger', this.sourceOf(car))) return;
    this.riding = car;
    this.character.mesh.visible = false;
    this.character.speed = 0;
    this.character.emote = null;
    this.character.aiming = false;
    this.camera.angle = car.angle;
    this.camera.snap();
    this.input.orbit = 0;
    this.input.clear();
    const driver = shared ? this.net.occupants(shared).driver : null;
    this.hud.toast(
      driver
        ? `Riding with ${driver} · E or Q to get out`
        : 'In the passenger seat · Whoever takes the wheel drives you · E or Q to get out',
    );
    this.nearby = null;
  }
  /** Out of the passenger seat, on the passenger's side. */
  private leaveRide(notify = true) {
    const car = this.riding;
    if (!car) return;
    this.riding = null;
    if (notify && car.netId && this.net.online) this.net.exit(car.netId, this.pose(car));
    this.stepOut(car, 1);
    this.findNearby();
  }
  /** Stand beside the car: −1 the driver's side, 1 the passenger's. */
  private stepOut(car: Vehicle, side: 1 | -1) {
    this.character.position.set(
      car.position.x + side * Math.cos(car.angle) * 2.4,
      car.position.y,
      car.position.z - side * Math.sin(car.angle) * 2.4,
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
    this.camera.snap();
  }
  /** What E or Q does at the car nearby. */
  private carPrompt(): { key: string; text: string } | null {
    const car = this.nearby;
    if (!car || this.vehicle || this.riding) return null;
    if (!this.net.online) return { key: 'E', text: `Enter ${car.name}` };
    const shared = this.net.carOf(car);
    const self = this.net.self?.id;
    if (shared?.info.driver && shared.info.driver !== self)
      return {
        key: 'Q',
        text: `Ride with ${this.net.occupants(shared).driver} in the ${car.name}`,
      };
    const riders = shared?.info.passengers.length ?? 0;
    const keeper = shared ? this.net.keeper(shared) : null;
    if (keeper && !keeper.canDrive)
      return { key: 'Q', text: `Ride along in ${keeper.name}'s ${car.name}` };
    const whose = keeper?.mine ? 'your' : keeper ? `${keeper.name}'s` : 'the';
    return {
      key: 'E',
      text: `Drive ${whose} ${car.name}${riders ? ` · ${riders} waiting inside` : ''} · Q ride as passenger`,
    };
  }
  /** In bed online, from where this player lay down; null when up. */
  private sleeping: Position2D | null = null;
  /**
   * Sleep at home or the safehouse: heal, and let the clock move on. Online the time is
   * everyone's, so it moves on only once everyone in the world is asleep.
   */
  private sleep() {
    this.character.vitals.health = 100;
    if (this.net.online) {
      const p = this.character.position;
      this.sleeping = { x: p.x, z: p.z };
      this.net.sleep(true);
      this.hud.toast('Health restored · The time moves on once everyone is asleep');
      return;
    }
    if (!this.session) this.save.write({ cash: this.cash, distance: this.distance });
    const next =
      ATMOSPHERE_CYCLE[
        (ATMOSPHERE_CYCLE.indexOf(this.graphics.atmosphere) + 1) % ATMOSPHERE_CYCLE.length
      ];
    this.setAtmosphere(next);
    this.hud.banner(
      'RESTED',
      this.session
        ? 'Health restored · Use the laptop to save'
        : 'Health restored · Progress saved',
      'good',
    );
  }
  /** Out of bed: the world waits for this player again. */
  private wake() {
    if (!this.sleeping) return;
    this.sleeping = null;
    if (this.net.online) this.net.sleep(false);
  }
  /** While in bed online: whom the world is still waiting for. */
  private sleepPrompt(): Prompt | null {
    if (this.sleeping && !this.net.online) this.sleeping = null;
    if (!this.sleeping) return null;
    const self = this.net.self?.id;
    const up = [...this.net.roster.values()]
      .filter((player) => player.id !== self && !this.net.asleep.has(player.id))
      .map((player) => player.name);
    const waiting =
      up.length > 3 ? `${up.slice(0, 2).join(', ')} and ${up.length - 2} more` : up.join(' and ');
    return {
      key: 'E',
      text: up.length ? `Asleep · Waiting for ${waiting} to sleep · E to get up` : 'Asleep…',
    };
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
    this.loseLoot(this.character.vitals.dead ? 'Wasted' : 'Busted');
    const fee = Math.min(cap, Math.floor(this.cash * share));
    this.cash -= fee;
    if (!this.session) this.save.write({ cash: this.cash });
    this.wanted.clear();
    this.police.reset();
    this.dialogue.clear();
    this.missions.abort(
      this.character.vitals.dead ? 'You were taken to hospital.' : 'You were arrested.',
    );
    return fee;
  }
  private busted() {
    const fee = this.penalty(0.15, 1000);
    if (this.vehicle) {
      this.vehicle.stop();
      this.vehicle.controlled = false;
      this.vehicle.parked = true;
      if (this.vehicle.netId) this.net.exit(this.vehicle.netId, this.pose(this.vehicle));
      this.vehicle = null;
    }
    if (this.riding?.netId) this.net.exit(this.riding.netId, this.pose(this.riding));
    this.riding = null;
    const station = this.city.landmarks.find((l) => l.kind === 'police')!;
    this.character.position.set(
      station.entrance.x,
      this.city.groundHeight(station.entrance.x, station.entrance.z) + 0.3,
      station.entrance.z,
    );
    this.character.mesh.visible = true;
    this.character.angle = Math.PI;
    this.character.speed = this.character.verticalSpeed = 0;
    this.character.arsenal.holster();
    this.character.equip(this.character.arsenal.slot);
    this.character.aiming = false;
    this.camera.angle = Math.PI;
    this.camera.snap();
    this.input.clear();
    this.input.orbit = 0;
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
      if (this.riding) this.leaveRide();
      if (!this.deathHandled) {
        this.deathHandled = true;
        const fee = this.penalty(0.1, 500);
        if (fee) this.hud.toast(`Hospital bill · -$${fee.toLocaleString('en-US')}`);
        this.net.broadcast('was wasted.');
      }
    }
    this.respawnTimer = Math.max(0, this.respawnTimer - dt);
    if (!this.respawnTimer) {
      const entrance = this.deathHospital.entrance;
      if (this.vehicle?.netId) this.net.exit(this.vehicle.netId, this.pose(this.vehicle));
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
      this.character.arsenal.holster();
      this.character.equip(this.character.arsenal.slot);
      this.character.grounded = true;
      this.camera.angle = Math.PI;
      this.camera.snap();
      this.input.orbit = 0;
      this.hud.toast('Discharged from Bay Medical · Health and stamina restored.');
      this.deathHospital = null;
      this.deathHandled = false;
      this.findNearby();
    }
    return true;
  }
  private heistContext(): HeistContext {
    return {
      character: this.character,
      inVehicle: !!this.vehicle || !!this.riding,
      camera: this.graphics.camera,
      holdingInteract: this.input.has('KeyE'),
      elapsed: this.elapsed,
      cash: this.cash,
      say: (agent, text, urgent) => this.dialogue.interrupt(this.speaker(agent, urgent), text),
      stash: (amount, reason) => this.stash(amount, reason),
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
    this.crowd.talk(index, 5);
    const speaker = this.walkerSpeaker(index);
    if (!this.missions.active && !this.wanted.level && !this.favorCooldown && Math.random() < 0.3) {
      if (this.missions.favor(speaker, walker)) {
        this.crowd.talk(index, 14);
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
    for (const other of [...this.vehicles, ...this.crewPlay.obstacles]) {
      if (other === car || other === this.riding || this.traffic.vehicles.includes(other)) continue;
      if (distance2D(car.position, other.position) > car.length + other.length) continue;
      if (Math.abs(car.position.y - other.position.y) > 2) continue;
      const push = separation(car.footprint(), other.footprint());
      if (!push) continue;
      car.position.x += push.x;
      car.position.z += push.z;
      car.speed *= -0.25;
      car.velocity.multiplyScalar(-0.2);
      hit = true;
    }
    return hit;
  }
  private update(dt: number) {
    this.elapsed += dt;
    if (this.climb.active && (this.character.vitals.dead || this.vehicle || this.riding))
      this.climb.release(this.character, 0, 0, 0);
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
        // Before the bump pushes the cars apart and takes the speed off.
        this.ramPolice(this.vehicle);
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
      } else if (this.riding) {
        // A passenger goes where the driver takes them.
        this.character.vitals.update(dt, false);
        this.character.arsenal.update(dt, false);
        const car = this.riding;
        this.character.position.set(car.position.x, car.position.y + 0.3, car.position.z);
        this.character.angle = car.angle;
      } else {
        const look = this.camera.angle + this.input.orbit;
        if (this.climb.active)
          this.climbed(this.climb.update(dt, this.input, this.character, this.city, look));
        else this.character.update(dt, this.input, this.city, look);
        // Both hands are on the tree while climbing; sitting on a branch frees them.
        const free = !this.climb.active || this.climb.perched;
        if (
          this.character.arsenal.update(
            dt,
            free && !this.character.vitals.dead && (this.input.firing || this.input.has('KeyF')),
          )
        ) {
          this.combat.fire(
            this.character,
            this.graphics.camera,
            this.crowd,
            this.city,
            this.monsters,
          );
          this.audio.attack(this.character.arsenal.weapon);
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
        if (this.character.arsenal.dry) {
          this.character.arsenal.dry = false;
          this.dryFire(this.character.arsenal.weapon);
        }
        const hospital = this.city.landmarks.find(
          (l) => l.kind === 'hospital' && distance2D(l.entrance, this.character.position) < 7,
        );
        if (hospital && this.character.vitals.health < 100 && !this.character.vitals.dead)
          this.character.vitals.health = Math.min(100, this.character.vitals.health + dt * 18);
        this.findNearby();
      }
      const heist = this.heists.update(dt, this.heistContext());
      const crew = !this.vehicle && !this.riding ? this.crewPlay.prompt() : null;
      const p = this.character.position;
      // Getting up, dying or driving off ends the night's sleep.
      const bed = this.sleeping;
      if (
        bed &&
        (this.vehicle ||
          this.riding ||
          this.character.vitals.dead ||
          Math.hypot(p.x - bed.x, p.z - bed.z) > 1.5)
      )
        this.wake();
      this.prompt =
        this.climb.prompt(this.character.vitals.stamina, this.character.vitals.exhausted) ??
        this.sleepPrompt() ??
        crew ??
        heist ??
        this.garagePrompt() ??
        this.homePrompt() ??
        this.treePrompt();
      this.city.neighborhood.update(dt, this.vehicle ? -1 : this.home, p.x, p.z);
      if (this.monsters.defeated > this.defeatedSeen) {
        // Online the server counts siege kills itself, where the creatures fall.
        this.stats.kills += this.monsters.defeated - this.defeatedSeen;
        this.defeatedSeen = this.monsters.defeated;
      }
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
      } else if (event === 'failed') this.hud.toast('Time’s up. Press M for another run.');
    }
    this.traffic.update(dt, this.position, this.vehicle, this.elapsed, this.city);
    this.crowd.update(
      dt,
      this.position,
      this.vehicle?.speed ?? 0,
      // The world clock once joined, even while reconnecting, so nobody jumps.
      this.net.self ? this.net.clock : this.elapsed,
    );
    if (this.started && !recovering) {
      // Online, each player's own car is the only one that hits people on their screen;
      // the hit is shared, so everyone sees it once.
      const struck = this.crowd.hitVehicles(
        this.net.online ? (this.vehicle ? [this.vehicle] : []) : this.vehicles,
        this.vehicle,
      );
      if (struck.hurt) this.streetCrime(struck.killed);
      if (this.vehicle && Math.abs(this.vehicle.speed) > 4) {
        const car = this.vehicle;
        for (const agent of this.agents.near(car.position, car.length)) {
          const dx = agent.position.x - car.position.x,
            dz = agent.position.z - car.position.z;
          const side = dx * Math.cos(car.angle) - dz * Math.sin(car.angle),
            ahead = dx * Math.sin(car.angle) + dz * Math.cos(car.angle);
          if (
            Math.abs(side) < car.halfWidth + 0.4 &&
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
      if (!this.vehicle && !this.riding && !this.character.vitals.dead) {
        // A body is stopped by a car's exact outline, and struck by one that moves.
        for (const car of this.vehicles) {
          if (distance2D(this.character.position, car.position) > car.length) continue;
          if (Math.abs(this.character.position.y - car.position.y) > 2) continue;
          if (!pushCircle(car.footprint(), this.character.position, 0.4)) continue;
          this.character.vitals.damage(impactDamage(car.speed), 'struck');
          this.city.resolve(this.character.position, 0.4, 0, 0, this.character.position.y - 0.3);
        }
      }
    }
    if (this.started && !recovering) {
      this.monsters.update(dt, this.character, this.position, this.vehicle);
      this.police.update(dt, this.character, this.vehicle, this.elapsed);
      const lost = this.wanted.update(dt, this.police.sees(this.focus));
      if (lost) {
        this.hud.banner(
          'LOST THEM',
          this.loot
            ? `You got away with ${dollars(this.loot)}`
            : 'The police have given up the search',
          'good',
        );
        this.audio.checkpoint();
      }
      this.settleLoot();
      this.arrests(dt);
      this.missions.update(dt);
      this.crewPlay.update(dt);
      this.updateWaypoint(dt);
      this.ambient(dt);
      this.shouts();
    }
    this.agents.update(dt, this.character, this.vehicle, this.focus);
    this.dialogue.update(dt);
    this.effects.update(dt, this.vehicle, this.input.brake, this.graphics.atmosphere === 'night');
  }
  private blips(): Blip[] {
    const blips: Blip[] = this.missions.blips.map((p) => ({
      ...p,
      color: '#ffd34d',
      label: '!',
      title: 'Job',
      detail: 'Someone here has work for you. Walk up and talk.',
    }));
    const target = this.missions.active?.target;
    if (target)
      blips.push({
        x: target.x,
        z: target.z,
        color: '#89e9df',
        ring: true,
        label: '◎',
        edge: true,
        title: this.missions.active!.title,
        detail: this.missions.active!.objective,
      });
    const flash = Math.floor(this.elapsed * 4) % 2 ? '#ff5a5a' : '#5a8cff';
    for (const unit of this.police.units)
      blips.push({
        x: unit.car.position.x,
        z: unit.car.position.z,
        color: flash,
        dot: true,
        title: 'Police cruiser',
        detail: 'After you. Break line of sight to lose them.',
      });
    for (const officer of this.police.officers)
      if (officer.mode !== 'dead')
        blips.push({
          x: officer.position.x,
          z: officer.position.z,
          color: '#7aa2ff',
          dot: true,
          title: 'Police officer',
        });
    for (const cop of this.net.copBlips)
      blips.push({
        x: cop.x,
        z: cop.z,
        color: cop.car ? flash : '#7aa2ff',
        dot: true,
        title: cop.car ? 'Police cruiser' : 'Police officer',
        detail: 'Chasing another player.',
      });
    for (const agent of this.agents.list)
      if (agent.role === 'gang' && agent.mode !== 'dead')
        blips.push({
          x: agent.position.x,
          z: agent.position.z,
          color: '#c77dd6',
          dot: true,
          title: 'Gang member',
        });
    blips.push(...this.crewPlay.blips());
    for (const remote of this.net.blips)
      blips.push({
        x: remote.x,
        z: remote.z,
        heading: remote.angle,
        color: remote.crew ? '#9ff0c0' : '#e8f7c4',
        label: remote.name.slice(0, 1).toUpperCase(),
        edge: remote.crew,
        title: remote.name,
        detail: `${remote.crew ? 'In your crew' : 'Another player'}${remote.seat ? ` · ${remote.seat}` : ''}`,
      });
    const home = HOME_PLOTS[this.home];
    if (home)
      blips.push({
        x: home.x,
        z: home.z,
        color: '#f4f1de',
        label: '⌂',
        title: this.session ? 'Your house' : 'Home',
        detail: this.session ? 'Save your progress at the laptop inside.' : 'Your place.',
      });
    return blips;
  }
  /** Keep the route line fresh, clear the marker on arrival, and light its beacon. */
  private updateWaypoint(dt: number) {
    const waypoint = this.minimap.waypoint;
    if (waypoint && distance2D(this.position, waypoint) < 18) {
      this.minimap.setWaypoint(null);
      this.hud.banner('ARRIVED', 'You reached your marker', 'good');
    }
    this.routeTimer -= dt;
    if (this.routeTimer > 0) return;
    this.routeTimer = 0.5;
    const marker = this.minimap.waypoint;
    const crew = this.crewPlay.target;
    const job = this.missions.active?.target;
    const goal = marker ?? crew ?? job ?? null;
    if (!goal || distance2D(this.position, goal) < 12) {
      this.minimap.setRoute(null);
      return;
    }
    this.roads ??= new RoadGraph(this.city.countryRoads);
    this.minimap.setRoute(
      this.roads.route(this.position, goal),
      marker ? '#e07dff' : crew ? CREW_COLOR : '#89e9df',
    );
  }
  private frame(time: number) {
    if (!this.running) return;
    const dt = this.lastTime ? Math.min((time - this.lastTime) / 1000, 0.1) : 1 / 60;
    this.lastTime = time;
    if (!this.started) {
      if (this.creatorOpen) this.appearancePicker?.render(dt, this.graphics.renderer);
      requestAnimationFrame((next) => this.frame(next));
      return;
    }
    // Online the world never waits; solo, the pause menu (and a panel) hold the game.
    const frozen = !this.session && (this.paused || this.panelFrozen);
    if (!frozen) {
      this.accumulator += dt;
      while (this.accumulator >= 1 / 60) {
        this.update(1 / 60);
        this.accumulator -= 1 / 60;
      }
    }
    // Other players' cars move first, so the camera follows a ridden car where it is now.
    this.net.update(frozen ? 0 : dt);
    if (!frozen) {
      this.camera.update(
        dt,
        this.vehicle ?? this.riding,
        this.character,
        this.input,
        this.city,
        !this.started,
        this.starter,
        !this.vehicle && !!this.riding,
      );
      this.updateOccupant(dt);
    }
    this.revealClimber();
    if (this.session) this.updateOnline(dt);
    this.hud.updateVitals(this.character, this.vehicle, this.respawnTimer, this.combat);
    const car = this.vehicle ?? this.riding;
    this.audio.update(car?.speed ?? 0, !!this.vehicle && this.input.throttle > 0, !!car, frozen);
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
        this.vehicle ?? this.riding,
        this.character,
        this.city.district(this.position),
        this.character.vitals.dead ? null : this.carPrompt(),
        this.race,
      );
      this.hud.prompt(this.character.vitals.dead ? null : this.prompt);
      this.hud.money(this.cash);
      this.hud.held(this.loot + this.crewHeld);
      this.hud.wanted(this.wanted.level, this.wanted.searching);
      if (
        this.shop.open &&
        (this.vehicle || this.character.vitals.dead || !this.heists.shopAt(this.character.position))
      )
        this.shop.close();
      this.hud.objective(this.missions.active);
      this.hud.updateProgress(this.progression, this.monsters, this.position);
    }
    // The minimap turns with the player, so it redraws smoothly rather than with the HUD.
    this.miniTimer -= dt;
    if (this.miniTimer <= 0) {
      this.miniTimer = 1 / 30;
      const heading = (this.vehicle ?? this.riding)?.angle ?? this.character.angle;
      this.minimap.draw(
        this.position,
        heading,
        this.vehicles,
        this.race,
        this.mapOpen,
        this.blips(),
      );
      const bearing = Math.round(((((-heading * 180) / Math.PI) % 360) + 360) % 360) % 360;
      const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      element('compass').textContent =
        `${points[Math.round(bearing / 45) % 8]} · ${String(bearing).padStart(3, '0')}°`;
    }
    if (this.saveTimer > 10) {
      this.saveTimer = 0;
      if (!this.session) this.save.write({ distance: this.distance, cash: this.cash });
    }
    requestAnimationFrame((next) => this.frame(next));
  }
  /** Per-frame online work: chat fades, push to talk, 3D voices and the co-op beacon. */
  private updateOnline(dt: number) {
    this.social.update(dt);
    const voice = this.net.voice;
    const talk = this.input.has('KeyV') && !this.social.chatOpen && !this.paused;
    if (talk && voice.mode === 'listen' && !this.upgradingVoice) {
      // The first V press asks for the microphone, then V is push to talk.
      this.upgradingVoice = true;
      void this.setVoiceChat('push').finally(() => (this.upgradingVoice = false));
    }
    if (talk !== voice.talking) {
      if (talk && !voice.active)
        this.hud.toast('Voice chat is off · Turn it on in the pause menu (Esc).');
      voice.setTalking(talk);
    }
    const camera = this.graphics.camera;
    const forward = camera.getWorldDirection(this.listenerForward);
    voice.update(
      { x: camera.position.x, y: camera.position.y, z: camera.position.z, forward },
      (id) => this.net.positionOf(id),
    );
    const marker = this.minimap.waypoint;
    this.waypointBeacon.visible = !!marker && distance2D(marker, this.position) > 25;
    if (marker)
      this.waypointBeacon.position.set(
        marker.x,
        this.city.groundAt(marker.x, marker.z, 50) + 44,
        marker.z,
      );
    const target = this.net.coop?.target;
    this.coopBeacon.visible = !!target;
    if (target) {
      this.coopBeacon.position.set(
        target.x,
        this.city.groundAt(target.x, target.z, 50) + 40,
        target.z,
      );
      this.coopBeacon.scale.set(
        Math.min(6, target.radius * 0.2),
        1,
        Math.min(6, target.radius * 0.2),
      );
    }
  }
  private readonly listenerForward = new THREE.Vector3();
  /** The player in their seat: the walking character hides while seated, and this sits instead. */
  private occupant: Avatar | null = null;
  private occupantLook = '';
  private updateOccupant(dt: number) {
    const car = this.vehicle ?? this.riding;
    // Not while looking out from the seat: the head would sit on the camera.
    if (!car?.referenceModel || !this.assetsReady || car.inSeatView) {
      if (this.occupant) this.occupant.root.visible = false;
      return;
    }
    const look = JSON.stringify(this.character.appearance);
    if (!this.occupant || look !== this.occupantLook) {
      this.occupant?.dispose();
      this.occupant = new Avatar(this.referenceAssets, this.character.appearance);
      this.occupantLook = look;
    }
    this.occupant.root.visible = true;
    seatOccupant(this.occupant, car, this.vehicle ? 0 : this.passengerSeat(car), dt);
  }
  /** A passenger's seat: in the order they got in, after the driver's. */
  private passengerSeat(car: Vehicle) {
    const self = this.net.self?.id;
    const order = self ? (this.net.carOf(car)?.info.passengers.indexOf(self) ?? -1) : -1;
    return order >= 0 ? order + 1 : 1;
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
      elapsed: this.elapsed,
      appearance: { ...this.character.appearance },
      referenceAssetsReady: this.assetsReady,
      referenceVehicles: this.vehicles.filter((car) => car.referenceModel).length,
      visibleReferencePedestrians: this.crowd.reference?.visibleCount ?? 0,
      paused: this.paused,
      mapOpen: this.mapOpen,
      mode: this.vehicle ? 'driving' : this.riding ? 'riding' : 'walking',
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
      unlockedWeapons: this.character.arsenal.available.map((slot) => WEAPONS[slot].name),
      ownedWeapons: [...this.character.arsenal.owned],
      ammo: this.character.arsenal.ammo[this.character.arsenal.slot],
      reserve: this.character.arsenal.reserve[this.character.arsenal.slot],
      loot: this.loot,
      shop: this.shop.open,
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
      climb: this.climb.tree
        ? {
            species: this.climb.tree.species,
            limb: this.climb.limb,
            trunk: this.climb.tree.limbs[this.climb.limb].trunk,
            along: this.climb.s,
            perched: this.climb.perched,
            height: this.character.climbing?.height ?? 0,
          }
        : null,
      network: {
        mode: this.net.mode,
        status: this.net.status,
        players: this.net.players,
        world: this.net.world,
        home: this.home,
        clock: this.net.clock,
        time: this.net.time,
        asleep: [...this.net.asleep],
        sleeping: !!this.sleeping,
        car: this.vehicle?.netId ?? null,
        ride: this.riding?.netId ?? null,
        cars: [...this.net.cars.values()].map((c) => ({
          ...c.info,
          shown: { x: c.vehicle.position.x, z: c.vehicle.position.z, angle: c.vehicle.angle },
          yaw: c.vehicle.mesh.rotation.y,
        })),
        remotes: [...this.net.remotes.values()].map((r) => ({
          name: r.name,
          driving: r.driving,
          riding: r.riding,
          visible: r.avatar?.root.visible ?? null,
        })),
        remotePolice: this.net.remotePolice,
        voice: {
          mode: this.net.voice.mode,
          active: this.net.voice.active,
          links: this.net.voice.links,
        },
        crew: this.net.crew?.members.length ?? 0,
        coop: this.net.coop
          ? { id: this.net.coop.id, phase: this.net.coop.phase, objective: this.net.coop.objective }
          : null,
        waypoint: this.minimap.waypoint,
        garage: this.net.garage,
        traffic: this.traffic.remote ? 'server' : 'local',
        creatures: this.monsters.remote ? 'server' : 'local',
      },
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
