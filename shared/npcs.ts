/**
 * What every player sees the same: the city's traffic and the creatures around the
 * villages. Online the server moves them and clients draw what it sends; offline a client
 * runs the same plan itself. Shared by both sides and free of imports, so Node and Vite
 * load it unchanged.
 */

/** A small seeded generator: the same seed lays out the same world everywhere. */
export function seededRandom(seed = 187) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Point {
  x: number;
  z: number;
}

/** Downtown's street grid: nine roads each way, 140 m apart. */
export const GRID = Object.freeze({ min: -560, spacing: 140, count: 9 });
export const STREETS: readonly number[] = Object.freeze(
  Array.from({ length: GRID.count }, (_, i) => GRID.min + i * GRID.spacing),
);

/** How far (m) from a player the server reports traffic and creatures. */
export const NPC_RANGE = Object.freeze({
  /** Guards, Kings and mercenaries: as far as a sniper's shot counts. */
  gunmen: 260,
  traffic: 340,
  creatures: 480,
});

// ----- traffic --------------------------------------------------------------------------

export const TRAFFIC_CARS = 44;
/** Traffic cars that are police cruisers on patrol, by id: the police the streets can see. */
export const PATROL_CARS: readonly number[] = [6, 18, 30, 42];
/** Numbers per angry pedestrian in a `brawl` message: index, x, z, angle, mode, attacks. */
export const BRAWL_FIELDS = 6;
/** Numbers per car in a traffic snapshot: id, x, z, angle, speed, route target. */
export const TRAFFIC_FIELDS = 6;

export interface TrafficLane {
  /** The car's id: 1 to TRAFFIC_CARS, the same in every player's city. */
  id: number;
  /** Four corners around a few blocks, driven in order, keeping right. */
  route: Point[];
  /** The corner it is driving toward. */
  target: number;
  x: number;
  z: number;
  angle: number;
  /** Cruising speed, m/s. */
  cruise: number;
}

/** Where each traffic car loops and where it starts. */
export function trafficPlan(count = TRAFFIC_CARS): TrafficLane[] {
  const rng = seededRandom(241);
  const lanes: TrafficLane[] = [];
  for (let i = 0; i < count; i++) {
    const left = Math.floor(rng() * 7),
      top = Math.floor(rng() * 7);
    const right = Math.min(8, left + 1 + Math.floor(rng() * 3)),
      bottom = Math.min(8, top + 1 + Math.floor(rng() * 3));
    const route = [
      { x: STREETS[left] + 5, z: STREETS[bottom] - 5 },
      { x: STREETS[left] + 5, z: STREETS[top] + 5 },
      { x: STREETS[right] - 5, z: STREETS[top] + 5 },
      { x: STREETS[right] - 5, z: STREETS[bottom] - 5 },
    ];
    const target = i % 4,
      start = route[(target + 3) % 4],
      end = route[target],
      mix = rng();
    lanes.push({
      id: i + 1,
      route,
      target,
      x: start.x + (end.x - start.x) * mix,
      z: start.z + (end.z - start.z) * mix,
      angle: Math.atan2(-(end.x - start.x), -(end.z - start.z)),
      cruise: 10 + rng() * 7,
    });
  }
  return lanes;
}

// ----- creatures ------------------------------------------------------------------------

export type CreatureKind = 'Imp' | 'Puglin';
export const CREATURE_STATS = Object.freeze({
  Imp: Object.freeze({ health: 80, xp: 45, speed: 4.2, damage: 14 }),
  Puglin: Object.freeze({ health: 140, xp: 70, speed: 3.1, damage: 23 }),
});
/** Numbers per creature in a snapshot: index, x, z, angle, speed, health, flags. */
export const CREATURE_FIELDS = 7;
/** Snapshot flags. */
export const CREATURE_ATTACKING = 1;
export const CREATURE_HUNTING = 2;
/** The one that leads the last wave of a siege: bigger, tougher and harder-hitting. */
export const CREATURE_CHIEF = 4;
export const CHIEF = Object.freeze({
  health: 900,
  damage: 34,
  scale: 1.65,
  speed: 3.6,
  reach: 1.1,
});

/**
 * Eight dens around each village, clear of houses and roads (checked against the built
 * world by the systems tests).
 */
