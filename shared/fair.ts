/**
 * Lantern City, the walled fair south of the city: where everything stands, when each ride
 * runs, what the games pay and what a photograph is. Rides run on the world's own clock, so
 * everyone sees the same wheel at the same angle and sits in the same swinging ship.
 */
export const FAIR = Object.freeze({
  name: 'LANTERN CITY',
  /** The middle of the west side, by the lotus fountain: what everything is measured from. */
  x: -410,
  z: 740,
  /** Its walls: how far they stand from the fountain, east (+x) and south (+z). */
  west: -95,
  east: 235,
  north: -145,
  south: 90,
  /** The level ground it stands on. */
  elevation: 1.6,
  /** The great gate, on the west side, facing the coast road. */
  gate: { x: -505, z: 740, half: 7 },
});

type Spot = { readonly x: number; readonly z: number };
/** How far a place is outside the walls, m; 0 within them. */
export const fairAway = (p: Spot) =>
  Math.hypot(
    Math.max(0, FAIR.west - (p.x - FAIR.x), p.x - FAIR.x - FAIR.east),
    Math.max(0, FAIR.north - (p.z - FAIR.z), p.z - FAIR.z - FAIR.south),
  );
/** Inside the walls, or within `margin` of them. */
export const inFair = ({ x, z }: Spot, margin = 0) =>
  x - FAIR.x > FAIR.west - margin &&
  x - FAIR.x < FAIR.east + margin &&
  z - FAIR.z > FAIR.north - margin &&
  z - FAIR.z < FAIR.south + margin;

/** A place given from the fountain, east and south. */
export const fairAt = (x: number, z: number) => ({ x: FAIR.x + x, z: FAIR.z + z });

// ----- rides ---------------------------------------------------------------------------

export type RideId =
  | 'wheel'
  | 'ship'
  | 'carousel'
  | 'swing'
  | 'tower'
  | 'cups'
  | 'coaster'
  | 'slide'
  | 'wall'
  | 'dodgems'
  | 'castle'
  | 'swings';

export interface RideInfo {
  readonly id: RideId;
  readonly name: string;
  /** What it says under the name when you walk up to it. */
  readonly tag: string;
  readonly price: number;
  /** From the fountain, m. */
  readonly x: number;
  readonly z: number;
  /** Where one pays and gets on, and how near counts. */
  readonly booth: Spot;
  readonly seats: number;
  /**
   * Seconds stood still for people to get on, and seconds running. Rides without are driven
   * by whoever is on them, and one gets on at any time.
   */
  readonly load?: number;
  readonly run?: number;
  /** Where in its round it is when the clock reads 0, so that not all start together. */
  readonly offset?: number;
}

