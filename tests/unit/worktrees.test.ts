import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { sortWorktrees } from '../../src/client/worktrees.ts';
import { WorktreeRegistry } from '../../src/server/worktrees.ts';
import type { Worktree } from '../../src/shared/schema.ts';
import { makeRepo } from '../fixtures/makeRepo.ts';

let repo = '';

beforeAll(() => {
  repo = makeRepo(resolve('.tmp/unit-worktrees')).repo;
});

describe('WorktreeRegistry', () => {
  it('counts the commits that are not in the default branch', async () => {
    const list = await new WorktreeRegistry(repo, repo).list(true);
    expect(
      list.map(({ branch, changes, unmerged }) => ({
        branch,
        changes,
        unmerged,
      })),
    ).toEqual([
      { branch: 'feat/timers', changes: 17, unmerged: 3 },
      { branch: 'fix/typo', changes: 2, unmerged: 0 },
    ]);
    expect(list.every((worktree) => worktree.committedAt !== null)).toBe(true);
  });

  it('skips the counts when they are not needed', async () => {
    const list = await new WorktreeRegistry(repo, repo).list(false);
    expect(list.map((worktree) => worktree.unmerged)).toEqual([null, null]);
  });
});

describe('sortWorktrees', () => {
  const worktree = (name: string, values: Partial<Worktree>): Worktree => ({
    path: `/repo/${name}`,
    name,
    branch: name,
    head: null,
    locked: false,
    missing: false,
    isMain: false,
    changes: 0,
    unmerged: 0,
    committedAt: 1,
    ...values,
  });

  it('puts changed, then unmerged, then clean worktrees first', () => {
    const sorted = sortWorktrees([
      worktree('gone', { missing: true, changes: null }),
      worktree('clean-old', {}),
      worktree('clean-new', { committedAt: 9 }),
      worktree('unmerged', { unmerged: 2 }),
      worktree('changed-old', { changes: 4 }),
      worktree('changed-new', { changes: 1, committedAt: 5 }),
    ]);
    expect(sorted.map((item) => item.name)).toEqual([
      'changed-new',
      'changed-old',
      'unmerged',
      'clean-new',
      'clean-old',
      'gone',
    ]);
  });
});
