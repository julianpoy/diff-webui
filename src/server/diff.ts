import { createHash } from 'node:crypto';
import { lstat, readFile, readlink, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path';
import {
  diffEnds,
  hunkStagingMode,
  stagedRev,
  type DiffEnd,
} from '../shared/layers.ts';
import type {
  BaseInfo,
  Commit,
  CommitRange,
  DiffFile,
  DiffLine,
  DiffResponse,
  Hunk,
  Layer,
  Segment,
} from '../shared/schema.ts';
import { git, gitBuffer, gitMaybe, resolveHead } from './git.ts';
import {
  detectLanguage,
  getPalette,
  tokenize,
  toSegments,
  type TokenLine,
} from './highlight.ts';
import { parseDiff, type ParsedFile, type RawHunk } from './parse.ts';
import { wordMarks, type Marks } from './wordDiff.ts';

export class RequestError extends Error {
  readonly status: 400 | 404 | 409 | 415;

  constructor(status: 400 | 404 | 409 | 415, message: string) {
    super(message);
    this.status = status;
  }
}

export interface DiffParams {
  cwd: string;
  layers: Layer[];
  base: string | null;
  range: CommitRange | null;
  ignoreWhitespace: boolean;
}

interface UntrackedEntry {
  path: string;
  size: number;
  mtimeMs: number;
  mode: number;
  kind: 'file' | 'symlink' | 'directory' | 'other';
}

interface Revisions {
  head: string | null;
  mergeBase: string | null;
  baseName: string | null;
  start: string | null;
  tip: string | null;
}

interface Collected extends Revisions {
  ends: { from: DiffEnd; to: DiffEnd } | null;
  raw: string;
  untracked: UntrackedEntry[];
  fingerprint: string;
}

const largeLineLimit = 1500;
const hardLineLimit = 30000;
const maxCommits = 200;
const shaPattern = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const maxUntrackedBytes = 8 * 1024 * 1024;
const maxUntrackedFiles = 2000;

const imageExtensions = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'avif',
  'ico',
  'bmp',
]);

const generatedPatterns = [
  /(^|\/)pnpm-lock\.yaml$/,
  /(^|\/)package-lock\.json$/,
  /(^|\/)npm-shrinkwrap\.json$/,
  /(^|\/)yarn\.lock$/,
  /(^|\/)bun\.lockb?$/,
  /(^|\/)Cargo\.lock$/,
  /(^|\/)poetry\.lock$/,
  /(^|\/)uv\.lock$/,
  /(^|\/)Gemfile\.lock$/,
  /(^|\/)composer\.lock$/,
  /(^|\/)Podfile\.lock$/,
  /(^|\/)go\.sum$/,
  /(^|\/)flake\.lock$/,
  /\.min\.(js|css)$/,
  /\.map$/,
];

const emptyTrees = new Map<string, string>();

async function emptyTreeFor(cwd: string): Promise<string> {
  const known = emptyTrees.get(cwd);
  if (known) return known;
  const out = await git(['hash-object', '-t', 'tree', '--stdin'], {
    cwd,
    input: '',
  });
  const sha = out.trim();
  emptyTrees.set(cwd, sha);
  return sha;
}

function sha1(value: string | Buffer): string {
  return createHash('sha1').update(value).digest('hex');
}

export function safeRelativePath(path: string): string {
  if (!path || path.includes('\0') || isAbsolute(path)) {
    throw new RequestError(400, 'Invalid path');
  }
  const normalized = normalize(path);
  if (
    normalized === '..' ||
    normalized.startsWith(`..${sep}`) ||
    normalized === '.'
  ) {
    throw new RequestError(400, 'Invalid path');
  }
  return normalized;
}

export async function defaultBase(cwd: string): Promise<string | null> {
  const remoteHead = await gitMaybe(
    ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD'],
    { cwd },
  );
  const candidates = ['origin/main', 'main', 'origin/master', 'master'];
  if (remoteHead && remoteHead.trim()) candidates.unshift(remoteHead.trim());
  for (const candidate of candidates) {
    const ok = await gitMaybe(
      ['rev-parse', '--verify', '-q', `${candidate}^{commit}`],
      { cwd },
    );
    if (ok) return candidate;
  }
  return null;
}

export async function listBranches(cwd: string): Promise<string[]> {
  const out = await git(
    [
      'for-each-ref',
      '--sort=-committerdate',
      '--format=%(refname:short)%00%(symref)',
      'refs/heads',
      'refs/remotes',
    ],
    { cwd },
  );
  return out
    .split('\n')
    .map((line) => line.split('\0'))
    .filter(([name, symref]) => name && !symref)
    .map(([name]) => name ?? '')
    .filter((name) => name !== '' && !name.endsWith('/HEAD'));
}

