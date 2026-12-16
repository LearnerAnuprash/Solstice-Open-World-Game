import { api, ApiError, type Account, type CodeChallenge, type ServerConfig } from '../net/Api.js';
import { allowedProvider } from '../../shared/email.js';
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

type View = 'login' | 'register' | 'code';

const COPY: Record<View, { eyebrow: string; title: string; lede: string; link: string }> = {
  login: {
    eyebrow: 'WELCOME BACK',
    title: 'SIGN IN',
    lede: 'Don’t have an account?',
    link: 'Create account',
  },
  register: {
    eyebrow: 'START FOR FREE',
    title: 'CREATE NEW ACCOUNT',
    lede: 'Already a member?',
    link: 'Log in',
  },
  code: { eyebrow: 'ONE MORE STEP', title: 'CHECK YOUR EMAIL', lede: '', link: '' },
};

const PROVIDERS = 'Gmail, Outlook, Yahoo, iCloud or Proton';

/** The same rules the server applies, so most mistakes show before a round trip. */
function usernameProblem(name: string) {
  if (name.length < 3) return 'At least 3 characters.';
  if (name.length > 16) return 'At most 16 characters.';
  if (!/^[A-Za-z0-9_.]+$/.test(name)) return 'Only letters, numbers, dots and underscores.';
  if (!/[A-Za-z]/.test(name)) return 'Needs at least one letter.';
  return null;
}
function passwordProblem(password: string) {
  if (password.length < 8) return 'Use at least 8 characters for your password.';
  if (!/[a-z]/i.test(password) || !/[0-9\W_]/.test(password))
    return 'Mix letters with at least one number or symbol.';
  return null;
}