export const RIDES: readonly RideInfo[] = [
  {
    id: 'wheel',
    name: 'Moon Wheel',
    tag: 'One slow turn, 38 metres up',
    price: 10,
    x: 72,
    z: -14,
    booth: { x: 57, z: -14 },
    seats: 64,
    load: 16,
    run: 80,
    offset: 0,
  },
  {
    id: 'ship',
    name: 'Columbus',
    tag: 'The swinging treasure ship. Sit at the ends if you dare',
    price: 10,
    x: -38,
    z: -60,
    booth: { x: -38, z: -48 },
    seats: 40,
    load: 14,
    run: 46,
    offset: 20,
  },
  {
    id: 'carousel',
    name: 'Jade Carousel',
    tag: 'Painted horses under a palace roof',
    price: 6,
    x: -40,
    z: -31,
    booth: { x: -28.5, z: -31 },
    seats: 24,
    load: 12,
    run: 48,
    offset: 5,
  },
  {
    id: 'swing',
    name: 'Lantern Chairs',
    tag: 'Round and out over the crowd',
    price: 8,
    x: -2,
    z: -60,
    booth: { x: -2, z: -45 },
    seats: 24,
    load: 12,
    run: 44,
    offset: 32,
  },
  {
    id: 'tower',
    name: 'Thunder Drop',
    tag: '36 metres straight down',
    price: 12,
    x: 28,
    z: -64,
    booth: { x: 28, z: -55 },
    seats: 16,
    load: 12,
    run: 34,
    offset: 11,
  },
  {
    id: 'cups',
    name: 'Porcelain Cups',
    tag: 'Turn the wheel to spin yours',
    price: 6,
    x: 27,
    z: -34,
    booth: { x: 27, z: -23 },
    seats: 24,
    load: 12,
    run: 42,
    offset: 26,
  },
  {
    id: 'coaster',
    name: 'The Jade Dragon',
    tag: 'A dragon with two drops and a corkscrew of a turn',
    price: 15,
    x: 60,
    z: 48,
    booth: { x: 42, z: 21 },
    seats: 16,
    load: 14,
    run: 52,
    offset: 40,
  },
  {
    id: 'slide',
    name: 'Pagoda Slide',
    tag: 'Up the stairs, down on a mat',
    price: 5,
    x: -22,
    z: 62,
    booth: { x: -22, z: 54.5 },
    seats: 1,
  },
  {
    id: 'wall',
    name: 'Wall of Death',
    tag: 'A motorcycle, a wooden drum. Only speed holds you up',
    price: 15,
    x: 8,
    z: 60,
    booth: { x: 8, z: 48 },
    seats: 1,
  },
  {
    id: 'dodgems',
    name: 'Dodgem Palace',
    tag: 'Ninety seconds. Hit everybody',
    price: 8,
    x: -62,
    z: 60,
    booth: { x: -62, z: 47.5 },
    seats: 1,
  },
  {
    id: 'castle',
    name: 'Bouncy Castle',
    tag: 'Shoes off',
    price: 4,
    x: -80,
    z: -66,
    booth: { x: -80, z: -57 },
    seats: 1,
  },
  {
    id: 'swings',
    name: 'Park swings',
    tag: 'Free. Lean into it',
    price: 0,
    x: -68,
    z: -31,
    booth: { x: -68, z: -28.5 },
    seats: 1,
  },
];
export const rideById = (id: string) => RIDES.find((ride) => ride.id === id) ?? null;

export interface RideTime {
  /** Which run this is, counted since the clock began. */
  round: number;
  loading: boolean;
  /** Seconds into the loading or the run. */
  at: number;
  /** Seconds until this part ends. */
  left: number;
  /** How far through the run, 0 to 1 (0 while loading). */
  u: number;
}
/** Where a ride that keeps time is in its round, at a moment of the world's clock. */
export function rideTime({ load = 0, run = 1, offset = 0 }: RideInfo, clock: number): RideTime {
  const length = load + run,
    t = Math.max(0, clock) + offset;
  const round = Math.floor(t / length),
    at = t - round * length;
  return at < load
    ? { round, loading: true, at, left: load - at, u: 0 }
    : { round, loading: false, at: at - load, left: length - at, u: (at - load) / run };
}

// ----- food ----------------------------------------------------------------------------