function diffFlags(ignoreWhitespace: boolean): string[] {
  const flags = [
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--find-renames',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    '--no-relative',
    '--submodule=short',
  ];
  if (ignoreWhitespace) flags.push('--ignore-all-space');
  return flags;
}

async function trackedDiff(
  params: DiffParams,
  ends: { from: DiffEnd; to: DiffEnd },
  start: string | null,
  tip: string | null,
  pathspec: string[] | null,
): Promise<string> {
  const empty = await emptyTreeFor(params.cwd);
  const revFor = (end: DiffEnd): string | null => {
    if (end === 'base') return start ?? empty;
    if (end === 'head') return tip ?? empty;
    return null;
  };
  const args = [
    '--literal-pathspecs',
    'diff',
    ...diffFlags(params.ignoreWhitespace),
  ];
  const fromRev = revFor(ends.from);
  if (ends.from === 'index') {
    if (ends.to !== 'worktree') return '';
  } else if (fromRev) {
    if (ends.to === 'index') args.push('--cached', fromRev);
    else if (ends.to === 'worktree') args.push(fromRev);
    else {
      const toRev = revFor('head');
      if (!toRev || toRev === fromRev) return '';
      args.push(fromRev, toRev);
    }
  }
  args.push('--');
  if (pathspec) args.push(...pathspec);
  return git(args, { cwd: params.cwd });
}

async function listUntracked(
  cwd: string,
  pathspec: string[] | null,
): Promise<UntrackedEntry[]> {
  const args = [
    '--literal-pathspecs',
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
  ];
  if (pathspec) args.push(...pathspec);
  const out = await git(args, { cwd });
  const paths = out.split('\0').filter(Boolean).slice(0, maxUntrackedFiles);
  const entries = await Promise.all(
    paths.map(async (path): Promise<UntrackedEntry | null> => {
      try {
        const stat = await lstat(join(cwd, path));
        const kind = stat.isSymbolicLink()
          ? 'symlink'
          : stat.isDirectory()
            ? 'directory'
            : stat.isFile()
              ? 'file'
              : 'other';
        return {
          path: path.replace(/\/$/, ''),
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          mode: stat.mode,
          kind,
        };
      } catch {
        return null;
      }
    }),
  );
  return entries.filter((entry): entry is UntrackedEntry => entry !== null);
}

