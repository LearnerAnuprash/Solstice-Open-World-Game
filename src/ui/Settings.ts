import type { Atmosphere, Quality, SaveData } from '../core/types.js';
import { daylight } from '../core/Daylight.js';
import { element } from './HUD.js';

export interface SettingsHooks {
  quality(quality: Quality): void;
  /** A time of day was picked: solo, the clock jumps to it. */
  atmosphere(atmosphere: Atmosphere): void;
  sound(on: boolean): void;
  voices(mode: SaveData['voice']): void;
  sensitivity(look: number, aim: number): void;
  voiceChat(mode: string): void;
  passive(on: boolean): void;
  signOut(): void;
  notice(text: string): void;
}

/**
 * One settings form for the whole game. The main menu and the pause menu each have a
 * place for it; it moves to whichever is showing, so both always agree.
 */
export class Settings {
  private readonly root = element('settings');
  private readonly look = element<HTMLInputElement>('sensitivity');
  private readonly aim = element<HTMLInputElement>('aim-sensitivity');
  constructor(data: SaveData, hooks: SettingsHooks) {
    const quality = element<HTMLSelectElement>('quality');
    quality.value = data.quality;
    quality.addEventListener('change', () => hooks.quality(quality.value as Quality));
    const time = element<HTMLSelectElement>('time-setting');
    time.value = daylight(data.hour).phase;
    time.addEventListener('change', () => hooks.atmosphere(time.value as Atmosphere));
    const sound = element<HTMLInputElement>('sound');
    sound.checked = data.sound;
    sound.addEventListener('change', () => hooks.sound(sound.checked));
    const voices = element<HTMLSelectElement>('voice-setting');
    voices.value = data.voice;
    voices.addEventListener('change', () => hooks.voices(voices.value as SaveData['voice']));
    this.look.value = String(data.sensitivity);
    this.aim.value = String(data.aimSensitivity);
    const slide = () => {
      this.showSensitivity();
      hooks.sensitivity(Number(this.look.value), Number(this.aim.value));
    };
    this.look.addEventListener('input', slide);
    this.aim.addEventListener('input', slide);
    this.showSensitivity();
    const voiceChat = element<HTMLSelectElement>('voice-chat-mode');
    voiceChat.addEventListener('change', () => hooks.voiceChat(voiceChat.value));
    const passive = element<HTMLInputElement>('passive-mode');
    passive.addEventListener('change', () => hooks.passive(passive.checked));
    element('sign-out').addEventListener('click', () => hooks.signOut());
    element('fullscreen-button').addEventListener('click', () => {
      const request = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
      void request.catch(() => hooks.notice('Your browser could not enter fullscreen.'));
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
