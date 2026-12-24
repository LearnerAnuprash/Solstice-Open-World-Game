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
/** The menu is up at once: nothing of the city is built before ENTER GAME. */
async function menuReady(page: Page) {
  await expect(page.locator('#menu-play')).toBeVisible();
  await expect(page.locator('#loading')).toBeHidden();
  await expect(page.locator('#error')).toBeHidden();
}
/** ENTER GAME, the loader, then the character creator. */
async function toCreator(page: Page) {
  await page.locator('#menu-play').click();
  await expect(page.locator('#entering')).toBeVisible();
  await expect(page.locator('#welcome')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('#entering')).toBeHidden();
  await expect(page.locator('#error')).toBeHidden();
}
/** Menu, then the character creator, then the world. */
async function loadGame(page: Page, extra: Record<string, unknown> = {}) {
  await seed(page, extra);
  await page.goto('/');
  await menuReady(page);
  expect(await page.evaluate(() => window.solstice === undefined)).toBe(true);
  await toCreator(page);
  await page.locator('#play-button').click();
  await expect.poll(async () => (await state(page)).started).toBe(true);
}
/** Rounds per weapon slot, as saved: 0 knuckles, 1 pistol, 2 rifle, 3 shotgun, 4 SMG, 5 sniper, 6 bazooka. */
const ammo = (rounds: Record<number, number>) =>
  Array.from({ length: 10 }, (_, slot) => rounds[slot] ?? 0);

test('drive, walk, re-enter, map, clock and pause work without runtime errors or remote assets', async ({
  page,
}) => {
  // Getting out and in again is acted out, which is slow going in a software renderer.
  test.setTimeout(180_000);
  const errors: string[] = [],
    remoteRequests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const origin = new URL(test.info().project.use.baseURL!).origin;
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin)
      remoteRequests.push(request.url());
  });
  await loadGame(page);
  const initial = await state(page);
  // The city's own, and whichever of those at the kerb are near.
  expect(initial.cars).toBeGreaterThanOrEqual(114);
  expect(initial.referenceAssetsReady).toBe(true);
  expect(initial.animationClips).toBe(43);
  expect(initial.creatures).toBe(16);
  expect(initial.villageHouses).toBeGreaterThan(8);
  expect(initial.referenceVehicles).toBeGreaterThanOrEqual(8);
  expect(initial.vehicleTypes).toHaveLength(19);
  expect(initial.landmarks.filter((l) => l.kind === 'hospital')).toHaveLength(2);
  expect(initial.pedestrians).toBe(480);
  expect(initial.buildings).toBeGreaterThan(244);
  await page.keyboard.down('w');
  await expect.poll(async () => (await state(page)).speed).toBeGreaterThan(8);
  await page.keyboard.up('w');
  expect((await state(page)).position.z).toBeLessThan(initial.position.z - 1);
  // Pull up first: getting out at speed is a jump.
  await page.keyboard.down('Space');
  await expect.poll(async () => (await state(page)).speed).toBeLessThan(1);
  await page.keyboard.up('Space');
  await page.keyboard.press('e');
  await expect.poll(async () => (await state(page)).mode).toBe('walking');
  await expect.poll(async () => (await state(page)).boarding).toBe(false);
  const onFoot = await state(page);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await state(page)).characterHeight).toBeGreaterThan(0.5);
  await page.keyboard.down('w');
  await expect.poll(async () => (await state(page)).position.z).toBeLessThan(onFoot.position.z - 1);
  await page.keyboard.up('w');
  // R reloads now: on foot with bare hands it does nothing, and nobody is moved.
  const beforeR = (await state(page)).position;
  await page.keyboard.press('r');
  await page.keyboard.press('m');
  expect((await state(page)).position).toEqual(beforeR);
  await page.keyboard.press('e');
  // Walking round and opening the door takes 1.3 s of the game: many frames when drawn in software.
  await expect.poll(async () => (await state(page)).mode, { timeout: 60_000 }).toBe('driving');
  // The clock runs while playing, and its time shows on the radar.
  const hour = (await state(page)).hour;
  await expect.poll(async () => (await state(page)).hour).toBeGreaterThan(hour);
  await expect(page.locator('#clock')).toHaveText(/^\d\d:\d\d$/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause')).toBeVisible();
  const paused = await state(page);
  await page.keyboard.down('w');
  await page.waitForTimeout(450);
  await page.keyboard.up('w');
  expect((await state(page)).position).toEqual(paused.position);
  // Solo, the clock stops with the game.
  expect((await state(page)).hour).toBe(paused.hour);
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
  // The settings are there to change before anything is loaded.
  await page.locator('#menu-settings').click();
  await expect(page.locator('#sensitivity')).toHaveValue('0.3');
  await page.locator('#sensitivity').fill('0.4');
  await page.locator('#menu-back').click();
  await toCreator(page);
  // Picking a time of day moved the solo clock there, and it was kept.
  expect((await state(page)).atmosphere).toBe('night');
  expect((await state(page)).hour).toBeLessThan(1);
  expect((await state(page)).quality).toBe('low');
  await expect(page.locator('#sensitivity')).toHaveValue('0.4');
  await page.addInitScript(() =>
    localStorage.setItem(
      'solstice.save.v1',
      JSON.stringify({ quality: 'low', atmosphere: '<invalid>', distance: -5, bestTime: 'bad' }),
    ),
  );
  await page.reload();
  await menuReady(page);
  await toCreator(page);
  // A new solo game starts at nine in the morning.
  expect((await state(page)).hour).toBe(9);
  expect((await state(page)).atmosphere).toBe('day');
  await expect(page.locator('#error')).toBeHidden();
});

