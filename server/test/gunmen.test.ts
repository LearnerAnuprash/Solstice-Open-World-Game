import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GunmenSim } from '../gunmen.ts';
import { PLACES } from '../coop.ts';
import { GUNMAN_KING, LOT_WALLS } from '../../shared/npcs.ts';

/** Whether a point is inside one of the lot's walls. */
const inside = (p: { x: number; z: number }) =>
  LOT_WALLS.some(([x0, x1, z0, z1]) => p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1);

test('a King behind crates or the fence walks round them to whoever is hiding', () => {
  const stuck: string[] = [];
  // Each piece of cover, with a King and a player straight across it both ways.
  for (const [x0, x1, z0, z1, low] of LOT_WALLS.slice(1)) {
    if (low) continue;
    const x = (x0 + x1) / 2,
      z = (z0 + z1) / 2;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const man = { x: x + dx! * 6, z: z + dz! * 6 },
        mark = { x: x - dx! * 2.4, z: z - dz! * 2.4 };
      if (inside(man) || inside(mark)) continue;
      const sim = new GunmenSim(() => 0.5);
      const [id] = sim.spawn(GUNMAN_KING, 'k', [{ ...man, angle: 0 }]);
      sim.sic('k', ['p'], true);
      let shots = 0;
      for (let i = 0; i < 12 * 20 && !shots; i++)
        shots += sim.step(1 / 20, [
          { id: 'p', y: 0, ...mark, dead: false, speed: 0 } as never,
        ]).length;
      const at = sim.men.get(id!)!;
      if (!shots)
        stuck.push(`${x},${z} from ${dx},${dz}: at ${at.x.toFixed(1)},${at.z.toFixed(1)}`);
      assert.ok(!inside(at));
    }
  }
  assert.deepEqual(stuck, []);
});

test('no King is posted inside anything, whatever the size of the crew', () => {
  // As coop.ts posts them: six, and two more for each of the crew.
  for (let crew = 1; crew <= 5; crew++)
    for (let i = 0, count = 6 + crew * 2; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + 0.4,
        radius = 7 + (i % 3) * 5;
      assert.ok(!inside({ x: 350 + Math.cos(angle) * radius, z: 350 + Math.sin(angle) * radius }));
    }
});

test('the Kings who come running reach the fight from behind the wall and the walk-up', () => {
  const late = [];
  for (const spot of PLACES.kingsBackup) {
    assert.ok(!inside(spot) && !inside(spot.from));
    const sim = new GunmenSim(() => 0.5);
    sim.spawn(GUNMAN_KING, 'k', [spot]);
    sim.sic('k', ['p'], true);
    const mark = { id: 'p', x: 331, z: 338.6, y: 0, speed: 0, dead: false, driving: false };
    let shots = 0;
    for (let i = 0; i < 20 * 20 && !shots; i++) shots += sim.step(1 / 20, [mark]).length;
    if (!shots) late.push(spot);
  }
  assert.deepEqual(late, []);
});

test('Kings chasing the same player do not stand inside one another', () => {
  const sim = new GunmenSim(() => 0.5);
  const spots = Array.from({ length: 6 }, (_, i) => ({ x: 352 + (i % 2) * 0.1, z: 346, angle: 0 }));
  sim.spawn(GUNMAN_KING, 'k', spots);
  sim.sic('k', ['p'], true);
  const mark = { id: 'p', x: 329, z: 340.6, y: 0, speed: 0, dead: false, driving: false };
  for (let i = 0; i < 20 * 10; i++) sim.step(1 / 20, [mark]);
  const men = [...sim.men.values()];
  for (const a of men)
    for (const b of men)
      if (a.i < b.i) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.8, `${a.i} and ${b.i}`);
});
