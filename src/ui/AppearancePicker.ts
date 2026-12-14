import * as THREE from 'three';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { normalizeAppearance, type Appearance } from '../core/Appearance.js';
import { Avatar } from '../entities/Avatar.js';
import { element } from './HUD.js';

/** Uses the game's renderer for a live preview, avoiding another WebGL context. */
export class AppearancePicker {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
  private readonly avatar: Avatar;
  private elapsed = 0;
  private rotation = 0;
  private readonly stage = element('appearance-stage');
  constructor(
    assets: ReferenceAssets,
    appearance: Appearance,
    environment: THREE.Texture | null,
    onChange: (appearance: Appearance) => void,
  ) {
    this.scene.background = new THREE.Color(0x112029);
    this.scene.environment = environment;
    this.scene.environmentIntensity = 0.35;
    this.scene.add(new THREE.HemisphereLight(0xe6f2ff, 0x7b7b65, 2.4));
    const key = new THREE.DirectionalLight(0xffe5cf, 3.5);
    key.position.set(3, 5, 4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x8dcfe1, 2);
    rim.position.set(-3, 3, -2);
    this.scene.add(rim);
    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(0.78, 0.85, 0.06, 64),
      new THREE.MeshStandardMaterial({ color: 0x2b424a, metalness: 0.4, roughness: 0.6 }),
    );
    platform.position.y = -0.035;
    this.scene.add(platform);
    this.avatar = new Avatar(assets, appearance);
    this.avatar.root.rotation.y = Math.PI;
    this.scene.add(this.avatar.root);
    this.camera.position.set(0, 1.1, 4.15);
    this.camera.lookAt(0, 0.95, 0);
    const body = element<HTMLSelectElement>('appearance-body');
    const complexion = element<HTMLSelectElement>('appearance-complexion');
    const hair = element<HTMLSelectElement>('appearance-hair');
    const hairColor = element<HTMLSelectElement>('appearance-hair-color');
    const beard = element<HTMLInputElement>('appearance-beard');
    body.value = appearance.body;
    complexion.value = appearance.complexion;
    hair.value = appearance.hair;
    hairColor.value = appearance.hairColor;
    beard.checked = appearance.beard;
    const change = () => {
      const next = normalizeAppearance({
        body: body.value,
        complexion: complexion.value,
        hair: hair.value,
        hairColor: hairColor.value,
        beard: beard.checked,
      });
      this.avatar.setAppearance(next);
      onChange(next);
    };
    for (const control of [body, complexion, hair, hairColor, beard])
      control.addEventListener('change', change);
    element<HTMLInputElement>('appearance-rotate').addEventListener('input', (event) => {
      this.rotation = (Number((event.target as HTMLInputElement).value) * Math.PI) / 180;
    });
  }
  render(dt: number, renderer: THREE.WebGLRenderer) {
    this.elapsed += dt;
    this.avatar.root.rotation.y = Math.PI + this.rotation;
    this.avatar.pose(this.elapsed, 0, false, 0, false, dt);
    const rect = this.stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.camera.aspect = rect.width / rect.height;
    this.camera.updateProjectionMatrix();
    renderer.setClearColor(0x112029, 1);
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setViewport(rect.left, innerHeight - rect.bottom, rect.width, rect.height);
    renderer.setScissor(rect.left, innerHeight - rect.bottom, rect.width, rect.height);
    renderer.setScissorTest(true);
    renderer.render(this.scene, this.camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
  }
  dispose() {
    this.avatar.dispose();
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
