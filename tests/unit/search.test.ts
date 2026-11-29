import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Layer } from '../../src/shared/schema.ts';
import { caseSensitive, matcher } from '../../src/shared/search.ts';
import {
  contextLines,
  diffResponse,
  RequestError,
} from '../../src/server/diff.ts';
import {
  grepLimit,
  grepRepo,
  listPaths,
  parseGrepRecord,
  searchDiff,
} from '../../src/server/search.ts';
import { makeRepo } from '../fixtures/makeRepo.ts';

let repo = '';

function params(
  layers: Layer[],
  range: { from: string; to: string | null } | null = null,
) {
  return { cwd: repo, layers, base: null, range, ignoreWhitespace: false };
}

const uncommitted: Layer[] = ['staged', 'unstaged', 'untracked'];

function grepPaths(query: string, layers: Layer[] = uncommitted) {
  return grepRepo(params(layers), query, new AbortController().signal).then(
    (result) => new Set(result.matches.map((match) => match.path)),
  );
}

beforeAll(() => {
  repo = makeRepo(resolve('.tmp/unit-search')).repo;
});

describe('matcher', () => {
  it('ignores case only when the query has no capital letters', () => {
    expect(caseSensitive('timeout')).toBe(false);
    expect(caseSensitive('setTimeout')).toBe(true);
    expect(matcher('timeout')?.ranges('setTimeout(timeout)')).toEqual([
      [3, 10],
      [11, 18],
    ]);
    expect(matcher('Timeout')?.ranges('setTimeout(timeout)')).toEqual([
      [3, 10],
    ]);
    expect(matcher('')).toBeNull();
  });

  it('matches exact text only', () => {
    const find = matcher('rtries');
    expect(find?.test('retries')).toBe(false);
    expect(matcher('a.b')?.test('axb')).toBe(false);
    expect(matcher('a.b')?.ranges('a.b a.b')).toEqual([
      [0, 3],
      [4, 7],
    ]);
  });
});

describe('listPaths', () => {
  it('lists tracked and untracked files on disk for the working tree', async () => {
    const paths = await listPaths(params(uncommitted));
    expect(paths).toContain('src/utils/format.ts');
    expect(paths).toContain('src/new-feature.ts');
    expect(paths).not.toContain('src/remove-me.js');
    expect(paths).not.toContain('debug.log');
  });

  it('lists the index when only staged changes are shown', async () => {
    const paths = await listPaths(params(['staged']));
    expect(paths).toContain('src/modern/new-name.ts');
    expect(paths).toContain('src/remove-me.js');
    expect(paths).not.toContain('src/new-feature.ts');
  });

  it('lists the files of the last selected commit', async () => {
    const paths = await listPaths(params(['commits']));
    expect(paths).toContain('src/legacy/old-name.ts');
    expect(paths).not.toContain('src/modern/new-name.ts');
    expect(paths).not.toContain('src/new-feature.ts');
  });
});

describe('grepRepo', () => {
  it('uses smart case', async () => {
    expect(await grepPaths('timeout')).toEqual(
      new Set(['src/server.ts', 'src/timers.ts']),
    );
    expect(await grepPaths('Timeout')).toEqual(new Set(['src/timers.ts']));
  });

  it('searches untracked files and skips ignored ones', async () => {
    expect(await grepPaths('enabled')).toEqual(new Set(['src/new-feature.ts']));
    expect((await grepPaths('ignored')).has('debug.log')).toBe(false);
  });

  it('treats the query as plain text', async () => {
    expect(await grepPaths('value * 100')).toEqual(
      new Set(['src/utils/format.ts']),
    );
    expect((await grepPaths('val.e')).size).toBe(0);
  });

  it('searches the files of the selected commit when older commits are shown', async () => {
    const sha = execFileSync('git', ['rev-parse', 'HEAD~2'], { cwd: repo })
      .toString()
      .trim();
    const result = await grepRepo(
      params(['commits'], { from: sha, to: sha }),
      'percent',
      new AbortController().signal,
    );
    expect(result.matches.map((match) => match.path)).toContain(
      'src/utils/format.ts',
    );
    expect(result.matches.every((match) => !match.path.includes(':'))).toBe(
      true,
    );
    const older = await grepRepo(
      params(['commits'], { from: sha, to: sha }),
      'startTimer',
      new AbortController().signal,
    );
    expect(older.matches).toHaveLength(0);
  });

  it('returns the line number and text of each match', async () => {
    const result = await grepRepo(
      params(uncommitted),
      'toFixed',
      new AbortController().signal,
    );
    expect(result.matches).toEqual([
      {
        path: 'src/utils/format.ts',
        line: 2,
        text: '  return value.toFixed(digits);',
        clippedStart: false,
        clippedEnd: false,
      },
    ]);
  });

  it('stops at the result limit', async () => {
    writeFileSync(
      join(repo, 'many.txt'),
      Array.from({ length: grepLimit + 50 }, () => 'needle').join('\n'),
    );
    const result = await grepRepo(
      params(uncommitted),
      'needle',
      new AbortController().signal,
    );
    expect(result.matches).toHaveLength(grepLimit);
    expect(result.truncated).toBe(true);
  });
});

describe('parseGrepRecord', () => {
  it('clips long lines around the match and strips the revision', () => {
    const text = `${'x'.repeat(1000)}needle${'y'.repeat(1000)}`;
    const match = parseGrepRecord(
      Buffer.from(`abc123:src/min.js\u00003\u00001001\u0000${text}`),
      'abc123:',
      'needle',
    );
    expect(match?.path).toBe('src/min.js');
    expect(match?.line).toBe(3);
    expect(match?.text.length).toBe(400);
    expect(match?.text).toContain('needle');
    expect(match?.clippedStart).toBe(true);
    expect(match?.clippedEnd).toBe(true);
  });
});

describe('searchDiff', () => {
  it('finds matches in files whose diff is not loaded', async () => {
    const diff = await diffResponse(params(uncommitted));
    const big = diff.files.find((file) => file.path === 'data/big.txt');
    expect(big?.deferred).toBe('large');
    const result = await searchDiff(
      params(uncommitted),
      ['data/big.txt'],
      'line 2399:',
    );
    expect(result.files).toHaveLength(1);
    const [file] = result.files;
    expect(file?.hash).toBe(big?.hash);
    expect(file?.hits.map((hit) => [hit.side, hit.kind])).toEqual([
      ['old', 'del'],
      ['new', 'add'],
    ]);
    expect(file?.hits[0]?.ranges).toEqual([[0, 10]]);
  });
});

describe('contextLines', () => {
  it('returns the language and refuses binary files', async () => {
    const result = await contextLines(
      params(uncommitted),
      'src/utils/format.ts',
      1,
      3,
    );
    expect(result.lang).toBe('typescript');
    expect(result.total).toBe(7);
    await expect(
      contextLines(params(uncommitted), 'assets/logo.png', 1, 3),
    ).rejects.toBeInstanceOf(RequestError);
  });
});
