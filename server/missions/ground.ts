// Two missions with their feet on the ground: one in the dark, one in a tank.
import { BANK_WALLS, GUNMAN_GUARD, GUNMAN_MERC } from '../../shared/npcs.ts';
import type { Line } from '../stages.ts';
import type { ScriptedMission } from './index.ts';
import { AIRPORT_WALLS, GROUND } from './airfield.ts';

const RIFLE = 2,
  SMG = 4;
const lines =
  (who: string) =>
  (...said: string[]): Line[] =>
    said.map((text) => ({ who, text }));

const moss = lines('MOSS');
export const LIGHTS_OUT: ScriptedMission = {
  id: 'lights',
  title: 'Lights Out',
  tagline: 'Three substations, eight seconds, and a bank that cannot see you.',
  description:
    'The deposit boxes at the bank are locked by electricity, and electricity has three weak spots. Split up, one to a substation, and cut them within eight seconds of each other: any slower and the grid heals itself. When the city goes black, get to the banking hall, open the boxes before the guards find their torches, and lose the police in streets with no lights on.',
  place: 'Southside',
  reward: 3500,
  xp: 500,
  minutes: 16,
  crew: 2,
  start: { x: 0, z: 414 },
  meet: 'Meet on the south side, with a car each',
  success: 'The lights came back on. The boxes were already empty.',
  pot: true,
  script: {
    walls: BANK_WALLS,
    stages: [
      {
        do: 'use',
        title: 'Cut the substations together',
        objective: 'One to each substation. Cut them all within 8 seconds',
        noun: 'cut',
        order: 'together',
        window: 8,
        hold: 3,
        scale: true,
        wrong: { who: 'MOSS', text: 'Too far apart. The grid healed. Count down, then cut.' },
        seconds: 330,
        late: 'An engineer came round to check the substations.',
        radio: moss(
          'The grid has three weak spots, and it can carry on without any one of them.',
          'So take them together. Eight seconds, first to last.',
          'Get into place, then count each other down.',
        ),
        places: [
          { x: -428, z: -420, radius: 2.5, label: 'North substation', prop: 'panel' },
          { x: 420, z: -200, radius: 2.5, label: 'East substation', prop: 'panel' },
          { x: 204, z: 303, radius: 2.5, label: 'South substation', prop: 'panel' },
        ],
      },
      {
        do: 'use',
        title: 'Empty the deposit boxes in the dark',
        objective: 'Get into the bank and empty the deposit boxes',
        noun: 'emptied',
        dark: true,
        hold: 6,
        seconds: 240,
        late: 'The power came back, and so did the locks.',
        radio: moss(
          'Look at that. A whole city, holding its breath.',
          'The bank, quick. The boxes are open and the guards are blind.',
          'Not that blind. Mind yourselves.',
        ),
        places: [
          { x: -215, z: -194, radius: 1.8, label: 'Empty the box', prop: 'case' },
          { x: -209, z: -200, radius: 1.8, label: 'Empty the box', prop: 'case' },
          { x: -203, z: -194, radius: 1.8, label: 'Empty the box', prop: 'case' },
        ],
        squads: [
          {
            kind: GUNMAN_GUARD,
            spots: [
              { x: -218, z: -188, angle: Math.PI },
              { x: -200, z: -188, angle: Math.PI },
              { x: -209, z: -203, angle: Math.PI },
              { x: -221, z: -194, angle: Math.PI },
              { x: -200, z: -194, angle: Math.PI },
            ],
            count: { base: 1, each: 1 },
          },
        ],
      },
      {
        do: 'lose',
        title: 'Lose the police in the dark',
        objective: 'Lose the police and meet at the salvage yard',
        dark: true,
        alarm: 3,
        place: { x: 490, z: -70, radius: 24, label: 'Salvage yard' },
        radio: moss(
          'Somebody found a telephone that still works. Three stars.',
          'The salvage yard, when nobody is behind you. Not before.',
        ),
      },
    ],
  },
};

