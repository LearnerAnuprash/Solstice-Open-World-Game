import type { TaxiMeter } from '../game/Taxi.js';
import { CHARGE } from '../game/Melee.js';
import type { Progression } from '../game/Progression.js';
import type { Monsters } from '../entities/Monsters.js';
import type { Position2D } from '../core/types.js';
import type { Combat } from '../game/Combat.js';
import type { Vehicle } from '../entities/Vehicle.js';
import type { Character } from '../entities/Character.js';
import type { Prompt } from '../game/Heists.js';
import { SNIPER, WEAPONS, type Arsenal } from '../game/Weapons.js';
import { element, percent, setStyle, setText, setVariable } from './dom.js';
import { dollars } from '../core/format.js';
interface Handlers {
  play: () => void;
  resume: () => void;
  exit: () => void;
  /** A pause-menu page opened (the settings page needs the settings form moved into it). */
  page: (page: string) => void;
}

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
  private readonly flight = element('flight-info');
  private readonly vehicleName = element('vehicle-name');
  private readonly districtLabel = element('district');
  private readonly feed = element('toast');
  private readonly weaponBar = element('weapon-bar');
  /** Written every frame: looked up once, and only changed when their values change. */
  private readonly vitals = {
    health: element('health-bar'),
    healthMeter: element('health-meter'),
    armor: element('armor-bar'),
    armorMeter: element('armor-meter'),
    stamina: element('stamina-bar'),
    staminaMeter: element('stamina-meter'),
    weaponInfo: element('weapon-info'),
    weaponName: element('weapon-name'),
    weaponAmmo: element('weapon-ammo'),
    scope: element('scope-overlay'),
    crosshair: element('crosshair'),
    hitMarker: element('hit-marker'),
    deathNotice: element('death-notice'),
    respawn: element('respawn-countdown'),
  };
  private readonly progress = {
    level: element('level-value'),
    xp: element('xp-bar'),
    encounter: element('encounter'),
    creature: element('creature-name'),
    creatureHealth: element('creature-health'),
    creatureXp: element('creature-hp'),
  };
  private readonly interaction = element('interaction');
  private readonly driveInfo = element('drive-info');
  private readonly breath = element('scope-breath');
  private shownWanted = '';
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
  /** How much breath the scoped shooter has left to hold, 0 to 1. */
  scopeBreath(breath: number, holding: boolean) {
    setStyle(this.breath, 'width', percent(breath * 100));
    this.breath.parentElement!.parentElement!.classList.toggle('holding', holding);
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
    const ui = this.vitals;
    setStyle(ui.health, 'width', percent(health));
    ui.healthMeter.classList.toggle('low', health < 30 && !dead);
    setStyle(ui.armor, 'width', percent(armor));
    ui.armorMeter.classList.toggle('empty', armor <= 0);
    setStyle(ui.stamina, 'width', percent(stamina));
    ui.staminaMeter.classList.toggle('full', stamina >= 99.5);
    // A tank's gun has a sight of its own, but no rounds to count here.
    const onFoot = !vehicle;
    const tank = !!vehicle?.armor;
    const weapon = arsenal.weapon;
    const bow = weapon.kind === 'bow';
    ui.weaponInfo.classList.toggle('hidden', !onFoot || dead);
    setText(ui.weaponName, weapon.name);
    setText(
      ui.weaponAmmo,
      bow
        ? `${arsenal.rounds()} arrows`
        : arsenal.reloading
          ? 'RELOADING'
          : weapon.magazine
            ? `${arsenal.ammo[arsenal.slot]} / ${arsenal.reserve[arsenal.slot]}`
            : '',
    );
    ui.weaponInfo.classList.toggle(
      'empty',
      !!weapon.magazine && !arsenal.reloading && arsenal.rounds() === 0,
    );
    const scoped = onFoot && !dead && character.aiming && arsenal.slot === SNIPER;
    ui.scope.classList.toggle('hidden', !scoped);
    ui.crosshair.classList.toggle('hidden', !(onFoot || tank) || dead || scoped);
    ui.crosshair.classList.toggle('aiming', character.aiming || character.draw > 0);
    // The bow's crosshair closes as the string comes back.
    setVariable(ui.crosshair, '--draw', bow ? String(Math.round(character.draw * 20) / 20) : '0');
    ui.hitMarker.classList.toggle('hidden', combat.hitMarker <= 0 || !(onFoot || tank));
    if (combat.landed !== this.shownHits) {
      this.shownHits = combat.landed;
      const down = combat.lastHit !== 'HIT';
      ui.hitMarker.className = `hit-marker${down ? ' down' : ''}${combat.critical ? ' critical' : ''}${combat.headshot ? ' head' : ''}`;
      // Start its little animation over for every hit.
      void ui.hitMarker.offsetWidth;
      ui.hitMarker.classList.add('struck');
      // Only what a creature was worth is written out.
      setText(
        element('hit-xp'),
        combat.lastHit.startsWith('+') ? combat.lastHit : combat.headshot ? 'HEADSHOT' : '',
      );
    }
    ui.deathNotice.classList.toggle('hidden', !dead);
    setText(ui.respawn, `Back at the hospital in ${Math.ceil(respawn || 3)}`);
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
  updateProgress(progression: Progression, monsters: Monsters, focus: Position2D & { y: number }) {
    const ui = this.progress;
    setText(ui.level, `LV ${progression.level}`);
    setStyle(
      ui.xp,
      'width',
      percent((progression.progress / Math.max(1, progression.required())) * 100),
    );
    const creature = monsters.nearest(focus);
    ui.encounter.classList.toggle('hidden', !creature);
    if (creature) {
      setText(
        ui.creature,
        `${creature.kind.toUpperCase()}${creature.chief ? ' CHIEF' : ''}${creature.windup > 0 ? ' · ATTACKING' : creature.alerted ? ' · HOSTILE' : ''}`,
      );
      setStyle(ui.creatureHealth, 'width', percent((creature.health / creature.maxHealth) * 100));
      setText(ui.creatureXp, `${creature.xp * (creature.chief ? 4 : 1)} XP`);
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
    label.textContent = dollars(cash);
  }
  /** Stolen cash or a crew cut waiting until the police are lost. */
  held(amount: number) {
    element('held').classList.toggle('hidden', amount <= 0);
    setText(element('held-amount'), `+${dollars(amount)}`);
  }
  wanted(level: number, searching: boolean) {
    const wanted = element('wanted');
    wanted.classList.toggle('hidden', level <= 0);
    wanted.classList.toggle('searching', searching);
    // Ten times a second: the stars are only rebuilt when the level changes.
    const shown = String(level);
    if (shown === this.shownWanted) return;
    this.shownWanted = shown;
    wanted.replaceChildren(
      ...Array.from({ length: 5 }, (_, i) => {
        const star = document.createElement('i');
        star.className = i < level ? 'on' : '';
        return star;
      }),
    );
    wanted.setAttribute('aria-label', `Wanted level ${level} of 5`);
  }
  /** The taxi's meter, while its light is on. */
  taxi(meter: TaxiMeter | null) {
    const box = element('taxi');
    box.classList.toggle('hidden', !meter);
    if (!meter) return;
    setText(element('taxi-title'), meter.title);
    setText(element('taxi-place'), meter.place);
    setText(element('taxi-fare'), meter.fare ? dollars(meter.fare) : '–');
    setText(element('taxi-streak'), meter.streak ? `${meter.streak} in a row` : '');
    element('taxi-tip').classList.toggle('hidden', meter.tip === null);
    if (meter.tip !== null) setStyle(element('taxi-tip-bar'), 'width', percent(meter.tip * 100));
  }
  private shownHits = 0;
  private hurtTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * A blow taken: the edge of the view reddens, and an arc round the middle points to where
   * it came from (`from`: radians to the left of the view, or null for nowhere).
   */
  hurt(from: number | null, strength: number) {
    const box = element('hurt');
    box.classList.remove('shown');
    void box.offsetWidth;
    box.style.setProperty('--hurt', String(0.35 + strength * 0.65));
    const arc = element('hurt-arc');
    arc.classList.toggle('hidden', from === null);
    if (from !== null) arc.style.transform = `rotate(${(-from * 180) / Math.PI}deg)`;
    box.classList.add('shown');
    clearTimeout(this.hurtTimer);
    this.hurtTimer = setTimeout(() => box.classList.remove('shown'), 900);
  }
  /** Winding up a held blow: how far along the bar (null when not), and whether to let go now. */
  charge(charge: number | null, perfect: boolean) {
    const box = element('charge');
    box.classList.toggle('hidden', charge === null);
    if (charge === null) return;
    box.classList.toggle('perfect', perfect);
    box.classList.toggle('late', charge > CHARGE.perfect[1]);
    setStyle(element('charge-fill'), 'width', percent(Math.min(1, charge / CHARGE.full) * 100));
  }
  private flourishTimer: ReturnType<typeof setTimeout> | undefined;
  /** One word for a moment that was earned: a critical, a parry. */
  flourish(word: string) {
    const label = element('flourish');
    label.className = 'flourish';
    setText(label, word);
    void label.offsetWidth;
    label.classList.add('shown');
    clearTimeout(this.flourishTimer);
    this.flourishTimer = setTimeout(() => (label.className = 'flourish hidden'), 750);
  }
  /** Someone in the air with a jet on their tail: being locked on to, or a missile coming. */
  threat(threat: 'lock' | 'missile' | null) {
    const box = element('air-threat');
    box.classList.toggle('hidden', !threat);
    box.classList.toggle('inbound', threat === 'missile');
    setText(element('air-threat-text'), threat === 'missile' ? 'MISSILE' : 'LOCKING ON');
  }
  subtitle(name: string | null, text: string) {
    element('subtitle').classList.toggle('hidden', !text);
    element('subtitle-name').textContent = name ?? '';
    element('subtitle-text').textContent = text;
  }
  /** Context prompt (buy, drill, sleep) that replaces the car prompt while shown. */
  prompt(prompt: Prompt | null) {
    const progress = element('progress');
    progress.classList.toggle('hidden', prompt?.progress === undefined);
    const bar = progress.querySelector('span');
    if (prompt?.progress !== undefined && bar)
      setStyle(bar, 'width', `${Math.round(prompt.progress * 100)}%`);
    if (!prompt) return false;
    this.hint(prompt.key ?? null, prompt.text);
    return true;
  }
  private hint(key: string | null, text: string) {
    const interaction = this.interaction;
    interaction.classList.remove('hidden');
    const kbd = interaction.querySelector('kbd');
    if (kbd) {
      kbd.classList.toggle('hidden', !key);
      setText(kbd, key ?? '');
    }
    const label = interaction.querySelector('span');
    if (label) setText(label, text);
  }
  banner(title: string, detail = '', tone: 'good' | 'bad' | 'neutral' = 'neutral') {
    // A mission's card has the middle of the screen: say it at the side instead.
    if (!element('mission-title').classList.contains('hidden'))
      return this.toast([title, detail].filter(Boolean).join(' · '));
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
  ) {
    this.driveInfo.classList.toggle('hidden', !vehicle);
    if (vehicle) {
      // What flies and what is armored show their own state, and their hull for the nitro.
      const machine = vehicle.air ?? vehicle.armor;
      this.driveInfo.classList.toggle('flying', !!machine);
      if (machine) setText(this.flight, machine.status());
      const speed = Math.round(Math.abs(vehicle.speed) * 3.6);
      setText(this.speed, String(speed));
      setText(
        this.gear,
        vehicle.horse
          ? vehicle.horse.pace
          : vehicle.speed < -0.5
            ? 'R'
            : speed < 2
              ? 'N'
              : // A bike's own gearbox, which its dash and engine note follow too.
                String(vehicle.gearbox?.gear ?? Math.min(6, 1 + Math.floor(speed / 35))),
      );
      setStyle(this.nitro, 'width', percent(machine ? machine.condition : vehicle.nitro));
      setText(this.vehicleName, vehicle.name);
    }
    setText(this.districtLabel, district);
    this.interaction.classList.toggle('hidden', !!vehicle || !nearby || character.vitals.dead);
    if (nearby && !vehicle && !character.vitals.dead) this.hint(nearby.key, nearby.text);
  }
}