async function resolveMergeBase(
  cwd: string,
  base: string,
  head: string | null,
): Promise<string | null> {
  if (base.startsWith('-') || /[\s\0~^:?*[\\]/.test(base)) {
    throw new RequestError(400, `Invalid base branch: ${base}`);
  }
  const valid = await gitMaybe(
    ['rev-parse', '--verify', '-q', `${base}^{commit}`],
    { cwd },
  );
  if (!valid) throw new RequestError(400, `Unknown base branch: ${base}`);
  if (!head) return null;
  const out = await gitMaybe(['merge-base', base, head], { cwd });
  return out ? out.trim() : valid.trim();
}

async function indexState(cwd: string, head: string | null): Promise<string> {
  const out = await gitMaybe(
    [
      'diff-index',
      '--cached',
      '--raw',
      '-z',
      head ?? (await emptyTreeFor(cwd)),
    ],
    { cwd },
  );
  return out ?? '';
}

async function branchCommits(
  cwd: string,
  mergeBase: string,
  head: string,
): Promise<string[]> {
  const out = await gitMaybe(
    [
      'rev-list',
      '--first-parent',
      '-n',
      String(maxCommits + 1),
      `${mergeBase}..${head}`,
    ],
    { cwd },
  );
  return (out ?? '').split('\n').filter(Boolean);
}

async function resolveRange(
  params: DiffParams,
  range: CommitRange,
  mergeBase: string | null,
  head: string | null,
): Promise<{ start: string | null; tip: string }> {
  const gone = new RequestError(
    409,
    'The selected commits are no longer on this branch.',
  );
  if (
    !shaPattern.test(range.from) ||
    (range.to !== null && !shaPattern.test(range.to))
  ) {
    throw new RequestError(400, 'Invalid commit');
  }
  if (!head || !mergeBase) throw gone;
  const commits = await branchCommits(params.cwd, mergeBase, head);
  const fromIndex = commits.indexOf(range.from);
  const toIndex = range.to === null ? 0 : commits.indexOf(range.to);
  const tip = commits[toIndex];
  if (fromIndex === -1 || toIndex === -1 || !tip) throw gone;
  if (toIndex > fromIndex)
    throw new RequestError(400, 'The range must start before it ends.');
  if (toIndex > 0 && params.layers.some((layer) => layer !== 'commits')) {
    throw new RequestError(
      400,
      'Uncommitted changes can only be shown with the latest commit.',
    );
  }
  const complete = commits.length <= maxCommits;
  if (complete && toIndex === 0 && fromIndex === commits.length - 1)
    return { start: mergeBase, tip };
  const parent = await gitMaybe(
    ['rev-parse', '--verify', '-q', `${range.from}^`],
    { cwd: params.cwd },
  );
  return { start: parent ? parent.trim() : null, tip };
}

async function resolveRevisions(params: DiffParams): Promise<Revisions> {
  const head = await resolveHead(params.cwd);
  if (!params.layers.includes('commits')) {
    return { head, mergeBase: null, baseName: null, start: null, tip: head };
  }
  const baseName = params.base ?? (await defaultBase(params.cwd));
  if (!baseName) throw new RequestError(400, 'No base branch found');
  const mergeBase = await resolveMergeBase(params.cwd, baseName, head);
  if (!params.range)
    return { head, mergeBase, baseName, start: mergeBase, tip: head };
  const { start, tip } = await resolveRange(
    params,
    params.range,
    mergeBase,
    head,
  );
  return { head, mergeBase, baseName, start, tip };
}

export async function collect(
  params: DiffParams,
  pathspec: string[] | null,
): Promise<Collected> {
  const revisions = await resolveRevisions(params);
  const { head, start, tip } = revisions;
  const ends = diffEnds(params.layers);
  const [raw, untracked, index] = await Promise.all([
    ends
      ? trackedDiff(params, ends, start, tip, pathspec)
      : Promise.resolve(''),
    params.layers.includes('untracked')
      ? listUntracked(params.cwd, pathspec)
      : Promise.resolve([]),
    indexState(params.cwd, head),
  ]);
  const hash = createHash('sha1');
  hash.update(
    `${head}\0${start}\0${tip}\0${params.layers.join(',')}\0${params.ignoreWhitespace}\0`,
  );
  hash.update(raw);
  hash.update(index);
  for (const entry of untracked) {
    hash.update(
      `\0${entry.path}\0${entry.size}\0${entry.mtimeMs}\0${entry.mode}`,
    );
  }
  return {
    ...revisions,
    ends,
    raw,
    untracked,
    fingerprint: hash.digest('hex').slice(0, 20),
  };
}

interface PathStatus {
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
}

async function readStatus(cwd: string): Promise<Map<string, PathStatus>> {
  const out = await git(
    ['status', '--porcelain=v2', '-z', '--untracked-files=all'],
    { cwd },
  );
  const map = new Map<string, PathStatus>();
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    const kind = part.charAt(0);
    if (kind === '?') {
      map.set(part.slice(2), {
        staged: false,
        unstaged: false,
        untracked: true,
      });
      continue;
    }
    if (kind !== '1' && kind !== '2' && kind !== 'u') continue;
    const fields = part.split(' ');
    const xy = fields[1] ?? '..';
    const fieldCount = kind === '1' ? 8 : kind === '2' ? 9 : 10;
    const path = fields.slice(fieldCount).join(' ');
    const status: PathStatus = {
      staged: xy.charAt(0) !== '.',
      unstaged: xy.charAt(1) !== '.',
      untracked: false,
    };
    map.set(path, status);
    if (kind === '2') {
      const original = parts[i + 1];
      if (original) map.set(original, status);
      i++;
    }
  }
  return map;
}

async function generatedAttributes(
  cwd: string,
  paths: string[],
): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  const out = await gitMaybe(
    ['check-attr', '-z', '--stdin', 'linguist-generated'],
    {
      cwd,
      input: paths.join('\0') + '\0',
    },
  );
  const result = new Set<string>();
  if (!out) return result;
  const parts = out.split('\0');
  for (let i = 0; i + 2 < parts.length; i += 3) {
    const path = parts[i];
    const value = parts[i + 2];
    if (path && (value === 'set' || value === 'true')) result.add(path);
  }
  return result;
}

