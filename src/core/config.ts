import { GRID, STREETS } from '../../shared/npcs.js';

/** Downtown; its street grid is shared with the server, which drives the traffic online. */
export const CITY = Object.freeze({
  spacing: GRID.spacing,
  roadWidth: 26,
  edge: 620,
  roadMin: GRID.min,
  roadMax: GRID.min + GRID.spacing * (GRID.count - 1),
  seed: 1937,
});
export const ROADS = STREETS;
export const SPAWN = Object.freeze({ x: -555, z: 215, angle: 0 });
export const RACE = Object.freeze({
  duration: 150,
  checkpoints: [
    { x: -555, z: 0 },
    { x: -555, z: -280 },
    { x: -280, z: -555 },
    { x: 0, z: -555 },
    { x: 285, z: -280 },
    { x: 285, z: 0 },
    { x: 0, z: 285 },
    { x: -555, z: 285 },
  ],
});
export const VEHICLE_COLORS = [
  0xeb7c51, 0x73bfc2, 0xf1dba3, 0x273c55, 0xd8e0e1, 0xb97494, 0x77917e, 0x334049,
];
export const ATMOSPHERES = Object.freeze({
  sunset: {
    top: 0x424775,
    horizon: 0xf29e7c,
    fog: 0xc4a6a2,
    sun: 0xffbb86,
    sunPower: 2.8,
    ambient: 1.15,
    exposure: 1.05,
    fogDensity: 0.00115,
    skySun: [-0.5, 0.13, -1],
    time: '18:42',
  },
  night: {
    top: 0x060e25,
    horizon: 0x29324e,
    fog: 0x17253c,
    sun: 0x8eb6ed,
    sunPower: 0.45,
    ambient: 0.45,
    exposure: 1.15,
    fogDensity: 0.0016,
    skySun: [-0.5, 0.6, -1],
    time: '00:24',
  },
  day: {
    top: 0x3783b6,
    horizon: 0xc2e0e7,
    fog: 0xb6d7dc,
    sun: 0xfff0d1,
    sunPower: 3.4,
    ambient: 2.0,
    exposure: 0.95,
    fogDensity: 0.00085,
    skySun: [-0.5, 0.85, -1],
    time: '14:15',
  },
});
