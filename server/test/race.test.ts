// The crew race, judged on a clock the test turns: run with `npm run test:server`.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CoopMission, GRID_SECONDS, type Member, type MissionWorld } from '../coop.ts';
import { GRID, PURSE_PER_RACER, STAGES, START_LINE, type Gate } from '../../shared/race.ts';

/** The gates of one way round: every stage's, taking `way` at the split. */
const gatesOf = (way: number): Gate[] =>
  STAGES.flatMap((stage) => stage.ways[Math.min(way, stage.ways.length - 1)]!.gates);

function setup(names: string[]) {
  const members: Member[] = names.map((name, i) => ({
    id: name,
    name,
    x: START_LINE.x + i * 3,
    y: 0,
    z: START_LINE.z,
    speed: 0,
    wanted: 0,
    driving: `${name}.car`,
    riding: null,
    dead: false,
    drilling: false,
    health: 100,
  }));
  const kinds = new Map(names.map((name) => [`${name}.car`, 'gtr']));
  const paid: [string, number][] = [];
  const cleared: { x: number; z: number; keep: readonly string[] }[] = [];
  const world = {
    members: () => members,
    clock: (now: number) => now / 1000,
    car: (id: string) => (kinds.has(id) ? { id, kind: kinds.get(id) } : undefined),
    award: (id: string, cash: number) => paid.push([id, cash]),
    dismiss: () => undefined,
    clearCars: (at: { x: number; z: number }, _radius: number, keep: readonly string[]) =>
      cleared.push({ ...at, keep }),
  } as unknown as MissionWorld;
  let now = 1_000_000;
  const mission = new CoopMission('race', world, now);
  const move = (member: Member, x: number, z: number, ms = 80) => {
    const from = { x: member.x, y: 0, z: member.z };
    now += ms;
    Object.assign(member, { x, z });
    return mission.moved(member, from, now);
  };
  return {
    members,
    kinds,
    paid,
    cleared,
    mission,
    move,
    wait: (seconds: number) => ((now += seconds * 1000), mission.tick(now)),
    state: () => mission.state(now).race!,
    /** Line up and wait for the green light. */
    start() {
      mission.tick(now);
      assert.equal(mission.phase, 1);
      now += GRID_SECONDS * 1000;
      mission.tick(now);
      assert.equal(mission.phase, 2);
    },
    /** Up to a gate and through it. */
    through(member: Member, gate: Gate) {
      move(member, gate.x - gate.dx * 3, gate.z - gate.dz * 3);
      return move(member, gate.x + gate.dx * 3, gate.z + gate.dz * 3);
    },
  };
}

