import * as THREE from 'three';

export interface PlateState {
  name: string;
  crewmate: boolean;
  speaking: boolean;
  passive: boolean;
  wanted: number;
  /** 0 to 100: a bar appears under the name once they are hurt. */
  health: number;
}

const WIDTH = 512,
  HEIGHT = 112;
const FONT = "'Jost Variable', Jost, 'Helvetica Neue', Arial, sans-serif";
/** Height of a plate on screen, as a share of the view's, near by and far away. */
const NEAR_SIZE = 0.052,
  FAR_SIZE = 0.03;
/** Names fade out over this stretch (m); a crewmate's stays readable much further. */
const FADE = [55, 80] as const,
  CREW_FADE = [350, 450] as const;

/**
 * The name over another player's head. It hangs from the head as drawn this very frame (so
 * it neither trails nor shakes, on foot or in a car), keeps a steady size on screen, fades
 * with distance and behind walls, and steps up out of the way of the plate below it.
 */
export class Nameplate {
  readonly sprite: THREE.Sprite;
  /** Where it hangs from, set by the owner before `layout`. */
  readonly anchor = new THREE.Vector3();
  state: PlateState = {
    name: '',
    crewmate: false,
    speaking: false,
    passive: false,
    wanted: 0,
    health: 100,
  };
  /** Nothing to hang it from: not drawn. */
  hidden = true;
  /** Something solid stands between it and the camera; looked up a few times a second. */
  covered = false;
  checked = Math.random();
  private shown = 0;
  private lift = 0;
  private drawn = '';
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  constructor() {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.texture,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        sizeAttenuation: false,
        toneMapped: false,
      }),
    );
    this.sprite.renderOrder = 10;
    this.sprite.visible = false;
  }
  /** Its size on screen, half as wide and half as high, in the view's −1 to 1. */
  place(dt: number, camera: THREE.PerspectiveCamera, distance: number, lift: number) {
    const [from, to] = this.state.crewmate ? CREW_FADE : FADE;
    const wanted = this.hidden
      ? 0
      : (1 - THREE.MathUtils.smoothstep(distance, from, to)) * (this.covered ? 0.22 : 1);
    this.shown += (wanted - this.shown) * Math.min(1, dt * 10);
    this.sprite.visible = this.shown > 0.02;
    if (!this.sprite.visible) return;
    this.lift += (lift - this.lift) * Math.min(1, dt * 12);
    const size = plateSize(distance) * Math.tan((camera.fov * Math.PI) / 360) * 2;
    this.sprite.scale.set((size * WIDTH) / HEIGHT, size, 1);
    this.sprite.center.set(0.5, -0.1 - this.lift);
    this.sprite.position.copy(this.anchor);
    this.sprite.material.opacity = this.shown;
    this.draw();
  }
  private draw() {
    const { name, crewmate, speaking, passive, wanted } = this.state;
    const health = Math.round(this.state.health / 4) * 4;
    const key = [name, crewmate, speaking, passive, wanted, health].join('|');
    if (key === this.drawn) return;
    this.drawn = key;
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, WIDTH, HEIGHT);
    c.font = `700 46px ${FONT}`;
    c.textBaseline = 'middle';
    const text = c.measureText(name).width;
    const mark = crewmate ? 26 : 0,
      voice = speaking ? 46 : 0,
      peace = passive ? 40 : 0;
    const width = Math.min(WIDTH - 20, text + mark + voice + peace);
    let x = (WIDTH - width) / 2;
    const y = wanted ? 62 : 48;
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(6,12,9,.78)';
    c.lineWidth = 9;
    if (crewmate) {
      // A small diamond in the crew's green.
      c.beginPath();
      c.moveTo(x + 8, y - 11);
      c.lineTo(x + 18, y);
      c.lineTo(x + 8, y + 11);
      c.lineTo(x - 2, y);
      c.closePath();
      c.stroke();
      c.fillStyle = '#7ff0b2';
      c.fill();
      x += mark;
    }
    const room = width - mark - voice - peace;
    c.strokeText(name, x, y, room);
    c.fillStyle = crewmate ? '#d4ffe5' : '#fbfaf2';
    c.fillText(name, x, y, room);
    x += room;
    if (passive) {
      // A shield: they can neither hurt nor be hurt.
      c.beginPath();
      c.moveTo(x + 24, y - 16);
      c.lineTo(x + 37, y - 11);
      c.quadraticCurveTo(x + 37, y + 9, x + 24, y + 16);
      c.quadraticCurveTo(x + 11, y + 9, x + 11, y - 11);
      c.closePath();
      c.lineWidth = 6;
      c.stroke();
      c.fillStyle = '#9ad8f5';
      c.fill();
      x += peace;
    }
    if (speaking) {
      // Three arcs of sound.
      for (const pass of [0, 1]) {
        c.strokeStyle = pass ? '#c9f27c' : 'rgba(6,12,9,.78)';
        c.lineWidth = pass ? 5 : 11;
        c.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
          c.beginPath();
          c.arc(x + 8, y, 7 + i * 9, -0.75, 0.75);
          c.stroke();
        }
      }
    }
    if (wanted) {
      c.font = `400 26px ${FONT}`;
      c.textAlign = 'center';
      c.lineWidth = 6;
      c.strokeStyle = 'rgba(6,12,9,.78)';
      c.strokeText('★'.repeat(wanted), WIDTH / 2, 18);
      c.fillStyle = '#ffd34d';
      c.fillText('★'.repeat(wanted), WIDTH / 2, 18);
      c.textAlign = 'left';
    }
    if (health < 100 && health > 0) {
      const w = 150,
        left = (WIDTH - w) / 2;
      c.fillStyle = 'rgba(6,12,9,.78)';
      c.fillRect(left - 3, 90, w + 6, 13);
      c.fillStyle = health < 35 ? '#ff5a3c' : '#a6dd5a';
      c.fillRect(left, 93, (w * health) / 100, 7);
    }
    this.texture.needsUpdate = true;
  }
  dispose() {
    this.sprite.removeFromParent();
    this.sprite.material.dispose();
    this.texture.dispose();
  }
}

