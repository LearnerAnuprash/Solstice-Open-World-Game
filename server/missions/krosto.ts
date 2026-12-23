// Dr. Krosto's three missions. They start at his lab, and it is him on the radio.
import { GUNMAN_KING, GUNMAN_MERC, VILLAGE_WALLS } from '../../shared/npcs.ts';
import type { Line, Squad } from '../stages.ts';
import type { Spot } from '../gunmen.ts';
import type { ScriptedMission } from './index.ts';
import { AIRPORT_WALLS } from './airfield.ts';

const say = (...lines: string[]): Line[] => lines.map((text) => ({ who: 'KROSTO', text }));
/** Outside the lab's door. */
const LAB = { x: 321, z: -153 };
const SMG = 4,
  RIFLE = 2;

export const VOLATILE: ScriptedMission = {
  id: 'volatile',
  title: 'Volatile Ingredients',
  tagline: 'Four chemicals, one recipe, and only one of you can read it.',
  description:
    'Dr. Krosto needs four chemicals from four corners of the city before his reaction goes cold, so split up. Back at the lab the flasks go in one at a time, in the right order, and his notes are in a handwriting only one of you can make out: read it to whoever is pouring. Two slips are forgiven. What comes out is not stable, so somebody has to run it to the old pier before it finds out.',
  place: 'Krosto Labs',
  reward: 2500,
  xp: 400,
  minutes: 16,
  crew: 2,
  start: { ...LAB, x: LAB.x - 12 },
  meet: 'Meet outside Krosto Labs, with a car each if you can',
  success: 'The bay glowed green for a minute. Krosto is delighted.',
  script: {
    stages: [
      {
        do: 'use',
        title: 'Collect the four chemicals',
        objective: 'Split up and collect the chemicals from around the city',
        noun: 'collected',
        hold: 3,
        seconds: 420,
        late: 'The reaction went cold before the chemicals came.',
        radio: say(
          'Ah, my assistants! Did we agree on that? We agree now.',
          'Four chemicals, four places, and my reaction is already warm.',
          'Do not go together. It is a big city and a small flame.',
          'The one from the airport is fuel additive. Do not sniff it.',
        ),
        places: [
          { x: -443, z: 210, radius: 3, label: 'Hospital solvent', prop: 'crate' },
          { x: 210, z: 309, radius: 3, label: 'School lab acid', prop: 'crate' },
          { x: -1066, z: -262, radius: 3, label: 'Fuel additive', prop: 'crate' },
          { x: 68, z: -311, radius: 3, label: 'Seized powder', prop: 'case' },
        ],
      },
      {
        do: 'gather',
        title: 'Bring them to the lab',
        objective: 'Bring everything back to Krosto Labs',
        onFoot: true,
        seconds: 240,
        late: 'The reaction went cold on the bench.',
        radio: say('Wonderful! Now bring them here. Gently over the bumps.'),
        places: [{ x: 321, z: -168, radius: 9, label: 'Krosto Labs' }],
      },
      {
        do: 'use',
        title: 'Mix them in the right order',
        objective: 'Pour the flasks in the right order. One of you can read the notes',
        noun: 'poured',
        order: 'secret',
        hold: 2.5,
        mistakes: 2,
        wrong: { who: 'KROSTO', text: 'No, no! That one is not next! Begin again, quickly!' },
        seconds: 150,
        late: 'The mixture boiled over. The ceiling will need paint.',
        tell: { text: "Krosto's notes say: {answer}" },
        radio: say(
          'One at a time, in the order in my notes.',
          'My handwriting? One of you will manage. Read it out loud.',
          'If it hums, that is good. If it whistles, that is less good.',
        ),
        places: [
          { x: 316, z: -168.5, radius: 1.1, label: 'Red', prop: 'flask' },
          { x: 319, z: -168.5, radius: 1.1, label: 'Blue', prop: 'flask' },
          { x: 322, z: -168.5, radius: 1.1, label: 'Green', prop: 'flask' },
          { x: 325, z: -168.5, radius: 1.1, label: 'Amber', prop: 'flask' },
        ],
      },
      {
        do: 'carry',
        title: 'Run it to the old pier',
        objective: 'It is not stable. Take it to the old pier and throw it in the sea',
        from: { x: 321, z: -158 },
        place: { x: -575, z: -545, radius: 14, label: 'The old pier' },
        what: 'the mixture',
        seconds: 170,
        late: 'It went off. Krosto has written down the time.',
        radio: say(
          'It is whistling. Why is it whistling?',
          'Take it to the old pier, please, and throw it far.',
          'You have a little under three minutes. I am nearly sure.',
        ),
      },
    ],
  },
};

