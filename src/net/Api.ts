import type { Appearance, Progress } from '../../shared/protocol.js';

export interface Account {
  email: string;
  username: string | null;
  firstName: string | null;
  google: boolean;
  profile: {
    name: string;
    appearance: Appearance;
    progress: Progress;
    savedAt: number | null;
  } | null;
}
export interface ServerConfig {
  google: string | null;
  online: number;
  /** `log` when the server prints codes instead of emailing them (no SMTP set up). */
  mail?: 'smtp' | 'log';
  /** Email domains accepted besides the big providers. */
  emailDomains?: string[];
}
/** A sign-up or sign-in waiting for the code that was just emailed. */
export interface CodeChallenge {
  ticket: string;
  purpose: 'register' | 'login';
  /** Where the code went; masked when signing in. */
  email: string;
  /** Seconds until another code can be sent. */
  resendIn: number;
  expiresIn: number;
}
export interface Registration {
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  password: string;
  remember: boolean;
}

export class ApiError extends Error {
  readonly status: number;
  /** The rest of the error body: `field`, `retryAfter`, `restart`. */
  readonly data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(path: string, body?: unknown, timeout = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? null : JSON.stringify(body),
      credentials: 'same-origin',
      signal: controller.signal,
    });
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('application/json'))
      throw new ApiError(0, 'The game server is not running.');
    const data = (await response.json()) as T & { error?: string };
    if (!response.ok)
      throw new ApiError(response.status, data.error ?? 'Something went wrong.', data);
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, 'Could not reach the game server.');
  } finally {
    clearTimeout(timer);
  }
}

/** A world on the join screen. */
export interface WorldChoice {
  id: string;
  name: string;
  kind: 'public';
  players: number;
}

/** The account API served by server/index.ts. */
export const api = {
  /** Null when no game server answers (plain `npm run dev`, or a static host). */
  async config(): Promise<ServerConfig | null> {
    try {
      return await request<ServerConfig>('/api/config', undefined, 2500);
    } catch {
      return null;
    }
  },
  /**
   * Counts this browser as a visitor the first time it opens the game, and returns how many
   * have; null when no game server answers.
   */
  async visit(): Promise<number | null> {
    try {
      const { visitors } = await request<{ visitors: number }>('/api/visit', {}, 5000);
      return Number.isSafeInteger(visitors) && visitors >= 0 ? visitors : null;
    } catch {
      return null;
    }
  },
  async me(): Promise<Account | null> {
    try {
      return await request<Account>('/api/me');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  /** Sending the email can take a few seconds, so these wait longer than other calls. */
  register: (details: Registration) =>
    request<CodeChallenge>('/api/auth/register', details, 25_000),
  login: (login: string, password: string, remember: boolean) =>
    request<CodeChallenge>('/api/auth/login', { login, password, remember }, 25_000),
  verify: (ticket: string, code: string) => request<Account>('/api/auth/verify', { ticket, code }),
  resend: (ticket: string) =>
    request<{ resendIn: number; expiresIn: number }>('/api/auth/resend', { ticket }, 25_000),
  username: (name: string) =>
    request<{ available: boolean; problem: string | null }>(
      `/api/auth/username?name=${encodeURIComponent(name)}`,
    ),
  google: (credential: string, remember: boolean) =>
    request<Account>('/api/auth/google', { credential, remember }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', {}),
  /** The look this account enters the world with; its name is always the username. */
  profile: (appearance: Appearance) => request<Account>('/api/profile', { appearance }),
  /** A username for an account made with Google, chosen once. */
  chooseUsername: (username: string) => request<Account>('/api/account/username', { username }),
  worlds: () => request<{ worlds: WorldChoice[] }>('/api/worlds', undefined, 5000),
  leaderboard: () =>
    request<{ players: { name: string; xp: number; cash: number; coop: number }[] }>(
      '/api/leaderboard',
    ),
};
