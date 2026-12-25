import * as THREE from 'three';
import { drawPictogram, type PictogramName } from '../ui/Pictograms.js';

export interface WaymarkLook {
  icon: PictogramName;
  /** CSS color of the light, the ring and the medallion. */
  color: string;
  title: string;
  /** A second line under the title, seen from near by. */
  detail?: string;
  /** How far across the place is (m). */
  radius?: number;
}

const FONT = "'Jost Variable', Jost, 'Helvetica Neue', Arial, sans-serif";
/** Near enough for the title to open beside the medallion (m), and to stand inside it. */
const NEAR = 70;
const LIGHT_HEIGHT = 11;

let glowMap: THREE.CanvasTexture | null = null;
/** Light standing on the ground: bright at its foot, gone at the top. */
function glow() {
  if (glowMap) return glowMap;
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const fade = c.createLinearGradient(0, 0, 0, 128);
  fade.addColorStop(0, 'rgba(255,255,255,0)');
  fade.addColorStop(0.55, 'rgba(255,255,255,.14)');
  fade.addColorStop(1, 'rgba(255,255,255,.85)');
  c.fillStyle = fade;
  c.fillRect(0, 0, 4, 128);
  return (glowMap = new THREE.CanvasTexture(canvas));
}
let ringMap: THREE.CanvasTexture | null = null;
/** The ring on the ground, with arrowheads round it pointing in. */
function ring() {
  if (ringMap) return ringMap;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d')!;
  c.translate(256, 256);
  c.strokeStyle = c.fillStyle = '#fff';
  c.lineWidth = 7;
  c.beginPath();
  c.arc(0, 0, 240, 0, Math.PI * 2);
  c.stroke();
  const wash = c.createRadialGradient(0, 0, 120, 0, 0, 240);
  wash.addColorStop(0, 'rgba(255,255,255,0)');
  wash.addColorStop(1, 'rgba(255,255,255,.3)');
  c.fillStyle = wash;
  c.beginPath();
  c.arc(0, 0, 238, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 12;
  c.lineJoin = 'miter';
  for (let i = 0; i < 8; i++) {
    c.rotate(Math.PI / 4);
    c.beginPath();
    c.moveTo(-26, -214);
    c.lineTo(0, -188);
    c.lineTo(26, -214);
    c.stroke();
  }
  return (ringMap = new THREE.CanvasTexture(canvas));
}

/**
 * A place to go: a ring of arrows turning on the ground in a low light, and over it a
 * medallion that keeps its size on screen, with how far it is. Coming near, its title opens
 * under it. Used for crew missions, taxi fares and the player's own marker.
 */
export class Waymark {
  /** Set while the player is taking a picture or playing at the fair: none are drawn. */
  static quiet = false;
  private readonly group = new THREE.Group();
  private ground!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private light!: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private sign!: THREE.Sprite;
  private canvas!: HTMLCanvasElement;
  private texture!: THREE.CanvasTexture;
  private built = false;
  private look: WaymarkLook | null = null;
  private drawn = '';
  private time = Math.random() * 6;
  constructor(scene: THREE.Scene) {
    this.group.visible = false;
    scene.add(this.group);
  }
  /** Made the first time it is shown: most markers never are. */
  private build() {
    this.built = true;
    this.canvas = document.createElement('canvas');
    const shine = { transparent: true, depthWrite: false, toneMapped: false } as const;
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(2.13, 2.13).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: ring(), ...shine }),
    );
    this.ground.position.y = 0.16;
    this.light = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, LIGHT_HEIGHT, 40, 1, true).translate(0, LIGHT_HEIGHT / 2, 0),
      new THREE.MeshBasicMaterial({
        map: glow(),
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        ...shine,
      }),
    );
    this.canvas.width = 512;
    this.canvas.height = 256;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sign = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.texture,
        sizeAttenuation: false,
        depthTest: false,
        // From across the country it is a sign still, not a grey disc.
        fog: false,
        ...shine,
      }),
    );
    this.sign.center.set(0.5, 0);
    this.sign.renderOrder = 9;
    this.group.add(this.ground, this.light, this.sign);
  }
  get visible() {
    return this.group.visible;
  }
  hide() {
    this.group.visible = false;
  }
  show(at: { x: number; y: number; z: number }, look: WaymarkLook) {
    // The simulation tests have no page to draw on.
    if (typeof document === 'undefined') return;
    if (!this.built) this.build();
    this.look = look;
    this.group.visible = !Waymark.quiet;
    this.group.position.set(at.x, at.y, at.z);
    const radius = Math.max(1.6, Math.min(7, look.radius ?? 3));
    this.ground.scale.set(radius, 1, radius);
    this.light.scale.set(radius, 1, radius);
    this.ground.material.color.set(look.color);
    this.light.material.color.set(look.color);
  }
  update(dt: number, camera: THREE.PerspectiveCamera) {
    if (!this.group.visible || !this.look) return;
    this.time += dt;
    const { position } = this.group;
    const distance = Math.hypot(camera.position.x - position.x, camera.position.z - position.z);
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.6);
    this.ground.rotation.y = this.time * 0.35;
    this.ground.material.opacity = 0.65 + pulse * 0.35;
    // Seen from inside, the wall of light would color everything: it all but goes there.
    const radius = this.light.scale.x;
    const outside = THREE.MathUtils.smoothstep(distance, radius * 0.9, radius * 1.5);
    this.light.material.opacity =
      (0.3 + pulse * 0.12) * Math.min(1, distance / 14) * (0.12 + 0.88 * outside);
    // From far off the light stands taller, so it shows over the rooftops.
    this.light.scale.y = 1 + Math.min(4, Math.max(0, distance - 60) / 90);
    this.sign.position.y = 2.7 + Math.sin(this.time * 1.7) * 0.08 + Math.min(9, distance / 45);
    // The same height on screen at any distance and any zoom.
    const size = 0.17 * Math.tan((camera.fov * Math.PI) / 360) * 2;
    this.sign.scale.set(size * 2, size, 1);
    this.sign.material.opacity = Math.min(1, Math.max(0, (distance - 2.5) / 4));
    this.draw(distance);
  }
  private draw(distance: number) {
    const look = this.look!;
    const near = distance < NEAR;
    const far =
      distance > 1000 ? `${(distance / 1000).toFixed(1)} km` : `${Math.round(distance / 5) * 5} m`;
    const line = near ? (look.detail ?? '') : far;
    const key = `${look.icon}|${look.color}|${look.title}|${line}|${near}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, 512, 256);
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    // The medallion: dark enamel in a bright rim, with a point below it.
    const y = near ? 66 : 96,
      r = near ? 50 : 54;
    c.save();
    c.shadowColor = 'rgba(0,0,0,.55)';
    c.shadowBlur = 16;
    c.fillStyle = look.color;
    c.beginPath();
    c.arc(256, y, r, Math.PI * 0.68, Math.PI * 0.32);
    c.lineTo(256, y + r + 20);
    c.closePath();
    c.fill();
    c.restore();
    c.fillStyle = '#10190f';
    c.beginPath();
    c.arc(256, y, r - 7, 0, Math.PI * 2);
    c.fill();
    drawPictogram(c, look.icon, 256, y, r * 1.02, look.color);
    const write = (text: string, at: number, font: string, color: string) => {
      c.font = font;
      c.lineWidth = 8;
      c.lineJoin = 'round';
      c.strokeStyle = 'rgba(8,14,10,.82)';
      c.strokeText(text, 256, at, 500);
      c.fillStyle = color;
      c.fillText(text, 256, at, 500);
    };
    if (near) {
      write(look.title.toUpperCase(), 184, `700 42px ${FONT}`, '#fff');
      if (line) write(line, 226, `600 30px ${FONT}`, look.color);
    } else write(line, 214, `700 38px ${FONT}`, '#fff');
    this.texture.needsUpdate = true;
  }
  dispose() {
    this.group.removeFromParent();
    if (!this.built) return;
    this.ground.geometry.dispose();
    this.ground.material.dispose();
    this.light.geometry.dispose();
    this.light.material.dispose();
    this.sign.material.dispose();
    this.texture.dispose();
  }
}
