// The Last Speech: a shot at the president of a country that does not exist. The Republic
// of Corvane and everyone in it, Aldric Voss first of all, are made up.
import { GUNMAN_AGENT, GUNMAN_VIP } from '../../shared/npcs.ts';
import type { ScriptedMission } from './index.ts';
import { AIRPORT_WALLS, BALCONY, GROUND, TERMINAL_ROOF } from './airfield.ts';

const SNIPER = 5;
const VEGA = 'VEGA';
/** Where Voss speaks: on the apron, in sight of the tower. */
const STAGE = { x: -1160, z: 150 };
/** The coats Voss and his doubles wear, in the order the game dyes them. */
const COATS = ['red', 'blue', 'green', 'gold', 'white'];

export const LAST_SPEECH: ScriptedMission = {
  id: 'speech',
  title: 'The Last Speech',
  tagline: 'One rifle, one spotter, five men who look the same. Take the right shot.',
  description:
    "Aldric Voss, self-made president for life of the Republic of Corvane, lands in Bay City to give a speech, and his people would rather he did not come home. Tail his motorcade to the airport without being seen, collect the rifle, and clear his marksmen off the terminal's roof. Then split up: a shooter on the control tower, a spotter by the stage. Voss brings four doubles, and only the spotter is told which coat is his. Talk to each other. A wrong shot ends it, and so does his plane. The helicopter is waiting.",
  place: 'Bay City International',
  reward: 4000,
  xp: 600,
  minutes: 18,
  crew: 2,
  start: { x: -585, z: 30 },
  meet: 'Meet on Ocean Drive by the causeway, with a car',
  success: 'Voss is gone, and so are you.',
  pot: true,
  script: {
    walls: AIRPORT_WALLS,
    stages: [
      {
        do: 'tail',
        title: 'Follow the motorcade over the causeway',
        objective: "Follow Voss's car, and do not let them see you",
        radio: [
          { who: VEGA, text: 'Black sedan, coming off Ocean Drive now. That is Voss.' },
          { who: VEGA, text: 'Hang back. His people check their mirrors.' },
          { who: VEGA, text: 'He will lead you to the right gate. Do not lose him.' },
        ],
        kind: 'luxury',
        route: [
          { x: -575, z: -3 },
          { x: -1005, z: -3 },
          { x: -1013, z: 6 },
          { x: -1013, z: 152 },
          { x: -1022, z: 160 },
          { x: -1096, z: 160 },
        ],
        speed: 13,
        near: 22,
        far: 130,
      },
      {
        do: 'use',
        title: 'Collect the rifle and the schedule',
        objective: 'Collect the rifle from the cargo yard and the schedule from the terminal',
        noun: 'collected',
        hold: 2,
        seconds: 240,
        late: 'The plan went cold: Voss was gone before you were ready.',
        radio: [
          { who: VEGA, text: 'You are in. Two things are waiting for you, so split up.' },
          { who: VEGA, text: 'The rifle is in a crate in the cargo yard, at the north end.' },
          { who: VEGA, text: 'His schedule is in the departures hall. A friend left it there.' },
        ],
        places: [
          { x: -1112, z: -400, radius: 3, label: 'Take the rifle', prop: 'rifle' },
          { x: -1058, z: 30, radius: 3, label: 'Take the schedule', prop: 'papers' },
        ],
      },
      {
        do: 'clear',
        title: 'Clear the marksmen off the terminal',
        objective: "Take out Voss's marksmen on the terminal's roof, and the men below them",
        place: { x: -1086, z: 30, radius: 60 },
        lend: SNIPER,
        seconds: 240,
        late: 'Voss began without you, with every roof covered.',
        radio: [
          { who: VEGA, text: 'The schedule says he has marksmen on the terminal roof.' },
          { who: VEGA, text: 'They will see anyone on that tower. They have to go first.' },
          { who: VEGA, text: 'Keep something solid between you and them, and take turns.' },
        ],
        squads: [
          {
            kind: GUNMAN_AGENT,
            spots: [
              { x: -1076, z: -32, y: TERMINAL_ROOF, angle: Math.PI / 2, still: true, gun: SNIPER },
              { x: -1076, z: 98, y: TERMINAL_ROOF, angle: Math.PI / 2, still: true, gun: SNIPER },
              { x: -1076, z: 44, y: TERMINAL_ROOF, angle: Math.PI / 2, still: true, gun: SNIPER },
            ],
            count: { base: 1, each: 0.5 },
          },
          {
            kind: GUNMAN_AGENT,
            spots: [
              {
                x: -1088,
                z: -30,
                angle: Math.PI / 2,
                beat: [
                  { x: -1088, z: -30 },
                  { x: -1088, z: 10 },
                ],
              },
              {
                x: -1088,
                z: 96,
                angle: Math.PI / 2,
                beat: [
                  { x: -1088, z: 96 },
                  { x: -1088, z: 60 },
                ],
              },
              { x: -1100, z: 30, angle: Math.PI / 2 },
              { x: -1086, z: 118, angle: Math.PI / 2 },
            ],
            count: { base: 0, each: 1 },
          },
        ],
      },
      {
        do: 'gather',
        title: 'Shooter on the tower, spotter by the stage',
        objective:
          'One of you up the control tower (take the lift), one with the press at the stage',
        split: true,
        onFoot: true,
        hold: 2,
        seconds: 200,
        late: 'Voss gave his speech and nobody was in place.',
        radio: [
          { who: VEGA, text: 'Good. Now places, everyone.' },
          { who: VEGA, text: 'Your best shot goes up the control tower. There is a lift.' },
          { who: VEGA, text: 'The other one stands with the press, close enough to see faces.' },
          { who: VEGA, text: 'Anyone else: the helicopter by the tower, and keep it warm.' },
        ],
        vehicles: [
          {
            key: 'heli',
            kind: 'helicopter',
            color: 0x20262c,
            x: -1106,
            y: GROUND,
            z: 246,
            angle: Math.PI / 2,
          },
          {
            key: 'limo',
            kind: 'luxury',
            color: 0x0c0d10,
            x: -1176,
            y: GROUND,
            z: 172,
            angle: Math.PI / 2,
          },
        ],
        places: [
          { x: -1068.8, z: 200, y: BALCONY, radius: 16, label: 'Shooter: the tower' },
          { x: -1140, z: 172, radius: 5, label: 'Spotter: the press line' },
          { x: -1106, z: 238, radius: 9, label: 'Pilot: the helicopter' },
          { x: -1040, z: 160, radius: 9, label: 'Lookout: the gate' },
        ],
      },
      {
        do: 'shoot',
        title: 'Take the shot',
        objective: 'The spotter knows which one is Voss. The shooter has one shot',
        seconds: 120,
        late: 'Voss finished his speech and his plane took him home.',
        radio: [
          { who: VEGA, text: 'There he is. And there, and there. He has brought his doubles.' },
          { who: VEGA, text: 'Spotter, you have the color of his coat. Say it out loud.' },
          { who: VEGA, text: 'Shooter, breathe. If you hit the wrong one, it is over.' },
          { who: 'VOSS', text: 'Citizens of the world! Corvane has never been so free!' },
          { who: 'VOSS', text: 'There is no opposition, because nobody has any complaints!' },
          { who: VEGA, text: 'He is winding up. Now, or not at all.' },
        ],
        tell: {
          to: 'Spotter: the press line',
          text: 'Voss is the one in the {answer} coat. Tell your shooter',
        },
        kind: GUNMAN_VIP,
        looks: COATS,
        wrong: 'That was a double. Voss is on his plane.',
        place: { ...STAGE, radius: 9, prop: 'podium' },
        spots: COATS.map((_, i) => {
          const x = STAGE.x - 5.6 + i * 2.8;
          return {
            x,
            z: STAGE.z,
            angle: Math.PI,
            // They change places as he talks, so a place is no good to go by.
            beat: [
              { x, z: STAGE.z },
              { x: STAGE.x + 5.6 - ((i * 2) % 5) * 2.8, z: STAGE.z + 1.4 },
              { x: STAGE.x - 5.6 + ((i * 3) % 5) * 2.8, z: STAGE.z - 1.4 },
            ],
          };
        }),
        squads: [
          {
            kind: GUNMAN_AGENT,
            calm: true,
            spots: [
              { x: -1170, z: 160, angle: Math.PI },
              { x: -1149, z: 160, angle: Math.PI },
              { x: -1172, z: 141, angle: Math.PI },
              { x: -1147, z: 141, angle: Math.PI },
            ],
            count: { base: 1, each: 1 },
          },
        ],
      },
      {
        do: 'board',
        title: 'Everyone into the helicopter',
        objective: 'It is done. Get everyone into the helicopter by the tower',
        vehicle: 'heli',
        alarm: 4,
        seconds: 150,
        late: 'The airport was sealed before you got out.',
        radio: [
          { who: VEGA, text: 'That is him. Voss is down. Move!' },
          { who: VEGA, text: 'Helicopter, by the tower. One flies, the rest climb in.' },
        ],
      },
      {
        do: 'fly',
        title: 'Out over the bay',
        objective: 'Fly out through the gates, all of you aboard',
        vehicle: 'heli',
        together: true,
        radio: [
          { who: VEGA, text: 'Stay over the water. They have nothing out there.' },
          { who: VEGA, text: 'There is a field past the southern road. I left the lights on.' },
        ],
        gates: [
          { x: -900, z: 420, y: 45, radius: 24 },
          { x: -760, z: 900, y: 60, radius: 24 },
          { x: -420, z: 1420, y: 105, radius: 24 },
          { x: 0, z: 1780, y: 75, radius: 24 },
        ],
      },
      {
        do: 'park',
        title: 'Set down in the southern fields',
        objective: 'Land in the southern fields with everyone aboard',
        vehicle: 'heli',
        place: { x: 300, z: 1850, radius: 30, label: 'Landing field' },
        radio: [{ who: VEGA, text: 'Down there. Gently. And then you were never here.' }],
      },
    ],
  },
};
