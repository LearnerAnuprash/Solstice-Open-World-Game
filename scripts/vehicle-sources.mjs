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
 *   zip       when the file is a member of a downloaded archive (Kenney Car Kit)
 *   length    target length in meters; the model is scaled uniformly to it
 *   rotateY   radians applied first, so the nose ends up facing -Z (the game's forward)
 *   wheels    regular expression matching wheel nodes (each becomes a spinning pivot)
 *   paint     material names that take the car's paint color at runtime
 *   drop      regular expression of hidden detail nodes removed to save triangles
 *   simplify  keep this share of vertices in large merged parts (heavy models only)
 *   squash    extra x (width) and y (height) factors for toy-proportioned sources
 *   glass     material names that are windows
 *   lamps     material names that glow: headlights (head) and taillights (tail)
 */
const POLY = 'https://static.poly.pizza/';
const KENNEY = 'https://opengameart.org/sites/default/files/kenney_car-kit_3.1.zip';
const KENNEY_SHA = 'fac7dacac5c7874348cf19729af3ef205f3d366493edaf0a827d93f4fdf3d0c4';
const kenney = (kind, model, length, extra = {}) => ({
  kind,
  file: `kenney/${model}.glb`,
  zip: { url: KENNEY, sha256: KENNEY_SHA, member: `Models/GLB format/${model}.glb` },
  title: `Car Kit · ${model}`,
  author: 'Kenney (kenney.nl)',
  license: 'CC0 1.0',
  page: 'https://kenney.nl/assets/car-kit',
  length,
  rotateY: Math.PI,
  wheels: '^wheel-',
  // Kenney's toy proportions are about 1.6 times too tall and wide for a real car.
  squash: { x: 0.74, y: 0.64 },
  ...extra,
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
    drop: '^(brake|brakes|nuts|steering_.*|carpet|wipers|centre)$',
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
  {
    kind: 'motorcycle',
    file: 'motorcycle.glb',
    url: `${POLY}7d230a92-464a-4d1c-874e-712240e2db20.glb`,
    sha256: '70efcbf214512c8467d5832afdcf40600fbe5e4b0f117cfd925d5584d447e82e',
    title: 'Motorcycle',
    author: 'jeremy',
    license: 'CC-BY 3.0',
    page: 'https://poly.pizza/m/0lBe-ApqJs4',
    length: 2.2,
    rotateY: Math.PI / 2,
    paint: ['039BE5'],
  },
  kenney('taxi', 'taxi', 4.6),
  kenney('sedan', 'sedan', 4.5),
  kenney('suv', 'suv-luxury', 4.8),
  kenney('van', 'van', 5.1),
];
