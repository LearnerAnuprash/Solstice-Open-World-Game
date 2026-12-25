// How each crew mission is given out: who meets the crew at the marker, what they say, how
// it is filmed and what they do with their hands. The server times the scene from this and
// every member's game plays it from the same clock.
import { fairAt } from './fair.ts';
import { RING } from './duel.ts';
import { BRIDGE } from './race.ts';
import { RECORDINGS } from './recordings.ts';

/**
 * Where the camera is: over the whole circle, on whoever is talking (from the chest up, or
 * close), over the crew's shoulders, along the crew's faces, or at the place they talk about.
 */
export type Shot = 'wide' | 'speaker' | 'close' | 'shoulder' | 'crew' | 'place';
/** What the speaker does with their hands. */
export type Gesture = 'open' | 'point' | 'count' | 'heart' | 'warn' | 'shrug';
export interface BriefLine {
  text: string;
  shot: Shot;
  act: Gesture;
}
export interface Briefing {
  /** Who gives it: a voice in the recordings and a look in `Cast`. */
  who: string;
  /** What `place` shots show, from how far off (m) and how high over it. */
  place: { x: number; z: number; far: number; up: number };
  /** What stands there: the mission only brings its own once it has begun. */
  prop?: { kind: string; color: number; angle: number };
  lines: readonly BriefLine[];
}
const line = (shot: Shot, act: Gesture, text: string): BriefLine => ({ shot, act, text });

