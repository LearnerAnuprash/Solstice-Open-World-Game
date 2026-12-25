import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MISSIONS } from '../coop.ts';
import { truckAt } from '../../shared/protocol.ts';
import { rig } from './rig.ts';

test('Gold Rush: box the truck in, crack it together, and carry the gold home', () => {
  const job = MISSIONS.find((m) => m.id === 'armored')!;
  const r = rig([], 2, { ...job, script: undefined as never });
  r.all(job.start.x, job.start.z);
  r.run(1);
  assert.equal(r.mission.phase, 1);
  // Alone on foot nothing happens; a car alongside wears the driver down.
  const truck = () => {
    const { target } = r.state();
    return target!;
  };
  r.run(3);
  assert.equal(r.state().bar, 0);
  for (let i = 0; i < 60 && r.mission.phase === 1; i++) {
    const at = truck();
    r.put(0, at.x + 3, at.z, { driving: 'car' });
    r.run(0.5);
  }
  assert.equal(r.mission.phase, 2);
  const at = truck();
  // Everyone has to be there on foot.
  r.put(0, at.x + 4, at.z, { driving: null });
  r.run(4);
  assert.equal(r.state().bar, 0);
  r.all(at.x + 6, at.z + 9);
  r.put(1, at.x - 9, at.z);
  r.put(0, at.x - 9, at.z);
  r.run(20);
  assert.equal(r.mission.phase, 3);
  // The gold comes out behind the truck, not inside it, and whoever walks over it has it.
  const { loot, truck: parked } = r.state();
  if (loot) {
    const stands = truckAt(parked!, 0);
    const behind =
      (loot.x - stands.x) * Math.sin(stands.angle) + (loot.z - stands.z) * Math.cos(stands.angle);
    assert.ok(behind > 3);
    r.put(0, loot.x, loot.z);
    r.run(1);
  }
  assert.ok(r.state().carrier);
  r.all(680, 1250);
  r.run(1);
  assert.equal(r.mission.done?.passed, true);
});
