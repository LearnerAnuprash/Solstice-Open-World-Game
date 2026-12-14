import * as THREE from 'three';
import { seededRandom } from '../core/math.js';
const rng = seededRandom(711);
function canvasTexture(
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d')!, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
export function asphaltTexture() {
  const texture = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#51585e';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 22000; i++) {
      const value = 65 + rng() * 50;
      ctx.fillStyle = `rgba(${value},${value + 4},${value + 8},.35)`;
      ctx.fillRect(rng() * w, rng() * h, 1, 1);
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(120, 120);
  return texture;
}
export function pavingTexture() {
  const texture = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#adada5';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#969b99';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.moveTo(0, i);
      ctx.lineTo(w, i);
      ctx.stroke();
    }
    for (let i = 0; i < 2500; i++) {
      ctx.fillStyle = `rgba(80,85,85,${rng() * 0.14})`;
      ctx.fillRect(rng() * w, rng() * h, 2, 2);
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}
export function facadeTexture(style: number) {
  const colors = [
    ['#284857', '#4e8492'],
    ['#404757', '#6c829a'],
    ['#b9b0a0', '#506d78'],
    ['#bd9e91', '#576878'],
    ['#536c71', '#789b9b'],
    ['#8d9798', '#405967'],
  ];
  const [wall, glass] = colors[style % colors.length];
  const texture = canvasTexture(256, 512, (ctx, w, h) => {
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, h);
    const wide = style < 2 || style === 4;
    for (let y = 0; y < h; y += 32) {
      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = glass;
        ctx.fillRect(x + 3, y + 3, wide ? 26 : 18, wide ? 27 : 21);
        const light = rng();
        if (light > 0.7) {
          ctx.fillStyle = light > 0.91 ? '#d9c2a0' : '#718c94';
          ctx.fillRect(x + 4, y + 4, wide ? 24 : 16, wide ? 25 : 19);
        } else {
          ctx.fillStyle = `rgba(12,28,49,${rng() * 0.38})`;
          ctx.fillRect(x + 3, y + 3, wide ? 26 : 18, 21);
        }
        ctx.fillStyle = '#ffffff12';
        ctx.fillRect(x + 4, y + 4, 2, 23);
      }
      ctx.fillStyle = '#182c3833';
      ctx.fillRect(0, y + 30, w, 2);
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}
export function signTexture(text: string, color = '#baf2dc', background = '#172d36') {
  return canvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = `${color}99`;
    ctx.lineWidth = 2;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = color;
    ctx.font = '600 45px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2, w - 40);
  });
}

/** Only occupied windows emit light; the building walls stay dark at night. */
export function facadeEmissionTexture(diffuse: THREE.Texture): THREE.CanvasTexture {
  const source = diffuse.image as HTMLCanvasElement;
  const texture = canvasTexture(source.width, source.height, (ctx, width, height) => {
    ctx.drawImage(source, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const occupied = pixels.data[i] > 205 && pixels.data[i + 1] > 175 && pixels.data[i + 2] < 190;
      pixels.data[i] = occupied ? 255 : 0;
      pixels.data[i + 1] = occupied ? 207 : 0;
      pixels.data[i + 2] = occupied ? 157 : 0;
    }
    ctx.putImageData(pixels, 0, 0);
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}
