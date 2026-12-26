import { blank, type Footprint } from '../core/Footprint.js';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { flies, twoWheeled } from '../../shared/protocol.js';
import { clamp, damp, forward } from '../core/math.js';
import type { Controls, Position2D } from '../core/types.js';
import { terrainHeight } from '../world/Terrain.js';
import { VEHICLE_TYPES, type VehicleKind } from './VehicleTypes.js';
import { Cockpit, EYES, type CabinKind } from './Cockpit.js';
import { BIKE_LIME, BikeRig, sportBikeModel } from './SportBike.js';
import { applyLivery, LIVERY_PAINT, markedGeometry } from './Livery.js';
import { policeBikeModel } from './PoliceBike.js';
import type { Aircraft } from './Aircraft.js';
import { helicopterModel, policeHelicopterModel } from './Helicopter.js';
import { JetRig, policeJetModel } from './PoliceJet.js';
import { HelicopterFlight } from './HelicopterFlight.js';
import { planeModel } from './Plane.js';
import { PlaneFlight } from './PlaneFlight.js';
import { ARMY_GREEN, TankRig, enlist, tankModel } from './Tank.js';
import { Gearbox } from './Gearbox.js';
import { HorseRig } from './Horse.js';

/**
 * The photographed cars carry their paint as a mask in the atlas's alpha (255 keeps the
 * photo, 128 is all paint; see vehicle-converter.browser.js). Masked texels take the car's
 * color, shaded by how light the photo is there relative to the body's own color, so
 * panel lines, dents and reflections survive the respray.
 */
const MASKED_PAINT = /* glsl */ `
  vec4 paintTexel = texture2D( map, vMapUv );
  float paintMask = clamp( ( 1.0 - paintTexel.a ) * 2.0, 0.0, 1.0 );
  float paintShade = min( dot( paintTexel.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) / paintBase, 1.6 );
  diffuseColor.rgb = mix( paintTexel.rgb, diffuseColor.rgb * paintShade, paintMask );
`;
/** This car's own copy of a model's paint, in its color. */
function paintMaterial(source: THREE.MeshStandardMaterial, color: number) {
  const paint = source.clone();
  paint.color.setHex(color);
  const base = source.userData.paintBase as number | undefined;
  if (base && paint.map) {
    paint.onBeforeCompile = (shader) => {
      shader.uniforms.paintBase = { value: base };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float paintBase;')
        .replace('#include <map_fragment>', MASKED_PAINT);
    };
    paint.customProgramCacheKey = () => 'masked-paint';
  }
  return paint;
}
const TAXI_YELLOW = 0xf2b81d;
/** The lit TAXI sign on a cab's roof, drawn once. */
let taxiSign: THREE.Mesh | null = null;
function makeTaxiSign() {
  if (taxiSign) return taxiSign.clone();
  let map: THREE.Texture | null = null;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 32;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#ffd23a';
    g.fillRect(0, 0, 128, 32);
    g.fillStyle = '#16130a';
    g.font = 'bold 24px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('TAXI', 64, 17);
    map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
  }
  taxiSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.2, 0.22),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map,
      emissive: 0xffc93a,
      emissiveMap: map,
      emissiveIntensity: 0.55,
      roughness: 0.5,
    }),
  );
  taxiSign.name = 'TAXI_SIGN';
  return taxiSign.clone();
}
const charred = new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: 1 });
const spin = new THREE.Quaternion();
const COLUMN = new THREE.Vector3(0, 0, 1);

const rubber = new THREE.MeshStandardMaterial({ color: 0x12171e, roughness: 0.92 });
const chrome = new THREE.MeshStandardMaterial({ color: 0xa9bdc1, metalness: 0.86, roughness: 0.2 });
const dark = new THREE.MeshStandardMaterial({ color: 0x1a2531, metalness: 0.3, roughness: 0.35 });
const glass = new THREE.MeshPhysicalMaterial({
  color: 0x233e50,
  metalness: 0.55,
  roughness: 0.13,
  clearcoat: 1,
});
const frontLight = new THREE.MeshStandardMaterial({
  color: 0xfff6cf,
  emissive: 0xffe9b1,
  emissiveIntensity: 3,
});
const rearLight = new THREE.MeshStandardMaterial({
  color: 0xfe484d,
  emissive: 0xff2833,
  emissiveIntensity: 2.5,
});
const tireGeometry = new THREE.CylinderGeometry(0.38, 0.38, 0.27, 16).rotateZ(Math.PI / 2);
const beaconGeometry = new THREE.BoxGeometry(0.5, 0.14, 0.26);
const rimGeometry = mergeGeometries([
  new THREE.TorusGeometry(0.235, 0.025, 6, 18).rotateY(Math.PI / 2).toNonIndexed(),
  ...Array.from({ length: 5 }, (_, i) =>
    new THREE.BoxGeometry(0.29, 0.035, 0.41).rotateX((i * Math.PI) / 5).toNonIndexed(),
  ),
])!;
// Contact shading also grounds the cars when dynamic shadows are disabled.
const shadowPixels = new Uint8Array(64 * 64 * 4);
for (let y = 0; y < 64; y++)
  for (let x = 0; x < 64; x++) {
    const radius = Math.hypot((x - 31.5) / 31.5, (y - 31.5) / 31.5);
    shadowPixels[(y * 64 + x) * 4 + 3] = Math.max(0, 1 - radius) ** 1.5 * 135;
  }
