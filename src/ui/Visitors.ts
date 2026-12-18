import { api } from '../net/Api.js';
import { element } from './HUD.js';

/**
 * The visitor count at the top right of the sign-in and menu screens: everyone who has
 * opened the game, this browser included. Without a game server there is no count, so it
 * stays hidden.
 */
export async function showVisitors() {
  const visitors = await api.visit();
  if (visitors === null) return;
  const count = visitors.toLocaleString('en-US');
  const word = visitors === 1 ? 'VISITOR' : 'VISITORS';
  for (const id of ['auth-visitors', 'menu-visitors']) {
    const badge = element(id);
    badge.querySelector('b')!.textContent = count;
    badge.querySelector('span')!.textContent = word;
    badge.classList.remove('hidden');
  }
}