export interface FoodInfo {
  readonly id: string;
  readonly name: string;
  readonly stall: string;
  readonly price: number;
  /** Bites, or sips, until it is gone, and the stamina each gives back. */
  readonly bites: number;
  readonly energy: number;
  readonly drink?: boolean;
  /** Said by the seller as it changes hands. */
  readonly line: string;
}
/** Along the south side of the avenue, from the gate to the fountain. */
export const FOODS: readonly FoodInfo[] = [
  {
    id: 'tanghulu',
    name: 'Tanghulu',
    stall: 'SUGAR HAWS',
    price: 5,
    bites: 6,
    energy: 8,
    line: 'Hawthorn in a sugar shell. It should crack like thin ice.',
  },
  {
    id: 'jianbing',
    name: 'Jianbing',
    stall: 'CREPE MASTER',
    price: 7,
    bites: 5,
    energy: 13,
    line: 'Egg, scallion, crisp in the middle. Eat it before you walk.',
  },
  {
    id: 'xiaolongbao',
    name: 'Soup dumplings',
    stall: 'DRAGON BASKET',
    price: 9,
    bites: 4,
    energy: 16,
    line: 'Bite the corner, drink the soup, then the rest. Burnt tongues are your own fault.',
  },
  {
    id: 'baozi',
    name: 'Pork bun',
    stall: 'CLOUD BUNS',
    price: 5,
    bites: 4,
    energy: 14,
    line: 'Eighteen folds. My teacher counts them.',
  },
  {
    id: 'skewers',
    name: 'Lamb skewers',
    stall: 'FIRE ALLEY',
    price: 8,
    bites: 5,
    energy: 14,
    line: 'Cumin, chilli and good charcoal. The charcoal is the secret.',
  },
  {
    id: 'noodles',
    name: 'Pulled noodles',
    stall: 'LONG LIFE NOODLES',
    price: 9,
    bites: 6,
    energy: 13,
    line: 'One dough, one noodle. Do not cut it, that is bad luck.',
  },
  {
    id: 'mooncake',
    name: 'Mooncake',
    stall: 'MOON PALACE',
    price: 6,
    bites: 3,
    energy: 17,
    line: 'Lotus paste, and a whole moon in the middle.',
  },
  {
    id: 'sugardragon',
    name: 'Sugar dragon',
    stall: 'SUGAR PAINTER',
    price: 6,
    bites: 4,
    energy: 9,
    line: 'Poured in one breath. Yours has a nice tail.',
  },
  {
    id: 'candyfloss',
    name: 'Flower floss',
    stall: 'PEONY CLOUD',
    price: 5,
    bites: 6,
    energy: 7,
    line: 'One peony, spun to order. Hold on to it, there is a breeze.',
  },
  {
    id: 'chiya',
    name: 'Milk tea chiya',
    stall: 'THE TEA HOUSE',
    price: 3,
    bites: 2,
    energy: 24,
    drink: true,
    line: 'Two good sips, that is all a cup should be.',
  },
];
export const foodById = (id: string) => FOODS.find((food) => food.id === id) ?? null;

// ----- games ---------------------------------------------------------------------------

export type GameId =
  | 'balloons'
  | 'rings'
  | 'striker'
  | 'cans'
  | 'hoops'
  | 'moles'
  | 'ducks'
  | 'fortune'
  | 'hoohey'
  | 'derby';
export interface GameInfo {
  readonly id: GameId;
  readonly name: string;
  readonly tag: string;
  /** For a go; the betting tables take a stake instead. */
  readonly price: number;
  readonly bet?: boolean;
}
/** Along the north side of the avenue, from the gate to the fountain. */
export const GAMES: readonly GameInfo[] = [
  { id: 'balloons', name: 'BALLOON SHOOT', tag: '12 corks, 30 balloons', price: 5 },
  { id: 'rings', name: 'RING TOSS', tag: '6 rings over the bottles', price: 5 },
  { id: 'cans', name: 'TIN CAN ALLEY', tag: '5 balls, 10 cans', price: 5 },
  { id: 'hoops', name: 'HOOP DREAMS', tag: '30 seconds of baskets', price: 5 },
  { id: 'striker', name: 'HIGH STRIKER', tag: 'Ring the bell', price: 5 },
  { id: 'moles', name: 'WHACK-A-MOUSE', tag: '30 seconds of cheeky mice', price: 5 },
  { id: 'ducks', name: 'HOOK A DUCK', tag: 'Every duck wins', price: 5 },
  { id: 'fortune', name: 'WHEEL OF FORTUNE', tag: 'Up to 5 times your stake', price: 0, bet: true },
  { id: 'hoohey', name: 'HOO HEY HOW', tag: 'Fish, prawn, crab: six dice', price: 0, bet: true },
  { id: 'derby', name: 'TIN HORSE DERBY', tag: 'Six horses, one winner', price: 0, bet: true },
];
export const gameById = (id: string) => GAMES.find((game) => game.id === id) ?? null;

