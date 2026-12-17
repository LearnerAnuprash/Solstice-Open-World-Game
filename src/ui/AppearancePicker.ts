import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { normalizeAppearance, type Appearance } from '../core/Appearance.js';
import { Avatar } from '../entities/Avatar.js';
import { element } from './HUD.js';

/** The page behind the creator, cleared around the preview (the login screen's color). */
const PAGE = 0xe7f3c9;

/** A soft lime backdrop for the preview, in the colors of the sign-in card. */
function backdrop() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, '#cfe78f');
  gradient.addColorStop(0.62, '#a9cd62');
  gradient.addColorStop(1, '#7fa446');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * The character creator's live preview and its choices. It draws with the game's own
 * renderer into the stage's rectangle, avoiding a second WebGL context.
 */
export class AppearancePicker {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
  private readonly avatar: Avatar;
  private elapsed = 0;
  private rotation = 0;
  private readonly stage = element('appearance-stage');
  private readonly background = backdrop();
  private appearance: Appearance;
  constructor(
    assets: ReferenceAssets,
    appearance: Appearance,
    environment: THREE.Texture | null,
    onChange: (appearance: Appearance) => void,
  ) {
    this.appearance = appearance;
    this.scene.background = this.background;
    this.scene.environment = environment;
    this.scene.environmentIntensity = 0.45;
    this.scene.add(new THREE.HemisphereLight(0xf4ffe0, 0x6f7f45, 2.2));
    const key = new THREE.DirectionalLight(0xfff1dc, 3.2);
    key.position.set(3, 5, 4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xe9ffc0, 1.6);
    rim.position.set(-3, 3, -2);
    this.scene.add(rim);
    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(0.72, 0.78, 0.05, 64),
      new THREE.MeshStandardMaterial({ color: 0x46581f, metalness: 0.1, roughness: 0.8 }),
    );
    platform.position.y = -0.03;
    this.scene.add(platform);
    this.avatar = new Avatar(assets, appearance);
    this.avatar.root.rotation.y = Math.PI;
    this.scene.add(this.avatar.root);
    this.camera.position.set(0, 1.05, 4.6);
    this.camera.lookAt(0, 0.92, 0);

    const groups = [...document.querySelectorAll<HTMLFieldSetElement>('#welcome .choice')];
    const show = () => {
      for (const group of groups) {
        const key = group.dataset.option as keyof Appearance;
        const value = String(this.appearance[key]);
        for (const button of group.querySelectorAll<HTMLButtonElement>('button'))
          button.setAttribute('aria-pressed', String(button.dataset.value === value));
      }
    };
    for (const group of groups)
      group.addEventListener('click', (event) => {
        const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
        if (!button) return;
        const key = group.dataset.option as keyof Appearance;
        const raw = button.dataset.value!;
        this.appearance = normalizeAppearance({
          ...this.appearance,
          [key]: key === 'beard' ? raw === 'true' : raw,
        });
        this.avatar.setAppearance(this.appearance);
        onChange(this.appearance);
        show();
      });
    show();

    const slider = element<HTMLInputElement>('appearance-rotate');
    slider.value = '0';
    slider.addEventListener('input', () => {
      this.rotation = (Number(slider.value) * Math.PI) / 180;
    });
    // Drag across the preview to turn the character.
    const surface = this.stage.parentElement!;
    let drag: number | null = null;
    surface.addEventListener('pointerdown', (event) => {
      if ((event.target as HTMLElement).closest('input')) return;
      drag = event.clientX;
      surface.setPointerCapture(event.pointerId);
    });
    surface.addEventListener('pointermove', (event) => {
      if (drag === null) return;
      this.rotation += (event.clientX - drag) * 0.012;
      drag = event.clientX;
      const degrees = ((((this.rotation * 180) / Math.PI + 180) % 360) + 360) % 360;
      slider.value = String(Math.round(degrees - 180));
    });
    const release = () => (drag = null);
    surface.addEventListener('pointerup', release);
    surface.addEventListener('pointercancel', release);
  }
  render(dt: number, renderer: THREE.WebGLRenderer) {
    this.elapsed += dt;
    this.avatar.root.rotation.y = Math.PI + this.rotation;
    this.avatar.pose(this.elapsed, 0, false, 0, false, dt);
    const rect = this.stage.getBoundingClientRect();
    renderer.setScissorTest(false);
    renderer.setClearColor(PAGE, 1);
    renderer.clear();
    if (!rect.width || !rect.height) return;
    this.camera.aspect = rect.width / rect.height;
    // Narrow stages keep the whole figure in view.
    this.camera.fov = rect.width / rect.height < 0.75 ? 38 : 30;
    this.camera.updateProjectionMatrix();
    renderer.setViewport(rect.left, innerHeight - rect.bottom, rect.width, rect.height);
    renderer.setScissor(rect.left, innerHeight - rect.bottom, rect.width, rect.height);
    renderer.setScissorTest(true);
    renderer.render(this.scene, this.camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
  }
  dispose() {
    this.avatar.dispose();
    this.background.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
    // The shared environment belongs to GameRenderer and remains alive.
    this.scene.clear();
  }
}