export const CREATURE_DENS: readonly { kind: CreatureKind; x: number; z: number }[] = [
  { kind: 'Imp', x: 1115, z: -895 },
  { kind: 'Puglin', x: 1108, z: -802 },
  { kind: 'Imp', x: 1013, z: -793 },
  { kind: 'Puglin', x: 1024, z: -876 },
  { kind: 'Imp', x: 992, z: -908 },
  { kind: 'Puglin', x: 1025, z: -967 },
  { kind: 'Imp', x: 1065, z: -935 },
  { kind: 'Puglin', x: 1122, z: -933 },
  { kind: 'Imp', x: 1786, z: 1012 },
  { kind: 'Puglin', x: 1746, z: 1069 },
  { kind: 'Imp', x: 1699, z: 1095 },
  { kind: 'Puglin', x: 1675, z: 1020 },
  { kind: 'Imp', x: 1623, z: 982 },
  { kind: 'Puglin', x: 1638, z: 917 },
  { kind: 'Imp', x: 1742, z: 940 },
  { kind: 'Puglin', x: 1796, z: 980 },
];

/**
 * Houses, fences, wagons and civic buildings around the villages, as [minX, maxX, minZ,
 * maxZ]: the server keeps creatures out of them the way the client's collisions do. The
 * systems tests check this list against the built world.
 */
export const VILLAGE_WALLS: readonly (readonly [number, number, number, number])[] = [
  [1144.5, 1150.3, -905.8, -894.2],
  [1150.9, 1152.7, -896.5, -894.8],
  [1150, 1156.1, -902.9, -900],
  [1140.5, 1154.4, -909, -908.4],
  [1134.2, 1142.9, -853.5, -841.9],
  [1143.5, 1145.2, -844.2, -842.5],
  [1131.6, 1145.5, -856.7, -856.1],
  [1047.1, 1052.9, -801.9, -790.3],
  [1053.5, 1055.2, -792.6, -790.9],
  [1043, 1057, -805.1, -804.5],
  [996.2, 1004.9, -982.4, -970.8],
  [1005.4, 1007.2, -973.1, -971.3],
  [1004.6, 1010.7, -979.5, -976.6],
  [993.6, 1007.5, -985.5, -985],
  [1096.6, 1105.3, -987.4, -975.8],
  [1105.9, 1107.6, -978.1, -976.4],
  [1094, 1107.9, -990.6, -990],
  [1126.4, 1135.1, -946.5, -934.9],
  [1135.7, 1137.5, -937.3, -935.5],
  [1123.8, 1137.7, -949.7, -949.2],
  [1791.3, 1797.1, 994.2, 1005.8],
  [1797.6, 1799.4, 1003.5, 1005.2],
  [1796.8, 1802.9, 997.1, 1000],
  [1787.2, 1801.1, 991, 991.6],
  [1617.2, 1625.9, 1035.4, 1047],
  [1626.5, 1628.2, 1044.7, 1046.5],
  [1614.6, 1628.5, 1032.2, 1032.8],
  [1603.9, 1609.7, 994.2, 1005.8],
  [1610.3, 1612, 1003.5, 1005.2],
  [1599.9, 1613.8, 991, 991.6],
  [1651.1, 1659.8, 911.3, 922.9],
  [1660.4, 1662.1, 920.6, 922.3],
  [1659.5, 1665.6, 914.2, 917.1],
  [1648.5, 1662.4, 908.1, 908.7],
  [1697.1, 1702.9, 909.8, 921.4],
  [1703.5, 1705.2, 919.1, 920.8],
  [1693, 1707, 906.6, 907.2],
  [1779.8, 1788.5, 948.2, 959.8],
  [1789.1, 1790.9, 957.5, 959.2],
  [1777.2, 1791.1, 945, 945.6],
  [937, 1003, -877, -823],
  [967, 973, -823, -822.4],
  [1659, 1741, 1028, 1082],
  [1697, 1703, 1082, 1082.6],
  [1879.6, 1886.4, 889.9, 896.7],
  [1522.2, 1524.8, 1006.1, 1008.8],
  [1880, 1883.9, 1040.7, 1044.7],
];

// ----- the bank's guards and the Purple Kings --------------------------------------------

/** Numbers per gunman in a snapshot: id, kind, x, z, angle, speed, health, gun, fighting. */
export const GUNMAN_FIELDS = 11;
export const GUNMAN_GUARD = 0;
export const GUNMAN_KING = 1;
/** Hired guns, close protection in suits, and people who are only there to be seen. */
export const GUNMAN_MERC = 2,
  GUNMAN_AGENT = 3,
  GUNMAN_VIP = 4;
export type GunmanKind = 0 | 1 | 2 | 3 | 4;