const plateSize = (distance: number) =>
  NEAR_SIZE + (FAR_SIZE - NEAR_SIZE) * THREE.MathUtils.smoothstep(distance, 8, 60);

const eye = new THREE.Vector3();
/**
 * Place every plate for this frame, after the camera and everyone in view are where they
 * will be drawn. Two that would overlap on screen (people in one car) are stacked, the
 * nearer below. `blocked` says whether a wall hides a point from the camera.
 */
export function layoutPlates(
  plates: readonly Nameplate[],
  camera: THREE.PerspectiveCamera,
  dt: number,
  blocked: (point: THREE.Vector3) => boolean,
) {
  camera.updateMatrixWorld();
  const seen = plates.map((plate) => {
    const distance = plate.anchor.distanceTo(camera.position);
    if (!plate.hidden && (plate.checked -= dt) <= 0) {
      plate.checked = 0.2;
      plate.covered = distance < FADE[1] && blocked(plate.anchor);
    }
    eye.copy(plate.anchor).project(camera);
    return { plate, distance, x: eye.x * camera.aspect, y: eye.y, behind: eye.z > 1 };
  });
  seen.sort((a, b) => a.distance - b.distance);
  const taken: { x: number; y: number; half: number; height: number }[] = [];
  for (const { plate, distance, x, y, behind } of seen) {
    let lift = 0;
    // The view is 2 high from edge to edge; the plate's size is a share of it.
    const height = plateSize(distance) * 2 * 0.86;
    const half = height * 1.5;
    if (!plate.hidden && !behind) {
      let bottom = y;
      for (const other of taken)
        if (Math.abs(other.x - x) < other.half + half && Math.abs(other.y - bottom) < height)
          bottom = other.y + other.height;
      lift = (bottom - y) / (plateSize(distance) * 2);
      taken.push({ x, y: bottom, half, height });
    }
    plate.place(dt, camera, distance, lift);
  }
}
