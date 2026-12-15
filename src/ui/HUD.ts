import type { Progression } from '../game/Progression.js';
import type { Monsters } from '../entities/Monsters.js';
import type { Position2D } from '../core/types.js';
import type { Combat } from '../game/Combat.js';
import { ATMOSPHERES, RACE } from '../core/config.js';
import { distance2D } from '../core/math.js';
import type { Atmosphere, Quality, SaveData } from '../core/types.js';
import type { Vehicle } from '../entities/Vehicle.js';
import type { Race } from '../game/Race.js';
import type { Character } from '../entities/Character.js';
import type { Offer } from '../game/Dialogue.js';
import type { Prompt } from '../game/Heists.js';
import type { Mission } from '../game/Missions.js';

export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Required UI element #${id} is missing.`);
  return found as T;
}
interface Handlers {
  play: () => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  race: () => void;
  map: () => void;
  quality: (quality: Quality) => void;
  atmosphere: (name: Atmosphere) => void;
  sound: () => void;
}
export class HUD {
  private readonly speed = element('speed');
  private readonly gear = element('gear');
  private readonly rev = element('rev-bar');
  private readonly nitro = element('nitro-bar');
  private readonly nitroPercent = element('nitro-percent');
  private readonly vehicleName = element('vehicle-name');
  private readonly transmission = element('transmission');
  private readonly districtLabel = element('district');
  private readonly toastElement = element('toast');
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  constructor(handlers: Handlers, settings: SaveData) {
    const click = (id: string, action: () => void) =>
      element(id).addEventListener('click', () => {
        action();
        element<HTMLButtonElement>(id).blur();
      });
    click('play-button', handlers.play);
    click('menu-button', handlers.pause);
    click('resume-button', handlers.resume);
    click('reset-button', handlers.reset);
    click('race-button', handlers.race);
    click('map-button', handlers.map);
    click('close-map', handlers.map);
    click('sound', handlers.sound);
    document.querySelector('.brand')!.addEventListener('click', (event) => {
      event.preventDefault();
      handlers.pause();
    });
    click('fullscreen-button', () => {
      const request = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
      void request.catch(() => this.toast('Your browser could not enter fullscreen.'));
    });
    const quality = element<HTMLSelectElement>('quality');
    quality.value = settings.quality;
    quality.addEventListener('change', () => handlers.quality(quality.value as Quality));
    const time = element<HTMLSelectElement>('time-setting');
    time.value = settings.atmosphere;
    time.addEventListener('change', () => handlers.atmosphere(time.value as Atmosphere));
    this.setAtmosphere(settings.atmosphere);
    this.setSound(settings.sound);
  }
  start() {
    element('welcome').classList.add('hidden');
    element('hud').classList.remove('hidden');
  }
  pause(show: boolean) {
    element('pause').classList.toggle('hidden', !show);
    if (show) element('resume-button').focus();
  }
  map(show: boolean) {
    element('map-overlay').classList.toggle('hidden', !show);
    if (show) element('close-map').focus();
  }
  setAtmosphere(name: Atmosphere) {
    element('clock').textContent = ATMOSPHERES[name].time;
  }
  setSound(enabled: boolean) {
    element('sound').textContent = enabled ? 'SOUND ON' : 'SOUND OFF';
  }
  setWalking(walking: boolean) {
    element('mode-label').textContent = walking ? 'ON FOOT' : 'FREE ROAM';
    const controls = document.querySelector('.bottom-controls')!;
    controls.innerHTML = walking
      ? '<span><kbd>W A S D</kbd> WALK</span><span><kbd>SHIFT</kbd> RUN</span><span><kbd>SPACE</kbd> JUMP</span><span><kbd>E</kbd> ENTER CAR</span><span><kbd>SCROLL / 1–9</kbd> WEAPONS</span><span><kbd>RMB</kbd> AIM</span><span><kbd>LMB / F</kbd> ATTACK</span><span><kbd>T</kbd> RELOAD</span>'
      : '<span><kbd>W A S D</kbd> DRIVE</span><span><kbd>SPACE</kbd> HANDBRAKE</span><span><kbd>E</kbd> EXIT CAR</span><span><kbd>C</kbd> CAMERA</span><span><kbd>MOUSE</kbd> CLICK TO LOOK</span>';
  }
  updateVitals(character: Character, vehicle: Vehicle | null, respawn: number, combat: Combat) {
    const { health, stamina, dead } = character.vitals;
    document.querySelector('.player-panel')!.classList.toggle('hidden', !!vehicle);
    element('health-value').textContent = String(Math.ceil(health));
    element('stamina-value').textContent = String(Math.ceil(stamina));
    element('health-value').style.color = health < 30 ? '#ff8e86' : '#bdff9e';
    element('weapon-info').classList.toggle('hidden', !!vehicle);
    element('crosshair').classList.toggle('hidden', !!vehicle || dead);
    element('hit-marker').classList.toggle('hidden', combat.hitMarker <= 0 || !!vehicle);
    element('hit-marker').textContent = combat.lastHit;
    element('weapon-name').textContent = character.arsenal.weapon.name;
    element('weapon-ammo').textContent =
      character.arsenal.reloading > 0
        ? `RELOADING ${character.arsenal.reloading.toFixed(1)}s`
        : character.arsenal.weapon.magazine
          ? `${character.arsenal.ammo[character.arsenal.slot]} / ${character.arsenal.weapon.magazine}`
          : 'MELEE';
    document
      .querySelectorAll<HTMLElement>('[data-slot]')
      .forEach((e) =>
        e.classList.toggle('selected', Number(e.dataset.slot) === character.arsenal.slot),
      );
    element<HTMLMeterElement>('health-bar').value = health;
    element<HTMLMeterElement>('stamina-bar').value = stamina;
    const scoped = !vehicle && !dead && character.aiming && character.arsenal.slot === 5;
    element('scope-overlay').classList.toggle('hidden', !scoped);
    element('crosshair').classList.toggle('hidden', !!vehicle || dead || scoped);
    element('crosshair').classList.toggle('aiming', character.aiming);
    document
      .querySelectorAll<HTMLElement>('[data-slot]')
      .forEach((slot) =>
        slot.classList.toggle('locked', !character.arsenal.unlocked(Number(slot.dataset.slot))),
      );
    element('death-notice').classList.toggle('hidden', !dead);
    element('respawn-countdown').textContent =
      `Returning to the nearest hospital in ${Math.ceil(respawn || 3)}s`;
  }
  updateProgress(progression: Progression, monsters: Monsters, focus: Position2D) {
    element('level-value').textContent = `LEVEL ${progression.level}`;
    element('xp-label').textContent = `${progression.progress} / ${progression.required()} XP`;
    element<HTMLMeterElement>('xp-bar').max = progression.required();
    element<HTMLMeterElement>('xp-bar').value = progression.progress;
    element('unlock-next').textContent =
      progression.level < 2
        ? 'Level 2 · Warden Sword'
        : progression.level < 4
          ? 'Level 4 · Dawnbreaker'
          : 'Both swords unlocked · 8 / 9 to equip';
    const creature = monsters.nearest(focus);
    element('encounter').classList.toggle('hidden', !creature);
    if (creature) {
      element('creature-name').textContent =
        `${creature.kind.toUpperCase()} · ${creature.windup > 0 ? 'ATTACK INCOMING' : creature.alerted ? 'HOSTILE' : 'VILLAGE CREATURE'}`;
      element<HTMLMeterElement>('creature-health').max = creature.maxHealth;
      element<HTMLMeterElement>('creature-health').value = creature.health;
      element('creature-hp').textContent = `${Math.ceil(creature.health)} HP · ${creature.xp} XP`;
    }
  }
  private bannerTimer: ReturnType<typeof setTimeout> | undefined;
  private shownCash = -1;
  money(cash: number) {
    if (cash === this.shownCash) return;
    const money = element('money');
    if (cash > this.shownCash && this.shownCash >= 0) {
      money.classList.toggle('gain', false);
      void money.offsetWidth;
      money.classList.toggle('gain', true);
    }
    this.shownCash = cash;
    money.textContent = '$' + cash.toLocaleString('en-US');
  }
  wanted(level: number, searching: boolean) {
    const wanted = element('wanted');
    wanted.innerHTML = '<b>' + '★'.repeat(level) + '</b>' + '★'.repeat(5 - level);
    wanted.classList.toggle('searching', searching);
    wanted.setAttribute('aria-label', 'Wanted level ' + level + ' of 5');
  }
  armor(value: number) {
    element('armor-row').classList.toggle('hidden', value <= 0);
    element('armor-bar').classList.toggle('hidden', value <= 0);
    element('armor-value').textContent = String(Math.ceil(value));
    element<HTMLMeterElement>('armor-bar').value = value;
  }
  subtitle(name: string | null, text: string) {
    element('subtitle').classList.toggle('hidden', !text);
    element('subtitle-name').textContent = name ?? '';
    element('subtitle-text').textContent = text;
  }
  offer(offer: Offer | null) {
    element('offer').classList.toggle('hidden', !offer);
    if (!offer) return;
    element('offer-title').textContent = offer.title + (offer.reward ? ' · ' + offer.reward : '');
    element('offer-description').textContent = offer.description;
  }
  objective(mission: Mission | null) {
    element('objective').classList.toggle('hidden', !mission);
    if (!mission) return;
    element('objective-title').textContent = mission.title.toUpperCase();
    element('objective-text').textContent = mission.objective;
    const timer = element('objective-timer');
    timer.classList.toggle('hidden', mission.timeLeft === null);
    if (mission.timeLeft !== null) {
      const time = Math.ceil(mission.timeLeft);
      timer.textContent = Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0');
      timer.style.color = time < 15 ? '#ffab97' : '';
    }
  }
  /** Context prompt (buy, drill, sleep) that replaces the car prompt while shown. */
  prompt(prompt: Prompt | null) {
    const progress = element('progress');
    progress.classList.toggle('hidden', prompt?.progress === undefined);
    if (prompt?.progress !== undefined)
      progress.querySelector('span')!.style.width = Math.round(prompt.progress * 100) + '%';
    if (!prompt) return false;
    const interaction = element('interaction');
    interaction.classList.toggle('hidden', false);
    interaction.querySelector('kbd')!.classList.toggle('hidden', !prompt.key);
    interaction.querySelector('kbd')!.textContent = prompt.key ?? '';
    interaction.querySelector('span')!.textContent = prompt.text;
    return true;
  }
  banner(title: string, detail = '', tone: 'good' | 'bad' | 'neutral' = 'neutral') {
    clearTimeout(this.bannerTimer);
    const banner = element('banner');
    banner.className = 'banner ' + tone;
    element('banner-title').textContent = title;
    element('banner-detail').textContent = detail;
    this.bannerTimer = setTimeout(() => banner.classList.toggle('hidden', true), 4200);
  }
  toast(message: string) {
    clearTimeout(this.toastTimer);
    this.toastElement.textContent = message;
    this.toastElement.classList.add('visible');
    this.toastTimer = setTimeout(() => this.toastElement.classList.remove('visible'), 4000);
  }
  update(
    vehicle: Vehicle | null,
    character: Character,
    district: string,
    /** Getting into a nearby car: which key, and what it does. */
    nearby: { key: string; text: string } | null,
    race: Race,
  ) {
    const speed = Math.round(Math.abs(vehicle?.speed ?? character.speed) * 3.6);
    this.speed.textContent = String(speed).padStart(3, '0');
    this.gear.textContent = vehicle
      ? vehicle.speed < -0.5
        ? 'R'
        : speed < 2
          ? 'N'
          : String(Math.min(6, 1 + Math.floor(speed / 35)))
      : '↟';
    this.rev.style.width = `${Math.min(100, speed / 2.1)}%`;
    this.nitro.style.width = `${vehicle?.nitro ?? 0}%`;
    this.nitroPercent.textContent = vehicle ? `${Math.round(vehicle.nitro)}%` : '—';
    this.vehicleName.textContent = vehicle?.name ?? 'EXPLORER';
    this.transmission.textContent = vehicle ? vehicle.kind.toUpperCase() : 'ON FOOT';
    this.districtLabel.textContent = district;
    element('interaction').classList.toggle(
      'hidden',
      !!vehicle || !nearby || character.vitals.dead,
    );
    if (nearby) {
      element('interaction').querySelector('kbd')!.classList.toggle('hidden', false);
      element('interaction').querySelector('kbd')!.textContent = nearby.key;
      element('interaction').querySelector('span')!.textContent = nearby.text;
    }
    element('mission').classList.toggle('hidden', !race.active);
    element('activity-card').classList.toggle(
      'hidden',
      race.active || !element('objective').classList.contains('hidden'),
    );
    element('checkpoint-label').classList.toggle('hidden', !race.active);
    if (race.active) {
      element('mission-checkpoint').innerHTML =
        `${String(race.checkpoint + 1).padStart(2, '0')} <span>/ ${String(RACE.checkpoints.length).padStart(2, '0')}</span>`;
      const time = Math.ceil(race.remaining);
      element('mission-time').textContent =
        `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
      element('mission-time').style.color = time < 25 ? '#ffab97' : '';
      element('checkpoint-distance').textContent =
        `${Math.round(distance2D(vehicle?.position ?? character.position, race.target))} m`;
      element('mode-label').textContent = 'COASTLINE SPRINT';
    } else element('mode-label').textContent = vehicle ? 'FREE ROAM' : 'ON FOOT';
  }
}