const V = 0; // Facing north; they turn to whoever they see.
/** Where the company's men come into Pine Hollow from. */
const RAIDERS: readonly Spot[] = [
  { x: 1032, z: -945, angle: V, from: { x: 1010, z: -1000 } },
  { x: 1068, z: -900, angle: V, from: { x: 1112, z: -900 } },
  { x: 1050, z: -885, angle: V, from: { x: 1050, z: -850 } },
  { x: 1028, z: -912, angle: V, from: { x: 1020, z: -870 } },
  { x: 1068, z: -948, angle: V, from: { x: 1090, z: -960 }, gun: SMG },
  { x: 1034, z: -890, angle: V, from: { x: 1070, z: -840 }, gun: SMG },
];
const raid = (base: number, gun?: number): Squad => ({
  kind: GUNMAN_MERC,
  alerted: true,
  spots: RAIDERS.map((spot) => (gun ? { ...spot, gun } : spot)),
  count: { base, each: 1 },
});

export const ANTIDOTE: ScriptedMission = {
  id: 'antidote',
  title: 'The Antidote',
  tagline: 'He spilled something in Pine Hollow. Now it has to be put right.',
  description:
    "One of Dr. Krosto's experiments got into the ground at Pine Hollow, and the creatures there have never been worse. His machine can brew the cure in the village itself, if somebody stands beside it. The Vantor Chemical Company would like to own both the machine and the mistake, and has sent armed men to fetch them. Hold them off until the tanks are full, then load the helicopter and spray the village from the air.",
  place: 'Krosto Labs',
  reward: 3000,
  xp: 500,
  minutes: 20,
  crew: 2,
  start: LAB,
  meet: 'Meet outside Krosto Labs, armed, with a car',
  success: 'Pine Hollow smells of mint, and nobody is asking why.',
  script: {
    walls: VILLAGE_WALLS,
    stages: [
      {
        do: 'gather',
        title: 'Drive to Pine Hollow',
        objective: "Get to Krosto's machine in Pine Hollow",
        seconds: 420,
        late: 'The spill reached the river before you did.',
        radio: say(
          'I want to begin by saying it was a very small bottle.',
          'It fell in Pine Hollow. The creatures drank it. They liked it.',
          'My machine is in the village already. It only needs company.',
          'Bring guns. Not for the machine.',
        ),
        places: [{ x: 1050, z: -927, radius: 14, label: "Krosto's machine", prop: 'machine' }],
      },
      {
        do: 'use',
        title: 'Start the machine',
        objective: 'Open both valves within a few seconds of each other',
        noun: 'open',
        order: 'together',
        window: 6,
        hold: 2,
        wrong: { who: 'KROSTO', text: 'Too slow, the pressure fell! Both valves, together!' },
        radio: say('Two valves, one on each side. Together, or it sulks.'),
        places: [
          { x: 1041, z: -927, radius: 2, label: 'West valve', prop: 'panel' },
          { x: 1059, z: -927, radius: 2, label: 'East valve', prop: 'panel' },
        ],
      },
      {
        do: 'defend',
        title: 'Hold off Vantor Chemical',
        objective: 'Stay by the machine and keep the Vantor men off it',
        place: { x: 1050, z: -927, radius: 14, label: "Krosto's machine", prop: 'machine' },
        work: 100,
        what: 'Brewing',
        radio: say(
          'It is brewing! Please do not lean on it.',
          'Trucks on the road. That is Vantor Chemical. They want my machine.',
          'I turned down their offer. It was a very rude offer.',
          'Half full! Creatures on one side, lawyers with rifles on the other.',
          'Nearly there. Do not let it get lonely.',
        ),
        waves: [raid(1), raid(1, SMG), raid(2), raid(2, RIFLE)],
      },
      {
        do: 'board',
        title: 'Load the helicopter',
        objective: 'The tanks are full. Get everyone into the helicopter',
        vehicle: 'heli',
        vehicles: [
          { key: 'heli', kind: 'helicopter', color: 0x2f8f5b, x: 1090, y: 39, z: -860, angle: 0 },
        ],
        seconds: 150,
        late: 'The cure went flat in its tanks.',
        radio: say('Full! There is a helicopter at the edge of the village. It is borrowed.'),
      },
      {
        do: 'fly',
        title: 'Spray the village',
        objective: 'Fly low through the gates and spray every corner of the village',
        vehicle: 'heli',
        seconds: 200,
        late: 'The cure went flat before it was all down.',
        radio: say(
          'Low and steady, through the gates. It must fall on their heads.',
          'It is harmless to people. Some people. Keep your mouths closed.',
          'Look at them! They are sneezing! That is the science working!',
        ),
        gates: [
          { x: 1130, z: -800, y: 72, radius: 20 },
          { x: 1000, z: -790, y: 72, radius: 20 },
          { x: 950, z: -900, y: 72, radius: 20 },
          { x: 1010, z: -1000, y: 72, radius: 20 },
          { x: 1130, z: -980, y: 72, radius: 20 },
          { x: 1050, z: -900, y: 72, radius: 20 },
        ],
      },
      {
        do: 'park',
        title: 'Set the helicopter down',
        objective: 'Land back at the edge of the village',
        vehicle: 'heli',
        alone: true,
        place: { x: 1090, z: -860, radius: 16, label: 'Landing spot' },
        radio: say('Beautiful. Now put it back where I found it.'),
      },
    ],
  },
};

