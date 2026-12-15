import type { Appearance, Progress } from '../../shared/protocol.js';

export interface Account {
  email: string;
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
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, body?: unknown, timeout = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      signal: controller.signal,
    });
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('application/json'))
      throw new ApiError(0, 'The game server is not running.');
    const data = (await response.json()) as T & { error?: string };
    if (!response.ok) throw new ApiError(response.status, data.error ?? 'Something went wrong.');
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, 'Could not reach the game server.');
  } finally {
    clearTimeout(timer);
  }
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
  async me(): Promise<Account | null> {
    try {
      return await request<Account>('/api/me');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  register: (email: string, password: string) =>
    request<Account>('/api/auth/register', { email, password }),
  login: (email: string, password: string) =>
    request<Account>('/api/auth/login', { email, password }),
  google: (credential: string) => request<Account>('/api/auth/google', { credential }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', {}),
  profile: (name: string, appearance: Appearance) =>
    request<Account>('/api/profile', { name, appearance }),
  leaderboard: () =>
    request<{ players: { name: string; xp: number; cash: number; coop: number }[] }>(
      '/api/leaderboard',
    ),
};
