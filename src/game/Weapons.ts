import { MAX_ROUNDS, WEAPON_PRICES, parseLoadout } from '../../shared/protocol.js';

export interface Weapon {
  name: string;
  /** `fists` is the bare-handed default every player has. */
  kind: 'fists' | 'melee' | 'gun' | 'rocket' | 'sword' | 'bow';
  model?: string;
  range: number;
  damage: number;
  interval: number;
  magazine: number;
  reload: number;
  /** Rounds sold at a time, when that is not a magazine: arrows come by the bundle. */
  pack?: number;
  pellets: number;
  spread: number;
  automatic: boolean;
  aimFov: number;
  /** Swords are earned by level, not bought. */
  level: number;
  /** Gun shop price of the weapon alone (guns are sold empty); 0 for what cannot be bought. */
  price: number;
  /** One magazine's worth of rounds at the gun shop; 0 for weapons without ammunition. */
  magazinePrice: number;
  /** The most spare rounds a player can carry. */
  maxReserve: number;
}
const weapon = (
  data: Partial<Weapon> & Pick<Weapon, 'name' | 'kind' | 'damage' | 'range'>,
): Weapon => ({
  interval: 0.4,
  magazine: 0,
  reload: 0,
  pellets: 1,
  spread: 0,
  automatic: false,
  aimFov: 42,
  level: 1,
  price: 0,
  magazinePrice: 0,
  maxReserve: 0,
  ...data,
});
/**
 * Every weapon, by slot. The slots are what the network sends, so new weapons go at the
 * end: the fists are slot 9, the bow slot 10.
 */
const ARMORY: Weapon[] = [
  weapon({
    name: 'BRASS KNUCKLES',
    kind: 'melee',
    range: 2.5,
    damage: 34,
    interval: 0.42,
  }),
  weapon({
    name: 'PISTOL',
    kind: 'gun',
    model: 'Pistol_1',
    range: 100,
    damage: 38,
    interval: 0.27,
    magazine: 12,
    reload: 1.1,
    spread: 0.014,
    magazinePrice: 55,
  }),
  weapon({
    name: 'ASSAULT RIFLE',
    kind: 'gun',
    model: 'AssaultRifle_1',
    range: 170,
    damage: 28,
    interval: 0.11,
    magazine: 30,
    reload: 1.7,
    spread: 0.025,
    automatic: true,
    aimFov: 36,
    magazinePrice: 110,
  }),
  weapon({
    name: 'SHOTGUN',
    kind: 'gun',
    model: 'Shotgun_1',
    range: 38,
    damage: 20,
    interval: 0.85,
    magazine: 6,
    reload: 2.1,
    pellets: 8,
    spread: 0.1,
    aimFov: 45,
    magazinePrice: 70,
  }),
  weapon({
    name: 'SMG',
    kind: 'gun',
    model: 'SubmachineGun_1',
    range: 80,
    damage: 19,
    interval: 0.065,
    magazine: 40,
    reload: 1.4,
    spread: 0.045,
    automatic: true,
    magazinePrice: 90,
  }),
  weapon({
    name: 'SNIPER RIFLE',
    kind: 'gun',
    model: 'SniperRifle_1',
    range: 420,
    damage: 160,
    interval: 1.2,
    magazine: 5,
    reload: 2.5,
    spread: 0.06,
    aimFov: 16,
    magazinePrice: 150,
  }),
  weapon({
    name: 'BAZOOKA',
    kind: 'rocket',
    range: 220,
    damage: 190,
    interval: 1.4,
    magazine: 1,
    reload: 2.8,
    aimFov: 38,
    magazinePrice: 400,
  }),
  weapon({ name: 'WARDEN SWORD', kind: 'sword', range: 3.2, damage: 70, interval: 0.55, level: 2 }),
  weapon({ name: 'DAWNBREAKER', kind: 'sword', range: 4, damage: 125, interval: 0.48, level: 4 }),
  weapon({ name: 'FISTS', kind: 'fists', range: 2.2, damage: 14, interval: 0.45 }),
  weapon({
    name: 'HUNTING BOW',
    kind: 'bow',
    range: 160,
    damage: 95,
    interval: 0.2,
    magazine: 1,
    reload: 0.55,
    pack: 10,
    aimFov: 40,
    magazinePrice: 40,
  }),
];
export const WEAPONS: readonly Weapon[] = ARMORY.map((w, slot) => ({
  ...w,
  price: WEAPON_PRICES[slot],
  maxReserve: Math.max(0, MAX_ROUNDS[slot] - w.magazine),
}));
export const FISTS = 9;
export const BOW = 10;
/** Whether a weapon is a firearm: held, heard and reported to the police as one. */
export const firearm = (weapon: Weapon | undefined) => !!weapon?.magazine && weapon.kind !== 'bow';
/** What can be slung on the back, out of the hands. */
export const slings = (weapon: Weapon | undefined) =>
  weapon?.kind === 'sword' || weapon?.kind === 'bow';
