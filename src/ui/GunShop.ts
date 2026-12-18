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
import { element } from './HUD.js';

export interface ShopHooks {
  cash(): number;
  /** Buy the weapon in this slot, alone or as a kit with two magazines; the game takes the money. */
  buy(slot: number, kit: boolean): void;
  /** Buy one or two magazines of ammunition for the weapon in this slot. */
  ammo(slot: number, magazines: AmmoPack): void;
  closed(): void;
}

const price = (amount: number) => '$' + amount.toLocaleString('en-US');

/**
 * The gun shop counter. Guns are sold empty, or as a kit with two magazines at half price;
 * owned guns take ammunition one or two magazines at a time.
 */
export class GunShop {
  /** The shop being browsed (its venue id), or null when closed. */
  open: string | null = null;
  private readonly root = element('gun-shop');
  private readonly list = element('shop-list');
  constructor(private readonly hooks: ShopHooks) {
    element('shop-close').addEventListener('click', () => this.close());
    this.list.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!button || button.disabled) return;
      const slot = Number(button.dataset.slot);
      const action = button.dataset.action;
      if (action === 'gun' || action === 'kit') hooks.buy(slot, action === 'kit');
      else if (action === 'ammo') hooks.ammo(slot, Number(button.dataset.pack) as AmmoPack);
    });
  }
  show(id: string, name: string, arsenal: Arsenal) {
    this.open = id;
    element('shop-name').textContent = name;
    this.root.classList.remove('hidden');
    this.render(arsenal);
    this.list.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }
  close() {
    if (!this.open) return;
    this.open = null;
    this.root.classList.add('hidden');
    this.hooks.closed();
  }
  render(arsenal: Arsenal) {
    if (!this.open) return;
    const cash = this.hooks.cash();
    element('shop-cash').textContent = price(cash);
    this.list.replaceChildren(
      ...SHOP_STOCK.map((slot) => {
        const weapon = WEAPONS[slot];
        const owned = arsenal.owned.has(slot);
        const item = document.createElement('li');
        item.classList.toggle('owned', owned);
        const info = document.createElement('div');
        info.className = 'shop-info';
        const name = document.createElement('b');
        name.textContent = weapon.name;
        const detail = document.createElement('small');
        detail.textContent = weapon.magazine
          ? `${weapon.damage * weapon.pellets} damage · ${weapon.magazine}-round magazine · ${weapon.range} m`
          : `${weapon.damage} damage · close quarters`;
        info.append(name, detail);
        const actions = document.createElement('div');
        actions.className = 'shop-actions';
        if (!owned) {
          const kit = kitPrice(slot);
          actions.append(
            this.offer({
              action: 'gun',
              slot,
              label: kit ? 'GUN ONLY' : 'BUY',
              cost: weapon.price,
              cash,
              primary: !kit,
              name: weapon.name,
            }),
          );
          if (kit) {
            const rounds = packRounds(slot, 2);
            actions.append(
              this.offer({
                action: 'kit',
                slot,
                label: `GUN + ${rounds} RDS`,
                cost: kit,
                cash,
                primary: true,
                saving: weapon.price + packPrice(slot, 2) - kit,
                name: `${weapon.name} with ${rounds} rounds`,
              }),
            );
          }
        } else if (weapon.magazinePrice) {
          const carried = document.createElement('span');
          carried.className = 'shop-rounds';
          carried.textContent = `${arsenal.rounds(slot)} / ${weapon.magazine + weapon.maxReserve} rounds carried`;
          info.append(carried);
          for (const magazines of AMMO_PACKS) {
            const sale = packSale(arsenal, slot, magazines);
            const whole = sale.rounds === packRounds(slot, magazines);
            actions.append(
              this.offer({
                action: 'ammo',
                slot,
                pack: magazines,
                label: sale.rounds ? `+${sale.rounds} RDS` : 'FULL',
                cost: sale.price,
                cash,
                primary: false,
                // Two magazines at once cost less than two bought one at a time.
                saving: whole ? packPrice(slot, 1) * magazines - sale.price : 0,
                name: `${sale.rounds} rounds for the ${weapon.name}`,
                disabled: !sale.rounds,
              }),
            );
          }
        } else {
          const kept = document.createElement('span');
          kept.className = 'shop-rounds';
          kept.textContent = 'OWNED';
          actions.append(kept);
        }
        item.append(info, actions);
        return item;
      }),
    );
  }
  /** One button on the counter: what it is, its price, and what buying together saves. */
  private offer(offer: {
    action: 'gun' | 'kit' | 'ammo';
    slot: number;
    pack?: AmmoPack;
    label: string;
    cost: number;
    cash: number;
    primary: boolean;
    saving?: number;
    name: string;
    disabled?: boolean;
  }) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `shop-offer ${offer.primary ? 'shop-buy' : 'shop-ammo'}`;
    button.dataset.action = offer.action;
    button.dataset.slot = String(offer.slot);
    if (offer.pack) button.dataset.pack = String(offer.pack);
    const label = document.createElement('small');
    label.textContent = offer.label;
    button.append(label);
    if (!offer.disabled) {
      const cost = document.createElement('b');
      cost.textContent = price(offer.cost);
      button.append(cost);
    }
    if (!offer.disabled && offer.saving && offer.saving > 0) {
      const saving = document.createElement('em');
      saving.textContent = `SAVE ${price(offer.saving)}`;
      button.append(saving);
    }
    button.disabled = !!offer.disabled || offer.cash < offer.cost;
    button.setAttribute(
      'aria-label',
      offer.disabled
        ? `${offer.name}: you carry all you can`
        : `${offer.name}, ${price(offer.cost)}${offer.saving ? `, saves ${price(offer.saving)}` : ''}`,
    );
    return button;
  }
}
