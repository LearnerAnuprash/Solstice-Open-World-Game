// Every scripted mission played from its first stage to its last, by crews of each size:
// the players are put where each stage wants them, and the mission has to agree.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MISSIONS, type Job } from '../coop.ts';
import type { Place, Stage } from '../stages.ts';
import { FREIGHT, FREIGHT_SIZE } from '../../shared/airport.ts';
import { alongPath, pathLength } from '../../shared/protocol.ts';
import { rig } from './rig.ts';

const scripted = MISSIONS.filter((job) => job.script);

function play(job: Job, people: number) {
  const r = rig(job.script!.stages, people, job);
  const { crew, mission } = r;
  const go = (i: number, p: Place, more = {}) => r.put(i, p.x, p.z, { y: p.y ?? 0, ...more });
  const everyone = (p: Place, more = {}) => crew.forEach((_, i) => go(i, p, more));
  const walk = () => crew.forEach((m) => Object.assign(m, { driving: null, riding: null }));
  /** Everyone with a seat in it aboard: a tank has two. */
  const ride = (key: string) => {
    const id = mission.run!.inspect.cars.get(key)!;
    const seats = r.cars.get(id)!.kind === 'panzer' ? 2 : 4;
    crew.forEach((m, i) =>
      Object.assign(m, { driving: i ? null : id, riding: i && i < seats ? id : null }),
    );
  };
  // Everyone at the start marker.
  everyone({ ...job.start, radius: 1 });
  r.run();
  assert.equal(r.at, 0, 'it begins once everyone has met');
  let steps = 0;
  while (!mission.done && steps++ < 60) {
    const at: number = r.at;
    const stage: Stage = job.script!.stages[at]!;
    assert.ok(r.state().objective && r.state().progress, `${job.id} ${at} says what to do`);
    const { order } = mission.run!.inspect;
    switch (stage.do) {
      case 'gather':
        walk();
        crew.forEach((_, i) => go(i, stage.places[stage.split ? i % stage.places.length : 0]!));
        r.run((stage.hold ?? 0) + 1);
        break;
      case 'use':
        walk();
        if (stage.order === 'together') {
          crew.forEach((_, i) => go(i, stage.places[i % stage.places.length]!, { drilling: true }));
          r.run(stage.hold + 0.5);
          // Whoever is done first moves on to what is left.
          for (const p of stage.places) {
            if (r.at !== at) break;
            go(0, p, { drilling: true });
            r.run(stage.hold + 0.5);
          }
        } else
          for (const i of order) {
            if (r.at !== at || mission.done) break;
            go(0, stage.places[i]!, { drilling: true });
            r.run(stage.hold + 0.5);
          }
        crew.forEach((m) => (m.drilling = false));
        break;
      case 'clear':
        for (const man of [...r.gunmen.men.values()]) r.kill(man.i);
        r.run();
        break;
      case 'defend':
        walk();
        everyone(stage.place);
        for (let t = 0; t < stage.work + 2 && r.at === at && !mission.done; t++) {
          r.run(1);
          for (const man of [...r.gunmen.men.values()]) r.kill(man.i);
        }
        break;
      case 'board':
        ride(stage.vehicle);
        r.run();
        break;
      case 'fly':
        ride(stage.vehicle);
        for (const gate of stage.gates) {
          const y = gate.y ?? 0;
          Object.assign(crew[0]!, { x: gate.x - 30, y, z: gate.z });
          r.fly({ x: gate.x + 30, y, z: gate.z });
          r.run();
        }
        break;
      case 'park':
        ride(stage.vehicle);
        everyone(stage.place, { speed: 0 });
        r.run(1.5);
        break;
      case 'carry':
        walk();
        go(0, { ...stage.from, radius: 1 });
        r.run(1);
        go(0, stage.place);
        r.run(1);
        break;
      case 'tail': {
        const route = stage.route.flatMap((p) => [p.x, p.z]);
        const gap = (stage.near + stage.far) / 2;
        for (let s = 0; s < pathLength(route) + stage.speed && r.at === at; s += stage.speed / 2) {
          const car = alongPath(route, s);
          everyone({ x: car.x, z: car.z + gap, radius: 1 });
          r.run();
        }
        break;
      }
      case 'shoot': {
        const { men, real, told } = mission.run!.inspect;
        assert.ok(crew.some((m) => m.id === told));
        r.kill(men[real]!);
        r.run();
        break;
      }
      case 'hunt':
        for (let i = 0; i < stage.count; i++)
          mission.felled({ kind: stage.prey, coat: stage.coat ?? 'doe' });
        r.run();
        break;
      case 'lose':
        everyone(stage.place ?? { x: 0, z: 0, radius: 1 });
        r.run();
    }
    assert.ok(mission.done || r.at > at, `${job.id}: stuck at "${stage.title}" (${stage.do})`);
  }
  return mission.done!;
}

