import { SHOP_STOCK, WEAPONS, type Arsenal } from '../game/Weapons.js';
import { element } from './HUD.js';

export interface ShopHooks {
  cash(): number;
  /** Buy the weapon in this slot; the game takes the money and says how it went. */
  buy(slot: number): void;
  /** Buy a box of ammunition for the weapon in this slot. */
  ammo(slot: number): void;
  closed(): void;
}

const price = (amount: number) => '$' + amount.toLocaleString('en-US');

/** The gun shop counter: weapons to buy, and ammunition by the box for the ones you own. */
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
      if (button.dataset.action === 'buy') hooks.buy(slot);
      else hooks.ammo(slot);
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
          const buy = document.createElement('button');
          buy.type = 'button';
          buy.className = 'shop-buy';
          buy.dataset.action = 'buy';
          buy.dataset.slot = String(slot);
          buy.textContent = `BUY ${price(weapon.price)}`;
          buy.disabled = cash < weapon.price;
          actions.append(buy);
        } else if (weapon.ammoBox) {
          const rounds = document.createElement('span');
          rounds.className = 'shop-rounds';
          rounds.textContent = `${arsenal.rounds(slot)} / ${weapon.magazine + weapon.maxReserve} rounds`;
          const ammo = document.createElement('button');
          ammo.type = 'button';
          ammo.className = 'shop-ammo';
          ammo.dataset.action = 'ammo';
          ammo.dataset.slot = String(slot);
          const full = !arsenal.canCarry(slot);
          ammo.textContent = full ? 'FULL' : `+${weapon.ammoBox} · ${price(weapon.ammoPrice)}`;
          ammo.disabled = full || cash < weapon.ammoPrice;
          actions.append(rounds, ammo);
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
}