/** The sniper rifle's slot: it has a scope. */
export const SNIPER = 5;
/** Hotbar order: hands first, then sidearm to heavy, then the earned swords. */
export const HOTBAR: readonly number[] = [FISTS, 0, 1, 4, 3, 2, 5, 6, BOW, 7, 8];
/** What the gun shops sell, in the order they show it. */
export const SHOP_STOCK: readonly number[] = HOTBAR.filter((slot) => WEAPONS[slot].price > 0);

/**
 * Gun shop pricing, the same rule for every gun. The gun is sold empty. Ammunition comes
 * one or two magazines at a time, and the pack of two costs 10% less than two singles.
 * Bought with the gun as a kit, the two magazines are half price.
 * The pistol: $400 alone, $55 a magazine, $100 for two, $450 as a kit.
 */
export const AMMO_PACKS = [1, 2] as const;
export type AmmoPack = (typeof AMMO_PACKS)[number];
const roundTo = (amount: number, step: number) => Math.round(amount / step) * step;
/** Rounds in a pack of `magazines` magazines for the weapon in `slot`. */
export const packRounds = (slot: number, magazines: AmmoPack) =>
  (WEAPONS[slot].pack ?? WEAPONS[slot].magazine) * magazines;
/** What a pack of `magazines` magazines costs for the weapon in `slot`. */
export function packPrice(slot: number, magazines: AmmoPack) {
  const single = WEAPONS[slot].magazinePrice;
  return magazines === 1 ? single : roundTo(single * magazines * 0.9, 5);
}
/** The gun and two magazines bought together; 0 for weapons without ammunition. */
export function kitPrice(slot: number) {
  const weapon = WEAPONS[slot];
  if (!weapon.price || !weapon.magazinePrice) return 0;
  return roundTo(weapon.price + packPrice(slot, 2) / 2, 5);
}
/**
 * A pack that only partly fits what the player can carry is sold for what fits: the
 * rounds that fit, and their share of the price (rounded up to the dollar).
 */
export function packSale(arsenal: Arsenal, slot: number, magazines: AmmoPack) {
  const rounds = Math.min(packRounds(slot, magazines), arsenal.room(slot));
  const full = packRounds(slot, magazines);
  return { rounds, price: rounds ? Math.ceil((packPrice(slot, magazines) * rounds) / full) : 0 };
}

/** What a player owns, as saved: bought weapons and the rounds they carry (loaded + spare). */
export interface Loadout {
  weapons: number[];
  ammo: number[];
}
export const EMPTY_LOADOUT: Readonly<Loadout> = Object.freeze({ weapons: [], ammo: [] });

/** Keep only weapons that can be bought, and ammunition within what they can carry. */
export function normalizeLoadout(value: unknown): Loadout {
  const candidate = value && typeof value === 'object' ? (value as Partial<Loadout>) : {};
  return parseLoadout(candidate.weapons, candidate.ammo);
}

