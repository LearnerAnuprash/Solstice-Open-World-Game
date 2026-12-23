// Four missions flown from Bay City: stolen, smuggled, searched for and jumped out of.
import { GUNMAN_AGENT, GUNMAN_MERC } from '../../shared/npcs.ts';
import type { Line, Place } from '../stages.ts';
import type { Spot } from '../gunmen.ts';
import type { ScriptedMission } from './index.ts';
import { AIRPORT_WALLS, GROUND } from './airfield.ts';

const RIFLE = 2,
  SMG = 4;
const WEST = Math.PI / 2;
const lines =
  (who: string) =>
  (...said: string[]): Line[] =>
    said.map((text) => ({ who, text }));
const gate = (x: number, z: number, y: number, radius: number): Place => ({ x, z, y, radius });
/** The dry flats south of Sundust: long and level enough to land on. */
const STRIP: Place = { x: 1980, z: 1800, radius: 60, label: 'Desert strip' };

const marlow = lines('MARLOW');
export const WHEELS: ScriptedMission = {
  id: 'wheels',
  title: 'Wheels Up',
  tagline: 'A plane, a full hold and nobody watching the runway. Almost nobody.',
  description:
    'A twin-engined Courier is standing by the cargo yard with its hold full and its owners at lunch, all but the ones with rifles. Clear them off, then see to the fuel and the chocks at the same moment, before the tower asks why. Everyone aboard, down the taxiway and off the south end of the runway. A buyer is waiting at a strip in the desert, and he would like it in one piece.',
  place: 'Bay City International',
  reward: 3000,
  xp: 450,
  minutes: 16,
  crew: 2,
  start: { x: -1004, z: -164 },
  meet: "Meet on the airport's front road, armed",
  success: 'The buyer walked round it twice and paid in full.',
  pot: true,
  script: {
    walls: AIRPORT_WALLS,
    stages: [
      {
        do: 'clear',
        title: 'Clear the guards off the plane',
        objective: 'Take out the men guarding the plane by the cargo yard',
        place: { x: -1160, z: -240, radius: 40, label: 'The plane' },
        radio: marlow(
          'See the Courier by the cargo yard? In an hour it belongs to a friend of mine.',
          'The men beside it have not been told. Break it to them.',
        ),
        vehicles: [
          {
            key: 'plane',
            kind: 'plane',
            color: 0xd9dde0,
            x: -1160,
            y: GROUND,
            z: -240,
            angle: WEST,
          },
        ],
        squads: [
          {
            kind: GUNMAN_MERC,
            spots: [
              { x: -1142, z: -226, angle: -WEST },
              { x: -1142, z: -254, angle: -WEST, gun: SMG },
              { x: -1174, z: -222, angle: 0 },
              { x: -1172, z: -260, angle: Math.PI },
              { x: -1130, z: -240, angle: -WEST, gun: RIFLE },
              { x: -1184, z: -240, angle: WEST },
              { x: -1126, z: -262, angle: -WEST },
            ],
            count: { base: 2, each: 1 },
          },
        ],
      },
      {
        do: 'use',
        title: 'Fuel and chocks, at the same time',
        objective: 'One on the fuel, one on the wheel chocks, together',
        noun: 'done',
        order: 'together',
        window: 6,
        hold: 4,
        wrong: { who: 'MARLOW', text: 'The tower noticed. Leave it a second, then both together.' },
        seconds: 180,
        late: 'The owners came back from lunch.',
        radio: marlow(
          'Fuel on one side, chocks on the other. Do them together.',
          'One without the other and the tower will ask questions.',
        ),
        places: [
          { x: -1144, z: -236, radius: 2.5, label: 'Pump the fuel', prop: 'panel' },
          { x: -1172, z: -248, radius: 2.5, label: 'Pull the chocks', prop: 'crate' },
        ],
      },
      {
        do: 'board',
        title: 'Everyone aboard',
        objective: 'Get everyone into the plane',
        vehicle: 'plane',
        seconds: 90,
        late: 'The runway was closed before you were aboard.',
        radio: marlow('That is all of it. In you get. One of you can fly, I hope?'),
      },
      {
        do: 'fly',
        title: 'Take off and follow the coast',
        objective: 'Take off to the south and fly through the gates',
        vehicle: 'plane',
        together: true,
        alarm: 3,
        radio: marlow(
          'Down the taxiway, turn at the north end, and give it everything.',
          'Pull up when it wants to. Not before.',
          'They have called the police. The police do not have a plane.',
        ),
        gates: [
          gate(-1290, 760, 60, 26),
          gate(-1000, 1350, 105, 26),
          gate(-400, 1760, 120, 26),
          gate(600, 1800, 110, 26),
          gate(1300, 1800, 80, 26),
        ],
      },
      {
        do: 'park',
        title: 'Land at the desert strip',
        objective: 'Wheels down: land at the desert strip and stop',
        vehicle: 'plane',
        place: STRIP,
        radio: marlow(
          'Flat ground, straight ahead. Throttle back, nose level, wheels down.',
          'If it bends, the price bends with it.',
        ),
      },
    ],
  },
};