const HANGAR = { x: -1110, z: 474 };
const king = (x: number, z: number, gun?: number): Spot => ({
  x,
  z,
  angle: Math.PI / 2,
  ...(gun && { gun }),
});

export const PROFESSOR: ScriptedMission = {
  id: 'professor',
  title: 'Professor Down',
  tagline: 'The Purple Kings have the doctor. He is giving them notes.',
  description:
    'The Purple Kings want something only Dr. Krosto can cook, so they took him. His pocket radio still works, and he will not stop talking on it. Listen to the recording he left, search the airport for where they are holding him, and get into the hangar. Then bring him home: he walks with whoever fetched him, sits in your car, and everything that hits you hits him. The Kings will want him back.',
  place: 'Krosto Labs',
  reward: 3500,
  xp: 550,
  minutes: 20,
  crew: 2,
  start: { ...LAB, x: LAB.x + 12 },
  meet: 'Meet outside Krosto Labs, armed, with a car',
  success: 'Krosto is home, and already complaining about the bench.',
  script: {
    walls: AIRPORT_WALLS,
    stages: [
      {
        do: 'use',
        title: 'Play the recording he left',
        objective: "Play the recorder on the lab's doorstep",
        noun: 'played',
        hold: 2,
        places: [{ x: 325, z: -155, radius: 2.5, label: 'Play the recording', prop: 'recorder' }],
      },
      {
        do: 'use',
        title: 'Search the airport for him',
        objective: 'Search the airport: split up and find where they took him',
        noun: 'searched',
        hold: 2.5,
        seconds: 420,
        late: 'They moved him before you worked it out.',
        radio: say(
          'If you hear this, I have been kidnapped. Purple coats. Poor manners.',
          'I hear engines, big ones, and a voice announcing a gate.',
          'So: the airport! I solved it myself, in a sack.',
          'They left things lying about. Look for my things.',
        ),
        places: [
          { x: -1060, z: -268, radius: 3, label: 'Search the fuel depot', prop: 'crate' },
          { x: -1058, z: 30, radius: 3, label: 'Search the terminal', prop: 'case' },
          { x: -1126, z: 384, radius: 3, label: 'Search the first hangar', prop: 'papers' },
        ],
      },
      {
        do: 'clear',
        title: 'Take the south hangar',
        objective: 'He is in the south hangar. Take out the Kings holding him',
        place: { ...HANGAR, radius: 45, label: 'South hangar' },
        radio: say(
          'I hear you! I am in the last hangar, the one that smells of paint.',
          'There are several of them. I have been marking their chemistry.',
          'The tall one got a D.',
        ),
        squads: [
          {
            kind: GUNMAN_KING,
            spots: [
              king(-1142, 462),
              king(-1118, 458),
              king(-1118, 490, SMG),
              king(-1142, 486),
              king(-1096, 466, SMG),
              king(-1126, 474),
              king(-1096, 490),
              king(-1134, 450, RIFLE),
            ],
            count: { base: 2, each: 1.5 },
          },
        ],
      },
      {
        do: 'carry',
        title: 'Bring Dr. Krosto home',
        objective: 'Bring Dr. Krosto home to his lab, alive',
        from: { x: -1102, z: 482 },
        place: { ...LAB, radius: 12, label: 'Krosto Labs' },
        what: 'Dr. Krosto',
        guest: true,
        seconds: 420,
        late: 'More Kings came than you could hold off.',
        radio: say(
          'You came! I had a speech ready. It is in the other coat.',
          'More of them at the gate, I think. I can hear purple.',
          'Please drive as if I were a full beaker.',
          'If we pass the pizzeria, I would not object.',
        ),
        squads: [
          {
            kind: GUNMAN_KING,
            alerted: true,
            spots: [
              { ...king(-1150, 440), from: { x: -1180, z: 420 } },
              { ...king(-1150, 500), from: { x: -1180, z: 520 } },
              { ...king(-1154, 470, SMG), from: { x: -1190, z: 470 } },
              { ...king(-1160, 455), from: { x: -1200, z: 440 } },
            ],
            count: { base: 0, each: 1 },
          },
        ],
      },
    ],
  },
};
