import { test, expect, type Page } from '@playwright/test';

const state = (page: Page) => page.evaluate(() => window.solstice!.getState());

async function loadGame(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('solstice.save.v1')) {
      localStorage.setItem('solstice.save.v1', JSON.stringify({ quality: 'low', sound: false }));
    }
  });
  await page.goto('/');
  await expect(page.locator('#loading')).toHaveClass(/hidden/, { timeout: 60_000 });
  await expect(page.locator('#error')).toBeHidden();
  await page.locator('#play-button').click();
  await expect.poll(async () => (await state(page)).started).toBe(true);
}

test('drive, walk, re-enter, race, map and pause work without runtime errors or remote assets', async ({
  page,
}) => {
  const errors: string[] = [],
    remoteRequests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && !request.url().startsWith('http://127.0.0.1:5173'))
      remoteRequests.push(request.url());
  });
  await loadGame(page);
  const initial = await state(page);
  expect(initial.cars).toBe(48);
  expect(initial.referenceAssetsReady).toBe(true);
  expect(initial.animationClips).toBe(43);
  expect(initial.creatures).toBe(16);
  expect(initial.villageHouses).toBeGreaterThan(8);
  expect(initial.referenceVehicles).toBeGreaterThanOrEqual(8);
  expect(initial.vehicleTypes).toHaveLength(15);
  expect(initial.landmarks.filter((l) => l.kind === 'hospital')).toHaveLength(2);
  expect(initial.pedestrians).toBe(112);
  expect(initial.buildings).toBeGreaterThan(244);
  await page.keyboard.down('w');
  await expect.poll(async () => (await state(page)).speed).toBeGreaterThan(8);
  await page.keyboard.up('w');
  expect((await state(page)).position.z).toBeLessThan(initial.position.z - 1);
  await page.keyboard.press('e');
  await expect.poll(async () => (await state(page)).mode).toBe('walking');
  const onFoot = await state(page);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await state(page)).characterHeight).toBeGreaterThan(0.5);
  await page.keyboard.down('w');
  await expect.poll(async () => (await state(page)).position.z).toBeLessThan(onFoot.position.z - 1);
  await page.keyboard.up('w');
  await page.keyboard.press('r');
  await page.keyboard.press('e');
  await expect.poll(async () => (await state(page)).mode).toBe('driving');
  await page.keyboard.press('m');
  await expect.poll(async () => (await state(page)).race.active).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause')).toBeVisible();
  const paused = await state(page);
  await page.keyboard.down('w');
  await page.waitForTimeout(450);
  await page.keyboard.up('w');
  expect((await state(page)).position).toEqual(paused.position);
  expect((await state(page)).race.remaining).toBe(paused.race.remaining);
  await page.locator('#resume-button').click();
  await page.keyboard.press('Tab');
  await expect(page.locator('#map-overlay')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.locator('#map-overlay')).toBeHidden();
  await page.keyboard.press('m');
  await expect.poll(async () => (await state(page)).race.active).toBe(false);
  expect(errors).toEqual([]);
  expect(remoteRequests).toEqual([]);
});

test('mouse look, pointer capture, vertical view, wheel equipment and release work', async ({
  page,
}) => {
  await loadGame(page);
  const initial = (await state(page)).mouse;
  // Right-drag is available even when a host browser disallows pointer lock.
  await page.mouse.move(600, 350);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(720, 410, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  await expect.poll(async () => (await state(page)).mouse.yaw).toBeLessThan(initial.yaw - 0.1);
  expect((await state(page)).mouse.pitch).toBeGreaterThan(initial.pitch + 0.05);
  await page.keyboard.press('e');
  await page.mouse.wheel(0, 150);
  await expect.poll(async () => (await state(page)).weapon).toBe('PISTOL');
  expect((await state(page)).mouse.zoom).toBe(0);
  await page.mouse.click(600, 350);
  await expect.poll(async () => (await state(page)).mouse.locked).toBe(true);
  const captured = (await state(page)).mouse.yaw;
  await page.mouse.move(760, 300, { steps: 8 });
  await expect
    .poll(async () => Math.abs((await state(page)).mouse.yaw - captured))
    .toBeGreaterThan(0.1);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await state(page)).mouse.locked).toBe(false);
  await expect(page.locator('#pause')).toBeVisible();
  await page.locator('#resume-button').click();
  await expect.poll(async () => (await state(page)).paused).toBe(false);
});

test('settings survive reload and invalid stored settings fall back safely', async ({ page }) => {
  await loadGame(page);
  await page.keyboard.press('Escape');
  await page.locator('#time-setting').selectOption('night');
  await expect.poll(async () => (await state(page)).atmosphere).toBe('night');
  await page.reload();
  await expect(page.locator('#loading')).toHaveClass(/hidden/, { timeout: 60_000 });
  expect((await state(page)).atmosphere).toBe('night');
  expect((await state(page)).quality).toBe('low');
  await page.addInitScript(() =>
    localStorage.setItem(
      'solstice.save.v1',
      JSON.stringify({ quality: 'low', atmosphere: '<invalid>', distance: -5, bestTime: 'bad' }),
    ),
  );
  await page.reload();
  await expect(page.locator('#loading')).toHaveClass(/hidden/, { timeout: 60_000 });
  expect((await state(page)).atmosphere).toBe('sunset');
  await expect(page.locator('#error')).toBeHidden();
});

