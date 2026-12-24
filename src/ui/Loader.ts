import { element } from './dom.js';

/** What is made ready on the way into the world, in order, and how much of the bar each takes. */
export const LOADING_STEPS = [
  { id: 'streets', label: 'Laying out the streets', share: 0.12 },
  { id: 'models', label: 'People, clothes and cars', share: 0.42 },
  { id: 'surfaces', label: 'Surfaces and furniture', share: 0.22 },
  { id: 'dressing', label: 'Façades, trees and villages', share: 0.1 },
  { id: 'light', label: 'Light and paintwork', share: 0.11 },
  { id: 'joining', label: 'Joining the world', share: 0.03 },
] as const;
export type LoadingStep = (typeof LOADING_STEPS)[number]['id'];

const TIPS = [
  'Hold the left button to wind up a blow, and let go as the bar turns gold for a critical hit.',
  'Raise your guard just as a blade lands to parry it, then strike back at once.',
  'Get into a taxi and press T to go on duty. Fares pay by the distance.',
  'Out of sight is out of mind: break the line of sight to lose the police.',
  'Stolen money is only yours once you get away with it.',
  'Every tall building downtown has a way onto its roof. Look for ladders and stair doors.',
  'Jump out of a moving car and you roll clear to the side. It costs a little health.',
  'Hold Tab for the map. A right click marks a place, and a line leads you there.',
  'A crew hears each other anywhere in the city. Everyone else has to come close.',
  'Press T with a sword in hand to change your style: Warden, Duelist or Breaker.',
];

/**
 * The way into the world: what is being made ready, how far along it is, and something
 * worth knowing meanwhile. Building the city stops the page now and then, so what moves
 * here is moved by the compositor (transforms and opacity only), which carries on.
 */
export class Loader {
  private readonly screen = element('entering');
  private readonly rows = new Map<LoadingStep, HTMLElement>();
  private readonly done = new Map<LoadingStep, number>();
  private tip = Math.floor(Math.random() * TIPS.length);
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor() {
    const list = element('entering-steps');
    for (const step of LOADING_STEPS) {
      const row = document.createElement('li');
      row.append(document.createElement('i'), step.label);
      list.append(row);
      this.rows.set(step.id, row);
    }
  }
  show(world: string, joins: boolean) {
    element('entering-world').textContent = world;
    this.done.clear();
    this.rows.get('joining')!.classList.toggle('hidden', !joins);
    this.draw();
    this.nextTip();
    this.timer ??= setInterval(() => this.nextTip(), 6000);
    this.screen.classList.remove('hidden', 'leaving');
  }
  /** `fraction` of one step is done. Steps before it in the list may still be under way. */
  step(id: LoadingStep, fraction: number) {
    this.done.set(id, Math.max(this.done.get(id) ?? 0, Math.min(1, fraction)));
    this.draw();
  }
  hide() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.screen.classList.add('leaving');
    setTimeout(() => {
      if (this.screen.classList.contains('leaving')) this.screen.classList.add('hidden');
    }, 600);
  }
  private draw() {
    let total = 0;
    let current = '';
    for (const { id, label, share } of LOADING_STEPS) {
      const done = this.done.get(id) ?? 0;
      total += done * share;
      const row = this.rows.get(id)!;
      row.classList.toggle('done', done >= 1);
      row.classList.toggle('active', this.done.has(id) && done < 1);
      if (!current && this.done.has(id) && done < 1) current = label;
    }
    const percent = Math.round(total * 100);
    element('entering-percent').textContent = String(percent);
    element('entering-bar').style.transform = `scaleX(${total})`;
    const meter = element('entering-meter');
    meter.setAttribute('aria-valuenow', String(percent));
    if (current) element('entering-now').textContent = `${current}…`;
  }
  private nextTip() {
    this.tip = (this.tip + 1) % TIPS.length;
    const tip = element('entering-tip');
    tip.textContent = TIPS[this.tip]!;
    // Start its fade again.
    tip.style.animation = 'none';
    void tip.offsetWidth;
    tip.style.animation = '';
  }
}
/** Let the page draw what was just changed before the next long piece of work. */
export const painted = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 20)));
