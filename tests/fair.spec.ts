import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import {
  DERBY,
  FAIR,
  FORTUNE,
  GAMES,
  PRIZES,
  RIDES,
  burjaPays,
  derbyWinner,
  inFair,
  parseFairPose,
  parsePhoto,
  rideTime,
  ticketsFor,
} from '../shared/fair.js';
import { makeGames, type Hand } from '../src/world/fair/Games.js';
import { firedAt, VOLLEYS, showTime } from '../src/world/fair/Fireworks.js';
import { City } from '../src/world/City.js';
import { doing } from '../src/world/fair/People.js';
import { withoutPainting } from './helpers/city.js';

let city: City;
test.beforeAll(() => withoutPainting(() => (city = new City(new THREE.Scene()))));

test('nobody at the fair walks through a wall, a stall or a ride', () => {
  const fair = city.fair!;
  const walls = city.colliders.filter(
    (c) =>
      c.maxX > FAIR.x - 100 &&
      c.minX < FAIR.x + 100 &&
      c.maxZ > FAIR.z - 90 &&
      c.minZ < FAIR.z + 90,
  );
  const now = doing();
  const stuck = new Map<string, number>();
  for (let clock = 0; clock < 900; clock += 4.7)
    fair.people.forEach((person, i) => {
      Object.assign(now, doing());
      person.at(clock, now);
      // Sellers stand inside their stalls, and seats are part of what they stand on.
      if (
        person.staff ||
        now.away ||
        // At the top of the slide.
        now.y > 6 ||
        now.seat ||
        !['walk', 'run', 'stand', 'talk', 'point', 'cheer', 'eat', 'play', 'photo'].includes(
          now.act,
        )
      )
        return;
      const x = FAIR.x + now.x,
        z = FAIR.z + now.z,
        y = FAIR.elevation + now.y;
      const hit = walls.find(
        (c) =>
          x > c.minX &&
          x < c.maxX &&
          z > c.minZ &&
          z < c.maxZ &&
          y + 1.5 > (c.minY ?? -99) &&
          y + 0.4 < (c.maxY ?? 99),
      );
      if (hit) stuck.set(`${i} ${now.act} ${now.x.toFixed(0)},${now.z.toFixed(0)}`, clock);
    });
  expect([...stuck.keys()].slice(0, 40)).toEqual([]);
});

test('every ride has a booth on open ground, and room for whoever pays', () => {
  const fair = city.fair!;
  for (const info of RIDES) {
    const x = FAIR.x + info.booth.x,
      z = FAIR.z + info.booth.z;
    expect(inFair({ x, z }), info.id).toBe(true);
    const y = FAIR.elevation;
    const wall = city.colliders.find(
      (c) =>
        x > c.minX - 0.3 &&
        x < c.maxX + 0.3 &&
        z > c.minZ - 0.3 &&
        z < c.maxZ + 0.3 &&
        (c.minY ?? -99) < y + 1.6 &&
        (c.maxY ?? 99) > y + 0.4,
    );
    expect(wall, `${info.id}: something stands where one gets off`).toBeUndefined();
    if (info.load === undefined) continue;
    const ride = fair.ride(info.id);
    expect(ride.seats.length, info.id).toBe(info.seats);
    // The next time it stops, one of the seats it opens is free.
    for (let round = 0; round < 40; round++) {
      const clock = round * (info.load + info.run!) + 1;
      ride.update(clock, 0);
      const { round: now } = rideTime(info, clock);
      expect(
        ride.boarding(now).some((seat) => ride.passenger(seat, now) === null),
        `${info.id} round ${round}`,
      ).toBe(true);
    }
  }
});

test('rides carry their seats without a jump', () => {
  const at = new THREE.Vector3(),
    last = new THREE.Vector3();
  for (const info of RIDES) {
    if (info.load === undefined) continue;
    const ride = city.fair!.ride(info.id);
    let top = 0;
    const seat = ride.seats[0]!;
    for (let clock = 1000; clock < 1000 + info.load + info.run!; clock += 1 / 30) {
      ride.update(clock, 1 / 30);
      seat.updateWorldMatrix(true, false);
      at.setFromMatrixPosition(seat.matrixWorld);
      if (clock > 1000) top = Math.max(top, at.distanceTo(last) * 30);
      last.copy(at);
    }
    expect(top, `${info.id} moves`).toBeGreaterThan(0.5);
    expect(top, `${info.id} jumps`).toBeLessThan(32);
  }
});

