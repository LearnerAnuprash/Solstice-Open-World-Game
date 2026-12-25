// Bay City International: an island in the bay, reached by a causeway from Ocean Drive.
// Shared so the server's missions and the game's scenery agree on where everything is.

interface Area {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
const inside = (a: Area, x: number, z: number, margin = 0) =>
  x > a.minX - margin && x < a.maxX + margin && z > a.minZ - margin && z < a.maxZ + margin;

export const AIRPORT = Object.freeze({
  name: 'BAY CITY INTERNATIONAL',
  /** The level ground, and its height over the sea. */
  island: { minX: -1380, maxX: -980, minZ: -520, maxZ: 620 },
  elevation: 1.5,
  /** From Ocean Drive's kerb to the island, along this z. */
  causeway: { z: 0, fromX: -560, toX: -1010, half: 11 },
  /** The road past the terminal, and the gates from it onto the apron. */
  frontage: { x: -1010, fromZ: -300, toZ: 500 },
  gates: [
    { x: -1024, z: -180 },
    { x: -1024, z: 160 },
  ],
  /** North to south; takeoffs run either way. */
  runway: { x: -1290, width: 40, fromZ: -470, toZ: 570 },
  taxiway: { x: -1222, width: 18, fromZ: -450, toZ: 550 },
  links: [-440, -160, 160, 540],
  apron: { minX: -1206, maxX: -1084, minZ: -300, maxZ: 340 },
  terminal: { minX: -1078, maxX: -1038, minZ: -45, maxZ: 105 },
  tower: { x: -1062, z: 200 },
  /** Open to the west, toward the taxiway. */
  hangars: [
    { x: -1110, z: 400, width: 56, depth: 52, height: 17 },
    { x: -1110, z: 474, width: 56, depth: 52, height: 17 },
  ],
  helipads: [
    { x: -1150, z: -350 },
    { x: -1150, z: -400 },
    { x: -1150, z: -450 },
  ],
  cargo: { minX: -1100, maxX: -1034, minZ: -490, maxZ: -330 },
  fuel: { x: -1060, z: -262 },
} as const);

/** A freight container's or a loaded pallet's size on the ground, m. */
export const FREIGHT_SIZE = { x: 2.5, z: 3.2 } as const;
/**
 * Air freight waiting at the north end of the apron: containers on dollies, as tall as a man
 * and more, and netted pallets (`low`) that can be shot over. It is the only cover out there,
 * for the crews of Wheels Up and Steel Thunder and for whoever guards the plane or the tank,
 * and leaves both a way out. The server's gunmen go by the same list.
 */
export const FREIGHT: readonly { x: number; z: number; low?: boolean }[] = [
  { x: -1104, z: -229, low: true },
  { x: -1104, z: -232.8 },
  { x: -1104, z: -252, low: true },
  { x: -1104, z: -255.8 },
  { x: -1123, z: -231 },
  { x: -1123, z: -249.5, low: true },
  { x: -1137, z: -230.5, low: true },
  { x: -1137, z: -250.5 },
  { x: -1147.5, z: -260, low: true },
  { x: -1148, z: -216 },
  { x: -1151.3, z: -216, low: true },
  { x: -1128, z: -272 },
];

/**
 * The bush strip in the desert south of Sundust, along x: how long and how wide to its flares,
 * the low stacks beside it that can be shot over, and what stands under its shelter.
 */
export const DESERT_STRIP: {
  readonly x: number;
  readonly z: number;
  readonly long: number;
  readonly half: number;
  readonly stores: readonly { x: number; z: number }[];
  readonly shelter: readonly { x: number; z: number; w: number; d: number; low?: boolean }[];
} = {
  x: 1980,
  z: 1940,
  long: 200,
  half: 15,
  stores: [
    { x: 1990, z: 1896.5 },
    { x: 2011, z: 1896.5 },
  ],
  shelter: [
    { x: 2058, z: 1904.3, w: 9, d: 0.2 },
    { x: 2054.7, z: 1905.7, w: 1.6, d: 2, low: true },
    { x: 2060.4, z: 1905.6, w: 2.2, d: 1.8, low: true },
  ],
};

/** On the desert strip, beside it as far as the shelter, or on the way in to either end. */
export const onStrip = (x: number, z: number) =>
  Math.abs(x - DESERT_STRIP.x) < DESERT_STRIP.long / 2 + 60 &&
  Math.abs(z - DESERT_STRIP.z + 12) < DESERT_STRIP.half + 28;

/** The sea's surface, and the bottom of the bay. */
export const SEA_LEVEL = -0.35;
export const SEABED = -7;

/** On the airport's island, `margin` meters of shore included. */
export const onAirport = (x: number, z: number, margin = 0) => inside(AIRPORT.island, x, z, margin);
/** On the runway, near enough to its line to be landing on it. */
export const onRunway = (x: number, z: number) => {
  const r = AIRPORT.runway;
  return Math.abs(x - r.x) < r.width / 2 && z > r.fromZ && z < r.toZ;
};

/** Dry land nearest a place in the bay: the island, the causeway or the promenade. */
export function ashore(x: number, z: number) {
  const { island, causeway } = AIRPORT;
  const between = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const spots = [
    {
      x: between(x, island.minX + 10, island.maxX - 6),
      z: between(z, island.minZ + 10, island.maxZ - 10),
    },
    { x: between(x, island.maxX, -640), z: causeway.z },
    { x: -606, z: between(z, -600, 600) },
  ];
  const away = (p: { x: number; z: number }) => Math.hypot(p.x - x, p.z - z);
  return spots.reduce((best, p) => (away(p) < away(best) ? p : best));
}