test('the menu rolls the credits and links to the repository and Patreon', async ({ page }) => {
  await seed(page);
  await page.goto('/');
  await menuReady(page);
  const repo = 'https://github.com/LearnerAnuprash/Solstice-Open-World-Game';
  const patreon = 'https://www.patreon.com/c/anuprash';
  await expect(page.locator('#menu .star-button')).toHaveAttribute('href', repo);
  await expect(page.locator('#menu .patreon-button')).toHaveAttribute('href', patreon);
  await expect(page.locator('#menu .support')).toContainText('Every dollar counts');
  // The keyboard opens the credits, and Escape comes back to the same entry.
  await page.locator('#menu-credits').focus();
  await page.keyboard.press('Enter');
  const credits = page.locator('#game-credits');
  await expect(credits).toBeVisible();
  // CC BY needs each author named, with the license.
  for (const author of ['vicent091036', 'PuKkBuMXDD', 'David Sirera', 'Grzybek'])
    await expect(credits).toContainText(author);
  await expect(credits.locator('a[href*="creativecommons.org/licenses/by/3.0"]')).toHaveCount(1);
  await expect(credits.locator('.star-button')).toHaveAttribute('href', repo);
  await expect(credits.locator('.patreon-button')).toHaveAttribute('href', patreon);
  await page.keyboard.press('Escape');
  await expect(credits).toBeHidden();
  await expect(page.locator('#menu-credits')).toBeFocused();
  await page.locator('#menu-privacy').click();
  await expect(page.locator('#privacy')).toBeVisible();
  await page.locator('#privacy-back').click();
  await expect(page.locator('#privacy')).toBeHidden();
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

test('the gun shop sells guns empty, ammunition by the magazine, and a cheaper kit', async ({
  page,
}) => {
  await loadGame(page);
  const counter = (await state(page)).venues.find((v) => v.kind === 'gunshop')!.counter;
  await page.keyboard.press('e');
  await expect.poll(async () => (await state(page)).mode).toBe('walking');
  await page.evaluate(({ x, z }) => window.solstice!.teleport(x, z, undefined, Math.PI), counter);
  await expect.poll(async () => (await state(page)).prompt).toContain('weapons and ammunition');
  await page.keyboard.press('e');
  await expect(page.locator('#gun-shop')).toBeVisible();
  // The pistol: $400 alone, or $450 with two magazines (24 rounds, $100 bought apart).
  const gun = page.locator('#shop-offers button[data-action="gun"][data-slot="1"]');
  const kit = page.locator('#shop-offers button[data-action="kit"][data-slot="1"]');
  await expect(gun).toContainText('$400');
  await expect(kit).toContainText('24 rounds');
  await expect(kit).toContainText('$450');
  await expect(kit).toContainText('Save $50');
  // Magazines alone are for a gun you own. Picking an offer only shows it: BUY takes the money.
  await expect(page.locator('#shop-offers button[data-pack="1"]')).toBeDisabled();
  await gun.click();
  await kit.click();
  expect((await state(page)).cash).toBe(500);
  await page.locator('#shop-buy').click();
  await expect.poll(async () => (await state(page)).cash).toBe(50);
  let now = await state(page);
  expect(now.weapon).toBe('PISTOL');
  expect([now.ammo, now.reserve]).toEqual([12, 12]);
  // Owned: one magazine is $55, more than is left.
  const one = page.locator('#shop-offers button[data-action="ammo"][data-slot="1"][data-pack="1"]');
  const two = page.locator('#shop-offers button[data-action="ammo"][data-slot="1"][data-pack="2"]');
  await expect(one).toContainText('$55');
  await expect(two).toContainText('$100');
  await one.click();
  await expect(page.locator('#shop-buy')).toBeDisabled();
  await expect(gun).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('#gun-shop')).toBeHidden();
  now = await state(page);
  expect(now.ownedWeapons).toEqual([1]);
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
  await page.keyboard.press('r');
  await expect.poll(async () => (await state(page)).reloading).toBeGreaterThan(0);
  await expect.poll(async () => (await state(page)).ammo).toBe(40);
  // A calm walk (2.5 m/s) until Shift is held.
  await page.keyboard.down('w');
  await expect.poll(async () => (await state(page)).speed).toBeGreaterThan(2);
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
  await toCreator(page);
  expect((await state(page)).started).toBe(false);
  await expect(page.locator('#appearance-stage')).toBeVisible();
  const choose = (option: string, value: string) =>
    page.locator(`#welcome [data-option="${option}"] button[data-value="${value}"]`).click();
  await choose('body', 'female');
  await choose('complexion', 'dark');
  await choose('hair', 'buns');
  await choose('hairColor', 'auburn');
  await choose('outfit', 'denim');
  const chosen = {
    body: 'female',
    complexion: 'dark',
    hair: 'buns',
    hairColor: 'auburn',
    beard: false,
    outfit: 'denim',
  };
  await expect.poll(async () => (await state(page)).appearance).toEqual(chosen);
  await page.locator('#play-button').click();
  await expect(page.locator('#welcome')).toBeHidden();
  await expect(page.locator('#vehicle-name')).toHaveText('VARENNE AXIS');
  await page.keyboard.press('e');
  await expect.poll(async () => (await state(page)).mode).toBe('walking');
  expect((await state(page)).appearance).toEqual(chosen);
  await expect.poll(async () => (await state(page)).visibleReferencePedestrians).toBeGreaterThan(0);
  await page.reload();
  await menuReady(page);
  await toCreator(page);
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
  await menuReady(page);
  await page.locator('#menu-play').click();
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

test('three outfits to start; the clothes shop sells the rest and puts on the ones you have', async ({
  page,
}) => {
  // Two loads of the world, one to buy and one to see it kept.
  test.setTimeout(300_000);
  await loadGame(page, { cash: 2000 });
  // Only the starters are offered in the creator, and nothing is owned yet.
  const start = await state(page);
  expect(start.ownedOutfits).toEqual([]);
  expect(start.mannequins).toBeGreaterThanOrEqual(7);
  const shop = start.venues.find((v) => v.kind === 'clothes')!;
  expect(shop).toBeTruthy();
  await page.keyboard.press('e');
  await expect.poll(async () => (await state(page)).mode).toBe('walking');
  await page.evaluate(
    ({ x, z }) => window.solstice!.teleport(x, z, undefined, Math.PI),
    shop.counter,
  );
  await expect.poll(async () => (await state(page)).prompt).toContain('outfits');
  await page.keyboard.press('e');
  await expect(page.locator('#clothes-rack')).toBeVisible();
  expect((await state(page)).rack).toBe(true);
  // Every outfit is on the rails: the three starters to wear, the rest at their prices.
  await expect(page.locator('#rack-list li')).toHaveCount(10);
  await expect(page.locator('#rack-list li[data-id="tunic"] button')).toContainText('Wearing');
  // Trying on changes nothing that is kept; closing puts your own clothes back.
  const wanted = page.locator('#rack-buy');
  await page.locator('#rack-list li[data-id="warden"] button').click();
  await expect(page.locator('#rack-outfit')).toHaveText('Golden Warden');
  expect((await state(page)).outfit).toBe('tunic');
  // Too dear: the Nightstalker costs more than there is.
  await page.locator('#rack-list li[data-id="nightstalker"] button').click();
  await expect(wanted).toBeDisabled();
  await page.locator('#rack-list li[data-id="olive"] button').click();
  await wanted.click();
  await expect.poll(async () => (await state(page)).cash).toBe(1700);
  const bought = await state(page);
  expect(bought.ownedOutfits).toEqual(['olive']);
  expect(bought.outfit).toBe('olive');
  // With no wardrobe at home, the shop is where clothes you have are put on again.
  await page.locator('#rack-list li[data-id="tunic"] button').click();
  await wanted.click();
  await expect.poll(async () => (await state(page)).outfit).toBe('tunic');
  await page.locator('#rack-list li[data-id="olive"] button').click();
  await wanted.click();
  await expect.poll(async () => (await state(page)).outfit).toBe('olive');
  await page.keyboard.press('Escape');
  await expect(page.locator('#clothes-rack')).toBeHidden();
  // Kept across a reload, offline.
  await page.reload();
  await menuReady(page);
  await toCreator(page);
  await page.locator('#play-button').click();
  await expect.poll(async () => (await state(page)).started).toBe(true);
  const again = await state(page);
  expect(again.ownedOutfits).toEqual(['olive']);
  expect(again.outfit).toBe('olive');
  expect(again.cash).toBe(1700);
});

test('Dr. Krosto is at work in his lab and talks to visitors', async ({ page }) => {
  await loadGame(page);
  const lab = (await state(page)).venues.find((v) => v.kind === 'lab')!;
  expect(lab).toBeTruthy();
  await page.keyboard.press('e');
  await expect.poll(async () => (await state(page)).mode).toBe('walking');
  await page.evaluate(({ x, z }) => window.solstice!.teleport(x, z - 3, undefined, 0), lab.door);
  await expect.poll(async () => (await state(page)).krosto?.visible).toBe(true);
  const krosto = (await state(page)).krosto!;
  expect(['mix', 'hood', 'eat', 'board']).toContain(krosto.activity);
  // Walk up to him: E has a word with him.
  await page.evaluate(
    ({ x, z }) => window.solstice!.teleport(x, z + 1.6, undefined, 0),
    (await state(page)).krosto!,
  );
  await expect.poll(async () => (await state(page)).prompt).toBe('Talk to Dr. Krosto');
});