test('weapon equipment, firing, reloading, stamina and corner meters work through controls', async ({
  page,
}) => {
  await loadGame(page);
  await page.keyboard.press('e');
  await expect(page.locator('#player-vitals')).toBeVisible();
  for (const [key, name] of [
    ['1', 'BRASS KNUCKLES'],
    ['2', 'PISTOL'],
    ['3', 'ASSAULT RIFLE'],
    ['4', 'SHOTGUN'],
    ['5', 'SMG'],
    ['6', 'SNIPER RIFLE'],
    ['7', 'BAZOOKA'],
  ]) {
    await page.keyboard.press(key);
    await expect.poll(async () => (await state(page)).weapon).toBe(name);
  }
  await page.keyboard.press('5');
  await page.keyboard.down('f');
  await expect.poll(async () => (await state(page)).ammo).toBeLessThan(36);
  await page.keyboard.up('f');
  await page.keyboard.press('t');
  await expect.poll(async () => (await state(page)).reloading).toBeGreaterThan(0);
  await expect.poll(async () => (await state(page)).ammo).toBe(40);
  await page.keyboard.down('w');
  await expect.poll(async () => (await state(page)).speed).toBeGreaterThan(6);
  await page.keyboard.down('Shift');
  await expect.poll(async () => (await state(page)).stamina).toBeLessThan(90);
  await expect.poll(async () => (await state(page)).speed).toBeGreaterThan(10);
  await page.keyboard.up('Shift');
  await page.keyboard.up('w');
  await page.keyboard.press('Escape');
  const paused = await state(page);
  await page.waitForTimeout(250);
  expect((await state(page)).stamina).toBe(paused.stamina);
  expect((await state(page)).ammo).toBe(paused.ammo);
});

test('appearance is selected before play, applied on foot and restored after reload', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('solstice.save.v1'))
      localStorage.setItem('solstice.save.v1', JSON.stringify({ quality: 'low', sound: false }));
  });
  await page.goto('/');
  await expect(page.locator('#loading')).toHaveClass(/hidden/, { timeout: 60_000 });
  expect((await state(page)).started).toBe(false);
  await expect(page.locator('#appearance-stage')).toBeVisible();
  await page.locator('#appearance-body').selectOption('female');
  await page.locator('#appearance-complexion').selectOption('dark');
  await page.locator('#appearance-hair').selectOption('buns');
  await page.locator('#appearance-hair-color').selectOption('auburn');
  const chosen = {
    body: 'female',
    complexion: 'dark',
    hair: 'buns',
    hairColor: 'auburn',
    beard: false,
  };
  await expect.poll(async () => (await state(page)).appearance).toEqual(chosen);
  await page.locator('#play-button').click();
  await expect(page.locator('#welcome')).toBeHidden();
  await expect(page.locator('#vehicle-name')).toHaveText('AUDI R8');
  await page.keyboard.press('e');
  await expect.poll(async () => (await state(page)).mode).toBe('walking');
  expect((await state(page)).appearance).toEqual(chosen);
  await expect.poll(async () => (await state(page)).visibleReferencePedestrians).toBeGreaterThan(0);
  await page.reload();
  await expect(page.locator('#loading')).toHaveClass(/hidden/, { timeout: 60_000 });
  await expect(page.locator('#appearance-body')).toHaveValue('female');
  await expect(page.locator('#appearance-complexion')).toHaveValue('dark');
  await expect(page.locator('#appearance-hair')).toHaveValue('buns');
  await expect(page.locator('#appearance-hair-color')).toHaveValue('auburn');
});

test('a missing reference model reports a recoverable loading error instead of starting with placeholders', async ({
  page,
}) => {
  await page.route('**/assets/characters/Superhero_Male_FullBody.bin', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#error')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#error-message')).toContainText('models could not be loaded');
  expect((await state(page)).started).toBe(false);
  await expect(page.locator('#play-button')).toBeDisabled();
});

test('scope and left fire work together, wheel changes weapons, and vitals remain fixed at top left', async ({
  page,
}) => {
  await loadGame(page);
  await page.keyboard.press('e');
  await page.keyboard.press('6');
  await page.mouse.move(500, 400);
  const before = await page.locator('#player-vitals').boundingBox();
  expect(before!.x).toBeLessThan(60);
  expect(before!.y).toBeLessThan(120);
  expect((await page.locator('#health-bar').boundingBox())!.height).toBeGreaterThanOrEqual(16);
  await page.mouse.down({ button: 'right' });
  await expect.poll(async () => (await state(page)).aiming).toBe(true);
  await expect.poll(async () => (await state(page)).cameraFov).toBeLessThan(18);
  await expect(page.locator('#scope-overlay')).toBeVisible();
  await page.mouse.down({ button: 'left' });
  await expect.poll(async () => (await state(page)).ammo).toBe(4);
  await page.mouse.up({ button: 'left' });
  expect((await state(page)).aiming).toBe(true);
  await page.mouse.up({ button: 'right' });
  await expect(page.locator('#scope-overlay')).toBeHidden();
  await expect.poll(async () => (await state(page)).cameraFov).toBeGreaterThan(58);
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await state(page)).weapon).toBe('BAZOOKA');
  expect((await state(page)).weaponAttachedToHand).toBe(true);
  expect((await state(page)).mouse.zoom).toBe(0);
  await page.keyboard.press('8');
  expect((await state(page)).weapon).toBe('BAZOOKA');
  await page.keyboard.down('w');
  await page.waitForTimeout(250);
  await page.keyboard.up('w');
  expect(await page.locator('#player-vitals').boundingBox()).toEqual(before);
});
