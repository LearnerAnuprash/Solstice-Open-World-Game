/**
 * Freely licensed vehicle models used by the game, where they come from and how each one
 * is normalized. `npm run assets:vehicles` downloads the sources into
 * Assets_Reference/vehicles/ (not committed) and converts them into
 * public/assets/vehicles/<kind>.glb.
 *
 * Fields:
 *   kind      game vehicle kind, also the output file name
 *   file      source file name inside Assets_Reference/vehicles/
 *   url       where `fetch-vehicle-assets` downloads it from; sha256 pins the exact bytes
 *   zip       when the file is a member of a downloaded archive: { url, sha256, member }
 *   length    target length in meters; the model is scaled uniformly to it
 *   rotateY   radians applied first, so the nose ends up facing -Z (the game's forward)
 *   wheels    regular expression matching wheel nodes (each becomes a spinning pivot)
 *   paint     material names that take the car's paint color at runtime
 *   drop      regular expression of hidden detail nodes removed to save triangles
 *   simplify  keep this share of vertices in large merged parts (heavy models only)
 *   squash    extra x (width) and y (height) factors for toy-proportioned sources
 *   glass     material names that are windows
 *   lamps     material names that glow: headlights (head) and taillights (tail)
 *   supplied  the user-supplied archive the file comes from; `file` is then relative to
 *             Assets_Reference/unpacked/ (see unpack-supplied-assets.mjs), nothing is fetched
 *   paintMask a photographed atlas's body color: { color, tolerance, high } finds the paint
 *   steering  regular expression matching the steering wheel (becomes the STEERING pivot)
 *   paintMask.unbadge  patches [x, y, w, h, dx, dy] over real makers' badges, copied from dx, dy away
 *   badges    boxes [x, y, z, x, y, z] in meters on the finished car: pieces lying wholly inside
 *             one are a real maker's badge, and are cut out
 *   standardize  convert the source's physical materials to cheaper standard ones
 */
const POLY = 'https://static.poly.pizza/';
/**
 * The photo-textured cars from the project owner's Cars pack (Cars.zip, see ASSETS.md): a
 * model with its cabin modeled (seats, dashboard, steering wheel), so the windows are glass.
 */
const supplied = (kind, n, length, paintMask) => ({
  kind,
  supplied: 'Cars.zip',
  file: `cars/Models/Car_0${n}_Interior.glb`,
  title: `Cars pack · Car_0${n}`,
  author: 'supplied by the project owner',
  license: 'user-supplied (see ASSETS.md)',
  page: 'Assets_Reference/Cars.zip',
  length,
  rotateY: Math.PI,
  wheels: '^Tire',
  steering: '^flywheel',
  paint: [`Car_0${n}`],
  paintMask,
  glass: ['Glass'],
  standardize: true,
});

