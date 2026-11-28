import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Test Author',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test Author',
  GIT_COMMITTER_EMAIL: 'test@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

function run(cwd: string, ...args: string[]) {
  execFileSync('git', args, { cwd, env, stdio: 'pipe' });
}

function write(root: string, path: string, content: string | Buffer) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function crc32(buffer: Buffer): number {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let k = 0; k < 8; k++)
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

export function png(size: number, color: [number, number, number]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 2;
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x++) {
      const ring = (x + y) % 16 < 8;
      row[1 + x * 3] = ring ? color[0] : 255;
      row[2 + x * 3] = ring ? color[1] : 255;
      row[3 + x * 3] = ring ? color[2] : 255;
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const serverSource = (
  version: number,
) => `import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

interface Options {
  port: number;
  host: string;
}

export function start(options: Options) {
  const server = createServer(async (request, response) => {
    if (request.url === '/health') {
      response.end('ok');
      return;
    }
    const body = await readFile('./index.html', 'utf8');
    response.setHeader('content-type', 'text/html');
    response.end(body);
  });
  server.listen(options.port, options.host);
  return server;
}

export function greet(name: string): string {
  return \`Hello, \${name}! Version ${version}\`;
}

export const config = {
  retries: 3,
  timeoutMs: 5000,
  verbose: false,
};
`;

function bigFile(lines: number, seed: number): string {
  const out: string[] = [];
  for (let i = 0; i < lines; i++)
    out.push(`line ${i + 1}: value ${(i * 7919 + seed) % 1000}`);
  return out.join('\n') + '\n';
}

function lockfile(packages: number, seed: number): string {
  const out = ["lockfileVersion: '9.0'", '', 'packages:', ''];
  for (let i = 0; i < packages; i++) {
    out.push(`  pkg-${i}@${1 + ((i + seed) % 5)}.0.${i % 10}:`);
    out.push(
      `    resolution: {integrity: sha512-${(i * 31 + seed).toString(36)}abc}`,
    );
    out.push('');
  }
  return out.join('\n');
}

const longModule = (changed: boolean) => {
  const out: string[] = ['def helper(value):', '    return value * 2', ''];
  for (let i = 0; i < 80; i++) {
    out.push(`def function_${i}(argument):`);
    if (changed && (i === 10 || i === 55)) {
      out.push(`    result = helper(argument) + ${i}`);
      out.push('    print("debug", result)');
    } else {
      out.push(`    result = helper(argument) - ${i}`);
    }
    out.push('    return result');
    out.push('');
  }
  return out.join('\n');
};

export function makeRepo(root: string): {
  repo: string;
  worktree: string;
  origin: string;
} {
  const base = resolve(root);
  rmSync(base, { recursive: true, force: true });
  mkdirSync(base, { recursive: true });
  const repo = join(base, 'demo-app');
  const origin = join(base, 'origin.git');
  const worktree = join(base, 'demo-app-feature');
  mkdirSync(repo);
  run(repo, 'init', '-q', '-b', 'main');
  write(
    repo,
    'README.md',
    '# Demo app\n\nA small project used to test the diff viewer.\n\n## Usage\n\nRun `npm start`.\n',
  );
  write(repo, 'src/server.ts', serverSource(1));
  write(
    repo,
    'src/utils/format.ts',
    'export function format(value: number): string {\n  return value.toFixed(2);\n}\n',
  );
  write(
    repo,
    'src/legacy/old-name.ts',
    "export const legacy = true;\nexport const answer = 42;\nexport const name = 'legacy';\n",
  );
  write(
    repo,
    'src/remove-me.js',
    "module.exports = function removeMe() {\n  return 'bye';\n};\n",
  );
  write(repo, 'scripts/build.sh', '#!/bin/sh\necho building\n');
  write(repo, 'assets/logo.png', png(32, [9, 105, 218]));
  write(repo, 'data/big.txt', bigFile(2400, 1));
  write(repo, 'pnpm-lock.yaml', lockfile(300, 1));
  write(repo, 'src/no-newline.txt', 'first line\nlast line without newline');
  write(repo, 'src/windows.txt', 'alpha\r\nbeta\r\ngamma\r\n');
  write(repo, 'docs/notes with spaces.md', 'Some notes.\nMore notes.\n');
  write(repo, 'src/indent.ts', 'export function one() {\n  return 1;\n}\n');
  write(
    repo,
    'packages/really/deeply/nested/directory/structure/that/goes/on/and/on/component-with-a-long-name.tsx',
    'export function Component() {\n  return <div className="old">Hello</div>;\n}\n',
  );
  write(repo, 'app/models.py', longModule(false));
  write(repo, '.gitignore', 'node_modules\n*.log\n');
  run(repo, 'add', '-A');
  run(repo, 'commit', '-q', '-m', 'initial commit');

  run(base, 'init', '-q', '--bare', '-b', 'main', origin);
  run(repo, 'remote', 'add', 'origin', origin);
  run(repo, 'push', '-q', 'origin', 'main');
  run(repo, 'remote', 'set-head', 'origin', 'main');
  run(repo, 'fetch', '-q', 'origin');

  run(repo, 'checkout', '-q', '-b', 'feat/timers');
  write(
    repo,
    'src/utils/format.ts',
    'export function format(value: number, digits = 2): string {\n  return value.toFixed(digits);\n}\n\nexport function percent(value: number): string {\n  return `${format(value * 100, 1)}%`;\n}\n',
  );
  run(repo, 'add', '-A');
  run(repo, 'commit', '-q', '-m', 'feat: add percent formatter');
  write(
    repo,
    'src/timers.ts',
    'export function startTimer(ms: number, onDone: () => void) {\n  return setTimeout(onDone, ms);\n}\n',
  );
  run(repo, 'add', '-A');
  run(repo, 'commit', '-q', '-m', 'feat: add timers module');
  write(
    repo,
    'docs/timers.md',
    '# Timers\n\nCall `startTimer` with a delay in milliseconds.\n',
  );
  run(repo, 'add', '-A');
  run(repo, 'commit', '-q', '-m', 'docs: explain timers');

  write(
    repo,
    'src/timers.ts',
    'export function startTimer(ms: number, onDone: () => void) {\n  const id = setTimeout(onDone, ms);\n  return () => clearTimeout(id);\n}\n',
  );
  mkdirSync(join(repo, 'src/modern'), { recursive: true });
  run(repo, 'mv', 'src/legacy/old-name.ts', 'src/modern/new-name.ts');
  write(
    repo,
    'src/modern/new-name.ts',
    "export const legacy = false;\nexport const answer = 42;\nexport const name = 'legacy';\n",
  );
  run(repo, 'add', '-A');
  write(
    repo,
    'src/server.ts',
    serverSource(2)
      .replace('retries: 3', 'retries: 5')
      .replace(
        "response.end('ok');",
        "response.statusCode = 200;\n      response.end('ok');",
      ),
  );
  write(
    repo,
    'README.md',
    '# Demo app\n\nA small project used to test the diff viewer on phones.\n\n## Usage\n\nRun `npm start`.\n\n## Testing\n\nRun `npm test`.\n',
  );
  rmSync(join(repo, 'src/remove-me.js'));
  chmodSync(join(repo, 'scripts/build.sh'), 0o755);
  write(repo, 'assets/logo.png', png(32, [26, 127, 55]));
  write(repo, 'data/big.txt', bigFile(2400, 3));
  write(repo, 'pnpm-lock.yaml', lockfile(310, 2));
  write(
    repo,
    'src/no-newline.txt',
    'first line\nlast line now has a newline\n',
  );
  write(repo, 'src/windows.txt', 'alpha\r\nBETA\r\ngamma\r\n');
  write(repo, 'src/indent.ts', 'export function one() {\n    return 1;\n}\n');
  write(
    repo,
    'docs/notes with spaces.md',
    'Some notes.\nMore notes, edited.\n',
  );
  write(
    repo,
    'packages/really/deeply/nested/directory/structure/that/goes/on/and/on/component-with-a-long-name.tsx',
    'export function Component() {\n  return <div className="new">Hello there</div>;\n}\n',
  );
  write(repo, 'app/models.py', longModule(true));
  write(
    repo,
    'src/new-feature.ts',
    'export interface Feature {\n  id: string;\n  enabled: boolean;\n}\n\nexport function toggle(feature: Feature): Feature {\n  return { ...feature, enabled: !feature.enabled };\n}\n',
  );
  write(
    repo,
    'assets/icon.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#bf3989"/></svg>\n',
  );
  write(repo, 'debug.log', 'ignored\n');

  run(repo, 'branch', 'fix/typo', 'main');
  run(repo, 'worktree', 'add', '-q', worktree, 'fix/typo');
  write(
    worktree,
    'README.md',
    '# Demo app\n\nA small project used to test the diff viewr.\n\n## Usage\n\nRun `npm start`.\n',
  );
  write(
    worktree,
    'src/utils/format.ts',
    'export function format(value: number): string {\n  return value.toFixed(3);\n}\n',
  );

  return { repo, worktree, origin };
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const target = process.argv[2] ?? '.tmp/fixture';
  const result = makeRepo(target);
  process.stdout.write(`${result.repo}\n`);
}
