import { api, ApiError, type Account, type ServerConfig } from '../net/Api.js';
import { element } from './HUD.js';

export interface Session {
  account: Account;
  config: ServerConfig;
}

interface GoogleIdentity {
  accounts: {
    id: {
      initialize(options: {
        client_id: string;
        callback: (response: { credential: string }) => void;
        ux_mode?: 'popup';
        auto_select?: boolean;
      }): void;
      renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
      disableAutoSelect(): void;
    };
  };
}
declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

function loadGoogle(): Promise<GoogleIdentity | null> {
  if (window.google) return Promise.resolve(window.google);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve(window.google ?? null);
    script.onerror = () => resolve(null);
    document.head.append(script);
  });
}

/**
 * The sign-in screen. Resolves with the signed-in account, or null when the player
 * chooses to play solo. A session cookie that is still valid skips the screen.
 */
export async function signIn(config: ServerConfig): Promise<Session | null> {
  const existing = await api.me().catch(() => null);
  if (existing) return { account: existing, config };
  const screen = element('auth');
  const form = element<HTMLFormElement>('auth-form');
  const email = element<HTMLInputElement>('auth-email');
  const password = element<HTMLInputElement>('auth-password');
  const submit = element<HTMLButtonElement>('auth-submit');
  const error = element('auth-error');
  const tabs = { login: element('auth-tab-login'), register: element('auth-tab-register') };
  let mode: 'login' | 'register' = 'login';
  element('auth-online').textContent = config.online
    ? `${config.online} PLAYER${config.online === 1 ? '' : 'S'} ONLINE`
    : 'BAY CITY';
  const setMode = (next: typeof mode) => {
    mode = next;
    tabs.login.classList.toggle('active', mode === 'login');
    tabs.register.classList.toggle('active', mode === 'register');
    tabs.login.setAttribute('aria-selected', String(mode === 'login'));
    tabs.register.setAttribute('aria-selected', String(mode === 'register'));
    password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    element('auth-hint').classList.toggle('hidden', mode === 'login');
    submit.firstChild!.textContent = mode === 'login' ? 'SIGN IN ' : 'CREATE ACCOUNT ';
    error.textContent = '';
  };
  setMode('login');
  screen.classList.remove('hidden');
  element('welcome').classList.add('hidden');
  element('loading').classList.add('hidden');
  email.focus();

  return new Promise<Session | null>((resolve) => {
    const finish = (account: Account | null) => {
      screen.classList.add('hidden');
      element('welcome').classList.remove('hidden');
      element('loading').classList.remove('hidden');
      password.value = '';
      resolve(account && { account, config });
    };
    tabs.login.addEventListener('click', () => setMode('login'));
    tabs.register.addEventListener('click', () => setMode('register'));
    element('auth-offline').addEventListener('click', () => finish(null));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      error.textContent = '';
      if (!email.validity.valid) {
        error.textContent = 'Enter a valid email address.';
        return email.focus();
      }
      if (password.value.length < 8) {
        error.textContent = 'Passwords have at least 8 characters.';
        return password.focus();
      }
      submit.disabled = true;
      const call = mode === 'login' ? api.login : api.register;
      call(email.value.trim(), password.value)
        .then(finish)
        .catch((reason: unknown) => {
          error.textContent = reason instanceof ApiError ? reason.message : 'Something went wrong.';
          password.select();
        })
        .finally(() => (submit.disabled = false));
    });
    if (config.google)
      void loadGoogle().then((google) => {
        if (!google) {
          element('google-off').textContent = 'Google sign-in could not load. Use email instead.';
          element('google-off').classList.remove('hidden');
          return;
        }
        google.accounts.id.initialize({
          client_id: config.google!,
          ux_mode: 'popup',
          callback: ({ credential }) => {
            error.textContent = '';
            api
              .google(credential)
              .then(finish)
              .catch((reason: unknown) => {
                error.textContent =
                  reason instanceof ApiError ? reason.message : 'Google sign-in failed.';
              });
          },
        });
        google.accounts.id.renderButton(element('google-button'), {
          theme: 'filled_black',
          size: 'large',
          shape: 'rectangular',
          text: 'continue_with',
          width: 320,
        });
      });
    else element('google-off').classList.remove('hidden');
  });
}

export async function signOut() {
  await api.logout().catch(() => undefined);
  window.google?.accounts.id.disableAutoSelect();
  location.reload();
}
