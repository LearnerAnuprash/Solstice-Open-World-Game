// Every kind of stage a scripted mission is made of: how it is passed, and how it is lost.
// Runs against a small stand-in for the world, with time that moves only when told.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CoopMission, MISSIONS, type Job, type Member, type MissionWorld } from '../coop.ts';
import type { Stage } from '../stages.ts';
import { GunmenSim } from '../gunmen.ts';
import { GUNMAN_MERC, GUNMAN_VIP } from '../../shared/npcs.ts';
import type { CarInfo } from '../../shared/protocol.ts';

const END: Stage = { do: 'lose', title: 'End', objective: 'End' };
const spot = (x: number, z: number, radius = 5) => ({ x, z, radius });

export function rig(stages: readonly Stage[], people = 2, extra: Partial<Job> = {}) {
  const crew: Member[] = Array.from({ length: people }, (_, i) => ({
    id: `p${i}`,
    name: `P${i}`,
    x: 0,
    y: 0,
    z: 0,
    speed: 0,
    wanted: 0,
    driving: null,
    riding: null,
    dead: false,
    drilling: false,
  }));
  const cars = new Map<string, CarInfo>();
  const gunmen = new GunmenSim(() => 0.5);
  let now = 1_000_000,
    count = 0;
  const world: MissionWorld = {
    members: () => crew,
    clock: (at) => at / 1000,
    car: (id) => cars.get(id),
    spawnCar: (car) => {
      const id = `m.${++count}`;
      cars.set(id, { ...car, id, driver: null, passengers: [] });
      return id;
    },
    removeCar: (id) => void cars.delete(id),
    bank: { heist: false, drill: 0, driller: null, open: false, alarm: false, taken: 0 },
    post: (kind, group, spots, walls) => gunmen.spawn(kind, group, spots, walls),
    sic: (group, foes, alerted) => gunmen.sic(group, foes, alerted),
    standing: (group) => gunmen.alive(group),
    count: (group, at, radius) => gunmen.around(group, at, radius),
    dismiss: (group) => gunmen.standDown(group, () => true),
    award: () => {},
  };
  const job: Job = {
    id: 'test',
    kind: 'script',
    title: 'Test',
    tagline: '',
    description: '',
    place: '',
    reward: 100,
    xp: 10,
    minutes: 30,
    crew: Math.min(2, people),
    start: { x: 0, z: 0 },
    phases: ['Meet', ...stages.map((s) => s.title)],
    script: { stages },
    success: 'Well done.',
    ...extra,
  };
  const mission = new CoopMission(job, world, now);
  const run = (seconds = 0.5) => {
    for (let t = 0; t < seconds; t += 0.5) {
      now += 500;
      mission.tick(now);
    }
  };
  const put = (i: number, x: number, z: number, more: Partial<Member> = {}) =>
    Object.assign(crew[i]!, { x, z, ...more });
  const all = (x: number, z: number, more: Partial<Member> = {}) =>
    crew.forEach((_, i) => put(i, x, z, more));
  /** Move the vehicle's driver along, as their reports would. */
  const fly = (to: { x: number; y: number; z: number }) => {
    const pilot = crew[0]!;
    const from = { x: pilot.x, y: pilot.y, z: pilot.z };
    Object.assign(pilot, to);
    mission.moved(pilot, from, now);
  };
  const seat = (key: string, who = crew) => {
    const id = mission.run!.inspect.cars.get(key)!;
    who.forEach((m, i) => Object.assign(m, i ? { riding: id } : { driving: id }));
    return id;
  };
  run();
  return {
    mission,
    crew,
    cars,
    gunmen,
    world,
    run,
    put,
    all,
    fly,
    seat,
    state: (i = 0) => mission.state(now, `p${i}`),
    /** The stage it is at, from 0. */
    get at() {
      return mission.phase - 1;
    },
    kill: (i: number) => {
      if (gunmen.hit(i, 1000, 'p0')) mission.manDown(i);
    },
  };
}
const failed = (r: ReturnType<typeof rig>, why: RegExp) => {
  assert.equal(r.mission.done?.passed, false);
  assert.match(r.mission.done!.detail, why);
  assert.equal(r.mission.done!.pay.size, 0);
};

const pending = (r: ReturnType<typeof rig>, why = 'still going') =>
  assert.equal(r.mission.done === null, true, why);

