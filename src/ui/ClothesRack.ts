import { OUTFITS, outfitById } from '../../shared/outfits.js';
import { element } from './HUD.js';

export interface RackHooks {
  cash(): number;
  /** Outfits bought so far (the starters are everyone's). */
  owned(): readonly string[];
  wearing(): string;
  /** Buy an outfit; the game takes the money, puts it on and says how it went. */
  buy(id: string): void;
  wear(id: string): void;
  /** Show an outfit on the player while browsing; null puts their own back on. */
  preview(id: string | null): void;
  closed(): void;
}

const price = (amount: number) => '$' + amount.toLocaleString('en-US');
const hex = (color: number) => '#' + color.toString(16).padStart(6, '0');

/**
 * The clothes shop's rails: every outfit, tried on by picking it. Outfits you have (the
 * three starters and any bought) are put on here too.
 */
export class ClothesRack {
  /** Whether the rails are open; `venue` is the shop's id. */
  open = false;
  venue = '';
  private trying: string | null = null;
  private readonly root = element('clothes-rack');
  private readonly list = element('rack-list');
  constructor(private readonly hooks: RackHooks) {
    element('rack-close').addEventListener('click', () => this.close());
    this.list.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const item = target.closest<HTMLLIElement>('li');
      if (!item) return;
      const id = item.dataset.id!;
      const button = target.closest<HTMLButtonElement>('button');
      if (button) {
        if (button.disabled) return;
        if (button.dataset.action === 'buy') hooks.buy(id);
        else {
          this.trying = null;
          hooks.wear(id);
        }
        return;
      }
      // Picking an outfit on the rails tries it on.
      this.trying = this.trying === id || id === hooks.wearing() ? null : id;
      hooks.preview(this.trying);
      this.render();
    });
  }
  show(name: string, venue: string) {
    this.open = true;
    this.venue = venue;
    this.trying = null;
    element('rack-name').textContent = name;
    this.root.classList.remove('hidden');
    this.render();
    this.list.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }
  close() {
    if (!this.open) return;
    this.open = false;
    if (this.trying) this.hooks.preview(null);
    this.trying = null;
    this.root.classList.add('hidden');
    this.hooks.closed();
  }
  /** After a purchase: whatever was being tried on is now simply worn. */
  bought() {
    this.trying = null;
    this.render();
  }
  render() {
    if (!this.open) return;
    const cash = this.hooks.cash();
    const owned = this.hooks.owned();
    const wearing = this.hooks.wearing();
    element('rack-cash').textContent = price(cash);
    this.list.replaceChildren(
      ...OUTFITS.map(({ id }) => {
        const outfit = outfitById(id)!;
        const mine = outfit.price === 0 || owned.includes(id);
        const item = document.createElement('li');
        item.className = 'rack-item';
        item.dataset.id = id;
        item.classList.toggle('owned', id === wearing);
        item.classList.toggle('trying', id === this.trying);
        const swatch = document.createElement('i');
        swatch.className = 'rack-swatch';
        swatch.style.setProperty('--swatch', hex(outfit.swatch));
        const info = document.createElement('div');
        info.className = 'shop-info';
        const name = document.createElement('b');
        name.textContent = outfit.name.toUpperCase();
        const detail = document.createElement('small');
        detail.textContent = id === this.trying ? `Trying on · ${outfit.blurb}` : outfit.blurb;
        info.append(name, detail);
        const actions = document.createElement('div');
        actions.className = 'shop-actions';
        const button = document.createElement('button');
        button.type = 'button';
        if (!mine) {
          button.className = 'shop-buy';
          button.dataset.action = 'buy';
          button.textContent = `BUY ${price(outfit.price)}`;
          button.disabled = cash < outfit.price;
        } else {
          button.className = 'shop-ammo';
          button.dataset.action = 'wear';
          button.textContent = id === wearing ? 'WEARING' : 'WEAR';
          button.disabled = id === wearing;
        }
        actions.append(button);
        item.append(swatch, info, actions);
        return item;
      }),
    );
  }
}
