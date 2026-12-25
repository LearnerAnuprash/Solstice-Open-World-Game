/**
 * Clothes from the modular outfit pack, fitted to the game's two bodies by
 * scripts/fit-outfits.mjs. Shared by the client (what to draw, what the clothes shop
 * sells) and the server (what an outfit costs). Free of imports, like protocol.ts.
 */
export const OUTFIT_PARTS = [
  'peasant-arms',
  'peasant-body',
  'peasant-legs',
  'peasant-feet',
  'ranger-arms',
  'ranger-bracers',
  'ranger-body',
  'ranger-belts',
  'ranger-legs',
  'ranger-boots',
  'ranger-kneepads',
  'ranger-pauldron',
  'ranger-hood',
  'labcoat',
] as const;
export type OutfitPart = (typeof OUTFIT_PARTS)[number];
export type Colorway = 1 | 2 | 3;

/** What someone wears: fitted parts, and the colourway of each texture sheet they use. */
export interface OutfitStyle {
  parts: readonly OutfitPart[];
  peasant?: Colorway;
  ranger?: Colorway;
  /** Multiplies the cloth's colour, for a uniform's dye. */
  tint?: number;
  hat?: 'cap' | 'police' | 'beanie' | 'helmet';
  hatColor?: number;
  /** Embroidered over a lab coat's breast. */
  label?: string;
}

export interface OutfitEntry extends OutfitStyle {
  id: string;
  name: string;
  blurb: string;
  /** 0: one of the outfits every player starts with. */
  price: number;
  /** Its main colour, for the shop's list. */
  swatch: number;
}

const PEASANT: readonly OutfitPart[] = [
  'peasant-arms',
  'peasant-body',
  'peasant-legs',
  'peasant-feet',
];
const SCOUT: readonly OutfitPart[] = ['ranger-arms', 'ranger-body', 'ranger-legs', 'ranger-boots'];
const RANGER: readonly OutfitPart[] = [
  ...SCOUT,
  'ranger-bracers',
  'ranger-belts',
  'ranger-kneepads',
  'ranger-hood',
];

export const OUTFITS: readonly OutfitEntry[] = Object.freeze([
  {
    id: 'tunic',
    swatch: 0xd8cba8,
    name: 'Linen Tunic',
    blurb: 'Cream linen, brown leather trousers and soft boots.',
    price: 0,
    parts: PEASANT,
    peasant: 1,
  },
  {
    id: 'denim',
    swatch: 0x3b5f8a,
    name: 'Harbour Denim',
    blurb: 'A blue work shirt over canvas trousers.',
    price: 0,
    parts: PEASANT,
    peasant: 3,
  },
  {
    id: 'scout',
    swatch: 0x23232a,
    name: 'Black Scout',
    blurb: 'A quilted black vest, long sleeves and riding boots.',
    price: 0,
    parts: SCOUT,
    ranger: 2,
  },
  {
    id: 'olive',
    swatch: 0x5c6b3a,
    name: 'Olive Fatigues',
    blurb: 'Hard-wearing olive cotton with a leather jerkin.',
    price: 300,
    parts: PEASANT,
    peasant: 2,
  },
  {
    id: 'wanderer',
    swatch: 0xb89a6a,
    name: 'Wanderer',
    blurb: 'A linen shirt with ranger trousers, boots and bracers.',
    price: 750,
    parts: ['peasant-arms', 'peasant-body', 'ranger-legs', 'ranger-boots', 'ranger-bracers'],
    peasant: 1,
    ranger: 3,
  },
  {
    id: 'desert',
    swatch: 0xc8a24a,
    name: 'Desert Scout',
    blurb: 'Sand and gold quilting, double belts.',
    price: 1200,
    parts: [...SCOUT, 'ranger-belts'],
    ranger: 3,
  },
  {
    id: 'labcoat',
    swatch: 0xf1f2ee,
    name: 'Lab Coat',
    blurb: 'Knee-length white cotton, as worn by Dr. Krosto.',
    price: 1500,
    parts: ['labcoat', 'peasant-body', 'peasant-legs', 'peasant-feet'],
    peasant: 3,
  },
  {
    id: 'woodland',
    swatch: 0x3f7a2a,
    name: 'Woodland Ranger',
    blurb: 'The full green ranger kit, hood up.',
    price: 2000,
    parts: RANGER,
    ranger: 1,
  },
  {
    id: 'warden',
    swatch: 0xb8902c,
    name: 'Golden Warden',
    blurb: 'Gold quilting, steel pauldron and knee guards.',
    price: 3500,
    parts: [...SCOUT, 'ranger-bracers', 'ranger-belts', 'ranger-kneepads', 'ranger-pauldron'],
    ranger: 3,
  },
  {
    id: 'nightstalker',
    swatch: 0x15151a,
    name: 'Nightstalker',
    blurb: 'Everything in black: hood, pauldron, bracers and belts.',
    price: 5000,
    parts: [...RANGER, 'ranger-pauldron'],
    ranger: 2,
  },
] satisfies OutfitEntry[]);

