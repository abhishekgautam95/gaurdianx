import { spawn } from 'node:child_process';

const apiPort = process.env.PORT || '3001';
const apiUrl = `http://127.0.0.1:${apiPort}`;

const serverProc = spawn(
  process.execPath,
  ['--experimental-strip-types', 'server/index.ts'],
  {
    stdio: 'inherit',
    env: { ...process.env, PORT: apiPort },
  }
);

const viteBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const viteProc = spawn(viteBin, ['vite'], {
  stdio: 'inherit',
  env: { ...process.env, API_PROXY_TARGET: apiUrl },
});

const shutdown = (code = 0) => {
  if (!serverProc.killed) serverProc.kill('SIGTERM');
  if (!viteProc.killed) viteProc.kill('SIGTERM');
  process.exit(code);
};

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

serverProc.on('exit', (code) => {
  if (code && code !== 0) shutdown(code);
});

viteProc.on('exit', (code) => {
  shutdown(code ?? 0);
});