describe('the crew race', () => {
  test('starts once everyone sits in a car of their own at the line, bikes excepted', () => {
    const r = setup(['Maya', 'Leo']);
    const [, leo] = r.members;
    leo!.driving = null;
    r.wait(1);
    assert.equal(r.mission.phase, 0, 'on foot');
    leo!.riding = 'Maya.car';
    r.wait(1);
    assert.equal(r.mission.phase, 0, 'a passenger');
    leo!.driving = 'Leo.car';
    r.kinds.set('Leo.car', 'motorcycle');
    r.wait(1);
    assert.equal(r.mission.phase, 0, 'on a bike');
    r.kinds.set('Leo.car', 'taxi');
    r.wait(1);
    assert.equal(r.mission.phase, 1);
    assert.deepEqual(
      r.state().racers.map((x) => x.slot),
      [0, 1],
    );
    assert.ok(GRID.length >= 4, 'a place on the grid for a full crew');
    // Cars left standing where the race starts are taken away, but never a racer's own.
    for (const spot of GRID) assert.ok(r.cleared.some((c) => c.x === spot.x && c.z === spot.z));
    assert.ok(r.cleared.length > GRID.length, 'and just past the line');
    for (const c of r.cleared) assert.deepEqual(c.keep, ['Maya.car', 'Leo.car']);
  });

  test('only the winner is paid, and more drivers make a bigger purse', () => {
    for (const names of [
      ['Maya', 'Leo'],
      ['Maya', 'Leo', 'Nia', 'Sam'],
    ]) {
      const r = setup(names);
      r.start();
      // Everyone takes a different way; the second on the grid stays a gate ahead.
      const [a, b] = r.members as [Member, Member];
      const first = gatesOf(0),
        second = gatesOf(2);
      assert.equal(first.length, second.length);
      for (const [i, gate] of first.entries()) {
        assert.ok(r.through(b, second[i]!), `gate ${i}`);
        if (i < first.length - 1) assert.equal(r.state().racers[0]!.id, 'Leo');
        assert.ok(r.through(a, gate), `gate ${i}`);
      }
      for (const other of r.members.slice(2)) other.dead = true;
      r.wait(0.5);
      const { race, passed, pay } = r.mission.done!;
      assert.ok(passed);
      assert.equal(pay.size, 0, 'no shares');
      assert.deepEqual(r.paid, [['Leo', PURSE_PER_RACER * names.length]]);
      assert.equal(race!.purse, PURSE_PER_RACER * names.length);
      assert.deepEqual(
        race!.racers.slice(0, 2).map((x) => [x.id, x.route]),
        [
          ['Leo', 'bridge'],
          ['Maya', 'coast'],
        ],
      );
      assert.ok(race!.racers[0]!.time! < race!.racers[1]!.time!);
    }
  });

  test('gates count only in order, forwards, driven and in the car that lined up', () => {
    const r = setup(['Maya', 'Leo']);
    r.start();
    const [maya] = r.members as [Member];
    const [one, two] = gatesOf(0) as [Gate, Gate];
    assert.equal(r.through(maya, two), false, 'out of order');
    r.move(maya, one.x + one.dx * 3, one.z + one.dz * 3);
    assert.equal(r.move(maya, one.x - one.dx * 3, one.z - one.dz * 3), false, 'backwards');
    assert.equal(r.move(maya, one.x + one.dx * 90, one.z + one.dz * 90), false, 'put down past it');
    r.move(maya, one.x - one.dx * 3, one.z - one.dz * 3);
    maya.driving = 'Leo.car';
    assert.equal(r.move(maya, one.x + one.dx * 3, one.z + one.dz * 3), false, 'another car');
    maya.driving = 'Maya.car';
    assert.equal(r.through(maya, one), true);
    assert.equal(r.through(maya, two), true);
    assert.equal(r.state().racers[0]!.passed, 2);
  });

  test('someone going down or leaving is out, and the race goes on; the rest get a minute', () => {
    const r = setup(['Maya', 'Leo', 'Nia']);
    r.start();
    const [maya, leo] = r.members as [Member, Member];
    leo.dead = true;
    r.wait(0.5);
    assert.equal(r.mission.done, null);
    assert.equal(r.state().racers.find((x) => x.id === 'Leo')!.out, true);
    for (const gate of gatesOf(1)) r.through(maya, gate);
    r.wait(0.5);
    assert.equal(r.mission.done, null, 'Nia is still driving');
    r.wait(58);
    assert.equal(r.mission.done, null);
    r.wait(3);
    const { race } = r.mission.done!;
    assert.deepEqual(r.paid, [['Maya', 3000]], 'the purse is set by who started');
    assert.equal(race!.racers[0]!.id, 'Maya');
    assert.equal(race!.racers[1]!.time, null);
    assert.equal(race!.racers[2]!.id, 'Leo');
  });

  test('a race nobody finishes pays nobody', () => {
    const r = setup(['Maya', 'Leo']);
    r.start();
    for (const m of r.members) m.dead = true;
    r.wait(0.5);
    assert.equal(r.mission.done!.passed, false);
    assert.deepEqual(r.paid, []);
  });
});
