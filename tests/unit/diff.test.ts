import { execFileSync } from 'node:child_process';
import { chmodSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  assertListed,
  buildDiff,
  contextLines,
  defaultBase,
  diffResponse,
  readSide,
  RequestError,
  sinceViewed,
  snapshotFiles,
} from '../../src/server/diff.ts';
import { locateComments, locateLines } from '../../src/server/anchors.ts';
import { fileHistory, parseHistory } from '../../src/server/history.ts';
import { stageHunk, stagePaths } from '../../src/server/stage.ts';
import { makeRepo } from '../fixtures/makeRepo.ts';

let repo = '';

function params(layers: Parameters<typeof diffResponse>[0]['layers']) {
  return {
    cwd: repo,
    layers,
    base: null,
    range: null,
    ignoreWhitespace: false,
  };
}

function status(): string {
  return execFileSync('git', ['status', '--porcelain'], {
    cwd: repo,
  }).toString();
}

beforeAll(() => {
  repo = makeRepo(resolve('.tmp/unit-fixture')).repo;
});

describe('diffResponse', () => {
  it('lists all uncommitted changes including untracked files', async () => {
    const result = await diffResponse(
      params(['staged', 'unstaged', 'untracked']),
    );
    const byPath = new Map(result.files.map((file) => [file.path, file]));
    expect(byPath.get('src/new-feature.ts')?.status).toBe('untracked');
    expect(byPath.get('src/remove-me.js')?.status).toBe('deleted');
    expect(byPath.get('src/modern/new-name.ts')).toMatchObject({
      status: 'renamed',
      oldPath: 'src/legacy/old-name.ts',
    });
    expect(byPath.get('assets/logo.png')).toMatchObject({
      binary: true,
      image: true,
    });
    expect(byPath.get('pnpm-lock.yaml')?.deferred).toBe('generated');
    expect(byPath.get('data/big.txt')?.deferred).toBe('large');
    expect(byPath.get('docs/notes with spaces.md')?.hunks).toHaveLength(1);
    expect(byPath.has('debug.log')).toBe(false);
  });

  it('separates staged and unstaged changes', async () => {
    const staged = await diffResponse(params(['staged']));
    expect(staged.files.map((file) => file.path).sort()).toEqual([
      'src/modern/new-name.ts',
      'src/timers.ts',
    ]);
    expect(staged.hunkStaging).toBe('unstage');
    const unstaged = await diffResponse(params(['unstaged']));
    expect(unstaged.files.some((file) => file.path === 'src/timers.ts')).toBe(
      false,
    );
    expect(unstaged.files.some((file) => file.status === 'untracked')).toBe(
      false,
    );
  });

  it('shows branch commits against the merge base', async () => {
    const result = await diffResponse(params(['commits']));
    expect(result.base).toMatchObject({
      name: 'origin/main',
      ahead: 3,
      behind: 0,
    });
    expect(result.base?.commits.map((commit) => commit.subject)).toEqual([
      'docs: explain timers',
      'feat: add timers module',
      'feat: add percent formatter',
    ]);
    expect(result.files.map((file) => [file.path, file.status])).toEqual([
      ['docs/timers.md', 'added'],
      ['src/utils/format.ts', 'modified'],
      ['src/timers.ts', 'added'],
    ]);
  });

  it('shows only the selected commits', async () => {
    const all = await diffResponse(params(['commits']));
    const [latest, middle, oldest] = (all.base?.commits ?? []).map(
      (commit) => commit.sha,
    );
    if (!latest || !middle || !oldest) throw new Error('missing commits');
    const paths = async (range: { from: string; to: string | null }) =>
      (await diffResponse({ ...params(['commits']), range })).files.map(
        (file) => file.path,
      );
    expect(await paths({ from: latest, to: null })).toEqual(['docs/timers.md']);
    expect(await paths({ from: middle, to: middle })).toEqual([
      'src/timers.ts',
    ]);
    expect(await paths({ from: oldest, to: middle })).toEqual([
      'src/utils/format.ts',
      'src/timers.ts',
    ]);
    const lastTwo = await diffResponse({
      ...params(['commits', 'staged', 'unstaged', 'untracked']),
      range: { from: middle, to: null },
    });
    const timers = lastTwo.files.find((file) => file.path === 'src/timers.ts');
    expect(timers?.status).toBe('added');
    expect(
      lastTwo.files.some((file) => file.path === 'src/utils/format.ts'),
    ).toBe(false);
    expect(lastTwo.files.some((file) => file.status === 'untracked')).toBe(
      true,
    );
  });

  it('rejects commit ranges that do not fit the branch', async () => {
    const all = await diffResponse(params(['commits']));
    const [latest, middle] = (all.base?.commits ?? []).map(
      (commit) => commit.sha,
    );
    if (!latest || !middle) throw new Error('missing commits');
    const attempt = (
      layers: Parameters<typeof params>[0],
      range: { from: string; to: string | null },
    ) => diffResponse({ ...params(layers), range });
    await expect(
      attempt(['commits'], { from: 'f'.repeat(40), to: null }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      attempt(['commits'], { from: middle, to: 'HEAD' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      attempt(['commits'], { from: latest, to: middle }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      attempt(['commits', 'staged'], { from: middle, to: middle }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects an unknown base branch', async () => {
    await expect(
      diffResponse({ ...params(['commits']), base: 'nope' }),
    ).rejects.toBeInstanceOf(RequestError);
  });

  it('adds word level marks to paired lines', async () => {
    const result = await diffResponse(params(['unstaged']));
    const server = result.files.find((file) => file.path === 'src/server.ts');
    const marked = server?.hunks
      .flatMap((hunk) => hunk.lines)
      .filter((line) => line.segs.some((seg) => seg[2] === 1));
    expect(marked?.length).toBeGreaterThan(0);
  });

  it('changes the fingerprint when a file changes', async () => {
    const before = await diffResponse(params(['unstaged', 'untracked']));
    writeFileSync(
      join(repo, 'src/new-feature.ts'),
      'export const changed = true;\n',
    );
    const after = await diffResponse(params(['unstaged', 'untracked']));
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });
});

describe('file content helpers', () => {
  it('reads context lines from the target side', async () => {
    const result = await contextLines(
      params(['unstaged']),
      'src/server.ts',
      1,
      3,
    );
    expect(result.total).toBeGreaterThan(20);
    expect(
      result.lines.map((line) => line.map((seg) => seg[0]).join('')),
    ).toEqual([
      "import { createServer } from 'node:http';",
      "import { readFile } from 'node:fs/promises';",
      '',
    ]);
  });

  it('refuses paths outside the worktree', async () => {
    await expect(
      readSide(repo, 'worktree', '../outside.txt', {
        base: null,
        head: null,
      }),
    ).rejects.toThrow();
  });
});

describe('staging', () => {
  it('stages and unstages a single hunk', async () => {
    const built = await buildDiff(params(['unstaged']), ['app/models.py'], {
      deferLarge: false,
    });
    const file = built.files[0];
    expect(file?.hunks).toHaveLength(2);
    await stageHunk(repo, 'stage', 'app/models.py', file?.hash ?? '', 0);
    expect(status()).toContain('MM app/models.py');
    const staged = await buildDiff(params(['staged']), ['app/models.py'], {
      deferLarge: false,
    });
    expect(staged.files[0]?.hunks).toHaveLength(1);
    await stageHunk(
      repo,
      'unstage',
      'app/models.py',
      staged.files[0]?.hash ?? '',
      0,
    );
    expect(status()).toContain(' M app/models.py');
  });

  it('refuses a hunk when the file changed since it was loaded', async () => {
    await expect(
      stageHunk(repo, 'stage', 'app/models.py', 'stale', 0),
    ).rejects.toBeInstanceOf(RequestError);
  });

  it('stages and unstages whole files including untracked ones', async () => {
    await stagePaths(repo, 'stage', ['src/new-feature.ts']);
    expect(status()).toContain('A  src/new-feature.ts');
    await stagePaths(repo, 'unstage', ['src/new-feature.ts']);
    expect(status()).toContain('?? src/new-feature.ts');
  });
});

describe('base branch validation', () => {
  it('rejects values that look like options', async () => {
    await expect(
      diffResponse({ ...params(['commits']), base: '--output=/tmp/x' }),
    ).rejects.toBeInstanceOf(RequestError);
  });
});

describe('robustness', () => {
  it('notices staging done outside the UI', async () => {
    const view = params(['staged', 'unstaged', 'untracked']);
    const before = await diffResponse(view);
    execFileSync('git', ['add', 'README.md'], { cwd: repo });
    const after = await diffResponse(view);
    execFileSync('git', ['reset', '-q', 'README.md'], { cwd: repo });
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it('skips untracked files that cannot be read', async () => {
    const locked = join(repo, 'locked.txt');
    writeFileSync(locked, 'secret\n');
    chmodSync(locked, 0);
    try {
      const result = await diffResponse(params(['untracked']));
      expect(
        result.files.some((file) => file.path === 'src/new-feature.ts'),
      ).toBe(true);
    } finally {
      chmodSync(locked, 0o644);
    }
  });

  it('accepts names that start with two dots', async () => {
    writeFileSync(join(repo, '..env'), 'A=1\n');
    const result = await contextLines(params(['untracked']), '..env', 1, 1);
    expect(result.total).toBe(1);
  });

  it('shows a file replaced by a symlink as one entry', async () => {
    const path = join(repo, 'README.md');
    rmSync(path);
    symlinkSync('docs/notes with spaces.md', path);
    try {
      const result = await diffResponse(params(['unstaged']));
      const entries = result.files.filter((file) => file.path === 'README.md');
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        status: 'modified',
        oldMode: '100644',
        newMode: '120000',
      });
    } finally {
      execFileSync('git', ['checkout', '--', 'README.md'], { cwd: repo });
    }
  });

  it('marks very large untracked files as too large without reading them', async () => {
    const big = join(repo, 'huge.bin');
    writeFileSync(big, Buffer.alloc(9 * 1024 * 1024, 97));
    try {
      const result = await diffResponse(params(['untracked']));
      const file = result.files.find((entry) => entry.path === 'huge.bin');
      expect(file).toMatchObject({ tooLarge: true, hunks: [] });
    } finally {
      rmSync(big);
    }
  });
});

describe('worktree reads', () => {
  it('only reads files that git lists', async () => {
    await expect(assertListed(repo, 'src/server.ts')).resolves.toBeUndefined();
    await expect(
      assertListed(repo, 'src/new-feature.ts'),
    ).resolves.toBeUndefined();
    await expect(assertListed(repo, '.git/config')).rejects.toMatchObject({
      status: 404,
    });
    await expect(assertListed(repo, 'debug.log')).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      contextLines(params(['unstaged']), '.git/HEAD', 1, 5),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('default base', () => {
  it('skips an origin/HEAD that points at a missing branch', async () => {
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: repo }).toString();
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/gone');
    try {
      expect(await defaultBase(repo)).toBe('origin/main');
    } finally {
      git('remote', 'set-head', 'origin', 'main');
    }
  });
});

describe('duplicate paths', () => {
  it('lists a path once when it is deleted in the index but still on disk', async () => {
    execFileSync('git', ['rm', '-q', '--cached', 'src/windows.txt'], {
      cwd: repo,
    });
    try {
      const result = await diffResponse(
        params(['staged', 'unstaged', 'untracked']),
      );
      const matches = result.files.filter(
        (file) => file.path === 'src/windows.txt',
      );
      expect(matches).toHaveLength(1);
    } finally {
      execFileSync('git', ['add', 'src/windows.txt'], { cwd: repo });
    }
  });
});

describe('changes since a file was viewed', () => {
  const path = 'src/new-feature.ts';
  const view = () => params(['unstaged', 'untracked']);

  async function hashOf(target: string): Promise<string> {
    const file = (await diffResponse(view())).files.find(
      (entry) => entry.path === target,
    );
    if (!file) throw new Error('missing file');
    return file.hash;
  }

  it('shows only what changed after the saved version', async () => {
    writeFileSync(
      join(repo, path),
      'export const one = 1;\nexport const two = 2;\n',
    );
    const saved = await snapshotFiles(view(), [
      { path, oldPath: null, hash: await hashOf(path) },
    ]);
    const blob = saved[path] ?? '';
    expect(blob).toMatch(/^[0-9a-f]{40}$/);
    writeFileSync(
      join(repo, path),
      'export const one = 1;\nexport const two = 3;\n',
    );
    const since = await sinceViewed(view(), path, blob);
    expect(
      since.hunks
        .flatMap((hunk) => hunk.lines)
        .filter((line) => line.kind !== 'ctx')
        .map((line) => [line.kind, line.segs.map((seg) => seg[0]).join('')]),
    ).toEqual([
      ['del', 'export const two = 2;'],
      ['add', 'export const two = 3;'],
    ]);
    expect(since.newTotalLines).toBe(2);
    expect(since.viewedBlob).toBe(blob);
    expect(since.canStage).toBe(false);
  });

  it('shows no changes when the content is the same', async () => {
    const saved = await snapshotFiles(view(), [
      { path, oldPath: null, hash: await hashOf(path) },
    ]);
    const since = await sinceViewed(view(), path, saved[path] ?? '');
    expect(since.hunks).toEqual([]);
  });

  it('does not save a version when the file changed after it was loaded', async () => {
    const saved = await snapshotFiles(view(), [
      { path, oldPath: null, hash: 'outdated' },
    ]);
    expect(saved).toEqual({});
  });

  it('reports a saved version that is gone', async () => {
    await expect(
      sinceViewed(view(), path, 'f'.repeat(40)),
    ).rejects.toMatchObject({ status: 404 });
    await expect(sinceViewed(view(), path, 'nope')).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe('comment anchors', () => {
  it('finds lines at their place, where they moved, or nowhere', () => {
    const lines = ['a', 'b', 'c', 'b', 'c', 'd'];
    expect(locateLines(lines, ['b', 'c'], 2)).toBe(2);
    expect(locateLines(lines, ['b', 'c'], 5)).toBe(4);
    expect(locateLines(lines, ['c', 'd'], 1)).toBe(5);
    expect(locateLines(lines, ['x'], 1)).toBeNull();
    expect(locateLines(lines, ['d', 'e'], 6)).toBeNull();
  });

  it('places comments against the current files', async () => {
    const path = 'src/new-feature.ts';
    writeFileSync(
      join(repo, path),
      'export const moved = 0;\nexport const one = 1;\nexport const two = 2;\n',
    );
    const anchors = await locateComments(params(['unstaged', 'untracked']), [
      {
        id: 'moved',
        path,
        side: 'new',
        start: 1,
        lines: ['export const one = 1;'],
      },
      {
        id: 'gone',
        path,
        side: 'new',
        start: 2,
        lines: ['export const two = 3;'],
      },
      {
        id: 'missing',
        path: 'src/none.ts',
        side: 'new',
        start: 1,
        lines: ['x'],
      },
    ]);
    expect(anchors).toEqual({
      moved: { start: 2, end: 2 },
      gone: null,
      missing: null,
    });
  });
});

describe('file history', () => {
  it('lists the commits that changed a file, newest first', async () => {
    const history = await fileHistory(repo, 'src/utils/format.ts');
    expect(history.truncated).toBe(false);
    expect(history.commits.map((commit) => commit.subject)).toEqual([
      'feat: add percent formatter',
      'initial commit',
    ]);
    expect(history.commits[0]?.path).toBe('src/utils/format.ts');
    expect(history.commits[0]?.sha).toMatch(/^[0-9a-f]{40}$/);
  });

  it('reads the file as it was at a commit', async () => {
    const history = await fileHistory(repo, 'src/utils/format.ts');
    const oldest = history.commits[1]?.sha ?? '';
    const now = await contextLines(
      params(['unstaged']),
      'src/utils/format.ts',
      1,
      100,
    );
    const then = await contextLines(
      params(['unstaged']),
      'src/utils/format.ts',
      1,
      100,
      oldest,
    );
    expect(then.total).toBeLessThan(now.total);
    await expect(
      contextLines(params(['unstaged']), 'src/utils/format.ts', 1, 2, 'HEAD'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('says which version the old side comes from', async () => {
    const rev = (name: string) =>
      execFileSync('git', ['rev-parse', name], { cwd: repo }).toString().trim();
    const oldRev = async (layers: Parameters<typeof params>[0]) =>
      (await diffResponse(params(layers))).oldRev;
    expect(await oldRev(['commits', 'staged', 'unstaged'])).toBe(rev('main'));
    expect(await oldRev(['staged', 'unstaged'])).toBe(rev('HEAD'));
    expect(await oldRev(['unstaged'])).toBe('index');
    expect(await oldRev(['untracked'])).toBeNull();
  });

  it('reads the staged version of a file', async () => {
    const lines = async (rev: string | null) =>
      (
        await contextLines(params(['unstaged']), 'src/indent.ts', 1, 100, rev)
      ).lines.map((segs) => segs.map(([text]) => text).join(''));
    expect(await lines(null)).toContain('    return 1;');
    expect(await lines('index')).toContain('  return 1;');
  });

  it('keeps the old name of a renamed file and skips deletions', () => {
    const sha = (digit: string) => digit.repeat(40);
    const out = [
      `\x1e${sha('a')}\x1fmove it\x1fAda\x1f2026-01-02T00:00:00Z\0\nR100\0old.ts\0new.ts\0`,
      `\x1e${sha('b')}\x1fdrop it\x1fAda\x1f2026-01-01T12:00:00Z\0\nD\0old.ts\0`,
      `\x1e${sha('c')}\x1fadd it\x1fAda\x1f2026-01-01T00:00:00Z\0\nA\0old.ts\0`,
    ].join('');
    expect(parseHistory(out)).toEqual([
      {
        sha: sha('a'),
        subject: 'move it',
        author: 'Ada',
        date: '2026-01-02T00:00:00Z',
        path: 'new.ts',
      },
      {
        sha: sha('c'),
        subject: 'add it',
        author: 'Ada',
        date: '2026-01-01T00:00:00Z',
        path: 'old.ts',
      },
    ]);
  });
});
