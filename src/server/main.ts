import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { getAssetKeys, getRawAsset, isSea } from 'node:sea';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { serve } from '@hono/node-server';
import { createApp, type ClientSource } from './app.ts';
import { gitMaybe } from './git.ts';
import { StateStore, stateFileFor } from './state.ts';
import { WorktreeRegistry } from './worktrees.ts';

function embeddedClient(): ClientSource {
  const files = new Map<string, Uint8Array>();
  for (const key of getAssetKeys()) {
    if (key.startsWith('client/'))
      files.set(key.slice('client/'.length), new Uint8Array(getRawAsset(key)));
  }
  return { kind: 'embedded', files };
}

function diskClient(dir: string | undefined): ClientSource {
  const here = dirname(fileURLToPath(import.meta.url));
  const clientDir = dir ?? join(here, '..', '..', 'dist', 'client');
  if (!existsSync(join(clientDir, 'index.html'))) {
    process.stderr.write(
      `Client build not found in ${clientDir}. Run "pnpm build" first.\n`,
    );
    process.exit(1);
  }
  return { kind: 'dir', dir: clientDir };
}

const usage = `Usage: diff-webui [repo-path] [options]

Serve a mobile friendly web UI for reviewing the working diff of a git repo.

Options:
  -p, --port <port>     Port to listen on (default 4141)
  -H, --host <host>     Host to bind (default 127.0.0.1)
      --allow-staging   Enable stage and unstage actions in the UI
      --no-persist      Keep comments and viewed marks in each browser only
  -h, --help            Show this help
`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: 'string', short: 'p', default: '4141' },
      host: { type: 'string', short: 'H', default: '127.0.0.1' },
      'allow-staging': { type: 'boolean', default: false },
      'client-dir': { type: 'string' },
      'no-client': { type: 'boolean', default: false },
      'no-persist': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help) {
    process.stdout.write(usage);
    return;
  }

  const target = resolve(positionals[0] ?? process.cwd());
  if (!existsSync(target)) {
    process.stderr.write(`Path does not exist: ${target}\n`);
    process.exit(1);
  }
  const toplevel = await gitMaybe(['rev-parse', '--show-toplevel'], {
    cwd: target,
  });
  if (!toplevel) {
    process.stderr.write(`Not a git repository: ${target}\n`);
    process.exit(1);
  }
  const launchPath = await realpath(toplevel.trim());

  const port = parseInt(values.port, 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    process.stderr.write(`Invalid port: ${values.port}\n`);
    process.exit(1);
  }

  const client = values['no-client']
    ? null
    : isSea() && !values['client-dir']
      ? embeddedClient()
      : diskClient(values['client-dir']);

  const state = values['no-persist']
    ? null
    : new StateStore(await stateFileFor(launchPath));

  const registry = new WorktreeRegistry(launchPath, launchPath);
  const worktrees = await registry.list(false);
  const app = createApp({
    registry,
    allowStaging: values['allow-staging'],
    state,
    client,
    port,
  });

  serve({ fetch: app.fetch, port, hostname: values.host }, (info) => {
    const shownHost = values.host === '0.0.0.0' ? 'localhost' : values.host;
    process.stdout.write(
      [
        `diff-webui serving ${launchPath}`,
        `  worktrees: ${worktrees.length}`,
        `  staging:   ${values['allow-staging'] ? 'enabled' : 'disabled'}`,
        `  saving:    ${state ? state.path : 'in each browser only'}`,
        `  url:       http://${shownHost}:${info.port}`,
        '',
      ].join('\n'),
    );
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
