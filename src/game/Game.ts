import { isPolice, OFFICER_KITS, POLICE_KINDS } from '../../shared/police.js';
import { AirPursuit } from './AirPursuit.js';
import { Taxi, TAXI_COLOR } from './Taxi.js';
import { Waymark } from '../world/Waymark.js';
import { DISSOLVE, REST } from '../entities/Character.js';
import { SEA_LEVEL, ashore } from '../../shared/airport.js';
import { biomeAt, terrainHeight } from '../world/Terrain.js';
import { pushCircle, separation } from '../core/Footprint.js';
import { buildMedievalVillages } from '../world/MedievalVillage.js';
import { dressScenery } from '../world/Scenery.js';
import { WildPlants } from '../world/Backcountry.js';
import { Monsters } from '../entities/Monsters.js';
import { Progression } from './Progression.js';
import {
  BOW,
  firearm,
  SNIPER,
  WEAPONS,
  kitPrice,
  packRounds,
  packSale,
  type AmmoPack,
  type Weapon,
} from './Weapons.js';
import { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { WorldAssets } from '../assets/WorldAssets.js';
import { AppearancePicker } from '../ui/AppearancePicker.js';
import { GameRenderer } from '../rendering/GameRenderer.js';
import { CAMERA_MODES, ChaseCamera } from '../rendering/ChaseCamera.js';
import { Blood } from '../rendering/Blood.js';
import { DrivingEffects } from '../rendering/DrivingEffects.js';
import { FarCars, FULL_DETAIL, FULL_LONGER, FULL_LONGER_DETAIL } from '../rendering/FarCars.js';
import { view } from '../rendering/Simpler.js';
import { sportBikeModel } from '../entities/SportBike.js';
import type { VehicleKind } from '../entities/VehicleTypes.js';
import { RoadGlow } from '../rendering/RoadGlow.js';
import { KerbCars } from '../world/KerbCars.js';
import { City } from '../world/City.js';
import { Vehicle } from '../entities/Vehicle.js';
import { ARMY_GREEN, shove } from '../entities/Tank.js';
import type { Aircraft } from '../entities/Aircraft.js';
import { dressWrecks } from '../world/Salvage.js';
import { Meadow } from '../world/Meadow.js';
import { Avatar, preparePlainLooks } from '../entities/Avatar.js';
import { seatOccupant, type SeatAim } from '../entities/Seats.js';
import { releaseWeapon, weaponModel } from '../entities/WeaponModel.js';
import { Character } from '../entities/Character.js';
import { Traffic } from '../entities/Traffic.js';
import { Pedestrians, type Foe, type Walker } from '../entities/Pedestrians.js';
import { CarDoors } from '../entities/Doors.js';
import { DRIVER_LIMIT, RoadDrivers } from '../entities/Drivers.js';
import { Agents, type Agent, type AgentMode } from '../entities/Agents.js';
import { Input } from '../core/Input.js';
import { SaveStore, ownedOutfits } from '../core/SaveStore.js';
import { HUD } from '../ui/HUD.js';
import { element, setText } from '../ui/dom.js';
import { dollars } from '../core/format.js';
import type { Settings } from '../ui/Settings.js';
import { Armoury } from './Armoury.js';
import { Showroom } from '../rendering/Showroom.js';
import { DuelDay } from './DuelDay.js';
import { Grapple } from './Grapple.js';
import { MissionCard } from '../ui/MissionCard.js';
import { nextUp } from '../ui/TeamBoard.js';
import { painted, type LoadingStep } from '../ui/Loader.js';
import { GunShop } from '../ui/GunShop.js';
import { ClothesRack } from '../ui/ClothesRack.js';
import { Lab } from './Lab.js';
import { CROWD_LIMIT } from '../entities/ReferenceCrowd.js';
import { Boutique } from './Boutique.js';
import { canWear, outfitById, outfitPrice } from '../../shared/outfits.js';
import { Minimap, LEGEND, type Blip } from '../ui/Minimap.js';
import { AudioEngine, type RotorSound } from './AudioEngine.js';
import type { PropNoise } from '../world/StreetProps.js';
import { Combat, type HitKind } from './Combat.js';
import { impactDamage } from './Vitals.js';
import { CHARGE, HOLDS, STYLES, meleeWeapon, STRIKE, WHOOSH } from './Melee.js';
import { Wanted, Police, searchRadius } from './Police.js';
import { Boarding } from './Boarding.js';
import { Coasting } from './Coasting.js';
import { Gunmen, MISSION_TAG } from './Gunmen.js';
import { MissionScene } from './MissionScene.js';
import { everyProp } from './MissionProps.js';
import { DROPPED_ROUNDS, PISTOL, Pickups } from './Pickups.js';
import { Shifts } from './Shifts.js';
import { Wounds } from './Wounds.js';
import { Heists, type HeistContext, type Prompt, type SharedBank } from './Heists.js';
import { HomeSales } from './HomeSales.js';
import { Stable } from './Stable.js';
import { HuntDay } from './HuntDay.js';
import { PearlDay } from './PearlDay.js';
import { FairDay, type Pocket } from './FairDay.js';
import { Guests } from '../world/fair/Guests.js';
import { FISTS } from './Weapons.js';
import { FairSound } from '../world/fair/FairSound.js';
import { PhotoWall } from '../world/fair/Photos.js';
import { STAGE } from '../world/fair/Grounds.js';
import {
  FAIR,
  bodyOf,
  fairAway,
  inFair,
  parsePhoto,
  prizeById,
  type Photo,
} from '../../shared/fair.js';
import { CONTRACT, HUNT_START } from '../../shared/hunt.js';
import { ERRAND, PEARL_START } from '../../shared/pearl.js';
import { ANIMALS } from '../entities/Horse.js';
import { Animal } from '../entities/animals/Animal.js';
import { Wildlife } from '../entities/Wildlife.js';
import type { WildKind } from '../../shared/wildlife.js';
import { HORSE_PRICE } from '../../shared/horses.js';
import { HOME_PRICE } from '../../shared/homes.js';
import { BRAWL_FIELDS, PATROL_CARS, TRAFFIC_CARS } from '../../shared/npcs.js';
import { Voice, type VoiceMode } from './Voice.js';
import type { CoopState } from '../../shared/protocol.js';
import { Dialogue, LINES, pick, pickFor, type Speaker } from './Dialogue.js';
import * as THREE from 'three';
import { Multiplayer, seedOf } from '../net/Multiplayer.js';
import type { VoiceMode as VoiceChatMode } from '../net/VoiceChat.js';
import { Social } from '../ui/Social.js';
import { signOut, type Session } from '../ui/Login.js';
import { api, ApiError } from '../net/Api.js';
import { EMOTE_ORDER, isEmote } from '../entities/Emotes.js';
import {
  DAY,
  LIMITS,
  passengerSeats,
  type BankView,
  type CarPose,
  type CopSnapshot,
  type Drop,
  type PlayerState,
  type Progress,
  KERB_CARS_FROM,
} from '../../shared/protocol.js';
import { RoadGraph } from '../world/RoadGraph.js';
import { Briefing } from './Briefing.js';
import { voiceOf } from './Cast.js';
import { CrewPlay, CREW_COLOR, missionIcon } from './CrewPlay.js';
import { RaceDay } from './RaceDay.js';
import { RIVALS } from './PracticeRace.js';
import { WORLD } from '../world/Terrain.js';
import { Climb, GRIP, REACH, LADDER_REACH, type ClimbEvent } from './Climbing.js';
import type { Tree } from '../world/Vegetation.js';
import { onLadder, type Ladder, type Lift } from '../world/Ladders.js';
import { drawPictogram } from '../ui/Pictograms.js';
import { SPAWN } from '../core/config.js';
import { PHASE_HOURS, clockText, daylight } from '../core/Daylight.js';

const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
/** Meters from the camera beyond which cars are not drawn. */
const VEHICLE_SIGHT = 350;
/** Throttle shut, wheel brakes on. */
const SHUT_DOWN = Object.freeze({ throttle: -1, steer: 0, boost: false, brake: false });
/** Both feet off, handbrake up. */
const PULLING_UP = Object.freeze({ throttle: 0, steer: 0, boost: false, brake: true });
/** The vault until the server says otherwise. */
const SHUT: BankView = Object.freeze({
  heist: false,
  drill: 0,
  driller: null,
  open: false,
  alarm: false,
  taken: 0,
});
/** Faster than this (m/s), getting out of a car means jumping. */
const JUMP_SPEED = 6;
/** Leaving the world reloads the page into the main menu (and, solo, skips signing in). */
export const MENU_FLAG = 'solstice.menu';
export const SOLO_FLAG = 'solstice.solo';
import { angleDelta, damp, distance2D } from '../core/math.js';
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

/** What a shell somebody else fires does at its heart: a straight hit is survived, just. */
const SHELL_POWER = 140;
/** To two decimals, for what is sent to others. */
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Orchestrates systems; each system owns its geometry, state, and update logic. */
/** What the fair does not let anyone do on its grounds. */
const NO_FIGHTING: ReadonlySet<Action> = new Set<Action>([
  'kick',
  'grab',
  'sling',
  'style',
  'weapon1',
  'weapon2',
  'weapon3',
  'weapon4',
  'weapon5',
  'weapon6',
  'weapon7',
  'weapon8',
  'weapon9',
  'weaponNext',
  'weaponPrevious',
]);
const POCKET = 'solstice.fair.v1',
  PHOTOS = 'solstice.fair.photos.v1';
/** Storage can be disabled by the browser; that must never prevent playing. */
function localStorageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Private browsing may disable storage. */
  }
}
function stored(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
/** Tickets won and the prize being carried, kept on this device. */
function readPocket(): Pocket {
  const saved = stored(POCKET) as Partial<Pocket> | null;
  const tickets = saved?.tickets;
  return {
    tickets: typeof tickets === 'number' && tickets >= 0 && tickets < 1e6 ? Math.floor(tickets) : 0,
    prize: typeof saved?.prize === 'string' && prizeById(saved.prize) ? saved.prize : null,
  };
}
function readPhotos(): Photo[] {
  const saved = stored(PHOTOS);
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((item: { id?: unknown } | null) => {
    const photo = parsePhoto(item);
    return photo && typeof item?.id === 'number' ? [{ ...photo, id: item.id, by: 'You' }] : [];
  });
}

/** How much of its reach the grass in the country has, by graphics quality. */
const MEADOW = { high: 1, medium: 0.6, low: 0 } as const;

/** How much of the animals' coats stands off their skin, by graphics setting. */
const FUR = { low: 0, medium: 0.6, high: 1 } as const;
export class Game {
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
  /** Cars parked along the streets, and everything on wheels that is far away. */
  readonly farCars = new FarCars(this.graphics.scene);
  private readonly roadGlow = new RoadGlow(this.graphics.scene, this.city.lamps);
  readonly kerbCars: KerbCars = new KerbCars(this.graphics.scene, this.city, {
    add: (car) => this.addVehicle(car),
    remove: (car) => this.removeVehicle(car),
    busy: (car) => car === this.vehicle || car === this.riding || car === this.boarding.car,
  });
  readonly character = new Character(this.graphics.scene);
  readonly combat = new Combat(this.graphics.scene);
  readonly effects = new DrivingEffects(this.graphics.scene);
  readonly camera = new ChaseCamera(this.graphics.camera);
  readonly save = new SaveStore();
  readonly progression = new Progression(this.save.data.xp);
  readonly monsters = new Monsters(this.graphics.scene, this.city, (xp) => this.awardXP(xp));
  readonly audio = new AudioEngine();
  readonly agents = new Agents(this.graphics.scene, this.city);
  readonly wanted = new Wanted();
  readonly taxi: Taxi = new Taxi({
    scene: this.graphics.scene,
    city: this.city,
    agents: this.agents,
    assets: () => (this.assetsReady ? this.referenceAssets : null),
    wanted: () => this.wanted.level,
    roadLength: (from, to) => {
      const way = this.police.roads.route(from, to);
      return way.reduce((sum, p, i) => (i ? sum + distance2D(p, way[i - 1]!) : 0), 0);
    },
    say: (name, look, text) =>
      this.dialogue.say(
        {
          name,
          voice: {
            body: crowdAppearance(look).body,
            cast: crowdAppearance(look).body.toUpperCase(),
            seed: (look * 0.38196) % 1,
            urgent: false,
          },
        },
        text,
        1,
      ),
    toast: (text) => this.hud.toast(text),
    earn: (amount, reason) => this.earn(amount, reason),
    door: (car) => {
      this.doors.swing(car, 1, true, 0.9);
      this.audio.door(true);
    },
    chime: (kind) => this.audio.meter(kind),
  });
  readonly police = new Police(this.graphics.scene, this.city, this.agents, this.wanted);
  readonly airPolice = new AirPursuit(this.graphics.scene, this.city);
  /** Shopkeepers, tellers and those with work to offer: the dead are replaced in time. */
  readonly shifts = new Shifts(this.agents);
  readonly heists: Heists;
  readonly blood = new Blood(this.graphics.scene, (x, z, y) => this.city.groundAt(x, z, y));
  readonly wounds = new Wounds(this.blood, this.audio, () => this.focus);
  /** Cars with doors that open, and people to drive them. */
  readonly doors = new CarDoors();
  readonly roadDrivers = new RoadDrivers(
    this.graphics.scene,
    this.crowd,
    TRAFFIC_CARS + RIVALS.length,
  );
  /** Getting into and out of cars. */
  readonly boarding = new Boarding({
    character: this.character,
    doors: this.doors,
    audio: this.audio,
    ground: (x, z, y) => this.city.groundAt(x, z, y),
    resolve: (position, y) => this.city.resolve(position, 0.4, 0, 0, y),
  });
  /** Cars rolling on after the player jumped out. */
  readonly coasting = new Coasting(
    this.city,
    (car) => this.traffic.resolvePlayer(car),
    () => this.audio.collision(),
  );
  readonly pickups = new Pickups(
    this.graphics.scene,
    (x, z, y) => this.city.groundAt(x, z, y),
    (drop) => this.reachFor(drop),
  );
  /** The bank's guards and the Purple Kings, run by the server. */
  readonly gunmen = new Gunmen(this.agents, this.city, (i, damage) =>
    this.net.send({ type: 'gunman-hit', i, damage }),
  );
  readonly voice = new Voice(() => this.audio.voiceOutput());
  readonly dialogue = new Dialogue(this.voice, {
    subtitle: (name, text) => this.hud.subtitle(name, text),
  });
  readonly net = new Multiplayer(this.graphics.scene, {
    snapshot: () => this.netSnapshot(),
  });
  /** Signed-in account; null when playing solo on this device. */
  readonly session: Session | null;
  readonly social: Social;
  /** The car of the old driveways: carried along unchanged so older saves keep it. */
  private savedCar: Progress['car'] = { kind: 'sports', color: 0x7ac9bb };
  private stats: Progress['stats'] = { coop: 0, races: 0, kills: 0 };
  private panelFrozen = false;
  private defeatedSeen = 0;
  /** Online: the car this player rides in as a passenger (someone else may drive). */
  riding: Vehicle | null = null;
  /** Up a tree, on foot. */
  readonly climb = new Climb();
  readonly crewPlay: CrewPlay;
  private readonly meadow: Meadow;
  /** The crew's street race, from the grid to the results. */
  readonly race: RaceDay;
  readonly missionCard = new MissionCard();
  /** Sword fights in the Tidewater Ring. */
  readonly duel: DuelDay;
  private readonly grapple: Grapple;
  private roads: RoadGraph | null = null;
  private routeTimer = 0;
  private miniTimer = 0;
  /** Street cars hidden because another player shared their copy of the same car. */
  private readonly hiddenCopies = new Map<string, Vehicle>();
  /** Shared cars that came from the kerb, and which parked car each one was. */
  private readonly kerbTaken = new Map<string, number>();
  private readonly briefing: Briefing;
  private readonly coopMark = new Waymark(this.graphics.scene);
  private readonly ownMark = new Waymark(this.graphics.scene);
  readonly input = new Input(
    (action) => this.action(action),
    () =>
      this.started &&
      !this.paused &&
      !this.social?.panel &&
      !this.social?.chatOpen &&
      !this.shop?.open &&
      !this.rack?.open,
    (message) => this.hud.toast(message),
  );
  readonly minimap = new Minimap(this.city);
  private readonly compass = element('compass');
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
  /** The world picked in the menu (its id), for when the look has been chosen. */
  world = 'bay-city';
  readonly shop: GunShop;
  /** The clothes shop's rails. */
  readonly rack: ClothesRack;
  /** Krosto Labs and Dr. Krosto, and the clothes shops' mannequins. */
  readonly lab: Lab | null;
  readonly boutique: Boutique;
  readonly armoury: Armoury;
  /** Where the shops show what they sell, in place of the street. */
  private showroom: Showroom | null = null;
  /** The houses for sale in Solstice Heights. */
  readonly homes: HomeSales;
  readonly stable: Stable;
  private readonly hunt: HuntDay;
  private readonly pearl: PearlDay;
  readonly wildlife: Wildlife;
  private lastDryFire = -Infinity;
  private prompt: Prompt | null = null;
  private lastShot = -Infinity;
  /** Looking down the sniper's scope last frame. */
  private scoped = false;
  private ambientTimer = 0;
  private readonly talkedTo = new Map<number, number>();
  private readonly shouted = new Set<number>();
  private lastShout = 0;
  private deathHandled = false;
  private deathHospital: (typeof this.city.landmarks)[number] | null = null;
  private lastTime = 0;
  private uiTimer = 0;
  private saveTimer = 0;
  /** The solo clock: the game hour (0 up to 24). Online the world's clock is used. */
  private hour = this.save.data.hour;
  /** The hour and look the sky was last lit for: it is relit only as it changes. */
  private lit = { hour: -1, phase: '', dark: false };
  /**
   * Online, progress saves itself: what was sent last and when, whether something
   * important is waiting, and when to look again.
   */
  private readonly autosave = { sent: '', at: -Infinity, urgent: false, check: 0, distance: 0 };
  private distance = 0;
  private running = true;
  constructor(session: Session | null, settings: Settings) {
    this.session = session;
    this.settings = settings;
    this.crowd.addDrivers(TRAFFIC_CARS, PATROL_CARS);
    this.heists = new Heists(
      this.graphics.scene,
      this.city.venues,
      this.agents,
      this.wanted,
      this.audio,
      this.shifts,
      !!session,
    );
    if (session) {
      // Online, the server's save is the truth; the game saves there as progress changes.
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
    this.hud = new HUD({
      play: () => this.start(),
      resume: () => this.setPause(false),
      exit: () => this.exitToMenu(),
      page: (page) => {
        if (page === 'settings') this.settings.mount('pause-settings-mount');
      },
    });
    this.settings.hooks = {
      quality: (quality) => {
        this.graphics.setQuality(quality);
        this.meadow.range = MEADOW[quality];
        this.combat.effects.density = quality === 'low' ? 0.5 : 1;
        Animal.fur = FUR[quality];
        this.crowd.reference?.setLimit(CROWD_LIMIT[quality]);
        this.roadDrivers.limit = DRIVER_LIMIT[quality];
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
      voiceChat: (mode) => {
        this.save.write({ voiceChat: mode });
        if (this.started) void this.setVoiceChat(mode);
      },
      passive: (on) => {
        this.net.send({ type: 'passive', on });
        this.hud.toast(
          on ? 'Passive mode on · Players cannot hurt you, nor you them' : 'Passive mode off',
        );
      },
      signOut: () => void signOut(),
      notice: (text) => this.hud.toast(text),
    };
    this.shop = new GunShop({
      cash: () => this.cash,
      buy: (slot, kit) => this.buyWeapon(slot, kit),
      ammo: (slot, magazines) => this.buyAmmo(slot, magazines),
      stage: () => this.showroom,
      sound: (what) => (what === 'pick' ? this.audio.gunPicked() : this.audio.tick(false)),
      closed: () => this.input.clear(),
    });
    this.rack = new ClothesRack({
      cash: () => this.cash,
      owned: () => this.save.data.outfits,
      look: () => this.character.appearance,
      stage: () => this.showroom,
      sound: () => this.audio.cloth(),
      buy: (id) => this.buyOutfit(id),
      wear: (id) => this.wearOutfit(id),
      closed: () => {
        this.input.clear();
        this.input.orbit = 0;
      },
    });
    const labVenue = this.city.venues.find((venue) => venue.kind === 'lab');
    this.lab = labVenue ? new Lab(this.graphics.scene, labVenue) : null;
    this.armoury = new Armoury(this.graphics.scene, this.city.venues);
    this.boutique = new Boutique(
      this.graphics.scene,
      this.city.venues.filter((venue) => venue.kind === 'clothes'),
    );
    this.homes = new HomeSales(this.city, () =>
      this.session ? (this.net.self?.name ?? '') : this.save.data.playerName,
    );
    this.wireHomes();
    this.stable = new Stable(this.city, () =>
      this.session ? (this.net.self?.name ?? '') : this.save.data.playerName,
    );
    this.wireStable();
    this.wildlife = new Wildlife(this.graphics.scene, this.city);
    this.wireWildlife();
    this.graphics.setQuality(this.save.data.quality);
    this.meadow = new Meadow(this.city);
    this.meadow.range = MEADOW[this.save.data.quality];
    this.graphics.scene.add(this.meadow.mesh);
    this.combat.effects.density = this.save.data.quality === 'low' ? 0.5 : 1;
    Animal.fur = FUR[this.save.data.quality];
    this.showTime(this.hour);
    this.audio.enabled = this.save.data.sound;
    this.distance = this.save.data.distance;
    this.roadDrivers.limit = DRIVER_LIMIT[this.graphics.quality];
    this.wireSystems();
    this.wireFights();
    // Leaving the page (closing the tab, reloading) sends what has not been saved yet, and
    // so does hiding it: a hidden tab stops running the game, and phones may close it.
    window.addEventListener('pagehide', () => this.autosaveTick(true));
    window.addEventListener('blur', () => {
      if (this.mapOpen) this.closeMap();
      if (this.started && !this.shop.open && !this.rack.open && !this.social.panel)
        this.setPause(true);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.autosaveTick(true);
      if (document.hidden && this.started && !this.shop.open && !this.rack.open)
        this.setPause(true);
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
      stage: (coop, begun) => {
        // While it is being given out, its title waits.
        if (!coop.brief) this.stageCard(coop, begun);
      },
      mark: (point, label) => {
        this.minimap.setWaypoint(point);
        this.hud.toast(`${label} is marked · follow the purple line`);
      },
    });
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    this.crewPlay = new CrewPlay({
      camera: this.graphics.camera,
      net: this.net,
      scene: this.graphics.scene,
      city: this.city,
      monsters: this.monsters,
      wanted: this.wanted,
      get focus() {
        return game.focus;
      },
      get onFoot() {
        return !game.vehicle && !game.riding;
      },
      get body() {
        const { x, y, z } = game.character.position;
        return { x, y, z, angle: game.character.angle };
      },
      get seatedIn() {
        return game.vehicle ?? game.riding;
      },
      get holding() {
        return game.input.has('KeyE') && !game.character.vitals.dead;
      },
      arsenal: this.character.arsenal,
      character: this.character,
      stage: new MissionScene(this.graphics.scene, this.city, () =>
        this.assetsReady ? this.referenceAssets : null,
      ),
      radio: (who, text) => {
        // Every voice its own, the same each time.
        const seed = ([...who].reduce((n, c) => n + c.charCodeAt(0), 0) * 0.6180339) % 1;
        this.dialogue.interrupt(
          { name: `${who} · RADIO`, voice: { ...voiceOf(who), radio: true, seed, urgent: false } },
          text,
        );
      },
      dress: (vehicle) => {
        if (this.assetsReady) this.referenceAssets.dressVehicle(vehicle);
      },
      mist: (at, vx, vz) => this.combat.effects.mist(at, vx, vz),
      toast: (text) => this.hud.toast(text),
    });
    this.briefing = new Briefing({
      net: this.net,
      scene: this.graphics.scene,
      camera: this.graphics.camera,
      city: this.city,
      character: this.character,
      dialogue: this.dialogue,
      voice: this.voice,
      get focus() {
        return game.focus;
      },
      get onFoot() {
        return !game.vehicle && !game.riding;
      },
      get inCrew() {
        return game.crewPlay.inCrew;
      },
      assets: () => (this.assetsReady ? this.referenceAssets : null),
      dress: (vehicle) => {
        if (this.assetsReady) this.referenceAssets.dressVehicle(vehicle);
      },
      place: ({ x, z, angle }) => {
        if (this.climb.active) this.climb.release(this.character, 0, 0, 0);
        this.debugTeleport(x, z, undefined, angle);
        this.input.clear();
      },
      over: () => {
        this.camera.snap();
        const { coop } = this.net;
        const job = this.net.missions.find((m) => m.id === coop?.id);
        if (coop && !job?.race && !job?.duel) this.stageCard(coop, true);
      },
    });
    this.race = new RaceDay({
      camera: this.graphics.camera,
      net: this.net,
      scene: this.graphics.scene,
      city: this.city,
      audio: this.audio,
      minimap: this.minimap,
      get vehicle() {
        return game.vehicle;
      },
      get focus() {
        return game.focus;
      },
      get quality() {
        return game.graphics.quality;
      },
      get solo() {
        return !game.session;
      },
      get best() {
        return game.save.data.bestTime;
      },
      record: (seconds) => this.save.write({ bestTime: seconds }),
      dress: (vehicle) => {
        if (this.assetsReady) this.referenceAssets.dressVehicle(vehicle);
      },
      behind: (car) => {
        this.camera.angle = car.angle;
        this.input.orbit = 0;
        this.camera.snap();
      },
      toast: (text) => this.hud.toast(text),
    });
    this.fairDay = this.openFair();
    this.hunt = new HuntDay({
      scene: this.graphics.scene,
      camera: this.graphics.camera,
      character: this.character,
      get solo() {
        return !game.session;
      },
      get onFoot() {
        return (
          !game.vehicle &&
          !game.riding &&
          !game.boarding.active &&
          !game.pearl.active &&
          !game.climb.active &&
          !game.wanted.level &&
          !game.character.vitals.dead
        );
      },
      restock: (kind, at, coat) => this.wildlife.sim.restock(kind, at, coat),
      begun: () => {
        this.character.arsenal.equip(BOW);
        this.audio.checkpoint();
        this.hud.banner(
          'THE LONG HUNT',
          'Hold left click to draw the bow, let go to loose',
          'good',
        );
      },
      ended: (passed, detail) => {
        if (passed) {
          this.cash += CONTRACT.cash;
          this.awardXP(CONTRACT.xp);
          this.audio.cash();
          this.saveSolo();
        }
        this.missionCard.outcome({
          title: 'The Long Hunt',
          icon: 'bow',
          passed,
          detail: passed ? `${detail} ${dollars(CONTRACT.cash)}` : detail,
          team: '',
          next: '',
        });
      },
    });
    this.pearl = new PearlDay({
      scene: this.graphics.scene,
      camera: this.graphics.camera,
      character: this.character,
      stage: new MissionScene(this.graphics.scene, this.city, () =>
        this.assetsReady ? this.referenceAssets : null,
      ),
      get solo() {
        return !game.session;
      },
      get onFoot() {
        return (
          !game.vehicle &&
          !game.riding &&
          !game.boarding.active &&
          !game.climb.active &&
          !game.fairDay.busy &&
          !game.wanted.level &&
          !game.character.vitals.dead
        );
      },
      get taken() {
        return game.hunt.active || game.duel.active || game.race.active;
      },
      get holding() {
        return game.input.has('KeyE');
      },
      radio: (text) =>
        this.dialogue.interrupt(
          {
            name: 'MEI · RADIO',
            voice: { ...voiceOf('MEI'), radio: true, seed: 0.4, urgent: false },
          },
          text,
        ),
      begun: () => {
        this.audio.checkpoint();
        this.hud.banner("THE DRAGON'S PEARL", 'Four lanterns, one poem', 'good');
      },
      step: () => this.audio.checkpoint(),
      ended: (passed, detail) => {
        if (passed) {
          this.cash += ERRAND.cash;
          this.awardXP(ERRAND.xp);
          this.audio.cash();
          this.saveSolo();
        }
        this.missionCard.outcome({
          title: "The Dragon's Pearl",
          icon: 'fair',
          passed,
          detail: passed ? `${detail} ${dollars(ERRAND.cash)}` : detail,
          team: '',
          next: '',
        });
      },
    });
    this.duel = new DuelDay({
      net: this.net,
      scene: this.graphics.scene,
      camera: this.graphics.camera,
      city: this.city,
      audio: this.audio,
      character: this.character,
      get solo() {
        return !game.session;
      },
      get onFoot() {
        return (
          !game.vehicle &&
          !game.riding &&
          !game.boarding.active &&
          !game.pearl.active &&
          !game.climb.active &&
          !game.wanted.level &&
          !game.character.vitals.dead
        );
      },
      place: ({ x, z, angle }) => {
        this.debugTeleport(x, z, undefined, angle);
        this.input.clear();
      },
      toast: (text) => this.hud.toast(text),
      flourish: (word) => this.hud.flourish(word),
      clash: (x, y, z, strong) =>
        this.combat.effects.sparks(this.spot.set(x, y, z), 0, 0, strong ? 22 : 9, 5),
    });
    this.grapple = this.newGrapple();
    this.combat.onArrow = (at, flesh) => {
      if (at.distanceTo(this.focus) < 90) this.audio.arrow(flesh);
      if (!flesh) {
        this.combat.effects.dust(at, 1, 0.5);
        return;
      }
      if (this.combat.headshot) this.audio.critical();
      else this.audio.tick(this.combat.lastHit !== 'HIT');
      this.camera.punch(this.combat.headshot ? 3 : 1);
    };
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
  /** Taking hold of people and throwing them. */
  private newGrapple() {
    return new Grapple({
      character: this.character,
      crowd: this.crowd,
      agents: this.agents,
      city: this.city,
      player: (reach, cone) =>
        this.net.online
          ? this.net.within(this.character.position, this.character.angle, reach, cone)
          : null,
      throwPlayer: (id, damage, x, z) => this.net.throwPlayer(id, damage, x, z),
      struck: (held, heavy) => {
        this.audio.blow(false, heavy ? 1.2 : 0.8);
        this.camera.shake(heavy ? 0.55 : 0.3);
        this.camera.punch(heavy ? 4 : 2);
        this.character.melee.hitStop = heavy ? 0.1 : 0.06;
        if (held.kind === 'walker') this.crime('pedestrian', held.walker.health <= 0);
        else if (held.kind === 'agent')
          this.crime('agent', (held.agent.mode as AgentMode) === 'dead', held.agent);
      },
      seized: () => {
        this.audio.cloth();
        this.camera.shake(0.15);
        if (this.grabs++ < 2)
          this.hud.toast(
            'Got them · Click to knee · F to throw · S + F to throw behind · Z to kick',
          );
      },
      escaped: () => {
        this.audio.cloth();
        this.hud.toast('They tore loose');
      },
    });
  }
  private grabs = 0;
  get scene() {
    return this.graphics.scene;
  }
  /** Playing in the shared world, where the bank is a job for a crew. */
  get online() {
    return !!this.session;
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
    if (this.duel.active) state.health = this.duel.health;
    if (state.draw) state.aim = { yaw: 0, pitch: -this.input.pitch };
    const car = this.vehicle ?? this.riding;
    if (car) {
      state.x = car.position.x;
      state.y = car.position.y;
      state.z = car.position.z;
      state.angle = car.angle;
      state.speed = car.speed;
    }
    if (this.vehicle?.netId) {
      state.vehicle = {
        id: this.vehicle.netId,
        kind: this.vehicle.kind,
        color: this.vehicle.color,
      };
      if (this.vehicle.air) state.air = this.vehicle.air.attitude();
      const { armor } = this.vehicle;
      if (armor) state.aim = { yaw: r2(armor.yaw), pitch: r2(armor.pitch) };
    } else if (this.riding?.netId) {
      state.ride = this.riding.netId;
      // A pillion gunner: others see the gun turned where they are aiming.
      if (this.gunner) {
        const { yaw, pitch } = this.gunnerAim(this.riding);
        state.aim = { yaw: Math.round(yaw * 100) / 100, pitch: Math.round(pitch * 100) / 100 };
      }
    }
    if (this.character.emote && !car) state.emote = this.character.emote;
    if ((this.heists.drilling || this.crewPlay.working) && !state.dead && !car) state.drill = true;
    const fair = this.fairDay.pose;
    if (fair && !car) state.fair = fair;
    const cops = this.copSnapshot();
    if (cops) state.cops = cops;
    return state;
  }
  /** The cruisers and officers chasing this player, for others to see. */
  private copSnapshot(): CopSnapshot | null {
    const units = [
      ...this.airPolice.crafts,
      ...this.police.units.filter((unit) => !unit.car.controlled),
    ].slice(0, LIMITS.copCars);
    const officers = this.police.officers.slice(0, LIMITS.copOfficers);
    if (!units.length && !officers.length) return null;
    const r = (v: number) => Math.round(v * 10) / 10;
    const guns = units.flatMap(({ car }) =>
      car.armor ? [r(car.armor.yaw), r(car.armor.pitch)] : [],
    );
    return {
      ...(guns.length ? { guns } : {}),
      cars: units.flatMap(({ car, kind }) => [
        r(car.position.x),
        r(car.position.y),
        r(car.position.z),
        r(car.angle),
        r(car.speed),
        POLICE_KINDS.indexOf(kind),
      ]),
      officers: officers.flatMap((o) => [
        r(o.position.x),
        r(o.position.y),
        r(o.position.z),
        r(o.angle),
        r(o.speed),
        o.mode === 'dead' ? 2 : o.mode === 'fight' ? 1 : 0,
        Math.max(0, OFFICER_KITS.indexOf(o.kit!)),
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
        if (entry.icon) {
          // The same drawn icon as on the map.
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 44;
          canvas.style.width = canvas.style.height = '16px';
          drawPictogram(canvas.getContext('2d')!, entry.icon, 22, 22, 40, '#13262d');
          icon.append(canvas);
        } else icon.textContent = entry.label;
        if (!entry.label && !entry.icon) {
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
  /** The police's helicopters and jets: what they fire, what brings them down, the warnings. */
  private wireAirPolice() {
    const air = this.airPolice,
      { effects } = this.combat;
    this.combat.air = {
      raycast: (ray, range, box, point) => {
        const { craft, distance } = air.raycast(ray, range, box, point);
        return craft && { id: air.crafts.indexOf(craft), distance };
      },
      hit: (id, damage) => {
        const craft = air.crafts[id];
        if (!craft) return false;
        effects.sparks(craft.car.position, 0, 0, 6, 6);
        return this.hurtCraft(() => air.hurt(craft, damage));
      },
    };
    air.onShot = (_craft, from, to, hit) => {
      this.combat.tracer(from, to);
      this.bang(from);
      if (!hit) {
        if (Math.random() < 0.3) effects.dust(to, 2, 1.4);
        return;
      }
      effects.sparks(to, 0, 0, 5, 5);
      this.audio.impact('steel');
      this.camera.shake(0.08);
    };
    air.onSmoke = (at, shade, size, life, fire) => effects.puff(at, shade, size, life, fire);
    air.onThreat = (threat) => this.hud.threat(threat);
    air.onMissile = (from) => {
      this.audio.missile(from.distanceTo(this.focus));
      this.hud.toast('Missile! · Break hard, or press F for flares');
    };
    air.onBurst = (at, hit) => {
      this.combat.flash(at, hit ? 0.8 : 0.6);
      this.audio.explosion(at.distanceTo(this.graphics.camera.position));
      if (hit) this.camera.shake(0.85);
    };
    air.onCrash = (at) => {
      this.combat.flash(at, 1.1);
      const far = at.distanceTo(this.graphics.camera.position);
      this.audio.explosion(far);
      this.camera.shake(Math.max(0, 0.6 - far / 120));
    };
  }
  /** Shooting at them raises the stakes; bringing one down more so. */
  private hurtCraft(hurt: () => boolean) {
    const down = hurt();
    this.wanted.report(down ? Math.min(5, Math.max(4, this.wanted.level + 1)) : 3);
    if (down) this.hud.toast('Police aircraft down');
    return down;
  }
  /** F, or left click, at the controls of an aircraft: flares against missiles. */
  private flares(car: Vehicle) {
    if (!car.air || !(this.input.firing || this.input.has('KeyF'))) return;
    if (!this.wanted.level || !this.airPolice.flares(car)) return;
    this.audio.flares();
    const { effects } = this.combat;
    for (let i = 0; i < 14; i++) {
      this.spot.copy(car.position);
      this.spot.x += (Math.random() - 0.5) * 9;
      this.spot.y -= Math.random() * 5;
      this.spot.z += (Math.random() - 0.5) * 9;
      effects.puff(this.spot, 0.9, 0.5, 1.3, true);
      effects.puff(this.spot, 0.9, 0.9, 2.6, false);
    }
    effects.sparks(car.position, 0, 0, 40, 14);
  }
  /** Connect crime, combat and network callbacks between systems. */
  private wireSystems() {
    this.combat.agents = this.agents;
    this.character.arsenal.onReload = (weapon) => this.audio.reload(weapon);
    this.combat.remotes = this.net;
    this.city.props.onNoise = (noise) => this.propNoise(noise);
    this.combat.effects.ground = (x, z, y) => this.city.groundAt(x, z, y);
    this.combat.onHit = (kind, killed, agent) => this.crime(kind, killed, agent);
    this.character.onBlock = (sword, broken) => {
      this.audio.block(sword, broken);
      this.camera.shake(broken ? 0.5 : 0.2);
    };
    this.police.onVehicle = (vehicle, added) =>
      added ? this.addVehicle(vehicle) : this.removeVehicle(vehicle);
    this.police.onTankAim = (_tank, aiming) => {
      if (!aiming || this.elapsed - this.tankWarned < 4) return;
      this.tankWarned = this.elapsed;
      this.audio.lockOn();
      this.hud.toast('The tank has you in its sights · Keep moving');
    };
    this.police.onTankFire = (from, way) => {
      this.launch(from, way, false, true, SHELL_POWER);
      if (this.net.online) this.net.shell(from, way, true);
    };
    this.police.patrols = () => this.traffic.patrols;
    this.police.onPatrol = (patrol, joined) => {
      // Its place in the traffic stands empty while it is on the chase.
      if (joined) patrol.mesh.removeFromParent();
      else if (!patrol.mesh.parent) {
        this.graphics.scene.add(patrol.mesh);
        this.traffic.restore(patrol);
      }
    };
    this.police.onRam = (force) => {
      if (!this.vehicle || this.vehicle.collisionCooldown > 0) return;
      this.crashed(this.vehicle, force * 0.8);
    };
    this.wireAirPolice();
    this.net.onShell = (from, way, live) => this.launch(from, way, false, live, SHELL_POWER);
    this.combat.sheltered = () => !!this.vehicle?.armor;
    this.combat.onBlast = (at, _power, mine, live) => this.blasted(at, mine, live);
    // The street crowd is shared online: what happens to people here, others see too.
    this.crowd.onEvent = (event) => {
      if (this.net.online) this.net.send({ type: 'ped', event });
    };
    this.net.onPed = (event) => {
      if (event.kind === 'eject') {
        // Another player's hand on this door.
        const car = this.vehicles.find((c) => distance2D(c.position, event) < 2.5);
        if (car) this.doors.swing(car, -1, true, 1.8);
      }
      this.crowd.apply(event);
    };
    this.net.onBrawl = (list) => this.crowd.applyBrawlers(list);
    this.net.onDoor = (vehicle, side) => {
      this.doors.swing(vehicle, side, true, 0.8);
      if (distance2D(vehicle.position, this.focus) < 25) this.audio.door(true);
    };
    this.shifts.onDown = (id) => {
      if (this.net.online) this.net.send({ type: 'staff-down', id });
    };
    this.net.onStaff = (down) => this.shifts.report(down);
    this.net.onDrops = (drops) => {
      for (const drop of drops) this.pickups.add(drop);
    };
    this.net.onDropGone = (id, mine) => {
      const drop = this.pickups.remove(id);
      if (mine && drop) this.pickedUp(drop);
    };
    this.coasting.onRoll = (car) => {
      if (this.net.online) this.net.roll(car);
    };
    this.net.onPeds = (peds) => {
      for (const ped of peds) this.crowd.setHealth(ped.i, ped.health);
    };
    this.net.ground = (x, z, y) => this.city.groundAt(x, z, y);
    // Online, the server drives the traffic and runs the creatures for everyone.
    this.net.onNpcs = (traffic, creatures, gunmen, wild) => {
      this.wildlife?.report(wild);
      this.traffic.report(traffic);
      this.monsters.report(creatures);
      this.gunmen.report(gunmen);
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
      this.character.vitals.damage(damage, 'melee', creature.position);
    };
    this.net.onCarAdded = (vehicle, info) => {
      this.addVehicle(vehicle);
      this.claimWhistled(vehicle);
      // Our own copy of the same street car goes, so it is not there twice.
      if (info.source === undefined) return;
      if (info.source >= KERB_CARS_FROM) {
        this.kerbTaken.set(info.id, info.source);
        this.kerbCars.take(info.source);
        return;
      }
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
      this.stable.release(vehicle);
      if (vehicle === this.boarding.car) this.cancelBoarding();
      this.coasting.retake(vehicle);
      if (vehicle === this.riding) this.leaveRide(false);
      this.removeVehicle(vehicle);
    };
    this.net.onWreck = (at, vehicle) => {
      if (vehicle && vehicle === this.riding) this.thrownFromWreck(vehicle);
      this.combat.flash(at);
      this.audio.explosion(distance2D(at, this.graphics.camera.position));
    };
    this.character.onCanopy = () => {
      this.audio.canopy();
      this.camera.shake(0.5);
    };
    this.coasting.onWreck = (car) => this.wreck(car);
    this.net.onCarGone = (id, vehicle) => {
      // Still driving it: share it again so the others keep seeing it.
      if (vehicle === this.vehicle) {
        // (Offline it stays theirs, and is shared again once they are back.)
        if (this.net.online) this.net.claim(vehicle, 'driver', this.sourceOf(vehicle));
      } else if (vehicle === this.riding) this.leaveRide(false);
      // One of this game's own cars that nobody shares any more (forgotten as an old car):
      // it leaves this screen too, as it did everyone else's.
      else if (vehicle.mesh.parent) this.returnCar(vehicle);
      const kerb = this.kerbTaken.get(id);
      if (kerb !== undefined) {
        this.kerbTaken.delete(id);
        this.kerbCars.giveBack(kerb);
      }
      const copy = this.hiddenCopies.get(id);
      if (!copy) return;
      this.hiddenCopies.delete(id);
      this.traffic.restore(copy);
      this.graphics.scene.add(copy.mesh);
      this.addVehicle(copy);
    };
    this.net.onCarChanged = (car) => {
      this.claimWhistled(car.vehicle);
      const self = this.net.self?.id;
      if (!self) return;
      if (car.info.driver && car.info.driver !== self) {
        this.coasting.retake(car.vehicle);
        if (car.vehicle === this.boarding.car && this.boarding.side < 0 && !this.boarding.leaving) {
          this.cancelBoarding();
          this.hud.toast(`${this.net.occupants(car).driver} got behind the wheel first.`);
        }
      }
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
    this.net.onLoose = (from, way, draw) => {
      const context = { crowd: this.crowd, city: this.city, monsters: this.monsters };
      this.combat.loose(from, way, draw, 0, false, context);
      if (from.distanceTo(this.focus) < 40) this.audio.bowstring();
    };
    this.net.onShot = (from, to) => {
      this.combat.tracer(from, to);
      this.audio.gunshot(1 - Math.min(1, from.distanceTo(this.focus) / 140));
      this.city.fair?.crowd.scare(from);
    };
    this.net.onHit = (damage, from, melee, thrown) => {
      if (this.character.vitals.dead || this.vehicle?.armor) return;
      if (thrown) {
        // Taken hold of: no guard helps, and only on foot can they be thrown.
        if (this.vehicle || this.riding || this.climb.active || this.boarding.active) return;
        this.character.vitals.damage(damage, 'struck', from ?? undefined);
        this.character.flung(thrown.x, thrown.z);
        this.audio.impact('body');
        this.camera.shake(0.6);
        return;
      }
      this.character.vitals.damage(damage, melee ? 'melee' : 'attack', from ?? undefined);
    };
    this.net.onParried = () => {
      this.character.melee.rebuffed();
      this.audio.block(true, true);
      this.camera.shake(0.5);
    };
  }
  /** How loud a shot from here is to the player. */
  private bang(from: THREE.Vector3) {
    this.audio.gunshot(1 - Math.min(1, from.distanceTo(this.focus) / 140));
  }
  /** Blows, bullets and cars: what they do to people, and what those people do back. */
  private wireFights() {
    const { crowd, agents, character, wounds } = this;
    const height = (at: Position2D) => this.city.groundAt(at.x, at.z, 0.6);
    character.onParry = (from, sword) => {
      this.audio.parry(sword);
      this.camera.shake(0.3);
      this.camera.punch(5);
      character.melee.hitStop = 0.12;
      const at = character.position;
      this.spot.set((at.x + from.x) / 2, at.y + 1, (at.z + from.z) / 2);
      this.combat.effects.sparks(this.spot, 0, 0, sword ? 22 : 5, 5);
      if (
        !agents.stagger(from.x, from.z) &&
        !crowd.stagger(from.x, from.z) &&
        !this.monsters?.stagger(from.x, from.z)
      )
        this.net.parry(from.x, from.z);
      this.hud.flourish('PARRIED');
    };
    character.onBlow = (amount) => {
      this.camera.shake(Math.min(0.6, amount / 32));
      // Where it came from, round the middle of the screen, in the view's own terms.
      const { lastBlow } = character;
      const view = this.camera.angle + this.input.orbit;
      this.hud.hurt(
        !lastBlow || character.vitals.lastDamage === 'fall'
          ? null
          : angleDelta(view, Math.atan2(lastBlow.x, lastBlow.z)),
        Math.min(1, amount / 22),
      );
      this.audio.hurt(Math.min(1, amount / 25));
      const vitals = character.vitals,
        at = character.position;
      // In a car there is nobody to see bleed.
      if (this.vehicle || this.riding || vitals.lastDamage === 'fall') return;
      if (vitals.lastDamage === 'struck' || amount < 2) return;
      this.blood.spray(
        at.x,
        at.y + 0.85,
        at.z,
        Math.sin(character.angle),
        Math.cos(character.angle),
        Math.min(1.4, amount / 26),
        0.5,
      );
    };
    character.onLanded = (speed) => {
      const at = character.position;
      wounds.landed(at.x, at.y - 0.3, at.z, speed, speed > 5);
      this.camera.shake(Math.min(0.8, speed / 9));
    };
    // The street: hit someone and they hit back, and four in ten carry a pistol.
    crowd.events = {
      wound: (walker, damage, dx, dz, fling) => {
        wounds.wound(walker.x, height(walker), walker.z, damage, dx, dz, fling);
        this.cryOut(walker);
      },
      landed: (walker, speed) => wounds.landed(walker.x, height(walker), walker.z, speed),
      punch: (walker, damage, heavy) => this.punched(damage, walker, heavy),
      shot: (walker, hit, damage, mine) => this.shotAt(walker, hit, damage, mine),
      died: (index, walker, mine) =>
        wounds.died(
          () => ({
            x: walker.x,
            y: height(walker),
            z: walker.z,
            still: !walker.tumble || walker.tumble.stage === 'lying',
          }),
          ({ x, y, z }) => {
            if (!mine) return;
            if (this.net.online) {
              this.net.send({ type: 'loot', ped: index, x, y, z });
              return;
            }
            this.pickups.drop('cash', x, y, z, walker.cash);
            if (walker.gun) this.pickups.drop('gun', x + 0.5, y, z + 0.35, DROPPED_ROUNDS);
          },
        ),
    };
    agents.events = {
      shot: (agent, from, to) => {
        this.combat.tracer(from, to);
        this.bang(agent.position);
      },
      wound: ({ position }, damage, dx, dz, fling) =>
        wounds.wound(position.x, position.y, position.z, damage, dx, dz, fling),
      landed: ({ position }, speed) => wounds.landed(position.x, position.y, position.z, speed),
      punch: (agent, damage, heavy) => this.punched(damage, agent.position, heavy),
      killed: (agent) => {
        this.shifts.killed(agent);
        wounds.died(
          () => ({
            x: agent.position.x,
            y: agent.position.y,
            z: agent.position.z,
            still: !agent.tumble || agent.tumble.stage === 'lying',
          }),
          ({ x, y, z }) => {
            // The server drops what its own people carried.
            if (agent.link) return;
            if (this.net.online) {
              if (agent.armed) this.net.send({ type: 'loot', ped: null, x, y, z });
              return;
            }
            if (agent.armed) this.pickups.drop('gun', x, y, z, DROPPED_ROUNDS);
            if (agent.role !== 'police')
              this.pickups.drop('cash', x + 0.45, y, z + 0.3, 10 + (agent.id % 3));
          },
        );
      },
    };
    // The bank's guards and the Kings shoot on the server; this player's game only checks
    // that nothing here stands in the way.
    this.net.onGunfire = (i, to, damage) => {
      const from = this.gunmen.fired(i);
      if (!from) return;
      this.combat.tracer(from, to);
      this.bang(from);
      if (!damage || character.vitals.dead) return;
      const seated = !!this.vehicle || !!this.riding;
      const aim = this.witnessLook.copy(this.focus).sub(from);
      aim.y += 0.8;
      const distance = aim.length();
      if (this.city.rayDistance(from, aim.divideScalar(distance), distance) < distance - 0.6)
        return;
      if (!this.vehicle?.armor)
        character.vitals.damage(damage * (seated ? 0.6 : 1), 'attack', from);
    };
    this.net.onGunmanDown = (i, mine) => {
      const agent = this.gunmen.down(i);
      if (agent && mine && agent.tag !== MISSION_TAG) this.crime('agent', true, agent);
    };
    // Another player's fight with the officers after this one, and this one's with theirs.
    this.net.onCopHit = (x, z, damage) => {
      // Only a blast is that heavy: a crewmate's rocket on the tank after this player.
      const tank = this.police.units.find(
        ({ car }) => car.armor && Math.hypot(car.position.x - x, car.position.z - z) < 6,
      );
      if (tank && damage >= 200) {
        if (this.police.hurtTank(tank.car, damage >= 250 ? 34 : 14)) this.tankDown(tank.car);
        return;
      }
      // A gunner riding with this player hit a helicopter or a jet.
      const craft = this.airPolice.crafts.find(
        ({ car, falling }) => !falling && Math.hypot(car.position.x - x, car.position.z - z) < 16,
      );
      if (craft && craft.car.position.y > this.city.groundHeight(x, z) + 6) {
        this.hurtCraft(() => this.airPolice.hurt(craft, damage));
        return;
      }
      const officer = this.police.officers
        .filter((o) => o.mode !== 'dead' && Math.hypot(o.position.x - x, o.position.z - z) < 6)
        .sort(
          (a, b) =>
            Math.hypot(a.position.x - x, a.position.z - z) -
            Math.hypot(b.position.x - x, b.position.z - z),
        )[0];
      if (officer) agents.hit(officer, damage, officer.position.x - x, officer.position.z - z);
    };
    this.net.onCopStruck = (at, damage) => {
      const p = character.position;
      wounds.wound(at.x, at.y, at.z, damage, at.x - p.x, at.z - p.z);
      this.wanted.report(Math.max(2, this.wanted.level));
    };
    this.net.onBleed = (at, damage) => {
      const p = this.focus;
      wounds.wound(at.x, at.y - 0.3, at.z, damage, at.x - p.x, at.z - p.z, 0, 'bullet');
    };
  }
  private lastCry = -10;
  /** Whatever they were saying, someone this player just hurt has something else to say. */
  private cryOut(walker: Walker) {
    if (!walker.mine || walker.health <= 0 || this.elapsed - this.lastCry < 3) return;
    if (distance2D(walker, this.position) > 25) return;
    this.lastCry = this.elapsed;
    const index = this.crowd.walkers.indexOf(walker);
    this.streetLine(index, LINES.hurt, true, true, 1);
  }
  /** Someone on foot landed a punch on the player. */
  private punched(damage: number, from: Position2D, heavy: boolean) {
    if (this.vehicle || this.riding) return;
    if (!this.character.vitals.damage(damage, 'melee', from)) return;
    this.audio.impact('body');
    this.camera.shake(heavy ? 0.45 : 0.25);
  }
  /** Someone on the street fired a pistol: at this player, or (not `mine`) at another. */
  private shotAt(walker: Walker, hit: boolean, damage: number, mine: boolean) {
    const from = new THREE.Vector3(
      walker.x - Math.sin(walker.angle) * 0.6,
      this.city.groundAt(walker.x, walker.z, 0.6) + 1.42,
      walker.z - Math.cos(walker.angle) * 0.6,
    );
    const to = new THREE.Vector3();
    if (mine) {
      to.copy(this.focus);
      to.y += 0.8;
      if (!hit)
        to.add(
          new THREE.Vector3(
            Math.random() - 0.5,
            Math.random() - 0.4,
            Math.random() - 0.5,
          ).multiplyScalar(2.4),
        );
    } else
      to.set(
        from.x - Math.sin(walker.angle) * 25,
        from.y - 0.3,
        from.z - Math.cos(walker.angle) * 25,
      );
    this.combat.tracer(from, to);
    this.bang(from);
    if (mine && hit) this.character.vitals.damage(damage, 'attack');
  }
  /** The player walks over something: solo it is theirs; online the server says whose. */
  private reachFor(drop: Drop) {
    const { arsenal } = this.character;
    if (drop.kind === 'gun' && arsenal.owned.has(PISTOL) && !arsenal.room(PISTOL)) return false;
    if (this.net.online) this.net.send({ type: 'pickup', id: drop.id });
    else this.pickedUp(drop);
    return true;
  }
  private pickedUp(drop: Drop) {
    this.audio.pickup(drop.kind === 'gun');
    if (drop.kind === 'gun') {
      const { arsenal } = this.character;
      const found = arsenal.buy(PISTOL);
      const rounds = arsenal.addAmmo(PISTOL, drop.amount);
      this.hud.toast(
        found ? `You picked up a pistol · ${rounds} rounds` : `Picked up ${rounds} pistol rounds`,
      );
    } else if (!this.session) {
      // Online the server pays it out itself.
      this.cash += drop.amount;
      this.hud.toast(`+${dollars(drop.amount)} · Picked up`);
    }
    this.progressed();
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
      'Choose carefully: your look is kept on your account from now on. Clothes can be changed at the clothes shops.';
    element('save-status').textContent =
      'Online · your progress saves to your account as you play.';
    element('pause-note').textContent = 'Online, the city keeps moving while you are here.';
  }
  private applyProgress(progress: Progress) {
    Object.assign(this.save.data, {
      cash: progress.cash,
      xp: progress.xp,
      missions: [...progress.missions],
      bestTime: progress.bestTime,
      distance: progress.distance,
      outfits: ownedOutfits(progress.outfits),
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
    net.onWelcome = (first, progress, _savedAt, resumed) => {
      this.character.canopy = seedOf(net.self?.id ?? '');
      this.pickups.clear();
      if (first) {
        this.applyProgress(progress);
        joined?.(true);
        joined = null;
      } else {
        this.social.show();
        this.autosave.sent = '';
        this.autosave.check = 0;
        const { vehicle, riding } = this;
        if (!resumed) this.hud.toast(`Reconnected to ${net.world}.`);
        // Back in the seat they are in on this screen, or out of the one they left.
        const mine = net.carOf(vehicle),
          self = net.self?.id;
        if (vehicle && !mine) net.claim(vehicle, 'driver', this.sourceOf(vehicle));
        else if (mine && mine.info.driver !== self) {
          if (mine.info.driver) this.leaveDriverSeat(false);
          else net.enter(mine.info.id, 'driver');
        }
        if (riding && !net.carOf(riding)) this.leaveRide(false);
        else if (riding?.netId) net.enter(riding.netId, 'passenger');
        for (const car of net.cars.values())
          if (car.info.driver === self && car.vehicle !== vehicle)
            net.exit(car.info.id, this.pose(car.vehicle));
      }
    };
    net.signedIn = async () => !!(await api.me());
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
    net.onNotice = (text) => this.hud.toast(text);
    net.onHeld = (cash, reason) => {
      if (cash > this.crewHeld)
        this.hud.toast(`${reason} · lose the police to collect ${dollars(cash)}`);
      this.crewHeld = cash;
    };
    net.onReward = (cash, xp, reason) => {
      this.cash = Math.max(0, this.cash + cash);
      if (xp) this.awardXP(xp);
      this.hud.toast(`${cash >= 0 ? '+' : ''}${dollars(cash)} · ${reason}`);
      if (cash > 0) this.audio.cash();
      this.progressed();
    };
    // Saves are quiet: the pause menu says when the last one was.
    net.onSaved = (at) => {
      const time = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      element('save-status').textContent = `Online · progress saved to your account at ${time}.`;
    };
    net.onCoopResult = (title, passed, detail) => {
      const team = net.crew?.team;
      const next = nextUp(net);
      this.missionCard.outcome({
        title,
        icon: missionIcon(net.missions.find((m) => m.title === title)?.id ?? ''),
        passed,
        detail,
        team: team && passed && team.chain > 1 ? `${team.name}: ${team.chain} in a row` : '',
        next: next ? `Next up: ${next.title}, ${next.place}` : '',
      });
      if (passed) this.audio.fanfare();
      else this.audio.defeat();
    };
  }
  private awaitWelcome: () => Promise<boolean> = () => Promise.resolve(false);
  /**
   * Voice chat mode from the pause menu. Everyone online hears their crew and players
   * nearby; talking asks for the microphone the first time.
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
        'Microphone unavailable or blocked · You can still hear your crew and players nearby. Allow the microphone in the browser to talk.',
      );
      return;
    }
    select.value = mode;
    this.net.send({ type: 'voice', enabled: mode !== 'off' });
    this.hud.toast(
      mode === 'off'
        ? 'Voice chat off'
        : mode === 'listen'
          ? 'Hearing your crew and players nearby · Hold V to talk'
          : mode === 'push'
            ? 'Voice chat on · Hold V to talk to your crew and players nearby'
            : 'Open microphone · Your crew and players nearby can hear you',
    );
  }
  private upgradingVoice = false;
  /** Start, cycle or stop an emote. Returns false for unknown names. */
  private playEmote(name?: string) {
    if (this.vehicle || this.riding || this.climb.active || this.character.vitals.dead)
      return false;
    if (this.boarding.active || this.character.tumble) return false;
    if (name === undefined) {
      const index = this.character.emote ? EMOTE_ORDER.indexOf(this.character.emote) + 1 : 0;
      this.character.emote = EMOTE_ORDER[index] ?? null;
    } else if (isEmote(name)) this.character.emote = this.character.emote === name ? null : name;
    else return false;
    this.hud.toast(this.character.emote ? `Emote · ${this.character.emote}` : 'Emote stopped');
    return true;
  }
  /** What is saved: money, experience, missions, records, weapons and clothes. */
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
      outfits: [...this.save.data.outfits],
    };
  }
  /** Progress changed: solo it is saved on this device now, online the autosave sends it soon. */
  private progressed() {
    if (this.session) this.autosave.urgent = true;
    else this.saveSolo();
  }
  /**
   * Online, progress saves itself: within a second of anything important (money, missions,
   * purchases), at most every 10 s for the rest (rounds fired, experience), and once a
   * minute for the distance driven. `force` sends whatever has changed at once, as when
   * leaving the world.
   */
  private autosaveTick(force = false) {
    const save = this.autosave;
    // Timed by the clock on the wall, not the game's: slow frames (each counts at most
    // 0.1 s of game time) must not hold a save back.
    const now = performance.now() / 1000;
    if (!force && now < save.check) return;
    save.check = now + 1;
    if (!this.session || !this.started || !this.net.online) return;
    const progress = this.progressSnapshot();
    const outfit = this.character.appearance.outfit;
    const key = JSON.stringify({ ...progress, distance: 0, outfit });
    const changed = key !== save.sent;
    const driven = progress.distance !== save.distance;
    const due = force
      ? changed || driven
      : changed
        ? save.urgent || now - save.at >= 10
        : driven && now - save.at >= 60;
    if (!due) return;
    this.net.send({ type: 'save', progress, outfit });
    Object.assign(save, { sent: key, at: now, urgent: false, distance: progress.distance });
  }
  // ----- clothes: the shops' rails -----
  private openRack(name: string, venue: string) {
    this.input.releaseMouse();
    this.input.clear();
    this.character.aiming = false;
    this.rack.show(name, venue);
  }
  /** A change of clothes: saved straight away. */
  private keepLook(what: string) {
    this.progressed();
    this.hud.toast(what);
  }
  private wearOutfit(id: string) {
    const outfit = outfitById(id);
    if (!outfit || !canWear(id, this.save.data.outfits)) return;
    this.character.setAppearance({ ...this.character.appearance, outfit: id });
    this.rack.render();
    this.keepLook(`Wearing the ${outfit.name}`);
  }
  private buyOutfit(id: string) {
    const outfit = outfitById(id);
    const price = outfitPrice(id);
    if (!outfit || !price || this.save.data.outfits.includes(id)) return;
    if (!this.spend(price)) {
      this.hud.toast(`The ${outfit.name} costs ${dollars(price)} · You have ${dollars(this.cash)}`);
      return;
    }
    this.save.data.outfits.push(id);
    this.character.setAppearance({ ...this.character.appearance, outfit: id });
    this.audio.cash();
    this.rack.bought();
    this.keepLook(`${outfit.name} bought · it's yours to wear at any clothes shop`);
  }
  /** Online players start on foot on Ocean Drive, beside the car parked there. */
  private spawnAtStart() {
    this.starter.controlled = false;
    this.starter.parked = true;
    this.starter.stop();
    this.vehicle = null;
    const { x, z } = this.net.arrival ?? { x: SPAWN.x - 3, z: SPAWN.z };
    this.character.position.set(x, this.city.groundAt(x, z, 1) + 0.3, z);
    this.character.angle = SPAWN.angle;
    this.character.mesh.rotation.set(0, SPAWN.angle, 0);
    this.character.mesh.visible = true;
    this.character.speed = this.character.verticalSpeed = 0;
    this.character.grounded = true;
    this.camera.angle = SPAWN.angle;
    this.input.orbit = 0;
    this.camera.snap();
  }
  /** Load models and textures; `report` hears how far along it is (0..1) and what is next. */
  async initialize(report: (step: LoadingStep, fraction: number) => void = () => undefined) {
    report('models', 0);
    report('surfaces', 0);
    await Promise.all([
      this.referenceAssets.load((_message, fraction) => report('models', fraction ?? 0)),
      this.worldAssets.load((done, total) => report('surfaces', total ? done / total : 1)),
      ANIMALS.load(`${import.meta.env?.BASE_URL ?? '/'}assets/`),
    ]);
    ANIMALS.prepare();
    report('models', 1);
    report('surfaces', 1);
    report('dressing', 0);
    await painted();
    this.city.dress(this.worldAssets);
    this.character.useReference(this.referenceAssets, this.save.data.appearance);
    this.crowd.useReference(this.referenceAssets, CROWD_LIMIT[this.graphics.quality]);
    this.agents.useReference(this.referenceAssets);
    this.roadDrivers.useReference(this.referenceAssets);
    this.pickups.useReference(this.referenceAssets);
    this.net.useReference(this.referenceAssets);
    this.lab?.useReference(this.referenceAssets);
    this.boutique.useReference(this.referenceAssets);
    this.armoury.useReference(this.referenceAssets);
    if (this.city.fair) {
      this.city.fair.wall = this.photoWall(this.city.fair);
      this.city.fair.useReference(this.referenceAssets);
    }
    this.showroom = new Showroom(this.referenceAssets, this.graphics.scene.environment);
    this.showroom.handle(element('shop-stage'));
    this.showroom.handle(element('rack-stage'));
    this.race.useReference(this.referenceAssets);
    report('dressing', 0.35);
    await painted();
    buildMedievalVillages(this.city, this.referenceAssets);
    this.homes.useDoors(dressScenery(this.city, this.referenceAssets.scenery));
    this.city.wilds = new WildPlants(
      this.graphics.scene,
      this.city.wildPieces,
      this.referenceAssets.scenery,
      this.city.materials.rock.normalMap,
    );
    this.city.wilds.show(this.character.position);
    report('dressing', 0.75);
    await painted();
    this.monsters.populate(this.referenceAssets);
    for (const car of this.vehicles) {
      car.horse?.dress();
      this.referenceAssets.dressVehicle(car);
    }
    if (this.choosesLook)
      this.appearancePicker = new AppearancePicker(
        this.referenceAssets,
        this.character.appearance,
        this.graphics.scene.environment,
        (appearance) => this.character.setAppearance(appearance),
      );
    this.assetsReady = true;
    element<HTMLButtonElement>('play-button').disabled = false;
    this.camera.update(0, this.vehicle, this.character, this.input, this.city, true, this.starter);
    this.city.updateVisibility(this.position);
    report('dressing', 1);
    report('light', 0);
    await painted();
    // Shaders and textures are prepared now, while loading, rather than mid-game the
    // first time each thing comes into view (which shows as a hitch).
    this.referenceAssets.clothes.warm(this.graphics.renderer);
    preparePlainLooks(this.referenceAssets);
    this.city.fair?.prepare(this.referenceAssets);
    const hide = this.crowd.reference?.revealForWarmup();
    const dry = this.blood.revealForWarmup();
    this.farCars.prepare(
      new Map<VehicleKind, THREE.Object3D>([
        ...this.referenceAssets.vehicles,
        ['motorcycle', sportBikeModel()],
      ]),
    );
    dressWrecks(this.city, this.farCars.bodies);
    this.farCars.bodies.clear();
    this.cullVehicles();
    const dismiss = this.rehearse();
    await this.graphics.prepare(this.effects.headlights);
    report('light', 0.7);
    await painted();
    hide?.();
    dry();
    this.graphics.drawAll(this.position);
    dismiss();
    report('light', 1);
    requestAnimationFrame((time) => this.frame(time));
  }
  /**
   * Whatever only a chase or a mission brings is built and drawn once while loading, and every
   * model's doors are cut, so the first cruiser, tank or strongbox does not stop the game. Returns
   * how to send them away again.
   */
  private rehearse() {
    const known = new Set<string>();
    for (const car of this.vehicles) {
      if (known.has(car.kind)) continue;
      known.add(car.kind);
      this.doors.prepare(car);
    }
    const { camera, scene } = this.graphics;
    const ahead = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const stand = { x: this.position.x + ahead.x * 25, z: this.position.z + ahead.z * 25 };
    const extras = POLICE_KINDS.filter((kind) => !known.has(kind)).map((kind) => {
      const car = new Vehicle(scene, -1, 0xffffff, stand, 0, kind);
      this.referenceAssets.dressVehicle(car);
      this.doors.prepare(car);
      return car;
    });
    // The army's tank wears a coat of its own.
    extras.push(new Vehicle(scene, -1, ARMY_GREEN, stand, 0, 'panzer'));
    const props = everyProp(this.referenceAssets);
    props.position.set(stand.x, this.city.groundAt(stand.x, stand.z, 1), stand.z);
    scene.add(props);
    return () => {
      for (const car of extras) car.mesh.removeFromParent();
      props.removeFromParent();
    };
  }
  /**
   * Whether PLAY goes through the character creator first: solo always, online only for a
   * new player. Online the look is chosen once and kept; clothes change at the shops.
   */
  get choosesLook() {
    return !this.session?.account.profile;
  }
  /** PLAY in the character creator. */
  start() {
    if (this.started || !this.assetsReady) return;
    if (this.session) {
      void this.joinFromCreator();
      return;
    }
    this.begin();
  }
  private async joinFromCreator() {
    const button = element<HTMLButtonElement>('play-button');
    const error = element('welcome-error');
    button.disabled = true;
    button.classList.add('is-loading');
    error.textContent = '';
    const failure = await this.join();
    button.disabled = false;
    button.classList.remove('is-loading');
    error.textContent = failure ?? '';
  }
  /**
   * Into the shared world. A new player's chosen look is kept first (from then on it is
   * fixed). Resolves with what went wrong, or null once in the world.
   */
  async join(world = this.world): Promise<string | null> {
    this.world = world;
    const session = this.session;
    if (!session || this.started || !this.assetsReady) return 'Bay City is not ready yet.';
    // Hear the crew and players nearby from the start, unless voice chat was turned off.
    if (this.save.data.voiceChat !== 'off') this.net.voice.listen();
    if (!session.account.profile)
      try {
        session.account = await api.profile(this.character.appearance);
      } catch (reason) {
        return reason instanceof ApiError ? reason.message : 'Could not save your look.';
      }
    const welcome = this.awaitWelcome();
    this.net.connect(world);
    if (!(await welcome)) {
      this.net.disconnect();
      return 'Could not join the world. Check your connection and try again.';
    }
    this.spawnAtStart();
    this.begin();
    this.social.show();
    if (element<HTMLInputElement>('passive-mode').checked)
      this.net.send({ type: 'passive', on: true });
    // The microphone is open unless they chose otherwise. The browser asks first, and
    // whoever says no still hears everyone.
    void this.setVoiceChat(this.save.data.voiceChat);
    this.hud.toast(
      `Welcome to Bay City, ${session.account.username ?? ''}. Your car is parked beside you · Gun shops are on the map.`,
    );
    return null;
  }
  private begin() {
    if (!this.session) this.save.write({ appearance: this.character.appearance });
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
    if (this.rack.open) {
      if (action === 'pause' || action === 'interact') this.rack.close();
      return;
    }
    if (this.social.panel && (action === 'pause' || action === 'players' || action === 'jobs')) {
      this.social.toggle(action === 'pause' ? this.social.panel : action);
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
      else if (!this.paused && this.fairDay.choosing) this.fairDay.dismiss();
      else this.togglePause();
      return;
    }
    if (this.briefing.active) {
      if (action === 'interact' && !this.paused) this.briefing.skip();
      return;
    }
    if (action === 'map') {
      if (!this.paused) this.openMap();
      return;
    }
    if (!this.started || this.paused || this.character.vitals.dead) return;
    if (action === 'photo') {
      this.fairDay.photograph();
      return;
    }
    if (action === 'dodge' && this.fairDay.dismiss()) return;
    if (action !== 'interact' && this.fairDay.action(action)) return;
    if (this.fairDay.peaceful && !this.vehicle && !this.riding && NO_FIGHTING.has(action)) {
      this.hud.toast('No fighting inside the walls of Lantern City.');
      return;
    }
    if (action === 'accept' && this.social.acceptInvite()) return;
    // A race is started from the driver's seat.
    if (
      action === 'accept' &&
      this.vehicle &&
      (this.session ? this.crewPlay.interact(true) : this.race.practice.start())
    )
      return;
    if (action === 'accept') return;
    if (action === 'emote') {
      if (!this.playEmote())
        this.hud.toast(
          this.climb.active ? 'Hands full · get down to emote.' : 'Step out of the car to emote.',
        );
      return;
    }
    // In the ring there is the sword and nothing else, and before the start not even that.
    if (this.duel.active) {
      const moves = ['jump', 'dodge', 'kick', 'style'];
      if (action === 'interact') this.duel.leave();
      if (this.duel.still ? action !== 'style' : !moves.includes(action)) return;
    }
    // A passenger only gets in and out and looks around; on a bike's pillion or aboard an
    // aircraft they can also pick a weapon and reload it.
    const pillion = !!this.riding?.open && (action.startsWith('weapon') || action === 'reload');
    if (
      this.riding &&
      !pillion &&
      action !== 'interact' &&
      action !== 'passenger' &&
      action !== 'camera'
    )
      return;
    if (action === 'interact') this.interact();
    else if (action === 'passenger') this.rideAlong();
    else if (action === 'camera') {
      this.camera.cycle();
      this.hud.toast(CAMERA_MODES[this.camera.mode]);
    } else if (action === 'horn' && !this.vehicle) {
      if (!this.riding && !this.boarding.active && !this.climb.active) this.whistle();
    } else if (action === 'horn' && this.vehicle?.horse) this.audio.neigh(2);
    else if (action === 'horn' && this.vehicle) {
      this.audio.horn();
      if (this.vehicle.emergencyLights.length) {
        this.vehicle.siren = !this.vehicle.siren;
        this.hud.toast(this.vehicle.siren ? 'Emergency lights on' : 'Emergency lights off');
      }
    } else if (action.startsWith('weapon') && !this.vehicle) {
      this.grapple.release();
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
    } else if (action === 'kick' && !this.vehicle && !this.riding) {
      if (this.grapple.active) this.grapple.shove();
      else if (!this.climb.active && !this.boarding.active) this.character.kick();
    } else if (action === 'grab') {
      const { arsenal } = this.character;
      if (this.vehicle || this.riding || this.climb.active || this.boarding.active) return;
      if (!meleeWeapon(arsenal.weapon)) return;
      if (arsenal.weapon.kind === 'sword')
        return this.hud.toast('Put the sword on your back first · B');
      this.grapple.press(this.input.throttle < 0);
    } else if (action === 'sling') {
      if (this.vehicle || this.riding || this.boarding.active || this.grapple.active) return;
      const moved = this.character.sling();
      if (moved) this.audio.sheathe(moved === 'hand');
      else if (this.character.back === null && !this.character.melee.busy)
        this.hud.toast('Nothing to put on your back · take out a sword or a bow first');
    } else if (action === 'style' && (this.vehicle ?? this.nearby)?.horse && !this.riding) {
      this.stable.buy((this.vehicle ?? this.nearby)!, this.elapsed, this.cash, (text) =>
        this.hud.toast(text),
      );
    } else if (action === 'style' && this.vehicle) {
      if (this.vehicle.kind !== 'taxi') return;
      if (this.net.coop) return this.hud.toast('Finish the job with your crew first');
      this.taxi.toggle(this.vehicle);
    } else if (action === 'style' && !this.vehicle && !this.riding) {
      const { melee, arsenal } = this.character;
      if (arsenal.weapon.kind !== 'sword') return;
      melee.style = (melee.style + 1) % STYLES.length;
      const style = STYLES[melee.style]!;
      this.audio.swing();
      this.hud.toast(`${style.name} style · ${style.about}`);
    } else if (action === 'reload' && this.race.recover()) return;
    else if (action === 'reload' && !this.vehicle) this.character.arsenal.reload();
    else if (action === 'jump' && !this.vehicle) this.jump();
    else if (
      action === 'dodge' &&
      !this.vehicle &&
      !this.riding &&
      !this.climb.active &&
      !this.boarding.active
    ) {
      if (this.character.dodge(this.input, this.camera.angle + this.input.orbit)) this.audio.roll();
    }
  }
  /** The trigger was already down last frame. */
  private gripped = false;
  private readonly bowHand = new THREE.Vector3();
  /** The bow in hand: drawn while the button is held, loosed when it is let go. */
  private archery(dt: number, trigger: boolean) {
    const { character, combat } = this;
    const before = character.draw;
    const drawn = character.drawBow(dt, trigger);
    if (!before && character.draw) this.audio.bowDraw();
    const { arsenal } = character;
    const room = arsenal.room(BOW);
    const back = room ? combat.gatherArrows(character.position, room) : 0;
    if (back) {
      arsenal.addAmmo(BOW, back);
      this.audio.pickup(false);
      this.progressed();
    }
    if (drawn === null) return;
    const context = { crowd: this.crowd, city: this.city, monsters: this.monsters };
    const from = this.bowHand.set(
      character.position.x - Math.sin(character.angle) * 0.35,
      character.position.y + 1.22,
      character.position.z - Math.cos(character.angle) * 0.35,
    );
    const way = combat.bowLine(from, this.graphics.camera, drawn, context);
    // Half drawn, it does half the harm.
    combat.loose(from, way, drawn, arsenal.weapon.damage * (0.3 + 0.7 * drawn), true, context);
    this.audio.bowstring();
    this.camera.shake(0.08);
    // No bang: nobody hears it but whoever it hits.
    this.lastShot = this.elapsed;
    this.progressed();
  }
  private wound = 0;
  /** The bar for a held blow, and the sound of winding it up. */
  private windUp() {
    const { charge, perfect } = this.character.melee;
    this.hud.charge(charge, perfect);
    const stage = charge === null ? 0 : perfect ? 2 : charge > CHARGE.perfect[1] ? 3 : 1;
    if (stage === this.wound) return;
    if (stage === 1) this.audio.windUp(CHARGE.perfect[0]);
    if (stage === 2) this.audio.ready();
    this.wound = stage;
  }
  /** The player's blow swinging through and landing, at its moment in the animation. */
  private melee() {
    const character = this.character,
      move = character.meleeMove;
    const events = character.meleeEvents;
    if (!move || !events) return;
    const weapon = character.arsenal.weapon;
    if (events & WHOOSH) {
      if (move.bare) this.audio.swing(!!move.heavy);
      else if (move.heavy) this.audio.swing(true);
      else this.audio.attack(weapon);
    }
    // What happens to somebody held is up to Grapple.
    if (!(events & STRIKE) || !move.damage || HOLDS.has(move.name)) return;
    const sword = weapon.kind === 'sword' && !move.bare;
    const { critical } = character.melee;
    this.wounds.cause = sword ? 'blade' : 'fist';
    const hits = this.combat.strike(
      character,
      move,
      character.melee.power,
      this.crowd,
      this.city,
      this.monsters,
    );
    this.wounds.cause = 'bullet';
    if (!hits) return;
    this.audio.blow(sword, critical ? 1.5 : move.heavy ? 1 : 0.6);
    this.combat.critical = critical;
    // The blow bites: a beat of stillness and a jolt, more for a heavy one.
    character.melee.hitStop = critical ? 0.19 : move.heavy ? 0.11 : sword ? 0.075 : 0.05;
    this.camera.shake(critical ? 0.75 : move.heavy ? 0.5 : sword ? 0.3 : 0.2);
    this.camera.punch(critical ? 11 : move.heavy ? 5 : 2);
    if (!critical) return;
    this.audio.critical();
    this.hud.flourish('CRITICAL');
    const at = character.position;
    this.spot.set(
      at.x - Math.sin(character.angle) * 1.3,
      at.y + 1,
      at.z - Math.cos(character.angle) * 1.3,
    );
    this.combat.effects.sparks(this.spot, 0, 0, 16, 6);
  }
  /** The controls with nobody at them, for when the player has to stand still. */
  private readonly idle: Input = Object.create(this.input, {
    throttle: { value: 0 },
    steer: { value: 0 },
    boost: { value: false },
    aiming: { value: false },
    firing: { value: false },
    has: { value: () => false },
  }) as Input;
  /** Space: jump, leap at a trunk in front to catch hold of it, or push off a tree. */
  private jump() {
    // Half out of the car already: they jump clear.
    if (this.boarding.leaving) this.boarding.finish();
    if (this.boarding.active || this.character.tumble || this.grapple.active) return;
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
    if (event === 'off' && this.climbedTo) {
      this.hud.toast(this.climbedTo);
      this.climbedTo = null;
    }
    if (event === 'slip') this.hud.toast('Your grip gave out');
    else if (event === 'thin') this.hud.toast('Too thin to hold you · no higher from here');
    else if (event === 'top') this.hud.toast('As high as the palm goes');
  }
  /** What to say on climbing off the top of the ladder held. */
  private climbedTo: string | null = null;
  private readonly ladderPoint = new THREE.Vector3();
  /**
   * The ladder a player on foot can take hold of: its foot, from the ground beside it, or
   * its top, from the roof or landing it lets out on.
   */
  private ladderSpot(): { ladder: Ladder; fromTop: boolean } | null {
    const c = this.character;
    if (this.vehicle || this.riding || this.climb.active || !c.grounded || c.vitals.dead)
      return null;
    const feet = c.position.y - 0.3;
    let best: { ladder: Ladder; fromTop: boolean } | null = null,
      nearest = LADDER_REACH;
    for (const ladder of this.city.ladders ?? []) {
      if (Math.abs(ladder.x - c.position.x) > 4 || Math.abs(ladder.z - c.position.z) > 4) continue;
      if (Math.abs(feet - ladder.bottom) < 0.7) {
        const foot = onLadder(ladder, ladder.bottom, this.ladderPoint);
        const d = Math.hypot(foot.x - c.position.x, foot.z - c.position.z);
        if (d < nearest) {
          nearest = d;
          best = { ladder, fromTop: false };
        }
      }
      if (Math.abs(feet - ladder.exit.y) < 0.7) {
        const d = Math.hypot(ladder.exit.x - c.position.x, ladder.exit.z - c.position.z);
        if (d < nearest) {
          nearest = d;
          best = { ladder, fromTop: true };
        }
      }
    }
    return best;
  }
  /** The stairs to a roof: a door at street level or on the roof itself. */
  private liftSpot(): { lift: Lift; up: boolean } | null {
    const c = this.character;
    if (this.vehicle || this.riding || this.climb.active || !c.grounded || c.vitals.dead)
      return null;
    const feet = c.position.y - 0.3;
    for (const lift of this.city.lifts ?? []) {
      for (const [end, up] of [
        [lift.bottom, true],
        [lift.top, false],
      ] as const)
        if (
          Math.abs(feet - end.y) < 1 &&
          Math.hypot(end.x - c.position.x, end.z - c.position.z) < 1.6
        )
          return { lift, up };
    }
    return null;
  }
  private startLadder(spot: { ladder: Ladder; fromTop: boolean }) {
    const { ladder, fromTop } = spot;
    this.climb.grabLadder(this.character, ladder, fromTop);
    this.climbedTo = fromTop
      ? null
      : ladder.name === 'fire escape ladder'
        ? 'On the fire escape · take the stairs up to the roof ladder'
        : 'On the roof';
    if (fromTop) this.hud.toast(`Down the ${ladder.name}`);
    this.input.clear();
  }
  /** Through the stair door: up to the roof, or back down to the street. */
  private takeStairs(spot: { lift: Lift; up: boolean }) {
    const end = spot.up ? spot.lift.top : spot.lift.bottom;
    const c = this.character;
    c.position.set(end.x, end.y + 0.3, end.z);
    c.speed = c.verticalSpeed = 0;
    c.drift.set(0, 0, 0);
    c.angle = end.angle;
    c.mesh.rotation.set(0, end.angle, 0);
    c.grounded = true;
    this.camera.angle = end.angle;
    this.input.orbit = 0;
    this.camera.snap();
    this.audio.checkpoint();
    const { name } = spot.lift;
    const way = spot.up ? 'Up' : 'Down';
    this.hud.toast(
      name === 'control tower'
        ? `${way} in the lift`
        : spot.lift.prompts
          ? `${way} the stairs`
          : `${way} the stairs to the ${spot.up ? 'roof' : 'street'}`,
    );
    this.input.clear();
  }
  private ladderPrompt(): Prompt | null {
    const lift = this.liftSpot();
    if (lift)
      return {
        key: 'E',
        text: lift.lift.prompts
          ? lift.up
            ? lift.lift.prompts.up
            : lift.lift.prompts.down
          : lift.up
            ? 'Take the stairs up to the roof'
            : 'Take the stairs down to the street',
      };
    const spot = this.ladderSpot();
    if (!spot) return null;
    return {
      key: 'E',
      text: spot.fromTop
        ? `Climb down the ${spot.ladder.name}`
        : `Climb the ${spot.ladder.name}${spot.ladder.caged ? ' · caged, all the way up' : ''}`,
    };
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
    else this.autosaveTick(true);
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
      hour: this.hour,
      appearance: this.character.appearance,
      ...this.character.arsenal.loadout(),
      outfits: [...this.save.data.outfits],
    });
  }
  /** The game hour now: the world's online, this game's own solo. */
  get clockHour() {
    return this.session ? this.net.hour : this.hour;
  }
  /**
   * Show a time of day: the sky and the city's lights, the clock on the radar and the time
   * in Settings. The sky changes slowly, so it is relit every couple of game minutes.
   */
  private showTime(hour: number, force = false) {
    // A crew that cut the city's power has it dark, whatever the hour, and no window lit.
    const dark = !!this.net.coop?.dark;
    const light = daylight(dark ? 0 : hour);
    if (
      force ||
      dark !== this.lit.dark ||
      Math.abs(hour - this.lit.hour) > 0.02 ||
      light.phase !== this.lit.phase
    ) {
      this.graphics.setDaylight(light);
      this.city.setPower(!dark);
      this.city.setNight(dark ? 0 : light.night);
      this.lit = { hour, phase: light.phase, dark };
      const select = element<HTMLSelectElement>('time-setting');
      if (document.activeElement !== select) select.value = light.phase;
    }
    const clock = element('clock');
    const text = clockText(hour);
    if (clock.textContent === text) return;
    clock.textContent = text;
    clock.classList.toggle('night', light.phase === 'night');
  }
  /** A time of day picked in Settings: solo the clock jumps there; online it is everyone's. */
  private chooseAtmosphere(atmosphere: Atmosphere) {
    if (this.session) {
      element<HTMLSelectElement>('time-setting').value = daylight(this.net.hour).phase;
      this.hud.toast("Online the time is everyone's · The clock runs on its own");
      return;
    }
    this.hour = PHASE_HOURS[atmosphere];
    this.save.write({ hour: this.hour });
    this.showTime(this.hour, true);
  }
  private findNearby() {
    this.nearby = null;
    if (this.vehicle || this.climb.active || this.boarding.active) return;
    let distance = 5.5;
    if (this.riding || this.character.tumble) return;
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
    // Its doors are cut loose before a hand is on the handle.
    if (this.nearby && this.nearby !== this.prepared && this.assetsReady) {
      this.prepared = this.nearby;
      this.doors.prepare(this.nearby);
    }
  }
  private prepared: Vehicle | null = null;
  addVehicle(vehicle: Vehicle) {
    if (this.assetsReady) this.referenceAssets.dressVehicle(vehicle);
    if (!this.vehicles.includes(vehicle)) this.vehicles.push(vehicle);
  }
  removeVehicle(vehicle: Vehicle) {
    if (vehicle === this.vehicle) return;
    if (vehicle === this.boarding.car) this.cancelBoarding();
    this.coasting.retake(vehicle);
    const index = this.vehicles.indexOf(vehicle);
    this.stable.release(vehicle);
    if (index >= 0) this.vehicles.splice(index, 1);
    vehicle.mesh.removeFromParent();
  }
  /** Voice for an agent: their body and a stable seed. */
  speaker(agent: Agent, urgent = false): Speaker {
    return {
      name: agent.name.toUpperCase(),
      voice: { body: agent.appearance.body, seed: (agent.id * 0.6180339) % 1, urgent },
      away: () => (agent.mode === 'dead' ? null : agent.position.distanceTo(this.focus)),
    };
  }
  /** Someone on the street says one of these, cutting in on whoever is talking or not. */
  private streetLine(
    index: number,
    lines: readonly string[],
    urgent: boolean,
    cutIn: boolean,
    volume = 1,
  ) {
    const speaker = this.walkerSpeaker(index, urgent);
    this.dialogue[cutIn ? 'interrupt' : 'say'](speaker, pickFor(lines, speaker.voice), volume);
  }
  /** A mission, or its next part, begins. */
  private stageCard(coop: CoopState, begun: boolean) {
    this.audio.brief(begun);
    if (begun)
      this.missionCard.begin(
        coop.title,
        missionIcon(coop.id),
        // They have gathered to hear it: the card says what comes next.
        (!coop.phase && coop.phases[1]) || coop.objective,
        this.net.crew?.team?.name.toUpperCase() ?? 'CREW MISSION',
      );
  }
  /** Standing still for now: before a bout, or listening to a mission being given out. */
  private get held() {
    return this.duel.still || this.briefing.active;
  }
  private walkerSpeaker(index: number, urgent = false): Speaker {
    const { body } = crowdAppearance(index);
    return {
      name: NAMES[index % NAMES.length],
      voice: { body, cast: body.toUpperCase(), seed: (index * 0.38196) % 1, urgent },
      away: () => {
        const walker = this.crowd.walkers[index];
        return !walker || walker.health <= 0 || walker.away ? null : distance2D(walker, this.focus);
      },
    };
  }
  earn(amount: number, reason: string) {
    if (amount <= 0) return;
    this.cash += amount;
    this.progressed();
    this.hud.toast(`+${dollars(amount)} · ${reason}`);
    this.audio.cash();
  }
  spend(amount: number) {
    if (this.cash < amount) return false;
    this.cash -= amount;
    this.progressed();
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
  /** A gun alone (empty), or as a kit with two magazines at half price. */
  private buyWeapon(slot: number, kit: boolean) {
    const weapon = WEAPONS[slot];
    const arsenal = this.character.arsenal;
    if (!weapon?.price || arsenal.owned.has(slot)) return;
    const cost = kit ? kitPrice(slot) : weapon.price;
    if (!cost) return;
    if (!this.spend(cost)) {
      this.hud.toast(
        `${kit ? `The ${weapon.name} kit` : weapon.name} costs ${dollars(cost)} · You have ${dollars(this.cash)}`,
      );
      return;
    }
    arsenal.buy(slot);
    const rounds = kit ? arsenal.addAmmo(slot, packRounds(slot, 2)) : 0;
    if (kit) this.audio.loaded();
    this.character.equip(slot);
    this.audio.cash();
    this.hud.toast(
      !weapon.magazinePrice
        ? `${weapon.name} bought`
        : rounds
          ? `${weapon.name} bought with ${rounds} rounds · loaded and ready`
          : `${weapon.name} bought · it's empty · buy a magazine here`,
    );
    this.progressed();
    this.shop.render(arsenal);
  }
  /** One or two magazines for a gun this player owns (only what they can carry is sold). */
  private buyAmmo(slot: number, magazines: AmmoPack) {
    const weapon = WEAPONS[slot];
    const arsenal = this.character.arsenal;
    if (!weapon) return;
    const sale = packSale(arsenal, slot, magazines);
    if (!sale.rounds) return;
    if (!this.spend(sale.price)) {
      this.hud.toast(
        `${sale.rounds} rounds cost ${dollars(sale.price)} · You have ${dollars(this.cash)}`,
      );
      return;
    }
    arsenal.addAmmo(slot, sale.rounds);
    this.audio.cash();
    this.hud.toast(`+${sale.rounds} rounds for the ${weapon.name}`);
    this.progressed();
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
    this.wanted.report(killed ? 3 : 2);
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
    if (this.police.sees(target) || this.airPolice.sees(target)) return true;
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
    if (this.character.vitals.dead || this.boarding.active || this.character.tumble) return;
    if (this.riding) {
      this.leaveRide();
      return;
    }
    if (this.climb.active) {
      this.climb.interact(this.character);
      this.input.clear();
      return;
    }
    if (!this.vehicle && this.crewPlay.interact()) return;
    if (this.duel.interact() || this.hunt.interact() || this.pearl.interact()) return;
    if (!this.vehicle && this.fairDay.interact()) {
      if (this.fairDay.busy) this.input.clear();
      return;
    }
    if (
      !this.vehicle &&
      this.homes.interact(this.character.position, this.elapsed, this.cash, (text) =>
        this.hud.toast(text),
      )
    )
      return;
    if (!this.vehicle && this.wildBed()) {
      this.rest();
      return;
    }
    const context = this.heistContext();
    if (
      !this.vehicle &&
      this.heists.interact(
        context,
        () => this.rest(),
        () => {
          this.character.vitals.armor = 100;
          this.hud.toast('Body armor on');
          this.audio.cash();
        },
        () => {
          const vitals = this.character.vitals;
          vitals.stamina = 100;
          vitals.exhausted = false;
          this.hud.toast('A hot slice · full of energy');
          this.audio.cash();
        },
        (venue) =>
          venue.kind === 'clothes'
            ? this.openRack(venue.name, venue.id)
            : this.browse(venue.id, venue.name),
      )
    )
      return;
    if (!this.vehicle && this.lab?.near(this.character.position)) {
      this.lab.talk(this.labContext());
      return;
    }
    if (this.vehicle) this.getOut(this.vehicle);
    else {
      this.findNearby();
      // Stairs and ladders right here come before anything a few steps away.
      const stairs = this.liftSpot();
      if (stairs) {
        this.takeStairs(stairs);
        return;
      }
      const ladder = this.ladderSpot();
      if (ladder) {
        this.startLadder(ladder);
        return;
      }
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
      const pet = this.wildlife.pet(this.character.position);
      if (pet) {
        this.wildlife.stroke(pet);
        if (pet.kind === 'cat') this.audio.purr();
        else this.audio.bark(2);
        this.input.clear();
        return;
      }
      if (!this.nearby) {
        if (this.prompt?.key !== 'E') this.hud.toast('Walk closer to a stopped car, then press E.');
        return;
      }
      this.board(this.nearby);
    }
    this.input.clear();
    this.character.aiming = false;
    this.findNearby();
  }
  /** A car of this game's own that is no longer shared goes back where it came from. */
  private returnCar(car: Vehicle) {
    if (car.armor) this.tankDown(car);
    else if (car === this.starter) car.teleport(SPAWN, SPAWN.angle);
    else if (!this.kerbCars.restore(car)) this.traffic.restore(car);
  }
  /** The street car's id that every player's city shares, if it is one. */
  private sourceOf(car: Vehicle) {
    if (car === this.starter || this.traffic.vehicles.includes(car)) return car.id;
    return this.kerbCars.idOf(car);
  }
  private pose(car: Vehicle): CarPose {
    const { x, y, z } = car.position;
    const air = car.air?.grounded === false ? { air: car.air.attitude() } : {};
    return { x, y, z, angle: car.angle, ...air };
  }
  /** The driver about to be dragged out of the car being boarded, while still in it. */
  private victim: Vehicle | null = null;
  /**
   * Go to a car and get in: round to the door, open it, throw out whoever is driving. The
   * car waits, for everyone: online it is shared from the start.
   */
  private board(car: Vehicle) {
    if (this.wheelTaken(car)) return;
    if (!this.stable.mayRide(car)) {
      this.hud.toast(
        `${car.name} is ${this.stable.prompt(car, this.elapsed)} · it will not have you`,
      );
      return;
    }
    this.stable.release(car);
    const patrol = this.traffic.patrols.includes(car);
    const driven = !car.parked && !car.netId && this.traffic.drivers.some((d) => d.vehicle === car);
    if (this.net.online && !car.netId) this.net.claim(car, null, this.sourceOf(car));
    this.coasting.retake(car);
    car.controlled = true;
    car.stop();
    this.victim = driven ? car : null;
    this.character.emote = null;
    this.doorView = this.input.orbit;
    this.viewBack = null;
    this.boarding.enter({
      car,
      side: -1,
      evict: driven ? (from, to) => this.dragOut(car, from, to) : null,
      done: () => this.takeWheel(car, patrol),
    });
    this.nearby = null;
  }
  /** Another player is driving this one. */
  private wheelTaken(car: Vehicle) {
    const shared = this.net.online ? this.net.carOf(car) : null;
    if (!shared?.info.driver || shared.info.driver === this.net.self?.id) return false;
    this.hud.toast(`${this.net.occupants(shared).driver} is driving · Press Q to ride along`);
    return true;
  }
  private dragOut(car: Vehicle, from: THREE.Vector3, to: THREE.Vector3) {
    this.victim = null;
    const index = this.crowd.driverOf(car.id);
    if (index < 0 || !this.crowd.eject(index, from, to, car.angle)) return;
    this.streetLine(index, LINES.jacked, true, true, 1);
    this.streetCrime(0);
  }
  /** Stop getting in or out: shot down, knocked over, or beaten to it. */
  private cancelBoarding() {
    const car = this.boarding.car;
    if (!car) return;
    const entering = !this.boarding.leaving;
    this.boarding.cancel();
    if (entering && this.boarding.side < 0) {
      car.controlled = false;
      // Solo, a driver nobody has thrown out yet drives on.
      car.parked = !this.victim || !!car.netId;
    }
    this.victim = null;
  }
  /** Behind the wheel. Online everyone sees where the car goes from here. */
  private takeWheel(car: Vehicle, patrol: boolean) {
    if (this.wheelTaken(car)) {
      car.controlled = false;
      this.stepOut(car, -1);
      return;
    }
    const shared = this.net.online ? this.net.carOf(car) : null;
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
    this.stopping = false;
    this.camera.angle += this.input.orbit;
    this.input.orbit = 0;
    this.camera.glide();
    const riders = shared?.info.passengers.length ?? 0;
    if (car.horse) {
      this.audio.snort();
      this.hud.toast(
        `${car.name} · W on, Shift to gallop, Space to jump, S to pull up${this.net.online ? ' · room for one behind you' : ''}`,
      );
      return;
    }
    this.hud.toast(
      riders
        ? `${car.name} · ${riders} riding with you`
        : this.net.online
          ? `${car.name} · The keys are yours · Friends can ride along with Q`
          : `${car.name} · The keys are yours.`,
    );
    if (car.armor)
      this.hud.toast('The gun follows your view · Left click fires · Right click zooms');
    if (car.kind === 'plane')
      this.hud.toast(
        'W S throttle · A D steer and bank · Space nose up · Shift nose down · take off past 120 km/h',
      );
    if (car.kind === 'helicopter')
      this.hud.toast(
        'Space climbs · Shift descends · W S tilt · A D turn · ← → slide · let go to hover',
      );
    // Taking a cruiser off its patrol, or in front of officers, is a crime.
    if (
      isPolice(car.kind) &&
      (patrol ||
        this.police.officers.some(
          (o) => o.mode !== 'dead' && o.position.distanceTo(this.character.position) < 40,
        ))
    )
      this.wanted.report(2);
  }
  /** When E was last pressed high up: jumping takes a second press, to be sure. */
  private daredevil = -Infinity;
  /** Out onto the ground, or, in the air, out of the door. */
  private leaveAircraft(air: Aircraft, step: () => void, jump: () => void) {
    if (air.grounded && Math.abs(this.vehicle?.speed ?? 0) > 2) this.stopping = true;
    else if (air.grounded) step();
    else if (air.height < 5 || this.elapsed - this.daredevil < 2.5) jump();
    else {
      this.daredevil = this.elapsed;
      this.hud.toast(`${Math.round(air.height)} m up · Press E again to jump out.`);
    }
  }
  /** It came down too hard: it blows up, and whoever is aboard with it. */
  private wreck(car: Vehicle) {
    const at = car.position.clone();
    at.y += 1.2;
    const aboard = car === this.vehicle || car === this.riding;
    if (car === this.vehicle) {
      if (car.netId && this.net.online) this.net.exit(car.netId, this.pose(car));
      this.vehicle = null;
      this.stopping = false;
      car.controlled = false;
    }
    if (aboard) this.thrownFromWreck(car);
    this.combat.blast(at, this.character, this.crowd, this.city, this.monsters);
    this.audio.explosion(distance2D(at, this.graphics.camera.position));
    this.camera.shake(0.9);
    if (car.netId && this.net.online) this.net.wreck(car);
    else this.returnCar(car);
  }
  private tankWarned = -Infinity;
  /** Burnt-out tanks: solid, in nobody's way for long, and what second they go at. */
  private readonly wrecks: { car: Vehicle; until: number }[] = [];
  /** A tank is finished: it burns where it stands. */
  private tankDown(car: Vehicle) {
    this.removeVehicle(car);
    if (this.wrecks.some((w) => w.car === car)) return;
    car.stop();
    car.controlled = false;
    car.parked = true;
    car.char();
    this.graphics.scene.add(car.mesh);
    this.wrecks.push({ car, until: this.elapsed + 45 });
    const at = car.position.clone();
    at.y += 1.6;
    this.combat.flash(at);
    this.audio.explosion(distance2D(at, this.graphics.camera.position));
    this.hud.toast('Tank destroyed');
  }
  private clearWrecks() {
    const next = this.wrecks[0];
    if (!next || this.elapsed < next.until) return;
    next.car.mesh.removeFromParent();
    this.wrecks.shift();
  }
  /** A tank's shell on its way, whoever fired it. */
  private launch(
    from: THREE.Vector3,
    way: THREE.Vector3,
    mine: boolean,
    live: boolean,
    power: number,
  ) {
    this.audio.cannon(from.distanceTo(this.graphics.camera.position));
    this.combat.effects.muzzle(from, way);
    this.combat.shell(from, way, {
      character: this.character,
      crowd: this.crowd,
      city: this.city,
      monsters: this.monsters,
      power,
      mine,
      live,
      body: (at, along, range) => this.inTheWay(at, along, range, mine),
    });
  }
  private readonly shellGap = new THREE.Vector3();
  /** How far along its way a shell meets a vehicle, or the player on foot. */
  private inTheWay(at: THREE.Vector3, along: THREE.Vector3, range: number, mine: boolean) {
    let nearest = range;
    const meet = (position: THREE.Vector3, up: number, reach: number) => {
      this.shellGap.copy(position).sub(at);
      this.shellGap.y += up;
      const t = this.shellGap.dot(along);
      if (t < 0 || t - reach > nearest) return;
      if (this.shellGap.lengthSq() - t * t < reach * reach)
        nearest = Math.max(0, Math.min(nearest, t - reach * 0.6));
    };
    for (const car of [
      ...this.vehicles,
      ...this.net.copCars,
      ...this.airPolice.crafts.map((c) => c.car),
    ])
      if (car.mesh.parent && !(mine && car === this.vehicle))
        meet(car.position, 1, car.armor ? 2 : car.air ? 1.9 : 1.3);
    if (!mine && !this.vehicle && !this.riding) meet(this.character.position, 0.8, 0.6);
    return nearest;
  }
  /** Aim the tank's gun at what the view is on, and fire it. */
  private tankGun(car: Vehicle) {
    const armor = car.armor;
    if (!armor) return;
    const { camera } = this.graphics;
    const at = this.combat.sight(camera, 20, 320, this.crowd, this.city, this.monsters);
    const way = at.sub(armor.pivot(this.muzzle));
    armor.aim(Math.atan2(-way.x, -way.z) - car.angle, Math.atan2(way.y, Math.hypot(way.x, way.z)));
    if (this.stopping || !this.input.firing || !armor.fire()) return;
    const from = new THREE.Vector3(),
      along = new THREE.Vector3();
    armor.muzzle(from, along);
    this.launch(from, along, true, true, 230);
    if (this.net.online) this.net.shell(from, along, false);
    this.camera.shake(0.55);
    this.lastShot = this.elapsed;
    this.heists.gunfire(from);
    this.city.fair?.crowd.scare(from);
    this.crowd.scare(car.position, 70);
    if (this.policeSee(120)) this.wanted.report(4);
  }
  /** Something blew up: the noise, the shove, and what it did to armor and aircraft. */
  private blasted(at: THREE.Vector3, mine: boolean, live: boolean) {
    const eye = this.graphics.camera.position;
    this.audio.explosion(at.distanceTo(eye));
    this.camera.shake(Math.max(0, 0.7 - at.distanceTo(eye) / 60));
    /** Meters from the blast to a vehicle's hull. */
    const gap = (car: Vehicle) => {
      const dx = at.x - car.position.x,
        dz = at.z - car.position.z;
      const cos = Math.cos(car.angle),
        sin = Math.sin(car.angle);
      const side = Math.max(0, Math.abs(dx * cos - dz * sin) - car.halfWidth),
        end = Math.max(0, Math.abs(dx * sin + dz * cos) - car.length / 2);
      return Math.hypot(side, end, Math.max(0, Math.abs(at.y - car.position.y - 1.2) - 1.2));
    };
    for (const car of [...this.vehicles]) {
      // Another player's tank is their own game's business.
      if (!car.armor || car.remote || gap(car) > 3.5) continue;
      const hurt = gap(car) < 1 ? 34 : 14;
      if (this.police.units.some((u) => u.car === car)) {
        if (mine && this.police.hurtTank(car, hurt)) this.tankDown(car);
      } else if (car === this.vehicle ? live : !this.net.online)
        if (car.armor.hurt(hurt)) this.wreck(car);
    }
    if (mine)
      for (const car of this.net.copCars)
        if (car.armor && gap(car) < 3.5)
          this.net.hitArmor(car.position.x, car.position.z, gap(car) < 1);
    if (mine) {
      this.wildlife.blast(at, 260, 7);
      const down = this.airPolice.blast(at, 230);
      if (down.length) this.hurtCraft(() => true);
    }
    const flying = this.vehicle?.air;
    if (flying && live && !mine && gap(this.vehicle!) < 5)
      flying.damage(gap(this.vehicle!) < 1.5 ? 65 : 30);
    // On foot, it throws them.
    const { character } = this;
    const near = character.position.distanceTo(at);
    if (live && near < 5 && !this.vehicle && !this.riding && !this.boarding.active)
      character.struck(
        10 * (1 - near / 7),
        (character.position.x - at.x) * 2,
        (character.position.z - at.z) * 2,
      );
  }
  private thrownFromWreck(car: Vehicle) {
    this.riding = null;
    const { character } = this;
    character.position.set(car.position.x, car.position.y + 0.3, car.position.z);
    character.mesh.visible = true;
    character.vitals.damage(999, 'explosion');
    this.camera.glide();
  }
  /** In the air on their own: how to open the parachute, or steer it. */
  private divePrompt(): { key: string; text: string } | null {
    const { dive } = this.character;
    if (!dive) return null;
    const { x, y, z } = this.character.position;
    const height = Math.max(0, Math.round(y - this.city.deckAt(x, z, y)));
    return dive.opening
      ? { key: 'S', text: `Slow down to land · ${height} m` }
      : { key: 'Space', text: `Open your parachute · ${height} m` };
  }
  /** Pulling up to get out. */
  private stopping = false;
  /** E behind the wheel: stop and climb out, or, too fast for that, jump. */
  private getOut(car: Vehicle) {
    if (car.air) {
      this.leaveAircraft(
        car.air,
        () => this.leaveDriverSeat(),
        () => this.jumpOut(car, -1),
      );
      return;
    }
    // On the grid the doors stay shut until the lights go green.
    if (this.race.waiting) return;
    const speed = Math.abs(car.speed);
    if (speed > JUMP_SPEED) this.jumpOut(car, -1);
    else if (speed > 1) this.stopping = true;
    else this.leaveDriverSeat();
  }
  /**
   * Out of a moving car: they roll over sideways, clear of it, and get up where they let
   * go. The car rolls on by itself; a passenger's car is still being driven.
   */
  private jumpOut(car: Vehicle, side: 1 | -1) {
    const speed = Math.abs(car.speed);
    if (car.netId && this.net.online) this.net.exit(car.netId, this.pose(car));
    if (side < 0) {
      this.vehicle = null;
      this.stopping = false;
      this.coasting.release(car);
    } else this.riding = null;
    this.doors.swing(car, side, true, 1.4);
    if (!car.open) this.audio.door(true);
    const character = this.character;
    const reach = car.halfWidth + 0.6;
    const cos = Math.cos(car.angle),
      sin = Math.sin(car.angle);
    character.position.set(
      car.position.x + side * cos * reach,
      car.position.y,
      car.position.z - side * sin * reach,
    );
    this.city.resolve(character.position, 0.4, 0, 0, car.position.y);
    const ground = this.city.groundAt(
      character.position.x,
      character.position.z,
      car.position.y + 0.4,
    );
    character.mesh.visible = true;
    if (car.air && car.position.y > ground + 2.5) {
      // Out into the air: it is a long way down.
      character.angle = car.angle;
      character.position.y = car.position.y + 0.3;
      character.grounded = false;
      character.verticalSpeed = car.verticalSpeed;
      character.drift.set(car.velocity.x, 0, car.velocity.y);
      this.camera.glide();
      this.input.clear();
      this.nearby = null;
      return;
    }
    character.position.y = ground + 0.3;
    // Away from the car and up again right here; only the car goes on down the road.
    character.bail(car.angle, side, speed);
    this.audio.impact('body');
    this.camera.glide();
    this.input.clear();
    this.nearby = null;
  }
  /** Out of the driver's seat; the car stays parked here for everyone. */
  private leaveDriverSeat(notify = true, atOnce = !notify) {
    const car = this.vehicle;
    if (!car) return;
    this.stopping = false;
    car.stop();
    car.controlled = false;
    car.parked = true;
    if (notify && car.netId && this.net.online) this.net.exit(car.netId, this.pose(car));
    this.vehicle = null;
    this.climbOut(car, -1, atOnce);
  }
  /** Open the door and get out, or (`atOnce`) simply stand beside the car. */
  private climbOut(car: Vehicle, side: 1 | -1, atOnce: boolean) {
    if (atOnce || this.character.vitals.dead) {
      this.stepOut(car, side);
      return;
    }
    this.character.mesh.visible = true;
    this.boarding.leave(car, side);
    this.camera.angle += this.input.orbit;
    this.input.orbit = this.doorView = 0;
    this.viewBack = this.camera.angle;
    this.camera.glide();
  }
  /** Q: ride along in the car nearby as a passenger, whoever drives it. */
  private rideAlong() {
    if (this.character.vitals.dead || this.boarding.active || this.character.tumble) return;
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
    if (car) this.stable.release(car);
    if (!car) {
      this.hud.toast('Walk up to a car or a horse, then press Q to ride along.');
      return;
    }
    if (this.carFull(car)) return;
    this.input.clear();
    this.character.aiming = false;
    this.character.emote = null;
    this.doorView = this.input.orbit;
    this.viewBack = null;
    this.boarding.enter({ car, side: 1, evict: null, done: () => this.takeSeat(car) });
    this.nearby = null;
  }
  private carFull(car: Vehicle) {
    const shared = this.net.carOf(car);
    const self = this.net.self?.id ?? '';
    if (
      !shared ||
      shared.info.passengers.includes(self) ||
      shared.info.passengers.length < passengerSeats(car.kind)
    )
      return false;
    this.hud.toast('No free seat in that one.');
    return true;
  }
  /** In the passenger seat, the door shut. */
  private takeSeat(car: Vehicle) {
    if (!this.net.online || this.carFull(car)) {
      this.stepOut(car, 1);
      return;
    }
    const shared = this.net.carOf(car);
    if (car.netId) this.net.enter(car.netId, 'passenger');
    else this.net.claim(car, 'passenger', this.sourceOf(car));
    this.riding = car;
    this.character.mesh.visible = false;
    this.character.speed = 0;
    this.character.emote = null;
    this.character.aiming = false;
    this.camera.angle += this.input.orbit;
    this.input.orbit = 0;
    this.camera.glide();
    this.input.clear();
    const driver = shared ? this.net.occupants(shared).driver : null;
    if (car.horse && !driver)
      this.hud.toast('Up behind the saddle · someone has to take the reins');
    else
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
    if (notify && !this.character.vitals.dead) {
      if (car.air && !car.air.grounded) {
        // Its height is only reckoned on its pilot's game.
        car.air.height =
          car.position.y - this.city.deckAt(car.position.x, car.position.z, car.position.y);
        this.leaveAircraft(
          car.air,
          () => undefined,
          () => this.jumpOut(car, 1),
        );
        return;
      }
      if (Math.abs(car.speed) > 2) {
        this.jumpOut(car, 1);
        return;
      }
    }
    this.riding = null;
    if (notify && car.netId && this.net.online) this.net.exit(car.netId, this.pose(car));
    this.climbOut(car, 1, !notify);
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
  private petPrompt() {
    if (this.vehicle || this.riding || this.boarding.active) return null;
    const pet = this.wildlife.pet(this.character.position);
    return pet ? { key: 'E', text: `Stroke the ${pet.kind}` } : null;
  }
  private horsePrompt(horse: Vehicle): { key: string; text: string } {
    const deal = this.stable.prompt(horse, this.elapsed);
    const more = deal ? ` · ${deal}` : '';
    const shared = this.net.online ? this.net.carOf(horse) : null;
    if (shared?.info.driver)
      return { key: 'Q', text: `Get up behind ${this.net.occupants(shared).driver}${more}` };
    if (!this.stable.mayRide(horse)) return { key: 'Q', text: `${horse.name}${more}` };
    return {
      key: 'E',
      text: `Mount ${horse.name}${this.net.online ? ' · Q ride behind' : ''}${more}`,
    };
  }
  private carPrompt(): { key: string; text: string } | null {
    const cab = this.vehicle;
    if (cab?.kind === 'taxi' && !this.taxi.on && !this.net.coop && Math.abs(cab.speed) < 3)
      return { key: 'T', text: 'Go on duty · carry fares for money' };
    const car = this.nearby;
    if (!car || this.vehicle || this.riding || this.boarding.active) return null;
    if (car.horse) return this.horsePrompt(car);
    const driven = !car.parked && !car.netId && this.traffic.drivers.some((d) => d.vehicle === car);
    if (driven) return { key: 'E', text: `Pull the driver out of the ${car.name}` };
    if (!this.net.online) return { key: 'E', text: `Enter ${car.name}` };
    const shared = this.net.carOf(car);
    const self = this.net.self?.id;
    if (shared?.info.driver && shared.info.driver !== self)
      return {
        key: 'Q',
        text: `Ride with ${this.net.occupants(shared).driver} in the ${car.name}`,
      };
    const riders = shared?.info.passengers.length ?? 0;
    return {
      key: 'E',
      text: `Drive the ${car.name}${riders ? ` · ${riders} waiting inside` : ''} · Q ride as passenger`,
    };
  }
  /**
   * A bed: it rests the legs, and heals nothing. Solo the player sleeps until morning;
   * online the clock is everyone's, so it runs on.
   */
  /** The cabin's or the lookout's bed, if the player is at one. */
  private wildBed() {
    const p = this.character.position;
    return this.city.wildSites.find(
      (site) =>
        Math.hypot(site.bed.x - p.x, site.bed.z - p.z) < 2.2 && Math.abs(site.bed.y - p.y) < 1.5,
    );
  }
  /** Animals: what they do to the player, and what the player gets for them. */
  private wireWildlife() {
    const { wildlife } = this;
    this.combat.wild = wildlife;
    wildlife.sounds = this.audio;
    wildlife.onHit = (i, damage) => {
      if (this.net.online) this.net.send({ type: 'wild-hit', i, damage });
    };
    const maul = (damage: number, from: THREE.Vector3, kind: WildKind) => {
      const { character } = this;
      if (character.vitals.dead || character.melee.rolling) return;
      character.vitals.damage(damage, 'melee', from);
      this.audio.impact('body');
      this.camera.shake(0.6);
      // A tusk throws whoever is on foot; a horse carries its rider clear.
      if (kind === 'elephant' && !this.vehicle && !this.riding)
        character.struck(
          9,
          (character.position.x - from.x) * 2.5,
          (character.position.z - from.z) * 2.5,
        );
    };
    wildlife.onMaul = maul;
    this.net.onMauled = (i, damage) => {
      const beast = wildlife.sim.beasts[i];
      if (beast) maul(damage, new THREE.Vector3(beast.x, this.focus.y, beast.z), beast.kind);
    };
    wildlife.onFelled = (beast, cash, xp) => {
      const { kind } = beast;
      this.hunt.felled(beast);
      this.cash += cash;
      this.awardXP(xp);
      this.hud.toast(
        `+${dollars(cash)} · You brought down ${kind === 'elephant' ? 'an' : 'a'} ${kind}`,
      );
      this.audio.cash();
      this.saveSolo();
    };
    wildlife.onBleed = (at, damage, from) =>
      this.wounds.wound(at.x, at.y + 0.4, at.z, damage, at.x - from.x, at.z - from.z);
  }
  /** Horses: buying one, and coming to a whistle. */
  private wireStable() {
    const { stable } = this;
    stable.onOwn = (horse, bought) => {
      if (!horse || !bought) return;
      this.hud.banner(horse.name.toUpperCase(), 'Your own horse · H whistles for it', 'good');
      this.audio.neigh(2);
    };
    stable.onBuy = (horse) => {
      if (this.session) {
        this.net.send({ type: 'buy-horse', horse: horse.id });
        return;
      }
      if (!this.spend(HORSE_PRICE)) return;
      this.save.write({ horse: horse.id });
      this.saveSolo();
      stable.setOwners([{ horse: horse.id, owner: this.save.data.playerName }], true);
    };
    stable.onStep = (car) => this.net.online && this.net.roll(car);
    this.net.onHorses = (owners, fresh) => stable.setOwners(owners, fresh);
    if (!this.session && this.save.data.horse)
      stable.setOwners([{ horse: this.save.data.horse, owner: this.save.data.playerName }]);
  }
  /** The server put this player's horse near them: bring it in from there. */
  private claimWhistled(car: Vehicle) {
    if (this.elapsed - this.whistled > 4 || !car.horse || car.coasting) return;
    const info = this.net.carOf(car)?.info;
    if (car.horse.spec !== this.stable.mine || !info || info.driver) return;
    this.whistled = -Infinity;
    this.bringHorse(car, info);
  }
  private myHorse() {
    const { mine } = this.stable;
    return mine ? (this.vehicles.find((car) => car.horse?.spec === mine) ?? null) : null;
  }
  /** The horse whistled for: once the server has it near, it is brought in. */
  private whistled = -Infinity;
  /** H on foot: call one's own horse. */
  private whistle() {
    const { mine } = this.stable;
    this.audio.whistle();
    if (!mine) {
      this.hud.toast('Nobody comes. Buy a horse in the countryside and it will.');
      return;
    }
    if (this.elapsed - this.whistled < 4 || !this.character.grounded) return;
    const at = this.character.position;
    if (this.city.roomAt(at.x, at.y - 0.3, at.z)) return this.hud.toast('It cannot come in here.');
    const car = this.myHorse();
    if (car && (car === this.boarding.car || distance2D(car.position, at) < 5)) return;
    this.whistled = this.elapsed;
    const spot = this.stable.setsOutFrom(car, at, this.camera.angle + this.input.orbit);
    const y = this.city.groundAt(spot.x, spot.z, at.y + 2) + 0.05;
    this.hud.toast(`${mine.name} is on the way.`);
    if (this.net.online) this.net.send({ type: 'call-horse', pose: { ...spot, y } });
    else if (car) this.bringHorse(car, { ...spot, y });
  }
  private bringHorse(car: Vehicle, from: { x: number; y: number; z: number; angle: number }) {
    if (distance2D(car.position, from) > 1) car.teleport(from, from.angle);
    this.stable.call(car);
    setTimeout(() => this.audio.neigh(distance2D(car.position, this.focus)), 700);
  }
  /** Horses' legs, heads and hooves, once a frame, whoever is riding. */
  private tendHorses(dt: number) {
    const eye = this.graphics.camera.position;
    for (const car of this.vehicles) {
      const { horse } = car;
      if (!horse || !car.mesh.visible) continue;
      const near = distance2D(car.position, this.character.position);
      // It looks round at whoever walks up to it.
      horse.look =
        near < 9 && !car.controlled && !this.vehicle
          ? angleDelta(
              car.angle,
              Math.atan2(
                car.position.x - this.character.position.x,
                car.position.z - this.character.position.z,
              ),
            )
          : null;
      const distance = car.position.distanceTo(eye);
      horse.update(dt, distance);
      if (horse.footfalls && distance < 70)
        this.audio.hoof(distance, Math.abs(car.speed), biomeAt(car.position) === 'city');
      if (horse.footfalls && distance < 60 && car.speed > 9 && Math.random() < 0.5)
        this.combat.effects.dust(car.position, 1.5, 0.5);
    }
  }
  /** Houses: buying one (solo here, online through the server), the map, resting. */
  private wireHomes() {
    const homes = this.homes;
    homes.buildSigns(this.graphics.scene);
    homes.onRest = () => this.rest();
    homes.onHome = (site, bought) => {
      this.minimap.setHome(
        site ? site.door : null,
        site ? `No. ${site.lot.number} Solstice Heights` : undefined,
      );
      if (site && bought) {
        this.hud.banner('HOME OWNER', `No. ${site.lot.number} Solstice Heights is yours`, 'good');
        this.audio.cash();
      }
    };
    homes.onBuy = (site) => {
      if (this.session) {
        this.net.send({ type: 'buy-home', lot: site.lot.id });
        return;
      }
      if (!this.spend(HOME_PRICE)) return;
      this.save.write({ home: site.lot.id });
      this.saveSolo();
      homes.setOwners([{ lot: site.lot.id, owner: this.save.data.playerName }], true);
    };
    this.net.onHomes = (owners, fresh) => homes.setOwners(owners, fresh);
    if (!this.session && this.save.data.home)
      homes.setOwners([{ lot: this.save.data.home, owner: this.save.data.playerName }]);
  }
  private rest() {
    this.character.vitals.stamina = 100;
    this.character.vitals.exhausted = false;
    if (this.session) {
      this.hud.banner('RESTED', 'You have your breath back', 'good');
      return;
    }
    this.hour = 7;
    this.saveSolo();
    this.showTime(this.hour, true);
    this.hud.banner('RESTED', 'You slept until 07:00', 'good');
  }
  /** Out of their depth in the bay: the coast guard puts them, and their car, on dry land. */
  private rescue() {
    const { x, z } = this.vehicle?.position ?? this.character.position;
    const ditched = !!this.vehicle?.air?.ditched;
    const feet = this.vehicle?.position.y ?? this.character.position.y - 0.3;
    if (
      this.riding ||
      (!ditched && feet > SEA_LEVEL - 0.9) ||
      terrainHeight(x, z) > SEA_LEVEL - 0.9
    )
      return;
    const land = ashore(x, z);
    const ground = this.city.groundHeight(land.x, land.z);
    if (this.vehicle) this.vehicle.teleport(land);
    this.character.position.set(land.x, ground + 0.3, land.z);
    this.character.stand(ground);
    this.character.speed = this.character.verticalSpeed = 0;
    this.camera.snap();
    this.hud.toast('The coast guard fished you out of the bay.');
  }
  /** Lose the police and a slice of cash; used for both death and arrest. */
  private penalty(share: number, cap: number) {
    this.loseLoot(this.character.vitals.dead ? 'Wasted' : 'Busted');
    const fee = Math.min(cap, Math.floor(this.cash * share));
    this.cash -= fee;
    this.progressed();
    this.wanted.clear();
    this.police.reset();
    this.airPolice.reset();
    this.dialogue.clear();
    return fee;
  }
  private busted() {
    this.cancelBoarding();
    this.stopping = false;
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
    this.character.stand(this.city.groundHeight(station.entrance.x, station.entrance.z));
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
      fee ? `Bail and fines · ${dollars(-fee)}` : 'Released with a warning',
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
      this.respawnTimer = REST + DISSOLVE + 0.6;
      this.cancelBoarding();
      this.input.clear();
      if (this.vehicle?.air && !this.vehicle.air.grounded) {
        // Shot at the controls: it goes down without them.
        this.jumpOut(this.vehicle, -1);
      } else if (this.vehicle) {
        this.vehicle.stop();
        this.vehicle.controlled = false;
        this.vehicle.parked = true;
      }
      if (this.riding) this.leaveRide();
      if (!this.deathHandled) {
        this.deathHandled = true;
        const fee = this.penalty(0.1, 500);
        if (fee) this.hud.toast(`Hospital bill · ${dollars(-fee)}`);
        this.grapple.release();
        // Whoever dies loses every weapon they bought. Swords are earned, and stay.
        if (this.character.arsenal.loseAll()) {
          this.hud.toast('Your weapons are gone · only swords stay with you');
          this.character.equip(this.character.arsenal.slot);
          this.progressed();
        }
        this.net.broadcast('was wasted.');
      }
    }
    // On foot the body falls the way it was hit, and lies there.
    if (!this.vehicle) this.character.tumbleFrame(dt, this.city);
    this.respawnTimer = Math.max(0, this.respawnTimer - dt);
    // They lie where they fell for a while, then fade away.
    this.character.avatar?.fade((DISSOLVE + 0.6 - this.respawnTimer) / DISSOLVE);
    if (!this.respawnTimer) {
      const entrance = this.deathHospital.entrance;
      this.character.avatar?.fade(0);
      if (this.vehicle?.netId) this.net.exit(this.vehicle.netId, this.pose(this.vehicle));
      this.vehicle = null;
      this.character.position.set(
        entrance.x,
        this.city.groundHeight(entrance.x, entrance.z) + 0.3,
        entrance.z,
      );
      this.character.stand(this.city.groundHeight(entrance.x, entrance.z));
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
      this.hud.toast('Discharged from Bay Medical.');
      this.deathHospital = null;
      this.deathHandled = false;
      this.findNearby();
    }
    return true;
  }
  private readonly labAim = new THREE.Vector3();
  private readonly labLook = new THREE.Vector3();
  private labContext() {
    const krosto = {
      name: 'DR. KROSTO',
      voice: { body: 'male' as const, cast: 'KROSTO', seed: 0.83, urgent: false },
      away: () => this.lab?.position.distanceTo(this.focus) ?? null,
    };
    return {
      player: this.character.position,
      say: (text: string, urgent = false) =>
        this.dialogue.interrupt({ ...krosto, voice: { ...krosto.voice, urgent } }, text),
      /** A loaded gun pointed his way, from near enough. */
      aimedAt: (point: THREE.Vector3) => {
        const character = this.character;
        if (this.vehicle || !character.aiming || !character.arsenal.weapon.magazine) return false;
        this.graphics.camera.getWorldDirection(this.labLook);
        this.labAim.copy(point).sub(this.graphics.camera.position);
        const distance = this.labAim.length();
        return distance < 16 && this.labLook.angleTo(this.labAim) < 0.16 + 0.5 / distance;
      },
    };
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
      sparks: (at) => this.combat.effects.sparks(at, 0, 0.5, 4, 3.4),
      shared: this.sharedBank(),
    };
  }
  /** Online: the one vault everyone sees. */
  private sharedBank(): SharedBank | null {
    if (!this.session) return null;
    const { net } = this;
    const view = net.bank ?? SHUT;
    return {
      view,
      onJob: net.coop?.id === 'getaway' && net.coop.phase === 1,
      driller: view.driller && view.driller !== net.self?.id ? net.nameOf(view.driller) : null,
    };
  }
  /** People talk: passers-by chat, and react to guns and cars. */
  private ambient(dt: number) {
    this.ambientTimer -= dt;
    if (this.ambientTimer > 0 || this.character.vitals.dead || this.briefing.active) return;
    this.ambientTimer = 0.4;
    const player = this.character.position;
    const armed =
      !this.vehicle && this.character.aiming && !!this.character.arsenal.weapon.magazine;
    // Guns drawn on the street scare people off.
    if (armed) {
      const index = this.crowd.nearest(player, 14);
      if (index >= 0 && (this.talkedTo.get(index) ?? -99) < this.elapsed - 8) {
        this.talkedTo.set(index, this.elapsed);
        this.streetLine(index, LINES.scared, true, true, 1);
        this.crowd.scare(player, 16);
      }
      return;
    }
    if (this.dialogue.busy) return;
    if (this.vehicle) {
      if (Math.abs(this.vehicle.speed) < 14) return;
      const index = this.crowd.nearest(this.vehicle.position, 7);
      if (
        index >= 0 &&
        (this.talkedTo.get(index) ?? -99) < this.elapsed - 30 &&
        Math.random() < 0.5
      ) {
        this.talkedTo.set(index, this.elapsed);
        this.streetLine(index, LINES.car, true, false, 0.8);
      }
      return;
    }
    const index = this.crowd.nearest(player, 3.2);
    if (index < 0 || (this.talkedTo.get(index) ?? -99) > this.elapsed - 45) return;
    this.talkedTo.set(index, this.elapsed);
    this.crowd.talk(index, 5);
    this.streetLine(index, LINES.greeting, false, false);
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
        agent.role === 'police'
          ? LINES.police
          : agent.tag === MISSION_TAG
            ? agent.role === 'gang'
              ? LINES.merc
              : LINES.agent
            : agent.role === 'gang'
              ? LINES.gang
              : LINES.guard;
      this.dialogue.interrupt(
        this.speaker(agent, true),
        pick(lines),
        1 - agent.position.distanceTo(this.focus) / 60,
      );
    }
  }
  /** Arrest: standing still beside an officer, or boxed in while driving. */
  private arrests(dt: number) {
    if (!this.wanted.level || this.briefing.active) return;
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
    for (const other of [
      ...this.vehicles,
      ...this.wrecks.map((w) => w.car),
      ...this.crewPlay.obstacles,
      ...this.race.rivals,
    ]) {
      const rival = this.race.rival(other);
      if (other === car || other === this.riding) continue;
      // The chase does its own ramming (Police.collide).
      if (this.police.units.some((unit) => unit.car === other)) continue;
      if (!rival && this.traffic.vehicles.includes(other)) continue;
      if (distance2D(car.position, other.position) > car.length + other.length) continue;
      if (Math.abs(car.position.y - other.position.y) > 2) continue;
      const push = separation(car.footprint(), other.footprint());
      if (!push) continue;
      // Racers trade paint: a shove aside and a little speed, so nobody can block the road.
      if (rival) {
        car.position.x += push.x * 0.12;
        car.position.z += push.z * 0.12;
        car.speed *= 0.985;
        continue;
      }
      // A tank shoves whatever is in its way aside.
      if (car.armor && !other.armor && !other.remote) {
        shove(car, other, push);
        continue;
      }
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
    this.city.props.update(dt, this.focus);
    this.city.update(dt);
    const eye = this.graphics.camera.position;
    this.meadow.update(this.focus, eye.y - terrainHeight(eye.x, eye.z), this.elapsed);
    const recovering = this.started && this.handleDeath(dt);
    this.prompt = null;
    if (this.started && !recovering) {
      if (this.vehicle) {
        this.character.melee.reset();
        this.character.vitals.update(dt, false);
        this.character.arsenal.update(dt, false);
        const hitBuilding = this.vehicle.update(
          dt,
          this.stopping || this.briefing.active
            ? this.vehicle.air
              ? SHUT_DOWN
              : PULLING_UP
            : this.race.controls(this.input),
          this.city,
        );
        this.speedBefore = this.vehicle.speed;
        // Before the bump pushes the cars apart and takes the speed off.
        this.ramPolice(this.vehicle);
        const hitCar =
          this.traffic.resolvePlayer(this.vehicle, (car) => this.race.rival(car)) ||
          this.resolveExtraVehicles();
        this.police.collide(this.vehicle);
        // Crashes are cosmetic for the driver: only the sound plays, health is untouched.
        if ((hitBuilding || hitCar) && this.vehicle.collisionCooldown <= 0)
          this.crashed(
            this.vehicle,
            hitBuilding ? this.vehicle.impact : Math.abs(this.speedBefore),
          );
        else if (this.vehicle.scraping && this.vehicle.collisionCooldown <= 0)
          this.scraped(this.vehicle);
        if (this.vehicle.air?.wrecked) {
          this.wreck(this.vehicle);
          return;
        }
        // Driving off a roof, garage deck or ledge hurts once the drop is several meters.
        if (this.vehicle.landingImpact > 13) {
          // A race is built on jumps: they shake the car, not the driver.
          if (!this.race.active)
            this.character.vitals.damage((this.vehicle.landingImpact - 13) * 5, 'fall');
          this.audio.collision();
        }
        this.distance += Math.abs(this.vehicle.speed) * dt;
        // Keep the hidden driver with the car so exits, missions and the network agree.
        const car = this.vehicle;
        this.character.position.set(car.position.x, car.position.y + 0.3, car.position.z);
        this.tankGun(car);
        this.flares(car);
        // Last: this may put them out on the street.
        if (this.stopping) this.pullUp(dt, car);
      } else if (this.riding) {
        // A passenger goes where the driver takes them.
        const character = this.character;
        character.melee.reset();
        character.vitals.update(dt, false);
        const car = this.riding;
        character.position.set(car.position.x, car.position.y + 0.3, car.position.z);
        character.angle = car.angle;
        // On a bike's pillion, a gun fires at anyone around: aimed by the camera, from the
        // gun in the passenger's hands.
        const gunner = this.gunner;
        character.aiming = gunner && this.input.aiming && !character.arsenal.reloading;
        character.recoil = damp(character.recoil, 0, 12, dt);
        character.attackPose = Math.max(0, character.attackPose - dt);
        const trigger = gunner && (this.input.firing || this.input.has('KeyF'));
        if (character.arsenal.update(dt, trigger)) this.shoot(this.gunMuzzle(car));
        if (character.arsenal.dry) {
          character.arsenal.dry = false;
          if (gunner) this.dryFire(character.arsenal.weapon);
        }
      } else if (this.fairDay.busy) {
        this.character.melee.reset();
        this.character.vitals.update(dt, false);
        this.character.arsenal.update(dt, false);
        this.character.vitals.immunity = Math.max(this.character.vitals.immunity, 0.3);
      } else if (this.boarding.active) {
        this.character.melee.reset();
        this.character.arsenal.update(dt, false);
        const car = this.boarding.car!;
        // Knocked over on the way, or the car they were getting into drove off.
        if (this.character.tumble) this.cancelBoarding();
        else if (!car.controlled && !this.boarding.leaving && Math.abs(car.speed) > 4) {
          this.cancelBoarding();
          this.hud.toast('They drove off.');
        } else {
          this.boarding.update(dt);
          this.watchDoor(dt, car);
        }
      } else {
        this.lookBack(dt);
        const look = this.camera.angle + this.input.orbit;
        if (this.climb.active)
          this.climbed(this.climb.update(dt, this.input, this.character, this.city, look));
        else this.character.update(dt, this.held ? this.idle : this.input, this.city, look);
        // Both hands are on the tree while climbing; sitting on a branch frees them.
        const free = !this.climb.active || this.climb.perched;
        const trigger =
          free &&
          !this.held &&
          !this.fairDay.peaceful &&
          !this.character.vitals.dead &&
          (this.input.firing || this.input.has('KeyF'));
        // On the ground, blades and fists fight in timed blows; up a tree, a plain jab.
        const { weapon } = this.character.arsenal;
        const fighting = meleeWeapon(weapon) && !this.climb.active;
        const holding = this.grapple.active;
        if (holding) {
          this.character.arsenal.update(dt, false);
          this.wounds.cause = 'fist';
          if (trigger && !this.gripped) this.grapple.strike();
          this.grapple.update(dt);
          this.wounds.cause = 'bullet';
        } else if (fighting) {
          this.character.arsenal.update(dt, false);
          // F takes hold of people here, so only the mouse strikes.
          this.character.attack(trigger && this.input.firing, dt);
          this.windUp();
          this.melee();
        } else if (weapon.kind === 'bow') this.archery(dt, trigger);
        else if (this.character.arsenal.update(dt, trigger)) this.shoot();
        this.gripped = trigger;
        this.character.grappling = this.grapple.active;
        if (this.character.arsenal.dry) {
          this.character.arsenal.dry = false;
          this.dryFire(this.character.arsenal.weapon);
        }
        this.findNearby();
      }
      this.rescue();
      const heist = this.heists.update(dt, this.heistContext());
      const home = this.homes.update(
        dt,
        this.character.position,
        !this.vehicle && !this.riding,
        this.elapsed,
      );
      if (this.lab)
        // The Kings have him until he is brought home.
        this.lab.away = this.net.coop?.id === 'professor' || this.briefing.gives('KROSTO');
      this.lab?.update(dt, this.labContext());
      this.boutique.update(this.position);
      this.armoury.update(this.position);
      const crew = this.riding
        ? null
        : this.session
          ? this.crewPlay.prompt()
          : (this.race.practice.prompt() ??
            this.duel.prompt() ??
            this.hunt.prompt() ??
            this.pearl.prompt());
      const labPrompt =
        this.vehicle || this.riding ? null : (this.lab?.prompt(this.character.position) ?? null);
      this.prompt =
        this.divePrompt() ??
        this.climb.prompt(this.character.vitals.stamina, this.character.vitals.exhausted) ??
        crew ??
        heist ??
        home ??
        (!this.vehicle && !this.riding && this.wildBed()
          ? { text: 'Lie down for a while', key: 'E' }
          : null) ??
        labPrompt ??
        (this.vehicle || this.riding ? null : this.ladderPrompt()) ??
        this.fairDay.prompt() ??
        this.petPrompt() ??
        this.treePrompt();
      if (this.monsters.defeated > this.defeatedSeen) {
        // Online the server counts siege kills itself, where the creatures fall.
        this.stats.kills += this.monsters.defeated - this.defeatedSeen;
        this.defeatedSeen = this.monsters.defeated;
      }
    }
    this.traffic.update(dt, this.position, this.vehicle, this.elapsed, this.city);
    this.coasting.update(dt);
    this.stable.update(dt, this.character.position);
    this.clearWrecks();
    this.smashProps();
    this.doors.update(dt);
    this.crowd.foe = this.started ? this.asFoe() : null;
    this.kerbCars.update(this.position);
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
      const own = this.vehicle ? [this.vehicle, ...this.coasting.cars] : this.coasting.cars;
      const struck = this.crowd.hitVehicles(this.net.online ? own : this.vehicles, own);
      if (struck.hurt) this.streetCrime(struck.killed);
      for (const car of own) this.strikeAgents(car);
      if (!this.vehicle && !this.riding && !this.boarding.active) this.strikePlayer();
    }
    if (this.started && !recovering) {
      this.monsters.update(dt, this.character, this.position, this.vehicle);
      const seat = this.vehicle ?? this.riding;
      this.wildlife.update(
        dt,
        this.focus,
        {
          dead: this.character.vitals.dead,
          safe: (!!seat && !seat.horse) || this.climb.active || !!this.character.dive,
        },
        this.vehicle,
        this.graphics.camera.position,
      );
      this.police.update(dt, this.character, this.vehicle, this.elapsed);
      this.airPolice.update(
        dt,
        this.wanted.level,
        this.police.heat,
        this.character,
        this.vehicle,
        this.graphics.night,
        this.wanted,
      );
      const lost = this.wanted.update(
        dt,
        this.police.sees(this.focus) || this.airPolice.sees(this.focus),
        this.focus,
        (this.vehicle ?? this.riding)?.velocity,
      );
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
      this.crewPlay.update(dt);
      this.race.update(dt);
      this.duel.update(dt);
      this.hunt.update(dt);
      this.pearl.update(dt);
      this.fairDay.update(dt);
      this.updateWaypoint(dt);
      if (this.net.coop) this.taxi.stop('Off duty for the job');
      this.taxi.update(dt, this.vehicle, this.graphics.camera);
      this.ambient(dt);
      this.shouts();
    }
    this.agents.update(dt, this.character, this.vehicle, this.focus);
    this.shifts.shared = this.net.online;
    this.shifts.update(dt, this.position);
    this.wounds.update(dt);
    this.pickups.update(
      dt,
      this.started && !recovering && !this.vehicle && !this.riding && !this.character.tumble
        ? this.character.position
        : null,
    );
    this.shareBrawl(dt);
    this.dialogue.update(dt);
    this.combat.effects.update(dt, this.graphics.camera.position, 1 - this.graphics.night * 0.85);
    this.effects.update(dt, this.vehicle, this.input.brake, this.graphics.atmosphere === 'night');
  }
  /** Lamps and benches in the way of other players' cars go down here as they did there. */
  private smashProps() {
    for (const car of this.vehicles)
      if (car.netId && !car.controlled && !car.coasting && Math.abs(car.speed) > 5)
        this.city.props.resolveFootprint(car.footprint(), car.speed, car.angle);
  }
  private speedBefore = 0;
  private readonly spot = new THREE.Vector3();
  /** The player's car hit something squarely, `force` m/s into it. */
  private crashed(car: Vehicle, force: number) {
    this.taxi.bumped(force);
    car.collisionCooldown = 0.45;
    if (car.horse) {
      // It balks: no sparks, no steel.
      this.audio.impact('body');
      this.audio.snort();
      return;
    }
    this.audio.crash(force);
    this.camera.shake(Math.min(0.75, 0.08 + force * 0.022));
    if (force < 5) return;
    const way = Math.sign(this.speedBefore) || 1,
      sin = -Math.sin(car.angle) * way,
      cos = -Math.cos(car.angle) * way;
    this.spot.set(
      car.position.x + (sin * car.length) / 2,
      car.position.y + 0.7,
      car.position.z + (cos * car.length) / 2,
    );
    this.combat.effects.sparks(this.spot, -sin, -cos, 6 + force * 0.7, 5 + force * 0.2);
    this.combat.effects.dust(this.spot, 3 + force * 0.2, 1.6);
  }
  /** Rubbing along a wall: paint and sparks, no bounce. */
  private scraped(car: Vehicle) {
    if (car.horse) return;
    car.collisionCooldown = 0.14;
    this.audio.scrape(Math.abs(car.speed));
    if (Math.abs(car.speed) < 6) return;
    for (const side of [-1, 1]) {
      this.spot.set(
        car.position.x + Math.cos(car.angle) * car.halfWidth * side,
        car.position.y + 0.6,
        car.position.z - Math.sin(car.angle) * car.halfWidth * side,
      );
      // Only on the side that has the wall.
      const probe = { x: this.spot.x, z: this.spot.z };
      if (this.city.collision.resolve(probe, 0.3, car.position.y))
        this.combat.effects.sparks(this.spot, 0, 0, 5, 4);
    }
  }
  /** A lamp post or a bin run down: heard and seen where it is. */
  private propNoise(noise: PropNoise) {
    const eye = this.graphics.camera.position;
    const volume = 1 / (1 + Math.hypot(noise.x - eye.x, noise.z - eye.z) / 22);
    const pole = noise.kind === 'lamp' || noise.kind === 'signal';
    if (volume < 0.08) return;
    this.spot.set(noise.x, noise.y, noise.z);
    const dx = -Math.sin(noise.heading),
      dz = -Math.cos(noise.heading);
    const wood = noise.kind === 'bench';
    if (noise.what === 'hit') {
      this.audio.struck(pole, wood, noise.force, volume);
      if (!wood) this.combat.effects.sparks(this.spot, dx, dz, 8 + noise.force * 0.6, 8);
      if (
        this.vehicle &&
        Math.hypot(noise.x - this.vehicle.position.x, noise.z - this.vehicle.position.z) < 6
      )
        this.camera.shake(Math.min(0.6, (pole ? 0.18 : 0.08) + noise.force * 0.012));
    } else if (noise.what === 'land') {
      this.audio.clatter(pole, wood, noise.force, volume);
      const reach = pole ? 6 : 0;
      this.spot.x += dx * reach;
      this.spot.z += dz * reach;
      this.combat.effects.dust(this.spot, pole ? 7 : 3, 1.6);
      if (pole) this.combat.effects.sparks(this.spot, dx, dz, 8, 4);
    } else {
      this.audio.scrape(noise.force, volume);
      if (!wood) this.combat.effects.sparks(this.spot, dx, dz, 3, 5);
    }
  }
  /** Brake to a stop, then get out. */
  private pullUp(dt: number, car: Vehicle) {
    car.speed = Math.sign(car.speed) * Math.max(0, Math.abs(car.speed) - 9 * dt);
    if (Math.abs(car.speed) < 0.6) this.leaveDriverSeat();
  }
  private readonly foe: Foe = { x: 0, y: 0, z: 0, speed: 0, dead: false, driving: false };
  /** The player as the people they have hurt see them. */
  private asFoe() {
    const { foe, focus } = this;
    const car = this.vehicle ?? this.riding;
    foe.x = focus.x;
    foe.y = focus.y - (car ? 0 : 0.3);
    foe.z = focus.z;
    foe.speed = Math.abs(car?.speed ?? this.character.speed);
    foe.dead = this.character.vitals.dead;
    foe.driving = !!car;
    return foe;
  }
  /** Where the mouse had turned the view when boarding began; null once the player moves it. */
  private doorView: number | null = null;
  /** Bring the door side of the car into view, unless the player is looking elsewhere. */
  private watchDoor(dt: number, car: Vehicle) {
    const { orbit } = this.input;
    if (this.doorView === null || Math.abs(orbit - this.doorView) > 0.12) {
      this.doorView = null;
      return;
    }
    const wanted = car.angle + this.boarding.side * 0.95;
    this.camera.angle += angleDelta(this.camera.angle + orbit, wanted) * (1 - Math.exp(-3.5 * dt));
  }
  /** Where the player was looking from the driver's seat, until the view is back there. */
  private viewBack: number | null = null;
  /** Once out of the car, ease the view back from the door, unless the player turns it. */
  private lookBack(dt: number) {
    if (this.viewBack === null) return;
    const left = angleDelta(this.camera.angle, this.viewBack);
    if (this.doorView === null || Math.abs(this.input.orbit - this.doorView) > 0.12)
      this.viewBack = null;
    else if (Math.abs(left) < 0.01) {
      this.camera.angle += left;
      this.viewBack = null;
    } else this.camera.angle += left * (1 - Math.exp(-4 * dt));
  }
  private brawlTimer = 0;
  /** Online: tell those nearby what the people this player is fighting are doing. */
  private shareBrawl(dt: number) {
    this.brawlTimer -= dt;
    if (this.brawlTimer > 0) return;
    this.brawlTimer = 0.2;
    if (!this.net.online) return;
    const rows = this.crowd.brawlers();
    if (rows.length)
      this.net.send({ type: 'brawl', list: rows.slice(0, LIMITS.brawlers * BRAWL_FIELDS) });
  }
  /** The player's car (or one they set rolling) against people with jobs: they are thrown. */
  private strikeAgents(car: Vehicle) {
    const speed = Math.abs(car.speed);
    if (speed <= 2) return;
    const cos = Math.cos(car.angle),
      sin = Math.sin(car.angle),
      way = Math.sign(car.speed);
    for (const agent of this.agents.near(car.position, car.length)) {
      if (agent.tumble && (agent.tumble.time < 1 || agent.tumble.height > 0.9)) continue;
      const dx = agent.position.x - car.position.x,
        dz = agent.position.z - car.position.z;
      const side = dx * cos - dz * sin,
        ahead = dx * sin + dz * cos;
      if (
        Math.abs(side) > car.halfWidth + 0.3 ||
        Math.abs(ahead) > car.length / 2 + 0.4 ||
        Math.abs(agent.position.y - car.position.y) > 2
      )
        continue;
      this.agents.hit(
        agent,
        impactDamage(speed),
        -sin * way * speed + cos * side * 2,
        -cos * way * speed - sin * side * 2,
        speed,
      );
      this.crime('agent', (agent.mode as AgentMode) === 'dead', agent);
    }
  }
  /** On foot, a car's exact outline stops the player; one that is moving throws them. */
  private strikePlayer() {
    const { character } = this;
    const at = character.position;
    for (const car of [...this.vehicles, ...this.wrecks.map((w) => w.car)]) {
      if (distance2D(at, car.position) > car.length) continue;
      if (Math.abs(at.y - car.position.y) > 2) continue;
      // Just jumped out of it, in the air: they part by themselves.
      if (car.air && !car.air.grounded && !character.grounded) continue;
      // Up on the bonnet, or over the roof: it passes under them.
      if (character.tumble && character.tumble.height > 0.9) continue;
      const speed = Math.abs(car.speed);
      const before = { x: at.x, z: at.z };
      if (!pushCircle(car.footprint(), at, 0.4)) continue;
      if (speed > 3) {
        const way = Math.sign(car.speed);
        const cos = Math.cos(car.angle),
          sin = Math.sin(car.angle);
        const side = (at.x - car.position.x) * cos - (at.z - car.position.z) * sin;
        const dx = -sin * way * speed + cos * side * 2,
          dz = -cos * way * speed - sin * side * 2;
        if (character.struck(speed, dx, dz)) {
          // Thrown from where they stood, not set down beside the car.
          at.x = before.x;
          at.z = before.z;
          character.vitals.damage(impactDamage(speed), 'struck');
          this.wounds.wound(at.x, at.y - 0.3, at.z, impactDamage(speed), dx, dz, speed);
        }
      }
      this.city.resolve(at, 0.4, 0, 0, at.y - 0.3);
    }
  }
  private blips(): Blip[] {
    const blips: Blip[] = [];
    const flash = Math.floor(this.elapsed * 4) % 2 ? '#ff5a5a' : '#5a8cff';
    // Where they are looking for someone they have lost: stay out of it.
    if (this.wanted.searching)
      blips.push({
        x: this.wanted.known.x,
        z: this.wanted.known.z,
        color: '#ff5a5a',
        radius: searchRadius(this.wanted.unseen) + 25,
      });
    for (const unit of this.police.units)
      blips.push({
        x: unit.car.position.x,
        z: unit.car.position.z,
        color: flash,
        dot: true,
        title: unit.car.name,
        detail: 'After you. Break line of sight to lose them.',
      });
    for (const { car, kind, falling } of this.airPolice.crafts)
      if (!falling)
        blips.push({
          x: car.position.x,
          z: car.position.z,
          color: flash,
          dot: true,
          edge: true,
          title: car.name,
          detail:
            kind === 'policejet'
              ? 'A jet after you. Turn hard, and save your flares for its missiles.'
              : 'A helicopter after you. It cannot see through a roof.',
        });
    blips.push(...this.taxi.blips());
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
    if (!this.session) {
      blips.push(...this.race.practice.blips());
      const at = this.hunt.target;
      blips.push({
        ...(at ?? HUNT_START),
        color: CREW_COLOR,
        label: '★',
        title: 'The Long Hunt',
        detail: at ? 'What you are hunting is round here.' : 'Press E here for a hunting contract.',
        ...(at ? { edge: true } : {}),
      });
      const errand = this.pearl.target;
      blips.push({
        ...(errand ?? PEARL_START),
        color: CREW_COLOR,
        label: '★',
        title: "The Dragon's Pearl",
        detail: errand ? 'Where Mei needs you.' : 'Press E here to help Mei.',
        ...(errand ? { edge: true } : {}),
      });
    }
    const horse = this.myHorse();
    if (horse && horse !== this.vehicle)
      blips.push({
        x: horse.position.x,
        z: horse.position.z,
        color: '#e0b27a',
        label: 'H',
        title: horse.name,
        detail: 'Your horse. H whistles for it.',
      });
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
    return blips;
  }
  /** Keep the route line fresh, clear the marker on arrival, and light its beacon. */
  private updateWaypoint(dt: number) {
    // The course has its own line to follow.
    if (this.race.active) return;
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
    const fare = this.taxi.target;
    const goal = marker ?? crew ?? fare ?? null;
    if (!goal || distance2D(this.position, goal) < 12) {
      this.minimap.setRoute(null);
      return;
    }
    this.roads ??= this.police.roads;
    this.minimap.setRoute(
      this.roads.route(this.position, goal),
      marker ? '#e07dff' : crew ? CREW_COLOR : TAXI_COLOR,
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
      // Every frame advances the world by exactly the time it shows, in steps no longer
      // than 1/60 s. (Whole 1/60 s steps left some frames with none and others with two,
      // so things stood still a frame and then jumped: stutter at any rate but 60 Hz.)
      const steps = Math.max(1, Math.ceil(dt * 60 - 0.05));
      for (let step = 0; step < steps; step++) this.update(dt / steps);
      this.input.settle();
      // Solo the clock is this game's own: a game day every DAY.seconds.
      if (!this.session) this.hour = (this.hour + (dt * 24) / DAY.seconds) % 24;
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
        this.gunner || !!this.vehicle?.armor,
      );
      this.updateOccupant(dt);
      this.net.aboard = (this.vehicle ?? this.riding)?.netId ?? null;
      // The scope brought to the eye and taken away, and the shooter's held breath.
      const scoped =
        ((!this.vehicle && !this.riding) || this.gunner) &&
        !this.character.vitals.dead &&
        this.character.aiming &&
        this.character.arsenal.slot === SNIPER;
      if (scoped !== this.scoped) this.audio.scope(scoped);
      this.scoped = scoped;
      if (scoped) this.hud.scopeBreath(this.camera.breath, this.camera.holdingBreath);
    }
    this.runFair(frozen ? 0 : dt);
    if (this.briefing.update(frozen ? 0 : dt)) {
      this.character.setFirstPerson(false);
      // Whatever is going on around them waits.
      this.character.vitals.immunity = Math.max(this.character.vitals.immunity, 0.5);
    }
    this.revealClimber();
    if (this.session) this.updateOnline(dt);
    this.updateOwnMark(dt);
    // A pillion gunner has the crosshair and ammunition, as on foot; other passengers do not.
    this.hud.updateVitals(
      this.character,
      this.vehicle ?? (this.gunner ? null : this.riding),
      this.respawnTimer,
      this.combat,
    );
    const car = this.vehicle ?? this.riding;
    this.audio.rotor(frozen ? null : this.nearestRotor());
    this.audio.jet(frozen ? { near: 0, closing: 0 } : this.nearestJet());
    this.audio.update(
      car?.speed ?? (this.character.dive ? this.character.verticalSpeed * 1.6 : 0),
      !!this.vehicle && this.input.throttle > 0,
      !!car && !car.air && !car.horse,
      frozen,
      car?.gearbox ?? null,
    );
    let siren = 0;
    for (const unit of this.police.units)
      if (unit.car.siren)
        siren = Math.max(siren, 1 - distance2D(unit.car.position, this.focus) / 160);
    if (this.vehicle?.siren) siren = 0.7;
    this.audio.loop('siren', frozen ? 0 : siren);
    this.cullVehicles();
    if (!frozen) this.tendHorses(dt);
    this.roadDrivers.update(this.drivenCars(), this.graphics.camera.position, frozen ? 0 : dt);
    // A shot of somewhere else draws what is there.
    const seen = this.briefing.active ? this.briefing.viewpoint : this.position;
    this.city.updateVisibility(seen);
    if (this.showroom?.open)
      this.showroom.render(dt, this.graphics.renderer, {
        right: 400,
        bottom: this.rack.open ? 160 : 120,
      });
    else if (!frozen || this.graphics.needsRender) {
      this.graphics.render(frozen ? 0 : dt, seen);
      this.fairDay.drawn();
    }
    this.uiTimer += dt;
    this.saveTimer += dt;
    if (this.uiTimer > 0.1) {
      this.uiTimer = 0;
      this.hud.update(
        this.vehicle ?? this.riding,
        this.character,
        this.city.district(this.position),
        this.character.vitals.dead ? null : this.carPrompt(),
      );
      const offered =
        this.session && !this.character.vitals.dead && !this.riding && !this.social.panel
          ? this.crewPlay.offer(!!this.vehicle)
          : null;
      this.missionCard.offer(offered);
      this.hud.prompt(this.character.vitals.dead || offered ? null : this.prompt);
      this.hud.money(this.cash);
      this.hud.taxi(this.taxi.meter);
      this.hud.held(this.loot + this.crewHeld);
      this.hud.wanted(this.wanted.level, this.wanted.searching);
      if (
        this.shop.open &&
        (this.vehicle || this.character.vitals.dead || !this.heists.shopAt(this.character.position))
      )
        this.shop.close();
      if (
        this.rack.open &&
        (this.vehicle || this.character.vitals.dead || !this.heists.shopAt(this.character.position))
      )
        this.rack.close();
      this.hud.updateProgress(this.progression, this.monsters, this.focus);
    }
    // The minimap turns with the player, so it redraws smoothly rather than with the HUD.
    this.miniTimer -= dt;
    if (this.miniTimer <= 0) {
      this.miniTimer = 1 / 30;
      const heading = (this.vehicle ?? this.riding)?.angle ?? this.character.angle;
      this.minimap.draw(this.position, heading, this.vehicles, this.mapOpen, this.blips());
      const bearing = Math.round(((((-heading * 180) / Math.PI) % 360) + 360) % 360) % 360;
      setText(
        this.compass,
        `${COMPASS_POINTS[Math.round(bearing / 45) % 8]} · ${String(bearing).padStart(3, '0')}°`,
      );
    }
    if (this.started) this.showTime(this.clockHour);
    if (this.session) this.autosaveTick();
    if (this.saveTimer > 10) {
      this.saveTimer = 0;
      if (!this.session)
        this.save.write({ distance: this.distance, cash: this.cash, hour: this.hour });
    }
    requestAnimationFrame((next) => this.frame(next));
  }
  // ----- the fair ----------------------------------------------------------------------------

  /** The clock everything at the fair goes by. */
  private get fairClock() {
    return this.net.self ? this.net.clock : this.elapsed;
  }
  private readonly fairSound = new FairSound(() => this.audio.effectsOutput());
  private readonly fairDay: FairDay;
  private openFair() {
    const game = this;
    const pocket = readPocket();
    const day = new FairDay(
      {
        scene: this.graphics.scene,
        camera: this.graphics.camera,
        canvas: this.graphics.renderer.domElement,
        character: this.character,
        input: this.input,
        city: this.city,
        fair: this.city.fair!,
        sound: this.fairSound,
        get clock() {
          return game.fairClock;
        },
        get hour() {
          return game.clockHour;
        },
        get cash() {
          return game.cash;
        },
        get firstPerson() {
          return game.camera.firstPerson;
        },
        get onFoot() {
          const { character } = game;
          return (
            !game.vehicle &&
            !game.riding &&
            !game.boarding.active &&
            !game.climb.active &&
            !game.duel.active &&
            !game.briefing.active &&
            !character.vitals.dead &&
            !character.tumble &&
            !character.dive
          );
        },
        get wanted() {
          return game.wanted.level > 0;
        },
        get name() {
          return game.session?.account.username ?? 'You';
        },
        spend: (amount) => this.spend(amount),
        earn: (amount, reason) => this.earn(amount, reason),
        toast: (text) => this.hud.toast(text),
        banner: (title, detail, good) => this.hud.banner(title, detail, good ? 'good' : 'neutral'),
        say: (name, seed, text, at) => {
          if (this.dialogue.busy) return;
          const body = bodyOf(seed);
          this.dialogue.say(
            {
              name,
              voice: { body, cast: body.toUpperCase(), seed: Math.abs(seed) % 1, urgent: false },
              away: () => this.character.position.distanceTo(at),
            },
            text,
          );
        },
        shake: (amount) => this.camera.shake(amount),
        others: () => this.net.sitters(),
        share: (what) => {
          if (!this.session) {
            if ('photo' in what) this.keepPhotos();
          } else if ('photo' in what) this.net.send({ type: 'photo', photo: what.photo });
          else this.net.send({ type: 'rocket', ...what.rocket });
        },
        save: () => localStorageSet(POCKET, JSON.stringify(pocket)),
      },
      pocket,
    );
    const guests = (this.net.guests = new Guests(this.city.fair!));
    day.taken = (ride) => guests.taken(ride);
    this.net.taskAt = (at) => this.crewPlay.taskAt(at);
    this.net.onDriller = (avatar, at) => this.heists.crewmateDrills(avatar, at);
    this.net.onPhotos = (photos, fresh) => {
      const { wall } = this.city.fair!;
      if (fresh) for (const photo of photos) wall?.settle(photo);
      else {
        this.hanging = photos;
        wall?.fill(photos);
      }
    };
    this.net.onRocket = (x, z, seed) =>
      this.city.fair!.fireworks.launch(x, FAIR.elevation, z, seed);
    day.onLeave = (angle) => {
      this.camera.angle = angle;
      this.camera.snap();
    };
    return day;
  }
  /** Pictures taken playing alone stay on this device. */
  private keepPhotos() {
    requestAnimationFrame(() => {
      const own = this.city.fair?.wall?.photos.filter((photo) => photo.id > 0) ?? [];
      localStorageSet(PHOTOS, JSON.stringify(own));
    });
  }
  /** What the server had on the wall, for when the wall is ready. */
  private hanging: Photo[] = [];
  private photoWall(fair: NonNullable<City['fair']>) {
    const { graphics } = this;
    const wall = new PhotoWall(fair.group, {
      renderer: graphics.renderer,
      scene: graphics.scene,
      relive: (photo, camera, draw) => {
        const light = daylight(photo.hour);
        const { visible } = this.character.mesh;
        this.character.mesh.visible = false;
        graphics.setDaylight(light);
        fair.relive(photo.clock, camera, light.night);
        draw();
        this.character.mesh.visible = visible;
        this.showTime(this.clockHour, true);
        this.stageFair(0);
      },
    });
    wall.fill(this.session ? this.hanging : readPhotos());
    return wall;
  }
  private stageFair(dt: number) {
    const { fair } = this.city;
    if (!fair) return;
    const { camera, night, pixelRatio, quality } = this.graphics;
    fair.quality = quality;
    fair.update(
      dt,
      this.fairClock,
      camera,
      this.clockHour,
      night,
      (innerHeight * pixelRatio) / (2 * Math.tan((camera.fov * Math.PI) / 360)),
    );
  }
  /** Move the rides, put the player and the camera on theirs, and let the place be heard. */
  private runFair(dt: number) {
    const { fair } = this.city;
    if (!fair) return;
    if (this.character.vitals.dead || this.vehicle || this.riding) this.fairDay.cancel();
    Waymark.quiet = this.fairDay.busy;
    this.stageFair(dt);
    if (dt > 0) this.fairDay.present(dt);
    // Nobody walks about here with a gun in their hands.
    if (
      this.fairDay.peaceful &&
      !meleeWeapon(this.character.arsenal.weapon) &&
      !this.vehicle &&
      !this.riding
    )
      this.character.equip(FISTS);
    const p = this.position;
    fair.wall?.update(dt, inFair(p, 10) && !this.fairDay.busy, this.graphics.night);
    const eye = this.graphics.camera.position;
    const near = Math.max(0, 1 - fairAway(eye) / 140);
    const rides = [];
    if (near > 0)
      for (const ride of fair.rides.values()) {
        const at = new THREE.Vector3(
          FAIR.x + ride.info.x,
          FAIR.elevation + 4,
          FAIR.z + ride.info.z,
        );
        if (ride.id === 'coaster') ride.seats[0]!.getWorldPosition(at);
        rides.push({
          at,
          effort: ride.effort,
          thrill: ride.thrill,
          fast: ride.id === 'coaster' ? fair.dragon.speed : 0,
          distance: at.distanceTo(eye),
        });
      }
    this.fairSound.update(
      dt > 0 && near > 0 && this.save.data.sound,
      near,
      this.graphics.camera,
      this.fairPlaces,
      rides,
      this.graphics.night,
    );
    const coop = this.net.coop;
    fair.robbed =
      this.pearl.robbed || (coop?.id === 'pearl' && coop.phase < coop.phases.length - 1);
    // The dragon has its pearl back: the whole square goes up.
    if (
      this.pearl.dancing ||
      (coop?.id === 'pearl' && coop.phase === coop.phases.length - 1 && !coop.brief)
    )
      fair.celebrate(dt);
    fair.fireworks.onSound ??= (what, at, size) => {
      if (this.save.data.sound)
        this.fairSound.firework(what, at, size, at.distanceTo(this.graphics.camera.position));
    };
  }
  private readonly fairPlaces = {
    stage: new THREE.Vector3(FAIR.x + STAGE.x, FAIR.elevation + 3, FAIR.z + STAGE.z),
    carousel: new THREE.Vector3(FAIR.x - 40, FAIR.elevation + 3, FAIR.z - 31),
    park: new THREE.Vector3(FAIR.x - 72, FAIR.elevation + 1, FAIR.z - 50),
  };
  /** The city's traffic with its drivers still at the wheel. */
  private drivenCars() {
    return this.traffic.drivers
      .map((driver) => driver.vehicle)
      .filter(
        (car) =>
          car === this.victim ||
          (!car.parked && !car.controlled && !car.coasting && !car.netId && !!car.mesh.parent),
      )
      .concat(
        this.race.rivals,
        this.police.driven,
        this.net.copCars.filter((car) => Math.abs(car.speed) > 0.6),
      );
  }
  /** The nearest of the police's jets: how loud, and how fast it is coming. */
  private nearestJet() {
    const eye = this.graphics.camera.position;
    let near = 0,
      closing = 0;
    for (const car of [...this.airPolice.crafts.map((c) => c.car), ...this.net.copCars]) {
      if (car.kind !== 'policejet') continue;
      const distance = car.position.distanceTo(eye);
      const loud = 1 / (1 + (distance / 85) ** 1.5);
      if (loud <= near) continue;
      near = loud;
      closing =
        (car.previousPosition.distanceTo(eye) - distance) /
        Math.max(1, car.previousPosition.distanceTo(car.position));
    }
    return { near, closing };
  }
  /** The loudest aircraft around: how near, how fast it turns and how hard it works. */
  private nearestRotor(): RotorSound | null {
    let best: RotorSound | null = null;
    const eye = this.graphics.camera.position;
    for (const car of [
      ...this.vehicles,
      ...this.airPolice.crafts.map((c) => c.car),
      ...this.net.copCars,
    ]) {
      if (!car.air || car.kind === 'policejet' || car.air.power < 0.02) continue;
      const own = car === this.vehicle || car === this.riding;
      const near = own ? 1 : 1 / (1 + (car.position.distanceTo(eye) / 28) ** 1.4);
      if (near < 0.02 || (best && best.near > near)) continue;
      const load = car.air.effort();
      best = {
        near,
        power: car.air.power,
        load,
        inside: own && this.camera.firstPerson,
        plane: car.kind === 'plane',
      };
    }
    return best;
  }
  /** Cars far from the camera are a few pixels across, usually behind buildings: skip them. */
  private cullVehicles() {
    const eye = this.graphics.camera.position;
    const sight = VEHICLE_SIGHT * VEHICLE_SIGHT;
    // Through a scope the far end of the street is near.
    const reach = Math.max(1, 0.7 / Math.tan((this.graphics.camera.fov * Math.PI) / 360));
    view.reach = reach;
    view.x = eye.x;
    view.z = eye.z;
    this.farCars.begin(this.graphics.night);
    for (const car of this.vehicles) {
      const dx = car.position.x - eye.x,
        dz = car.position.z - eye.z;
      // Aircraft stand out against the sky from much further off.
      const limit = car.air && !car.air.grounded ? sight * 9 : sight;
      const mine = car === this.vehicle || car === this.riding || car === this.boarding.car;
      const away = dx * dx + dz * dz;
      car.mesh.visible = mine || away < limit;
      // Past arm's length of the eye its baked shape will do; a little slack stops flicker.
      const full = (FULL_LONGER.has(car.kind) ? FULL_LONGER_DETAIL : FULL_DETAIL) * reach;
      const near = car.simple ? full - 3 : full;
      // Flashing lights are only on a cruiser's own model.
      car.simple = !mine && !car.siren && away > near * near && this.farCars.draws(car.kind);
      if (!car.simple || !car.mesh.visible) continue;
      car.mesh.updateMatrix();
      if (this.farCars.add(car.kind, car.paint, car.mesh.matrix, Math.sqrt(away) / reach))
        car.mesh.visible = false;
    }
    this.kerbCars.draw(this.farCars, eye, Math.min(2, reach));
    this.farCars.end();
    this.roadGlow.update(this.drivenCars(), eye, this.graphics.night, this.city.power);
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
      (id) => this.net.isCrewmate(id),
    );
    const coop = this.net.coop,
      target = coop?.target;
    // A race lines up where its marker stands: its light would be in everyone's eyes.
    const lined = coop?.id === 'race' && !!target && distance2D(target, this.position) < 45;
    // A gate shows itself, and nobody can pick out a coat through a marker.
    const plain = coop?.marks?.some((m) => m.gate || m.prop === 'podium');
    // Nor does a place to be held or cleared need pointing out to whoever stands in it.
    const held =
      !!target && target.radius > 20 && distance2D(target, this.position) < target.radius;
    // In the car they were to find, it has done its work.
    const found =
      !!coop?.car && !!target && !!this.vehicle && distance2D(target, this.position) < 3;
    if (!target || lined || plain || held || found || coop?.brief) this.coopMark.hide();
    else
      this.coopMark.show(
        { x: target.x, y: this.city.groundAt(target.x, target.z, 50), z: target.z },
        {
          icon: missionIcon(coop!.id),
          color: CREW_COLOR,
          title: coop!.title,
          detail: 'Your crew is headed here',
          radius: target.radius * 0.4,
        },
      );
    this.coopMark.update(dt, camera);
    this.net.plates(
      dt,
      camera,
      this.vehicle ?? this.riding,
      !!(this.vehicle ?? this.riding)?.inSeatView,
      (point) => {
        if (this.briefing.active) return true;
        const way = this.witnessLook.copy(point).sub(camera.position);
        const distance = way.length();
        if (distance < 2) return false;
        way.divideScalar(distance);
        return this.city.rayDistance(camera.position, way, distance) < distance - 1;
      },
    );
  }
  /** The marker the player put on the map, solo or online. */
  private updateOwnMark(dt: number) {
    const marker = this.minimap.waypoint;
    if (!marker || distance2D(marker, this.position) < 20) this.ownMark.hide();
    else
      this.ownMark.show(
        { x: marker.x, y: this.city.groundAt(marker.x, marker.z, 50), z: marker.z },
        { icon: 'marker', color: '#e07dff', title: 'Your marker', radius: 3 },
      );
    this.ownMark.update(dt, this.graphics.camera);
  }
  private readonly listenerForward = new THREE.Vector3();
  /**
   * The player's gun going off, on foot or from a pillion (`from`: its muzzle): the shot,
   * its sound, and everyone around hearing it.
   */
  private shoot(from?: THREE.Vector3) {
    const weapon = this.character.arsenal.weapon;
    this.combat.critical = false;
    const hits = this.combat.landed;
    this.combat.fire(
      this.character,
      this.graphics.camera,
      this.crowd,
      this.city,
      this.monsters,
      from,
    );
    this.audio.attack(weapon);
    // A hit is heard and felt: a dull tick back from the target, and the view leaning in.
    if (this.combat.landed > hits) {
      this.audio.tick(this.combat.lastHit !== 'HIT');
      this.camera.punch(this.combat.lastHit === 'HIT' ? 0.8 : 2.5);
      if (this.combat.headshot) this.audio.critical();
    }
    if (!firearm(weapon)) return;
    const at = this.character.position;
    this.lastShot = this.elapsed;
    this.heists.gunfire(at);
    this.city.fair?.crowd.scare(at);
    this.crowd.scare(at, 35);
    this.wildlife.scare(at, 75);
    for (const agent of this.agents.near(
      at,
      30,
      (a) => a.role !== 'police' && a.role !== 'gang' && a.mode === 'idle',
    ))
      this.agents.provoke(agent);
    if (this.combat.lastShot) this.net.shot(this.combat.lastShot.from, this.combat.lastShot.to);
  }
  /** On a bike's pillion or aboard an aircraft, a gun in hand: the passenger who can shoot. */
  private get gunner() {
    return (
      !this.vehicle &&
      !!this.riding?.open &&
      firearm(this.character.arsenal.weapon) &&
      !this.character.vitals.dead
    );
  }
  private readonly muzzle = new THREE.Vector3();
  /** Where the pillion's shots leave from: the muzzle of the gun they hold. */
  private gunMuzzle(car: Vehicle) {
    const gun = this.occupantGun.children[0];
    if (!gun || !this.occupant?.root.visible) return car.eye(this.muzzle, true);
    gun.updateWorldMatrix(true, false);
    return gun.localToWorld(this.muzzle.fromArray(gun.userData.muzzle ?? [0, 0.1, -0.4]));
  }
  private readonly aimView = new THREE.Vector3();
  /** Where the pillion's gun points, from the camera: round from the bike's heading, and up. */
  private gunnerAim(car: Vehicle) {
    const view = this.graphics.camera.getWorldDirection(this.aimView);
    return {
      yaw: angleDelta(car.angle, Math.atan2(-view.x, -view.z)),
      pitch: Math.asin(THREE.MathUtils.clamp(view.y, -1, 1)),
    };
  }
  /** The player in their seat: the walking character hides while seated, and this sits instead. */
  private occupant: Avatar | null = null;
  private occupantLook = '';
  /** The gun in the seated player's hands, on a bike's pillion; and which one it is. */
  private readonly occupantGun = new THREE.Group();
  private occupantSlot = -1;
  private updateOccupant(dt: number) {
    const car = this.vehicle ?? this.riding;
    const gunner = this.gunner;
    // Not while looking out from the seat (the head would sit on the camera), nor through a scope.
    const scoped = gunner && this.character.aiming && this.character.arsenal.slot === SNIPER;
    if (!car?.referenceModel || !this.assetsReady || car.inSeatView || scoped) {
      if (this.occupant) this.occupant.root.visible = false;
      return;
    }
    const look = JSON.stringify(this.character.appearance);
    if (!this.occupant || look !== this.occupantLook) {
      this.occupant?.dispose();
      this.occupant = new Avatar(this.referenceAssets, this.character.appearance);
      this.occupantLook = look;
      this.occupantSlot = -1;
    }
    const slot = gunner ? this.character.arsenal.slot : -1;
    if (slot !== this.occupantSlot) {
      releaseWeapon(this.occupantGun);
      if (slot >= 0) {
        this.occupantGun.add(weaponModel(WEAPONS[slot], this.referenceAssets));
        this.occupant.mountWeapon(this.occupantGun);
      }
      this.occupantSlot = slot;
    }
    this.occupantGun.visible = gunner;
    this.occupant.root.visible = true;
    let aim: SeatAim | null = null;
    if (gunner) {
      const { yaw, pitch } = this.gunnerAim(car);
      aim = {
        yaw,
        pitch,
        armed: true,
        aiming: true,
        attack: Math.min(1, this.character.attackPose / 0.16),
      };
    }
    seatOccupant(this.occupant, car, this.vehicle ? 0 : this.passengerSeat(car), dt, aim);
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
    if (this.vehicle) this.leaveDriverSeat(true, true);
    this.cancelBoarding();
    const ground = y ?? this.city.groundAt(x, z, 0.5);
    this.character.position.set(x, ground + 0.3, z);
    this.character.stand(ground);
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
      rack: this.rack.open,
      outfit: this.character.appearance.outfit,
      ownedOutfits: [...this.save.data.outfits],
      mannequins: this.boutique.count,
      race: this.race.diagnostics,
      krosto: this.lab?.state ?? null,
      reloading: this.character.arsenal.reloading,
      injuredPedestrians: this.crowd.walkers.filter((w) => w.health > 0 && w.injured).length,
      deadPedestrians: this.crowd.walkers.filter((w) => w.health <= 0).length,
      brokenProps: this.city.props.objects.filter((p) => p.broken).length,
      worldBounds: WORLD,
      elevation: this.vehicle?.position.y ?? this.character.position.y,
      vehicleTypes: [...new Set(this.vehicles.map((v) => v.kind))],
      landmarks: this.city.landmarks.map((l) => ({ name: l.name, kind: l.kind, x: l.x, z: l.z })),
      venues: this.city.venues.map((v) => ({
        id: v.id,
        kind: v.kind,
        name: v.name,
        counter: v.counter,
        door: v.door,
      })),
      player: { x: this.character.position.x, z: this.character.position.z },
      cars: this.vehicles.length,
      pedestrians: this.crowd.count,
      drops: this.pickups.list.length,
      blood: this.blood.counts,
      boarding: this.boarding.active,
      buildings: this.city.buildings.length,
      cash: this.cash,
      wanted: this.wanted.level,
      policeUnits: this.police.units.length,
      agents: this.agents.list.map((a) => ({ role: a.role, mode: a.mode, tag: a.tag })),
      vaultOpen: this.heists.vaultOpen,
      prompt: this.prompt?.text ?? null,
      ladder: this.climb.ladder
        ? {
            name: this.climb.ladder.name,
            feet: this.climb.feet,
            bottom: this.climb.ladder.bottom,
            top: this.climb.ladder.top,
          }
        : null,
      ladders: this.city.ladders.length,
      lifts: this.city.lifts.length,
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
        clock: this.net.clock,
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
        traffic: this.traffic.remote ? 'server' : 'local',
        creatures: this.monsters.remote ? 'server' : 'local',
      },
      hour: this.clockHour,
      quality: this.graphics.quality,
      pixelRatio: this.graphics.pixelRatio,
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
