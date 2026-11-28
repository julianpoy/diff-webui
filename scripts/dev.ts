import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const apiPort = process.env.DIFF_API_PORT ?? '4142';
const args = process.argv.slice(2);

const api = spawn(
  process.execPath,
  [
    '--watch-path=src/server',
    '--watch-path=src/shared',
    'src/server/main.ts',
    '--no-client',
    '--port',
    apiPort,
    ...args,
  ],
  { stdio: 'inherit', env: { ...process.env, DIFF_API_PORT: apiPort } },
);

process.env.DIFF_API_PORT = apiPort;
const vite = await createServer({ server: { port: 4141 } });
await vite.listen();
vite.printUrls();

const stop = () => {
  api.kill();
  void vite.close().then(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
api.on('exit', (code) => {
  if (code !== null && code !== 0) process.exit(code);
});