async function baseInfo(
  cwd: string,
  name: string,
  mergeBase: string | null,
  head: string | null,
): Promise<BaseInfo> {
  if (!head || !mergeBase) {
    return {
      name,
      mergeBase,
      ahead: 0,
      behind: 0,
      commits: [],
      truncated: false,
    };
  }
  const [behindCount, aheadCount, log] = await Promise.all([
    gitMaybe(['rev-list', '--count', `${head}..${name}`], { cwd }),
    gitMaybe(
      ['rev-list', '--count', '--first-parent', `${mergeBase}..${head}`],
      { cwd },
    ),
    gitMaybe(
      [
        'log',
        '--no-color',
        '--first-parent',
        '-n',
        String(maxCommits + 1),
        '--format=%H%x1f%s%x1f%an%x1f%cI%x1e',
        `${mergeBase}..${head}`,
      ],
      { cwd },
    ),
  ]);
  const behind = parseInt(behindCount ?? '0', 10) || 0;
  const ahead = parseInt(aheadCount ?? '0', 10) || 0;
  const commits: Commit[] = (log ?? '')
    .split('\x1e')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [sha, subject, author, date] = entry.split('\x1f');
      return {
        sha: sha ?? '',
        subject: subject ?? '',
        author: author ?? '',
        date: date ?? '',
      };
    });
  return {
    name,
    mergeBase,
    ahead,
    behind,
    commits: commits.slice(0, maxCommits),
    truncated: commits.length > maxCommits,
  };
}

function lineCount(file: ParsedFile): number {
  return file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
}

function stripCr(text: string): string {
  return text.endsWith('\r') ? text.slice(0, -1) : text;
}

async function renderHunk(hunk: RawHunk, lang: string | null): Promise<Hunk> {
  const oldSide: string[] = [];
  const newSide: string[] = [];
  const oldIndex: number[] = [];
  const newIndex: number[] = [];
  hunk.lines.forEach((line, index) => {
    const text = stripCr(line.text);
    if (line.kind !== 'add') {
      oldIndex[index] = oldSide.length;
      oldSide.push(text);
    }
    if (line.kind !== 'del') {
      newIndex[index] = newSide.length;
      newSide.push(text);
    }
  });
  const [oldTokens, newTokens] = await Promise.all([
    oldSide.length > 0
      ? tokenize(oldSide.join('\n'), lang)
      : Promise.resolve([]),
    newSide.length > 0
      ? tokenize(newSide.join('\n'), lang)
      : Promise.resolve([]),
  ]);
  const marks = new Map<number, Marks>();
  let i = 0;
  while (i < hunk.lines.length) {
    if (hunk.lines[i]?.kind !== 'del') {
      i++;
      continue;
    }
    const delStart = i;
    while (hunk.lines[i]?.kind === 'del') i++;
    const addStart = i;
    while (hunk.lines[i]?.kind === 'add') i++;
    const pairs = Math.min(addStart - delStart, i - addStart);
    for (let p = 0; p < pairs; p++) {
      const del = hunk.lines[delStart + p];
      const add = hunk.lines[addStart + p];
      if (!del || !add) continue;
      const result = wordMarks(stripCr(del.text), stripCr(add.text));
      if (result) {
        marks.set(delStart + p, result[0]);
        marks.set(addStart + p, result[1]);
      }
    }
  }
  const lines: DiffLine[] = hunk.lines.map((line, index) => {
    const text = stripCr(line.text);
    const sideIndex = line.kind === 'del' ? oldIndex[index] : newIndex[index];
    const source = line.kind === 'del' ? oldTokens : newTokens;
    const tokens: TokenLine = (sideIndex === undefined
      ? undefined
      : source[sideIndex]) ?? [[text, 0]];
    const segs: Segment[] = toSegments(
      tokens,
      line.kind === 'ctx' ? [] : (marks.get(index) ?? []),
    );
    return {
      kind: line.kind,
      oldNo: line.oldNo,
      newNo: line.newNo,
      segs,
      noEol: line.noEol,
    };
  });
  return {
    header: hunk.header,
    section: hunk.section,
    oldStart: hunk.oldStart,
    oldLines: hunk.oldLines,
    newStart: hunk.newStart,
    newLines: hunk.newLines,
    lines,
  };
}

const hunkCache = new Map<string, Hunk[]>();

async function renderHunks(
  file: ParsedFile,
  lang: string | null,
  hash: string,
): Promise<Hunk[]> {
  const key = `${hash}:${lang}`;
  const cached = hunkCache.get(key);
  if (cached) {
    hunkCache.delete(key);
    hunkCache.set(key, cached);
    return cached;
  }
  const hunks: Hunk[] = [];
  for (const hunk of file.hunks) hunks.push(await renderHunk(hunk, lang));
  hunkCache.set(key, hunks);
  while (hunkCache.size > 600) {
    const oldest = hunkCache.keys().next().value;
    if (oldest === undefined) break;
    hunkCache.delete(oldest);
  }
  return hunks;
}

interface ReadBudget {
  remaining: number;
}

const untrackedBudgetBytes = 48 * 1024 * 1024;
const untrackedReadConcurrency = 8;

