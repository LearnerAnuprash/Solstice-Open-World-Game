export interface Weapon {
  name: string;
  kind: 'melee' | 'gun' | 'rocket' | 'sword';
  model?: string;
  range: number;
  damage: number;
  interval: number;
  magazine: number;
  reload: number;
  pellets: number;
  spread: number;
  automatic: boolean;
  aimFov: number;
  level: number;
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
  ...data,
});
export const WEAPONS: readonly Weapon[] = [
  weapon({ name: 'BRASS KNUCKLES', kind: 'melee', range: 2.5, damage: 34, interval: 0.42 }),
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
  }),
  weapon({ name: 'WARDEN SWORD', kind: 'sword', range: 3.2, damage: 70, interval: 0.55, level: 2 }),
  weapon({ name: 'DAWNBREAKER', kind: 'sword', range: 4, damage: 125, interval: 0.48, level: 4 }),
];
export class Arsenal {
  slot = 0;
  level = 1;
  ammo: number[] = WEAPONS.map((w) => w.magazine);
  cooldown = 0;
  reloading = 0;
  private held = false;
  get weapon() {
    return WEAPONS[this.slot];
  }
  unlocked(slot: number) {
    return Number.isInteger(slot) && !!WEAPONS[slot] && WEAPONS[slot].level <= this.level;
  }
  equip(slot: number) {
    if (!this.unlocked(slot) || slot === this.slot) return false;
    this.slot = slot;
    this.reloading = 0;
    this.held = false;
    return true;
  }
  cycle(direction: number) {
    const sign = Math.sign(direction);
    if (!sign) return this.slot;
    for (let i = 1; i <= WEAPONS.length; i++) {
      const slot = (this.slot + sign * i + WEAPONS.length) % WEAPONS.length;
      if (this.unlocked(slot)) {
        this.equip(slot);
        break;
      }
    }
    return this.slot;
  }
  reload() {
    if (this.weapon.magazine && this.ammo[this.slot] < this.weapon.magazine && !this.reloading)
      this.reloading = this.weapon.reload;
  }
  update(dt: number, trigger: boolean) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.reloading > 0) {
      this.reloading = Math.max(0, this.reloading - dt);
      if (!this.reloading) this.ammo[this.slot] = this.weapon.magazine;
    }
    const fire =
      trigger && (this.weapon.automatic || !this.held) && !this.cooldown && !this.reloading;
    this.held = trigger;
    if (!fire) return false;
    if (this.weapon.magazine && this.ammo[this.slot] === 0) {
      this.reload();
      return false;
    }
    if (this.weapon.magazine) this.ammo[this.slot]--;
    this.cooldown = this.weapon.interval;
    return true;
  }
  reset() {
    this.ammo = WEAPONS.map((w) => w.magazine);
    this.cooldown = this.reloading = 0;
    this.held = false;
  }
}