export const BRIEFINGS: Readonly<Record<string, Briefing>> = {
  getaway: {
    who: 'ROOK',
    place: { x: -210, z: -177, far: 34, up: 9 },
    lines: [
      line(
        'place',
        'point',
        'Solstice Bank. One vault, one door, and a lock that takes half a minute to drill.',
      ),
      line(
        'speaker',
        'count',
        'One of you holds the drill. The rest of you keep the guards off them.',
      ),
      line(
        'crew',
        'open',
        'Clear all six stacks, then everybody into one car. Nobody gets left on the pavement.',
      ),
      line(
        'close',
        'warn',
        "Lose the police at the old pier. If one of you dies, nobody gets paid. So don't.",
      ),
    ],
  },
  armored: {
    who: 'HARLAN',
    place: { x: 680, z: 1250, far: 55, up: 16 },
    lines: [
      line(
        'speaker',
        'point',
        'See this road? An armored truck goes round it all day, fat with gold.',
      ),
      line('shoulder', 'open', 'Get your cars beside it and lean, until it runs out of road.'),
      line('crew', 'warn', 'Crack the doors on foot, and be quick. They will call it in.'),
      line(
        'place',
        'point',
        'Then the gold goes to my barn at Golden Meadows. Keep whoever carries it alive.',
      ),
    ],
  },
  siege: {
    who: 'TOBIAS',
    place: { x: 1050, z: -900, far: 70, up: 24 },
    lines: [
      line(
        'speaker',
        'point',
        'You came. Good. Hear that, in the trees? They are coming down tonight.',
      ),
      line('crew', 'count', 'Three waves, each one worse than the last.'),
      line(
        'place',
        'open',
        'Stay inside the village. If you all walk away, there will be no village.',
      ),
      line('close', 'heart', 'I have buried enough neighbors. Stand with us.'),
    ],
  },
  turf: {
    who: 'NINA',
    place: { x: 350, z: 350, far: 38, up: 13 },
    lines: [
      line(
        'speaker',
        'heart',
        'The Purple Kings took that lot from my brother. I want it to cost them.',
      ),
      line('place', 'point', 'They are armed, and they shoot first. Take down every one of them.'),
      line('crew', 'open', 'Their stash is in the middle. Crack it, and run it to The Meridian.'),
      line('close', 'shrug', 'One carries, the rest protect. Easy. Well. Loud.'),
    ],
  },
  race: {
    who: 'KAI',
    place: { x: (BRIDGE.lip + BRIDGE.far) / 2, z: BRIDGE.z, far: 60, up: 20 },
    lines: [
      line(
        'speaker',
        'open',
        'Drivers! Out past Sundust, through the hills, and home again. First one back takes ALL of it.',
      ),
      line(
        'crew',
        'count',
        'Three ways through. The coast is long, the cave is tight, and the bridge...',
      ),
      line(
        'place',
        'point',
        "The bridge has a hole in it. Hit it at a hundred, or don't hit it at all.",
      ),
      line('close', 'shrug', 'Second place gets a wave from me. In your cars!'),
    ],
  },
  duel: {
    who: 'INES',
    place: { x: RING.x, z: RING.z, far: 20, up: 7 },
    lines: [
      line(
        'place',
        'open',
        'Welcome to the Tidewater Ring. Friends walk in. One champion walks out.',
      ),
      line('speaker', 'count', 'Matched swords. The rules change every round, so listen for them.'),
      line('crew', 'warn', 'Step over my rope for three seconds, and the round is gone.'),
      line('close', 'heart', 'No one dies on my sand. Pride is another matter.'),
    ],
  },
  volatile: {
    who: 'KROSTO',
    place: { x: 321, z: -168, far: 30, up: 10 },
    lines: [
      line('speaker', 'open', 'Ah, my assistants! Did we agree on that? We agree now.'),
      line('crew', 'count', 'Four chemicals, four places, and my reaction is already warm.'),
      line('shoulder', 'point', 'Do not go together. It is a big city and a small flame.'),
      line('close', 'warn', 'The one from the airport is fuel additive. Do not sniff it.'),
    ],
  },
  antidote: {
    who: 'KROSTO',
    place: { x: 1050, z: -927, far: 45, up: 16 },
    lines: [
      line('speaker', 'heart', 'I want to begin by saying it was a very small bottle.'),
      line('crew', 'shrug', 'It fell in Pine Hollow. The creatures drank it. They liked it.'),
      line('place', 'point', 'My machine is in the village already. It only needs company.'),
      line('close', 'warn', 'Bring guns. Not for the machine.'),
    ],
  },
  professor: {
    who: 'DES',
    place: { x: 325, z: -155, far: 9, up: 3 },
    lines: [
      line(
        'speaker',
        'heart',
        'You know the doctor? I bring him a large pepperoni every night. Tonight, nobody opened.',
      ),
      line('crew', 'open', "There's a half-eaten slice in there. Half! He would never."),
      line('place', 'point', 'He left a recorder on the doorstep. I was too scared to press play.'),
      line('close', 'shrug', 'Please find him. He still owes me for Tuesday.'),
    ],
  },
  wheels: {
    who: 'MARLOW',
    place: { x: -1160, z: -240, far: 19, up: 5 },
    prop: { kind: 'plane', color: 0xd9dde0, angle: Math.PI / 2 },
    lines: [
      line(
        'place',
        'point',
        'See the Courier by the cargo yard? In an hour it belongs to a friend of mine.',
      ),
      line('speaker', 'shrug', 'The men beside it have not been told. Break it to them.'),
      line('crew', 'open', 'Then fuel her, and fly her out to a strip in the desert.'),
    ],
  },
  radar: {
    who: 'WREN',
    place: { x: -1180, z: -150, far: 19, up: 5 },
    prop: { kind: 'plane', color: 0x2c3a35, angle: Math.PI / 2 },
    lines: [
      line(
        'place',
        'point',
        'The green Courier, middle of the apron. Papers are in order. Nearly.',
      ),
      line('speaker', 'count', 'Out to the desert and back. Three crates, and no height at all.'),
      line('crew', 'warn', 'One flies. The others look at the height and shout.'),
    ],
  },
  blackbox: {
    who: 'ADA',
    place: { x: 1100, z: -2760, far: 75, up: 30 },
    lines: [
      line('speaker', 'open', 'Mountain rescue has stood down. Somebody paid them to.'),
      line('place', 'point', 'Find the flight recorder, and bring it down before they do.'),
      line('crew', 'heart', 'So it is you. Orange helicopter, edge of the village.'),
    ],
  },
  lights: {
    who: 'MOSS',
    place: { x: -210, z: -177, far: 48, up: 22 },
    lines: [
      line(
        'speaker',
        'count',
        'The grid has three weak spots, and it can carry on without any one of them.',
      ),
      line('crew', 'open', 'So take them together. Eight seconds, first to last.'),
      line('close', 'warn', 'Get into place, then count each other down.'),
    ],
  },
  thunder: {
    who: 'BRANDT',
    place: { x: -1130, z: -240, far: 13, up: 4 },
    prop: { kind: 'panzer', color: 0x59604a, angle: -Math.PI / 2 },
    lines: [
      line('place', 'point', 'It came in by ship this morning. It is worth more than the ship.'),
      line('speaker', 'warn', 'Two radio sets. Jam one and the other calls the army.'),
      line('crew', 'open', 'So: together. Then you may be as loud as you like.'),
    ],
  },
  skyfall: {
    who: 'JUNO',
    place: { x: -239, z: -310, far: 90, up: 40 },
    lines: [
      line('place', 'point', 'Fifty floors of guards. So we will not be using the floors.'),
      line('close', 'shrug', 'We jump. Onto the roof.'),
      line('crew', 'open', 'Dark blue plane, on the apron. Parachutes are under the seats.'),
    ],
  },
  speech: {
    who: 'VEGA',
    place: { x: -1058, z: 60, far: 105, up: 26 },
    lines: [
      line('speaker', 'point', 'Black sedan, coming off Ocean Drive now. That is Voss.'),
      line('crew', 'warn', 'Hang back. His people check their mirrors.'),
      line('place', 'open', 'He will lead you to the right gate. Do not lose him.'),
    ],
  },
  hunt: {
    who: 'SABLE',
    place: { x: 1930, z: 1656, far: 48, up: 12 },
    lines: [
      line('speaker', 'open', 'Quiet, now. Everything out there heard you coming an hour ago.'),
      line(
        'crew',
        'count',
        'A bow for each of you. One gunshot, and the deer are in the next county.',
      ),
      line(
        'place',
        'point',
        'And there is a lion. Old Scar. He has taken nine goats and a farm dog.',
      ),
      line('close', 'warn', 'He will not run from you. So do not run from him.'),
    ],
  },
  pearl: {
    who: 'MEI',
    place: { ...fairAt(-45, -118), far: 34, up: 9 },
    lines: [
      line(
        'speaker',
        'open',
        'In an hour the dragon dances. It dances for its pearl, and the pearl is gone.',
      ),
      line(
        'place',
        'point',
        'It lived there, in the pearl house. Four lanterns open the door, lit in the right order.',
      ),
      line(
        'crew',
        'count',
        'One of you will hear the old poem. The rest of you, find the lanterns.',
      ),
      line('close', 'warn', 'Then find whoever took it. No fighting inside my walls, please.'),
    ],
  },
};

