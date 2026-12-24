import { GUNSMITH, apron } from '../entities/Workwear.js';
import { UNIFORMS } from '../../shared/outfits.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Venue } from '../world/Venues.js';
import type { Agent, Agents } from '../entities/Agents.js';
import type { Character } from '../entities/Character.js';
import type { Wanted } from './Police.js';
import type { AudioEngine } from './AudioEngine.js';
import type { Shifts } from './Shifts.js';
import { LINES, pick } from './Dialogue.js';
import { ECONOMY, type BankView } from '../../shared/protocol.js';
import { dollars } from '../core/format.js';

export interface Prompt {
  text: string;
  key?: string;
  /** 0..1 for a progress bar (drilling, emptying a register). */
  progress?: number | undefined;
}
export interface HeistContext {
  character: Character;
  inVehicle: boolean;
  camera: THREE.Camera;
  holdingInteract: boolean;
  elapsed: number;
  cash: number;
  say: (agent: Agent, text: string, urgent?: boolean) => void;
  /** Stolen cash: kept back until the police are lost, and gone if the thief goes down. */
  stash: (amount: number, reason: string) => void;
  spend: (amount: number) => boolean;
  notify: (text: string) => void;
  /** Online: the vault as the server has it, the same for everyone. */
  shared: SharedBank | null;
}
export interface SharedBank {
  view: BankView;
  /** This player's crew is drilling right now: they may take the drill. */
  onJob: boolean;
  /** Who holds the drill, if someone else does. */
  driller: string | null;
}

interface StoreState {
  venue: Venue;
  clerk: Agent | null;
  progress: number;
  robbedAt: number;
  announced: boolean;
}
/** A gun shop or a clothes shop: a counter, someone behind it, and stock to browse. */
interface ShopState {
  venue: Venue;
  clerk: Agent | null;
  announced: boolean;
}
interface BankState {
  venue: Venue;
  /** Behind their counters; online the guard is the server's, not one of these. */
  staff: Agent[];
  drill: number;
  drilling: boolean;
  alarm: boolean;
  open: number;
  opened: boolean;
  openedAt: number;
  stacks: { mesh: THREE.Group; taken: boolean }[];
  rig: THREE.Group;
}

const STORE_COOLDOWN = 240;
const BANK_RESET = 600;
export const SUPPLIES_PRICE = 200;
/** A slice at Slice of the Bay, and how much health it gives back. */
export const SLICE_PRICE = 12;
export const SLICE_HEALTH = 40;
/** How close to a gun shop counter the shop can be browsed (m). */
export const COUNTER_REACH = 2.2;

