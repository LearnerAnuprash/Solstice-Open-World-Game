import type { Progression } from '../game/Progression.js';
import type { Monsters } from '../entities/Monsters.js';
import type { Position2D } from '../core/types.js';
import type { Combat } from '../game/Combat.js';
import { RACE } from '../core/config.js';
import { distance2D } from '../core/math.js';
import type { Vehicle } from '../entities/Vehicle.js';
import type { Race } from '../game/Race.js';
import type { Character } from '../entities/Character.js';
import type { Offer } from '../game/Dialogue.js';
import type { Prompt } from '../game/Heists.js';
import type { Mission } from '../game/Missions.js';
import { SNIPER, WEAPONS, type Arsenal } from '../game/Weapons.js';

export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Required UI element #${id} is missing.`);
  return found as T;
}
interface Handlers {
  play: () => void;
  resume: () => void;
  reset: () => void;
  exit: () => void;
  /** A pause-menu page opened (the settings page needs the settings form moved into it). */
  page: (page: string) => void;
}
const clock = (seconds: number) => {
  const time = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
};
const money = (amount: number) => '$' + Math.round(amount).toLocaleString('en-US');

/**
 * The heads-up display, laid out the way open-world games usually do: the radar with health
 * and armor under it at the bottom left, cash, wanted level and weapon at the top right,
 * hints at the top left, the objective at the bottom center and timers at the bottom right.
 * The middle of the screen stays clear.
 */
