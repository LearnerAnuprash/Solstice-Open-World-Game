import { defineConfig } from '@playwright/test';

// No HTTP server or browser required for the simulation regressions.
export default defineConfig({
  testDir: './tests',
  testMatch: [
    'systems.spec.ts',
    'assets.spec.ts',
    'expansion.spec.ts',
    'buildings.spec.ts',
    'street.spec.ts',
    'race.spec.ts',
    'airport.spec.ts',
    'helicopter.spec.ts',
    'plane.spec.ts',
    'police.spec.ts',
    'paving.spec.ts',
    'kerb.spec.ts',
    'lighter.spec.ts',
    'tank.spec.ts',
    'taxi.spec.ts',
    'duel.spec.ts',
    'missions.spec.ts',
    'briefings.spec.ts',
    'fighting.spec.ts',
    'horses.spec.ts',
    'wildlife.spec.ts',
    'fair.spec.ts',
  ],
  workers: 1,
  reporter: 'list',
});