/** Store holdups, the bank vault, store purchases and the safehouse bed. */
export class Heists {
  readonly stores: StoreState[] = [];
  readonly shops: ShopState[] = [];
  bank: BankState | null = null;
  safehouse: Venue | null = null;
  /** Incremented when a vault cash stack is collected, for missions. */
  stacksTaken = 0;
  /** Online: this player is holding the drill to the vault. */
  drilling = false;
  private readonly forward = new THREE.Vector3();
  private readonly toTarget = new THREE.Vector3();
  constructor(
    private readonly scene: THREE.Scene,
    private readonly venues: readonly Venue[],
    private readonly agents: Agents,
    private readonly wanted: Wanted,
    private readonly audio: AudioEngine,
    private readonly shifts: Shifts,
    /** Playing online: the bank's guard and its vault are the server's. */
    private readonly online = false,
  ) {
    for (const venue of venues) {
      if (venue.kind === 'store' || venue.kind === 'pizzeria')
        this.stores.push({
          venue,
          clerk: null,
          progress: 0,
          robbedAt: -Infinity,
          announced: false,
        });
      else if (venue.kind === 'gunshop' || venue.kind === 'clothes')
        this.shops.push({ venue, clerk: null, announced: false });
      else if (venue.kind === 'safehouse') this.safehouse = venue;
      else if (venue.kind === 'bank') this.bank = this.prepareBank(venue);
    }
    this.staff();
  }
  private prepareBank(venue: Venue): BankState {
    const vault = venue.vault!;
    const paper = new THREE.MeshStandardMaterial({ color: 0x6f9a62, roughness: 0.85 });
    const band = new THREE.MeshStandardMaterial({ color: 0xe9e1c8, roughness: 0.7 });
    // Sixteen banded bundles per stack, merged so a stack costs two draw calls.
    const bricks: THREE.BufferGeometry[] = [],
      ties: THREE.BufferGeometry[] = [];
    for (let layer = 0; layer < 4; layer++)
      for (let k = 0; k < 4; k++) {
        const x = (k % 2) * 0.38 - 0.19,
          y = layer * 0.095 + 0.045,
          z = Math.floor(k / 2) * 0.18 - 0.09;
        bricks.push(new THREE.BoxGeometry(0.36, 0.09, 0.16).translate(x, y, z));
        ties.push(new THREE.BoxGeometry(0.06, 0.095, 0.165).translate(x, y, z));
      }
    const bundle = mergeGeometries(bricks)!,
      strap = mergeGeometries(ties)!;
    const stacks = vault.cash.map((point, index) => {
      const group = new THREE.Group();
      const money = new THREE.Mesh(bundle, paper);
      money.castShadow = true;
      group.add(money, new THREE.Mesh(strap, band));
      group.position.set(point.x, point.y, point.z);
      group.rotation.y = index % 2 ? 0.1 : -0.08;
      this.scene.add(group);
      return { mesh: group, taken: false };
    });
    // A drill rig clamped to the vault door while drilling.
    const rig = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({
      color: 0xd9a227,
      roughness: 0.5,
      metalness: 0.3,
    });
    const dark = new THREE.MeshStandardMaterial({
      color: 0x2b2f33,
      roughness: 0.6,
      metalness: 0.5,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.32, 0.55), metal);
    const bit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.4, 8).rotateX(Math.PI / 2),
      dark,
    );
    bit.position.z = -0.45;
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.3, 0.06), dark);
    stand.position.set(0, -0.8, 0.1);
    rig.add(body, bit, stand);
    rig.position.set(venue.x + 0.55, vault.hinge.y + 0.1, vault.hinge.z + 0.85);
    rig.visible = false;
    this.scene.add(rig);
    return {
      venue,
      staff: [],
      drill: 0,
      drilling: false,
      alarm: false,
      open: 0,
      opened: false,
      openedAt: 0,
      stacks,
      rig,
    };
  }
  /** Put everyone at their posts; the dead are replaced after a while (see Shifts). */
  private staff() {
    for (const venue of this.venues)
      venue.staff.forEach((spot, index) => {
        if (this.online && venue.kind === 'bank' && spot.role === 'guard') return;
        this.shifts.add(`${venue.id}:${index}`, () => {
          const agent = this.agents.spawn({
            role: spot.role,
            x: spot.x,
            y: spot.y,
            z: spot.z,
            angle: spot.angle,
            tag: venue.id,
            name:
              venue.kind === 'gunshop'
                ? 'GUNSMITH'
                : venue.kind === 'clothes'
                  ? 'TAILOR'
                  : venue.kind === 'pizzeria'
                    ? 'COOK'
                    : spot.role.toUpperCase(),
            ...(spot.armed ? { armed: true } : {}),
            ...(venue.kind === 'gunshop' && {
              appearance: GUNSMITH,
              outfit: UNIFORMS.gunsmith,
              fitted: apron,
            }),
            ...(venue.kind === 'clothes' && { outfit: UNIFORMS.tailor }),
          });
          this.hired(venue, agent);
          return agent;
        });
      });
  }
  /** Someone new behind a counter. */
  private hired(venue: Venue, agent: Agent) {
    const counter =
      this.shops.find((s) => s.venue === venue) ?? this.stores.find((s) => s.venue === venue);
    if (counter) {
      counter.clerk = agent;
      counter.announced = false;
    }
    if (this.bank?.venue === venue)
      this.bank.staff = [...this.bank.staff.filter((a) => this.agents.list.includes(a)), agent];
  }
  inside(venue: Venue, position: THREE.Vector3) {
    const r = venue.interior;
    return (
      position.x > r.minX &&
      position.x < r.maxX &&
      position.z > r.minZ &&
      position.z < r.maxZ &&
      position.y > r.floor - 1 &&
      position.y < r.ceiling
    );
  }
  /** Is the player aiming a gun at this agent? */
  private aimingAt(context: HeistContext, agent: Agent) {
    const character = context.character;
    if (!character.aiming || !character.arsenal.weapon.magazine || agent.mode === 'dead')
      return false;
    context.camera.getWorldDirection(this.forward);
    this.toTarget
      .set(agent.position.x, agent.position.y + 1.1, agent.position.z)
      .sub(context.camera.position);
    const distance = this.toTarget.length();
    if (distance > 16) return false;
    return this.forward.angleTo(this.toTarget) < 0.16 + 0.5 / distance;
  }
  /** The player fired a shot: anyone working nearby reacts. */
  gunfire(position: THREE.Vector3) {
    for (const store of this.stores)
      if (store.clerk && this.inside(store.venue, position) && store.clerk.mode === 'idle')
        this.agents.provoke(store.clerk);
    if (this.bank && this.inside(this.bank.venue, position)) this.raiseAlarm();
  }
  private raiseAlarm() {
    const bank = this.bank!;
    if (bank.alarm) return;
    bank.alarm = true;
    this.agents.alarm(bank.venue.id);
    this.wanted.report(3);
  }
  update(dt: number, context: HeistContext): Prompt | null {
    let prompt: Prompt | null = null;
    const player = context.character.position;
    for (const store of this.stores) {
      const result = this.updateStore(store, dt, context, player);
      if (result) prompt = result;
    }
    if (this.bank) prompt = this.updateBank(this.bank, dt, context, player) ?? prompt;
    for (const shop of this.shops) prompt = this.updateShop(shop, context, player) ?? prompt;
    if (this.safehouse && !context.inVehicle) {
      const bed = this.safehouse.counter;
      if (Math.hypot(player.x - bed.x, player.z - bed.z) < 2.2 && Math.abs(player.y - bed.y) < 1.5)
        prompt = this.wanted.level
          ? { text: 'Lose the police before you can rest' }
          : { text: 'Rest · restore health', key: 'E' };
    }
    return prompt;
  }
  private updateStore(
    store: StoreState,
    dt: number,
    context: HeistContext,
    player: THREE.Vector3,
  ): Prompt | null {
    const clerk = store.clerk;
    const inside = !context.inVehicle && this.inside(store.venue, player);
    const ready = context.elapsed - store.robbedAt > STORE_COOLDOWN;
    if (clerk && clerk.mode !== 'dead' && inside && !store.announced && clerk.mode === 'idle') {
      store.announced = true;
      context.say(
        clerk,
        pick(store.venue.kind === 'pizzeria' ? LINES.cookGreeting : LINES.clerkGreeting),
      );
    }
    if (!inside) {
      store.announced = false;
      // Calm down once the robber has gone.
      if (clerk && clerk.mode === 'cower' && context.elapsed - store.robbedAt > 30)
        this.agents.calm(clerk);
      if (!ready || store.progress === 0) return null;
      store.progress = 0;
      return null;
    }
    if (!clerk || clerk.mode === 'dead') {
      // A dead clerk's register can still be emptied, slowly.
      return null;
    }
    if (ready && this.aimingAt(context, clerk)) {
      if (store.progress === 0) {
        context.say(clerk, pick(LINES.clerkRobbed), true);
        this.wanted.report(1);
      }
      clerk.mode = 'cower';
      store.progress = Math.min(1, store.progress + dt / 4.5);
      if (store.progress >= 1) {
        const take = 150 + Math.floor(Math.random() * 6) * 50;
        store.robbedAt = context.elapsed;
        store.progress = 0;
        this.wanted.report(2);
        context.stash(take, `${store.venue.name} register`);
        return null;
      }
      return { text: 'Keep your aim on the clerk', progress: store.progress };
    }
    if (store.progress > 0 && ready)
      return { text: 'Aim at the clerk to keep the cash coming', progress: store.progress };
    const counter = store.venue.counter;
    if (clerk.mode === 'idle' && Math.hypot(player.x - counter.x, player.z - counter.z) < 2)
      return store.venue.kind === 'pizzeria'
        ? { text: `Buy a slice · +${SLICE_HEALTH} health · $${SLICE_PRICE}`, key: 'E' }
        : { text: `Buy body armor & first aid · $${SUPPLIES_PRICE}`, key: 'E' };
    return null;
  }
  private updateBank(
    bank: BankState,
    dt: number,
    context: HeistContext,
    player: THREE.Vector3,
  ): Prompt | null {
    if (context.shared) return this.sharedVault(bank, context.shared, dt, context, player);
    const vault = bank.venue.vault!;
    const inside = !context.inVehicle && this.inside(bank.venue, player);
    // The door swings open over a few seconds once drilled.
    if (bank.opened && bank.open < 1) {
      bank.open = Math.min(1, bank.open + dt / 3);
      vault.door.rotation.y = -1.75 * (1 - Math.pow(1 - bank.open, 3));
    }
    // Cash pickups.
    if (bank.opened)
      for (const stack of bank.stacks) {
        if (stack.taken) continue;
        const p = stack.mesh.position;
        if (
          Math.hypot(player.x - p.x, player.z - p.z) < 1.4 &&
          Math.abs(player.y - (p.y - 1.1)) < 1.5
        ) {
          stack.taken = true;
          stack.mesh.visible = false;
          this.stacksTaken++;
          context.stash(this.stackValue, 'Vault cash');
          this.audio.cash();
        }
      }
    // Reset long after the heist, when nobody is watching.
    if (
      bank.opened &&
      context.elapsed - bank.openedAt > BANK_RESET &&
      player.distanceTo(new THREE.Vector3(bank.venue.x, 0, bank.venue.z)) > 350
    )
      this.resetBank(bank);
    if (bank.alarm && !inside && context.elapsed - bank.openedAt > 60 && !this.wanted.level) {
      bank.alarm = false;
      for (const agent of bank.staff) this.agents.calm(agent);
    }
    this.audio.loop(
      'alarm',
      bank.alarm && player.distanceTo(new THREE.Vector3(bank.venue.x, 1, bank.venue.z - 5)) < 120
        ? 1 - player.distanceTo(new THREE.Vector3(bank.venue.x, 1, bank.venue.z - 5)) / 120
        : 0,
    );
    if (!inside) {
      bank.drilling = false;
      bank.rig.visible = bank.drill > 0 && !bank.opened;
      this.audio.loop('drill', 0);
      return null;
    }
    if (!bank.alarm && bank.staff.some((agent) => this.aimingAt(context, agent))) {
      this.raiseAlarm();
      const teller = bank.staff.find((agent) => agent.role === 'teller' && agent.mode !== 'dead');
      if (teller) context.say(teller, pick(LINES.teller), true);
    }
    const keypad = vault.keypad;
    const atKeypad =
      Math.hypot(player.x - keypad.x, player.z - keypad.z) < 1.8 &&
      Math.abs(player.y - keypad.y) < 1.2;
    bank.drilling = atKeypad && !bank.opened && context.holdingInteract;
    this.audio.loop('drill', bank.drilling ? 1 : 0);
    bank.rig.visible = !bank.opened && (bank.drilling || bank.drill > 0);
    bank.rig.children[1].rotation.z += dt * 40;
    if (bank.drilling) {
      if (!bank.alarm) {
        this.raiseAlarm();
        context.notify('The silent alarm tripped. Police are on the way.');
      }
      bank.drill = Math.min(1, bank.drill + dt / 12);
      if (bank.drill >= 1) {
        bank.opened = true;
        bank.openedAt = context.elapsed;
        vault.collider.enabled = false;
        vault.solid.enabled = false;
        bank.rig.visible = false;
        this.audio.loop('drill', 0);
        this.wanted.report(4);
        context.notify('The vault is open. Grab the cash.');
      }
      return { text: 'Drilling the vault lock', progress: bank.drill };
    }
    if (atKeypad && !bank.opened)
      return {
        text: bank.drill > 0 ? 'Hold E · Keep drilling' : 'Hold E · Drill the vault',
        key: 'E',
        progress: bank.drill || undefined,
      };
    if (
      bank.opened &&
      bank.stacks.some((stack) => !stack.taken) &&
      Math.hypot(player.x - bank.venue.x, player.z - (vault.hinge.z - 5)) < 7
    )
      return { text: `Walk over the cash · ${dollars(this.stackValue)} a stack` };
    return null;
  }
  /**
   * Online there is one vault for the whole world: this shows it as the server has it, and
   * says when this player is working the drill. Taking it is a job for a crew.
   */
  private sharedVault(
    bank: BankState,
    shared: SharedBank,
    dt: number,
    context: HeistContext,
    player: THREE.Vector3,
  ): Prompt | null {
    const { view } = shared;
    const vault = bank.venue.vault!;
    if (view.open !== bank.opened) {
      bank.opened = view.open;
      bank.openedAt = context.elapsed;
      vault.collider.enabled = vault.solid.enabled = !view.open;
    }
    // The door swings open over a few seconds, and is shut again after the robbery.
    bank.open = view.open ? Math.min(1, bank.open + dt / 3) : 0;
    vault.door.rotation.y = -1.75 * (1 - Math.pow(1 - bank.open, 3));
    bank.stacks.forEach((stack, i) => {
      const taken = !!(view.taken & (1 << i));
      if (taken && !stack.taken) this.audio.cash();
      stack.taken = taken;
      stack.mesh.visible = !taken;
    });
    bank.drill = view.drill;
    if (view.alarm && !bank.alarm) this.agents.alarm(bank.venue.id);
    if (!view.alarm && bank.alarm) for (const agent of bank.staff) this.agents.calm(agent);
    bank.alarm = view.alarm;
    const away = Math.hypot(player.x - bank.venue.x, player.z - bank.venue.z);
    this.audio.loop('alarm', view.heist && away < 120 ? 1 - away / 120 : 0);
    const keypad = vault.keypad;
    const atKeypad =
      !context.inVehicle &&
      Math.hypot(player.x - keypad.x, player.z - keypad.z) < 1.8 &&
      Math.abs(player.y - keypad.y) < 1.2;
    const busy = !!view.driller;
    this.drilling = atKeypad && shared.onJob && !shared.driller && context.holdingInteract;
    bank.drilling = busy || this.drilling;
    bank.rig.visible = !view.open && (bank.drilling || view.drill > 0);
    if (bank.drilling) bank.rig.children[1].rotation.z += dt * 40;
    this.audio.loop('drill', bank.drilling && away < 45 ? 1 - away / 45 : 0);
    if (this.drilling) return { text: 'Drilling the vault lock', progress: view.drill };
    if (!atKeypad || view.open) return null;
    if (!shared.onJob)
      return {
        text: view.heist
          ? 'Another crew is robbing the bank'
          : 'The vault takes a crew of three · Start The Getaway at its ★ marker outside',
      };
    return shared.driller
      ? { text: `${shared.driller} is on the drill · Cover them`, progress: view.drill }
      : {
          text: view.drill > 0 ? 'Hold E · Keep drilling' : 'Hold E · Drill the vault',
          key: 'E',
          progress: view.drill || undefined,
        };
  }
  /** Every stack together is one bank job's take. */
  get stackValue() {
    return Math.floor(ECONOMY.bankTake / Math.max(1, this.bank?.stacks.length ?? 1));
  }
  /**
   * Shopkeepers greet customers. The gunsmith fights back if a gun is pointed at them;
   * the tailor cowers.
   */
  private updateShop(shop: ShopState, context: HeistContext, player: THREE.Vector3): Prompt | null {
    const clerk = shop.clerk;
    if (!clerk || clerk.mode === 'dead' || context.inVehicle) return null;
    const counter = shop.venue.counter;
    const near =
      Math.hypot(player.x - counter.x, player.z - counter.z) < 9 &&
      Math.abs(player.y - counter.y) < 2.5;
    if (!near) {
      shop.announced = false;
      return null;
    }
    if (!shop.announced && clerk.mode === 'idle') {
      shop.announced = true;
      context.say(clerk, pick(shop.venue.kind === 'clothes' ? LINES.tailor : LINES.gunsmith));
    }
    if (clerk.mode === 'idle' && this.aimingAt(context, clerk)) {
      this.agents.provoke(clerk);
      this.wanted.report(1);
      return null;
    }
    if (!this.atCounter(shop, player)) return null;
    return {
      text: `${shop.venue.name} · ${shop.venue.kind === 'clothes' ? 'outfits to try on and buy' : 'weapons and ammunition'}`,
      key: 'E',
    };
  }
  private atCounter(shop: ShopState, player: THREE.Vector3) {
    const counter = shop.venue.counter;
    return (
      !!shop.clerk &&
      shop.clerk.mode === 'idle' &&
      Math.hypot(player.x - counter.x, player.z - counter.z) < COUNTER_REACH &&
      Math.abs(player.y - counter.y) < 1.5
    );
  }
  /** The shop whose counter the player stands at, ready to serve. */
  shopAt(player: THREE.Vector3) {
    return this.shops.find((shop) => this.atCounter(shop, player)) ?? null;
  }
  resetBank(bank = this.bank) {
    if (!bank) return;
    const vault = bank.venue.vault!;
    bank.opened = false;
    bank.open = 0;
    bank.drill = 0;
    bank.alarm = false;
    vault.door.rotation.y = 0;
    vault.collider.enabled = true;
    vault.solid.enabled = true;
    for (const stack of bank.stacks) {
      stack.taken = false;
      stack.mesh.visible = true;
    }
    this.shifts.refill(`${bank.venue.id}:`);
  }
  /**
   * Handle E: browse a shop, buy supplies at a store counter or a slice at the pizzeria,
   * or sleep at the safehouse.
   */
  interact(
    context: HeistContext,
    sleep: () => void,
    supply: () => void,
    eat: () => void,
    browse: (shop: Venue, clerk: Agent) => void,
  ) {
    if (context.inVehicle) return false;
    const player = context.character.position;
    const shop = this.shopAt(player);
    if (shop) {
      browse(shop.venue, shop.clerk!);
      return true;
    }
    for (const store of this.stores) {
      const counter = store.venue.counter;
      if (
        !store.clerk ||
        store.clerk.mode !== 'idle' ||
        Math.hypot(player.x - counter.x, player.z - counter.z) >= 2
      )
        continue;
      if (store.venue.kind === 'pizzeria') {
        if (!context.spend(SLICE_PRICE)) {
          context.say(store.clerk, "Twelve bucks a slice, friend. Come back when you've got it.");
          return true;
        }
        eat();
        context.say(store.clerk, pick(LINES.slice));
        return true;
      }
      if (!context.spend(SUPPLIES_PRICE)) {
        context.say(store.clerk, "That's two hundred. Come back when you've got it.");
        return true;
      }
      supply();
      context.say(store.clerk, 'Stay safe out there.');
      return true;
    }
    if (this.safehouse) {
      const bed = this.safehouse.counter;
      if (
        Math.hypot(player.x - bed.x, player.z - bed.z) < 2.2 &&
        Math.abs(player.y - bed.y) < 1.5
      ) {
        if (this.wanted.level) context.notify('You can’t rest with the police on your tail.');
        else sleep();
        return true;
      }
    }
    return false;
  }
  /** Vault and registers left to rob, for mission checks and the map. */
  get vaultOpen() {
    return !!this.bank?.opened;
  }
  get stacksLeft() {
    return this.bank?.stacks.filter((stack) => !stack.taken).length ?? 0;
  }
}
