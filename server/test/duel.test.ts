// The sword fight and the teams' rounds of missions, on a clock the test turns.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CoopMission, MISSIONS, type Member, type MissionWorld } from '../coop.ts';
import {
  EN_GARDE,
  OUTSIDE_LIMIT,
  PURSE_PER_FIGHTER,
  REST,
  RING,
  ROUND_SECONDS,
  duelMark,
  outside,
} from '../../shared/duel.ts';
import {
  REPEAT_SHARE,
  openTo,
  payShare,
  roundDone,
  startable,
  teamName,
} from '../../shared/teams.ts';

function setup(...names: string[]) {
  const members: Member[] = names.map((name) => ({
    id: name,
    name,
    x: RING.x,
    y: 0,
    z: RING.z,
    speed: 0,
    wanted: 0,
    health: 100,
    driving: null,
    riding: null,
    dead: false,
    drilling: false,
  }));
  const paid: [string, number][] = [];
  const world = {
    members: () => members,
    clock: (now: number) => now / 1000,
    award: (id: string, cash: number) => paid.push([id, cash]),
    dismiss: () => undefined,
  } as unknown as MissionWorld;
  let now = 1_000_000;
  const mission = new CoopMission('duel', world, now);
  const wait = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.5) mission.tick((now += 500));
  };
  const set = (id: string, change: Partial<Member>) => {
    const m = members.find((x) => x.id === id)!;
    Object.assign(m, change);
    return mission.moved(m, m, now);
  };
  mission.tick(now);
  return {
    mission,
    members,
    paid,
    wait,
    set,
    blow: (a: string, b: string, damage: number) => mission.duel!.blow(a, b, damage, now / 1000),
    state: () => mission.state(now).duel!,
    /** `loser` is cut down; then everyone is healed for the next round, as their games do. */
    round(...losers: string[]) {
      wait(EN_GARDE + 0.5);
      for (const loser of losers) set(loser, { health: 0 });
      for (const m of members) m.health = 100;
    },
  };
}

describe('the ring', () => {
  test('two fight to three rounds and the champion takes the purse', () => {
    const r = setup('Maya', 'Leo');
    assert.equal(r.mission.phase, 1);
    assert.equal(r.state().rule, 'classic');
    // Nothing counts before the start.
    assert.equal(r.blow('Maya', 'Leo', 20), null);
    r.wait(EN_GARDE + 0.5);
    assert.equal(r.blow('Maya', 'Leo', 20), 11);
    assert.equal(r.blow('Maya', 'Nobody', 20), null);
    r.set('Leo', { health: 60 });
    assert.equal(r.state().fighters[1]!.health, 60);
    r.set('Leo', { health: 0 });
    assert.equal(r.state().over!.winner, 'Maya');
    // The round is over: a late blow does nothing.
    assert.equal(r.blow('Leo', 'Maya', 20), null);
    r.set('Leo', { health: 100 });
    r.wait(REST);
    assert.equal(r.state().round, 2);
    r.wait(EN_GARDE + 0.5);
    assert.equal(r.blow('Leo', 'Maya', 20), 22);
    r.set('Maya', { health: 0 });
    r.set('Maya', { health: 100 });
    r.wait(REST + EN_GARDE + 0.5);
    // Masters: a light blow hardly bites, a heavy one does.
    assert.equal(r.state().rule, 'masters');
    assert.ok(r.blow('Leo', 'Maya', 20)! < 7);
    assert.equal(r.blow('Leo', 'Maya', 200), 140);
    r.set('Leo', { health: 0 });
    r.set('Leo', { health: 100 });
    r.wait(REST);
    r.round('Leo');
    r.wait(1);
    const done = r.mission.done!;
    assert.match(done.detail, /Maya holds the ring, 3 to 1/);
    assert.deepEqual(r.paid, [['Maya', 2 * PURSE_PER_FIGHTER]]);
    assert.equal(done.duel!.fighters[0]!.id, 'Maya');
  });

  test('stepping over the rope, running out of time and walking off', () => {
    const r = setup('Maya', 'Leo', 'Nia');
    r.wait(EN_GARDE + 0.5);
    const beyond = { x: RING.x + RING.radius + 2, z: RING.z };
    r.set('Leo', beyond);
    r.wait(OUTSIDE_LIMIT - 1);
    r.set('Leo', {});
    assert.equal(r.state().fighters[1]!.down, false);
    r.wait(1.5);
    r.set('Leo', {});
    assert.equal(r.state().fighters[1]!.down, true);
    // Two are left: on time, the healthier one has it.
    r.set('Maya', { health: 40 });
    r.wait(ROUND_SECONDS);
    assert.equal(r.state().fighters[2]!.wins, 1);
    r.set('Leo', { x: RING.x });
    r.set('Maya', { health: 100 });
    // Two rounds take it between three, and one leaving does not end it.
    r.members.splice(1, 1);
    r.wait(REST + 0.5);
    assert.equal(r.state().fighters[1]!.gone, true);
    r.round('Maya');
    r.wait(1);
    assert.match(r.mission.done!.detail, /Nia holds the ring/);
    assert.deepEqual(r.paid, [['Nia', 3 * PURSE_PER_FIGHTER]]);
  });

  test('nobody wins a fight the other never began', () => {
    const r = setup('Maya', 'Leo');
    r.members.pop();
    r.wait(1);
    assert.equal(r.mission.done!.passed, false);
    assert.equal(r.paid.length, 0);
  });

  test('everyone starts inside the ropes, facing the middle', () => {
    for (const count of [2, 3, 4])
      for (let slot = 0; slot < count; slot++) {
        const m = duelMark(slot, count);
        assert.equal(outside(m), false);
        const ahead = { x: m.x - Math.sin(m.angle), z: m.z - Math.cos(m.angle) };
        assert.ok(
          Math.hypot(ahead.x - RING.x, ahead.z - RING.z) < Math.hypot(m.x - RING.x, m.z - RING.z),
        );
      }
  });
});

describe('teams', () => {
  const getaway = MISSIONS.find((m) => m.id === 'getaway')!,
    siege = MISSIONS.find((m) => m.id === 'siege')!,
    duel = MISSIONS.find((m) => m.id === 'duel')!;
  test('a mission everyone has done waits for the rest; a contest never does', () => {
    assert.equal(startable(siege, [[], []]), true);
    assert.equal(startable(siege, [['siege'], []]), true);
    assert.equal(startable(siege, [['siege'], ['siege', 'race']]), false);
    assert.equal(startable(duel, [['duel'], ['duel']]), true);
  });
  test('doing it again pays a share, and a run of missions pays more', () => {
    assert.equal(payShare(siege, ['siege'], 4), REPEAT_SHARE);
    assert.equal(payShare(siege, [], 0), 1);
    assert.equal(payShare(siege, [], 2), 1.2);
    assert.equal(payShare(siege, [], 99), 1.5);
    assert.equal(payShare(duel, [], 3), 1);
  });
  test('two are never held up by a mission that takes three', () => {
    const two = openTo(MISSIONS, 2);
    assert.ok(!two.includes(getaway));
    const tour = two.map((m) => m.id);
    assert.equal(roundDone(MISSIONS, 2, tour), true);
    assert.equal(roundDone(MISSIONS, 3, tour), false);
  });
  test('names are tidied up, and markup is not a name', () => {
    assert.equal(teamName('  Dust  & Chrome '), 'Dust & Chrome');
    assert.equal(teamName('Ünïted 7'), 'Ünïted 7');
    for (const bad of ['ab', 'x'.repeat(21), '<b>hey</b>', '   ', 7])
      assert.equal(teamName(bad), null);
  });
});