export class HUD {
  private readonly speed = element('speed');
  private readonly gear = element('gear');
  private readonly nitro = element('nitro-bar');
  private readonly vehicleName = element('vehicle-name');
  private readonly districtLabel = element('district');
  private readonly feed = element('toast');
  private readonly weaponBar = element('weapon-bar');
  private weaponTimer: ReturnType<typeof setTimeout> | undefined;
  private shownSlots = '';
  private bannerTimer: ReturnType<typeof setTimeout> | undefined;
  private shownCash = -1;
  private mapTimer: ReturnType<typeof setTimeout> | undefined;
  constructor(handlers: Handlers) {
    const click = (id: string, action: () => void) =>
      element(id).addEventListener('click', () => {
        action();
        element<HTMLButtonElement>(id).blur();
      });
    click('play-button', handlers.play);
    click('reset-button', handlers.reset);
    click('exit-confirm', handlers.exit);
    for (const tab of document.querySelectorAll<HTMLButtonElement>('.pause-tab'))
      tab.addEventListener('click', () => {
        const page = tab.dataset.tab!;
        if (page === 'resume') return handlers.resume();
        this.pausePage(page);
        handlers.page(page);
      });
  }
  start() {
    element('welcome').classList.add('hidden');
    element('hud').classList.remove('hidden');
  }
  pause(show: boolean) {
    element('pause').classList.toggle('hidden', !show);
    if (show) this.pausePage('settings');
    if (show) element('resume-button').focus();
  }
  private pausePage(page: string) {
    for (const tab of document.querySelectorAll<HTMLElement>('.pause-tab'))
      tab.classList.toggle('current', tab.dataset.tab === page);
    for (const section of document.querySelectorAll<HTMLElement>('.pause-page'))
      section.classList.toggle('hidden', section.dataset.page !== page);
  }
  /** The map is shown while Tab is held and fades out when it is let go. */
  map(show: boolean) {
    const overlay = element('map-overlay');
    clearTimeout(this.mapTimer);
    if (show) {
      overlay.classList.remove('hidden');
      void overlay.offsetWidth;
      overlay.classList.add('open');
    } else {
      overlay.classList.remove('open');
      this.mapTimer = setTimeout(() => overlay.classList.add('hidden'), 220);
    }
  }
  updateVitals(character: Character, vehicle: Vehicle | null, respawn: number, combat: Combat) {
    const { health, stamina, armor, dead } = character.vitals;
    const arsenal = character.arsenal;
    element('health-bar').style.width = `${Math.max(0, Math.min(100, health))}%`;
    element('health-meter').classList.toggle('low', health < 30 && !dead);
    element('armor-bar').style.width = `${Math.max(0, Math.min(100, armor))}%`;
    element('armor-meter').classList.toggle('empty', armor <= 0);
    element('stamina-bar').style.width = `${Math.max(0, Math.min(100, stamina))}%`;
    element('stamina-meter').classList.toggle('full', stamina >= 99.5);
    const onFoot = !vehicle;
    const weapon = arsenal.weapon;
    element('weapon-info').classList.toggle('hidden', !onFoot || dead);
    element('weapon-name').textContent = weapon.name;
    element('weapon-ammo').textContent = arsenal.reloading
      ? 'RELOADING'
      : weapon.magazine
        ? `${arsenal.ammo[arsenal.slot]} / ${arsenal.reserve[arsenal.slot]}`
        : '';
    element('weapon-info').classList.toggle(
      'empty',
      !!weapon.magazine && !arsenal.reloading && arsenal.rounds() === 0,
    );
    const scoped = onFoot && !dead && character.aiming && arsenal.slot === SNIPER;
    element('scope-overlay').classList.toggle('hidden', !scoped);
    element('crosshair').classList.toggle('hidden', !onFoot || dead || scoped);
    element('crosshair').classList.toggle('aiming', character.aiming);
    element('hit-marker').classList.toggle('hidden', combat.hitMarker <= 0 || !onFoot);
    element('hit-marker').textContent = combat.lastHit;
    element('death-notice').classList.toggle('hidden', !dead);
    element('respawn-countdown').textContent = `Back at the hospital in ${Math.ceil(respawn || 3)}`;
    this.weapons(arsenal);
  }
  /** The weapons to hand, shown for a moment whenever the choice changes. */
  private weapons(arsenal: Arsenal) {
    const slots = arsenal.available;
    const key = `${slots.join(',')}|${arsenal.slot}`;
    if (key === this.shownSlots) return;
    const first = !this.shownSlots;
    this.shownSlots = key;
    this.weaponBar.replaceChildren(
      ...slots.map((slot, index) => {
        const item = document.createElement('li');
        item.classList.toggle('current', slot === arsenal.slot);
        const number = document.createElement('kbd');
        number.textContent = String(index + 1);
        item.append(number, WEAPONS[slot].name);
        return item;
      }),
    );
    if (first) return;
    this.weaponBar.classList.add('visible');
    clearTimeout(this.weaponTimer);
    this.weaponTimer = setTimeout(() => this.weaponBar.classList.remove('visible'), 2400);
  }
  updateProgress(progression: Progression, monsters: Monsters, focus: Position2D) {
    element('level-value').textContent = `LV ${progression.level}`;
    element('xp-bar').style.width =
      `${Math.round((progression.progress / Math.max(1, progression.required())) * 100)}%`;
    const creature = monsters.nearest(focus);
    element('encounter').classList.toggle('hidden', !creature);
    if (creature) {
      element('creature-name').textContent =
        `${creature.kind.toUpperCase()}${creature.windup > 0 ? ' · ATTACKING' : creature.alerted ? ' · HOSTILE' : ''}`;
      element('creature-health').style.width =
        `${Math.round((creature.health / creature.maxHealth) * 100)}%`;
      element('creature-hp').textContent = `${creature.xp} XP`;
    }
  }
  money(cash: number) {
    if (cash === this.shownCash) return;
    const label = element('money');
    if (cash > this.shownCash && this.shownCash >= 0) {
      label.classList.remove('gain');
      void label.offsetWidth;
      label.classList.add('gain');
    }
    this.shownCash = cash;
    label.textContent = money(cash);
  }
  /** Stolen cash or a crew cut waiting until the police are lost. */
  held(amount: number) {
    element('held').classList.toggle('hidden', amount <= 0);
    element('held-amount').textContent = `+${money(amount)}`;
  }
  wanted(level: number, searching: boolean) {
    const wanted = element('wanted');
    wanted.classList.toggle('hidden', level <= 0);
    wanted.replaceChildren(
      ...Array.from({ length: 5 }, (_, i) => {
        const star = document.createElement('i');
        star.className = i < level ? 'on' : '';
        return star;
      }),
    );
    wanted.classList.toggle('searching', searching);
    wanted.setAttribute('aria-label', `Wanted level ${level} of 5`);
  }
  subtitle(name: string | null, text: string) {
    element('subtitle').classList.toggle('hidden', !text);
    element('subtitle-name').textContent = name ?? '';
    element('subtitle-text').textContent = text;
  }
  offer(offer: Offer | null) {
    element('offer').classList.toggle('hidden', !offer);
    if (!offer) return;
    element('offer-title').textContent = offer.title + (offer.reward ? ` · ${offer.reward}` : '');
    element('offer-description').textContent = offer.description;
  }
  objective(mission: Mission | null) {
    element('objective').classList.toggle('hidden', !mission);
    const row = element('objective-timer-row');
    row.classList.toggle('hidden', !mission || mission.timeLeft === null);
    if (!mission) return;
    element('objective-text').textContent = mission.objective;
    element('objective-title').textContent = mission.title.toUpperCase();
    if (mission.timeLeft !== null) {
      element('objective-timer').textContent = clock(mission.timeLeft);
      row.classList.toggle('urgent', mission.timeLeft < 15);
    }
  }
  /** Context prompt (buy, drill, sleep) that replaces the car prompt while shown. */
  prompt(prompt: Prompt | null) {
    const progress = element('progress');
    progress.classList.toggle('hidden', prompt?.progress === undefined);
    if (prompt?.progress !== undefined)
      progress.querySelector('span')!.style.width = `${Math.round(prompt.progress * 100)}%`;
    if (!prompt) return false;
    this.hint(prompt.key ?? null, prompt.text);
    return true;
  }
  private hint(key: string | null, text: string) {
    const interaction = element('interaction');
    interaction.classList.remove('hidden');
    const kbd = interaction.querySelector('kbd')!;
    kbd.classList.toggle('hidden', !key);
    kbd.textContent = key ?? '';
    interaction.querySelector('span')!.textContent = text;
  }
  banner(title: string, detail = '', tone: 'good' | 'bad' | 'neutral' = 'neutral') {
    clearTimeout(this.bannerTimer);
    const banner = element('banner');
    banner.className = `banner ${tone}`;
    element('banner-title').textContent = title;
    element('banner-detail').textContent = detail;
    this.bannerTimer = setTimeout(() => banner.classList.add('hidden'), 4200);
  }
  /** Notifications stack above the radar and fade on their own. */
  toast(message: string) {
    const last = this.feed.lastElementChild as HTMLElement | null;
    if (last?.textContent === message && !last.classList.contains('leaving')) {
      last.classList.remove('bump');
      void last.offsetWidth;
      last.classList.add('bump');
      return;
    }
    const item = document.createElement('p');
    item.textContent = message;
    this.feed.append(item);
    while (this.feed.children.length > 3) this.feed.firstElementChild!.remove();
    setTimeout(() => item.classList.add('leaving'), 5200);
    setTimeout(() => item.remove(), 5600);
  }
  update(
    vehicle: Vehicle | null,
    character: Character,
    district: string,
    /** Getting into a nearby car: which key, and what it does. */
    nearby: { key: string; text: string } | null,
    race: Race,
  ) {
    element('drive-info').classList.toggle('hidden', !vehicle);
    if (vehicle) {
      const speed = Math.round(Math.abs(vehicle.speed) * 3.6);
      this.speed.textContent = String(speed);
      this.gear.textContent =
        vehicle.speed < -0.5
          ? 'R'
          : speed < 2
            ? 'N'
            : String(Math.min(6, 1 + Math.floor(speed / 35)));
      this.nitro.style.width = `${vehicle.nitro}%`;
      this.vehicleName.textContent = vehicle.name;
    }
    this.districtLabel.textContent = district;
    const interaction = element('interaction');
    interaction.classList.toggle('hidden', !!vehicle || !nearby || character.vitals.dead);
    if (nearby && !vehicle && !character.vitals.dead) this.hint(nearby.key, nearby.text);
    element('race-checkpoint-row').classList.toggle('hidden', !race.active);
    element('race-time-row').classList.toggle('hidden', !race.active);
    element('checkpoint-label').classList.toggle('hidden', !race.active);
    if (race.active) {
      element('mission-checkpoint').textContent =
        `${race.checkpoint + 1} / ${RACE.checkpoints.length}`;
      element('mission-time').textContent = clock(race.remaining);
      element('race-time-row').classList.toggle('urgent', race.remaining < 25);
      element('checkpoint-distance').textContent =
        `${Math.round(distance2D(vehicle?.position ?? character.position, race.target))} m`;
    }
  }
}
