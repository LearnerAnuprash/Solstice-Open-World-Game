import { element } from './HUD.js';

/** The privacy policy rolls up like the end credits of a film; scrolling moves it faster. */
class Credits {
  private readonly screen = element('privacy');
  private readonly window = element('privacy-window');
  private readonly roll = element('privacy-roll');
  private offset = 0;
  private push = 0;
  private frame = 0;
  private last = 0;
  private drag: { y: number } | null = null;
  private readonly keys = new Set<string>();
  /** Pixels a second when left alone (none for people who prefer less motion). */
  private readonly pace = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 52;
  onClose: (() => void) | null = null;
  constructor() {
    element('privacy-back').addEventListener('click', () => this.close());
    this.window.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.push += event.deltaY * (event.deltaMode === 1 ? 32 : 1);
      },
      { passive: false },
    );
    this.window.addEventListener('pointerdown', (event) => {
      this.drag = { y: event.clientY };
      this.window.setPointerCapture(event.pointerId);
    });
    this.window.addEventListener('pointermove', (event) => {
      if (!this.drag) return;
      this.push += (this.drag.y - event.clientY) * 1.5;
      this.drag.y = event.clientY;
    });
    const release = () => (this.drag = null);
    this.window.addEventListener('pointerup', release);
    this.window.addEventListener('pointercancel', release);
    window.addEventListener('keydown', (event) => {
      if (this.screen.classList.contains('hidden')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        this.close();
        return;
      }
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' '].includes(event.key)) {
        event.preventDefault();
        this.keys.add(event.key);
      }
      if (event.key === 'Home') this.offset = 0;
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.key));
  }
  open() {
    this.screen.classList.remove('hidden');
    // The title starts a third of the way up, so there is something to read at once.
    this.offset = this.window.clientHeight * 0.35;
    this.push = 0;
    this.last = performance.now();
    this.window.focus();
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame((time) => this.tick(time));
  }
  close() {
    if (this.screen.classList.contains('hidden')) return;
    cancelAnimationFrame(this.frame);
    this.screen.classList.add('hidden');
    this.keys.clear();
    this.onClose?.();
  }
  private tick(time: number) {
    const dt = Math.min(0.05, (time - this.last) / 1000);
    this.last = time;
    const height = this.window.clientHeight;
    let speed = this.pace;
    if (this.keys.has('ArrowDown') || this.keys.has(' ')) speed = 720;
    if (this.keys.has('PageDown')) speed = 1800;
    if (this.keys.has('ArrowUp')) speed = -720;
    if (this.keys.has('PageUp')) speed = -1800;
    // Wheel and drag nudges ease in over a few frames so fast scrolling stays smooth.
    const nudge = this.push * Math.min(1, dt * 12);
    this.push -= nudge;
    // It starts just below the screen and ends with the last line held in the middle.
    const end = height / 2 + this.roll.offsetHeight - 40;
    this.offset = Math.max(0, Math.min(end, this.offset + speed * dt + nudge));
    this.roll.style.transform = `translate3d(0, ${height - this.offset}px, 0)`;
    this.frame = requestAnimationFrame((next) => this.tick(next));
  }
}

export interface MenuInfo {
  /** The signed-in username, or null for solo play on this device. */
  username: string | null;
  online: number;
}

/**
 * The main menu: shown after signing in and when leaving the world. It holds only the
 * way into the game, the settings and the privacy policy.
 */
export class Menu {
  private readonly screen = element('menu');
  private readonly play = element<HTMLButtonElement>('menu-play');
  private readonly credits = new Credits();
  private settingsShown = false;
  onPlay: (() => void) | null = null;
  /** Called when the settings view opens, to move the settings form into it. */
  onSettings: (() => void) | null = null;
  constructor(info: MenuInfo) {
    element('menu-who').textContent = info.username ? info.username.toUpperCase() : 'SOLO';
    element('menu-eyebrow').textContent = info.username
      ? info.online
        ? `${info.online} PLAYER${info.online === 1 ? '' : 'S'} IN BAY CITY`
        : 'BAY CITY IS OPEN'
      : 'SOLO ON THIS DEVICE';
    this.play.addEventListener('click', () => {
      if (!this.play.disabled) this.onPlay?.();
    });
    element('menu-settings').addEventListener('click', () => this.settings(true));
    element('menu-back').addEventListener('click', () => this.settings(false));
    element('menu-privacy').addEventListener('click', () => this.credits.open());
    this.credits.onClose = () => element('menu-privacy').focus();
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.settingsShown && !this.screen.classList.contains('hidden'))
        this.settings(false);
    });
    const hero = this.screen.querySelector<HTMLImageElement>('.gate-hero img')!;
    const art = () => this.screen.classList.add('art-ready');
    if (hero.complete && hero.naturalWidth) art();
    else hero.addEventListener('load', art, { once: true });
  }
  show() {
    this.settings(false);
    this.screen.classList.remove('hidden');
    if (!this.play.disabled) this.play.focus();
  }
  hide() {
    this.screen.classList.add('hidden');
  }
  /** While the world is built behind the menu, the way in shows how far along it is. */
  loading(fraction: number, text: string) {
    this.play.disabled = true;
    element('menu-play-detail').textContent = text;
    element('menu-play-meter').style.width = `${Math.round(Math.max(0.04, fraction) * 100)}%`;
  }
  ready() {
    this.play.disabled = false;
    this.play.classList.add('ready');
    element('menu-play-detail').textContent = 'Bay City is ready';
    if (!this.screen.classList.contains('hidden') && !this.settingsShown) this.play.focus();
  }
  private settings(show: boolean) {
    this.settingsShown = show;
    if (show) this.onSettings?.();
    element('menu-home').classList.toggle('hidden', show);
    element('menu-settings-view').classList.toggle('hidden', !show);
    if (show) element('menu-back').focus();
  }
}
