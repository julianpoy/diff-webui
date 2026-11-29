import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { rolldown } from 'rolldown';
import { build } from 'vite';

const root = resolve(import.meta.dirname, '..');
const clientDir = join(root, 'dist', 'client');
const outDir = join(root, 'dist', 'sea');
const bundlePath = join(outDir, 'server.mjs');
const configPath = join(outDir, 'sea-config.json');
const binaryName =
  process.platform === 'win32' ? 'diff-webui.exe' : 'diff-webui';
const binaryPath = join(outDir, binaryName);

function run(command: string, args: string[]) {
  execFileSync(command, args, { cwd: root, stdio: 'inherit' });
}

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

const [major = 0] = process.versions.node.split('.').map(Number);
if (major < 26) {
  process.stderr.write(
    `Node 26 or newer is needed to build the binary (found ${process.version}). Run "nvm use".\n`,
  );
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

await build({ root, logLevel: 'warn' });

const bundle = await rolldown({
  input: join(root, 'src', 'server', 'main.ts'),
  platform: 'node',
  logLevel: 'warn',
});
await bundle.write({
  file: bundlePath,
  format: 'esm',
  codeSplitting: false,
});
await bundle.close();

const assets: Record<string, string> = {};
for (const file of listFiles(clientDir)) {
  const key = relative(clientDir, file).split(sep).join('/');
  assets[`client/${key}`] = file;
}

writeFileSync(
  configPath,
  JSON.stringify(
    {
      main: bundlePath,
      mainFormat: 'module',
      output: binaryPath,
      disableExperimentalSEAWarning: true,
      useCodeCache: false,
      useSnapshot: false,
      assets,
    },
    null,
    2,
  ),
);

run(process.execPath, ['--build-sea', configPath]);

if (process.platform === 'darwin')
  run('codesign', ['--force', '--sign', '-', binaryPath]);

const size = statSync(binaryPath).size / 1024 / 1024;
process.stdout.write(
  `Built ${relative(root, binaryPath)} (${size.toFixed(1)} MB) with Node ${process.version}\n`,
);
