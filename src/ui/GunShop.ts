import {
  AMMO_PACKS,
  SHOP_STOCK,
  WEAPONS,
  kitPrice,
  packPrice,
  packRounds,
  packSale,
  type AmmoPack,
  type Arsenal,
} from '../game/Weapons.js';
import { element, setText } from './dom.js';
import { dollars as price } from '../core/format.js';
import type { Showroom } from '../rendering/Showroom.js';

export interface ShopHooks {
  cash(): number;
  /** Buy the weapon in this slot, alone or as a kit with two magazines; the game takes the money. */
  buy(slot: number, kit: boolean): void;
  /** Buy one or two magazines of ammunition for the weapon in this slot. */
  ammo(slot: number, magazines: AmmoPack): void;
  /** The stand the guns turn on; null until the models are in. */
  stage(): Showroom | null;
  /** A gun is picked up, or a choice made. */
  sound(what: 'pick' | 'choose'): void;
  closed(): void;
}
/** One way to buy: the gun, the gun with magazines, or magazines. */
interface Offer {
  action: 'gun' | 'kit' | 'ammo';
  pack?: AmmoPack;
  label: string;
  detail: string;
  cost: number;
  saving: number;
  /** Why it cannot be had; null when only money is wanting. */
  no: string | null;
  /** What stands on the stage while it is chosen. */
  gun: boolean;
  magazines: number;
}
const BLURBS: Record<number, string> = {
  0: 'Cast brass, four fingers wide. Turns a jab into an argument.',
  1: 'A steel service pistol. Light, honest and quick to the hand.',
  2: 'Thirty rounds, steady at a hundred paces, and hard to break.',
  3: 'A pump gun that owns the room it is standing in.',
  4: 'Small, loud and over before you have finished pulling.',
  5: 'Bolt action under a 4× glass. One breath, one round.',
  10: 'Laminated limbs and a leather grip. Draw it right back, and nobody hears a thing.',
  6: 'A shoulder tube for cars, and for people who hide behind them.',
};

/**
 * The gun shop's counter: every gun as it is, turning on a stand. Pick one from the row
 * below, then the gun alone, the gun with two magazines, or magazines for one you own.
 */