const wren = lines('WREN');
/** Low along the southern shore and the flats; the way home is the same the other way round. */
const LOW: readonly Place[] = [
  gate(-1290, 760, 36, 18),
  gate(-1000, 1300, 40, 18),
  gate(-400, 1780, 50, 18),
  gate(200, 1800, 38, 18),
  gate(700, 1800, 46, 18),
  gate(1050, 1800, 54, 18),
  gate(1500, 1800, 40, 18),
];
export const RADAR: ScriptedMission = {
  id: 'radar',
  title: 'Under the Radar',
  tagline: 'Out to the desert and back, and never higher than a tall tree.',
  description:
    'Three crates are waiting at a strip in the desert, and the coast guard would love to see who comes for them. Their radar sees everything above 60 meters, so you will not be. One flies, the rest watch the height and call the gates. Somebody else knows about the crates too. Load them under fire, then bring the plane home the same way, just as low and rather heavier.',
  place: 'Bay City International',
  reward: 3500,
  xp: 550,
  minutes: 20,
  crew: 2,
  start: { x: -1004, z: 200 },
  meet: "Meet on the airport's front road, armed",
  success: 'Nothing was seen, so nothing happened.',
  script: {
    walls: AIRPORT_WALLS,
    stages: [
      {
        do: 'board',
        title: 'Board the plane',
        objective: 'Get everyone into the plane on the apron',
        vehicle: 'plane',
        vehicles: [
          {
            key: 'plane',
            kind: 'plane',
            color: 0x2c3a35,
            x: -1180,
            y: GROUND,
            z: -150,
            angle: WEST,
          },
        ],
        seconds: 180,
        late: 'The radar crew came back on shift.',
        radio: wren(
          'The green Courier, middle of the apron. Papers are in order. Nearly.',
          'One flies. The others look at the height and shout.',
        ),
      },
      {
        do: 'fly',
        title: 'Fly out below the radar',
        objective: 'Stay under 60 m, through the gates, to the desert',
        vehicle: 'plane',
        together: true,
        radar: { y: 60, grace: 5 },
        radio: wren(
          'Off the south end and stay low. Sixty meters and they have you.',
          'A few seconds too high is a gull. Any longer is you.',
          'The land comes up after the coast. Climb with it, not over it.',
        ),
        gates: LOW,
      },
      {
        do: 'park',
        title: 'Land at the desert strip',
        objective: 'Land at the desert strip and stop',
        vehicle: 'plane',
        place: STRIP,
        radio: wren('There. The crates are by the strip. Keep the engines warm.'),
      },
      {
        do: 'use',
        title: 'Load the crates',
        objective: 'Load the three crates, and mind who else wants them',
        noun: 'loaded',
        hold: 5,
        seconds: 200,
        late: 'The coast guard sent a patrol to look at the strip.',
        radio: wren(
          'Load up. Wait. Dust on the road. Did you tell anyone?',
          'I did not tell anyone. Somebody told someone.',
        ),
        places: [
          { x: 1980, z: 1764, radius: 2.5, label: 'Load the crate', prop: 'crate' },
          { x: 2000, z: 1764, radius: 2.5, label: 'Load the crate', prop: 'crate' },
          { x: 2020, z: 1764, radius: 2.5, label: 'Load the crate', prop: 'crate' },
        ],
        squads: [
          {
            kind: GUNMAN_MERC,
            alerted: true,
            spots: [
              { x: 1975, z: 1745, angle: Math.PI, from: { x: 1960, z: 1705 } },
              { x: 2005, z: 1742, angle: Math.PI, from: { x: 2000, z: 1700 } },
              { x: 2030, z: 1748, angle: Math.PI, from: { x: 2050, z: 1705 }, gun: SMG },
              { x: 1990, z: 1738, angle: Math.PI, from: { x: 1980, z: 1698 }, gun: RIFLE },
              { x: 2018, z: 1740, angle: Math.PI, from: { x: 2030, z: 1698 } },
              { x: 1962, z: 1750, angle: Math.PI, from: { x: 1940, z: 1710 } },
            ],
            count: { base: 1, each: 1 },
          },
        ],
      },
      {
        do: 'board',
        title: 'Back into the plane',
        objective: 'Everyone back into the plane',
        vehicle: 'plane',
        radio: wren('That is all three. Go, go, before they find a second truck.'),
      },
      {
        do: 'fly',
        title: 'Fly home below the radar',
        objective: 'Home the same way, and still under 60 m',
        vehicle: 'plane',
        together: true,
        radar: { y: 60, grace: 5 },
        radio: wren(
          'Same way home. She is heavier now, so think ahead.',
          'If anyone asks, you were never as high as this conversation.',
        ),
        gates: [...LOW].reverse(),
      },
      {
        do: 'park',
        title: 'Land at Bay City International',
        objective: 'Land on the runway and stop',
        vehicle: 'plane',
        place: { x: -1290, z: 200, radius: 90, label: 'Runway 18/36' },
        radio: wren('Runway ahead. Land like people with nothing in the back.'),
      },
    ],
  },
};