/** Stalls stand in two rows of ten, 6 m apart, their counters facing the avenue. */
export const STALL = Object.freeze({ first: -84, step: 6, row: 12, width: 5.2, depth: 4 });
/** Where the customer stands at stall `index`: `side` −1 is the games' row, 1 the food's. */
export const stallFront = (index: number, side: 1 | -1) => ({
  x: STALL.first + index * STALL.step,
  z: side * (STALL.row - STALL.depth / 2 - 1.05),
});

/** What can be staked at the betting tables. */
export const STAKES = [10, 25, 50, 100, 200] as const;

/** The twelve parts of the wheel of fortune: how many times the stake each pays back. */
export const FORTUNE = [0, 2, 0, 1, 0, 5, 0, 1, 0, 2, 0, 0] as const;

/** The six signs of hoo hey how, as on the cloth and on every die. */
export const SIGNS = ['Fish', 'Prawn', 'Crab', 'Rooster', 'Gourd', 'Coin'] as const;
export const DICE = 6;
/**
 * What a stake on one sign pays back when `shown` of the six dice show it: nothing for none
 * or one, and from two on, the stake that many times over, besides the stake itself.
 */
export const hooPays = (shown: number) => (shown >= 2 ? shown + 1 : 0);

/** The derby's horses: how likely each is to win, and what a stake on it pays back. */
export const DERBY = [
  { name: 'Biscuit', color: 0xd8383f, chance: 0.28, pays: 3.2 },
  { name: 'Thunder Chop', color: 0x2f6fd0, chance: 0.22, pays: 4 },
  { name: 'Lady Peony', color: 0xf2b21b, chance: 0.18, pays: 5 },
  { name: 'Old Kettle', color: 0x3a9a57, chance: 0.14, pays: 6.5 },
  { name: 'Midnight Bun', color: 0x7b4bb3, chance: 0.11, pays: 8 },
  { name: 'Last Again', color: 0xe07a2c, chance: 0.07, pays: 13 },
] as const;
/** The horse that wins for a draw between 0 and 1. */
export function derbyWinner(draw: number) {
  let sum = 0;
  for (let i = 0; i < DERBY.length; i++) if (draw < (sum += DERBY[i]!.chance)) return i;
  return DERBY.length - 1;
}

/** Tickets a game of skill gives for how well it went, 0 to 1: everyone gets one. */
export const ticketsFor = (score: number) =>
  score >= 0.999 ? 12 : score >= 0.75 ? 8 : score >= 0.5 ? 5 : score >= 0.25 ? 3 : 1;

export interface PrizeInfo {
  readonly id: string;
  readonly name: string;
  readonly tickets: number;
}
/** What the prize counter gives for tickets; whoever has one carries it round. */
export const PRIZES: readonly PrizeInfo[] = [
  { id: 'pinwheel', name: 'Pinwheel', tickets: 3 },
  { id: 'balloon', name: 'Balloon', tickets: 5 },
  { id: 'flute', name: 'Bamboo flute', tickets: 8 },
  { id: 'teddy', name: 'Teddy bear', tickets: 15 },
  { id: 'panda', name: 'Giant panda', tickets: 30 },
];
export const prizeById = (id: string) => PRIZES.find((prize) => prize.id === id) ?? null;
/** What can be seen in someone's hand: food by its id, or a prize by its own. */
export const isCarried = (id: string) => !!foodById(id) || !!prizeById(id) || id === 'sparkler';

// ----- fireworks -----------------------------------------------------------------------