export const VEHICLE_SOURCES = [
  {
    kind: 'ferrari',
    file: 'ferrari-458.glb',
    url: 'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/models/gltf/ferrari.glb',
    sha256: 'cafe3f48da6797aa9bde75ca768bc5b57db366575fd233e90df186ae988a876e',
    title: 'Ferrari 458 Italia',
    author: 'vicent091036',
    license: 'CC-BY 4.0, as credited in the three.js examples',
    page: 'https://sketchfab.com/3d-models/ferrari-458-italia-57bf6cc56931426e87494f554df1dab6',
    length: 4.53,
    rotateY: 0,
    wheels: '^wheel_(fl|fr|rl|rr)$',
    paint: ['Body_Color'],
    drop: '^(brake|brakes|nuts|steering_.*|carpet|wipers|centre|yellow_trim)(_\\d+)?$',
    badges: [
      [-0.14, 0.7, 1.9, 0.14, 1.1, 2.4],
      [-0.14, 0.1, -2.4, 0.14, 0.45, -1.9],
    ],
    simplify: 0.22,
    glass: ['Glass_Gray', 'Projector_Glass'],
    lamps: { head: ['Projector_Glass', 'Turn_Signal_LED'], tail: ['Taillight_Glass'] },
  },
  {
    kind: 'f40',
    file: 'ferrari-f40.glb',
    url: `${POLY}95b46627-afff-4b11-95a8-c19e903c01e3.glb`,
    sha256: '3477930afc78b93bf16d6061f4eca804ed933a91799ecd44fe95e14a8b266bf5',
    title: 'Ferrari F40',
    author: 'PuKkBuMXDD',
    license: 'CC-BY 3.0',
    page: 'https://poly.pizza/m/RTwim9bhNd',
    length: 4.36,
    rotateY: Math.PI,
    wheels: '^wheel_',
    paint: ['bodywork'],
    glass: ['glass'],
    lamps: { head: ['front_lights', 'extra_lights'], tail: ['back_lights', 'back_lights_2'] },
  },
  {
    kind: 'gtr',
    file: 'nissan-gtr.glb',
    url: `${POLY}570c324d-029d-4cb1-b6fe-48a66a39d147.glb`,
    sha256: '01e98ff38b9e133a908671d9b4934a174e3223e997986e411038ea533962017c',
    title: 'Nissan GTR',
    author: 'David Sirera',
    license: 'CC-BY 3.0',
    page: 'https://poly.pizza/m/a_HKCtYAv2W',
    length: 4.71,
    rotateY: Math.PI,
    wheels: '^Circle',
    paint: ['chasis'],
    glass: ['glass'],
    lamps: { head: ['light'], tail: ['redlight'] },
  },
  {
    kind: 'rx7',
    file: 'mazda-rx7.glb',
    url: `${POLY}69f2fddf-f111-4baf-93be-24ba26111602.glb`,
    sha256: '1d612b7efea9566f62878d08c1d9b12810bf2dd1089e1daf94bbad073c3b8ff6',
    title: 'Mazda RX-7',
    author: 'IvOfficial',
    license: 'CC-BY 3.0',
    page: 'https://poly.pizza/m/SnIoWlh7S2',
    length: 4.3,
    rotateY: Math.PI,
    wheels: '_WHEEL$',
    drop: '^Logos',
    paint: ['Body_paint'],
    glass: ['Glass'],
    lamps: { head: ['Emission.001'] },
  },
  {
    kind: 'muscle',
    file: 'dodge-challenger.glb',
    url: `${POLY}c2ae6507-7a82-4b1c-a8cd-d7bfa6378a21.glb`,
    sha256: '967bb6802f20f13e27e63e1d769073a21080b56089ad1c780171003111b8817d',
    title: '2015 Dodge Challenger',
    author: 'Grzybek',
    license: 'CC-BY 3.0',
    page: 'https://poly.pizza/m/1jB8I4t5w4',
    length: 5.03,
    rotateY: Math.PI,
    wheels: '^Wheel',
    paint: ['Body'],
    drop: '^(Plane\\.001|Light|Camera)$',
    glass: ['Windows.002'],
    lamps: { head: ['Headlights', 'Long Headlights'], tail: ['Tailights.002', 'Brakelights'] },
  },
  {
    kind: 'delorean',
    file: 'delorean.glb',
    url: `${POLY}286c45cb-ffe7-47f4-94aa-f80267416164.glb`,
    sha256: '3a1d5f1c4a948ea8093fcb74a0580ab5c87e8b1dcfb1bf2239227cf06bca9ee8',
    title: 'DeLorean DMC-12',
    author: 'David Sirera',
    license: 'CC-BY 3.0',
    page: 'https://poly.pizza/m/1uZKezeldGG',
    length: 4.27,
    rotateY: Math.PI,
    wheels: '^Wheel_',
    drop: '^(D|C)_Plane',
    glass: ['glass'],
    lamps: { head: ['Yellow_Lights'], tail: ['Red_lights'] },
  },
  {
    kind: 'luxury',
    file: 'rolls-royce.glb',
    url: `${POLY}1d9ec236-045a-44e6-8805-048378d618d8.glb`,
    sha256: '6b68b7bafd443b87f7e96301da59528778bfd5ec4bd2c1c58c417b22f91fcc56',
    title: 'Rolls Royce',
    author: 'David Sirera',
    license: 'CC-BY 3.0',
    page: 'https://poly.pizza/m/3DtJTlxgO_U',
    length: 5.6,
    rotateY: Math.PI,
    wheels: '^wheel1',
    paint: ['car'],
    glass: ['glass'],
    lamps: { head: ['light'], tail: ['rearlight'] },
  },
  {
    kind: 'police',
    file: 'police-car.glb',
    url: `${POLY}1b6f7706-9885-47ea-8551-830364eb119e.glb`,
    sha256: '4d1dc15a4a53fe19c3b96502fdbe70fb5bd4f371de54180f62dd032cbc56c8e6',
    title: 'Policecar',
    author: 'Poly by Google',
    license: 'CC-BY 3.0',
    page: 'https://poly.pizza/m/fNV37KgzlMC',
    length: 4.9,
    rotateY: 0,
    squash: { x: 0.7, y: 0.78 },
  },
  {
    kind: 'ambulance',
    file: 'ambulance.glb',
    url: `${POLY}46aa6a5a-154b-4c65-96f6-519dbb058bd8.glb`,
    sha256: 'ea107ab0a6fee0e56bcb043f8147dca6ecf29160e8287a0772c953347f740d1b',
    title: 'Ambulance',
    author: 'Poly by Google',
    license: 'CC-BY 3.0',
    page: 'https://poly.pizza/m/8NOFImgkI5N',
    length: 5.9,
    rotateY: Math.PI,
    squash: { x: 0.84, y: 0.9 },
  },
  supplied('compact', 1, 4.1, { color: '#6e7f86', tolerance: 0.06, high: 2.1 }),
  supplied('van', 2, 5.2, { color: '#546679', tolerance: 0.05, high: 1.6 }),
  supplied('sedan', 3, 4.62, {
    color: '#a6b1b3',
    tolerance: 0.05,
    high: 1.6,
    unbadge: [[214, 47, 19, 7, -19, 0]],
  }),
  supplied('coupe', 4, 4.75, {
    color: '#d5d2cb',
    tolerance: 0.05,
    high: 1.3,
    unbadge: [[469, 130, 6, 17, 0, -17]],
  }),
  supplied('suv', 5, 5.1, { color: '#c4c8cb', tolerance: 0.05, high: 1.35 }),
];

/** public/assets/vehicles/CREDITS.txt: the attribution the CC-BY licenses require. */
export function vehicleCredits() {
  const credits = VEHICLE_SOURCES.map((entry) =>
    entry.supplied
      ? `${entry.kind}.glb\n  "${entry.title}" from ${entry.supplied}, supplied by the project owner\n  License: ${entry.license}\n`
      : `${entry.kind}.glb\n  "${entry.title}" by ${entry.author}\n  License: ${entry.license}\n  Source: ${entry.page}\n`,
  ).join('\n');
  return (
    `Vehicle models converted by scripts/prepare-vehicles.mjs. Each file was rotated, scaled,\n` +
    `merged by surface and given wheel pivots; the shapes are the authors' work.\n` +
    `CC-BY licenses require this attribution: https://creativecommons.org/licenses/by/3.0/\n` +
    `and https://creativecommons.org/licenses/by/4.0/. The taxi is the sedan, painted.\n\n` +
    `audi-r8.glb\n  PP SuperCar01 Audi R8, Pink Planet Studios (user-supplied; see ASSETS.md)\n\n` +
    credits
  );
}