async function synthesizeAll(
  cwd: string,
  entries: UntrackedEntry[],
): Promise<ParsedFile[]> {
  const budget: ReadBudget = { remaining: untrackedBudgetBytes };
  const result: ParsedFile[] = [];
  for (let i = 0; i < entries.length; i += untrackedReadConcurrency) {
    const batch = await Promise.all(
      entries
        .slice(i, i + untrackedReadConcurrency)
        .map((entry) => synthesizeUntracked(cwd, entry, budget)),
    );
    for (const file of batch) if (file) result.push(file);
  }
  return result;
}

async function synthesizeUntracked(
  cwd: string,
  entry: UntrackedEntry,
  budget: ReadBudget,
): Promise<ParsedFile | null> {
  try {
    return await readUntracked(cwd, entry, budget);
  } catch {
    return null;
  }
}

async function readUntracked(
  cwd: string,
  entry: UntrackedEntry,
  budget: ReadBudget,
): Promise<ParsedFile> {
  const base: ParsedFile = {
    oldPath: null,
    newPath: entry.path,
    status: 'untracked',
    binary: false,
    submodule: false,
    oldMode: null,
    newMode: null,
    similarity: null,
    header: '',
    hunks: [],
    raw: `untracked\0${entry.path}\0${entry.size}\0${entry.mtimeMs}`,
    additions: 0,
    deletions: 0,
    oversized: false,
  };
  if (entry.kind === 'directory') return { ...base, submodule: true };
  if (entry.kind === 'other') return { ...base, binary: true };
  let content: Buffer;
  let mode = (entry.mode & 0o111) !== 0 ? '100755' : '100644';
  if (entry.kind === 'symlink') {
    content = Buffer.from(await readlink(join(cwd, entry.path)), 'utf8');
    mode = '120000';
  } else {
    if (entry.size > maxUntrackedBytes || entry.size > budget.remaining)
      return { ...base, oversized: true, newMode: mode };
    budget.remaining -= entry.size;
    content = await readFile(join(cwd, entry.path));
  }
  if (content.subarray(0, 8000).includes(0)) {
    return {
      ...base,
      binary: true,
      newMode: mode,
      raw: `untracked\0${entry.path}\0${sha1(content)}`,
    };
  }
  const text = content.toString('utf8');
  if (text.length === 0) {
    return { ...base, newMode: mode, raw: `untracked\0${entry.path}\0empty` };
  }
  const endsWithNewline = text.endsWith('\n');
  const split = text.split('\n');
  if (endsWithNewline) split.pop();
  const header = `diff --git a/${entry.path} b/${entry.path}\nnew file mode ${mode}\n--- /dev/null\n+++ b/${entry.path}\n`;
  const hunkHeader = `@@ -0,0 +1${split.length === 1 ? '' : `,${split.length}`} @@`;
  const body =
    split.map((line) => `+${line}`).join('\n') +
    '\n' +
    (endsWithNewline ? '' : '\\ No newline at end of file\n');
  return {
    ...base,
    newMode: mode,
    header,
    raw: header + hunkHeader + '\n' + body,
    additions: split.length,
    hunks: [
      {
        header: hunkHeader,
        section: '',
        oldStart: 0,
        oldLines: 0,
        newStart: 1,
        newLines: split.length,
        raw: hunkHeader + '\n' + body,
        lines: split.map((line, index) => ({
          kind: 'add',
          text: line,
          oldNo: null,
          newNo: index + 1,
          noEol: !endsWithNewline && index === split.length - 1,
        })),
      },
    ],
  };
}

function extensionOf(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot === -1 ? '' : path.slice(dot + 1).toLowerCase();
}

