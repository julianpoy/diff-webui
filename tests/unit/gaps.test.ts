import { describe, expect, it } from 'vitest';
import { computeGaps, headerFrom } from '../../src/client/gaps.ts';
import type { Hunk } from '../../src/shared/schema.ts';

function hunk(
  oldStart: number,
  oldLines: number,
  newStart: number,
  newLines: number,
): Hunk {
  return {
    header: '',
    section: '',
    oldStart,
    oldLines,
    newStart,
    newLines,
    lines: [],
  };
}

describe('computeGaps', () => {
  it('maps lines between and around hunks', () => {
    const gaps = computeGaps([hunk(9, 6, 9, 7), hunk(21, 11, 22, 11)], 40);
    expect(gaps).toEqual([
      { start: 1, end: 8, delta: 0 },
      { start: 16, end: 21, delta: -1 },
      { start: 33, end: 40, delta: -1 },
    ]);
  });

  it('handles a last hunk that only deletes lines', () => {
    const [, end] = computeGaps([hunk(5, 2, 4, 0)], 10);
    expect(end).toEqual({ start: 5, end: 10, delta: 2 });
  });

  it('handles a last hunk that only adds lines', () => {
    const [before, end] = computeGaps([hunk(4, 0, 5, 2)], 10);
    expect(before).toEqual({ start: 1, end: 4, delta: 0 });
    expect(end).toEqual({ start: 7, end: 10, delta: -2 });
  });
});

describe('headerFrom', () => {
  it('covers the lines shown above the change', () => {
    expect(headerFrom(hunk(222, 7, 223, 8), 20)).toBe('@@ -202,27 +203,28 @@');
    expect(headerFrom(hunk(4, 0, 5, 2), 3)).toBe('@@ -2,3 +2,5 @@');
  });

  it('keeps the original header when nothing is shown above', () => {
    const original = { ...hunk(222, 7, 223, 8), header: '@@ -222,7 +223,8 @@' };
    expect(headerFrom(original, 0)).toBe('@@ -222,7 +223,8 @@');
  });
});
