import '@fontsource-variable/jost/wght.css';
import './style.css';
import { ReferenceAssetError } from './assets/ReferenceAssets.js';
import { Game } from './game/Game.js';
import { element } from './ui/HUD.js';
import { api } from './net/Api.js';
import { signIn } from './ui/Login.js';

declare global {
  interface Window {
    solstice?: {
      getState: () => ReturnType<Game['getDiagnostics']>;
      teleport: Game['debugTeleport'];
      game: Game;
    };
  }
}

async function bootstrap() {
  element('reload-button').addEventListener('click', () => location.reload());
  try {
    // With a game server behind this page, sign in first; without one, play solo.
    const config = await api.config();
    const session = config ? await signIn(config) : null;
    if (!config) showOfflineNote();
    // Allow the browser to paint the loading state before generating the city.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const game = new Game(session);
    if (import.meta.env.DEV)
      window.solstice = Object.freeze({
        getState: () => game.getDiagnostics(),
        teleport: (x: number, z: number, y?: number, angle?: number) =>
          game.debugTeleport(x, z, y, angle),
        game,
      });
    await game.initialize();
  } catch (error) {
    console.error('Unable to start Solstice:', error);
    element('loading').classList.add('hidden');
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
  if (import.meta.env.DEV) {
    note.append(
      'Solo mode: no game server is running, so sign-in and multiplayer are off. Stop this server and run ',
      Object.assign(document.createElement('code'), { textContent: 'npm run dev:online' }),
      ' instead.',
    );
  } else {
    note.textContent =
      'Online play is unavailable right now, so you are playing solo on this device.';
  }
  note.classList.remove('hidden');
}
void bootstrap();
