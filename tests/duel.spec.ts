import { test, expect } from '@playwright/test';
import { Melee, MOVES } from '../src/game/Melee.js';
import { MASTER, Sparring } from '../src/game/Sparring.js';
import { seededRandom } from '../src/core/math.js';
import { Duel, EN_GARDE, RING, duelMark, outside } from '../shared/duel.js';

/** A bout against someone who only stands there, played at 60 steps a second. */
function bout(skill: number, seed: number) {
  let health = 100,
    blows = 0,
    immune = 0;
  const master = new Sparring(
    {
      hit: (damage) => {
        if (immune > 0) return;
        blows++;
        immune = 0.65;
        health = Math.max(0, health - damage * 0.55 * 0.5);
      },
      parried: () => undefined,
      blocked: () => undefined,
      swing: () => undefined,
    },
    seededRandom(seed),
  );
  master.skill = skill;
  master.place(duelMark(1, 2), 0);
  const foe = { ...duelMark(0, 2), y: 0, melee: new Melee(), down: false };
  let time = 0;
  while (time < 60 && health > 0) {
    master.update(1 / 60, foe, true);
    expect(outside(master.position)).toBe(false);
    immune -= 1 / 60;
    time += 1 / 60;
  }
  return { time, blows, health };
}

test('the ringkeeper comes at you, stays in the ring, and is harder when she is better', () => {
  const average = (skill: number) => {
    let total = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { time, health, blows } = bout(skill, seed);
      expect(health).toBe(0);
      expect(blows).toBeGreaterThan(2);
      total += time;
    }
    return total / 12;
  };
  const gentle = average(0.2),
    hard = average(0.9);
  // Even someone who does nothing has a while to learn.
  expect(gentle).toBeGreaterThan(5);
  expect(hard).toBeLessThan(gentle);
});

test('she can be beaten, and sees some blows coming', () => {
  let guarded = 0,
    won = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const master = new Sparring(
      {
        hit: () => undefined,
        parried: () => guarded++,
        blocked: () => guarded++,
        swing: () => undefined,
      },
      seededRandom(seed),
    );
    master.skill = 0.5;
    master.place(duelMark(1, 2), 0);
    const foe = { ...duelMark(0, 2), y: 0, melee: new Melee(), down: false };
    for (let t = 0; t < 40 && !master.down; t += 1 / 60) {
      if (!foe.melee.busy) foe.melee.start(MOVES.slash, 100);
      const near = Math.hypot(foe.x - master.position.x, foe.z - master.position.z) < 3.4;
      const struck =
        foe.melee.update(1 / 60, { range: 3, kind: 'sword' } as never, 100, () => undefined) & 2;
      if (struck && near) master.struck(70 * 0.55, foe);
      master.update(1 / 60, foe, true);
    }
    if (master.down) won++;
  }
  expect(won).toBeGreaterThan(12);
  expect(guarded).toBeGreaterThan(10);
});

test('the referee runs a practice bout to three rounds', () => {
  let clock = 0;
  const reports = [
    { id: 'you', name: 'You', x: RING.x, z: RING.z, health: 100, dead: false },
    { id: MASTER.id, name: 'Ines', x: RING.x, z: RING.z, health: 100, dead: false },
  ];
  const duel = new Duel(reports, clock);
  for (let round = 1; round <= 3; round++) {
    clock = duel.state().go + 0.5;
    expect(duel.state().round).toBe(round);
    reports[1]!.health = 0;
    duel.report(reports[1]!, clock);
    reports[1]!.health = 100;
    clock += EN_GARDE + 1;
    duel.tick(reports, clock);
  }
  expect(duel.champion?.id).toBe('you');
});
