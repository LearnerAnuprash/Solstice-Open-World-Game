import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CreatureSim, type Siege } from '../npcs.ts';
import { CHIEF, VILLAGE_WALLS } from '../../shared/npcs.ts';
import { openWay, wayThrough } from '../../shared/paths.ts';

const village = { x: 1050, z: -900, radius: 140 };

test('creatures find their way round the houses of the village', () => {
  let blocked = 0,
    lost = 0;
  // Someone behind each house, and a creature on its far side.
  for (const [a, b, c, d] of VILLAGE_WALLS) {
    const at = { x: (a + b) / 2, z: c - 8 },
      goal = { x: (a + b) / 2, z: d + 2 };
    if (openWay(at, goal)) continue;
    if (!openWay(at, at) || !openWay(goal, goal)) continue;
    blocked++;
    let steps = 0;
    while (Math.hypot(goal.x - at.x, goal.z - at.z) > 1.8 && steps++ < 1200) {
      const to = wayThrough(at, goal);
      const d = Math.hypot(to.x - at.x, to.z - at.z);
      if (d < 0.001) break;
      const step = Math.min(d, 0.31);
      at.x += ((to.x - at.x) / d) * step;
      at.z += ((to.z - at.z) / d) * step;
    }
    if (Math.hypot(goal.x - at.x, goal.z - at.z) > 1.8) lost++;
  }
  assert.ok(blocked > 5, `${blocked} had a house in the way`);
  assert.equal(lost, 0);
});

test('a wave reaches whoever defends the village, rests between waves, and ends with a chief', () => {
  const sim = new CreatureSim();
  const player = { id: 'a', x: 1050, z: -893, dead: false };
  const bitten = new Set<number>();
  const run = (seconds: number, siege: Siege | null) => {
    bitten.clear();
    for (let t = 0; t < seconds; t += 0.1)
      for (const bite of sim.step(0.1, t, [player], siege)) bitten.add(bite.creature);
  };
  run(45, { ...village, wave: 11 });
  assert.ok(bitten.size >= 6, `${bitten.size} of 8 reached the player`);
  run(8, { ...village, wave: 12, calm: true });
  run(5, { ...village, wave: 12, calm: true });
  assert.equal(bitten.size, 0);
  assert.ok(!sim.creatures.some((c) => c.chief));
  const last = { ...village, wave: 13, chief: true };
  run(1, last);
  const chiefs = sim.creatures.filter((c) => c.chief);
  assert.equal(chiefs.length, 1);
  assert.equal(chiefs[0]!.health, CHIEF.health);
  assert.equal(sim.hit(chiefs[0]!.i, 250, 'a', last), null);
  assert.equal(sim.hit(chiefs[0]!.i, CHIEF.health, 'a', last)?.chief, true);
  // Back in seconds, but as an ordinary one.
  run(9, last);
  assert.ok(chiefs[0]!.health > 0 && !chiefs[0]!.chief);
  // A chief nobody brought down does not outlive the siege.
  run(1, { ...last, wave: 23 });
  assert.ok(sim.creatures.some((c) => c.chief));
  run(1, null);
  assert.ok(!sim.creatures.some((c) => c.chief || c.health > 140));
  // Once everyone has gone, they are back at their dens.
  player.x = 0;
  run(1, null);
  for (const c of sim.creatures) assert.ok(Math.hypot(c.x - c.home.x, c.z - c.home.z) <= 20);
});

test('finding the way costs next to nothing', () => {
  const sim = new CreatureSim();
  const start = performance.now();
  for (let k = 0; k < 600; k++)
    sim.step(0.1, k / 10, [{ id: 'a', x: 1050 + Math.sin(k / 20) * 25, z: -893, dead: false }], {
      ...village,
      wave: 1,
    });
  const each = (performance.now() - start) / 600;
  assert.ok(each < 8, `${each.toFixed(2)} ms a step`);
});
