import { OUTFITS, outfitById } from '../../shared/outfits.js';
import { element, setText } from './dom.js';
import { dollars as price } from '../core/format.js';
import type { Appearance } from '../core/Appearance.js';
import type { Showroom } from '../rendering/Showroom.js';

export interface RackHooks {
  cash(): number;
  /** Outfits bought so far (the starters are everyone's). */
  owned(): readonly string[];
  /** The player as they are, clothes included. */
  look(): Appearance;
  /** Buy an outfit; the game takes the money, puts it on and says how it went. */
  buy(id: string): void;
  wear(id: string): void;
  /** The stand they are shown on; null until the models are in. */
  stage(): Showroom | null;
  sound(what: 'pick' | 'choose'): void;
  closed(): void;
}

/**
 * The clothes shop's fitting room: the player stands on the stage in each outfit, turning
 * to show its front and its back, and the next slides in as they go along the rail. Outfits
 * they have (the three starters and any bought) are put on here too.
 */
export class ClothesRack {
  /** Whether the rails are open; `venue` is the shop's id. */
  open = false;
  venue = '';
  private trying: string = OUTFITS[0]!.id;
  private readonly root = element('clothes-rack');
  private readonly list = element('rack-list');
  constructor(private readonly hooks: RackHooks) {
    element('rack-close').addEventListener('click', () => this.close());
    element('rack-prev').addEventListener('click', () => this.step(-1));
    element('rack-next').addEventListener('click', () => this.step(1));
    element('rack-buy').addEventListener('click', () => {
      if (this.mine(this.trying)) hooks.wear(this.trying);
      else hooks.buy(this.trying);
    });
    this.list.addEventListener('click', (event) => {
      const item = (event.target as HTMLElement).closest<HTMLLIElement>('li');
      if (item) this.pick(item.dataset.id!);
    });
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-face]'))
      button.addEventListener('click', () => {
        hooks.stage()?.face(button.dataset.face as 'front' | 'back' | 'turn');
        this.faced(button.dataset.face!);
      });
    this.root.addEventListener('keydown', (event) => {
      const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!way) return;
      event.preventDefault();
      this.step(way);
    });
  }
  private faced(side: string) {
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-face]'))
      button.setAttribute('aria-pressed', String(button.dataset.face === side));
  }
  private readonly mine = (id: string) => !outfitById(id)?.price || this.hooks.owned().includes(id);
  show(name: string, venue: string) {
    this.open = true;
    this.venue = venue;
    setText(element('rack-name'), name);
    this.root.classList.remove('hidden');
    this.trying = this.hooks.look().outfit;
    // Their hair or skin may have changed since the pictures were taken.
    this.hooks.stage()?.forget('outfit');
    this.render();
    this.dress(1);
    element('rack-next').focus();
  }
  close() {
    if (!this.open) return;
    this.open = false;
    this.root.classList.add('hidden');
    this.hooks.stage()?.close();
    this.hooks.closed();
  }
  private step(way: number) {
    const at = OUTFITS.findIndex((o) => o.id === this.trying);
    this.pick(OUTFITS[(at + way + OUTFITS.length) % OUTFITS.length]!.id, way);
  }
  private pick(id: string, way?: number) {
    if (id === this.trying) return;
    const index = (of: string) => OUTFITS.findIndex((o) => o.id === of);
    way ??= index(id) - index(this.trying);
    this.trying = id;
    this.hooks.sound('pick');
    this.render();
    this.dress(way);
  }
  private dress(way: number) {
    this.hooks.stage()?.outfit({ ...this.hooks.look(), outfit: this.trying } as Appearance, way);
    this.faced('turn');
  }
  /** After a purchase: it is worn at once. */
  bought() {
    this.render();
  }
  render() {
    if (!this.open) return;
    const cash = this.hooks.cash();
    const look = this.hooks.look();
    const wearing = look.outfit;
    const outfit = outfitById(this.trying)!;
    const mine = this.mine(this.trying);
    setText(element('rack-cash'), price(cash));
    setText(element('rack-outfit'), outfit.name);
    setText(element('rack-blurb'), outfit.blurb);
    setText(
      element('rack-price'),
      mine
        ? this.trying === wearing
          ? 'You have it on'
          : 'In your wardrobe'
        : price(outfit.price),
    );
    const buy = element<HTMLButtonElement>('rack-buy');
    buy.disabled = this.trying === wearing || (!mine && cash < outfit.price);
    buy.textContent =
      this.trying === wearing
        ? 'Wearing it'
        : mine
          ? 'Wear it'
          : cash < outfit.price
            ? `You need ${price(outfit.price - cash)} more`
            : `Buy for ${price(outfit.price)}`;
    const stage = this.hooks.stage();
    this.list.replaceChildren(
      ...OUTFITS.map(({ id, name, price: cost }) => {
        const item = document.createElement('li');
        item.dataset.id = id;
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-pressed', String(id === this.trying));
        const label = document.createElement('b');
        label.textContent = name;
        const state = document.createElement('small');
        state.textContent = id === wearing ? 'Wearing' : this.mine(id) ? 'Yours' : price(cost);
        const picture = stage?.picture(`outfit ${id}`, { ...look, outfit: id } as Appearance);
        button.append(...(picture ? [picture] : []), label, state);
        item.append(button);
        return item;
      }),
    );
  }
}
