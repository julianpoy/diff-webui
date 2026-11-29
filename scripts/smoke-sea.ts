import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  diffResponseSchema,
  metaResponseSchema,
} from '../src/shared/schema.ts';

const source = resolve(
  process.argv[2] ??
    join(
      import.meta.dirname,
      '..',
      'dist',
      'sea',
      process.platform === 'win32' ? 'diff-webui.exe' : 'diff-webui',
    ),
);
const port = Number(process.env['SMOKE_PORT'] ?? '4399');
const base = `http://127.0.0.1:${port}`;
const work = mkdtempSync(join(tmpdir(), 'diff-webui-smoke-'));
const binary = join(work, 'diff-webui');
const repo = join(work, 'repo');

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Smoke Test',
  GIT_AUTHOR_EMAIL: 'smoke@example.com',
  GIT_COMMITTER_NAME: 'Smoke Test',
  GIT_COMMITTER_EMAIL: 'smoke@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

function git(...args: string[]) {
  execFileSync('git', args, { cwd: repo, env: gitEnv, stdio: 'ignore' });
}

function check(condition: boolean, message: string) {
  if (!condition) throw new Error(`Smoke test failed: ${message}`);
  process.stdout.write(`ok - ${message}\n`);
}

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const ready = await fetch(`${base}/api/meta`).then(
      (response) => response.ok,
      () => false,
    );
    if (ready) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error('Smoke test failed: the server did not start');
}

copyFileSync(source, binary);
chmodSync(binary, 0o755);
mkdirSync(repo);
git('init', '-q', '-b', 'main');
writeFileSync(join(repo, 'app.ts'), 'export const answer = 41;\n');
git('add', '-A');
git('commit', '-q', '-m', 'initial commit');
writeFileSync(join(repo, 'app.ts'), 'export const answer = 42;\n');
writeFileSync(join(repo, 'new.py'), 'def greet():\n    return "hi"\n');

const help = execFileSync(binary, ['--help'], { cwd: work }).toString();
check(help.includes('Usage: diff-webui'), 'prints usage');

const server = spawn(binary, [repo, '--port', String(port)], {
  cwd: work,
  stdio: ['ignore', 'pipe', 'inherit'],
});
let output = '';
server.stdout.on('data', (chunk: Buffer) => {
  output += chunk.toString();
});

try {
  await waitForServer();
  check(output.includes('diff-webui serving'), 'starts the server');

  const page = await fetch(`${base}/`);
  const html = await page.text();
  check(
    page.ok && html.includes('<div id="root">'),
    'serves the embedded page',
  );
  const script = /src="\.\/(assets\/[^"]+\.js)"/.exec(html)?.[1];
  check(Boolean(script), 'page links a script');
  const asset = await fetch(`${base}/${script}`);
  check(
    asset.ok &&
      (asset.headers.get('content-type') ?? '').startsWith('text/javascript'),
    'serves embedded scripts',
  );
  const manifest = await fetch(`${base}/manifest.webmanifest`);
  check(manifest.ok, 'serves the manifest');

  const meta = metaResponseSchema.parse(
    await (await fetch(`${base}/api/meta`)).json(),
  );
  const diff = diffResponseSchema.parse(
    await (
      await fetch(
        `${base}/api/diff?wt=${encodeURIComponent(meta.defaultWorktree)}&layers=unstaged,untracked`,
      )
    ).json(),
  );
  const paths = diff.files.map((file) => file.path);
  check(
    paths.includes('app.ts') && paths.includes('new.py'),
    'lists changed and untracked files',
  );
  check(diff.palette.length > 1, 'highlights code');
} finally {
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