describe('the scripted missions', () => {
  for (const job of scripted)
    test(`${job.title}, from start to finish`, () => {
      for (let people = job.crew; people <= 4; people++) {
        const done = play(job, people);
        assert.equal(done.passed, true, `${people} players: ${done.detail}`);
        assert.equal(done.detail, job.success);
        assert.equal(done.pay.size, people);
        assert.equal([...done.pay.values()][0]!.cash, job.reward);
      }
    });

  /** One of them, played up to a stage and left there. */
  const upTo = (id: string, kind: Stage['do']) => {
    const job = scripted.find((j) => j.id === id)!;
    const index = job.script!.stages.findIndex((stage) => stage.do === kind);
    const stages = job.script!.stages.slice(index);
    const r = rig(stages, 2, { ...job, script: { ...job.script, stages } });
    r.all(job.start.x, job.start.z);
    r.run();
    return { ...r, stage: job.script!.stages[index]! };
  };

  test('Volatile Ingredients: the mixture goes off in whoever is too slow with it', () => {
    const { mission, run, stage } = upTo('volatile', 'carry');
    run(stage.seconds! + 1);
    assert.equal(mission.done?.passed, false);
    assert.match(mission.done!.detail, /went off/);
  });

  test('The Antidote: nothing brews while nobody is there, and time runs out', () => {
    const { mission, run, stage, all, state } = upTo('antidote', 'defend');
    all(0, 0);
    run(20);
    assert.equal(state().bar ?? 0, 0);
    assert.equal(stage.do, 'defend');
    run(20 * 60);
    assert.equal(mission.done?.passed, false);
  });

  test('Professor Down: he does not live through everything that hits whoever has him', () => {
    const { mission, run, stage, put, crew } = upTo('professor', 'carry');
    if (stage.do !== 'carry') throw new Error('not the carry');
    put(0, stage.from.x, stage.from.z);
    run(1);
    for (let i = 0; i < 10; i++) mission.run!.struck(crew[0]!.id, 20);
    run(1);
    assert.match(mission.done?.detail ?? '', /Krosto did not make it/);
  });

  test('what they say is short, and free of em dashes', () => {
    for (const job of scripted) {
      const lines = job.script!.stages.flatMap((s) => [
        ...(s.radio ?? []).map((l) => l.text),
        s.objective,
        s.title,
      ]);
      for (const text of [...lines, job.description, job.tagline, job.success!]) {
        assert.doesNotMatch(text, /—/, text);
        if (text !== job.description) assert.ok(text.length < 100, text);
      }
    }
  });
});

test('nobody at the airport is posted inside the freight, and its low pallets are shot over', () => {
  for (const mission of MISSIONS) {
    const script = 'script' in mission ? mission.script : undefined;
    for (const stage of script?.stages ?? [])
      for (const squad of 'squads' in stage ? (stage.squads ?? []) : [])
        for (const { x, z } of squad.spots)
          for (const f of FREIGHT)
            assert.ok(
              Math.abs(f.x - x) > FREIGHT_SIZE.x / 2 + 0.5 ||
                Math.abs(f.z - z) > FREIGHT_SIZE.z / 2 + 0.5,
              `${mission.title}: ${x}, ${z}`,
            );
  }
  assert.ok(FREIGHT.some((f) => f.low) && FREIGHT.some((f) => !f.low));
});
