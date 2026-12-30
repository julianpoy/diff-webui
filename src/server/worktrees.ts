import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import type { Worktree } from '../shared/schema.ts';
import { defaultBase } from './diff.ts';
import { git, gitMaybe } from './git.ts';

interface RawWorktree {
  path: string;
  head: string | null;
  branch: string | null;
  bare: boolean;
  locked: boolean;
  prunable: boolean;
}

function parsePorcelain(out: string): RawWorktree[] {
  const entries: RawWorktree[] = [];
  let current: RawWorktree | null = null;
  for (const line of out.split('\0')) {
    if (line === '') {
      if (current) entries.push(current);
      current = null;
      continue;
    }
    const space = line.indexOf(' ');
    const key = space === -1 ? line : line.slice(0, space);
    const value = space === -1 ? '' : line.slice(space + 1);
    if (key === 'worktree') {
      if (current) entries.push(current);
      current = {
        path: value,
        head: null,
        branch: null,
        bare: false,
        locked: false,
        prunable: false,
      };
      continue;
    }
    if (!current) continue;
    if (key === 'HEAD') current.head = value;
    if (key === 'branch') current.branch = value.replace(/^refs\/heads\//, '');
    if (key === 'bare') current.bare = true;
    if (key === 'locked') current.locked = true;
    if (key === 'prunable') current.prunable = true;
  }
  if (current) entries.push(current);
  return entries;
}

async function countChanges(path: string): Promise<number | null> {
  const out = await gitMaybe(
    ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
    { cwd: path },
  );
  if (out === null) return null;
  let count = 0;
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    count++;
    if (part.startsWith('R') || part.startsWith('C')) i++;
  }
  return count;
}

async function commitTimes(
  cwd: string,
  heads: string[],
): Promise<Map<string, number>> {
  const times = new Map<string, number>();
  if (heads.length === 0) return times;
  const out = await gitMaybe(
    ['log', '--no-walk=unsorted', '--format=%H %ct', ...heads, '--'],
    { cwd },
  );
  for (const line of (out ?? '').split('\n')) {
    const [sha, time] = line.split(' ');
    if (sha && time) times.set(sha, Number(time));
  }
  return times;
}

interface MergeTarget {
  commit: string;
  tree: string;
}

async function mergeTarget(cwd: string): Promise<MergeTarget | null> {
  const base = await defaultBase(cwd);
  if (!base) return null;
  const out = await gitMaybe(
    ['rev-parse', `${base}^{commit}`, `${base}^{tree}`],
    { cwd },
  );
  const [commit, tree] = (out ?? '').split('\n');
  return commit && tree ? { commit, tree } : null;
}

async function countUnmerged(
  cwd: string,
  target: MergeTarget,
  head: string,
): Promise<number | null> {
  const out = await gitMaybe(
    ['rev-list', '--count', `${target.commit}..${head}`],
    { cwd },
  );
  if (out === null) return null;
  const count = Number(out);
  if (count === 0) return 0;
  const merged = await gitMaybe(
    ['merge-tree', '--write-tree', target.commit, head],
    { cwd },
  );
  return merged?.trim() === target.tree ? 0 : count;
}

const maxUnmergedCounts = 1000;

export class WorktreeRegistry {
  readonly root: string;
  readonly launchPath: string;
  private known = new Set<string>();
  private unmergedCounts = new Map<string, number | null>();

  constructor(root: string, launchPath: string) {
    this.root = root;
    this.launchPath = launchPath;
  }

  private async unmerged(
    target: MergeTarget,
    head: string,
  ): Promise<number | null> {
    const key = `${target.commit}..${head}`;
    const saved = this.unmergedCounts.get(key);
    if (saved !== undefined) return saved;
    const count = await countUnmerged(this.root, target, head);
    if (this.unmergedCounts.size >= maxUnmergedCounts)
      this.unmergedCounts.clear();
    this.unmergedCounts.set(key, count);
    return count;
  }

  async list(withCounts: boolean): Promise<Worktree[]> {
    const out = await git(['worktree', 'list', '--porcelain', '-z'], {
      cwd: this.root,
    });
    const raw = parsePorcelain(out).filter((entry) => !entry.bare);
    const mainPath = raw[0]?.path ?? this.root;
    const heads = raw.flatMap((entry) => (entry.head ? [entry.head] : []));
    const [times, target] = withCounts
      ? await Promise.all([
          commitTimes(this.root, heads),
          mergeTarget(this.root),
        ])
      : [new Map<string, number>(), null];
    const result = await Promise.all(
      raw.map(async (entry): Promise<Worktree> => {
        const missing = entry.prunable || !existsSync(entry.path);
        const { head } = entry;
        const [changes, unmerged] = await Promise.all([
          withCounts && !missing ? countChanges(entry.path) : null,
          target && head ? this.unmerged(target, head) : null,
        ]);
        return {
          path: entry.path,
          name: basename(entry.path),
          branch: entry.branch,
          head,
          locked: entry.locked,
          missing,
          isMain: entry.path === mainPath,
          changes,
          unmerged,
          committedAt: head ? (times.get(head) ?? null) : null,
        };
      }),
    );
    this.known = new Set(
      result.filter((entry) => !entry.missing).map((entry) => entry.path),
    );
    return result;
  }

  async resolve(path: string): Promise<string | null> {
    if (this.known.has(path)) return path;
    await this.list(false);
    return this.known.has(path) ? path : null;
  }
}
