import type { Worktree } from '../shared/schema.ts';

function rank(worktree: Worktree): number {
  if (worktree.missing) return 3;
  if (worktree.changes) return 0;
  return worktree.unmerged ? 1 : 2;
}

export function sortWorktrees(worktrees: Worktree[]): Worktree[] {
  return [...worktrees].sort(
    (a, b) => rank(a) - rank(b) || (b.committedAt ?? 0) - (a.committedAt ?? 0),
  );
}