async function countLines(
  cwd: string,
  end: DiffEnd,
  ctx: SideContext,
  paths: string[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (paths.length === 0) return result;
  if (end === 'worktree') {
    await Promise.all(
      paths.map(async (path) => {
        const content = await readSide(cwd, end, path, ctx);
        if (content) result.set(path, countNewlines(content));
      }),
    );
    return result;
  }
  const specs = paths.map((path) => specFor(end, path, ctx));
  const usable = specs
    .map((spec, index) => ({ spec, path: paths[index] ?? '' }))
    .filter(
      (item): item is { spec: string; path: string } =>
        item.spec !== null && !item.spec.includes('\n'),
    );
  if (usable.length === 0) return result;
  const out = await gitBuffer(['cat-file', '--batch'], {
    cwd,
    input: usable.map((item) => item.spec).join('\n') + '\n',
  });
  let offset = 0;
  for (const item of usable) {
    const newline = out.indexOf(10, offset);
    if (newline === -1) break;
    const header = out.subarray(offset, newline).toString('utf8');
    offset = newline + 1;
    const match = /^[0-9a-f]+ (\w+) (\d+)$/.exec(header);
    if (!match) continue;
    const size = parseInt(match[2] ?? '0', 10);
    const content = out.subarray(offset, offset + size);
    offset += size + 1;
    if (match[1] === 'blob') result.set(item.path, countNewlines(content));
  }
  return result;
}

function countNewlines(content: Buffer): number {
  if (content.length === 0) return 0;
  let count = 0;
  for (let i = 0; i < content.length; i++) if (content[i] === 10) count++;
  return content[content.length - 1] === 10 ? count : count + 1;
}

export interface SideContext {
  base: string | null;
  head: string | null;
}

function specFor(end: DiffEnd, path: string, ctx: SideContext): string | null {
  if (end === 'index') return `:0:${path}`;
  if (end === 'head') return ctx.head ? `${ctx.head}:${path}` : null;
  if (end === 'base') return ctx.base ? `${ctx.base}:${path}` : null;
  return null;
}

export async function assertListed(cwd: string, path: string) {
  const safe = safeRelativePath(path);
  const out = await gitMaybe(
    [
      '--literal-pathspecs',
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      safe,
    ],
    { cwd },
  );
  if (!out || !out.split('\0').includes(safe))
    throw new RequestError(404, 'File not found');
}

export async function readSide(
  cwd: string,
  end: DiffEnd,
  path: string,
  ctx: SideContext,
): Promise<Buffer | null> {
  const safe = safeRelativePath(path);
  if (end === 'worktree') {
    const full = join(cwd, safe);
    try {
      const [rootReal, parentReal] = await Promise.all([
        realpath(cwd),
        realpath(dirname(full)),
      ]);
      const inside = relative(rootReal, parentReal);
      if (
        inside === '..' ||
        inside.startsWith(`..${sep}`) ||
        isAbsolute(inside)
      )
        return null;
      const stat = await lstat(full);
      if (stat.isSymbolicLink())
        return Buffer.from(await readlink(full), 'utf8');
      if (!stat.isFile()) return null;
      return await readFile(full);
    } catch {
      return null;
    }
  }
  const spec = specFor(end, safe, ctx);
  if (!spec) return null;
  try {
    return await gitBuffer(['cat-file', 'blob', spec], { cwd });
  } catch {
    return null;
  }
}

function isGenerated(path: string, attrs: Set<string>): boolean {
  return (
    attrs.has(path) || generatedPatterns.some((pattern) => pattern.test(path))
  );
}

interface BuildOptions {
  deferLarge: boolean;
}

export interface BuiltDiff {
  collected: Collected;
  files: DiffFile[];
  parsed: Map<string, ParsedFile>;
}

async function parseAll(
  params: DiffParams,
  pathspec: string[] | null,
): Promise<{
  collected: Collected;
  tracked: ParsedFile[];
  all: ParsedFile[];
}> {
  const collected = await collect(params, pathspec);
  const tracked = parseDiff(collected.raw);
  const trackedPaths = new Set(
    tracked.flatMap((file) => [file.newPath, file.oldPath]),
  );
  const untracked = await synthesizeAll(
    params.cwd,
    collected.untracked.filter((entry) => !trackedPaths.has(entry.path)),
  );
  return { collected, tracked, all: [...tracked, ...untracked] };
}

export async function buildDiff(
  params: DiffParams,
  pathspec: string[] | null,
  options: BuildOptions,
): Promise<BuiltDiff> {
  const { collected, tracked, all } = await parseAll(params, pathspec);
  const paths = all.map((file) => file.newPath ?? file.oldPath ?? '');
  const [status, attrs] = await Promise.all([
    readStatus(params.cwd),
    generatedAttributes(params.cwd, paths),
  ]);
  const ctx: SideContext = { base: collected.start, head: collected.tip };
  const toEnd = collected.ends?.to ?? 'worktree';
  const needCounts = tracked
    .filter(
      (file) =>
        !file.binary &&
        !file.submodule &&
        file.newPath &&
        file.status !== 'added',
    )
    .filter((file) => !options.deferLarge || lineCount(file) <= largeLineLimit)
    .map((file) => file.newPath ?? '');
  const totals = await countLines(params.cwd, toEnd, ctx, needCounts);
  const parsed = new Map<string, ParsedFile>();
  const files: DiffFile[] = [];
  for (const file of all) {
    const path = file.newPath ?? file.oldPath ?? '';
    parsed.set(path, file);
    const lang = detectLanguage(path);
    const hash = sha1(file.raw).slice(0, 16);
    const lines = lineCount(file);
    const tooLarge = lines > hardLineLimit || file.oversized;
    let deferred: DiffFile['deferred'] = null;
    if (options.deferLarge && !tooLarge && file.hunks.length > 0) {
      if (isGenerated(path, attrs)) deferred = 'generated';
      else if (lines > largeLineLimit) deferred = 'large';
    }
    const ext = extensionOf(path);
    const image = imageExtensions.has(ext) && (file.binary || ext === 'svg');
    const pathStatus = status.get(path);
    const oldStatus =
      file.oldPath && file.oldPath !== path
        ? status.get(file.oldPath)
        : undefined;
    const hunks =
      deferred || tooLarge ? [] : await renderHunks(file, lang, hash);
    const newTotalLines =
      file.status === 'added' || file.status === 'untracked'
        ? (file.hunks[0]?.newLines ?? 0)
        : file.status === 'deleted'
          ? 0
          : (totals.get(path) ?? null);
    files.push({
      path,
      oldPath:
        file.status === 'renamed' || file.status === 'copied'
          ? file.oldPath
          : null,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      binary: file.binary,
      image,
      submodule: file.submodule,
      oldMode: file.oldMode,
      newMode: file.newMode,
      similarity: file.similarity,
      hash,
      lang,
      deferred,
      tooLarge,
      hunks,
      newTotalLines,
      canStage: Boolean(
        pathStatus?.unstaged || pathStatus?.untracked || oldStatus?.unstaged,
      ),
      canUnstage: Boolean(pathStatus?.staged || oldStatus?.staged),
      viewedBlob: null,
    });
  }
  files.sort((a, b) => comparePaths(a.path, b.path));
  return { collected, files, parsed };
}

function comparePaths(a: string, b: string): number {
  const aParts = a.split('/');
  const bParts = b.split('/');
  const length = Math.min(aParts.length, bParts.length);
  for (let i = 0; i < length; i++) {
    const aPart = aParts[i] ?? '';
    const bPart = bParts[i] ?? '';
    if (aPart === bPart) continue;
    const aIsDir = i < aParts.length - 1;
    const bIsDir = i < bParts.length - 1;
    if (aIsDir !== bIsDir) return aIsDir ? -1 : 1;
    return aPart.localeCompare(bPart, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  }
  return aParts.length - bParts.length;
}

function oldRevOf(collected: Collected): string | null {
  const from = collected.ends?.from;
  if (from === 'base') return collected.start;
  if (from === 'head') return collected.tip;
  return from === 'index' ? stagedRev : null;
}

export async function diffResponse(params: DiffParams): Promise<DiffResponse> {
  const built = await buildDiff(params, null, { deferLarge: true });
  const { collected } = built;
  const base =
    collected.baseName !== null
      ? await baseInfo(
          params.cwd,
          collected.baseName,
          collected.mergeBase,
          collected.head,
        )
      : null;
  return {
    fingerprint: collected.fingerprint,
    layers: params.layers,
    base,
    headSha: collected.head,
    oldRev: oldRevOf(collected),
    files: built.files,
    palette: getPalette(),
    hunkStaging: hunkStagingMode(params.layers, params.ignoreWhitespace),
  };
}

export async function fileDiff(
  params: DiffParams,
  path: string,
  oldPath: string | null,
): Promise<DiffFile | null> {
  const target = safeRelativePath(path);
  const pathspec = [target];
  if (oldPath) pathspec.push(safeRelativePath(oldPath));
  const built = await buildDiff(params, pathspec, { deferLarge: false });
  return built.files.find((file) => file.path === target) ?? null;
}

export interface SnapshotTarget {
  path: string;
  oldPath: string | null;
  hash: string;
}

async function writeBlob(cwd: string, content: Buffer): Promise<string> {
  const out = await git(['hash-object', '-w', '--stdin'], {
    cwd,
    input: content,
  });
  return out.trim();
}

async function newSide(
  params: DiffParams,
  path: string,
  ctx: SideContext,
): Promise<Buffer> {
  const end = diffEnds(params.layers)?.to ?? 'worktree';
  const content = await readSide(params.cwd, end, path, ctx);
  if (!content) return Buffer.alloc(0);
  if (end === 'worktree') await assertListed(params.cwd, path);
  return content;
}

export async function snapshotFiles(
  params: DiffParams,
  targets: SnapshotTarget[],
): Promise<Record<string, string>> {
  const pathspec =
    targets.length > 100
      ? null
      : targets.flatMap((target) =>
          target.oldPath
            ? [safeRelativePath(target.path), safeRelativePath(target.oldPath)]
            : [safeRelativePath(target.path)],
        );
  const { collected, all } = await parseAll(params, pathspec);
  const hashes = new Map(
    all.map((file) => [file.newPath ?? file.oldPath ?? '', fileHash(file)]),
  );
  const ctx: SideContext = { base: collected.start, head: collected.tip };
  const blobs: Record<string, string> = {};
  const queue = targets.filter(
    (target) => hashes.get(target.path) === target.hash,
  );
  const worker = async () => {
    for (let target = queue.shift(); target; target = queue.shift()) {
      try {
        const content = await newSide(params, target.path, ctx);
        blobs[target.path] = await writeBlob(params.cwd, content);
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return blobs;
}

export async function sinceViewed(
  params: DiffParams,
  path: string,
  blob: string,
): Promise<DiffFile> {
  if (!shaPattern.test(blob)) throw new RequestError(400, 'Invalid version');
  const target = safeRelativePath(path);
  const saved = await gitMaybe(['cat-file', '-e', `${blob}^{blob}`], {
    cwd: params.cwd,
  });
  if (saved === null)
    throw new RequestError(
      404,
      'The version you marked as viewed is no longer saved',
    );
  const content = await newSide(params, target, await sideContext(params));
  const current = await writeBlob(params.cwd, content);
  const raw =
    current === blob
      ? ''
      : await git(
          ['diff', ...diffFlags(params.ignoreWhitespace), blob, current],
          {
            cwd: params.cwd,
          },
        );
  const file = parseDiff(raw)[0] ?? null;
  const lang = detectLanguage(target);
  const hash = sha1(`${blob}\0${raw}`).slice(0, 16);
  const tooLarge = file
    ? lineCount(file) > hardLineLimit || file.oversized
    : false;
  const hunks =
    file && !tooLarge && !file.binary
      ? await renderHunks(file, lang, hash)
      : [];
  return {
    path: target,
    oldPath: null,
    status: 'modified',
    additions: file?.additions ?? 0,
    deletions: file?.deletions ?? 0,
    binary: file?.binary ?? false,
    image: false,
    submodule: false,
    oldMode: null,
    newMode: null,
    similarity: null,
    hash,
    lang,
    deferred: null,
    tooLarge,
    hunks,
    newTotalLines: countNewlines(content),
    canStage: false,
    canUnstage: false,
    viewedBlob: blob,
  };
}

export async function sideContext(params: DiffParams): Promise<SideContext> {
  const { start, tip } = await resolveRevisions(params);
  return { base: start, head: tip };
}

export function checkRev(rev: string | null): string | null {
  if (rev !== null && rev !== stagedRev && !shaPattern.test(rev))
    throw new RequestError(400, 'Invalid commit');
  return rev;
}

export async function readVersion(
  params: DiffParams,
  path: string,
  side: 'old' | 'new',
  rev: string | null,
): Promise<Buffer | null> {
  if (rev === stagedRev)
    return readSide(params.cwd, 'index', path, { base: null, head: null });
  if (rev !== null)
    return readSide(params.cwd, 'head', path, { base: null, head: rev });
  const ends = diffEnds(params.layers);
  const end =
    side === 'old' ? (ends?.from ?? 'head') : (ends?.to ?? 'worktree');
  if (end === 'worktree') await assertListed(params.cwd, path);
  return readSide(params.cwd, end, path, await sideContext(params));
}

export async function contextLines(
  params: DiffParams,
  path: string,
  start: number,
  end: number,
  rev: string | null = null,
): Promise<{
  start: number;
  lines: Segment[][];
  total: number;
  lang: string | null;
}> {
  const content = await readVersion(params, path, 'new', checkRev(rev));
  if (!content) throw new RequestError(404, 'File not found');
  if (content.subarray(0, 8000).includes(0))
    throw new RequestError(415, 'Binary file');
  const text = content.toString('utf8');
  const all = text.split('\n');
  if (text.endsWith('\n')) all.pop();
  const total = all.length;
  const from = Math.max(1, start);
  const to = Math.min(total, end);
  const lang = detectLanguage(path);
  if (to < from) return { start: from, lines: [], total, lang };
  const prefixStart = to > 4000 ? from : 1;
  const source = all
    .slice(prefixStart - 1, to)
    .map(stripCr)
    .join('\n');
  const tokens = await tokenize(source, lang);
  const lines = tokens
    .slice(from - prefixStart)
    .map((line) => toSegments(line, []));
  return { start: from, lines, total, lang };
}

export function rawHunkPatch(
  file: ParsedFile,
  hunkIndex: number,
): string | null {
  const hunk = file.hunks[hunkIndex];
  if (!hunk) return null;
  return file.header + hunk.raw;
}

export function fileHash(file: ParsedFile): string {
  return sha1(file.raw).slice(0, 16);
}
