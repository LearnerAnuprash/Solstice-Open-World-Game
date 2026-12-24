import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { City } from '../src/world/City.js';
import { MISSIONS } from '../server/coop.js';
import { BRIEFINGS, circleOf, inCircle, recordingFile, timeline } from '../shared/briefings.js';
import { RECORDINGS } from '../shared/recordings.js';
import { CAST } from '../src/game/Cast.js';
import { clear, stageAt } from '../src/game/Staging.js';
import { LIPS, jawDrop, partLips } from '../src/entities/Mouth.js';
import { withoutPainting } from './helpers/city.js';
import { readModel } from './helpers/reference.js';

let city: City;
test.beforeAll(() => {
  withoutPainting(() => {
    city = new City(new THREE.Scene());
  });
});

test('every mission is given out by somebody, in a scene of a sensible length', () => {
  for (const job of MISSIONS) {
    const briefing = BRIEFINGS[job.id];
    expect(briefing, job.id).toBeTruthy();
    expect(CAST[briefing!.who], briefing!.who).toBeTruthy();
    const { lines, seconds } = timeline(briefing!);
    expect(seconds, job.id).toBeGreaterThan(8);
    expect(seconds, job.id).toBeLessThan(40);
    for (const [i, line] of lines.entries())
      expect(line.start, job.id).toBeGreaterThan(i ? lines[i - 1]!.end : 0);
    // The place it is about is shown at least from somewhere, or somebody's face is.
    expect(new Set(lines.map((l) => l.shot)).size, job.id).toBeGreaterThan(1);
  }
});

for (const job of MISSIONS.filter((m) => !m.race))
  test(`${job.title}: room for whoever gives it out and a crew of four`, () => {
    const floor = city.groundAt(job.start.x, job.start.z, 50);
    const { giver, crew } = stageAt(city, job.start);
    for (const [i, p] of [giver, ...crew].entries())
      expect(clear(city, p, floor), `${i ? `crew ${i}` : 'giver'} at ${p.x}, ${p.z}`).toBe(true);
    // Nobody is stood outside the circle they had to be in.
    for (const p of [giver, ...crew]) expect(inCircle(job, p)).toBe(true);
    expect(circleOf(job)).toBe(6);
  });

test('what a briefing shows standing there is what the mission brings', () => {
  for (const job of MISSIONS) {
    const { prop, place } = BRIEFINGS[job.id]!;
    if (!prop) continue;
    const cars = (job.script?.stages ?? []).flatMap((stage) => stage.vehicles ?? []);
    const { kind, color, angle } = prop;
    expect(cars, job.id).toContainEqual(
      expect.objectContaining({ kind, color, angle, x: place.x, z: place.z }),
    );
  }
});

test('every recording listed is there, and is sound', () => {
  let count = 0;
  for (const [voice, lines] of Object.entries(RECORDINGS))
    for (const [text, seconds] of Object.entries(lines)) {
      const file = `public/assets/voices/${recordingFile(voice, text)}`;
      expect(existsSync(file), `${voice}: ${text}`).toBe(true);
      expect(readFileSync(file).length, text).toBeGreaterThan(2000);
      expect(seconds, text).toBeGreaterThan(0.25);
      count++;
    }
  expect(count).toBeGreaterThan(0);
});

for (const [body, file] of [
  ['male', 'Superhero_Male_FullBody'],
  ['female', 'Superhero_Female_FullBody'],
] as const)
  test(`a ${body} mouth parts at the lips, and nowhere else`, async () => {
    const { scene } = await readModel(`public/assets/characters/${file}.gltf`);
    let head: THREE.BufferGeometry | null = null;
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh && /superhero/i.test(o.name)) head = o.geometry;
    });
    const line = LIPS[body];
    /** How much of the front of the face (m, top to bottom) looks into the mouth. */
    const gap = (open: number, x: number) => {
      const geometry = head!.clone();
      const at = geometry.getAttribute('position');
      for (let i = 0; i < at.count; i++)
        at.setY(i, at.getY(i) + open * jawDrop(line, at.getX(i), at.getY(i), at.getZ(i)));
      if (open) geometry.setIndex(partLips(head!, line));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      );
      const ray = new THREE.Raycaster();
      let deep = 0;
      for (let y = line.hole + 0.01; y > line.hole - 0.025; y -= 0.0005) {
        ray.set(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1));
        if ((ray.intersectObject(mesh)[0]?.point.z ?? 0) < 0.08) deep += 0.0005;
      }
      return deep;
    };
    for (const x of [0.001, 0.007]) {
      expect(gap(0, x)).toBeLessThan(0.003);
      expect(gap(0.5, x)).toBeGreaterThan(0.003);
      expect(gap(1, x)).toBeGreaterThan(0.007);
    }
    // The cheeks, the nose and the neck stay whole.
    for (const [x, y, z] of [
      [0.045, line.y, 0.06],
      [0, line.y + 0.03, 0.11],
      [0, line.y - 0.1, 0.05],
    ] as const)
      expect(Math.abs(jawDrop(line, x, y, z))).toBeLessThan(0.001);
  });
