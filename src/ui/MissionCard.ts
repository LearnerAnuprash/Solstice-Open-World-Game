import type { PictogramName } from './Pictograms.js';
import { drawPictogram } from './Pictograms.js';
import { element, setText } from './dom.js';

/** A mission as it is put to the player standing at its marker. */
export interface Offer {
  id: string;
  title: string;
  tagline: string;
  place: string;
  icon: PictogramName;
  pay: string;
  /** Why the pay is what it is: a run of missions, or done before. */
  payNote: string;
  xp: number;
  minutes: number;
  /** Seats to fill, and who is in the crew. */
  crew: number;
  members: readonly { name: string; here: boolean }[];
  /** What is still missing before it can start; null when it can. */
  need: string | null;
  /** The key that starts it, or deals with what is missing. */
  key: string;
  action: string;
}
export interface Outcome {
  title: string;
  icon: PictogramName;
  passed: boolean;
  detail: string;
  /** The team's name and run, and what it has left to do. */
  team: string;
  next: string;
}

/** A pictogram as an element, sharp on any screen. */
export function pictogram(name: PictogramName, size: number, color: string) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * 2;
  canvas.style.width = canvas.style.height = `${size}px`;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (ctx) drawPictogram(ctx, name, size, size, size * 2, color);
  return canvas;
}
const put = (id: string, name: PictogramName, size: number, color: string) =>
  element(id).replaceChildren(pictogram(name, size, color));

/**
 * How missions are put to the player: a briefing at the marker, a title as one begins, and
 * how it came out with what is next.
 */
export class MissionCard {
  private offered = '';
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** The briefing beside whoever stands at a marker; null puts it away. */
  offer(offer: Offer | null) {
    // How the last one came out has the screen first.
    if (!element('mission-title').classList.contains('hidden')) offer = null;
    const key = offer ? JSON.stringify(offer) : '';
    if (key === this.offered) return;
    const fresh = !this.offered;
    this.offered = key;
    const card = element('briefing');
    card.classList.toggle('hidden', !offer);
    if (!offer) return;
    if (fresh) put('briefing-icon', offer.icon, 34, '#141c05');
    setText(element('briefing-place'), offer.place.toUpperCase());
    setText(element('briefing-title'), offer.title);
    setText(element('briefing-tagline'), offer.tagline);
    setText(element('briefing-pay'), offer.pay);
    setText(element('briefing-note'), offer.payNote);
    setText(element('briefing-xp'), `${offer.xp} XP`);
    setText(element('briefing-time'), `${offer.minutes} min`);
    const seats = element('briefing-crew');
    seats.replaceChildren();
    for (let i = 0; i < Math.max(offer.crew, offer.members.length); i++) {
      const member = offer.members[i];
      const seat = document.createElement('li');
      seat.className = member ? (member.here ? 'here' : 'away') : 'open';
      seat.textContent = member ? member.name : 'Open seat';
      seats.append(seat);
    }
    const act = element('briefing-act');
    act.classList.toggle('missing', !!offer.need);
    setText(element('briefing-key'), offer.key);
    setText(element('briefing-action'), offer.action);
    setText(element('briefing-need'), offer.need ?? '');
  }
  /** A mission begins: its name across the screen for a few seconds. */
  begin(title: string, icon: PictogramName, objective: string, team: string) {
    this.show('begin', 4600);
    put('mission-title-icon', icon, 46, '#ffce4a');
    setText(element('mission-title-over'), team);
    setText(element('mission-title-name'), title);
    setText(element('mission-title-detail'), objective);
    setText(element('mission-title-next'), '');
  }
  outcome({ title, icon, passed, detail, team, next }: Outcome) {
    this.show(passed ? 'passed' : 'failed', 7000);
    put('mission-title-icon', icon, 46, passed ? '#c1ee80' : '#ff8a5c');
    setText(element('mission-title-over'), passed ? 'MISSION PASSED' : 'MISSION FAILED');
    setText(element('mission-title-name'), title);
    setText(element('mission-title-detail'), [detail, team].filter(Boolean).join(' · '));
    setText(element('mission-title-next'), next);
  }
  private show(tone: string, time: number) {
    const card = element('mission-title');
    clearTimeout(this.timer);
    card.className = 'mission-title hidden';
    void card.offsetWidth;
    // Both take the middle of the screen: the card is the bigger news.
    element('banner').classList.add('hidden');
    card.className = `mission-title ${tone}`;
    this.timer = setTimeout(() => card.classList.add('hidden'), time);
  }
  clear() {
    clearTimeout(this.timer);
    element('mission-title').classList.add('hidden');
    this.offer(null);
  }
}
