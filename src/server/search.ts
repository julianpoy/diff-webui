import { diffEnds } from '../shared/layers.ts';
import type {
  DiffHit,
  DiffSearchResponse,
  GrepMatch,
  GrepResponse,
} from '../shared/schema.ts';
import { caseSensitive, matcher } from '../shared/search.ts';
import {
  buildDiff,
  safeRelativePath,
  sideContext,
  type DiffParams,
} from './diff.ts';
import { git, gitRecords } from './git.ts';

export const grepLimit = 1000;
const clipBefore = 120;
const clipLength = 400;

function nulList(out: string): string[] {
  return out.split('\0').filter(Boolean);
}

function stripCr(text: string): string {
  return text.endsWith('\r') ? text.slice(0, -1) : text;
}

export async function listPaths(params: DiffParams): Promise<string[]> {
  const toEnd = diffEnds(params.layers)?.to ?? 'worktree';
  const { cwd } = params;
  if (toEnd === 'head' || toEnd === 'base') {
    const { head } = await sideContext(params);
    if (!head) return [];
    return nulList(
      await git(['ls-tree', '-r', '-z', '--name-only', '--full-tree', head], {
        cwd,
      }),
    );
  }
  if (toEnd === 'index')
    return nulList(
      await git(['ls-files', '-z', '--cached', '--deduplicate'], { cwd }),
    );
  const [listed, deleted] = await Promise.all([
    git(
      [
        'ls-files',
        '-z',
        '--cached',
        '--others',
        '--exclude-standard',
        '--deduplicate',
      ],
      { cwd },
    ),
    git(['ls-files', '-z', '--deleted'], { cwd }),
  ]);
  const gone = new Set(nulList(deleted));
  return nulList(listed).filter((path) => !gone.has(path));
}

export function parseGrepRecord(
  record: Buffer,
  prefix: string,
  query: string,
): GrepMatch | null {
  const first = record.indexOf(0);
  const second = first === -1 ? -1 : record.indexOf(0, first + 1);
  const third = second === -1 ? -1 : record.indexOf(0, second + 1);
  if (third === -1) return null;
  let path = record.subarray(0, first).toString('utf8');
  if (prefix && path.startsWith(prefix)) path = path.slice(prefix.length);
  const line = Number(record.subarray(first + 1, second).toString('utf8'));
  if (!Number.isInteger(line) || line < 1) return null;
  const full = stripCr(record.subarray(third + 1).toString('utf8'));
  if (full.length <= clipLength)
    return { path, line, text: full, clippedStart: false, clippedEnd: false };
  const hit = matcher(query)?.ranges(full)[0]?.[0] ?? 0;
  const start = Math.max(0, hit - clipBefore);
  const end = Math.min(full.length, start + clipLength);
  return {
    path,
    line,
    text: full.slice(start, end),
    clippedStart: start > 0,
    clippedEnd: end < full.length,
  };
}

export async function grepRepo(
  params: DiffParams,
  query: string,
  signal: AbortSignal,
): Promise<GrepResponse> {
  if (!query) return { matches: [], truncated: false };
  const toEnd = diffEnds(params.layers)?.to ?? 'worktree';
  const args = [
    '-c',
    'grep.fallbackToNoIndex=false',
    'grep',
    '-n',
    '--column',
    '-z',
    '-I',
    '--no-color',
    '--fixed-strings',
  ];
  if (!caseSensitive(query)) args.push('-i');
  let prefix = '';
  if (toEnd === 'worktree') args.push('--untracked', '-e', query, '--');
  else if (toEnd === 'index') args.push('--cached', '-e', query, '--');
  else {
    const { head } = await sideContext(params);
    if (!head) return { matches: [], truncated: false };
    prefix = `${head}:`;
    args.push('-e', query, head, '--');
  }
  const { records, truncated } = await gitRecords(args, {
    cwd: params.cwd,
    limit: grepLimit,
    signal,
    okCodes: [0, 1],
  });
  const matches: GrepMatch[] = [];
  for (const record of records) {
    const match = parseGrepRecord(record, prefix, query);
    if (match) matches.push(match);
  }
  return { matches, truncated };
}

export async function searchDiff(
  params: DiffParams,
  paths: string[],
  query: string,
): Promise<DiffSearchResponse> {
  const find = matcher(query);
  if (!find || paths.length === 0) return { files: [] };
  const wanted = new Set(paths.map(safeRelativePath));
  const built = await buildDiff(params, [...wanted], { deferLarge: true });
  const files: DiffSearchResponse['files'] = [];
  for (const file of built.files) {
    if (!wanted.has(file.path)) continue;
    const parsed = built.parsed.get(file.path);
    if (!parsed) continue;
    const hits: DiffHit[] = [];
    for (const hunk of parsed.hunks) {
      for (const line of hunk.lines) {
        const number = line.kind === 'del' ? line.oldNo : line.newNo;
        if (number === null) continue;
        const ranges = find.ranges(stripCr(line.text));
        if (ranges.length === 0) continue;
        hits.push({
          side: line.kind === 'del' ? 'old' : 'new',
          line: number,
          kind: line.kind,
          ranges,
        });
      }
    }
    files.push({ path: file.path, hash: file.hash, hits });
  }
  return { files };
}
