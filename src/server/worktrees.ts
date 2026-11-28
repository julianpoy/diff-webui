import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import type { Worktree } from '../shared/schema.ts';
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

export class WorktreeRegistry {
  readonly root: string;
  readonly launchPath: string;
  private known = new Set<string>();

  constructor(root: string, launchPath: string) {
    this.root = root;
    this.launchPath = launchPath;
  }

  async list(withCounts: boolean): Promise<Worktree[]> {
    const out = await git(['worktree', 'list', '--porcelain', '-z'], {
      cwd: this.root,
    });
    const raw = parsePorcelain(out).filter((entry) => !entry.bare);
    const mainPath = raw[0]?.path ?? this.root;
    const result = await Promise.all(
      raw.map(async (entry): Promise<Worktree> => {
        const missing = entry.prunable || !existsSync(entry.path);
        return {
          path: entry.path,
          name: basename(entry.path),
          branch: entry.branch,
          head: entry.head,
          locked: entry.locked,
          missing,
          isMain: entry.path === mainPath,
          changes:
            withCounts && !missing ? await countChanges(entry.path) : null,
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