export class GunShop {
  /** The shop being browsed (its venue id), or null when closed. */
  open: string | null = null;
  private slot = SHOP_STOCK[0]!;
  private chosen = '';
  private arsenal: Arsenal | null = null;
  private readonly root = element('gun-shop');
  private readonly list = element('shop-list');
  constructor(private readonly hooks: ShopHooks) {
    element('shop-close').addEventListener('click', () => this.close());
    element('shop-prev').addEventListener('click', () => this.step(-1));
    element('shop-next').addEventListener('click', () => this.step(1));
    element('shop-buy').addEventListener('click', () => this.buy());
    this.list.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (button) this.pick(Number(button.dataset.slot));
    });
    element('shop-offers').addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!button || button.disabled) return;
      this.chosen = button.dataset.key!;
      hooks.sound('choose');
      this.render(this.arsenal!);
    });
    this.root.addEventListener('keydown', (event) => {
      const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!way) return;
      event.preventDefault();
      this.step(way);
    });
  }
  show(id: string, name: string, arsenal: Arsenal) {
    this.open = id;
    setText(element('shop-name'), name);
    this.root.classList.remove('hidden');
    // The gun in hand, if it is one they sell, is the one they put on the stand.
    this.slot = SHOP_STOCK.includes(arsenal.slot) ? arsenal.slot : 1;
    this.chosen = '';
    this.render(arsenal);
    element('shop-buy').focus();
  }
  close() {
    if (!this.open) return;
    this.open = null;
    this.root.classList.add('hidden');
    this.hooks.stage()?.close();
    this.hooks.closed();
  }
  private step(way: number) {
    const at = SHOP_STOCK.indexOf(this.slot);
    this.pick(SHOP_STOCK[(at + way + SHOP_STOCK.length) % SHOP_STOCK.length]!, way);
  }
  private pick(slot: number, way = SHOP_STOCK.indexOf(slot) - SHOP_STOCK.indexOf(this.slot)) {
    if (slot === this.slot) return;
    this.slot = slot;
    this.chosen = '';
    this.hooks.sound('pick');
    this.render(this.arsenal!, way);
  }
  private buy() {
    const offer = this.offers().find((o) => this.keyOf(o) === this.chosen);
    if (!offer || offer.no || !this.open) return;
    if (offer.action === 'ammo') this.hooks.ammo(this.slot, offer.pack!);
    else this.hooks.buy(this.slot, offer.action === 'kit');
  }
  private readonly keyOf = (offer: Offer) => offer.action + (offer.pack ?? '');
  private offers(): Offer[] {
    const arsenal = this.arsenal!;
    const { slot } = this;
    const weapon = WEAPONS[slot]!;
    const bow = weapon.kind === 'bow';
    const owned = arsenal.owned.has(slot);
    const mine = owned ? 'It is yours' : null;
    const offers: Offer[] = [
      {
        action: 'gun',
        label: bow ? 'Bow only' : weapon.magazine ? 'Gun only' : 'The pair',
        detail: bow ? 'No arrows' : weapon.magazine ? 'Comes empty' : 'Nothing to load',
        cost: weapon.price ?? 0,
        saving: 0,
        no: mine,
        gun: true,
        magazines: 0,
      },
    ];
    if (!weapon.magazinePrice) return offers;
    const kit = kitPrice(slot) ?? 0;
    offers.push({
      action: 'kit',
      label: bow ? 'Bow and 2 sheaves' : 'Gun and 2 magazines',
      detail: bow
        ? `${packRounds(slot, 2)} arrows in a quiver`
        : `${packRounds(slot, 2)} rounds, loaded and ready`,
      cost: kit,
      saving: (weapon.price ?? 0) + packPrice(slot, 2) - kit,
      no: mine,
      gun: true,
      magazines: 2,
    });
    for (const pack of AMMO_PACKS) {
      const sale = owned
        ? packSale(arsenal, slot, pack)
        : { rounds: packRounds(slot, pack), price: packPrice(slot, pack) };
      const whole = sale.rounds === packRounds(slot, pack);
      offers.push({
        action: 'ammo',
        pack,
        label: bow
          ? pack === 1
            ? '1 sheaf'
            : `${pack} sheaves`
          : pack === 1
            ? '1 magazine'
            : `${pack} magazines`,
        detail: sale.rounds
          ? `${sale.rounds} ${bow ? 'arrows' : 'rounds'}`
          : 'You carry all you can',
        cost: sale.price,
        // Two magazines at once cost less than two bought one at a time.
        saving: whole ? packPrice(slot, 1) * pack - sale.price : 0,
        no: !owned
          ? bow
            ? 'For a bow you own'
            : 'For a gun you own'
          : sale.rounds
            ? null
            : 'Full',
        gun: false,
        magazines: pack,
      });
    }
    return offers;
  }
  render(arsenal: Arsenal, way = 1) {
    if (!this.open) return;
    this.arsenal = arsenal;
    const cash = this.hooks.cash();
    const { slot } = this;
    const weapon = WEAPONS[slot]!;
    const owned = arsenal.owned.has(slot);
    const stage = this.hooks.stage();
    setText(element('shop-cash'), price(cash));
    setText(element('shop-gun'), weapon.name);
    setText(element('shop-blurb'), BLURBS[slot] ?? '');
    setText(
      element('shop-owned'),
      !owned
        ? ''
        : weapon.magazine
          ? `Yours · ${arsenal.rounds(slot)} of ${weapon.magazine + weapon.maxReserve} ${weapon.kind === 'bow' ? 'arrows' : 'rounds'} carried`
          : 'Yours',
    );
    // How it compares with the rest of the wall.
    const guns = SHOP_STOCK.map((s) => WEAPONS[s]!);
    const stat = (id: string, of: (w: (typeof guns)[number]) => number, text: string) => {
      const most = Math.max(...guns.map(of));
      element(id).style.setProperty(
        '--level',
        String(Math.max(0.04, Math.sqrt(of(weapon) / most))),
      );
      setText(element(`${id}-value`), text);
    };
    stat('stat-damage', (w) => w.damage * w.pellets, String(weapon.damage * weapon.pellets));
    stat('stat-range', (w) => w.range, `${weapon.range} m`);
    stat('stat-rate', (w) => 1 / w.interval, `${Math.round(60 / weapon.interval)}/min`);
    stat('stat-magazine', (w) => w.magazine, weapon.magazine ? String(weapon.magazine) : 'None');

    const offers = this.offers();
    let offer = offers.find((o) => this.keyOf(o) === this.chosen && !o.no);
    if (!offer) {
      // The kit is what most people leave with; for a gun they own, a magazine.
      offer =
        offers.find((o) => !o.no && o.action !== 'gun' && o.cost <= cash) ??
        offers.find((o) => !o.no) ??
        offers[0]!;
      this.chosen = this.keyOf(offer);
    }
    element('shop-offers').replaceChildren(...offers.map((o) => this.card(o, cash)));
    const buy = element<HTMLButtonElement>('shop-buy');
    buy.disabled = !!offer.no || cash < offer.cost;
    buy.textContent =
      offer.no ??
      (cash < offer.cost
        ? `You need ${price(offer.cost - cash)} more`
        : `Buy for ${price(offer.cost)}`);
    this.list.replaceChildren(
      ...SHOP_STOCK.map((s) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.slot = String(s);
        button.setAttribute('aria-pressed', String(s === slot));
        const name = document.createElement('b');
        name.textContent = WEAPONS[s]!.name;
        const cost = document.createElement('small');
        cost.textContent = arsenal.owned.has(s) ? 'Yours' : price(WEAPONS[s]!.price ?? 0);
        const picture = stage?.picture(`gun ${s}`, s);
        button.append(...(picture ? [picture] : []), name, cost);
        item.append(button);
        return item;
      }),
    );
    stage?.gun({ slot, gun: offer.gun, magazines: weapon.magazine ? offer.magazines : 0 }, way);
  }
  private card(offer: Offer, cash: number) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'shop-offer';
    button.dataset.action = offer.action;
    button.dataset.slot = String(this.slot);
    button.dataset.key = this.keyOf(offer);
    if (offer.pack) button.dataset.pack = String(offer.pack);
    button.setAttribute('aria-pressed', String(this.keyOf(offer) === this.chosen));
    button.disabled = !!offer.no;
    button.classList.toggle('dear', !offer.no && cash < offer.cost);
    const label = document.createElement('b');
    label.textContent = offer.label;
    const detail = document.createElement('small');
    detail.textContent = offer.no ?? offer.detail;
    const cost = document.createElement('strong');
    cost.textContent = offer.cost ? price(offer.cost) : '';
    button.append(label, cost, detail);
    if (offer.saving > 0 && !offer.no) {
      const saving = document.createElement('em');
      saving.textContent = `Save ${price(offer.saving)}`;
      button.append(saving);
    }
    return button;
  }
}
