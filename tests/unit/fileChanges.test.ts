import { describe, expect, it } from 'vitest';
import { changesFit, fileChanges } from '../../src/client/fileChanges.ts';
import type { DiffLine, Hunk } from '../../src/shared/schema.ts';

function line(
  kind: DiffLine['kind'],
  oldNo: number | null,
  newNo: number | null,
  text: string,
): DiffLine {
  return { kind, oldNo, newNo, segs: [[text, 0, 0]], noEol: false };
}

function hunk(
  oldStart: number,
  oldLines: number,
  newStart: number,
  newLines: number,
  lines: DiffLine[],
): Hunk {
  return {
    header: '',
    section: '',
    oldStart,
    oldLines,
    newStart,
    newLines,
    lines,
  };
}

describe('fileChanges', () => {
  it('places removed lines before the line that follows them', () => {
    const changes = fileChanges([
      hunk(1, 3, 1, 3, [
        line('ctx', 1, 1, 'one'),
        line('del', 2, null, 'two'),
        line('add', null, 2, 'TWO'),
        line('ctx', 3, 3, 'three'),
      ]),
      hunk(9, 2, 8, 0, [
        line('del', 9, null, 'nine'),
        line('del', 10, null, 'ten'),
      ]),
    ]);
    expect([...changes.added.keys()]).toEqual([2]);
    expect(changes.removed.get(2)?.map((item) => item.oldNo)).toEqual([2]);
    expect(changes.removed.get(9)?.map((item) => item.oldNo)).toEqual([9, 10]);
  });

  it('notices when the file no longer matches the diff', () => {
    const changes = fileChanges([
      hunk(0, 0, 1, 2, [
        line('add', null, 1, 'one'),
        line('add', null, 2, 'two'),
      ]),
    ]);
    expect(changesFit(changes, ['one', 'two', 'three'])).toBe(true);
    expect(changesFit(changes, ['one'])).toBe(true);
    expect(changesFit(changes, ['zero', 'one', 'two'])).toBe(false);
  });
});
