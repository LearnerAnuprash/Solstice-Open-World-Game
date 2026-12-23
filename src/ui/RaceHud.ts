import { ordinal, raceTime } from '../../shared/race.js';
import type { RacerState } from '../../shared/protocol.js';
import { dollars } from '../core/format.js';
import { element, setText } from './dom.js';
import type { Astray } from '../game/RaceGuide.js';

const WARNINGS: Record<Exclude<Astray, null>, [string, string]> = {
  'wrong-way': ['WRONG WAY', 'Turn round · R puts you back on the road'],
  missed: ['MISSED A CHECKPOINT', 'Go back through it · or press R'],
  'off-track': ['OFF THE TRACK', 'Press R to get back on the road'],
};

/** A race on screen: place and time, the countdown, wrong way, and how it came out. */
export class RaceHud {
  private readonly panel = element('race');
  private readonly place = element('race-place');
  private readonly field = element('race-field');
  private readonly clock = element('race-time');
  private readonly list = element('race-list');
  private readonly warning = element('race-warning');
  private readonly count = element('race-count');
  private readonly results = element('race-results');
  private counted = '';
  private listed = '';
  private hide: ReturnType<typeof setTimeout> | undefined;
  private fade: ReturnType<typeof setTimeout> | undefined;

  /** The panel while racing: standings from the server, the clock from this game. */
  show(racers: readonly RacerState[], self: string, elapsed: number, closing: number | null) {
    this.panel.classList.remove('hidden');
    const mine = racers.findIndex((r) => r.id === self);
    setText(this.place, mine < 0 || racers[mine]!.out ? 'OUT' : ordinal(mine + 1));
    setText(this.field, `/ ${racers.length}`);
    setText(this.clock, raceTime(racers[mine]?.time ?? Math.max(0, elapsed)));
    element('race-closing').classList.toggle('hidden', closing === null);
    if (closing !== null)
      setText(element('race-closing'), `Finish within ${Math.max(0, Math.ceil(closing))} s`);
    const listed = racers.map((r) => `${r.id}${status(r)}`).join('|');
    if (listed === this.listed) return;
    this.listed = listed;
    this.list.replaceChildren(...racers.map((r, i) => row(r, i, self)));
  }
  close() {
    this.panel.classList.add('hidden');
    this.warn(null);
    this.countdown(null);
  }
  warn(astray: Astray) {
    this.warning.classList.toggle('hidden', !astray);
    if (!astray) return;
    const [title, detail] = WARNINGS[astray];
    setText(element('race-warning-title'), title);
    setText(element('race-warning-detail'), detail);
    this.warning.classList.toggle('back', astray === 'wrong-way');
  }
  /** 3, 2, 1, GO: returns true when a new number came up. */
  countdown(text: string | null) {
    const shown = text ?? '';
    if (shown === this.counted) return false;
    this.counted = shown;
    clearTimeout(this.fade);
    this.count.classList.toggle('hidden', !text);
    if (!text) return false;
    this.count.textContent = text;
    this.count.classList.toggle('go', text === 'GO!');
    this.count.style.animation = 'none';
    void this.count.offsetWidth;
    this.count.style.animation = '';
    return true;
  }
  /** The podium: the winner in large, everyone's place and time under it. */
  finish(racers: readonly RacerState[], self: string, purse: number, note?: string) {
    this.close();
    const winner = racers[0];
    if (!winner) return;
    const won = winner.id === self;
    this.results.classList.toggle('won', won);
    element('race-winner').textContent = won ? 'YOU WIN!' : `${winner.name.toUpperCase()} WINS`;
    element('race-purse').textContent = note
      ? note
      : won
        ? `First prize: ${dollars(purse)}`
        : `First prize of ${dollars(purse)} goes to ${winner.name}`;
    element('race-final').replaceChildren(...racers.map((r, i) => row(r, i, self)));
    this.results.classList.remove('hidden');
    clearTimeout(this.hide);
    this.hide = setTimeout(() => this.results.classList.add('hidden'), 12_000);
  }
}
const status = (r: RacerState) =>
  r.time !== null
    ? raceTime(r.time)
    : r.out
      ? 'OUT'
      : `${Math.floor(Math.min(0.99, r.progress) * 100)}%`;
function row(r: RacerState, i: number, self: string) {
  const item = document.createElement('li');
  item.classList.toggle('me', r.id === self);
  item.classList.toggle('out', r.out);
  const place = document.createElement('b');
  place.textContent = r.out ? '–' : String(i + 1);
  const name = document.createElement('span');
  name.textContent = r.name;
  const time = document.createElement('em');
  time.textContent = status(r);
  item.append(place, name, time);
  return item;
}
