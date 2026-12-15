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
export const NPC_RANGE = Object.freeze({ traffic: 420, creatures: 480 });

// ----- traffic --------------------------------------------------------------------------

export const TRAFFIC_CARS = 36;
/** Numbers per car in a traffic snapshot: id, x, z, angle, speed, route target. */
/** Traffic cars that are police cruisers on patrol, by id: the police the streets can see. */
export const PATROL_CARS: readonly number[] = [6, 18, 30];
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
  [1139.2, 1145, -905.8, -894.2],
  [1145.6, 1147.4, -896.5, -894.8],
  [1144.7, 1150.8, -902.9, -900],
  [1135.2, 1149.1, -909, -908.4],
  [1133.4, 1142.1, -862.6, -851],
  [1142.7, 1144.4, -853.3, -851.6],
  [1130.8, 1144.7, -865.8, -865.2],
  [1047.1, 1052.9, -822, -810.4],
  [1053.5, 1055.2, -812.7, -811],
  [1043, 1057, -825.2, -824.6],
  [997.9, 1006.6, -995.9, -984.3],
  [1007.1, 1008.9, -986.6, -984.8],
  [1006.3, 1012.4, -993, -990.1],
  [995.2, 1009.2, -999, -998.5],
  [1097.7, 1106.4, -980.9, -969.3],
  [1107, 1108.7, -971.6, -969.9],
  [1095.1, 1109, -984.1, -983.5],
  [1125.6, 1134.3, -950.1, -938.5],
  [1134.9, 1136.6, -940.8, -939.1],
  [1123, 1136.9, -953.3, -952.7],
  [1792.2, 1798, 994.2, 1005.8],
  [1798.6, 1800.3, 1003.5, 1005.2],
  [1797.7, 1803.8, 997.1, 1000],
  [1788.1, 1802, 991, 991.6],
  [1607.1, 1615.8, 1042.4, 1054],
  [1616.4, 1618.1, 1051.7, 1053.4],
  [1604.5, 1618.4, 1039.2, 1039.8],
  [1601.9, 1607.7, 994.2, 1005.8],
  [1608.3, 1610, 1003.5, 1005.2],
  [1597.8, 1611.7, 991, 991.6],
  [1643.3, 1652, 905.5, 917.1],
  [1652.6, 1654.4, 914.8, 916.5],
  [1651.7, 1657.8, 908.4, 911.3],
  [1640.7, 1654.6, 902.3, 902.9],
  [1697.1, 1702.9, 907.8, 919.4],
  [1703.5, 1705.2, 917.1, 918.8],
  [1693, 1707, 904.6, 905.2],
  [1787.4, 1796.1, 952.2, 963.8],
  [1796.6, 1798.4, 961.5, 963.2],
  [1784.8, 1798.7, 949, 949.6],
  [936, 1004, -878, -817],
  [1658, 1742, 1027, 1088],
  [1879.6, 1886.4, 889.9, 896.7],
  [1522.2, 1524.8, 1006.1, 1008.8],
  [1880, 1883.9, 1040.7, 1044.7],
];