const brandt = lines('BRANDT');
export const THUNDER: ScriptedMission = {
  id: 'thunder',
  title: 'Steel Thunder',
  tagline: 'Sixty tons, one careful owner. Drive it home through the city.',
  description:
    "A Hargrove Mammoth has come off a ship for the army of Corvane, and it is spending one night at the airport. Jam both of the guards' radios at once, take the guards, and climb in: one drives and one stands in the hatch, and the rest run ahead in cars to clear the road. The whole city's police will be out, and at five stars they bring a tank of their own. Get yours over the causeway, across town and into the salvage yard.",
  place: 'Bay City International',
  reward: 4500,
  xp: 700,
  minutes: 20,
  crew: 2,
  start: { x: -1004, z: -230 },
  meet: "Meet on the airport's front road, armed, with a car",
  success: 'Sixty tons of scrap, says the paperwork.',
  pot: true,
  script: {
    walls: AIRPORT_WALLS,
    stages: [
      {
        do: 'use',
        title: 'Jam both radios at once',
        objective: "Jam the guards' two radio sets at the same time",
        noun: 'jammed',
        order: 'together',
        window: 6,
        hold: 3,
        wrong: { who: 'BRANDT', text: 'One of them got a word out. Again, and together.' },
        seconds: 240,
        late: 'The convoy left early, tank and all.',
        radio: brandt(
          'It came in by ship this morning. It is worth more than the ship.',
          'Two radio sets. Jam one and the other calls the army.',
          'So: together. Then you may be as loud as you like.',
        ),
        vehicles: [
          {
            key: 'tank',
            kind: 'panzer',
            color: 0x59604a,
            x: -1130,
            y: GROUND,
            z: -240,
            angle: -Math.PI / 2,
          },
        ],
        places: [
          { x: -1094, z: -224, radius: 2.5, label: 'Jam the radio', prop: 'panel' },
          { x: -1094, z: -290, radius: 2.5, label: 'Jam the radio', prop: 'panel' },
        ],
      },
      {
        do: 'clear',
        title: 'Take out the guards',
        objective: 'Take out the guards around the tank',
        place: { x: -1130, z: -240, radius: 45, label: 'The tank' },
        radio: brandt('They have noticed the silence. Go!'),
        squads: [
          {
            kind: GUNMAN_MERC,
            alerted: true,
            spots: [
              { x: -1118, z: -226, angle: -Math.PI / 2, gun: RIFLE },
              { x: -1118, z: -254, angle: -Math.PI / 2 },
              { x: -1142, z: -226, angle: -Math.PI / 2, gun: SMG },
              { x: -1142, z: -254, angle: -Math.PI / 2, gun: RIFLE },
              { x: -1150, z: -240, angle: -Math.PI / 2 },
              { x: -1112, z: -268, angle: -Math.PI / 2, gun: RIFLE },
              { x: -1136, z: -270, angle: -Math.PI / 2, gun: SMG },
              { x: -1156, z: -262, angle: -Math.PI / 2 },
            ],
            count: { base: 2, each: 1.5 },
          },
        ],
      },
      {
        do: 'board',
        title: 'Climb into the tank',
        objective: 'One of you into the tank. The rest clear its way',
        vehicle: 'tank',
        driver: true,
        seconds: 90,
        late: 'The army came back for it.',
        radio: brandt(
          'One drives. One in the hatch. It has two seats and no radio.',
          'The rest of you, go ahead and make room.',
        ),
      },
      {
        do: 'fly',
        title: 'Drive it across the city',
        objective: 'Take the tank over the causeway and across town',
        vehicle: 'tank',
        alarm: 5,
        radio: brandt(
          'Every police car in the city is coming. You are heavier.',
          'They have a tank too. Keep moving when it takes aim.',
          'Do not stop for lights. You are the lights.',
        ),
        gates: [
          { x: -1024, z: -180, radius: 9 },
          { x: -800, z: 0, radius: 14 },
          { x: -560, z: 0, radius: 14 },
          { x: -280, z: 0, radius: 14 },
          { x: 0, z: 0, radius: 14 },
          { x: 280, z: 0, radius: 14 },
          { x: 420, z: 0, radius: 14 },
        ],
      },
      {
        do: 'park',
        title: 'Hide it in the salvage yard',
        objective: 'Put the tank in the salvage yard',
        vehicle: 'tank',
        alone: true,
        place: { x: 490, z: -60, radius: 26, label: 'Salvage yard' },
        radio: brandt('Into the yard, between the wrecks. It will look at home.'),
      },
      {
        do: 'lose',
        title: 'Lose the police',
        objective: 'Now lose the police, all of you',
        radio: brandt('Leave it there and walk away. Look like people without a tank.'),
      },
    ],
  },
};