describe('scripted missions', () => {
  test('start with everyone there, end with everyone paid, and stop at the first loss', () => {
    const r = rig([{ do: 'gather', title: 'A', objective: 'Go', places: [spot(100, 0)] }]);
    assert.equal(r.at, 0);
    r.all(100, 0);
    r.run();
    assert.equal(r.mission.done?.passed, true);
    assert.equal(r.mission.done!.detail, 'Well done.');
    assert.deepEqual([...r.mission.done!.pay.keys()], ['p0', 'p1']);
    const lost = rig([END]);
    lost.put(1, 0, 0, { dead: true });
    lost.crew[0]!.wanted = 1;
    lost.run();
    failed(lost, /P1 went down/);
    const alone = rig([{ do: 'gather', title: 'A', objective: 'Go', places: [spot(100, 0)] }]);
    alone.crew.pop();
    alone.run();
    failed(alone, /down to 1/);
  });

  test('gather: together, or one at each mark at the same moment', () => {
    const places = [spot(50, 0), { ...spot(100, 0), y: 20, label: 'roof' }];
    const r = rig([{ do: 'gather', title: 'A', objective: '', split: true, hold: 1, places }, END]);
    r.crew.forEach((m) => (m.wanted = 1));
    r.put(0, 50, 0);
    r.put(1, 50, 1);
    r.run(3);
    assert.equal(r.at, 0, 'two at one mark is not one at each');
    r.put(1, 100, 0);
    r.run(3);
    assert.equal(r.at, 0, 'under the roof is not on it');
    r.put(1, 100, 0, { y: 20.5 });
    r.run(2);
    assert.equal(r.at, 1);
  });

  test('gather: flying over does not count, and too slow is too late', () => {
    const r = rig([
      {
        do: 'gather',
        title: 'A',
        objective: '',
        places: [spot(50, 0)],
        seconds: 10,
        late: 'They left.',
      },
    ]);
    const heli = r.world.spawnCar({ kind: 'helicopter', color: 0, x: 0, y: 0, z: 0, angle: 0 });
    r.all(50, 0, { speed: 20, driving: heli });
    r.run(3);
    pending(r);
    r.run(9);
    failed(r, /They left/);
  });

  const bench = (extra: Partial<Extract<Stage, { do: 'use' }>>): Stage => ({
    do: 'use',
    title: 'A',
    objective: '',
    noun: 'done',
    hold: 1,
    places: ['red', 'green', 'blue'].map((label, i) => ({ ...spot(i * 20, 50), label })),
    ...extra,
  });
  const use = (r: ReturnType<typeof rig>, i: number, who = 0) => {
    r.put(who, i * 20, 50, { drilling: true });
    r.run(1);
    r.put(who, 0, 0, { drilling: false });
  };

  test('use: in any order, with E held, on foot', () => {
    const r = rig([bench({}), END]);
    r.crew[1]!.wanted = 1;
    r.put(0, 0, 50);
    r.run(3);
    assert.equal(r.state().progress, '0 / 3 done', 'standing there is not enough');
    for (const i of [2, 0, 1]) use(r, i);
    assert.equal(r.at, 1);
    const walk = rig([bench({ hold: 0 }), END]);
    walk.crew[1]!.wanted = 1;
    for (const i of [1, 2, 0]) {
      walk.put(0, i * 20, 50);
      walk.run();
    }
    assert.equal(walk.at, 1);
  });

  test('use: a secret order only one of them is told, and mistakes start it over', () => {
    const stage = bench({
      order: 'secret',
      mistakes: 1,
      late: 'It blew up.',
      wrong: { who: 'KROSTO', text: 'No!' },
      tell: { text: 'Mix {answer}' },
    });
    const r = rig([stage, END]);
    r.crew[1]!.wanted = 1;
    const { order, told } = r.mission.run!.inspect;
    const tells = [0, 1].map((i) => r.state(i).tell);
    assert.equal(tells.filter(Boolean).length, 1);
    assert.equal(
      r.crew.findIndex((m) => m.id === told),
      tells.findIndex(Boolean),
    );
    const names = ['red', 'green', 'blue'];
    assert.equal(tells.find(Boolean), `Mix ${order.map((i) => names[i]).join(', then ')}`);
    use(r, order[0]!);
    use(r, order[2]!);
    assert.equal(r.state().radio?.text, 'No!');
    assert.equal(r.state().progress, '0 / 3 done');
    for (const i of order) use(r, i);
    assert.equal(r.at, 1);
    const bad = rig([stage]);
    const wrong = bad.mission.run!.inspect.order[1]!;
    use(bad, wrong);
    use(bad, wrong);
    bad.run();
    failed(bad, /blew up/);
  });

  test('use: all within seconds of each other', () => {
    const r = rig([bench({ order: 'together', window: 4, scale: true }), END]);
    r.crew[1]!.wanted = 1;
    use(r, 0);
    r.run(6);
    use(r, 1);
    assert.equal(r.at, 0, 'the first came back on');
    r.put(0, 0, 50, { drilling: true });
    r.put(1, 20, 50, { drilling: true });
    r.run(2);
    assert.equal(r.at, 1);
  });

  const mercs = [spot(60, 0), spot(62, 0), spot(64, 0), spot(66, 0), spot(68, 0)].map((s) => ({
    ...s,
    angle: 0,
  }));
  test('clear: everyone posted has to fall, more of them for a bigger crew', () => {
    const squads = [{ kind: GUNMAN_MERC, spots: mercs, count: { base: 1, each: 1 } }] as const;
    const r = rig([{ do: 'clear', title: 'A', objective: '', place: spot(60, 0), squads }, END]);
    r.crew[1]!.wanted = 1;
    assert.equal(r.gunmen.men.size, 3);
    assert.equal(
      rig([{ do: 'clear', title: 'A', objective: '', place: spot(60, 0), squads }], 4).gunmen.men
        .size,
      5,
    );
    const [a, b, c] = [...r.gunmen.men.keys()];
    r.kill(a!);
    r.kill(b!);
    r.run();
    assert.equal(r.state().progress, '2 / 3 down');
    r.kill(c!);
    r.run();
    assert.equal(r.at, 1);
  });

  test('defend: it only works while manned, waves come, and attackers break it', () => {
    const stage: Stage = {
      do: 'defend',
      title: 'A',
      objective: '',
      what: 'The machine',
      place: spot(0, 0, 10),
      work: 10,
      waves: [
        { kind: GUNMAN_MERC, spots: mercs.slice(0, 2) },
        { kind: GUNMAN_MERC, spots: mercs.slice(0, 1) },
      ],
    };
    const r = rig([stage, END]);
    r.crew[1]!.wanted = 1;
    r.all(100, 0);
    const bar = r.state().bar!;
    r.run(5);
    assert.equal(r.state().bar, bar);
    r.all(0, 0);
    r.run(6);
    assert.equal(r.gunmen.men.size, 3, 'both waves are here');
    r.run(5);
    assert.equal(r.at, 1);
    const broken = rig([stage]);
    broken.all(100, 0);
    broken.run();
    for (const man of broken.gunmen.men.values()) Object.assign(man, { x: 2, z: 2 });
    broken.run(40);
    failed(broken, /The machine was destroyed/);
  });

  const plane = { key: 'plane', kind: 'plane', color: 1, x: 5, y: 0, z: 0, angle: 0 };
  test('board, fly and park: everyone in, through the gates in order, and stopped', () => {
    const gates = [
      { ...spot(0, -100, 20), y: 30 },
      { ...spot(0, -200, 20), y: 60 },
    ];
    const r = rig([
      { do: 'board', title: 'A', objective: '', vehicle: 'plane', vehicles: [plane] },
      { do: 'fly', title: 'B', objective: '', vehicle: 'plane', gates, together: true },
      {
        do: 'park',
        title: 'C',
        objective: '',
        vehicle: 'plane',
        place: { ...spot(0, -260, 20), y: 0 },
      },
    ]);
    r.seat('plane', [r.crew[0]!]);
    r.run();
    assert.equal(r.at, 0, 'one is still outside');
    r.seat('plane');
    r.run();
    assert.equal(r.at, 1);
    r.fly({ x: 0, y: 60, z: -60 });
    r.fly({ x: 0, y: 60, z: -130 });
    assert.equal(r.mission.run!.inspect.passed, 0, 'over the first gate is not through it');
    r.fly({ x: 0, y: 30, z: -60 });
    r.fly({ x: 0, y: 30, z: -130 });
    r.fly({ x: 0, y: 60, z: -195 });
    r.run();
    assert.equal(r.at, 2);
    r.all(0, -260, { y: 0.5, speed: 30 });
    r.run(2);
    pending(r, 'still rolling');
    r.all(0, -260, { y: 0.5, speed: 0 });
    r.run(2);
    assert.equal(r.mission.done?.passed, true);
  });

  test('fly: radar ends it, and so does losing the plane', () => {
    const stage: Stage = {
      do: 'fly',
      title: 'B',
      objective: '',
      vehicle: 'plane',
      vehicles: [plane],
      gates: [{ ...spot(0, -900, 20), y: 30 }],
      radar: { y: 40, grace: 4 },
    };
    const r = rig([stage]);
    r.seat('plane');
    r.all(0, -100, { y: 30 });
    r.run(8);
    pending(r);
    r.all(0, -100, { y: 90 });
    r.run(2);
    assert.ok(r.state().meter!.value > 0.4);
    r.run(4);
    failed(r, /Radar/);
    const gone = rig([stage]);
    gone.cars.clear();
    gone.run();
    failed(gone, /ride is gone/);
  });

  test('carry: picked up on foot, home by any means, and a guest can be lost', () => {
    const stage: Stage = {
      do: 'carry',
      title: 'A',
      objective: '',
      what: 'Dr. Krosto',
      guest: true,
      from: { x: 50, z: 0 },
      place: spot(200, 0),
    };
    const r = rig([stage]);
    r.put(1, 50, 0);
    r.run(1);
    assert.equal(r.state().carrier, 'p1');
    r.mission.struck('p0', 500);
    r.mission.struck('p1', 40);
    assert.equal(r.state().meter!.value, 0.75);
    r.put(0, 200, 0);
    r.run();
    pending(r, 'the one without him does not count');
    r.put(1, 200, 0);
    r.run();
    assert.equal(r.mission.done?.passed, true);
    const lost = rig([stage]);
    lost.put(0, 50, 0);
    lost.run(1);
    lost.mission.struck('p0', 500);
    lost.run();
    failed(lost, /Dr\. Krosto did not make it/);
  });

  test('tail: not too close, not too far', () => {
    const stage: Stage = {
      do: 'tail',
      title: 'A',
      objective: '',
      kind: 'suv',
      route: [spot(0, 0), spot(0, -400)],
      speed: 10,
      near: 25,
      far: 90,
    };
    const follow = (gap: number) => {
      const r = rig([stage]);
      for (let t = 0; t < 41 && !r.mission.done; t += 0.5) {
        r.all(0, gap - t * 10);
        r.run();
      }
      return r;
    };
    assert.equal(follow(50).mission.done?.passed, true);
    failed(follow(5), /saw you/);
    failed(follow(150), /lost them/);
  });

  test('shoot: only the one who was told knows which, and there is one shot', () => {
    const stage: Stage = {
      do: 'shoot',
      title: 'A',
      objective: '',
      kind: GUNMAN_VIP,
      spots: mercs.slice(0, 3),
      looks: ['red tie', 'green tie', 'blue tie'],
      wrong: 'That was a double.',
      place: spot(60, 0),
      tell: { to: 'spotter', text: 'He wears the {answer}' },
    };
    const posts: Stage = {
      do: 'gather',
      title: 'P',
      objective: '',
      split: true,
      places: [
        { ...spot(0, 0), label: 'shooter' },
        { ...spot(30, 0), label: 'spotter' },
      ],
    };
    const start = () => {
      const r = rig([posts, stage]);
      r.put(1, 30, 0);
      r.run();
      assert.equal(r.at, 1);
      return r;
    };
    const r = start();
    const { men, real } = r.mission.run!.inspect;
    assert.equal(r.state(0).tell, undefined);
    assert.equal(r.state(1).tell, `He wears the ${stage.looks[real]}`);
    r.kill(men[real]!);
    r.run();
    assert.equal(r.mission.done?.passed, true);
    const missed = start();
    const other = missed.mission.run!.inspect;
    missed.kill(other.men[(other.real + 1) % 3]!);
    missed.run();
    failed(missed, /double/);
  });

  test('lose: nobody wanted any more, and the radio goes quiet with its stage', () => {
    const radio = [
      { who: 'KROSTO', text: 'First.' },
      { who: 'KROSTO', text: 'Second.' },
    ];
    const r = rig([{ do: 'lose', title: 'A', objective: '', place: spot(9, 0), radio }, END], 2);
    r.crew[0]!.wanted = 2;
    r.crew[1]!.wanted = 1;
    r.run(1);
    assert.equal(r.state().radio?.text, 'First.');
    r.run(5);
    assert.equal(r.state().radio?.text, 'Second.');
    r.crew[0]!.wanted = 0;
    r.run();
    assert.equal(r.at, 0);
    r.crew[1]!.wanted = 0;
    r.run();
    assert.equal(r.at, 0, 'they still have to meet');
    r.crew[0]!.wanted = 1;
    r.all(9, 0);
    r.run();
    r.crew[0]!.wanted = 0;
    r.run();
    assert.equal(r.mission.phase, 2);
    assert.equal(r.state().radio, undefined);
  });

  test('every mission in the game has a line for each of its stages', () => {
    for (const job of MISSIONS)
      if (job.script) assert.equal(job.phases.length, job.script.stages.length + 1, job.id);
  });
});
