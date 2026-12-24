import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import type { Appearance } from '../core/Appearance.js';
import { angleDelta, clamp, damp } from '../core/math.js';
import { Avatar } from '../entities/Avatar.js';
import { magazineModel } from '../entities/Magazines.js';
import { releaseWeapon, weaponModel } from '../entities/WeaponModel.js';
import { WEAPONS } from '../game/Weapons.js';

/** What a gun is shown with: nothing, or this many magazines (or all it comes as). */
export interface GunView {
  slot: number;
  gun: boolean;
  magazines: number;
}
/** Seconds the figure faces you, turns, shows its back and turns again. */
const HOLD = 2.6,
  TURN = 1.25,
  CYCLE = (HOLD + TURN) * 2;
const smooth = (t: number) => t * t * (3 - 2 * t);
const CARD = 0x8f8674;

function gradient(top: string, middle: string, bottom: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext('2d')!;
  const fill = g.createLinearGradient(0, 0, 0, 256);
  fill.addColorStop(0, top);
  fill.addColorStop(0.62, middle);
  fill.addColorStop(1, bottom);
  g.fillStyle = fill;
  g.fillRect(0, 0, 512, 256);
  // A pool of light on the wall behind the stand.
  const glow = g.createRadialGradient(200, 118, 10, 200, 118, 210);
  glow.addColorStop(0, 'rgba(255,226,178,.42)');
  glow.addColorStop(1, 'rgba(255,226,178,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, 512, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * A shop's goods on a lit stand, in place of the street while its counter is open: the real
 * gun with its magazines, or the player in each outfit, turning to show front and back.
 * Drawn with the game's own renderer.
 */
export class Showroom {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
  private readonly stand = new THREE.Group();
  private readonly guns = new Map<number, THREE.Group>();
  private readonly magazines = new Map<number, THREE.Group>();
  private readonly clips = [new THREE.Group(), new THREE.Group()];
  private readonly figures: Avatar[] = [];
  private readonly walls: Record<'gun' | 'outfit', THREE.Texture>;
  private readonly pose: THREE.PerspectiveCamera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
  private mode: 'gun' | 'outfit' | null = null;
  private view: GunView | null = null;
  private leaving: THREE.Object3D | null = null;
  private current: THREE.Object3D | null = null;
  private slide = 1;
  private way = 1;
  private time = 0;
  private yaw = 0;
  private tilt = 0;
  private zoom = 1;
  private turning = 0;
  /** Where the buttons sent it; null while it turns by itself. */
  private facing: number | null = null;
  /** Seconds before it goes back to turning by itself after being dragged. */
  private held = 0;
  private figure = 0;
  private readonly pictures = new Map<string, HTMLCanvasElement>();
  constructor(
    private readonly assets: ReferenceAssets,
    environment: THREE.Texture | null,
  ) {
    this.walls = {
      gun: gradient('#14181a', '#2b2a26', '#3a2c1f'),
      outfit: gradient('#2a3f40', '#6f7f75', '#b79a7f'),
    };
    this.scene.environment = environment;
    this.scene.environmentIntensity = 0.7;
    this.scene.add(new THREE.HemisphereLight(0xfff4e2, 0x4a3c30, 1.1));
    for (const [color, power, x, y, z] of [
      [0xfff0d8, 4.6, 2.2, 3, 4.6],
      [0xbfdcff, 4.2, -3.4, 2.4, -1.2],
      [0xffd9a8, 1.6, 1.4, 2.2, -3.2],
    ] as const) {
      const light = new THREE.DirectionalLight(color, power);
      light.position.set(x, y, z);
      this.scene.add(light);
    }
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1.06, 0.12, 72),
      new THREE.MeshStandardMaterial({ color: 0x2c241d, roughness: 0.35, metalness: 0.2 }),
    );
    base.position.y = -0.06;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.01, 0.012, 8, 90).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd48a }),
    );
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(7, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0x3b3026,
        roughness: 0.55,
        transparent: true,
        opacity: 0.55,
      }),
    );
    floor.position.y = -0.125;
    this.stand.add(base, ring, floor);
    this.scene.add(this.stand, ...this.clips);
  }
  get open() {
    return this.mode !== null;
  }
  close() {
    this.mode = null;
    if (this.current) this.current.visible = false;
    if (this.leaving) this.leaving.visible = false;
    this.current = this.leaving = null;
    for (const clip of this.clips) clip.visible = false;
    // The figures go, clothes and all; the guns are few and stay ready.
    for (const figure of this.figures) figure.dispose();
    this.figures.length = 0;
  }
  private enter(mode: 'gun' | 'outfit') {
    if (this.mode === mode) return;
    this.close();
    this.mode = mode;
    this.scene.background = this.walls[mode];
    this.time = this.turning = this.yaw = this.tilt = 0;
    this.zoom = 1;
    this.facing = null;
    this.held = 0;
  }
  /** The next thing comes in from one side as the last leaves by the other. */
  private bring(object: THREE.Object3D, way: number) {
    if (object === this.current) return;
    if (this.leaving && this.leaving !== object) this.leaving.visible = false;
    this.leaving = this.current;
    this.current = object;
    object.visible = true;
    this.slide = this.leaving ? 0 : 1;
    this.way = Math.sign(way) || 1;
    this.turning = 0;
    this.facing = null;
    this.held = 0;
  }
  private gunOf(slot: number) {
    let holder = this.guns.get(slot);
    if (holder) return holder;
    holder = new THREE.Group();
    const model = weaponModel(WEAPONS[slot]!, this.assets);
    model.rotation.y = -Math.PI / 2;
    const middle = new THREE.Group();
    middle.add(model);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    model.position.sub(box.getCenter(new THREE.Vector3()));
    // Every gun fills the stand; small ones are held closer to the eye.
    middle.scale.setScalar(Math.min(1.75 / size.x, 0.95 / size.y, slot === 0 ? 5 : 4.4));
    holder.add(middle);
    // Out of sight until it is chosen: the cards' pictures need it made sooner.
    holder.visible = false;
    this.scene.add(holder);
    this.guns.set(slot, holder);
    return holder;
  }
  private clipOf(slot: number) {
    let model = this.magazines.get(slot);
    if (!model) this.magazines.set(slot, (model = magazineModel(slot)));
    return model;
  }
  gun(view: GunView, way = 1) {
    this.enter('gun');
    if (this.view?.slot !== view.slot || !this.clips[0]!.children.length)
      for (const clip of this.clips) {
        clip.clear();
        clip.add(this.clipOf(view.slot).clone(true));
        clip.scale.setScalar(0.001);
      }
    this.view = view;
    this.bring(this.gunOf(view.slot), way);
  }
  outfit(appearance: Appearance, way = 1) {
    this.enter('outfit');
    while (this.figures.length < 2) {
      const figure = new Avatar(this.assets, appearance);
      figure.root.visible = false;
      this.scene.add(figure.root);
      this.figures.push(figure);
    }
    this.figure = this.current ? 1 - this.figure : 0;
    const figure = this.figures[this.figure]!;
    figure.setAppearance(appearance);
    this.bring(figure.root, way);
  }
  /** Show its front or its back and stay there, or go on turning. */
  face(side: 'front' | 'back' | 'turn') {
    this.held = 0;
    this.facing = side === 'turn' ? null : side === 'front' ? 0 : Math.PI;
    if (side === 'turn') this.turning = HOLD * 0.8;
  }
  /** Drag across the stand to turn it, roll the wheel to come closer. */
  handle(surface: HTMLElement) {
    let from: { x: number; y: number } | null = null;
    surface.addEventListener('pointerdown', (event) => {
      if ((event.target as HTMLElement).closest('button')) return;
      from = { x: event.clientX, y: event.clientY };
      surface.setPointerCapture(event.pointerId);
    });
    surface.addEventListener('pointermove', (event) => {
      if (!from) return;
      this.yaw += (event.clientX - from.x) * 0.011;
      this.tilt = clamp(this.tilt + (event.clientY - from.y) * 0.005, -0.5, 0.7);
      from = { x: event.clientX, y: event.clientY };
      this.held = 3.5;
    });
    const release = () => (from = null);
    surface.addEventListener('pointerup', release);
    surface.addEventListener('pointercancel', release);
    surface.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.zoom = clamp(this.zoom * (1 + event.deltaY * 0.0009), 0.62, 1.25);
      },
      { passive: false },
    );
  }
  /** A card's picture of a gun or an outfit, taken in the next few frames. */
  picture(key: string, what: number | Appearance): HTMLCanvasElement {
    const known = this.pictures.get(key);
    if (known) return known;
    const canvas = document.createElement('canvas');
    canvas.width = typeof what === 'number' ? 300 : 168;
    canvas.height = typeof what === 'number' ? 150 : 210;
    canvas.setAttribute('aria-hidden', 'true');
    this.pictures.set(key, canvas);
    this.wanted.push({ key, what, canvas });
    return canvas;
  }
  private readonly wanted: { key: string; what: number | Appearance; canvas: HTMLCanvasElement }[] =
    [];
  /** Outfit pictures are of the player: taken again when their looks change. */
  forget(prefix: string) {
    for (const key of this.pictures.keys()) if (key.startsWith(prefix)) this.pictures.delete(key);
  }
  private photograph(renderer: THREE.WebGLRenderer) {
    const order = this.wanted.shift();
    if (!order) return;
    const { what, canvas } = order;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(CARD);
    scene.environment = this.scene.environment;
    const key = new THREE.DirectionalLight(0xfff0d8, 3.6);
    key.position.set(1.5, 3, 3);
    scene.add(key, new THREE.HemisphereLight(0xffffff, 0x665544, 1.6));
    const camera = this.pose;
    camera.aspect = canvas.width / canvas.height;
    let done: () => void;
    if (typeof what === 'number') {
      const model = this.gunOf(what).children[0]!.clone(true);
      model.rotation.set(0.12, 0.42, 0);
      scene.add(model);
      camera.position.set(0, 0.1, 2.35);
      camera.lookAt(0, 0, 0);
      done = () => scene.clear();
    } else {
      const figure = new Avatar(this.assets, what);
      figure.pose(0, 0, false, 0, false, 0.4, { clip: 'Idle_Loop', still: true });
      figure.root.rotation.y = Math.PI + 0.35;
      scene.add(figure.root);
      camera.position.set(0, 1.15, 4.1);
      camera.lookAt(0, 0.93, 0);
      done = () => figure.dispose();
    }
    camera.updateProjectionMatrix();
    const ratio = renderer.getPixelRatio();
    const w = canvas.width / ratio,
      h = canvas.height / ratio;
    renderer.setViewport(0, 0, w, h);
    renderer.setScissor(0, 0, w, h);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);
    const source = renderer.domElement;
    canvas
      .getContext('2d')!
      .drawImage(
        source,
        0,
        source.height - canvas.height,
        canvas.width,
        canvas.height,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    done();
  }
  /** `aside`: how much of the screen's right side a panel covers, and its foot (px). */
  render(dt: number, renderer: THREE.WebGLRenderer, aside: { right: number; bottom: number }) {
    const { mode, current } = this;
    if (!mode || !current) return;
    const exposure = renderer.toneMappingExposure;
    renderer.toneMappingExposure = 1;
    renderer.setRenderTarget(null);
    this.photograph(renderer);
    this.time += dt;
    this.slide = Math.min(1, this.slide + dt / 0.55);
    // Turning by itself: front, round to the back, and round again.
    this.held = Math.max(0, this.held - dt);
    if (this.held <= 0) {
      let want = this.facing;
      if (want === null) {
        this.turning = (this.turning + dt) % CYCLE;
        const half = HOLD + TURN,
          t = this.turning % half;
        want = Math.PI * ((this.turning >= half ? 1 : 0) + smooth(clamp((t - HOLD) / TURN, 0, 1)));
        if (mode === 'gun') want += Math.sin(this.time * 0.8) * 0.16 + 0.22;
      }
      this.yaw += angleDelta(this.yaw, want) * Math.min(1, dt * 7);
      this.tilt = damp(this.tilt, 0, 4, dt);
    }
    const s = 1 - (1 - this.slide) ** 3;
    current.position.x = this.way * 3.4 * (1 - s);
    if (this.leaving) {
      this.leaving.position.x = -this.way * 3.4 * s;
      if (this.slide >= 1) {
        this.leaving.visible = false;
        this.leaving = null;
      }
    }
    if (mode === 'gun') this.stageGun(dt, current);
    else {
      for (const figure of this.figures)
        if (figure.root.visible) {
          figure.root.position.y = 0;
          figure.root.rotation.y = Math.PI + this.yaw;
          figure.pose(this.time, 0, false, 0, false, dt);
        }
      this.camera.position.set(0, 1.12 + this.tilt * 1.4, 5.1 * this.zoom);
      this.camera.lookAt(0, 0.9 + (1 - this.zoom) * 0.9, 0);
    }
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.setViewOffset(
      innerWidth,
      innerHeight,
      aside.right / 2,
      aside.bottom / 2,
      innerWidth,
      innerHeight,
    );
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    renderer.render(this.scene, this.camera);
    renderer.toneMappingExposure = exposure;
  }
  private stageGun(dt: number, gun: THREE.Object3D) {
    const view = this.view!;
    const hover = Math.sin(this.time * 1.3) * 0.018;
    // Buying rounds alone, the magazines come forward and the gun stands back.
    const back = view.gun ? 0 : 1;
    gun.position.y = damp(gun.position.y || 0.72, 0.72 + back * 0.12, 6, dt) + hover * dt;
    gun.position.z = damp(gun.position.z, -back * 0.9, 6, dt);
    gun.rotation.set(0.06 + this.tilt, this.yaw, 0);
    this.clips.forEach((clip, i) => {
      const shown = i < view.magazines;
      clip.visible = shown || clip.scale.x > 0.01;
      const size = damp(clip.scale.x, shown ? 1 : 0.001, 9, dt);
      clip.scale.setScalar(size);
      const spread = view.magazines > 1 ? (i ? 0.24 : -0.24) : 0;
      clip.position.set(spread + (view.gun ? 0.1 : 0), 0.0, 0.62);
      clip.rotation.y = this.time * 0.5 + i * 0.6;
    });
    this.camera.position.set(0, 1.35 + this.tilt * 0.6, 4.5 * this.zoom);
    this.camera.lookAt(0, 0.5, 0);
  }
  dispose() {
    this.close();
    for (const holder of this.guns.values()) releaseWeapon(holder);
  }
}
