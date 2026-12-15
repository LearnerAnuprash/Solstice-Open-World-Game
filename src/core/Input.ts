import { clamp } from './math.js';
import type { Action } from './types.js';

/** Keyboard state, pointer-lock mouse look, drag fallback, and wheel weapon selection. */
export class Input {
  readonly keys = new Set<string>();
  orbit = 0;
  pitch = 0.22;
  zoom = 0;
  dragging = false;
  locked = false;
  firing = false;
  aiming = false;
  private wheelTime = -Infinity;
  private suppressUnlock = false;
  private lastUnlock = -Infinity;
  private readonly surface = document.getElementById('game')!;

  constructor(
    onAction: (action: Action) => void,
    canCapture: () => boolean,
    onNotice: (message: string) => void,
  ) {
    const actions: Partial<Record<string, Action>> = {
      KeyE: 'interact',
      KeyQ: 'passenger',
      KeyC: 'camera',
      KeyM: 'race',
      Tab: 'map',
      Escape: 'pause',
      KeyR: 'reset',
      KeyH: 'horn',
      Space: 'jump',
      KeyT: 'reload',
      KeyY: 'accept',
      KeyN: 'decline',
      Digit1: 'weapon1',
      Digit2: 'weapon2',
      Digit3: 'weapon3',
      Digit4: 'weapon4',
      Digit5: 'weapon5',
      Digit6: 'weapon6',
      Digit7: 'weapon7',
      Digit8: 'weapon8',
      Digit9: 'weapon9',
      Enter: 'chat',
      KeyP: 'players',
      KeyJ: 'jobs',
      KeyG: 'emote',
    };
    window.addEventListener('keydown', (event) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? '')) return;
      // Browsers may deliver Escape after their own pointer-unlock event.
      if (event.code === 'Escape' && performance.now() - this.lastUnlock < 200) return;
      // Enter opens chat; its default action would submit the chat box it just focused.
      if (
        ['Space', 'Tab', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(
          event.code,
        )
      )
        event.preventDefault();
      this.keys.add(event.code);
      if (!event.repeat && actions[event.code]) onAction(actions[event.code]!);
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => this.clear());
    this.surface.addEventListener('pointerdown', (event) => {
      if (!canCapture() || (event.button !== 0 && event.button !== 2)) return;
      if (event.button === 0 && !this.locked && this.surface.requestPointerLock) {
        const pending = this.surface.requestPointerLock();
        void pending?.catch(() =>
          onNotice('Pointer lock unavailable · Hold right click to aim and drag to look.'),
        );
      }
      if (event.button === 0) this.firing = true;
      if (event.button === 2) this.aiming = true;
      this.dragging = true;
      if (!this.locked) this.surface.setPointerCapture(event.pointerId);
    });
    // Mouse events fire for each button, including left click while right click is held.
    this.surface.addEventListener('mousedown', (event) => {
      if (!canCapture()) return;
      if (event.button === 0) this.firing = true;
      if (event.button === 2) this.aiming = true;
    });
    window.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.firing = false;
      if (event.button === 2) this.aiming = false;
      this.dragging = this.firing || this.aiming;
    });
    this.surface.addEventListener('pointermove', (event) => {
      if (this.dragging && !this.locked && canCapture())
        this.look(event.movementX, event.movementY);
    });
    document.addEventListener('mousemove', (event) => {
      if (this.locked && canCapture()) this.look(event.movementX, event.movementY);
    });
    window.addEventListener('pointerup', (event) => {
      if (event.button === 0) this.firing = false;
      if (event.button === 2) this.aiming = false;
      this.dragging = this.aiming || this.firing;
    });
    this.surface.addEventListener('pointercancel', () => this.clear());
    this.surface.addEventListener('contextmenu', (event) => event.preventDefault());
    this.surface.addEventListener(
      'wheel',
      (event) => {
        if (!canCapture()) return;
        event.preventDefault();
        if (event.deltaY && performance.now() - this.wheelTime >= 100) {
          this.wheelTime = performance.now();
          onAction(event.deltaY > 0 ? 'weaponNext' : 'weaponPrevious');
        }
      },
      { passive: false },
    );
    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.locked;
      this.locked = document.pointerLockElement === this.surface;
      if (wasLocked && !this.locked) {
        this.lastUnlock = performance.now();
        this.clear();
        if (!this.suppressUnlock && canCapture()) onAction('pause');
      }
      this.suppressUnlock = false;
    });
  }
  private look(dx: number, dy: number) {
    const sensitivity = this.aiming ? 0.38 : 1;
    this.orbit -= dx * 0.0035 * sensitivity;
    this.pitch = clamp(this.pitch + dy * 0.003 * sensitivity, -0.9, 1.0);
  }
  releaseMouse() {
    if (document.pointerLockElement === this.surface) {
      this.suppressUnlock = true;
      document.exitPointerLock();
    }
  }
  has(...codes: string[]) {
    return codes.some((code) => this.keys.has(code));
  }
  clear() {
    this.keys.clear();
    this.firing = false;
    this.aiming = false;
    this.dragging = false;
  }
  get throttle() {
    return Number(this.has('KeyW', 'ArrowUp')) - Number(this.has('KeyS', 'ArrowDown'));
  }
  get steer() {
    return Number(this.has('KeyA', 'ArrowLeft')) - Number(this.has('KeyD', 'ArrowRight'));
  }
  get boost() {
    return this.has('ShiftLeft', 'ShiftRight');
  }
  get brake() {
    return this.has('Space');
  }
}
