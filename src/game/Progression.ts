/** Only defeated hostile creatures award XP. Total XP is the persisted source of truth. */
export class Progression {
  xp: number;
  constructor(xp = 0) {
    this.xp = Number.isFinite(xp) ? Math.max(0, Math.min(1_000_000, Math.floor(xp))) : 0;
  }
  get level() {
    let level = 1,
      remaining = this.xp;
    while (remaining >= this.required(level) && level < 100) {
      remaining -= this.required(level);
      level++;
    }
    return level;
  }
  required(level = this.level) {
    return 100 + (level - 1) * 60;
  }
  get progress() {
    let spent = 0;
    for (let i = 1; i < this.level; i++) spent += this.required(i);
    return this.xp - spent;
  }
  award(xp: number) {
    const previous = this.level;
    if (Number.isFinite(xp) && xp > 0) this.xp = Math.min(1_000_000, this.xp + Math.floor(xp));
    return this.level > previous;
  }
}