/** The recording of a line, if somebody has spoken it. */
export const recording = (voice: string, text: string): number | undefined =>
  RECORDINGS[voice]?.[text];
/** The name of a line's recording: the voice, and the words boiled down to eight digits. */
export function recordingFile(voice: string, text: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return `${voice.toLowerCase()}-${(hash >>> 0).toString(16).padStart(8, '0')}.mp3`;
}
/** Seconds a line takes: as recorded, or about as long as a voice needs for it. */
export const spokenFor = (voice: string, text: string) =>
  recording(voice, text) ?? 1.6 + text.length * 0.058;

/** Before the first word (the crew takes its places), between lines, and after the last (s). */
export const BRIEF_LEAD = 2.6,
  BRIEF_GAP = 0.4,
  BRIEF_TAIL = 1.1;
/** When each line starts and ends, in seconds from the start of the scene, and how long it all is. */
export function timeline(briefing: Briefing) {
  let at = BRIEF_LEAD;
  const lines = briefing.lines.map((entry) => {
    const start = at,
      end = start + spokenFor(briefing.who, entry.text);
    at = end + BRIEF_GAP;
    return { ...entry, start, end };
  });
  return { lines, seconds: at - BRIEF_GAP + BRIEF_TAIL };
}
/** How near its marker a mission is given out (m): on foot, and in cars for a race. */
export const circleOf = (mission: { race?: boolean | undefined }) => (mission.race ? 14 : 6);
/** Standing in a mission's circle, give or take `slack` metres. */
export const inCircle = (
  mission: { race?: boolean | undefined; start: { x: number; z: number } },
  at: { x: number; z: number },
  slack = 0,
) => Math.hypot(at.x - mission.start.x, at.z - mission.start.z) <= circleOf(mission) + slack;
