import '@fontsource-variable/jost/wght.css';
import './style.css';
import { ReferenceAssetError } from './assets/ReferenceAssets.js';
import { Game, MENU_FLAG, SOLO_FLAG } from './game/Game.js';
import { element } from './ui/dom.js';
import { api } from './net/Api.js';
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
    menu.loading(0.04, 'Building the city…');
    menu.show();
    const loading = element('loading');
    loading.classList.add('fade-out');
    setTimeout(() => loading.classList.add('hidden'), 500);
    // Let the menu paint before the city is generated.
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 30)));
    const game = new Game(session);
    if (import.meta.env.DEV)
      window.solstice = Object.freeze({
        getState: () => game.getDiagnostics(),
        teleport: (x: number, z: number, y?: number, angle?: number) =>
          game.debugTeleport(x, z, y, angle),
        game,
      });
    menu.onSettings = () => game.settings.mount('menu-settings-mount');
    menu.onPlay = () => {
      // The look is chosen once: players who have one go straight into the world.
      if (game.choosesLook) {
        menu.hide();
        game.showCreator();
        return;
      }
      menu.loading(1, 'Joining Bay City…');
      void game.join().then((failure) => {
        if (!failure) return menu.hide();
        menu.ready();
        element('menu-play-detail').textContent = failure;
      });
    };
    game.onCreatorBack = () => menu.show();
    await game.initialize((fraction, text) => menu.loading(fraction, text));
    menu.ready();
  } catch (error) {
    console.error('Unable to start Solstice:', error);
    element('loading').classList.add('hidden');
    element('menu').classList.add('hidden');
    element('error-message').textContent =
      error instanceof ReferenceAssetError
        ? 'The game’s models could not be loaded. Reload to retry. If this continues, check that the game’s assets folder is included alongside the site.'
        : 'Solstice needs a browser with WebGL 2 and hardware acceleration. Try a current Chrome, Edge, or Firefox browser, enable graphics acceleration, then reload.';
    element('error').classList.remove('hidden');
  }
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
