import type { Atmosphere, Quality, SaveData } from '../core/types.js';
import { daylight, PHASE_HOURS } from '../core/Daylight.js';
import type { SaveStore } from '../core/SaveStore.js';
import { signOut } from './Login.js';
import { element } from './dom.js';

export interface SettingsHooks {
  quality(quality: Quality): void;
  /** A time of day was picked: solo, the clock jumps to it. */
  atmosphere(atmosphere: Atmosphere): void;
  sound(on: boolean): void;
  voices(mode: SaveData['voice']): void;
  sensitivity(look: number, aim: number): void;
  voiceChat(mode: SaveData['voiceChat']): void;
  passive(on: boolean): void;
  signOut(): void;
  notice(text: string): void;
}

/**
 * What the settings do before the city is there: they are kept, and the game starts with
 * them. The game takes the form over (`hooks`) once it is built.
 */
export function keptSettings(save: SaveStore, notice: (text: string) => void): SettingsHooks {
  return {
    quality: (quality) => save.write({ quality }),
    atmosphere: (atmosphere) => {
      if (save.online) notice("Online the time is everyone's. The clock runs on its own.");
      else save.write({ hour: PHASE_HOURS[atmosphere] });
    },
    sound: (sound) => save.write({ sound }),
    voices: (voice) => save.write({ voice }),
    sensitivity: (sensitivity, aimSensitivity) => save.write({ sensitivity, aimSensitivity }),
    voiceChat: (voiceChat) => save.write({ voiceChat }),
    // The game reads the switch when it joins the world.
    passive: () => undefined,
    signOut: () => void signOut(),
    notice,
  };
}

/**
 * One settings form for the whole game. The main menu and the pause menu each have a
 * place for it; it moves to whichever is showing, so both always agree.
 */
export class Settings {
  private readonly root = element('settings');
  private readonly look = element<HTMLInputElement>('sensitivity');
  private readonly aim = element<HTMLInputElement>('aim-sensitivity');
  /** Who acts on a change: the menu until the city is built, then the game. */
  hooks: SettingsHooks;
  constructor(data: SaveData, hooks: SettingsHooks) {
    this.hooks = hooks;
    const quality = element<HTMLSelectElement>('quality');
    quality.value = data.quality;
    quality.addEventListener('change', () => this.hooks.quality(quality.value as Quality));
    const time = element<HTMLSelectElement>('time-setting');
    time.value = daylight(data.hour).phase;
    time.addEventListener('change', () => this.hooks.atmosphere(time.value as Atmosphere));
    const sound = element<HTMLInputElement>('sound');
    sound.checked = data.sound;
    sound.addEventListener('change', () => this.hooks.sound(sound.checked));
    const voices = element<HTMLSelectElement>('voice-setting');
    voices.value = data.voice;
    voices.addEventListener('change', () => this.hooks.voices(voices.value as SaveData['voice']));
    this.look.value = String(data.sensitivity);
    this.aim.value = String(data.aimSensitivity);
    const slide = () => {
      this.showSensitivity();
      this.hooks.sensitivity(Number(this.look.value), Number(this.aim.value));
    };
    this.look.addEventListener('input', slide);
    this.aim.addEventListener('input', slide);
    this.showSensitivity();
    const voiceChat = element<HTMLSelectElement>('voice-chat-mode');
    voiceChat.value = data.voiceChat;
    voiceChat.addEventListener('change', () =>
      this.hooks.voiceChat(voiceChat.value as SaveData['voiceChat']),
    );
    const passive = element<HTMLInputElement>('passive-mode');
    passive.addEventListener('change', () => this.hooks.passive(passive.checked));
    element('sign-out').addEventListener('click', () => this.hooks.signOut());
    element('fullscreen-button').addEventListener('click', () => {
      const request = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
      void request.catch(() => this.hooks.notice('Your browser could not enter fullscreen.'));
    });
    document.addEventListener('fullscreenchange', () => {
      element('fullscreen-button').textContent = document.fullscreenElement
        ? 'EXIT FULLSCREEN'
        : 'FULLSCREEN';
    });
  }
  /** Signed-in players see their account and the online options. */
  account(name: string | null, email: string | null) {
    element('online-settings').classList.toggle('hidden', !name);
    element('account-name').textContent = name ?? '';
    element('account-email').textContent = email ?? '';
  }
  /** Put the form inside a menu's settings area. */
  mount(id: string) {
    const place = element(id);
    if (this.root.parentElement !== place) place.append(this.root);
  }
  setSound(on: boolean) {
    element<HTMLInputElement>('sound').checked = on;
  }
  private showSensitivity() {
    element('sensitivity-value').textContent = `${Math.round(Number(this.look.value) * 100)}%`;
    element('aim-sensitivity-value').textContent = `${Math.round(Number(this.aim.value) * 100)}%`;
  }
}
