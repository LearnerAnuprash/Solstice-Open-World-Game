// Development with the shared world: the game server on :8787 and Vite on :5173, with
// Vite forwarding /api and /ws to the server. Stop both with Ctrl+C.
import { spawn } from 'node:child_process';

const port = process.env.PORT ?? '8787';
const env = { ...process.env, PORT: port, SOLSTICE_API: `http://127.0.0.1:${port}` };
const children = [
  spawn(
    process.execPath,
    ['--env-file-if-exists=.env', '--watch-path=server', '--watch-path=shared', 'server/index.ts'],
    {
      stdio: 'inherit',
      env,
    },
  ),
  spawn('npx', ['vite', '--host', '127.0.0.1'], {
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32',
  }),
];
const stop = () => {
  for (const child of children) child.kill('SIGTERM');
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) child.on('exit', (code) => code && stop());