test('the betting stalls pay back a little less than they take', () => {
  const fortune = FORTUNE.reduce<number>((sum, times) => sum + times, 0) / FORTUNE.length;
  expect(fortune).toBeGreaterThan(0.8);
  expect(fortune).toBeLessThan(1);
  let burja = 0;
  const choose = [1, 6, 15, 20, 15, 6, 1];
  choose.forEach((ways, shown) => {
    burja += ways * (1 / 6) ** shown * (5 / 6) ** (6 - shown) * burjaPays(shown);
  });
  expect(burja).toBeGreaterThan(0.75);
  expect(burja).toBeLessThan(1);
  const wins = DERBY.map(() => 0);
  for (let i = 0; i < 20000; i++) wins[derbyWinner((i + 0.5) / 20000)]!++;
  DERBY.forEach((horse, i) => {
    const back = (wins[i]! / 20000) * horse.pays;
    expect(back, horse.name).toBeGreaterThan(0.6);
    expect(back, horse.name).toBeLessThan(1);
  });
});

/** Play a game to its end with one way of pressing the button. */
function finish(id: string, press: (t: number) => boolean) {
  const game = makeGames().get(id as (typeof GAMES)[number]['id'])!;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  game.begin(random);
  let was = false;
  let cash = 0;
  const ray = new THREE.Ray(game.eye.clone(), game.look.clone().sub(game.eye).normalize());
  for (let t = 0; t < 120 && game.over === null; t += 1 / 60) {
    const held = press(t);
    const hand: Hand = {
      ray,
      pressed: held && !was,
      held,
      released: was && !held,
      across: 0,
      along: 0,
      random,
      sound: () => {},
      stake: (amount) => ((cash -= amount), true),
      payout: (amount) => (cash += amount),
    };
    was = held;
    game.play(1 / 60, hand);
  }
  return { game, cash };
}
test('every game of skill comes to an end with a score, and gives tickets for it', () => {
  for (const info of GAMES) {
    if (info.bet) continue;
    const { game } = finish(info.id, (t) => t % 1.4 < 0.55);
    expect(game.over, info.id).not.toBeNull();
    expect(game.over!, info.id).toBeGreaterThanOrEqual(0);
    expect(game.over!, info.id).toBeLessThanOrEqual(1);
    expect(ticketsFor(game.over!)).toBeGreaterThanOrEqual(0);
  }
  expect(ticketsFor(1)).toBeGreaterThan(ticketsFor(0.3));
  expect(PRIZES.every((prize) => prize.tickets > 0)).toBe(true);
});
test('a bet is settled before anyone can walk away with it', () => {
  for (const id of ['fortune', 'burja', 'derby']) {
    const { game, cash } = finish(id, (t) => t > 0.5 && t < 0.6);
    expect(game.rolling, id).toBe(false);
    expect(Number.isInteger(cash), id).toBe(true);
    expect(cash, id).toBeGreaterThanOrEqual(-10);
  }
});

test('the fireworks fill their show and stop', () => {
  for (let n = 1; n < VOLLEYS; n++) expect(firedAt(n)).toBeGreaterThan(firedAt(n - 1));
  expect(firedAt(VOLLEYS - 1)).toBeLessThan(75);
  expect(showTime(21, 2880)).toBe(0);
  expect(showTime(12, 2880)).toBe(-1);
  expect(showTime(20.9, 2880)).toBe(-1);
});

test('photographs and poses from elsewhere are refused', () => {
  const look = {
    body: 'male',
    complexion: 'dark',
    hair: 'buzz',
    hairColor: 'black',
    beard: false,
    outfit: 'tunic',
  };
  const good = {
    clock: 500,
    hour: 17.5,
    eye: [FAIR.x, FAIR.elevation + 1.6, FAIR.z],
    yaw: 1,
    pitch: 0.1,
    fov: 50,
    people: [
      {
        x: FAIR.x + 2,
        y: FAIR.elevation,
        z: FAIR.z,
        angle: 0,
        pose: 'peace',
        look,
        carry: 'barfi',
      },
    ],
  };
  expect(parsePhoto(good)).toMatchObject({ people: [{ carry: 'barfi', pose: 'peace' }] });
  expect(parsePhoto({ ...good, eye: [0, 2, 0] })).toBeNull();
  expect(parsePhoto({ ...good, hour: NaN })).toBeNull();
  expect(parsePhoto({ ...good, people: Array(9).fill(good.people[0]) })).toBeNull();
  const odd = { ...good.people[0], look: { ...look, hair: '<b>' } };
  expect(parsePhoto({ ...good, people: [odd] })).toBeNull();
  expect(parseFairPose({ ride: 'wheel', seat: 4, carry: 'knife' })).toEqual({
    ride: 'wheel',
    seat: 4,
  });
  expect(parseFairPose({ carry: 'momo', bite: 2 })).toEqual({ carry: 'momo', bite: 2 });
  expect(parseFairPose({ ride: 'rocket' })).toBeNull();
});