export class Arsenal {
  slot = FISTS;
  level = 1;
  /** Bought weapons (the fists and earned swords are always to hand). */
  readonly owned = new Set<number>();
  /** Rounds loaded in each weapon. */
  ammo: number[] = WEAPONS.map(() => 0);
  /** Spare rounds for each weapon. */
  reserve: number[] = WEAPONS.map(() => 0);
  cooldown = 0;
  reloading = 0;
  /** Set when the trigger was pulled on an empty gun with nothing left to load. */
  dry = false;
  private held = false;
  get weapon() {
    return WEAPONS[this.slot];
  }
  /** Can this slot be equipped: the fists, a bought weapon, or a sword earned by level. */
  unlocked(slot: number) {
    const weapon = WEAPONS[slot];
    if (!Number.isInteger(slot) || !weapon) return false;
    if (weapon.kind === 'fists') return true;
    if (weapon.kind === 'sword') return weapon.level <= this.level || this.lent?.slot === slot;
    return this.owned.has(slot);
  }
  /** Everything to hand, in hotbar order. */
  get available() {
    return HOTBAR.filter((slot) => this.unlocked(slot));
  }
  equip(slot: number) {
    if (!this.unlocked(slot) || slot === this.slot) return false;
    this.slot = slot;
    this.reloading = 0;
    this.held = false;
    this.dry = false;
    return true;
  }
  cycle(direction: number) {
    const sign = Math.sign(direction);
    const list = this.available;
    if (!sign || list.length < 2) return this.slot;
    const index = list.indexOf(this.slot);
    this.equip(list[(index + sign + list.length) % list.length]);
    return this.slot;
  }
  /** Total rounds for a weapon, loaded and spare. */
  rounds(slot = this.slot) {
    return this.ammo[slot] + this.reserve[slot];
  }
  /** A reload has begun (for its sounds). */
  onReload: ((weapon: Weapon) => void) | null = null;
  reload() {
    const weapon = this.weapon;
    if (!weapon.magazine || this.reloading) return false;
    if (this.ammo[this.slot] >= weapon.magazine || this.reserve[this.slot] <= 0) return false;
    this.reloading = weapon.reload;
    this.onReload?.(weapon);
    return true;
  }
  update(dt: number, trigger: boolean) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.reloading > 0) {
      this.reloading = Math.max(0, this.reloading - dt);
      if (!this.reloading) {
        const take = Math.min(this.weapon.magazine - this.ammo[this.slot], this.reserve[this.slot]);
        this.ammo[this.slot] += take;
        this.reserve[this.slot] -= take;
      }
    }
    const fire =
      trigger && (this.weapon.automatic || !this.held) && !this.cooldown && !this.reloading;
    const pressed = trigger && !this.held;
    this.held = trigger;
    if (!trigger) this.dry = false;
    if (!fire) return false;
    if (this.weapon.magazine && this.ammo[this.slot] === 0) {
      if (!this.reload() && pressed) this.dry = true;
      return false;
    }
    if (this.weapon.magazine) this.ammo[this.slot]--;
    this.cooldown = this.weapon.interval;
    return true;
  }
  /** A weapon from the gun shop: it comes empty (ammunition is sold by the magazine). */
  buy(slot: number) {
    const weapon = WEAPONS[slot];
    if (!weapon || !weapon.price || this.owned.has(slot)) return false;
    this.owned.add(slot);
    this.ammo[slot] = 0;
    this.reserve[slot] = 0;
    return true;
  }
  /** How many more rounds this player can carry for an owned gun, loaded and spare. */
  room(slot: number) {
    const weapon = WEAPONS[slot];
    if (!weapon?.magazinePrice || !this.owned.has(slot)) return 0;
    return Math.max(0, weapon.magazine + weapon.maxReserve - this.rounds(slot));
  }
  /** Bought rounds: they load an empty magazine first, and the rest are spare. */
  addAmmo(slot: number, rounds: number) {
    const take = Math.min(rounds, this.room(slot));
    if (take <= 0) return 0;
    const weapon = WEAPONS[slot];
    const load = this.reloading && slot === this.slot ? 0 : weapon.magazine - this.ammo[slot];
    const loaded = Math.min(take, Math.max(0, load));
    this.ammo[slot] += loaded;
    this.reserve[slot] += take - loaded;
    return take;
  }
  /** Spawning (a new game, the hospital, release from jail): bare hands, nothing drawn. */
  holster() {
    this.slot = FISTS;
    this.cooldown = this.reloading = 0;
    this.held = false;
    this.dry = false;
  }
  /**
   * Killed: everything carried is gone, guns and rounds alike. The swords were earned, not
   * bought, and stay; what a mission lent is still the mission's.
   */
  loseAll() {
    const lent = this.lent;
    const lost = [...this.owned].some((slot) => slot !== lent?.slot || lent.owned);
    if (lent) Object.assign(lent, { owned: false, ammo: 0, reserve: 0 });
    for (const slot of [...this.owned]) {
      if (slot === lent?.slot) continue;
      this.owned.delete(slot);
      this.ammo[slot] = this.reserve[slot] = 0;
    }
    if (!this.unlocked(this.slot)) this.holster();
    return lost;
  }
  /** A gun a mission lends: what this player had of it before, to go back to. */
  private lent: { slot: number; owned: boolean; ammo: number; reserve: number } | null = null;
  get borrowed() {
    return this.lent?.slot ?? null;
  }
  /** Hand over a loaded gun with a magazine to spare, until `giveBack`. */
  lend(slot: number) {
    if (this.lent?.slot === slot || !WEAPONS[slot]) return false;
    this.giveBack();
    this.lent = {
      slot,
      owned: this.owned.has(slot),
      ammo: this.ammo[slot],
      reserve: this.reserve[slot],
    };
    this.owned.add(slot);
    this.ammo[slot] = WEAPONS[slot].magazine;
    this.reserve[slot] =
      (WEAPONS[slot].pack ?? WEAPONS[slot].magazine) * (WEAPONS[slot].pack ? 2 : 1);
    return true;
  }
  giveBack() {
    const { lent } = this;
    if (!lent) return;
    this.lent = null;
    this.ammo[lent.slot] = lent.ammo;
    this.reserve[lent.slot] = lent.reserve;
    if (lent.owned) return;
    this.owned.delete(lent.slot);
    if (this.slot === lent.slot) this.holster();
  }
  /** What is this player's own: nothing borrowed is ever saved. */
  loadout(): Loadout {
    const { lent } = this;
    const weapons = [...this.owned]
      .filter((slot) => slot !== lent?.slot || lent.owned)
      .sort((a, b) => a - b);
    return {
      weapons,
      ammo: WEAPONS.map((_, slot) =>
        slot === lent?.slot
          ? lent.ammo + lent.reserve
          : this.owned.has(slot)
            ? this.rounds(slot)
            : 0,
      ),
    };
  }
  /** Restore a saved loadout: each gun's rounds fill its magazine first. */
  apply(value: unknown) {
    const loadout = normalizeLoadout(value);
    this.lent = null;
    this.owned.clear();
    for (const slot of loadout.weapons) this.owned.add(slot);
    this.ammo = WEAPONS.map((w, slot) => Math.min(w.magazine, loadout.ammo[slot]));
    this.reserve = WEAPONS.map((_, slot) => loadout.ammo[slot] - this.ammo[slot]);
    if (!this.unlocked(this.slot)) this.holster();
  }
}
