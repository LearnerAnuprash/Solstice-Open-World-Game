import { api, type WorldChoice } from '../net/Api.js';
import type { SaveData } from '../core/types.js';
import { element } from './dom.js';

/**
 * A page that rolls up like the end credits of a film (the credits and the privacy policy);
 * scrolling moves it faster. `id` names the screen; its parts are `<id>-back`, `<id>-window`
 * and `<id>-roll`.
 */
class Roll {
  private readonly screen: HTMLElement;
  private readonly window: HTMLElement;
  private readonly roll: HTMLElement;
  private offset = 0;
  private push = 0;
  private frame = 0;
  private last = 0;
  private drag: { y: number } | null = null;
  private readonly keys = new Set<string>();
  /** Pixels a second when left alone (none for people who prefer less motion). */
  private readonly pace = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 52;
  onClose: (() => void) | null = null;
  constructor(id: string) {
    this.screen = element(id);
    this.window = element(`${id}-window`);
    this.roll = element(`${id}-roll`);
    element(`${id}-back`).addEventListener('click', () => this.close());
    this.window.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.push += event.deltaY * (event.deltaMode === 1 ? 32 : 1);
      },
      { passive: false },
    );
    this.window.addEventListener('pointerdown', (event) => {
      // Links in the roll take clicks; capturing the pointer would swallow them.
      if ((event.target as Element).closest('a')) return;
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
    // Tabbing to a link brings it to the middle of the screen (clicking one leaves the roll
    // where it is). The roll moves by transform, so the browser's own scrolling is undone.
    this.roll.addEventListener('focusin', (event) => {
      if (!(event.target as Element).matches(':focus-visible')) return;
      const target = (event.target as HTMLElement).getBoundingClientRect();
      const top = target.top + target.height / 2 - this.roll.getBoundingClientRect().top;
      this.offset = Math.min(this.end(), this.window.clientHeight / 2 + top);
    });
    this.window.addEventListener('scroll', () => (this.window.scrollTop = 0));
    window.addEventListener('keydown', (event) => {
      if (this.screen.classList.contains('hidden')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        this.close();
        return;
      }
      // Space still presses a focused link or button.
      const control = (event.target as Element).closest?.('a, button');
      if (event.key === ' ' && control) return;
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
    this.offset = Math.max(0, Math.min(this.end(), this.offset + speed * dt + nudge));
    this.roll.style.transform = `translate3d(0, ${height - this.offset}px, 0)`;
    this.frame = requestAnimationFrame((next) => this.tick(next));
  }
  /** It starts just below the screen and ends with the last line held in the middle. */
  private end() {
    return this.window.clientHeight / 2 + this.roll.offsetHeight - 40;
  }
}

export interface MenuInfo {
  /** The signed-in username, or null for solo play on this device. */
  username: string | null;
  online: number;
}

/** What joining means for the player's voice, by their voice chat setting. */
const VOICE: Record<SaveData['voiceChat'], string> = {
  open: 'Your microphone is open to your crew and players near you. You can change that in Settings.',
  push: 'Hold V to talk to your crew and players near you.',
  listen: 'You hear your crew and players near you, and your microphone stays off.',
  off: 'Voice chat is off.',
};

/**
 * The main menu: shown after signing in and when leaving the world. It holds the way into
 * the game, the settings, the credits, the privacy policy and a note from the developer.
 */
export class Menu {
  private readonly screen = element('menu');
  private readonly play = element<HTMLButtonElement>('menu-play');
  private readonly credits = new Roll('game-credits');
  private readonly privacy = new Roll('privacy');
  private shown: 'home' | 'worlds' | 'settings' = 'home';
  private world: WorldChoice | null = null;
  private refresh: ReturnType<typeof setInterval> | null = null;
  /** Into the world chosen on the worlds screen; null to play solo. */
  onPlay: ((world: WorldChoice | null) => void) | null = null;
  voice: () => SaveData['voiceChat'] = () => 'open';
  /** Called when the settings view opens, to move the settings form into it. */
  onSettings: (() => void) | null = null;
  constructor(info: MenuInfo) {
    element('menu-who').textContent = info.username ? info.username.toUpperCase() : 'SOLO';
    element('menu-eyebrow').textContent = info.username
      ? info.online
        ? `${info.online} PLAYER${info.online === 1 ? '' : 'S'} IN BAY CITY`
        : 'BAY CITY IS OPEN'
      : 'SOLO ON THIS DEVICE';
    element('menu-play-detail').textContent = info.username
      ? 'Choose a world and join it'
      : 'Explore Bay City on your own';
    this.play.addEventListener('click', () => {
      if (info.username) this.view('worlds');
      else this.onPlay?.(null);
    });
    element('worlds-back').addEventListener('click', () => this.view('home'));
    element('worlds-retry').addEventListener('click', () => void this.worlds());
    element('world-join').addEventListener('click', () => {
      if (this.world) this.onPlay?.(this.world);
    });
    element('menu-settings').addEventListener('click', () => this.view('settings'));
    element('menu-back').addEventListener('click', () => this.view('home'));
    element('menu-credits').addEventListener('click', () => this.credits.open());
    this.credits.onClose = () => element('menu-credits').focus();
    element('menu-privacy').addEventListener('click', () => this.privacy.open());
    this.privacy.onClose = () => element('menu-privacy').focus();
    window.addEventListener('keydown', (event) => {
      if (
        event.key === 'Escape' &&
        this.shown !== 'home' &&
        !this.screen.classList.contains('hidden')
      )
        this.view('home');
    });
    const hero = this.screen.querySelector<HTMLImageElement>('.gate-hero img')!;
    const art = () => this.screen.classList.add('art-ready');
    if (hero.complete && hero.naturalWidth) art();
    else hero.addEventListener('load', art, { once: true });
  }
  show() {
    this.view('home');
    this.screen.classList.remove('hidden');
    this.play.focus();
  }
  /** Back at the worlds, saying why joining did not work. */
  refused(reason: string) {
    this.screen.classList.remove('hidden');
    this.view('worlds');
    element('worlds-error').textContent = reason;
  }
  /** A line under the settings. */
  note(text: string) {
    element('menu-settings-note').textContent = text;
  }
  hide() {
    this.view('home');
    this.screen.classList.add('hidden');
  }
  private view(shown: 'home' | 'worlds' | 'settings') {
    const before = this.shown;
    this.shown = shown;
    if (shown === 'settings') this.onSettings?.();
    element('menu-home').classList.toggle('hidden', shown !== 'home');
    element('menu-worlds').classList.toggle('hidden', shown !== 'worlds');
    element('menu-settings-view').classList.toggle('hidden', shown !== 'settings');
    if (this.refresh) clearInterval(this.refresh);
    this.refresh = null;
    if (shown === 'settings') element('menu-back').focus();
    else if (shown === 'worlds') {
      element('worlds-error').textContent = '';
      element('world-voice').textContent = VOICE[this.voice()];
      void this.worlds();
      this.refresh = setInterval(() => void this.worlds(), 8000);
    } else if (before === 'worlds') this.play.focus();
    else if (before === 'settings') element('menu-settings').focus();
  }
  /** The worlds there are, and how many are in each right now. */
  private async worlds() {
    const list = await api.worlds().catch(() => null);
    if (this.shown !== 'worlds') return;
    const world = list?.worlds[0] ?? null;
    const first = !this.world;
    this.world = world;
    element('world-card').classList.toggle('hidden', !world);
    element('worlds-waiting').classList.add('hidden');
    element('worlds-down').classList.toggle('hidden', !!world);
    if (!world) return;
    element('world-name').textContent = world.name;
    element('world-players').textContent = world.players
      ? `${world.players} playing now`
      : 'Nobody is in yet. Be the first.';
    if (first) element('world-join').focus();
  }
}