/** Game hours at which the big show starts; each lasts SHOW_LENGTH seconds of real time. */
export const SHOWS = [21, 22, 23, 0, 2] as const;
export const SHOW_LENGTH = 75;
/** Where they are set off, on the field east of the walls. */
export const LAUNCH = fairAt(262, -40);
export const ROCKET_PRICE = 15;
export const SPARKLER_PRICE = 5;

// ----- photographs ---------------------------------------------------------------------

/** What someone in a photograph is doing. */
export const PHOTO_POSES = ['stand', 'wave', 'peace', 'cheer', 'dance', 'talk'] as const;
export type PhotoPose = (typeof PHOTO_POSES)[number];
export interface PhotoPerson {
  x: number;
  y: number;
  z: number;
  angle: number;
  pose: PhotoPose;
  /** Which of the crowd, when it is one of the fair's own people; otherwise their look. */
  look: Record<string, string | boolean>;
  carry?: string;
}
/**
 * A photograph is kept as what was in front of the lens rather than as a picture: where the
 * camera stood, what time it was and who posed. Every game develops its own print from that,
 * so one is a few hundred bytes, and nobody can hang a picture of anything but the fair.
 */
export interface Photo {
  id: number;
  by: string;
  /** The world's clock (where the rides were) and the hour (the light). */
  clock: number;
  hour: number;
  eye: [number, number, number];
  yaw: number;
  pitch: number;
  fov: number;
  people: PhotoPerson[];
}
/** How many hang on the wall; the oldest comes down for a new one. */
export const PHOTO_WALL = 18;
export const PHOTO_PEOPLE = 4;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const between = (v: unknown, min: number, max: number): v is number =>
  finite(v) && v >= min && v <= max;
const round = (v: number, step = 100) => Math.round(v * step) / step;
const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function parsePerson(v: unknown): PhotoPerson | null {
  if (!isObj(v) || !between(v.angle, -10, 10) || !isObj(v.look)) return null;
  if (!finite(v.x) || !finite(v.z) || !inFair({ x: v.x, z: v.z }, 12)) return null;
  if (!between(v.y, FAIR.elevation - 4, FAIR.elevation + 45)) return null;
  if (!PHOTO_POSES.includes(v.pose as PhotoPose)) return null;
  const look: PhotoPerson['look'] = {};
  for (const key of ['body', 'complexion', 'hair', 'hairColor', 'outfit']) {
    const part = v.look[key];
    if (typeof part !== 'string' || !/^[a-z]{1,16}$/i.test(part)) return null;
    look[key] = part;
  }
  look.beard = v.look.beard === true;
  const person: PhotoPerson = {
    x: round(v.x),
    y: round(v.y),
    z: round(v.z),
    angle: round(v.angle),
    pose: v.pose as PhotoPose,
    look,
  };
  if (typeof v.carry === 'string' && isCarried(v.carry)) person.carry = v.carry;
  return person;
}
/** A photograph as a client may send it (the server gives it its number and its name). */
export function parsePhoto(v: unknown): Omit<Photo, 'id' | 'by'> | null {
  if (!isObj(v) || !Array.isArray(v.eye) || v.eye.length !== 3 || !v.eye.every(finite)) return null;
  const [x, y, z] = v.eye as [number, number, number];
  if (!inFair({ x, z }, 12) || !between(y, FAIR.elevation - 1, FAIR.elevation + 50)) return null;
  if (!between(v.clock, 0, 1e10) || !between(v.hour, 0, 24)) return null;
  if (!between(v.yaw, -10, 10) || !between(v.pitch, -1.6, 1.6) || !between(v.fov, 10, 90))
    return null;
  if (!Array.isArray(v.people) || v.people.length > PHOTO_PEOPLE) return null;
  const people: PhotoPerson[] = [];
  for (const each of v.people) {
    const person = parsePerson(each);
    if (!person) return null;
    people.push(person);
  }
  return {
    clock: round(v.clock),
    hour: round(v.hour),
    eye: [round(x), round(y), round(z)],
    yaw: round(v.yaw, 1000),
    pitch: round(v.pitch, 1000),
    fov: round(v.fov),
    people,
  };
}

