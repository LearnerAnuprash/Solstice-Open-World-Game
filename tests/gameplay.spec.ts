import { test, expect, type Page } from '@playwright/test';

const state = (page: Page) => page.evaluate(() => window.solstice!.getState());

/** Everyone starts with their fists; tests that need guns put them in the save first. */
async function seed(page: Page, extra: Record<string, unknown> = {}) {
  await page.addInitScript((extra) => {
    if (!localStorage.getItem('solstice.save.v1')) {
      localStorage.setItem(
        'solstice.save.v1',
        JSON.stringify({ quality: 'low', sound: false, ...extra }),
      );
    }
  }, extra);
}
/** The main menu builds the city behind it; ENTER GAME lights up once it is ready. */
async function menuReady(page: Page) {
  await expect(page.locator('#menu-play')).toBeEnabled({ timeout: 90_000 });
  await expect(page.locator('#error')).toBeHidden();
}
/** Menu, then the character creator, then the world. */
async function loadGame(page: Page, extra: Record<string, unknown> = {}) {
  await seed(page, extra);
  await page.goto('/');
  await menuReady(page);
  await page.locator('#menu-play').click();
  await expect(page.locator('#welcome')).toBeVisible();
  await page.locator('#play-button').click();
  await expect.poll(async () => (await state(page)).started).toBe(true);
}
/** Rounds per weapon slot, as saved: 0 knuckles, 1 pistol, 2 rifle, 3 shotgun, 4 SMG, 5 sniper, 6 bazooka. */
const ammo = (rounds: Record<number, number>) =>
  Array.from({ length: 10 }, (_, slot) => rounds[slot] ?? 0);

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
  // The map shows only while Tab is held, and the world keeps going behind it.
  const before = (await state(page)).elapsed;
  await page.keyboard.down('Tab');
  await expect(page.locator('#map-overlay')).toBeVisible();
  await expect.poll(async () => (await state(page)).mapOpen).toBe(true);
  await expect.poll(async () => (await state(page)).elapsed).toBeGreaterThan(before + 0.2);
  await page.keyboard.up('Tab');
  await expect(page.locator('#map-overlay')).toBeHidden();
  expect((await state(page)).mapOpen).toBe(false);
  await page.keyboard.press('m');
  await expect.poll(async () => (await state(page)).race.active).toBe(false);
  expect(errors).toEqual([]);
  expect(remoteRequests).toEqual([]);
});

test('mouse look, pointer capture, vertical view, wheel equipment and release work', async ({
  page,
}) => {
  await loadGame(page, { weapons: [1], ammo: ammo({ 1: 36 }) });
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
  // Mouse sensitivity is a setting too, and starts lower than it used to.
  await expect(page.locator('#sensitivity')).toHaveValue('0.55');
  await page.locator('#sensitivity').fill('0.3');
  await expect(page.locator('#sensitivity-value')).toHaveText('30%');
  await page.reload();
  await menuReady(page);
  expect((await state(page)).atmosphere).toBe('night');
  expect((await state(page)).quality).toBe('low');
  await page.locator('#menu-settings').click();
  await expect(page.locator('#sensitivity')).toHaveValue('0.3');
  await page.addInitScript(() =>
    localStorage.setItem(
      'solstice.save.v1',
      JSON.stringify({ quality: 'low', atmosphere: '<invalid>', distance: -5, bestTime: 'bad' }),
    ),
  );
  await page.reload();
  await menuReady(page);
  expect((await state(page)).atmosphere).toBe('sunset');
  await expect(page.locator('#error')).toBeHidden();
});

test('a new player has only fists, and nothing is free', async ({ page }) => {
  await loadGame(page);
  const start = await state(page);
  expect(start.cash).toBe(500);
  expect(start.weapon).toBe('FISTS');
  expect(start.unlockedWeapons).toEqual(['FISTS']);
  await page.keyboard.press('e');
  await page.keyboard.press('2');
  await page.mouse.wheel(0, 150);
  expect((await state(page)).weapon).toBe('FISTS');
});

test('weapon equipment, firing, reloading, stamina and corner meters work through controls', async ({
  page,
}) => {
  await loadGame(page, {
    weapons: [0, 1, 2, 3, 4, 5, 6],
    ammo: ammo({ 1: 132, 2: 390, 3: 70, 4: 440, 5: 45, 6: 9 }),
  });
  await page.keyboard.press('e');
  await expect(page.locator('#health-meter')).toBeVisible();
  // Number keys follow the weapons carried, fists first.
  for (const [key, name] of [
    ['1', 'FISTS'],
    ['2', 'BRASS KNUCKLES'],
    ['3', 'PISTOL'],
    ['4', 'SMG'],
    ['5', 'SHOTGUN'],
    ['6', 'ASSAULT RIFLE'],
    ['7', 'SNIPER RIFLE'],
    ['8', 'BAZOOKA'],
  ]) {
    await page.keyboard.press(key);
    await expect.poll(async () => (await state(page)).weapon).toBe(name);
  }
  await page.keyboard.press('4');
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
  await menuReady(page);
  expect((await state(page)).started).toBe(false);
  await page.locator('#menu-play').click();
  await expect(page.locator('#appearance-stage')).toBeVisible();
  const choose = (option: string, value: string) =>
    page.locator(`#welcome [data-option="${option}"] button[data-value="${value}"]`).click();
  await choose('body', 'female');
  await choose('complexion', 'dark');
  await choose('hair', 'buns');
  await choose('hairColor', 'auburn');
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
  await menuReady(page);
  for (const [option, value] of Object.entries(chosen))
    await expect(
      page.locator(`#welcome [data-option="${option}"] button[data-value="${value}"]`),
    ).toHaveAttribute('aria-pressed', 'true');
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

test('scope and left fire work together, wheel changes weapons, and vitals stay under the radar', async ({
  page,
}) => {
  await loadGame(page, { weapons: [5, 6], ammo: ammo({ 5: 45, 6: 9 }) });
  await page.keyboard.press('e');
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).weapon).toBe('SNIPER RIFLE');
  await page.mouse.move(500, 400);
  const before = await page.locator('#health-meter').boundingBox();
  expect(before!.x).toBeLessThan(60);
  expect(before!.y).toBeGreaterThan(700 - 120);
  expect(before!.height).toBeGreaterThanOrEqual(6);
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
  expect(await page.locator('#health-meter').boundingBox()).toEqual(before);
});