const ada = lines('ADA');
const HOLLOW: Place = { x: 1090, z: -860, radius: 16, label: 'Pine Hollow' };
const WRECK = { x: 1080, z: -2800 };
const UP: readonly Place[] = [
  gate(1100, -1300, 135, 24),
  gate(1100, -1800, 205, 24),
  gate(1100, -2250, 235, 24),
  gate(1100, -2600, 275, 24),
];
const climber = (x: number, z: number, gun?: number): Spot => ({
  x,
  z,
  angle: 0,
  from: { x: WRECK.x + (x - WRECK.x) * 3, z: WRECK.z + (z - WRECK.z) * 3 },
  ...(gun && { gun }),
});
export const BLACK_BOX: ScriptedMission = {
  id: 'blackbox',
  title: 'Black Box',
  tagline: 'A plane went down in the Kestrel Peaks. You are not the first to look.',
  description:
    "A courier plane is lying in the snow high in the Kestrel Peaks, and whoever finds its recorder first decides what happened. Fly up through the passes and set down beside it. Hired men are already picking it over. See them off, search the wreck, and hold the ground while the recorder's data is copied, because more are climbing up. Then get off the mountain with it.",
  place: 'Pine Hollow',
  reward: 3500,
  xp: 550,
  minutes: 20,
  crew: 2,
  start: { x: 1114, z: -908 },
  meet: 'Meet in Pine Hollow, armed',
  success: 'The recorder says what really happened. Somebody will pay for that too.',
  script: {
    scenery: [{ ...WRECK, radius: 1, prop: 'wreck' }],
    stages: [
      {
        do: 'board',
        title: 'Board the helicopter',
        objective: 'Get everyone into the helicopter in Pine Hollow',
        vehicle: 'heli',
        vehicles: [
          { key: 'heli', kind: 'helicopter', color: 0xd8862f, x: 1090, y: 39, z: -860, angle: 0 },
        ],
        seconds: 180,
        late: 'The weather closed the mountain.',
        radio: ada(
          'Mountain rescue has stood down. Somebody paid them to.',
          'So it is you. Orange helicopter, edge of the village.',
        ),
      },
      {
        do: 'fly',
        title: 'Fly up into the Kestrel Peaks',
        objective: 'Fly up through the passes to the crash',
        vehicle: 'heli',
        together: true,
        seconds: 200,
        late: 'The others were gone with it before you got there.',
        radio: ada(
          'Due north, and keep climbing. The ground climbs as well.',
          'I have a second signal up there. You have company.',
        ),
        gates: UP,
      },
      {
        do: 'park',
        title: 'Set down by the wreck',
        objective: 'Land on the snow below the wreck',
        vehicle: 'heli',
        place: { x: 1100, z: -2735, radius: 22, label: 'Landing spot' },
        radio: ada('There is the tail. Put down short of it, on the flat.'),
      },
      {
        do: 'clear',
        title: 'See off the men at the wreck',
        objective: 'Take out the mercenaries searching the wreck',
        place: { ...WRECK, radius: 40, label: 'The wreck' },
        radio: ada('Armed, and not from any airline. They will not share.'),
        squads: [
          {
            kind: GUNMAN_MERC,
            spots: [
              { x: 1062, z: -2792, angle: Math.PI },
              { x: 1098, z: -2794, angle: Math.PI },
              { x: 1080, z: -2784, angle: Math.PI, gun: SMG },
              { x: 1106, z: -2812, angle: Math.PI, gun: RIFLE },
              { x: 1056, z: -2814, angle: Math.PI },
              { x: 1088, z: -2822, angle: Math.PI, gun: RIFLE },
            ],
            count: { base: 1, each: 1 },
          },
        ],
      },
      {
        do: 'use',
        title: 'Search the wreck',
        objective: 'Search the cockpit, the hold and the tail',
        noun: 'searched',
        hold: 4,
        radio: ada(
          'The recorder will be orange. They call it black to be difficult.',
          'It could be anywhere along her. Take a piece each.',
        ),
        places: [
          { x: 1068, z: -2800, radius: 2.5, label: 'Search the cockpit', prop: 'case' },
          { x: 1080, z: -2793, radius: 2.5, label: 'Search the hold', prop: 'crate' },
          { x: 1095, z: -2804, radius: 2.5, label: 'Search the tail', prop: 'recorder' },
        ],
      },
      {
        do: 'defend',
        title: 'Hold the wreck while the data copies',
        objective: 'Stay with the recorder until its data is copied',
        place: { x: 1095, z: -2804, radius: 12, label: 'The recorder', prop: 'recorder' },
        work: 75,
        what: 'The recorder',
        radio: ada(
          'Got it. I am copying it from here. Do not move it.',
          'More of them, coming up on foot from below.',
          'Half way. It is a very long flight to listen to.',
        ),
        waves: [
          { kind: GUNMAN_MERC, spots: [climber(1066, -2788), climber(1110, -2790)] },
          { kind: GUNMAN_MERC, spots: [climber(1112, -2818, SMG), climber(1080, -2822)] },
          {
            kind: GUNMAN_MERC,
            spots: [
              climber(1062, -2810),
              climber(1104, -2784, RIFLE),
              climber(1114, -2806),
              climber(1070, -2784, SMG),
            ],
            count: { base: 0, each: 1 },
          },
        ],
      },
      {
        do: 'board',
        title: 'Back to the helicopter',
        objective: 'Everyone back into the helicopter',
        vehicle: 'heli',
        radio: ada('That is everything. Off that mountain, now.'),
      },
      {
        do: 'fly',
        title: 'Down off the mountain',
        objective: 'Fly back down through the passes',
        vehicle: 'heli',
        together: true,
        radio: ada('I have heard the tape. It was not the weather.'),
        gates: [...UP].reverse(),
      },
      {
        do: 'park',
        title: 'Land in Pine Hollow',
        objective: 'Land back in Pine Hollow',
        vehicle: 'heli',
        place: HOLLOW,
      },
    ],
  },
};