const clock = (ms: number) => {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** A button that shows a spinner and says what is happening while a request runs. */
function busy(button: HTMLButtonElement, label: string | null) {
  const text = button.querySelector('.label')!;
  if (label) {
    button.dataset.idle ??= text.textContent ?? '';
    text.textContent = label;
    button.classList.add('is-loading');
    button.setAttribute('aria-busy', 'true');
    button.disabled = true;
  } else {
    if (button.dataset.idle !== undefined) text.textContent = button.dataset.idle;
    delete button.dataset.idle;
    button.classList.remove('is-loading');
    button.removeAttribute('aria-busy');
    button.disabled = false;
  }
  const form = button.form;
  if (form) for (const input of form.querySelectorAll('input')) input.readOnly = !!label;
}

const message = (reason: unknown, fallback = 'Something went wrong. Try again.') =>
  reason instanceof ApiError ? reason.message : fallback;

/**
 * The sign-in screen. Resolves with the signed-in account, or null when the player
 * chooses to play solo. A session cookie that is still valid skips the screen.
 */
export async function signIn(config: ServerConfig): Promise<Session | null> {
  element('loading-message').textContent = 'Checking your session…';
  const existing = await api.me().catch(() => null);
  if (existing) return { account: existing, config };

  const screen = element('auth');
  const forms = {
    login: element<HTMLFormElement>('login-form'),
    register: element<HTMLFormElement>('register-form'),
    code: element<HTMLFormElement>('code-form'),
  };
  const tabs = { login: element('tab-login'), register: element('tab-register') };
  const login = {
    id: element<HTMLInputElement>('login-id'),
    password: element<HTMLInputElement>('login-password'),
    remember: element<HTMLInputElement>('login-remember'),
    error: element('login-error'),
    submit: element<HTMLButtonElement>('login-submit'),
  };
  const reg = {
    first: element<HTMLInputElement>('reg-first'),
    last: element<HTMLInputElement>('reg-last'),
    username: element<HTMLInputElement>('reg-username'),
    usernameField: element('reg-username-field'),
    usernameNote: element('reg-username-note'),
    email: element<HTMLInputElement>('reg-email'),
    emailNote: element('reg-email-note'),
    password: element<HTMLInputElement>('reg-password'),
    remember: element<HTMLInputElement>('reg-remember'),
    error: element('register-error'),
    submit: element<HTMLButtonElement>('register-submit'),
  };
  const code = {
    input: element<HTMLInputElement>('code-input'),
    boxes: [...element('code-boxes').querySelectorAll('span')],
    error: element('code-error'),
    submit: element<HTMLButtonElement>('code-submit'),
    resend: element<HTMLButtonElement>('code-resend'),
  };
  const extraDomains = new Set(config.emailDomains ?? []);

  // ----- Validation: fields turn red with their message under them -----
  const hints = new Map(
    [...forms.register.querySelectorAll<HTMLElement>('.field-note')].map((note) => [
      note,
      note.textContent ?? '',
    ]),
  );
  const noteOf = (input: HTMLInputElement) => {
    const id = input.getAttribute('aria-describedby');
    return id ? document.getElementById(id) : null;
  };
  /** Mark a field red with its problem, or clear it. */
  const mark = (input: HTMLInputElement, problem: string | null) => {
    input.setAttribute('aria-invalid', String(!!problem));
    input.closest('.field')!.classList.toggle('is-invalid', !!problem);
    const note = noteOf(input);
    if (note) {
      if (problem) {
        note.textContent = problem;
        note.dataset.state = 'bad';
      } else if (note.dataset.state === 'bad') {
        note.textContent = hints.get(note) ?? '';
        note.dataset.state = '';
      }
    }
    if (input === reg.username) {
      if (problem) reg.usernameField.dataset.state = 'bad';
      else if (reg.usernameField.dataset.state === 'bad') reg.usernameField.dataset.state = '';
    }
  };
  /** A username the server said no to, and why. */
  let refused = { name: '', reason: '' };
  const regChecks = new Map<HTMLInputElement, () => string | null>([
    [reg.first, () => (reg.first.value.trim() ? null : 'Enter your first name.')],
    [
      reg.username,
      () => {
        const name = reg.username.value.trim();
        if (!name) return 'Choose a username.';
        if (name.toLowerCase() === refused.name.toLowerCase()) return refused.reason;
        return usernameProblem(name);
      },
    ],
    [
      reg.email,
      () => {
        const email = reg.email.value.trim();
        if (!email) return 'Enter your email address.';
        if (!reg.email.validity.valid) return 'Enter a valid email address, like name@gmail.com.';
        if (!allowedProvider(email, extraDomains))
          return `Use ${PROVIDERS}. Temporary inboxes are not accepted.`;
        return null;
      },
    ],
    [
      reg.password,
      () => (reg.password.value ? passwordProblem(reg.password.value) : 'Choose a password.'),
    ],
  ]);
  /** Fields checked as you type: once left with something in them, or after a submit. */
  const touched = new Set<HTMLInputElement>();
  const validate = (input: HTMLInputElement) => {
    const problem = regChecks.get(input)!();
    mark(input, problem);
    return !problem;
  };
  for (const input of regChecks.keys()) {
    input.addEventListener('blur', () => {
      if (input.value.trim()) touched.add(input);
      if (touched.has(input)) validate(input);
    });
    if (input !== reg.username)
      input.addEventListener('input', () => {
        reg.error.textContent = '';
        if (touched.has(input)) validate(input);
      });
  }

  const loginChecks = new Map<HTMLInputElement, () => string | null>([
    [login.id, () => (login.id.value.trim() ? null : 'Enter your email or username.')],
    [login.password, () => (login.password.value ? null : 'Enter your password.')],
  ]);
  /** After a wrong password both fields are red; editing either clears both. */
  let loginRefused = false;
  for (const input of loginChecks.keys())
    input.addEventListener('input', () => {
      login.error.textContent = '';
      if (loginRefused) {
        loginRefused = false;
        for (const other of loginChecks.keys()) mark(other, null);
      } else if (input.getAttribute('aria-invalid') === 'true')
        mark(input, loginChecks.get(input)!());
    });

  let view: View = 'login';
  let pending: (CodeChallenge & { resendAt: number; sending: boolean }) | null = null;

  element('auth-online').textContent = config.online
    ? `${config.online} PLAYER${config.online === 1 ? '' : 'S'} ONLINE`
    : 'BAY CITY IS OPEN';

  const hero = element<HTMLImageElement>('gate-hero');
  const showArt = () => screen.classList.add('art-ready');
  if (hero.complete && hero.naturalWidth) showArt();
  else hero.addEventListener('load', showArt, { once: true });

  const setCopy = (next: View) => {
    const copy = COPY[next];
    element('gate-eyebrow').textContent = copy.eyebrow;
    element('gate-title').textContent = copy.title;
    const lede = element('gate-lede-text');
    const link = element('gate-switch');
    if (next === 'code' && pending) {
      lede.replaceChildren(
        'We sent a 6-digit code to ',
        Object.assign(document.createElement('b'), { textContent: pending.email }),
        `. It expires in ${Math.round(pending.expiresIn / 60)} minutes.`,
      );
      link.classList.add('hidden');
    } else {
      lede.textContent = copy.lede;
      link.textContent = copy.link;
      link.classList.remove('hidden');
    }
  };
  const show = (next: View, focus = true) => {
    view = next;
    for (const [name, form] of Object.entries(forms))
      form.classList.toggle('hidden', name !== next);
    const flow = next === 'code' ? (pending?.purpose === 'register' ? 'register' : 'login') : next;
    for (const [name, tab] of Object.entries(tabs))
      if (name === flow) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    element('gate-alt').classList.toggle('hidden', next === 'code');
    screen.dataset.view = next;
    setCopy(next);
    if (!focus) return;
    if (next === 'login') (login.id.value ? login.password : login.id).focus();
    else if (next === 'register') reg.first.focus();
    else code.input.focus();
  };

  // ----- Password visibility -----
  for (const eye of screen.querySelectorAll<HTMLButtonElement>('.field-eye')) {
    eye.addEventListener('click', () => {
      const input = eye.parentElement!.querySelector('input')!;
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      eye.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
      eye.setAttribute('aria-pressed', String(visible));
      eye.querySelector('use')!.setAttribute('href', visible ? '#i-eye-off' : '#i-eye');
      input.focus();
    });
  }

  // ----- Username: availability checked as you type -----
  let usernameTimer = 0;
  let usernameAsked = '';
  const usernameStatus = (state: '' | 'checking' | 'ok', note: string) => {
    mark(reg.username, null);
    reg.usernameField.dataset.state = state;
    reg.usernameNote.dataset.state = state;
    reg.usernameNote.textContent = note;
  };
  const usernameHint = hints.get(reg.usernameNote) ?? '';
  reg.username.addEventListener('input', () => {
    clearTimeout(usernameTimer);
    reg.error.textContent = '';
    const name = reg.username.value.trim();
    const problem = regChecks.get(reg.username)!();
    if (problem) {
      // A refused name is final; typing mistakes wait until the field has been left once.
      const refusedName = !!name && name.toLowerCase() === refused.name.toLowerCase();
      if (touched.has(reg.username) || refusedName) return mark(reg.username, problem);
      return usernameStatus('', usernameHint);
    }
    usernameStatus('checking', 'Checking if it is free…');
    usernameTimer = window.setTimeout(() => {
      usernameAsked = name;
      api
        .username(name)
        .then((result) => {
          if (reg.username.value.trim() !== usernameAsked) return;
          if (result.available) return usernameStatus('ok', `${name} is free.`);
          refused = { name, reason: result.problem ?? 'That username is taken.' };
          touched.add(reg.username);
          mark(reg.username, refused.reason);
        })
        .catch(() => {
          if (reg.username.value.trim() === usernameAsked) usernameStatus('', usernameHint);
        });
    }, 350);
  });

  // ----- The code boxes -----
  const renderCode = () => {
    const digits = code.input.value.replace(/\D/g, '').slice(0, 6);
    if (digits !== code.input.value) code.input.value = digits;
    const focused = document.activeElement === code.input;
    code.boxes.forEach((box, i) => {
      box.textContent = digits[i] ?? '';
      box.classList.toggle('filled', i < digits.length);
      box.classList.toggle('active', focused && i === Math.min(digits.length, 5));
    });
  };
  code.input.addEventListener('input', () => {
    code.error.textContent = '';
    element('code-boxes').classList.remove('is-invalid');
    code.error.classList.remove('is-ok');
    renderCode();
    if (code.input.value.length === 6 && !code.submit.disabled) forms.code.requestSubmit();
  });
  code.input.addEventListener('focus', renderCode);
  code.input.addEventListener('blur', renderCode);

  const tick = () => {
    if (!pending || view !== 'code') return;
    const left = pending.resendAt - Date.now();
    if (pending.sending) {
      code.resend.textContent = 'Sending…';
      code.resend.disabled = true;
    } else if (left > 0) {
      code.resend.textContent = `Resend in ${clock(left)}`;
      code.resend.disabled = true;
    } else {
      code.resend.textContent = 'Resend code';
      code.resend.disabled = false;
    }
  };
  const timer = window.setInterval(tick, 250);

  const startCode = (challenge: CodeChallenge) => {
    pending = {
      ...challenge,
      resendAt: Date.now() + challenge.resendIn * 1000,
      sending: false,
    };
    code.input.value = '';
    code.error.textContent = '';
    code.error.classList.remove('is-ok');
    renderCode();
    element('code-dev').classList.toggle('hidden', !(import.meta.env.DEV && config.mail === 'log'));
    show('code');
    tick();
  };
  /** Back to the form this code belonged to, saying why. */
  const restart = (text: string) => {
    const form = pending?.purpose === 'register' ? 'register' : 'login';
    pending = null;
    show(form);
    (form === 'register' ? reg.error : login.error).textContent = text;
  };

  const fieldFor: Record<string, HTMLInputElement | undefined> = {
    firstName: reg.first,
    username: reg.username,
    email: reg.email,
    password: reg.password,
  };

  return new Promise<Session | null>((resolve) => {
    const finish = (account: Account | null) => {
      clearInterval(timer);
      screen.classList.add('is-leaving');
      window.setTimeout(() => {
        screen.classList.add('hidden');
        screen.classList.remove('is-leaving');
        element('welcome').classList.remove('hidden');
        element('loading').classList.remove('hidden');
        element('loading-message').textContent = 'Warming up the streets…';
        login.password.value = reg.password.value = '';
        resolve(account && { account, config });
      }, 260);
    };

    tabs.login.addEventListener('click', () => show('login'));
    tabs.register.addEventListener('click', () => show('register'));
    element('gate-switch').addEventListener('click', () =>
      show(view === 'login' ? 'register' : 'login'),
    );
    element('auth-offline').addEventListener('click', () => finish(null));

    forms.login.addEventListener('submit', (event) => {
      event.preventDefault();
      if (login.submit.disabled) return;
      login.error.textContent = '';
      const problems = [...loginChecks].map(([input, check]) => {
        const problem = check();
        mark(input, problem);
        return [input, problem] as const;
      });
      const bad = problems.filter(([, problem]) => problem);
      if (bad.length) {
        login.error.textContent =
          bad.length === 2 ? 'Enter your email or username and your password.' : bad[0][1]!;
        return bad[0][0].focus();
      }
      busy(login.submit, 'SENDING CODE');
      api
        .login(login.id.value.trim(), login.password.value, login.remember.checked)
        .then(startCode)
        .catch((reason: unknown) => {
          login.error.textContent = message(reason);
          if (reason instanceof ApiError && reason.status === 401) {
            loginRefused = true;
            for (const input of loginChecks.keys()) mark(input, 'wrong');
            login.password.select();
          }
        })
        .finally(() => busy(login.submit, null));
    });

    forms.register.addEventListener('submit', (event) => {
      event.preventDefault();
      if (reg.submit.disabled) return;
      reg.error.textContent = '';
      for (const input of regChecks.keys()) touched.add(input);
      const bad = [...regChecks.keys()].filter((input) => !validate(input));
      if (bad.length) {
        reg.error.textContent =
          bad.length === 1 ? 'Fix the field marked in red.' : 'Fix the fields marked in red.';
        return bad[0].focus();
      }
      const username = reg.username.value.trim();
      busy(reg.submit, 'SENDING CODE');
      api
        .register({
          firstName: reg.first.value.trim(),
          lastName: reg.last.value.trim(),
          username,
          email: reg.email.value.trim(),
          password: reg.password.value,
          remember: reg.remember.checked,
        })
        .then(startCode)
        .catch((reason: unknown) => {
          const field = reason instanceof ApiError ? String(reason.data.field ?? '') : '';
          const input = fieldFor[field];
          if (!input) return void (reg.error.textContent = message(reason));
          if (input === reg.username) refused = { name: username, reason: message(reason) };
          touched.add(input);
          mark(input, message(reason));
          input.focus();
        })
        .finally(() => busy(reg.submit, null));
    });

    forms.code.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!pending || code.submit.disabled) return;
      const digits = code.input.value.replace(/\D/g, '');
      if (digits.length !== 6) {
        code.error.textContent = 'Enter the 6-digit code from the email.';
        element('code-boxes').classList.add('is-invalid');
        return code.input.focus();
      }
      code.error.textContent = '';
      code.error.classList.remove('is-ok');
      busy(code.submit, 'VERIFYING');
      api
        .verify(pending.ticket, digits)
        .then((account) => {
          code.submit.querySelector('.label')!.textContent = 'SIGNED IN';
          code.submit.classList.remove('is-loading');
          code.submit.classList.add('is-done');
          window.setTimeout(() => finish(account), 380);
        })
        .catch((reason: unknown) => {
          busy(code.submit, null);
          if (reason instanceof ApiError && (reason.status === 410 || reason.data.restart))
            return restart(reason.message);
          code.error.textContent = message(reason);
          element('code-boxes').classList.add('is-invalid');
          code.input.select();
        });
    });

    code.resend.addEventListener('click', () => {
      if (!pending || pending.sending || pending.resendAt > Date.now()) return;
      const current = pending;
      current.sending = true;
      code.error.textContent = '';
      code.error.classList.remove('is-ok');
      tick();
      api
        .resend(current.ticket)
        .then((result) => {
          current.resendAt = Date.now() + result.resendIn * 1000;
          code.error.textContent = 'A new code is on its way. Only the newest code works.';
          code.error.classList.add('is-ok');
          code.input.value = '';
          renderCode();
          code.input.focus();
        })
        .catch((reason: unknown) => {
          if (reason instanceof ApiError && reason.status === 410) return restart(reason.message);
          const retry = reason instanceof ApiError ? Number(reason.data.retryAfter) : 0;
          if (retry > 0) current.resendAt = Date.now() + retry * 1000;
          code.error.textContent = message(reason);
        })
        .finally(() => {
          current.sending = false;
          tick();
        });
    });

    element('code-back').addEventListener('click', () => {
      const form = pending?.purpose === 'register' ? 'register' : 'login';
      pending = null;
      show(form);
    });

    if (config.google)
      void loadGoogle().then((google) => {
        if (!google) return;
        const slot = element('google-button');
        slot.classList.remove('hidden');
        google.accounts.id.initialize({
          client_id: config.google!,
          ux_mode: 'popup',
          callback: ({ credential }) => {
            const error = view === 'register' ? reg.error : login.error;
            const remember = view === 'register' ? reg.remember : login.remember;
            error.textContent = '';
            slot.classList.add('is-loading');
            api
              .google(credential, remember.checked)
              .then(finish)
              .catch((reason: unknown) => {
                error.textContent = message(reason, 'Google sign-in failed.');
              })
              .finally(() => slot.classList.remove('is-loading'));
          },
        });
        google.accounts.id.renderButton(slot, {
          theme: 'outline',
          size: 'large',
          shape: 'rectangular',
          text: 'continue_with',
          width: 320,
        });
      });

    show('login', false);
    screen.classList.remove('hidden');
    element('welcome').classList.add('hidden');
    element('loading').classList.add('hidden');
    login.id.focus();
  });
}

export async function signOut() {
  await api.logout().catch(() => undefined);
  window.google?.accounts.id.disableAutoSelect();
  location.reload();
}
