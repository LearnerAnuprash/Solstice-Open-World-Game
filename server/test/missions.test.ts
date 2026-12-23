// Every scripted mission played from its first stage to its last, by crews of each size:
// the players are put where each stage wants them, and the mission has to agree.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MISSIONS, type Job } from '../coop.ts';
import type { Place, Stage } from '../stages.ts';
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
            r.run(Math.max(0.5, stage.hold));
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