// ----- who is on what ------------------------------------------------------------------

/** What a player at the fair is doing, as others see it: small enough for every snapshot. */
export interface FairPose {
  /** The ride they are on, and which seat; for a ride they drive, how they lean instead. */
  ride?: RideId;
  seat?: number;
  /** Body tilt on rides without fixed seats (radians): forward and sideways. */
  pitch?: number;
  roll?: number;
  /** What they have in their hand (see isCarried). */
  carry?: string;
  /** Eating: how many bites have gone, and whether one is being taken. */
  bite?: number;
  chewing?: true;
}
export function parseFairPose(v: unknown): FairPose | null {
  if (!isObj(v)) return null;
  const pose: FairPose = {};
  const ride = typeof v.ride === 'string' ? rideById(v.ride) : null;
  if (ride) {
    pose.ride = ride.id;
    pose.seat = between(v.seat, 0, ride.seats - 1) ? Math.floor(v.seat) : 0;
    if (between(v.pitch, -Math.PI, Math.PI)) pose.pitch = v.pitch;
    if (between(v.roll, -Math.PI, Math.PI)) pose.roll = v.roll;
  }
  if (typeof v.carry === 'string' && isCarried(v.carry)) pose.carry = v.carry;
  if (between(v.bite, 0, 12)) pose.bite = Math.floor(v.bite);
  if (v.chewing === true) pose.chewing = true;
  return pose.ride || pose.carry ? pose : null;
}

/** What the sellers shout at whoever walks by, from the gate to the fountain. */
export const CALLS = {
  food: [
    'Sugar haws! Crack them with your teeth, not your heart!',
    'Jianbing! One egg, two eggs, who is counting?',
    'Soup dumplings! Careful, there is an ocean in there!',
    'Buns! Hot buns! Lift the lid and disappear in the steam!',
    'Lamb skewers! Follow the smoke, friend, follow the smoke!',
    'Noodles pulled while you watch! Do not blink!',
    'Mooncakes! The moon is up there, but this one you can reach!',
    'Your year in sugar! Dragon, rabbit, rooster!',
    'A peony bigger than your head, and you may eat it!',
    'Tea! Hot tea! Two sips and you are a new person!',
  ],
  game: [
    'Every balloon a winner! Step up, sharpshooter!',
    'Ring the bottle, win the bear! My mother can do it!',
    'Five balls, ten cans, no excuses!',
    'Thirty seconds of glory! Who has the arm?',
    'Ring the bell and I will call you sir! Or madam! Or boss!',
    'The mice are laughing at you, friend!',
    'Hook a duck, hook a duck! Every duck a prize!',
    'Round and round she goes! Five times your money!',
    'Hoo hey how! Fish, prawn, crab, place your bets!',
    'They are at the gate! Last Again pays thirteen to one!',
  ],
} as const;
/** What tells one seller's voice from the next: behind the food, and calling out. */
export const foodSeed = (index: number) => index * 0.37;
export const callSeed = (index: number, side: number) => index * 0.29 + side * 0.11;
/** Whether a voice at the fair is a man's or a woman's. */
export const bodyOf = (seed: number) =>
  Math.floor(seed * 100) % 2 ? ('female' as const) : ('male' as const);
/** Everything said across a counter, with who says it: what there are to be recordings of. */
export const SAID = [
  ...FOODS.map((food, i) => ({ body: bodyOf(foodSeed(i)), text: food.line })),
  ...CALLS.food.map((text, i) => ({ body: bodyOf(callSeed(i, 1)), text })),
  ...CALLS.game.map((text, i) => ({ body: bodyOf(callSeed(i, -1)), text })),
];