const juno = lines('JUNO');
const ROOF = 114;
const guard = (x: number, z: number, gun?: number): Spot => ({
  x,
  z,
  y: ROOF,
  angle: 0,
  still: true,
  ...(gun && { gun }),
});
export const SKYFALL: ScriptedMission = {
  id: 'skyfall',
  title: 'Skyfall',
  tagline: 'The front desk is locked. The roof is not. Mind the first step.',
  description:
    'The tallest tower downtown keeps its files on the top floor and its guards on all the others. So start at the top: climb to 300 meters over the city, all jump, and steer your parachutes down onto the roof. Open the server hatches in an order only one of you is told, hold off whoever comes up to see, take the files, and leave the way the rain does: over the edge. The beach is just in reach.',
  place: 'Bay City International',
  reward: 4000,
  xp: 600,
  minutes: 16,
  crew: 2,
  start: { x: -1004, z: 260 },
  meet: "Meet on the airport's front road, armed",
  success: 'The files are out, and the front desk never saw a soul.',
  pot: true,
  script: {
    // The stair hut in the middle of the roof.
    walls: [[-248, -230, -328.3, -313.7]],
    stages: [
      {
        do: 'board',
        title: 'Board the jump plane',
        objective: 'Get everyone into the plane on the apron',
        vehicle: 'plane',
        vehicles: [
          {
            key: 'plane',
            kind: 'plane',
            color: 0x1d2230,
            x: -1170,
            y: GROUND,
            z: -30,
            angle: WEST,
          },
        ],
        seconds: 180,
        late: 'The night shift went up to the roof.',
        radio: juno(
          'Fifty floors of guards. So we will not be using the floors.',
          'Dark blue plane, on the apron. Parachutes are under the seats.',
        ),
      },
      {
        do: 'fly',
        title: 'Climb to 300 m over downtown',
        objective: 'Climb through the gates to 300 m over the tower',
        vehicle: 'plane',
        together: true,
        radio: juno(
          'Out over the bay first, and use all of it to climb.',
          'The last gate is right over the roof. Do not brake. Jump.',
          'E twice to jump, Space to open. In that order, please.',
        ),
        gates: [
          gate(-1290, -760, 70, 28),
          gate(-1000, -1300, 150, 28),
          gate(-500, -1250, 230, 28),
          gate(-239, -500, 300, 32),
        ],
      },
      {
        do: 'gather',
        title: 'Jump, and land on the roof',
        objective: "Jump! Land on the tower's roof, all of you",
        onFoot: true,
        seconds: 110,
        late: 'Somebody below looked up.',
        radio: juno(
          'Go, go! Slow down with S before you touch.',
          'The big roof with the masts. If you miss it, you will know.',
        ),
        places: [{ x: -239, z: -310, y: ROOF, radius: 24, label: "The tower's roof" }],
      },
      {
        do: 'use',
        title: 'Open the server hatches in order',
        objective: 'Open the hatches in the right order. One of you has it',
        noun: 'open',
        order: 'secret',
        hold: 3,
        mistakes: 2,
        wrong: { who: 'JUNO', text: 'Wrong hatch! It has locked them all again. From the top.' },
        tell: { text: 'The hatches open in this order: {answer}' },
        radio: juno('Three hatches. The order went to one of you. Say it out loud.'),
        places: [
          { x: -246, z: -330.5, y: ROOF, radius: 1.8, label: 'West hatch', prop: 'panel' },
          { x: -238.5, z: -330.5, y: ROOF, radius: 1.8, label: 'Middle hatch', prop: 'panel' },
          { x: -231, z: -330.5, y: ROOF, radius: 1.8, label: 'East hatch', prop: 'panel' },
        ],
      },
      {
        do: 'clear',
        title: 'Hold the roof',
        objective: 'The guards are on the roof. Take them out',
        place: { x: -239, z: -310, y: ROOF, radius: 24, label: "The tower's roof" },
        radio: juno('That tripped something. They are on the stairs. They are on the roof!'),
        squads: [
          {
            kind: GUNMAN_AGENT,
            alerted: true,
            spots: [
              guard(-238.5, -310.5),
              guard(-246, -310.5, SMG),
              guard(-231, -310.5),
              guard(-251, -320.5),
              guard(-228.5, -313, SMG),
              guard(-251, -313, RIFLE),
            ],
            count: { base: 1, each: 1 },
          },
        ],
      },
      {
        do: 'use',
        title: 'Take the files',
        objective: 'Take the files',
        noun: 'taken',
        hold: 3,
        places: [
          { x: -228.5, z: -323, y: ROOF, radius: 2, label: 'Take the files', prop: 'papers' },
        ],
      },
      {
        do: 'lose',
        title: 'Off the roof, and away',
        objective: 'Jump, get clear of the police and meet on the beach',
        alarm: 3,
        place: { x: -590, z: -250, radius: 22, label: 'The beach' },
        radio: juno(
          'You have them! Now off the west side and open early.',
          'The beach is just in reach. The police are not on it yet.',
        ),
      },
    ],
  },
};