/** The outfits every player has from the start: the creator offers these. */
export const STARTER_OUTFITS = OUTFITS.filter((o) => o.price === 0).map((o) => o.id);
export const DEFAULT_OUTFIT = 'tunic';

export const outfitById = (id: string) => OUTFITS.find((o) => o.id === id);
export const outfitPrice = (id: string) => outfitById(id)?.price ?? 0;
/** Can someone who bought `owned` wear `id`? */
export const canWear = (id: string, owned: readonly string[]) =>
  STARTER_OUTFITS.includes(id) || (owned.includes(id) && !!outfitById(id));

/** What the city's working people wear. */
export const UNIFORMS = {
  police: {
    parts: ['peasant-arms', 'peasant-body', 'ranger-legs', 'ranger-boots', 'ranger-belts'],
    peasant: 3,
    ranger: 2,
    hat: 'police',
    hatColor: 0x1b2233,
  },
  /** A motorcycle officer. */
  rider: {
    parts: ['peasant-arms', 'peasant-body', 'ranger-legs', 'ranger-boots', 'ranger-belts'],
    peasant: 3,
    ranger: 2,
    hat: 'helmet',
    hatColor: 0xf1f3f2,
  },
  /** The police's tactical team: black armor and a visored helmet. */
  tactical: {
    parts: [...SCOUT, 'ranger-bracers', 'ranger-belts', 'ranger-kneepads', 'ranger-pauldron'],
    ranger: 2,
    hat: 'helmet',
    hatColor: 0x16191e,
  },
  guard: {
    parts: ['peasant-arms', 'ranger-body', 'ranger-legs', 'ranger-boots'],
    peasant: 1,
    ranger: 2,
    hat: 'cap',
    hatColor: 0x23262c,
  },
  teller: { parts: PEASANT, peasant: 1 },
  clerk: { parts: PEASANT, peasant: 2, hat: 'cap', hatColor: 0xb2382f },
  /** Behind the gun shops' counters: rolled sleeves and leather. */
  gunsmith: {
    parts: ['peasant-arms', 'ranger-body', 'ranger-legs', 'ranger-boots'],
    peasant: 2,
    ranger: 2,
    tint: 0xb98f68,
  },
  tailor: { parts: PEASANT, peasant: 1, tint: 0x9fb3c8 },
  /** The cheerleaders at the crew race: a matching kit in the race's red. */
  cheer: { parts: PEASANT, peasant: 1, tint: 0xff6a55 },
  /** The Purple Kings: everyone in the crew's color, in one way or another. */
  gang: {
    parts: ['peasant-arms', 'ranger-body', 'ranger-legs', 'ranger-boots'],
    peasant: 1,
    ranger: 2,
    tint: 0xa566f0,
    hat: 'beanie',
    hatColor: 0x5b2a96,
  },
  gangShirt: { parts: PEASANT, peasant: 1, tint: 0x9a5ae6, hat: 'cap', hatColor: 0x17141c },
  gangHood: { parts: [...SCOUT, 'ranger-hood', 'ranger-bracers'], ranger: 3, tint: 0x9d6cff },
  /** Hired guns: the scout's kit, hooded, in dry colors. */
  merc: { parts: [...SCOUT, 'ranger-hood', 'ranger-bracers'], ranger: 2, tint: 0xb9a47c },
  /** Close protection: dark and plain. */
  agent: {
    parts: ['peasant-arms', 'ranger-body', 'ranger-legs', 'ranger-boots'],
    peasant: 1,
    ranger: 2,
  },
  doctor: {
    parts: ['labcoat', 'peasant-body', 'peasant-legs', 'peasant-feet'],
    peasant: 2,
    label: 'DR. KROSTO',
  },
} satisfies Record<string, OutfitStyle>;

/** The key a set of parts is known by: the fit script works out what each set hides. */
export const partSetKey = (parts: readonly string[]) => [...new Set(parts)].sort().join('+');

/** Every set of parts worn together anywhere in the game. */
export const PART_SETS: readonly (readonly OutfitPart[])[] = [
  ...new Map(
    [...OUTFITS, ...Object.values(UNIFORMS)].map((o) => [partSetKey(o.parts), o.parts] as const),
  ).values(),
];
