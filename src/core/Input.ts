import { clamp } from './math.js';
import type { Action } from './types.js';

/** Mouse look speeds for new players; both can be changed in Settings. */
export const DEFAULT_SENSITIVITY = 0.55;
/** How far down (radians) the view looks to begin with: the crosshair meets people, not the ground. */
export const LEVEL_VIEW = 0.05;
export const DEFAULT_AIM_SENSITIVITY = 0.6;

/** Keyboard state, pointer-lock mouse look, drag fallback, and wheel weapon selection. */
export class Input {
  readonly keys = new Set<string>();
  orbit = 0;
  pitch = LEVEL_VIEW;
  zoom = 0;
  dragging = false;
  locked = false;
  /** The left button is down; and a click no frame has seen yet, however short it was. */
  private held = false;
  private clicked = false;
  aiming = false;
  /** Mouse look speed: 1 is the old default, which most players found too fast. */
  sensitivity = DEFAULT_SENSITIVITY;
  /** How much slower the view turns while aiming down sights, as a share of `sensitivity`. */
  aimSensitivity = DEFAULT_AIM_SENSITIVITY;
  /**
   * While the map is held open (Tab), the mouse moves the map instead of the camera:
   * these receive the movement, the wheel and right clicks.
   */
  map: {
    pan: (dx: number, dy: number) => void;
    zoom: (delta: number) => void;
    mark: () => void;
  } | null = null;
  private wheelTime = -Infinity;
  /** The click that takes the mouse back: it must not also fire a shot. */
  private capturing = false;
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
      Tab: 'map',
      Escape: 'pause',
      KeyR: 'reload',
      KeyH: 'horn',
      Space: 'jump',
      KeyX: 'dodge',
      KeyZ: 'kick',
      KeyB: 'sling',
      KeyF: 'grab',
      KeyT: 'style',
      KeyY: 'accept',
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
      KeyK: 'photo',
    };
    window.addEventListener('keydown', (event) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? '')) return;
      // Keys aimed at a menu or rolling page on screen are theirs: Enter, Space and Tab press
      // and move between their buttons and links. A hidden one may still hold focus, and
      // then the keys are the game's.
      const screen = (event.target as Element | null)?.closest?.('.gate, .credits');
      if (screen && !screen.classList.contains('hidden')) return;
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
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
      // The map shows only while Tab is held.
      if (event.code === 'Tab') onAction('mapClose');
    });
    window.addEventListener('blur', () => this.clear());
    this.surface.addEventListener('pointerdown', (event) => {
      if (!canCapture() || (event.button !== 0 && event.button !== 2)) return;
      if (event.button === 0 && !this.locked && this.surface.requestPointerLock) {
        this.capturing = true;
        const pending = this.surface.requestPointerLock();
        void pending?.catch(() => {
          this.capturing = false;
          onNotice('Pointer lock unavailable · Hold right click to aim and drag to look.');
        });
      }
      if (event.button === 2 && this.map) {
        this.map.mark();
        return;
      }
      if (event.button === 0 && !this.capturing) this.firing = true;
      if (event.button === 2) this.aiming = true;
      this.dragging = true;
      if (this.locked) return;
      try {
        this.surface.setPointerCapture(event.pointerId);
      } catch {
        // The pointer was locked, or let go, in the meantime: there is nothing to hold on to.
      }
    });
    // Mouse events fire for each button, including left click while right click is held.
    this.surface.addEventListener('mousedown', (event) => {
      if (!canCapture() || this.map) return;
      if (event.button === 0 && !this.capturing) this.firing = true;
      if (event.button === 2) this.aiming = true;
    });
    window.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.capturing = false;
      if (event.button === 0) this.held = false;
      if (event.button === 2) this.aiming = false;
      this.dragging = this.held || this.aiming;
    });
    this.surface.addEventListener('pointermove', (event) => {
      if (this.dragging && !this.locked && canCapture())
        this.look(event.movementX, event.movementY);
    });
    document.addEventListener('mousemove', (event) => {
      if (this.locked && canCapture()) this.look(event.movementX, event.movementY);
    });
    window.addEventListener('pointerup', (event) => {
      if (event.button === 0) this.held = false;
      if (event.button === 2) this.aiming = false;
      this.dragging = this.held || this.aiming;
    });
    this.surface.addEventListener('pointercancel', () => this.clear());
    this.surface.addEventListener('contextmenu', (event) => event.preventDefault());
    this.surface.addEventListener(
      'wheel',
      (event) => {
        if (!canCapture()) return;
        event.preventDefault();
        if (this.map) {
          this.map.zoom(event.deltaY);
          return;
        }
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
  get firing() {
    return this.held || this.clicked;
  }
  set firing(down: boolean) {
    this.held = this.clicked = down;
  }
  /** A frame has acted on the buttons: a click that came and went before it is over now. */
  settle() {
    this.clicked = false;
  }
  private look(dx: number, dy: number) {
    if (this.map) {
      this.map.pan(dx, dy);
      return;
    }
    const sensitivity = this.sensitivity * (this.aiming ? this.aimSensitivity : 1);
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
  /** Arrow keys alone: a helicopter slips sideways with them, and turns with A and D. */
  get slide() {
    return Number(this.has('ArrowLeft')) - Number(this.has('ArrowRight'));
  }
  get boost() {
    return this.has('ShiftLeft', 'ShiftRight');
  }
  get brake() {
    return this.has('Space');
  }
}
