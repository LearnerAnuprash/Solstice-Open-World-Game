// The Dragon's Pearl: somebody has robbed the dragon of Lantern City an hour before it dances.
import { fairAt, FAIR } from '../../shared/fair.ts';
import { CLUES, LANTERNS, PEARL_RING, PEARL_START } from '../../shared/pearl.ts';
import { GUNMAN_KING } from '../../shared/npcs.ts';
import type { Line } from '../stages.ts';
import type { ScriptedMission } from './index.ts';

const mei = (...said: string[]): Line[] => said.map((text) => ({ who: 'MEI', text }));
/** Where the thieves have made camp, on the dry ground south of the walls. */
export const PEARL_CAMP = Object.freeze({ x: -285, z: 1010 });
const at = (x: number, z: number) => ({ x: PEARL_CAMP.x + x, z: PEARL_CAMP.z + z });
/** The ring in the north square where the dragon dances. */
const RING = PEARL_RING;

export const DRAGON_PEARL: ScriptedMission = {
  id: 'pearl',
  title: "The Dragon's Pearl",
  tagline: 'A poem, four lanterns, and a dragon that will not dance without its pearl.',
  description:
    "Lantern City's dragon chases a pearl, and tonight the pearl is gone. Mei, who keeps the garden, knows how the thieves got in: four lanterns round the pond open the pearl house when they are lit in the order of an old poem, and only one of you is told the poem. Light them, then split up and look for what the thieves dropped. The trail leads out of the walls to a camp of Purple Kings, who are about to break the pearl up and sell it. Take it from them and bring it home before the drums stop.",
  place: 'Lantern City',
  reward: 3000,
  xp: 450,
  minutes: 18,
  crew: 2,
  start: PEARL_START,
  meet: 'Meet Mei in the pond garden of Lantern City',
  success: 'The dragon has its pearl, and the drums never stopped.',
  script: {
    stages: [
      {
        do: 'use',
        title: 'Light the lanterns in the order of the poem',
        objective: 'Hold E to light the four lanterns. One of you knows the order: tell the others',
        order: 'secret',
        mistakes: 3,
        hold: 1.5,
        noun: 'lanterns',
        tell: { text: 'The poem says: {answer}. Only you know it' },
        wrong: { who: 'MEI', text: 'No. They have all gone out. Listen to the poem again.' },
        places: LANTERNS.map(({ x, z, label }) => ({
          x,
          z,
          y: FAIR.elevation,
          radius: 2.2,
          label,
          prop: 'lantern' as const,
        })),
        radio: mei(
          'Four lanterns, one poem. I have told it to one of you.',
          'Light them in its order, and the pearl house opens.',
        ),
      },
      {
        do: 'use',
        title: 'Find what the thieves dropped',
        objective: 'Split up and search the pavilion, the temple court and the drum tower square',
        hold: 3,
        noun: 'clues',
        places: CLUES.map(({ x, z, up, radius, label }) => ({
          x,
          z,
          y: FAIR.elevation + up,
          radius,
          label,
          prop: 'papers' as const,
        })),
        radio: mei(
          'Empty. They have been and gone.',
          'They ran through the temple court, and somebody heard them by the drum tower.',
        ),
      },
      {
        do: 'gather',
        title: 'Meet at the main gate',
        objective: 'Meet Mei outside the main gate. There are two cars for you',
        places: [{ ...fairAt(-124, 9), radius: 9, label: 'The main gate' }],
        radio: mei(
          'Purple cloth, and a map of the fields to the south. The Kings.',
          'I have left two cars at the main gate. Everyone meet there.',
        ),
        vehicles: [
          { key: 'first', kind: 'suv', color: 0x8f1d24, ...fairAt(-131, 20), y: 1.6, angle: 0 },
          { key: 'second', kind: 'sedan', color: 0x22262b, ...fairAt(-131, -14), y: 1.6, angle: 0 },
        ],
      },
      {
        do: 'clear',
        title: "Clear the thieves' camp",
        objective: 'Drive to the camp south of the walls and take out the Kings there',
        place: { ...PEARL_CAMP, radius: 26, label: 'Their camp' },
        seconds: 420,
        late: 'The Kings broke the pearl up and scattered. There will be no dance tonight.',
        radio: mei(
          'South of the walls, on the open ground. You will see their crates.',
          'Hurry. They mean to cut it up and sell the pieces.',
        ),
        squads: [
          {
            kind: GUNMAN_KING,
            count: { base: 3, each: 2 },
            spots: [
              { ...at(-6, -7), angle: 0.4 },
              { ...at(7, -8), angle: -0.3 },
              { ...at(0, 4), angle: 0 },
              { ...at(-12, 3), angle: 0.9 },
              { ...at(12, 2), angle: -0.9 },
              { ...at(-4, 12), angle: 0.2 },
              { ...at(6, 11), angle: -0.2 },
              { ...at(-14, -10), angle: 0.7 },
              { ...at(15, -9), angle: -0.7 },
              { ...at(-10, 14), angle: 0.5 },
              { ...at(13, 13), angle: -0.5 },
            ],
          },
        ],
      },
      {
        do: 'carry',
        title: 'Bring the pearl home',
        objective: 'Carry the pearl to the dragon in the north square before the drums stop',
        from: at(1, 0),
        place: { ...RING, radius: 9, label: 'The dragon' },
        what: 'pearl',
        seconds: 270,
        late: 'The drums have stopped, and the dragon has gone to bed.',
        radio: mei(
          'Is it whole? Then drive, before the drums stop.',
          'The north gate is quickest. The dragon is waiting in the square.',
        ),
        squads: [
          {
            kind: GUNMAN_KING,
            alerted: true,
            count: { base: 1, each: 1 },
            spots: [
              { ...at(-30, -34), angle: 2.6 },
              { ...at(30, -36), angle: -2.6 },
              { ...at(-24, 30), angle: 0.6 },
              { ...at(26, 32), angle: -0.6 },
              { ...at(0, 40), angle: 0 },
            ],
          },
        ],
      },
      {
        do: 'gather',
        title: 'Watch the dragon dance',
        objective: 'Stand by the ring together and watch the dragon take its pearl',
        places: [{ ...RING, radius: 16, label: 'The dance' }],
        hold: 6,
        onFoot: true,
        radio: mei('Look at it go. Stay a moment. You have earned this one.'),
      },
    ],
    scenery: [
      { ...at(4, 1), radius: 1, prop: 'crate' },
      { ...at(-3, -1), radius: 1, prop: 'crate' },
      { ...at(9, 6), radius: 1, prop: 'crate' },
    ],
  },
};
