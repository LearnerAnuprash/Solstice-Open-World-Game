import type { DuelState, FighterState } from '../../shared/duel.js';
import { ruleOf } from '../../shared/duel.js';
import { dollars } from '../core/format.js';
import { element, setStyle, setText } from './dom.js';

interface Row {
  box: HTMLElement;
  bar: HTMLElement;
  ghost: HTMLElement;
  pips: HTMLElement;
}

/**
 * A sword fight on screen: everyone's health and rounds across the top, the clock between
 * them, the rule and countdown before a round, and who took it after.
 */
export class DuelHud {
  private readonly panel = element('duel');
  private readonly call = element('duel-call');
  private readonly rows = new Map<string, Row>();
  private shown = '';
  private called = '';

  show(state: DuelState, self: string, clock: number, health: (f: FighterState) => number) {
    this.panel.classList.remove('hidden');
    const key = state.fighters.map((f) => f.id).join('|');
    if (key !== this.shown) this.build(state, self, key);
    for (const f of state.fighters) {
      const row = this.rows.get(f.id)!;
      const left = f.down || f.gone ? 0 : health(f);
      setStyle(row.bar, 'transform', `scaleX(${left / 100})`);
      setStyle(row.ghost, 'transform', `scaleX(${left / 100})`);
      row.box.classList.toggle('down', f.down);
      row.box.classList.toggle('gone', f.gone);
      row.box.classList.toggle('low', left > 0 && left < 30);
      Array.from(row.pips.children).forEach((pip, i) => pip.classList.toggle('won', i < f.wins));
    }
    const left = Math.max(
      0,
      Math.ceil(Math.min(state.ends, state.ends) - Math.max(clock, state.go)),
    );
    setText(element('duel-clock'), state.over ? '·' : String(left));
    setText(element('duel-round'), `ROUND ${state.round} · ${ruleOf(state.round).name}`);
  }
  private build(state: DuelState, self: string, key: string) {
    this.shown = key;
    this.rows.clear();
    const sides = [element('duel-left'), element('duel-right')];
    for (const side of sides) side.replaceChildren();
    // The player's own bar is always the first on the left.
    const order = [...state.fighters].sort((a, b) => Number(b.id === self) - Number(a.id === self));
    order.forEach((f, i) => {
      const box = document.createElement('div');
      box.className = `duelist${f.id === self ? ' mine' : ''}`;
      const name = document.createElement('b');
      name.textContent = f.id === self ? 'YOU' : f.name.toUpperCase();
      const track = document.createElement('div');
      track.className = 'duel-bar';
      const ghost = document.createElement('i'),
        bar = document.createElement('span');
      track.append(ghost, bar);
      const pips = document.createElement('em');
      for (let n = 0; n < state.need; n++) pips.append(document.createElement('i'));
      box.append(name, track, pips);
      sides[i % 2]!.append(box);
      this.rows.set(f.id, { box, bar, ghost, pips });
    });
  }
  /** Words in the middle of the screen; the same ones again change nothing. */
  say(title: string | null, detail = '', tone: '' | 'good' | 'bad' = '') {
    const words = title === null ? '' : `${title}|${detail}`;
    if (words === this.called) return false;
    this.called = words;
    this.call.className = title === null ? 'duel-call hidden' : `duel-call ${tone}`;
    if (title === null) return false;
    setText(element('duel-call-title'), title);
    setText(element('duel-call-detail'), detail);
    this.call.style.animation = 'none';
    void this.call.offsetWidth;
    this.call.style.animation = '';
    return true;
  }
  close() {
    this.panel.classList.add('hidden');
    this.say(null);
    this.shown = '';
  }
  champion(name: string | null, purse: number) {
    this.say(
      name ? `${name.toUpperCase()} WINS` : 'YOU HOLD THE RING',
      purse ? `The purse is ${dollars(purse)}` : 'Tidewater Ring',
      name ? 'bad' : 'good',
    );
  }
}
