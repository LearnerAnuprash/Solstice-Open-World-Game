// The Long Hunt: venison for the table, poachers off the elephants, and one old lion.
import { STRIP_WALLS } from './airfield.ts';
import { GUNMAN_MERC } from '../../shared/npcs.ts';
import { CONTRACT, HUNT_START, OLD_SCAR } from '../../shared/hunt.ts';
import type { Line } from '../stages.ts';
import type { ScriptedMission } from './index.ts';

/** The bow, in WEAPONS. */
const BOW = 10;
const sable = (...said: string[]): Line[] => said.map((text) => ({ who: 'SABLE', text }));

export const LONG_HUNT: ScriptedMission = {
  id: 'hunt',
  title: 'The Long Hunt',
  tagline: 'One bow each, a quiet walk, and a lion that hunts back.',
  description:
    'Sable keeps the southern savanna, and this month it is not keeping itself. Everyone is lent a bow, because a gunshot clears the country for a mile. Bring down three deer from the herd in the scrub: stay low, stay downwind of nobody, and aim for the head. Then see off the poachers who have followed the elephants down to the flats. Last is Old Scar, the dark-maned lion who has started on the farms. He does not come alone, and he does not run away.',
  place: 'The savanna, south of Sundust',
  reward: 3000,
  xp: 500,
  minutes: 18,
  crew: 2,
  start: { ...HUNT_START },
  meet: 'Meet at the edge of the savanna. Horses are welcome',
  success: 'The farms can leave their gates open tonight.',
  script: {
    walls: STRIP_WALLS,
    stages: [
      {
        do: 'hunt',
        title: 'Bring down three deer',
        objective: 'Hunt three deer with the bow. Shots and running feet scare them off',
        lend: BOW,
        prey: 'deer',
        count: CONTRACT.deer,
        noun: 'deer',
        place: { ...CONTRACT.herd, radius: 45, label: 'The herd' },
        radio: sable(
          'The herd is in the scrub ahead. Walk, do not run.',
          'Hold the string back until it stops moving. Then the head.',
        ),
      },
      {
        do: 'clear',
        title: 'See off the poachers',
        objective: 'Take out the poachers by the elephants',
        place: { x: 2050, z: 1890, radius: 34, label: 'Poachers' },
        radio: sable(
          'Trucks on the flats. Poachers, after the ivory.',
          'Stop them. And do not get between a mother and her calf.',
        ),
        squads: [
          {
            kind: GUNMAN_MERC,
            count: { base: 2, each: 1 },
            spots: [
              { x: 2044, z: 1880, angle: 2.6 },
              { x: 2056, z: 1884, angle: 2.8 },
              { x: 2050, z: 1892, angle: 2.4 },
              { x: 2038, z: 1890, angle: 2.2 },
              { x: 2062, z: 1876, angle: 3 },
              { x: 2034, z: 1878, angle: 2.5 },
            ],
          },
        ],
      },
      {
        do: 'hunt',
        title: 'Bring down Old Scar',
        objective: 'Find Old Scar, the lion with the dark mane, and bring him down together',
        prey: 'lion',
        coat: OLD_SCAR,
        count: 1,
        noun: 'lion',
        place: { ...CONTRACT.pride, radius: 45, label: 'The pride' },
        radio: sable(
          'Now for Old Scar. The mane is nearly black. You will know him.',
          'Stand together. If he roars, he has already chosen one of you.',
        ),
      },
      {
        do: 'gather',
        title: 'Report to Sable',
        objective: 'Go back to Sable at the edge of the savanna',
        places: [{ ...HUNT_START, radius: 9, label: 'Sable' }],
        radio: sable('I heard that from here. Come in, all of you.'),
      },
    ],
  },
};
