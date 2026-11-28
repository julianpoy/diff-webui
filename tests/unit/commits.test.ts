import { describe, expect, it } from 'vitest';
import {
  describeComparison,
  rangeIndexes,
  toggleCommit,
} from '../../src/shared/commits.ts';

const shas = ['c4', 'c3', 'c2', 'c1'];

describe('toggleCommit', () => {
  it('picks a single commit when every commit is shown', () => {
    expect(toggleCommit(shas, null, 'c4', true)).toEqual({
      from: 'c4',
      to: null,
    });
    expect(toggleCommit(shas, null, 'c2', true)).toEqual({
      from: 'c2',
      to: 'c2',
    });
  });

  it('grows the range to include a commit outside it', () => {
    expect(toggleCommit(shas, { from: 'c4', to: null }, 'c3', true)).toEqual({
      from: 'c3',
      to: null,
    });
    expect(toggleCommit(shas, { from: 'c2', to: 'c2' }, 'c4', true)).toEqual({
      from: 'c2',
      to: null,
    });
  });

  it('shrinks the range from either end', () => {
    expect(toggleCommit(shas, { from: 'c2', to: null }, 'c4', true)).toEqual({
      from: 'c2',
      to: 'c3',
    });
    expect(toggleCommit(shas, { from: 'c2', to: null }, 'c2', true)).toEqual({
      from: 'c3',
      to: null,
    });
  });

  it('goes back to every commit when the only selected one is tapped', () => {
    expect(toggleCommit(shas, { from: 'c3', to: 'c3' }, 'c3', true)).toBe(null);
  });

  it('picks only a commit in the middle of the range', () => {
    expect(toggleCommit(shas, { from: 'c1', to: null }, 'c3', true)).toEqual({
      from: 'c3',
      to: 'c3',
    });
  });

  it('treats a range over every listed commit as all commits', () => {
    expect(toggleCommit(shas, { from: 'c2', to: null }, 'c1', true)).toBe(null);
    expect(toggleCommit(shas, { from: 'c2', to: null }, 'c1', false)).toEqual({
      from: 'c1',
      to: null,
    });
  });
});

describe('rangeIndexes', () => {
  it('returns null for commits that are not on the list', () => {
    expect(rangeIndexes(shas, { from: 'gone', to: null })).toBe(null);
    expect(rangeIndexes(shas, { from: 'c3', to: 'c2' })).toBe(null);
  });
});

describe('describeComparison', () => {
  it('names the selected commits', () => {
    const long = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)];
    const [newest, middle, oldest] = long;
    if (!newest || !middle || !oldest) throw new Error('missing');
    expect(
      describeComparison(['commits'], 'main', { from: newest, to: null }, long),
    ).toBe('Last commit');
    expect(
      describeComparison(
        ['commits', 'staged', 'unstaged', 'untracked'],
        'main',
        { from: middle, to: null },
        long,
      ),
    ).toBe('Last 2 commits + all uncommitted');
    expect(
      describeComparison(
        ['commits'],
        'main',
        { from: middle, to: middle },
        long,
      ),
    ).toBe('Commit bbbbbbb');
    expect(
      describeComparison(
        ['commits'],
        'main',
        { from: oldest, to: middle },
        long,
      ),
    ).toBe('Commits ccccccc..bbbbbbb');
    expect(describeComparison(['commits', 'staged'], 'main', null, long)).toBe(
      'Branch + staged vs main',
    );
  });
});
