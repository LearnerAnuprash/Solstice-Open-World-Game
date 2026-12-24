import '@fontsource-variable/jost/wght.css';
import './style.css';
import { ReferenceAssetError } from './assets/ReferenceAssets.js';
import { Game, MENU_FLAG, SOLO_FLAG } from './game/Game.js';
import { element } from './ui/dom.js';
import { api, type WorldChoice } from './net/Api.js';
import { SaveStore } from './core/SaveStore.js';
import { Settings, keptSettings } from './ui/Settings.js';
import { Loader, LOADING_STEPS, painted } from './ui/Loader.js';
import { signIn } from './ui/Login.js';
import { Menu } from './ui/Menu.js';
import { showVisitors } from './ui/Visitors.js';

declare global {
  interface Window {
    solstice?: {
      getState: () => ReturnType<Game['getDiagnostics']>;
      teleport: Game['debugTeleport'];
      game: Game;
    };
  }
}

/** Built by `npm run build:itch`: a solo edition hosted on itch.io, with no game server behind it. */
const ITCH = import.meta.env.MODE === 'itch';
const ONLINE_SITE = 'https://solstice.social';

/** Flags left by leaving the world: they last for the one reload that follows. */
function takeFlag(key: string) {
  try {
    const value = sessionStorage.getItem(key) === '1';
    sessionStorage.removeItem(key);
    return value;
  } catch {
    return false;
  }
}

async function bootstrap() {
  element('reload-button').addEventListener('click', () => location.reload());
  const solo = takeFlag(SOLO_FLAG);
  takeFlag(MENU_FLAG);
  try {
    // With a game server behind this page, sign in first; without one, play solo.
    // Someone who left a solo game returns to the menu without signing in.
    const config = ITCH ? null : await api.config();
    // Only a game server counts visitors (anything else would answer 404).
    if (config) void showVisitors();
    const session = config ? await signIn(config, solo) : null;
    const menu = new Menu({
      username: session?.account.username ?? null,
      online: config?.online ?? 0,
    });
    if (!config) showOfflineNote();
    else if (!session) showSoloNote();
    const save = new SaveStore();
    save.online = !!session;
    const settings = new Settings(
      save.data,
      keptSettings(save, (text) => menu.note(text)),
    );
    settings.account(session?.account.username ?? null, session?.account.email ?? null);
    menu.onSettings = () => settings.mount('menu-settings-mount');
    menu.voice = () =>
      element<HTMLSelectElement>('voice-chat-mode').value as SaveStore['data']['voiceChat'];
    menu.show();
    const loading = element('loading');
    loading.classList.add('fade-out');
    setTimeout(() => loading.classList.add('hidden'), 500);
    // Nothing of the city is built until the player asks for it, so the menu stays quick.
    const loader = new Loader();
    let game: Game | null = null;
    let entering = false;
    menu.onPlay = (world) => {
      if (entering) return;
      entering = true;
      void enter(world)
        .catch(failed)
        .finally(() => (entering = false));
    };
    const enter = async (world: WorldChoice | null) => {
      if (!game) {
        loader.show(world?.name ?? 'Bay City', !!session?.account.profile);
        menu.hide();
        loader.step('streets', 0);
        await painted();
        game = new Game(session, settings);
        loader.step('streets', 1);
        if (import.meta.env.DEV) expose(game);
        game.onCreatorBack = () => menu.show();
        await game.initialize((step, fraction) => loader.step(step, fraction));
      }
      if (world) game.world = world.id;
      // The look is chosen once: players who have one go straight into the world.
      if (game.choosesLook) {
        menu.hide();
        game.showCreator();
        loader.hide();
        return;
      }
      if (session) {
        loader.show(world?.name ?? 'Bay City', true);
        for (const { id } of LOADING_STEPS) loader.step(id, id === 'joining' ? 0.3 : 1);
        menu.hide();
        const failure = await game.join();
        if (failure) menu.refused(failure);
      }
      loader.hide();
    };
  } catch (error) {
    failed(error);
  }
}
function expose(game: Game) {
  window.solstice = Object.freeze({
    getState: () => game.getDiagnostics(),
    teleport: (x: number, z: number, y?: number, angle?: number) =>
      game.debugTeleport(x, z, y, angle),
    game,
  });
}
function failed(error: unknown) {
  console.error('Unable to start Solstice:', error);
  for (const id of ['loading', 'menu', 'entering']) element(id).classList.add('hidden');
  element('error-message').textContent =
    error instanceof ReferenceAssetError
      ? 'The game’s models could not be loaded. Reload to retry. If this continues, check that the game’s assets folder is included alongside the site.'
      : 'Solstice needs a browser with WebGL 2 and hardware acceleration. Try a current Chrome, Edge, or Firefox browser, enable graphics acceleration, then reload.';
  element('error').classList.remove('hidden');
}
/** Without a reachable game server there is no sign-in; say so instead of skipping it silently. */
function showOfflineNote() {
  const note = element('offline-note');
  if (ITCH) {
    note.append(
      'Solo edition: your progress is saved in this browser. Play online with friends at ',
      Object.assign(document.createElement('a'), {
        className: 'menu-link',
        href: ONLINE_SITE,
        target: '_blank',
        rel: 'noopener',
        textContent: 'solstice.social',
      }),
      '.',
    );
  } else if (import.meta.env.DEV) {
    note.append(
      'Solo mode: no game server is running, so sign-in and multiplayer are off. Run ',
      Object.assign(document.createElement('code'), { textContent: 'npm run dev:online' }),
      ' to play online.',
    );
  } else {
    note.textContent =
      'Online play is unavailable right now, so you are playing solo on this device.';
  }
  note.classList.remove('hidden');
}
/** Back in the menu after a solo game, with a way to sign in again. */
function showSoloNote() {
  const note = element('offline-note');
  const link = Object.assign(document.createElement('button'), {
    type: 'button',
    className: 'menu-link',
    textContent: 'Sign in to play online',
  });
  link.addEventListener('click', () => location.reload());
  note.append('Playing solo on this device. ', link);
  note.classList.remove('hidden');
}
void bootstrap();
