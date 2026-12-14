import './style.css';
import { ReferenceAssetError } from './assets/ReferenceAssets.js';
import { Game } from './game/Game.js';
import { element } from './ui/HUD.js';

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
  try {
    // Allow the browser to paint the loading state before generating the city.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const game = new Game();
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
void bootstrap();
