// A crew mission run against a small stand-in for the world, with time that moves only when
// a test says so.
import { CoopMission, type Job, type Member, type MissionWorld } from '../coop.ts';
import type { Stage } from '../stages.ts';
import { GunmenSim } from '../gunmen.ts';
import type { CarInfo } from '../../shared/protocol.ts';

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
    health: 100,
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
    restock: () => {},
    clearCars: () => {},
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