/** A wall as minX, maxX, minZ, maxZ; `low` ones stop feet but not bullets. */
export type Wall = readonly [number, number, number, number, boolean?];
/** The airliner lying in the Kestrel Peaks: where, and its three lengths of hull (from the middle). */
export const WRECK = {
  x: 1080,
  z: -2800,
  hulls: [
    { x: -9, z: 0, yaw: 0.35, from: -4.2, to: 2.5 },
    { x: 0, z: 1.5, yaw: -0.15, from: -3.5, to: 3.5 },
    { x: 10, z: -2, yaw: 0.5, from: -2.5, to: 5.4 },
  ],
} as const;
/** What of it stands in the way: the hulls, then the torn wing and the engine, which are low. */
export const WRECK_WALLS: readonly Wall[] = [
  ...WRECK.hulls.flatMap(({ x, z, yaw, from, to }) => {
    const steps = Math.ceil((to - from) / 0.9);
    return Array.from({ length: steps }, (_, i): Wall => {
      const t = from + 0.45 + (i / (steps - 1)) * (to - from - 0.9),
        // The tail runs out to a point.
        half = t > 3.4 ? 0.6 : 1.05;
      const cx = WRECK.x + x + Math.cos(yaw) * t,
        cz = WRECK.z + z - Math.sin(yaw) * t;
      return [cx - half, cx + half, cz - half, cz + half];
    });
  }),
  ...Array.from({ length: 8 }, (_, i): Wall => {
    const s = 0.6 + i * 1.18,
      half = 1.05 - i * 0.06;
    const cx = WRECK.x + 1.4 + s * 0.75,
      cz = WRECK.z + 3.6 + s * 0.75;
    return [cx - half, cx + half, cz - half, cz + half, true];
  }),
  [WRECK.x - 5.4, WRECK.x - 3.6, WRECK.z + 5.2, WRECK.z + 6.8, true],
];
/** Solstice Bank's walls, as built by src/world/Venues.ts (a system test keeps them so). */
export const BANK_WALLS: readonly Wall[] = [
  [-230, -212.6, -177.24, -176.7],
  [-207.4, -190, -177.24, -176.7],
  [-230, -211.6, -207.3, -206.76],
  [-208.4, -190, -207.3, -206.76],
  [-230.3, -229.76, -207, -177],
  [-190.24, -189.7, -207, -177],
  [-227, -198.5, -197.5, -196.5, true],
  [-223.06, -222.94, -189, -187],
  [-223.06, -222.94, -185.4, -177.3],
  [-230, -223, -189.06, -188.94],
  [-197.06, -196.94, -189, -187],
  [-197.06, -196.94, -185.4, -177.3],
  [-197, -190, -189.06, -188.94],
  [-216, -204, -217.4, -216.66],
  [-216.4, -215.66, -217, -207],
  [-204.34, -203.6, -217, -207],
  [-223.6, -222.4, -175.2, -174],
  [-218.6, -217.4, -175.2, -174],
  [-213.6, -212.4, -175.2, -174],
  [-207.6, -206.4, -175.2, -174],
  [-202.6, -201.4, -175.2, -174],
  [-197.6, -196.4, -175.2, -174],
];
/**
 * The painted wall on the Kings' lot, the burning barrels, the chain link along its streets
 * (shot through) and the stacks of crates to take cover behind. The wall comes first;
 * src/world/KingsLot.ts builds all of it from this list.
 */
export const LOT_WALLS: readonly Wall[] = [
  [385.5, 386.5, 314, 386],
  [331.55, 332.45, 331.55, 332.45, true],
  [369.55, 370.45, 363.55, 364.45, true],
  [343.55, 344.45, 371.55, 372.45, true],
  [358, 384, 314.9, 315.1, true],
  [316, 342, 314.9, 315.1, true],
  [314.9, 315.1, 358, 384, true],
  [314.9, 315.1, 316, 342, true],
  [331.6, 334.7, 339.6, 341.7],
  [362.6, 364.7, 333.4, 336.5],
  [337.2, 339.3, 357.6, 360.7],
  [364.2, 367.3, 352.2, 354.3],
];

/**
 * What someone on the street has on them. Everyone carries a little cash and four in ten a
 * pistol; the same shuffle of the index on every screen and on the server.
 */
export function pocketsOf(index: number, patrolman = false) {
  const trait = (index * 7919 + 13) % 100;
  return { gun: patrolman || trait < 40, cash: 10 + (trait % 3) };
}
/** People on the streets; the drivers of the traffic come after them. */
export const STREET_PEOPLE = 480;
/** Is this index the driver of a police cruiser on patrol? */
export const isPatrolman = (index: number) => PATROL_CARS.includes(index - STREET_PEOPLE + 1);
