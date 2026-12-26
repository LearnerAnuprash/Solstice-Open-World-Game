import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { City } from '../src/world/City.js';
import { terrainHeight } from '../src/world/Terrain.js';
import { SEA_LEVEL } from '../shared/airport.js';
import { MISSIONS } from '../server/coop.js';
import { WEAPONS } from '../src/game/Weapons.js';
import { Arsenal, FISTS, SNIPER } from '../src/game/Weapons.js';
import { startAt } from '../src/game/CrewPlay.js';
import { withoutPainting } from './helpers/city.js';

/** The scripted missions against the city as it is built: every place can be reached. */
let city: City;
test.beforeAll(() => {
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
});
const scripted = MISSIONS.filter((job) => job.script);

for (const job of scripted)
  test(`${job.title}: everything is somewhere people can get to`, () => {
    const wrong: string[] = [];
    /** Standing room at a point: a floor at that height, dry, and nothing solid in the way. */
    const stand = (
      what: string,
      p: { x: number; z: number; y?: number | undefined },
      room = 0.4,
    ) => {
      const at = `${what} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
      const y = city.groundAt(p.x, p.z, p.y ?? 0.6, 1.2);
      if (p.y !== undefined && Math.abs(y - p.y) > 0.8) wrong.push(`${at}: floor is at ${y}`);
      if (y < SEA_LEVEL) wrong.push(`${at}: under water`);
      const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
        b.maxX > p.x - room && b.minX < p.x + room && b.maxZ > p.z - room && b.minZ < p.z + room;
      const hit = [...city.colliders, ...city.solids].find(
        (c) => inside(c) && (c.maxY ?? 99) > y + 0.5 && (c.minY ?? -99) < y + 1.6,
      );
      if (hit) wrong.push(`${at}: something solid, ${JSON.stringify(hit)}`);
      const house = city.buildings.find(
        (b) =>
          !b.hollow &&
          inside({
            minX: b.x - b.width / 2,
            maxX: b.x + b.width / 2,
            minZ: b.z - b.depth / 2,
            maxZ: b.z + b.depth / 2,
          }) &&
          terrainHeight(b.x, b.z) + b.height > y + 1,
      );
      if (house) wrong.push(`${at}: in a building`);
    };
    const { stages, walls = [] } = job.script!;
    stand('start', job.start);
    for (const [i, stage] of stages.entries()) {
      const name = `${i} ${stage.do}`;
      const squads = [...(stage.squads ?? []), ...(stage.do === 'defend' ? stage.waves : [])];
      for (const squad of squads)
        for (const spot of squad.spots) {
          stand(`${name} gunman`, spot);
          for (const p of [spot.from, ...(spot.beat ?? [])]) if (p) stand(`${name} round`, p);
          if (spot.gun) expect(WEAPONS[spot.gun]!.magazine).toBeGreaterThan(0);
          const walled = walls.some(
            ([a, b, c, d]) => spot.x > a && spot.x < b && spot.z > c && spot.z < d,
          );
          if (walled && !spot.y) wrong.push(`${name}: a gunman inside a wall`);
        }
      for (const car of stage.vehicles ?? []) stand(`${name} ${car.key}`, car, 2);
      if (stage.do === 'gather' || stage.do === 'use')
        for (const p of stage.places) {
          stand(`${name} place`, p, p.prop === 'machine' ? 1 : 0.4);
          // Whatever stands there does not stand in the road.
          if (p.prop === 'transformer' && city.groundAt(p.x, p.z, 1) < 0.1)
            wrong.push(`${name}: ${p.label} is in the street`);
          // Gunmen take a whole building for one wall, but players can walk into it.
          const solid = ([a, b, c, d]: readonly (number | boolean | undefined)[]) =>
            Math.min(+b! - +a!, +d! - +c!) < 8 && p.x > +a! && p.x < +b! && p.z > +c! && p.z < +d!;
          if (!p.y && walls.some(solid)) wrong.push(`${name}: ${p.label} is inside a wall`);
        }
      if ('place' in stage && stage.place) stand(`${name} place`, stage.place);
      if (stage.do === 'carry') stand(`${name} from`, stage.from);
      if (stage.do === 'shoot') for (const spot of stage.spots) stand(`${name} mark`, spot);
      if (stage.do === 'tail') for (const p of stage.route) stand(`${name} route`, p, 1.2);
      if (stage.do === 'fly') {
        let from: { x: number; z: number; y?: number } | null = null;
        for (const [g, gate] of stage.gates.entries()) {
          if (gate.y === undefined) {
            stand(`${name} gate ${g}`, gate, 1.8);
            continue;
          }
          const under = Math.max(
            city.groundAt(gate.x, gate.z, 0),
            city.deckAt(gate.x, gate.z, gate.y),
          );
          if (gate.y - gate.radius * 0.5 < under + 3)
            wrong.push(`${name} gate ${g}: ${gate.y} m, over ground at ${under.toFixed(0)} m`);
          if (stage.radar && gate.y > stage.radar.y - 3) wrong.push(`${name} gate ${g}: on radar`);
          // A straight line from the last one clears the land in between.
          for (let t = 0; from?.y !== undefined && t <= 1; t += 0.02) {
            const x = from.x + (gate.x - from.x) * t,
              z = from.z + (gate.z - from.z) * t,
              y = from.y + (gate.y - from.y) * t;
            const land = city.deckAt(x, z, y);
            if (land > y - 5) {
              wrong.push(
                `${name} to gate ${g}: ${land.toFixed(0)} m of land at ${x.toFixed(0)}, ${z.toFixed(0)}`,
              );
              break;
            }
            if (stage.radar && terrainHeight(x, z) > stage.radar.y - 10)
              wrong.push(`${name} to gate ${g}: no room under the radar`);
          }
          from = gate;
        }
      }
    }
    expect(wrong).toEqual([]);
  });

test('every mission can be started from its own marker', () => {
  for (const job of MISSIONS) expect(startAt(MISSIONS, job.start)?.id).toBe(job.id);
  expect(startAt(MISSIONS, { x: 3000, z: 3000 })).toBeNull();
});

test('a gun on loan goes back, and never into a save', () => {
  const arsenal = new Arsenal();
  arsenal.lend(SNIPER);
  arsenal.equip(SNIPER);
  expect(arsenal.rounds()).toBe(WEAPONS[SNIPER]!.magazine * 2);
  expect(arsenal.loadout().weapons).toEqual([]);
  expect(arsenal.loadout().ammo[SNIPER]).toBe(0);
  arsenal.giveBack();
  expect(arsenal.slot).toBe(FISTS);
  expect(arsenal.available).not.toContain(SNIPER);
  // Whoever has their own gets it back as it was.
  arsenal.buy(SNIPER);
  arsenal.addAmmo(SNIPER, 3);
  arsenal.lend(SNIPER);
  arsenal.ammo[SNIPER] = 0;
  expect(arsenal.loadout().ammo[SNIPER]).toBe(3);
  arsenal.giveBack();
  expect(arsenal.rounds(SNIPER)).toBe(3);
});