const shadowTexture = new THREE.DataTexture(shadowPixels, 64, 64);
shadowTexture.needsUpdate = true;
const contactGeometry = new THREE.PlaneGeometry(3.8, 6.4).rotateX(-Math.PI / 2);
const bikeContactGeometry = new THREE.PlaneGeometry(0.95, 2.7).rotateX(-Math.PI / 2);
const contactMaterial = new THREE.MeshBasicMaterial({
  map: shadowTexture,
  transparent: true,
  depthWrite: false,
});
const bodyMaterials = new Map<number, THREE.MeshPhysicalMaterial>();
function box(w: number, h: number, d: number, x: number, y: number, z: number, rounded = false) {
  return (
    rounded
      ? new RoundedBoxGeometry(w, h, d, 2, 0.09)
      : new THREE.BoxGeometry(w, h, d).toNonIndexed()
  ).translate(x, y, z);
}
const bodyGeometry = mergeGeometries([
  box(2.06, 0.52, 4.55, 0, 0.68, 0, true),
  box(1.94, 0.2, 1.55, 0, 0.98, -1.35, true),
  box(2.02, 0.22, 1.2, 0, 1.0, 1.5, true),
  box(1.56, 0.12, 1.68, 0, 1.63, 0.05, true),
])!;
const trimGeometry = mergeGeometries([
  box(2.06, 0.12, 4.25, 0, 0.43, 0),
  box(1.8, 0.13, 0.07, 0, 0.56, -2.3),
  box(1.6, 0.17, 0.08, 0, 0.58, 2.3),
  box(2.06, 0.1, 0.43, 0, 1.27, 1.98),
  box(0.13, 0.3, 0.14, -0.7, 1.13, 1.98),
  box(0.13, 0.3, 0.14, 0.7, 1.13, 1.98),
  box(0.23, 0.12, 0.3, -1.12, 1.15, -0.6),
  box(0.23, 0.12, 0.3, 1.12, 1.15, -0.6),
])!;
function cabinGeometry() {
  const vertices = [
    -0.91, 1, -1.15, 0.91, 1, -1.15, 0.77, 1.58, -0.67, -0.77, 1.58, -0.67, -0.91, 1, 1.13, 0.91, 1,
    1.13, 0.77, 1.58, 0.83, -0.77, 1.58, 0.83,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex([
    0, 2, 1, 0, 3, 2, 1, 2, 6, 1, 6, 5, 5, 6, 7, 5, 7, 4, 4, 7, 3, 4, 3, 0, 3, 7, 6, 3, 6, 2,
  ]);
  g.computeVertexNormals();
  return g;
}
const cabin = cabinGeometry();
const headlights = mergeGeometries([
  box(0.65, 0.13, 0.06, -0.64, 0.88, -2.29),
  box(0.65, 0.13, 0.06, 0.64, 0.88, -2.29),
])!;
const taillights = mergeGeometries([
  box(0.78, 0.11, 0.06, -0.57, 0.92, 2.29),
  box(0.78, 0.11, 0.06, 0.57, 0.92, 2.29),
])!;

type GroundHeight = (x: number, z: number) => number;
/** The parts of the world a car needs: collisions, plus floors and ramps when present. */
export interface VehicleWorld {
  resolve(
    position: Position2D,
    radius: number,
    speed?: number,
    direction?: number,
    y?: number,
  ): boolean;
  /** Move a car's footprint out of everything solid; true when it touched something. */
  resolveFootprint?(footprint: Footprint, speed?: number, direction?: number, y?: number): boolean;
  groundAt?(x: number, z: number, y: number, step?: number): number;
  /** The ground without what is laid on it, and the paving on its own (see City). */
  bareGround?(x: number, z: number, y: number, step?: number): number;
  readonly paving?: { top(x: number, z: number): number };
  /** An aircraft's hull, from `y` up to `rise` above it, against everything that tall. */
  resolveHull?(hull: Footprint, y: number, rise: number): boolean;
  /** What an aircraft at height `y` would come down on: ground, roof or the sea. */
  deckAt?(x: number, z: number, y: number): number;
  /** The sea's surface here, if there is sea. */
  sea?(x: number, z: number): number | undefined;
}

/** Kinds modelled in code: they never need a stand-in or a download. */
const CODED: Partial<Record<VehicleKind, () => THREE.Group>> = {
  motorcycle: sportBikeModel,
  policebike: policeBikeModel,
  helicopter: helicopterModel,
  plane: planeModel,
  panzer: tankModel,
  policeheli: policeHelicopterModel,
  policejet: policeJetModel,
};

/** Where the lights on the roof stand: out from the middle, over the roof, and along it. */
const BEACONS: Partial<Record<VehicleKind, { x: number; y: number; z?: number }>> = {
  police: { x: 0.36, y: -0.06 },
  ambulance: { x: 0.78, y: 0.06, z: -1.05 },
  interceptor: { x: 0.3, y: 0.05 },
  swat: { x: 0.6, y: 0.05, z: -0.6 },
};

export class Vehicle {
  readonly mesh = new THREE.Group();
  readonly body = new THREE.Group();
  readonly wheels: THREE.Object3D[] = [];
  referenceModel = false;
  private readonly paintColor: number;
  readonly position = this.mesh.position;
  readonly previousPosition = new THREE.Vector3();
  readonly rider = new THREE.Group();
  readonly emergencyLights: THREE.Mesh[] = [];
  siren = false;
  private lightTime = 0;
  readonly specs;
  get radius() {
    return this.specs.radius;
  }
  get length() {
    return this.specs.length;
  }
  get halfWidth() {
    return this.specs.width / 2;
  }
  /** The car's rectangle on the ground, where it is now. */
  footprint(out: Footprint = blank()) {
    out.x = this.position.x;
    out.z = this.position.z;
    out.angle = this.angle;
    if (this.air) {
      // An aircraft's tail reaches further back than its nose does forward.
      out.x += Math.sin(this.angle) * this.air.centre;
      out.z += Math.cos(this.angle) * this.air.centre;
    }
    out.halfLength = this.specs.length / 2;
    out.halfWidth = this.specs.width / 2;
    return out;
  }
  private readonly shape = blank();
  speed = 0;
  angle = 0;
  velocity = new THREE.Vector2();
  steering = 0;
  nitro = 100;
  boosting = false;
  controlled = false;
  parked = false;
  collisionCooldown = 0;
  verticalSpeed = 0;
  airborne = false;
  /** Downward speed of a landing during the last update, in m/s; 0 when none. */
  landingImpact = 0;
  /** The shared car's id once it is online: everyone in the world sees it. */
  netId: string | null = null;
  /** Online: the car someone else is driving, moved by their updates, not by physics here. */
  remote = false;
  /** Far enough off to be drawn by FarCars instead of its own model. */
  simple = false;
  /** The color it is seen in, whatever it was asked for. */
  get paint() {
    return this.kind === 'taxi' ? TAXI_YELLOW : this.paintColor;
  }
  /** Paint color, exposed for network snapshots of the player's ride. */
  get color() {
    return this.paintColor;
  }
  /** Its make and model; a horse answers to its own name. */
  get name(): string {
    return this.horse?.spec?.name.toUpperCase() ?? this.specs.name;
  }
  readonly id: number;
  constructor(
    scene: THREE.Scene,
    id: number,
    color: number,
    position: Position2D,
    angle = 0,
    readonly kind: VehicleKind = 'sports',
  ) {
    this.id = id;
    // Every bike wears the same lime livery.
    if (kind === 'motorcycle') color = BIKE_LIME;
    this.paintColor = color;
    this.specs = VEHICLE_TYPES[kind];
    if (kind === 'ambulance') color = 0xf1f2e9;
    if (kind === 'police') color = 0x15212b;
    if (kind === 'interceptor' || kind === 'swat' || kind === 'policebike')
      color = LIVERY_PAINT[kind];
    if (!bodyMaterials.has(color))
      bodyMaterials.set(
        color,
        new THREE.MeshPhysicalMaterial({
          color,
          metalness: 0.62,
          roughness: 0.24,
          clearcoat: 1,
          clearcoatRoughness: 0.16,
        }),
      );
    const coded = CODED[kind];
    const living = kind === 'horse';
    if (kind !== 'ambulance' && !coded && !living) {
      for (const [geometry, material] of [
        [bodyGeometry, bodyMaterials.get(color)!],
        [trimGeometry, dark],
        [cabin, glass],
        [headlights, frontLight],
        [taillights, rearLight],
      ] as const) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.body.add(mesh);
      }
    }
    const detail = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      parent: THREE.Object3D = this.body,
    ) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const paint = bodyMaterials.get(color)!;
    if (kind === 'ambulance') {
      detail(2.35, 0.5, 5.6, 0, 0.65, 0.3, paint);
      detail(2.3, 2.3, 3.5, 0, 1.9, 1.25, paint);
      detail(2.1, 1.4, 1.8, 0, 1.5, -1.35, paint);
      detail(1.9, 0.7, 0.08, 0, 1.9, -2.27, glass);
      for (const side of [-1, 1]) {
        detail(0.04, 0.32, 5, side * 1.18, 1.25, 0.3, rearLight);
        detail(0.05, 1.0, 0.28, side * 1.18, 2.25, 1.2, rearLight);
        detail(0.05, 0.28, 1.0, side * 1.18, 2.25, 1.2, rearLight);
        detail(0.5, 0.25, 0.1, side * 0.7, 0.9, -2.53, frontLight);
      }
      detail(0.06, 1.8, 0.08, 0, 2, 3.03, dark);
    } else if (kind === 'police') {
      for (const side of [-1, 1]) detail(0.04, 0.55, 1.8, side * 1.04, 0.8, 0, frontLight);
      detail(2.1, 0.35, 0.15, 0, 0.6, -2.5, dark);
    }
    if (kind === 'police' || kind === 'ambulance' || kind === 'interceptor' || kind === 'swat') {
      for (const side of [-1, 1]) {
        const mat = new THREE.MeshStandardMaterial({
          color: side < 0 ? 0x3388ff : 0xff3344,
          emissive: side < 0 ? 0x2266ff : 0xff2233,
        });
        const light = detail(
          0.65,
          0.22,
          0.4,
          side * 0.5,
          kind === 'ambulance' ? 3.16 : 1.82,
          0,
          mat,
        );
        this.emergencyLights.push(light);
      }
    }
    // The bike is modelled in code, so it never needs a stand-in.
    for (const x of coded || living ? [] : [-1.03, 1.03])
      for (const z of [-1.4, 1.42]) {
        const wheel = new THREE.Mesh(tireGeometry, rubber);
        wheel.position.set(x, 0.41, z);
        wheel.castShadow = true;
        wheel.add(new THREE.Mesh(rimGeometry, chrome));
        this.mesh.add(wheel);
        this.wheels.push(wheel);
      }
    const contact = new THREE.Mesh(
      twoWheeled(kind) || living ? bikeContactGeometry : contactGeometry,
      contactMaterial,
    );
    contact.position.y = -0.015;
    this.mesh.add(contact, this.body);
    this.position.set(position.x, terrainHeight(position.x, position.z) + 0.05, position.z);
    this.previousPosition.copy(this.position);
    this.angle = angle;
    this.mesh.rotation.y = angle;
    scene.add(this.mesh);
    if (coded) this.useModel(coded());
    if (twoWheeled(kind)) this.gearbox = new Gearbox();
    if (living) this.horse = new HorseRig(this);
  }
  /** How it flies, and its rotors and gauges; null for everything on wheels. */
  air: Aircraft | null = null;
  /** A tank's turret, tracks and armor; null for everything else. */
  armor: TankRig | null = null;
  /** A horse, and how it goes; null for every machine. */
  horse: HorseRig | null = null;
  /** Got into over the side: there is no door to open. */
  get open() {
    return !!this.bike || !!this.air || !!this.armor || !!this.horse;
  }
  /** A sport bike's moving parts (steering, wheels, stand, lean); null on four wheels. */
  bike: BikeRig | null = null;
  /** A bike's gears and revs, for its engine note and its dash. */
  gearbox: Gearbox | null = null;
  /** Braking this update, for the bike's brake light and dive. */
  private braking = false;
  /** The rider's throttle this update, 0 to 1; null when this game does not know it. */
  private throttle: number | null = null;
  private cockpit: Cockpit | null = null;
  private seatView = false;
  /** First-person seat view is on; a seated rider would block the camera. */
  get inSeatView() {
    return this.seatView;
  }
  /** Where a model's driver sits, relative to the cabin's default eye; zero until loaded. */
  private readonly eyeOffset = new THREE.Vector3();
  private wheelRadius = 0.38;
  /** The model's steering wheel, turned with the steering; its resting orientation. */
  private steeringWheel: THREE.Object3D | null = null;
  private readonly steeringRest = new THREE.Quaternion();
  /** The interior shown by the first-person camera. */
  get cabin(): CabinKind {
    if (twoWheeled(this.kind) || this.horse) return 'bike';
    if (this.kind === 'ambulance') return 'van';
    if (!this.referenceModel) return 'car';
    // The Audi and the Ferrari 458 have textured cabins that only lack live dials; the
    // photographed cars' cabins are complete, steering wheel and all.
    if (this.kind === 'sports' || this.specs.model === 'ferrari') return 'reference';
    return this.steeringWheel ? 'modeled' : 'car';
  }
  /** Show the driver's-seat interior for the first-person camera, or put it away. */
  setSeatView(on: boolean) {
    if (on === this.seatView) return;
    this.seatView = on;
    // The bike's own model is its cockpit: tank, bars, screen and a live dash.
    if (on && !this.cockpit && !this.open) {
      this.cockpit = new Cockpit(this.cabin, this.body.scale);
      this.cockpit.group.position.copy(this.eyeOffset);
      this.body.add(this.cockpit.group);
    }
    if (this.cockpit) this.cockpit.group.visible = on;
    // A rider's head would sit right on the camera.
    if (!this.referenceModel) this.rider.visible = !on;
    // The van's windshield is an opaque tinted slab; from the cab you look through it.
    if (this.kind === 'ambulance')
      this.body.traverse((object) => {
        if (object instanceof THREE.Mesh && object.material === glass) object.visible = !on;
      });
  }
  /** World position of the driver's eyes (or the front passenger's), following the body. */
  eye(target: THREE.Vector3, passenger = false) {
    this.body.updateWorldMatrix(true, false);
    return this.seatEye(passenger ? 1 : 0, target).applyMatrix4(this.body.matrixWorld);
  }
  /**
   * Where a seat's eyes are in the body's own frame: 0 is the driver's, 1 the front
   * passenger's (a motorcycle's pillion), 2 and 3 the back seats.
   */
  seatEye(seat: number, target: THREE.Vector3) {
    if (this.bike) return this.bike.point(seat ? 'EYE_PILLION' : 'EYE_RIDER', target);
    if (this.horse) return this.horse.point(seat ? 'EYE_PILLION' : 'EYE_RIDER', target);
    if (this.air) return this.air.point(`EYE_${seat}`, target);
    // The driver is down inside; a passenger stands in the open hatch, round with the turret.
    if (this.armor) {
      const { yaw } = this.armor;
      if (!seat) return target.set(0, 1.25, -1.4);
      return target.set(
        -0.52 * Math.cos(yaw) + 0.32 * Math.sin(yaw),
        2.72,
        0.2 + 0.52 * Math.sin(yaw) + 0.32 * Math.cos(yaw),
      );
    }
    target.copy(EYES[this.cabin]).add(this.eyeOffset);
    if (seat % 2) target.x = -target.x;
    if (seat >= 2) {
      target.y -= 0.04;
      target.z += 0.7;
    }
    return target;
  }
  updateCockpit(dt: number) {
    this.cockpit?.update(dt, this.steering, this.speed, this.specs.speed, this.boosting);
  }

  /**
   * Swap the placeholder body for the kind's imported model: paint takes this car's
   * color, the wheels become spinning pivots, emergency beacons sit on the roof and the
   * first-person seat moves to the model's cabin.
   */
  useModel(source: THREE.Group) {
    if (this.referenceModel || this.horse) return;
    for (const child of [...this.body.children]) this.body.remove(child);
    this.emergencyLights.length = 0;
    this.cockpit = null;
    this.seatView = false;
    this.body.scale.set(1, 1, 1);
    this.wheels.forEach((wheel) => wheel.removeFromParent());
    this.wheels.length = 0;
    const model = source.clone(true);
    const bike = twoWheeled(this.kind);
    const marked =
      this.kind === 'interceptor' || this.kind === 'swat' || this.kind === 'policebike'
        ? this.kind
        : null;
    const paintable = this.kind !== 'police' && this.kind !== 'ambulance';
    // One copy of the paint per car, shared by its body, doors and wheels.
    let paint: THREE.MeshStandardMaterial | null = null;
    let signed: THREE.MeshStandardMaterial | null = null;
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      // The bike's model already says which of its parts are big enough to cast a shadow.
      if (!bike) object.castShadow = true;
      object.receiveShadow = true;
      const material = object.material as THREE.MeshStandardMaterial;
      if (material.name === 'paint' && paintable) {
        // Wheels painted with the body carry no markings.
        const wheel = !!marked && /^WHEEL/.test(object.name + (object.parent?.name ?? ''));
        if (marked && !wheel) {
          object.geometry = markedGeometry(object.geometry as THREE.BufferGeometry);
          signed ??= applyLivery(paintMaterial(material, LIVERY_PAINT[marked]), marked);
          object.material = signed;
          return;
        }
        paint ??= paintMaterial(material, this.kind === 'taxi' ? TAXI_YELLOW : this.paintColor);
        object.material = paint;
      }
    });
    // A bike's bars are turned by its rig, not as a steering wheel.
    this.steeringWheel = bike ? null : (model.getObjectByName('STEERING') ?? null);
    if (this.steeringWheel) this.steeringRest.copy(this.steeringWheel.quaternion);
    // Exported wheel coordinates are in the same meter-based frame as the body.
    const wheels: THREE.Object3D[] = [];
    model.traverse((object) => {
      if (/^WHEEL_(FL|FR|RL|RR|F|R)$/.test(object.name)) wheels.push(object);
    });
    if (bike) {
      // A bike's wheels stay in its body, so they lean with it; the front turns with the bars.
      this.bike = new BikeRig(model, this.body);
      this.wheels.push(this.bike.front, this.bike.rear);
    } else
      for (const wheel of wheels) {
        wheel.removeFromParent();
        this.mesh.add(wheel);
        this.wheels.push(wheel);
      }
    // glTF extras land on the exported root node, the scene's only child.
    const data = { ...source.userData, ...source.children[0]?.userData } as {
      wheelRadius?: number;
      roof?: number[];
      size?: number[];
    };
    if (data.wheelRadius) this.wheelRadius = data.wheelRadius;
    const roof = new THREE.Vector3().fromArray(data.roof ?? [0, 1.3, 0]);
    const width = data.size?.[0] ?? 1.9;
    // The driver sits on the left, just under the roof's highest point; in a modeled cabin,
    // behind the steering wheel.
    const wheel = this.steeringWheel?.position;
    const eye = wheel
      ? new THREE.Vector3(wheel.x, wheel.y + 0.4, wheel.z + 0.5)
      : this.kind === 'ambulance'
        ? new THREE.Vector3(-0.5, 1.86, -1.75)
        : this.bike
          ? this.bike.point('EYE_RIDER', new THREE.Vector3())
          : this.kind === 'sports'
            ? EYES.reference.clone()
            : new THREE.Vector3(
                -width * 0.19,
                roof.y - (this.kind === 'police' ? 0.36 : 0.27),
                roof.z + 0.08,
              );
    this.eyeOffset.copy(eye).sub(EYES[this.cabin]);
    const lights = BEACONS[this.kind];
    if (lights) {
      for (const side of [-1, 1]) {
        const light = new THREE.Mesh(
          beaconGeometry,
          new THREE.MeshStandardMaterial({
            color: side < 0 ? 0x3388ff : 0xff3344,
            emissive: side < 0 ? 0x2266ff : 0xff2233,
            transparent: true,
            opacity: 0.85,
          }),
        );
        light.position.set(side * lights.x, roof.y + lights.y, lights.z ?? roof.z);
        this.body.add(light);
        this.emergencyLights.push(light);
      }
    }
    if (this.kind === 'panzer' && this.paintColor === ARMY_GREEN) enlist(model);
    else if (this.kind === 'policebike' || this.kind === 'panzer')
      model.traverse((object) => {
        if (!(object instanceof THREE.Mesh) || !object.name.startsWith('BEACON')) return;
        object.material = (object.material as THREE.Material).clone();
        this.emergencyLights.push(object);
      });
    if (this.kind === 'taxi') {
      const sign = makeTaxiSign();
      sign.position.set(roof.x, roof.y + 0.09, roof.z + 0.1);
      model.add(sign);
    }
    this.rider.visible = false;
    this.body.add(model);
    this.model = model;
    if (flies(this.kind)) {
      const Flight =
        this.kind === 'plane' ? PlaneFlight : this.kind === 'policejet' ? JetRig : HelicopterFlight;
      this.air = new Flight(this, model);
      // Skids and wheels stand on the paving as drawn, a little over the ground.
      this.body.position.y = 0.08;
    }
    if (this.kind === 'panzer') this.armor = new TankRig(model);
    this.referenceModel = true;
  }
  private model: THREE.Object3D | null = null;
  /** Part of the imported body itself, rather than something added to the car or in it. */
  isBodywork(part: THREE.Object3D) {
    for (let node: THREE.Object3D | null = part; node; node = node.parent) {
      if (node === this.steeringWheel) return false;
      if (node === this.model) return true;
    }
    return false;
  }
  /** Rolling on with nobody at the wheel, after its driver jumped out. */
  coasting = false;
  /** How hard it last hit something (m/s into it), and whether it is rubbing along a wall. */
  impact = 0;
  scraping = false;
  /**
   * Pushed (x, z) out of a wall: at a shallow angle the car rubs along it, losing what
   * speed it had into the wall and turning to follow it, rather than bouncing off. False
   * when it hit too squarely for that.
   */
  private scrape(x: number, z: number) {
    const push = Math.hypot(x, z),
      pace = this.velocity.length();
    if (push < 1e-6) return false;
    const nx = x / push,
      nz = z / push;
    const into = -(this.velocity.x * nx + this.velocity.y * nz);
    if (into <= 0.01) return true;
    if (into > pace * 0.62 || into > 14) return false;
    this.velocity.x += nx * into;
    this.velocity.y += nz * into;
    const way = forward(this.angle);
    // Turned toward the wall's own direction, the way it is going.
    const heading = Math.sign(this.speed) || 1;
    const toward = way.x * heading * nx + way.z * heading * nz;
    if (toward < 0) {
      const side = way.x * nz - way.z * nx;
      this.angle -= Math.sign(side || 1) * heading * Math.min(0.05, -toward * 0.16);
    }
    this.speed *= 1 - Math.min(0.3, (into / Math.max(pace, 1)) * 0.3);
    this.impact = into;
    this.scraping = true;
    return true;
  }
  /** What the engine, the brakes and the wheel do to its speed and heading this step. */
  private drive(dt: number, input: Controls) {
    this.boosting =
      !this.armor &&
      input.boost &&
      input.throttle > 0 &&
      this.nitro > 0 &&
      this.speed > 3 &&
      !input.brake;
    this.nitro = clamp(this.nitro + (this.boosting ? -27 : 10) * dt, 0, 100);
    const maxSpeed = this.specs.speed + (this.boosting ? 20 : 0);
    if (input.throttle > 0)
      this.speed +=
        (this.speed < 0
          ? 30
          : this.boosting
            ? this.specs.acceleration + 10
            : this.specs.acceleration) * dt;
    else if (input.throttle < 0) this.speed -= (this.speed > 0 ? 33 : 10) * dt;
    else this.speed = damp(this.speed, 0, 0.38, dt);
    this.speed = clamp(this.speed, this.armor ? -6 : -13, maxSpeed);
    if (input.brake) this.speed = damp(this.speed, 0, 1.7, dt);
    this.speed -= this.speed * Math.abs(this.speed) * 0.0014 * dt;
    this.steering = damp(this.steering, input.steer, 7, dt);
    // Tracks turn a tank on the spot.
    const bite = this.armor
      ? this.speed < -0.5
        ? -0.8
        : 1 - 0.35 * clamp(this.speed / 17, 0, 1)
      : clamp(this.speed / 9, -1, 1);
    const turn =
      ((input.brake ? this.specs.handling * 1.6 : this.specs.handling) * this.steering * bite) /
      (1 + Math.abs(this.speed) * 0.016);
    this.angle += turn * dt;
  }
  update(dt: number, input: Controls, city: VehicleWorld): boolean {
    this.landingImpact = 0;
    this.impact = 0;
    this.scraping = false;
    this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    this.previousPosition.copy(this.position);
    if (this.air) return this.air.fly(dt, input, city);
    const beforeSpeed = this.speed;
    if (this.horse) this.horse.go(dt, input);
    else this.drive(dt, input);
    const direction = forward(this.angle);
    const grip = input.brake && !this.horse ? 2.4 : 9;
    this.velocity.x = damp(this.velocity.x, direction.x * this.speed, grip, dt);
    this.velocity.y = damp(this.velocity.y, direction.z * this.speed, grip, dt);
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.y * dt;
    const floor = this.position.y - 0.05;
    let hit = false;
    if (city.resolveFootprint) {
      // The car's exact rectangle against walls and props: it fits any gap it is narrower than.
      const shape = this.footprint(this.shape);
      const { x, z } = shape;
      shape.kept = 1;
      hit = city.resolveFootprint(shape, this.speed, this.angle, floor);
      this.position.x += shape.x - x;
      this.position.z += shape.z - z;
      if (shape.kept < 1 && !this.armor) {
        this.speed *= shape.kept;
        this.velocity.multiplyScalar(shape.kept);
      }
      if (hit && this.scrape(shape.x - x, shape.z - z)) hit = false;
    } else hit = city.resolve(this.position, this.radius, this.speed, this.angle, floor);
    // Without footprints, resolve both ends so the nose and tail cannot enter walls.
    for (const side of city.resolveFootprint ? [] : [-1, 1]) {
      const reach = Math.max(0, this.length / 2 - this.radius);
      const probe = {
        x: this.position.x + direction.x * reach * side,
        z: this.position.z + direction.z * reach * side,
      };
      const before = { ...probe };
      if (city.resolve(probe, this.radius, this.speed, this.angle, floor)) {
        this.position.x += probe.x - before.x;
        this.position.z += probe.z - before.z;
        hit = true;
      }
    }
    if (hit) {
      this.impact = Math.abs(this.speed);
      // A horse pulls up at a wall; a car bounces off it.
      this.speed *= this.horse ? 0.15 : -0.28;
      this.velocity.multiplyScalar(this.horse ? 0.1 : -0.2);
    }
    this.fall(dt, city);
    if (this.horse) return hit;
    this.braking = input.brake || (input.throttle < 0 && this.speed > 0.5);
    this.throttle = input.throttle > 0 && !input.brake ? input.throttle : 0;
    // A bike's rig leans and pitches its body itself.
    if (!this.bike) {
      this.body.rotation.z = damp(this.body.rotation.z, this.steering * this.speed * 0.0018, 7, dt);
      this.body.rotation.x = damp(
        this.body.rotation.x,
        clamp((this.speed - beforeSpeed) * 0.01, -0.045, 0.045),
        7,
        dt,
      );
    }
    this.animate(dt);
    return hit;
  }
  /**
   * Vertical motion: the car follows terrain, ramps and garage floors, but leaves the
   * ground when it drives off a drop, then lands with an impact speed the game turns
   * into fall damage. Collisions with walls never hurt the driver.
   */
  private fall(dt: number, city: VehicleWorld) {
    const feet = this.position.y - 0.05;
    const ground = (x: number, z: number) =>
      city.bareGround?.(x, z, feet, 0.9) ?? city.groundAt?.(x, z, feet, 0.9) ?? terrainHeight(x, z);
    const paving = city.paving && ((x: number, z: number) => city.paving!.top(x, z));
    // Kerbs lift the car but do not throw it: its flight is worked out without them.
    if (this.position.y !== this.settled && paving) {
      // Put here by something else (a mission, the network): on the paving, or above it.
      const rise = this.rise(ground, paving);
      const over = feet - ground(this.position.x, this.position.z);
      this.kerb = Math.min(rise, Math.max(0, over));
    }
    this.position.y -= this.kerb;
    const below = ground(this.position.x, this.position.z) + 0.05;
    const ballistic = this.position.y + this.verticalSpeed * dt - 9.5 * dt * dt;
    if (this.airborne || below < ballistic - 0.08) {
      this.airborne = true;
      this.verticalSpeed -= 19 * dt;
      this.position.y += this.verticalSpeed * dt;
      // Pitch the nose down gently in flight; the landing realigns it with the ground.
      this.mesh.rotation.set(
        damp(this.mesh.rotation.x, this.horse ? 0 : -0.25, 1.2, dt),
        this.angle,
        damp(this.mesh.rotation.z, 0, 2, dt),
        'YXZ',
      );
      this.kerb = paving ? this.rise(ground, paving) : 0;
      if (this.position.y <= below) {
        this.landingImpact = Math.max(0, -this.verticalSpeed);
        this.airborne = false;
        this.verticalSpeed = 0;
        this.alignToGround(ground, paving);
      } else this.position.y += this.kerb;
      this.settled = this.position.y;
      return;
    }
    const previous = this.position.y;
    this.alignToGround(ground, paving);
    this.verticalSpeed = clamp((this.position.y - this.kerb - previous) / dt, -40, 25);
    this.settled = this.position.y;
  }
  /** How far the paving under it holds the car above the bare ground. */
  private kerb = 0;
  /** The height this left the car at: anything else means it has been moved since. */
  private settled = NaN;
  /** The paving's height over the ground, taken where the axles are. */
  private rise(ground: GroundHeight, paving: GroundHeight) {
    const f = forward(this.angle);
    let total = 0;
    for (const reach of [-1.3, 1.3]) {
      const x = this.position.x + f.x * reach,
        z = this.position.z + f.z * reach;
      total += Math.max(0, paving(x, z) - ground(x, z));
    }
    return total / 2;
  }
  /**
   * Turn the body to `angle` and tilt it to the slope under it, keeping its height: for
   * cars placed from network updates. Without this a remote car keeps the heading it had
   * when it first appeared, so it slides sideways as its driver turns.
   */
  orient(ground: GroundHeight = terrainHeight) {
    // In the air it is tilted as its pilot has it, not as the ground lies.
    if (this.air && !this.air.grounded) return this.air.pose();
    this.orientTo(ground);
  }
  private orientTo(ground: GroundHeight) {
    const f = forward(this.angle),
      x = this.position.x,
      z = this.position.z;
    const slope = (ground(x + f.x * 2, z + f.z * 2) - ground(x - f.x * 2, z - f.z * 2)) / 4;
    const roll =
      (ground(x + Math.cos(this.angle), z - Math.sin(this.angle)) -
        ground(x - Math.cos(this.angle), z + Math.sin(this.angle))) /
      2;
    // On four legs it stands upright across a slope.
    this.mesh.rotation.set(Math.atan(slope), this.angle, this.horse ? 0 : Math.atan(roll), 'YXZ');
  }
  /** Set the car down on the ground here, and on whatever `paving` lies on it. */
  alignToGround(bare: GroundHeight = terrainHeight, paving?: GroundHeight) {
    this.kerb = paving ? this.rise(bare, paving) : 0;
    this.position.y = bare(this.position.x, this.position.z) + 0.05 + this.kerb;
    this.orientTo(paving ? (x, z) => Math.max(bare(x, z), paving(x, z)) : bare);
  }
  animate(dt: number) {
    this.lightTime += dt;
    if (this.air) return this.air.animate(dt);
    // The game moves a horse's legs once a frame, ridden or not (Game.tendHorses).
    if (this.horse) return;
    if (!this.referenceModel) this.rider.visible = !this.parked || this.controlled;
    this.emergencyLights.forEach((light, i) => {
      (light.material as THREE.MeshStandardMaterial).emissiveIntensity =
        this.siren && Math.floor(this.lightTime * 8) % 2 === i % 2 ? 6 : 0.15;
    });
    if (this.armor) {
      const turned = Math.atan2(
        Math.sin(this.angle - this.lastHeading),
        Math.cos(this.angle - this.lastHeading),
      );
      this.lastHeading = this.angle;
      const manned = this.controlled || !this.parked || this.remote;
      this.armor.update(dt, this.speed, dt > 0 ? clamp(turned / dt, -2, 2) : 0, manned);
      return;
    }
    if (this.bike) {
      this.bike.update(dt, {
        speed: this.speed,
        steering: this.steering,
        angle: this.angle,
        parked: this.parked,
        controlled: this.controlled,
        coasting: this.coasting,
        braking: this.braking,
      });
      if (this.gearbox && this.controlled)
        this.gearbox.update(dt, this.speed, this.throttle, this.specs.acceleration);
      else if (this.gearbox && !this.parked)
        this.gearbox.update(dt, this.speed, this.coasting ? 0 : null, this.specs.acceleration);
      this.bike.dashboard(
        this.speed,
        this.gearbox,
        dt,
        (this.controlled || !this.parked) && !this.coasting && this.mesh.visible,
      );
      // Only the player's own updates know the brakes and throttle; others' bikes judge by
      // the slowing and the pull.
      this.braking = false;
      this.throttle = null;
    } else
      for (const wheel of this.wheels) {
        wheel.rotation.x -= (this.speed * dt) / this.wheelRadius;
        if (wheel.position.z < 0) wheel.rotation.y = this.steering * 0.28;
      }
    if (this.steeringWheel && this.controlled)
      this.steeringWheel.quaternion
        .copy(this.steeringRest)
        .multiply(spin.setFromAxisAngle(COLUMN, this.steering * 2.3));
  }
  private lastHeading = 0;
  /** Burnt out: black all over, its lights dead. */
  char() {
    this.siren = false;
    this.body.traverse((object) => {
      if (object instanceof THREE.Mesh) object.material = charred;
    });
  }
  stop() {
    this.speed = 0;
    this.velocity.set(0, 0);
    this.boosting = false;
    this.steering = 0;
  }
  teleport(position: Position2D, angle = 0) {
    this.stop();
    this.verticalSpeed = 0;
    this.airborne = false;
    this.kerb = 0;
    this.air?.reset();
    this.armor?.reset();
    this.position.set(position.x, terrainHeight(position.x, position.z) + 0.05, position.z);
    this.previousPosition.copy(this.position);
    this.angle = angle;
    this.alignToGround();
  }
}
