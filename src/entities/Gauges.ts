import * as THREE from 'three';

export interface Reading {
  speed: number;
  altitude: number;
  height: number;
  climb: number;
  heading: number;
  pitch: number;
  roll: number;
  power: number;
  condition: number;
}

const DIAL = '#e8eef0',
  DIM = '#5f6d74';

/**
 * The glass in an aircraft's instrument panel: airspeed, an artificial horizon, height and
 * climb, the compass and the engine. Dark until someone flies, and drawn a few times a
 * second, only for the aircraft this player is flying.
 */
export class Gauges {
  private canvas: HTMLCanvasElement | null = null;
  private texture: THREE.CanvasTexture | null = null;
  private timer = 0;
  private lit = false;
  constructor(private readonly face: THREE.Mesh) {}
  update(dt: number, on: boolean, r: Reading) {
    if (typeof document === 'undefined' || (!on && !this.lit)) return;
    this.timer -= dt;
    if (on && this.timer > 0) return;
    this.timer = 0.08;
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = 768;
      this.canvas.height = 250;
      this.texture = new THREE.CanvasTexture(this.canvas);
      this.texture.colorSpace = THREE.SRGBColorSpace;
      const material = (this.face.material as THREE.MeshStandardMaterial).clone();
      material.color.setHex(0x000000);
      material.emissive.setHex(0xffffff);
      material.emissiveMap = this.texture;
      this.face.material = material;
    }
    this.lit = on;
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = '#070a0c';
    g.fillRect(0, 0, 768, 250);
    if (on) this.draw(g, r);
    this.texture!.needsUpdate = true;
  }
  private dial(
    g: CanvasRenderingContext2D,
    x: number,
    label: string,
    value: string,
    share: number,
  ) {
    const from = Math.PI * 0.75,
      sweep = Math.PI * 1.5;
    g.lineWidth = 5;
    g.strokeStyle = DIM;
    g.beginPath();
    g.arc(x, 125, 84, from, from + sweep);
    g.stroke();
    g.strokeStyle = DIAL;
    for (let i = 0; i <= 10; i++) {
      const a = from + (sweep * i) / 10;
      g.beginPath();
      g.moveTo(x + Math.cos(a) * 70, 125 + Math.sin(a) * 70);
      g.lineTo(x + Math.cos(a) * 83, 125 + Math.sin(a) * 83);
      g.lineWidth = i % 5 ? 2 : 4;
      g.stroke();
    }
    const a = from + sweep * Math.min(1, Math.max(0, share));
    g.strokeStyle = '#ffb547';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(x, 125);
    g.lineTo(x + Math.cos(a) * 66, 125 + Math.sin(a) * 66);
    g.stroke();
    g.textAlign = 'center';
    g.fillStyle = DIAL;
    g.font = 'bold 34px sans-serif';
    g.fillText(value, x, 192);
    g.fillStyle = DIM;
    g.font = 'bold 18px sans-serif';
    g.fillText(label, x, 216);
  }
  private draw(g: CanvasRenderingContext2D, r: Reading) {
    this.dial(g, 105, 'KM/H', String(Math.round(r.speed * 3.6)), (r.speed * 3.6) / 400);
    this.dial(g, 480, 'METRES', String(Math.round(r.altitude)), (r.altitude % 500) / 500);
    // The horizon, tipped and slid the way the world is outside.
    g.save();
    g.beginPath();
    g.arc(292, 125, 86, 0, Math.PI * 2);
    g.clip();
    g.translate(292, 125);
    g.rotate(r.roll);
    const slide = r.pitch * 150;
    g.fillStyle = '#2f83c9';
    g.fillRect(-150, -260, 300, 260 + slide);
    g.fillStyle = '#7a5230';
    g.fillRect(-150, slide, 300, 300);
    g.fillStyle = '#ffffff';
    g.fillRect(-150, slide - 1.5, 300, 3);
    for (const step of [-2, -1, 1, 2]) g.fillRect(-22, slide + step * 26 - 1, 44, 2);
    g.restore();
    g.strokeStyle = '#ffb547';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(236, 125);
    g.lineTo(274, 125);
    g.moveTo(310, 125);
    g.lineTo(348, 125);
    g.stroke();
    // Engine, hull and compass on the right.
    const bar = (y: number, label: string, share: number, color: string) => {
      g.fillStyle = DIM;
      g.font = 'bold 16px sans-serif';
      g.textAlign = 'left';
      g.fillText(label, 592, y - 6);
      g.fillStyle = '#1a2328';
      g.fillRect(592, y, 150, 14);
      g.fillStyle = color;
      g.fillRect(592, y, 150 * share, 14);
    };
    bar(44, 'RPM', r.power, r.power > 0.94 ? '#7fe08a' : '#ffb547');
    bar(92, 'HULL', r.condition / 100, r.condition > 40 ? '#7fe08a' : '#ff5748');
    g.fillStyle = DIAL;
    g.font = 'bold 40px sans-serif';
    const heading = Math.round((((-r.heading * 180) / Math.PI) % 360) + 360) % 360;
    g.fillText(`${String(heading).padStart(3, '0')}°`, 592, 170);
    g.font = 'bold 22px sans-serif';
    g.fillStyle = r.climb < -6 ? '#ff5748' : DIM;
    g.fillText(`${r.climb >= 0 ? '▲' : '▼'} ${Math.abs(r.climb).toFixed(1)} M/S`, 592, 206);
  }
}
